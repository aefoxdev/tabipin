/**
 * app.js — TabiPin v4 — 7-City Personal World Atlas (100% Offline-First PWA)
 * Tokyo • Kyoto • Osaka • Budapeşte • Viyana • Paris • Lyon
 *
 * v4 Upgrades:
 *  - Non-destructive base + userOverlay merge (GitHub pushes never wipe phone notes)
 *  - Offline GPS blue dot, real-time pin distances & "Yakınımda" sorting
 *  - Visited (✓) & Favorite (⭐) tracking + filters + progress counters
 *  - Pin Edit & Quick Add Pin with pick-on-map coordinate mover
 *  - Day-by-Day Itinerary (Gün Gün Plan) view + pool assignment
 *  - Mobile floating map search (7-city instant search without leaving map)
 *  - Offline Currency Converter (JPY/EUR/TRY), Japan 5.500¥ Tax-Free calculator & Expense Tracker
 *  - Dark Mode (Gece Modu) & 7-city AI/offline diary parser
 */

import { store } from './store.js';
import { MapEngine, distanceMeters, formatDistance, estimateWalkMin } from './mapEngine.js';
import { parseDiaryWithGemini, parseDiaryLocally } from './aiParser.js';

const CATEGORY_META = {
  hotel: { label: 'Konaklama', emoji: '🏨', bg: 'bg-sky-50 text-sky-700 border-sky-200' },
  transit: { label: 'Ulaşım / Buluşma', emoji: '🚇', bg: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  landmark: { label: 'Gezi / Müze', emoji: '🗼', bg: 'bg-violet-50 text-violet-700 border-violet-200' },
  shopping: { label: 'AVM / Alışveriş', emoji: '🛍️', bg: 'bg-rose-50 text-rose-700 border-rose-200' },
  market: { label: 'Market / Pazar', emoji: '🛒', bg: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  food: { label: 'Yemek / Restoran', emoji: '🍜', bg: 'bg-amber-50 text-amber-700 border-amber-200' },
  bar: { label: 'Bar / Gece', emoji: '🍹', bg: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200' },
  cafe: { label: 'Kafe / Tatlı', emoji: '☕', bg: 'bg-orange-50 text-orange-700 border-orange-200' },
  nature: { label: 'Park / Nehir', emoji: '🌿', bg: 'bg-teal-50 text-teal-700 border-teal-200' },
};

const QUICK_CATEGORIES = [
  { id: 'all', label: 'Tümü', emoji: '✨' },
  { id: 'food', label: 'Yemek', emoji: '🍜' },
  { id: 'bar', label: 'Bar', emoji: '🍹' },
  { id: 'cafe', label: 'Kafe', emoji: '☕' },
  { id: 'shopping', label: 'Alışveriş', emoji: '🛍️' },
  { id: 'landmark', label: 'Gezi', emoji: '🗼' },
  { id: 'market', label: 'Market', emoji: '🛒' },
  { id: 'hotel', label: 'Otel', emoji: '🏨' },
];

const EXPENSE_CATEGORIES = [
  { id: 'food', label: '🍜 Yemek' },
  { id: 'cafe', label: '☕ Kafe / Tatlı' },
  { id: 'shopping', label: '🛍️ Alışveriş' },
  { id: 'transit', label: '🚇 Ulaşım' },
  { id: 'activity', label: '🎟️ Bilet / Müze' },
  { id: 'hotel', label: '🏨 Konaklama' },
  { id: 'other', label: '🧾 Diğer' },
];

const HIGHLIGHT_STYLES = {
  'tax-free': { icon: '🏷️', label: 'VERGİ İADESİ (TAX-FREE)', box: 'bg-emerald-50 border-emerald-200 text-emerald-950', badge: 'bg-emerald-600 text-white' },
  discount: { icon: '💸', label: 'İNDİRİM & MARKALAR', box: 'bg-rose-50 border-rose-200 text-rose-950', badge: 'bg-rose-600 text-white' },
  food: { icon: '🍓', label: 'YEME-İÇME / MARKET', box: 'bg-amber-50 border-amber-200 text-amber-950', badge: 'bg-amber-600 text-white' },
  view: { icon: '✨', label: 'MANZARA & DENEYİM', box: 'bg-violet-50 border-violet-200 text-violet-950', badge: 'bg-violet-600 text-white' },
  tip: { icon: '💬', label: 'KİŞİSEL NOT / İPUCU', box: 'bg-sky-50 border-sky-200 text-sky-950', badge: 'bg-sky-600 text-white' },
};

const state = {
  data: null,
  settings: store.loadSettings(),
  activeCityId: 'tokyo',
  activeDistrictId: 'all',
  activeCategory: 'all',
  statusFilter: 'all', // 'all' | 'favorites' | 'unvisited' | 'visited'
  guideViewMode: 'list', // 'list' | 'itinerary' | 'nearby'
  searchQuery: '',
  selectedPinId: null,
  selectedRouteId: null,
  desktopTab: 'districts',
  mobileTab: 'map',
  diaryDraft: '',
  diaryDay: 3,
  isParsing: false,
  offlineManifest: null,
  cachedTileCount: 0,
  userLocation: null,
  pinModalDraft: null,
  convAmount: { jpy: 10000, eur: '', tryVal: '' },
};

let mapEngine = null;
let toastTimer = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg, duration = 2800) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}

function isMobile() {
  return window.innerWidth < 900;
}

function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

function applyDarkMode() {
  const isDark = Boolean(state.settings.darkMode);
  document.documentElement.classList.toggle('dark', isDark);
  const btn = document.getElementById('btn-dark-mode');
  if (btn) {
    btn.innerHTML = `<i data-lucide="${isDark ? 'sun' : 'moon'}" class="w-4 h-4"></i>`;
  }
  const sBtn = document.getElementById('btn-settings-dark');
  if (sBtn) {
    sBtn.textContent = isDark ? '☀️ Gündüze Geç' : '🌙 Geceye Geç';
  }
  refreshIcons();
}

function toggleDarkMode() {
  state.settings.darkMode = !state.settings.darkMode;
  store.saveSettings(state.settings);
  applyDarkMode();
  showToast(state.settings.darkMode ? '🌙 Gece modu açık' : '☀️ Gündüz modu açık');
}

function getActiveCity() {
  return state.data.cities.find((c) => c.id === state.activeCityId) || state.data.cities[0];
}

function getCityDistricts(cityId = state.activeCityId) {
  return state.data.districts.filter((d) => d.cityId === cityId);
}

function getCityPins(cityId = state.activeCityId) {
  return state.data.pins.filter((p) => p.cityId === cityId).sort((a, b) => a.order - b.order);
}

function getPinDistance(pin) {
  if (!state.userLocation || !pin) return null;
  return distanceMeters(state.userLocation.lat, state.userLocation.lng, pin.lat, pin.lng);
}

function getFilteredCityPins(cityId = state.activeCityId) {
  const q = (state.searchQuery || '').trim().toLocaleLowerCase('tr-TR');
  const visitedMap = store.overlay.visited || {};
  const favMap = store.overlay.favorites || {};

  return getCityPins(cityId).filter((p) => {
    if (state.activeDistrictId !== 'all' && p.districtId !== state.activeDistrictId) return false;
    if (state.activeCategory !== 'all' && p.category !== state.activeCategory) return false;
    if (state.statusFilter === 'favorites' && !favMap[p.id]) return false;
    if (state.statusFilter === 'visited' && !visitedMap[p.id]) return false;
    if (state.statusFilter === 'unvisited' && visitedMap[p.id]) return false;
    if (q) {
      const hay = `${p.name} ${p.subtitle || ''} ${p.summary || ''} ${p.address || ''} ${p.hours || ''} ${p.bookingNote || ''} ${(p.highlights || []).map((h) => h.title + ' ' + h.detail).join(' ')}`.toLocaleLowerCase('tr-TR');
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function getCityRoutes(cityId = state.activeCityId) {
  return state.data.routes.filter((r) => r.cityId === cityId);
}

function getDistrictMap() {
  return Object.fromEntries(state.data.districts.map((d) => [d.id, d]));
}

function getPinMap() {
  return Object.fromEntries(state.data.pins.map((p) => [p.id, p]));
}

function findNearestDistrict(cityId, lat, lng) {
  const dists = getCityDistricts(cityId);
  if (!dists.length) return null;
  let best = dists[0];
  let bestD = Infinity;
  for (const d of dists) {
    if (!d.center) continue;
    const distM = distanceMeters(lat, lng, d.center[0], d.center[1]);
    if (distM < bestD) {
      bestD = distM;
      best = d;
    }
  }
  return best;
}

/* ---------------- NAVIGATION & SELECTION ---------------- */

function selectCity(cityId) {
  state.activeCityId = cityId;
  state.activeDistrictId = 'all';
  state.activeCategory = 'all';
  state.statusFilter = 'all';
  state.selectedPinId = null;
  state.selectedRouteId = null;

  const cityPins = getCityPins(cityId);
  const plannedDays = cityPins.map((p) => p.day || 0).filter((d) => d > 0);
  state.diaryDay = plannedDays.length ? Math.max(...plannedDays) + 1 : 1;

  closeMobileSheet();
  mapEngine.focusCity(getActiveCity(), cityPins);
  renderAll();
}

function selectDistrict(districtId, { switchToMap = false } = {}) {
  state.activeDistrictId = districtId;
  state.selectedRouteId = null;

  if (districtId !== 'all') {
    const dist = getDistrictMap()[districtId];
    if (dist) {
      if (dist.cityId !== state.activeCityId) state.activeCityId = dist.cityId;
      mapEngine.focusDistrict(dist, getCityPins(dist.cityId));
    }
    const curPin = getPinMap()[state.selectedPinId];
    if (curPin && curPin.districtId !== districtId) {
      state.selectedPinId = null;
      closeMobileSheet();
    }
  } else {
    mapEngine.focusCity(getActiveCity(), getCityPins());
  }

  if (switchToMap && isMobile()) setMobileTab('map');
  renderAll();
}

function selectCategory(catId) {
  state.activeCategory = state.activeCategory === catId && catId !== 'all' ? 'all' : catId;
  renderAll();
}

function selectStatusFilter(filterId) {
  state.statusFilter = state.statusFilter === filterId ? 'all' : filterId;
  renderAll();
}

function selectPin(pinId, { switchToMap = false } = {}) {
  const pin = getPinMap()[pinId];
  if (!pin) return;

  if (pin.cityId !== state.activeCityId) {
    state.activeCityId = pin.cityId;
    state.activeDistrictId = 'all';
  }

  state.selectedPinId = pinId;
  state.selectedRouteId = null;

  if (isMobile()) {
    if (switchToMap) setMobileTab('map');
    openMobileSheet(renderPinDetailHTML(pin));
  } else {
    state.desktopTab = 'detail';
  }

  mapEngine.focusPin(pin);
  renderAll();
}

function selectRoute(routeId, { switchToMap = false } = {}) {
  const route = state.data.routes.find((r) => r.id === routeId);
  if (!route) return;

  if (route.cityId !== state.activeCityId) state.activeCityId = route.cityId;
  state.selectedRouteId = routeId;
  state.selectedPinId = null;

  if (isMobile()) {
    if (switchToMap) setMobileTab('map');
    openMobileSheet(renderRouteDetailHTML(route));
  } else {
    state.desktopTab = 'detail';
  }

  mapEngine.focusRoute(route, getPinMap());
  renderAll();
}

function setDesktopTab(tab) {
  state.desktopTab = tab;
  renderAll();
}

function setMobileTab(tab) {
  state.mobileTab = tab;
  const sidePanel = document.getElementById('side-panel');
  const quickFab = document.getElementById('btn-quick-diary');

  if (tab === 'map') {
    sidePanel.classList.remove('mobile-visible');
    quickFab.style.display = 'inline-flex';
    mapEngine.invalidate();
  } else {
    state.desktopTab = tab;
    sidePanel.classList.add('mobile-visible');
    quickFab.style.display = 'none';
    closeMobileSheet();
  }

  document.querySelectorAll('[data-mobile-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mobileTab === tab);
  });

  renderPanelContent();
  refreshIcons();
}

function openMobileSheet(html) {
  const sheet = document.getElementById('mobile-sheet');
  const body = document.getElementById('mobile-sheet-body');
  body.innerHTML = html;
  sheet.classList.remove('closed');
  sheet.classList.add('open');
  sheet.setAttribute('aria-hidden', 'false');
  bindDetailInteractions(body);
  refreshIcons();
}

function closeMobileSheet() {
  const sheet = document.getElementById('mobile-sheet');
  sheet.classList.remove('open');
  sheet.classList.add('closed');
  sheet.setAttribute('aria-hidden', 'true');
}

/* ---------------- GPS LOCATION ---------------- */

async function triggerGPSLocate({ flyTo = true } = {}) {
  const btn = document.getElementById('btn-gps-locate');
  try {
    showToast('📍 GPS konumu alınıyor...');
    const loc = await mapEngine.locateUser({ flyTo });
    state.userLocation = loc;
    btn?.classList.add('gps-active');

    // Find nearest pin in active city
    const cityPins = getCityPins();
    let nearest = null;
    let minD = Infinity;
    for (const p of cityPins) {
      const d = distanceMeters(loc.lat, loc.lng, p.lat, p.lng);
      if (d < minD) {
        minD = d;
        nearest = p;
      }
    }
    if (nearest && minD < 25000) {
      showToast(`📍 Konum bulundu! En yakın: ${nearest.name} (${formatDistance(minD)})`, 3500);
    } else {
      showToast(`📍 GPS konumu aktif (±${Math.round(loc.accuracy)}m)`);
    }
    renderAll();
  } catch (err) {
    showToast(err.message || 'Konum alınamadı.', 3500);
  }
}

/* ---------------- RENDER ALL ---------------- */

function renderAll() {
  renderHeaderAndCitySwitchers();
  renderDistrictChips();
  renderCategoryChips();
  renderDistrictBanner();
  renderDesktopTabs();
  renderPanelContent();
  mapEngine.render(state.data, {
    activeCityId: state.activeCityId,
    activeDistrictId: state.activeDistrictId,
    activeCategory: state.activeCategory,
    statusFilter: state.statusFilter,
    searchQuery: state.searchQuery,
    selectedPinId: state.selectedPinId,
    selectedRouteId: state.selectedRouteId,
    visitedMap: store.overlay.visited || {},
    favoritesMap: store.overlay.favorites || {},
  });

  if (isMobile() && document.getElementById('mobile-sheet').classList.contains('open')) {
    if (state.selectedPinId && getPinMap()[state.selectedPinId]) {
      openMobileSheet(renderPinDetailHTML(getPinMap()[state.selectedPinId]));
    } else if (state.selectedRouteId) {
      const route = state.data.routes.find((r) => r.id === state.selectedRouteId);
      if (route) openMobileSheet(renderRouteDetailHTML(route));
    }
  }

  refreshIcons();
}

function renderHeaderAndCitySwitchers() {
  const city = getActiveCity();
  const cityPins = getCityPins();
  const visitedCount = cityPins.filter((p) => store.isVisited(p.id)).length;

  document.getElementById('trip-title').textContent = state.data.trip.title;
  document.getElementById('trip-meta').textContent = `${city.emoji} ${city.name} (${cityPins.length} pin • ✓ ${visitedCount}) • Toplam ${state.data.pins.length}`;

  const desktopSwitcher = document.getElementById('desktop-city-switcher');
  desktopSwitcher.innerHTML = state.data.cities
    .map((c) => {
      const active = c.id === state.activeCityId;
      const count = state.data.pins.filter((p) => p.cityId === c.id).length;
      return `
        <button data-select-city="${esc(c.id)}" class="city-btn ${active ? 'active' : ''}">
          <span>${esc(c.emoji)}</span>
          <span>${esc(c.name)}</span>
          <span class="text-[10px] opacity-75">${count}</span>
        </button>
      `;
    })
    .join('');

  desktopSwitcher.querySelectorAll('[data-select-city]').forEach((btn) => {
    btn.addEventListener('click', () => selectCity(btn.dataset.selectCity));
  });

  const mobileSwitcher = document.getElementById('mobile-city-switcher');
  mobileSwitcher.innerHTML = state.data.cities
    .map((c) => {
      const active = c.id === state.activeCityId;
      const count = state.data.pins.filter((p) => p.cityId === c.id).length;
      return `
        <button data-mobile-city="${esc(c.id)}" class="mobile-city-btn ${active ? 'active' : ''}">
          <span>${esc(c.emoji)}</span>
          <span>${esc(c.name)}</span>
          <span class="text-[10px] opacity-75">${count}</span>
        </button>
      `;
    })
    .join('');

  mobileSwitcher.querySelectorAll('[data-mobile-city]').forEach((btn) => {
    btn.addEventListener('click', () => selectCity(btn.dataset.mobileCity));
  });

  updateOfflineStatusUI();
}

function renderDesktopTabs() {
  document.querySelectorAll('.desktop-tabs .nav-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.desktopTab);
  });
}

function renderDistrictChips() {
  const container = document.getElementById('district-chips');
  const city = getActiveCity();
  const cityDists = getCityDistricts();
  const cityPins = getCityPins();

  const pinCounts = {};
  for (const p of cityPins) {
    pinCounts[p.districtId] = (pinCounts[p.districtId] || 0) + 1;
  }

  const allChip = `
    <button data-chip-district="all" class="district-chip ${state.activeDistrictId === 'all' ? 'active' : ''}">
      <span>${esc(city.emoji)}</span>
      <span>Tüm ${esc(city.name)}</span>
      <span class="opacity-70 text-[11px]">${cityPins.length}</span>
    </button>
  `;

  const distChips = cityDists
    .map((d) => {
      const active = state.activeDistrictId === d.id;
      const count = pinCounts[d.id] || 0;
      return `
        <button data-chip-district="${esc(d.id)}" class="district-chip ${active ? 'active' : ''}">
          <span class="w-2 h-2 rounded-full shrink-0" style="background:${active ? '#FFFFFF' : esc(d.color)}"></span>
          <span>${esc(d.emoji)} ${esc(d.name)}</span>
          <span class="opacity-70 text-[11px]">${count}</span>
        </button>
      `;
    })
    .join('');

  const addChip = `<button id="btn-chip-add-district" class="district-chip add-chip">＋ Semt Ekle</button>`;

  container.innerHTML = allChip + distChips + addChip;
  container.querySelectorAll('[data-chip-district]').forEach((btn) => {
    btn.addEventListener('click', () => selectDistrict(btn.dataset.chipDistrict));
  });
  container.querySelector('#btn-chip-add-district')?.addEventListener('click', () => openAddDistrictModal());
}

function renderCategoryChips() {
  const container = document.getElementById('category-chips');
  const basePins = getCityPins().filter((p) => state.activeDistrictId === 'all' || p.districtId === state.activeDistrictId);
  const counts = {};
  let favCount = 0;
  let visitedCount = 0;
  for (const p of basePins) {
    counts[p.category] = (counts[p.category] || 0) + 1;
    if (store.isFavorite(p.id)) favCount++;
    if (store.isVisited(p.id)) visitedCount++;
  }
  const unvisitedCount = basePins.length - visitedCount;

  const statusChips = `
    <button data-status-chip="favorites" class="cat-chip ${state.statusFilter === 'favorites' ? 'active' : ''}">
      <span>⭐</span><span>Favori</span><span class="opacity-70 text-[10px]">${favCount}</span>
    </button>
    <button data-status-chip="unvisited" class="cat-chip ${state.statusFilter === 'unvisited' ? 'active' : ''}">
      <span>⏳</span><span>Gidilmedi</span><span class="opacity-70 text-[10px]">${unvisitedCount}</span>
    </button>
    ${visitedCount > 0 ? `
      <button data-status-chip="visited" class="cat-chip ${state.statusFilter === 'visited' ? 'active' : ''}">
        <span>✓</span><span>Gidildi</span><span class="opacity-70 text-[10px]">${visitedCount}</span>
      </button>
    ` : ''}
  `;

  const catChips = QUICK_CATEGORIES.filter((c) => c.id === 'all' || counts[c.id] > 0)
    .map((c) => {
      const active = state.activeCategory === c.id && state.statusFilter === 'all';
      const cnt = c.id === 'all' ? basePins.length : counts[c.id] || 0;
      return `
        <button data-cat-chip="${c.id}" class="cat-chip ${active ? 'active' : ''}">
          <span>${c.emoji}</span>
          <span>${c.label}</span>
          <span class="opacity-70 text-[10px]">${cnt}</span>
        </button>
      `;
    })
    .join('');

  container.innerHTML = statusChips + catChips;
  container.querySelectorAll('[data-status-chip]').forEach((btn) => {
    btn.addEventListener('click', () => selectStatusFilter(btn.dataset.statusChip));
  });
  container.querySelectorAll('[data-cat-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.catChip === 'all') state.statusFilter = 'all';
      selectCategory(btn.dataset.catChip);
    });
  });
}

function renderDistrictBanner() {
  const banner = document.getElementById('district-banner');
  if (state.activeDistrictId === 'all') {
    banner.classList.add('hidden');
    return;
  }
  const dist = getDistrictMap()[state.activeDistrictId];
  if (!dist) {
    banner.classList.add('hidden');
    return;
  }
  const distPins = getFilteredCityPins(dist.cityId);
  banner.classList.remove('hidden');
  banner.innerHTML = `
    <div class="flex items-start justify-between gap-2">
      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <span class="text-base">${esc(dist.emoji)}</span>
          <span class="font-display font-bold text-sm text-slate-900">${esc(dist.name)}</span>
          ${dist.jpName ? `<span class="text-[11px] text-slate-400">${esc(dist.jpName)}</span>` : ''}
          <span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full text-white" style="background:${esc(dist.color)}">${distPins.length} pin</span>
        </div>
        <p class="text-[11px] text-slate-600 mt-0.5 line-clamp-2">${esc(dist.summary)}</p>
      </div>
      <button id="btn-clear-district" class="shrink-0 text-[11px] font-semibold text-slate-500 hover:text-slate-900 px-2 py-1 rounded-lg hover:bg-slate-100">
        Tümü
      </button>
    </div>
    ${distPins.length ? `
      <div class="flex gap-1.5 overflow-x-auto no-scrollbar mt-2 pt-2 border-t border-slate-100">
        ${distPins
          .slice(0, 15)
          .map(
            (p) => `
          <button data-banner-pin="${esc(p.id)}" class="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold ${
              state.selectedPinId === p.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }">
            <span>${store.isVisited(p.id) ? '✓' : (CATEGORY_META[p.category] || CATEGORY_META.landmark).emoji}</span>
            <span class="max-w-[130px] truncate">${esc(p.name)}</span>
          </button>
        `
          )
          .join('')}
      </div>
    ` : ''}
  `;

  banner.querySelector('#btn-clear-district')?.addEventListener('click', () => selectDistrict('all'));
  banner.querySelectorAll('[data-banner-pin]').forEach((btn) => {
    btn.addEventListener('click', () => selectPin(btn.dataset.bannerPin));
  });
}

function renderPanelContent() {
  const container = document.getElementById('panel-content');
  if (state.searchQuery.trim() && state.desktopTab === 'districts') {
    container.innerHTML = renderSearchResultsHTML();
    bindGuideInteractions(container);
    return;
  }

  if (state.desktopTab === 'districts') {
    container.innerHTML = renderDistrictsTabHTML();
    bindDistrictsInteractions(container);
  } else if (state.desktopTab === 'guide') {
    container.innerHTML = renderGuideTabHTML();
    bindGuideInteractions(container);
  } else if (state.desktopTab === 'diary') {
    container.innerHTML = renderDiaryTabHTML();
    bindDiaryInteractions(container);
  } else if (state.desktopTab === 'detail') {
    if (state.selectedPinId && getPinMap()[state.selectedPinId]) {
      container.innerHTML = renderPinDetailHTML(getPinMap()[state.selectedPinId]);
    } else if (state.selectedRouteId) {
      const route = state.data.routes.find((r) => r.id === state.selectedRouteId);
      container.innerHTML = route ? renderRouteDetailHTML(route) : renderEmptyDetailHTML();
    } else {
      container.innerHTML = renderEmptyDetailHTML();
    }
    bindDetailInteractions(container);
  }
}

/* ---------------- INSTANT SEARCH (DESKTOP & MOBILE MAP) ---------------- */

function searchAllCities(query) {
  const q = (query || '').trim().toLocaleLowerCase('tr-TR');
  if (!q) return [];
  const distMap = getDistrictMap();
  const cityMap = Object.fromEntries(state.data.cities.map((c) => [c.id, c]));
  return state.data.pins.filter((p) => {
    const dist = distMap[p.districtId];
    const city = cityMap[p.cityId];
    const hay = `${p.name} ${p.subtitle || ''} ${p.summary || ''} ${p.address || ''} ${p.hours || ''} ${dist?.name || ''} ${city?.name || ''} ${(p.highlights || []).map((h) => h.title + ' ' + h.detail).join(' ')}`.toLocaleLowerCase('tr-TR');
    return hay.includes(q);
  });
}

function renderSearchResultsHTML() {
  const matches = searchAllCities(state.searchQuery);
  const distMap = getDistrictMap();
  const cityMap = Object.fromEntries(state.data.cities.map((c) => [c.id, c]));

  if (!matches.length) {
    return `<div class="text-center py-10 text-xs text-slate-500">“${esc(state.searchQuery)}” için eşleşen yer bulunamadı.</div>`;
  }

  return `
    <div class="mb-2.5 flex items-center justify-between">
      <span class="text-xs font-bold text-slate-600">Arama Sonuçları (${matches.length} yer)</span>
    </div>
    <div class="space-y-2">
      ${matches
        .slice(0, 60)
        .map((p) => {
          const dist = distMap[p.districtId];
          const city = cityMap[p.cityId];
          const cat = CATEGORY_META[p.category] || CATEGORY_META.landmark;
          const distM = getPinDistance(p);
          return `
            <button data-timeline-pin="${esc(p.id)}" class="w-full text-left p-3 rounded-2xl bg-white border border-slate-200 hover:border-[#C54027] transition">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">${esc(city?.emoji || '')} ${esc(city?.name || '')} • ${esc(dist?.name || '')}</span>
                <div class="flex items-center gap-1">
                  ${distM != null && distM < 50000 ? `<span class="text-[10px] font-bold text-blue-600">📍 ${formatDistance(distM)}</span>` : ''}
                  ${store.isFavorite(p.id) ? `<span class="text-[10px]">⭐</span>` : ''}
                  ${store.isVisited(p.id) ? `<span class="text-[10px] text-emerald-600 font-bold">✓</span>` : ''}
                  <span class="text-[10px] font-semibold text-slate-400">${cat.emoji} ${cat.label}</span>
                </div>
              </div>
              <div class="font-display font-bold text-sm text-slate-900 mt-1">${esc(p.name)}</div>
              <div class="text-xs text-slate-600 mt-0.5 line-clamp-2">${esc(p.summary)}</div>
            </button>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderMobileSearchDropdown(query) {
  const resultsEl = document.getElementById('mobile-search-results');
  const q = (query || '').trim();
  if (!q) {
    resultsEl.classList.add('hidden');
    resultsEl.innerHTML = '';
    return;
  }

  const matches = searchAllCities(q);
  const distMap = getDistrictMap();
  const cityMap = Object.fromEntries(state.data.cities.map((c) => [c.id, c]));

  resultsEl.classList.remove('hidden');
  if (!matches.length) {
    resultsEl.innerHTML = `<div class="p-3 text-center text-xs text-slate-500">Eşleşen yer bulunamadı.</div>`;
    return;
  }

  resultsEl.innerHTML = matches
    .slice(0, 14)
    .map((p) => {
      const city = cityMap[p.cityId];
      const dist = distMap[p.districtId];
      const cat = CATEGORY_META[p.category] || CATEGORY_META.landmark;
      return `
        <button data-mobile-search-pin="${esc(p.id)}" class="w-full text-left p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-bold text-slate-900 truncate">${cat.emoji} ${esc(p.name)}</div>
            <div class="text-[10px] text-slate-500 truncate">${esc(city?.emoji || '')} ${esc(city?.name || '')} • ${esc(dist?.name || '')}</div>
          </div>
          <span class="text-[10px] font-bold text-[#C54027] shrink-0">Git →</span>
        </button>
      `;
    })
    .join('');

  resultsEl.querySelectorAll('[data-mobile-search-pin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeMobileSearch();
      selectPin(btn.dataset.mobileSearchPin, { switchToMap: true });
    });
  });
}

function openMobileSearch() {
  const bar = document.getElementById('mobile-search-bar');
  const inp = document.getElementById('mobile-search-input');
  bar.classList.remove('hidden');
  inp.value = state.searchQuery || '';
  inp.focus();
  if (inp.value.trim()) renderMobileSearchDropdown(inp.value);
}

function closeMobileSearch() {
  const bar = document.getElementById('mobile-search-bar');
  const resultsEl = document.getElementById('mobile-search-results');
  bar.classList.add('hidden');
  resultsEl.classList.add('hidden');
}

/* ---------------- TAB 1: SEMTLER ---------------- */

function renderDistrictsTabHTML() {
  const city = getActiveCity();
  const cityDists = getCityDistricts();
  const cityPins = getCityPins();
  const cityRoutes = getCityRoutes();
  const visitedCount = cityPins.filter((p) => store.isVisited(p.id)).length;
  const favCount = cityPins.filter((p) => store.isFavorite(p.id)).length;

  const cityHeaderCard = `
    <div class="p-3.5 rounded-2xl bg-[#192F3A] text-white mb-3.5 shadow-sm space-y-2">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5">
          <span class="text-lg">${esc(city.emoji)}</span>
          <h2 class="font-display font-extrabold text-base">${esc(city.name)}</h2>
          <span class="text-xs text-slate-300">${esc(city.jpName)}</span>
        </div>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/15">${esc(city.region || '')}</span>
      </div>
      <p class="text-[11px] text-slate-200 leading-relaxed">${esc(city.summary)}</p>

      ${city.intercity ? `
        <div class="p-2.5 rounded-xl bg-white/10 border border-white/10 text-[11px] text-slate-100 leading-snug">
          <div class="font-bold text-amber-300 flex items-center justify-between">
            <span>🚅 → ${esc(city.intercity.nextCity)}</span>
            <span>${esc(city.intercity.duration)}${city.intercity.fareYen ? ` • ¥${city.intercity.fareYen}` : ''}</span>
          </div>
          <div class="text-slate-200 mt-0.5">${esc(city.intercity.tip)}</div>
        </div>
      ` : ''}

      <div class="grid grid-cols-4 gap-1.5 pt-0.5 text-center">
        <div class="py-1.5 rounded-xl bg-white/10">
          <div class="font-display font-extrabold text-sm">${cityPins.length}</div>
          <div class="text-[10px] text-slate-300">Pin</div>
        </div>
        <div class="py-1.5 rounded-xl bg-white/10">
          <div class="font-display font-extrabold text-sm text-emerald-300">${visitedCount}</div>
          <div class="text-[10px] text-slate-300">Gidildi ✓</div>
        </div>
        <div class="py-1.5 rounded-xl bg-white/10">
          <div class="font-display font-extrabold text-sm text-amber-300">${favCount}</div>
          <div class="text-[10px] text-slate-300">Favori ⭐</div>
        </div>
        <div class="py-1.5 rounded-xl bg-white/10">
          <div class="font-display font-extrabold text-sm">${cityRoutes.length}</div>
          <div class="text-[10px] text-slate-300">Rota</div>
        </div>
      </div>
    </div>
  `;

  const cards = cityDists
    .map((d) => {
      const dPins = cityPins.filter((p) => p.districtId === d.id);
      const dVisited = dPins.filter((p) => store.isVisited(p.id)).length;
      const isActive = state.activeDistrictId === d.id;
      const previewPins = dPins.slice(0, 4);
      const moreCount = Math.max(0, dPins.length - previewPins.length);

      return `
        <div class="rounded-2xl bg-white border ${isActive ? 'border-[#C54027] ring-2 ring-[#C54027]/15' : 'border-[#E5E3DA]'} shadow-xs overflow-hidden transition">
          <button data-open-district="${esc(d.id)}" class="w-full text-left p-3.5 hover:bg-[#FAF9F5] transition">
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2.5 min-w-0">
                <div class="w-10 h-10 rounded-2xl flex items-center justify-center text-lg border border-black/5 shrink-0" style="background:${esc(d.color)}18">
                  ${esc(d.emoji)}
                </div>
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <h3 class="font-display font-bold text-sm text-slate-900 truncate">${esc(d.name)}</h3>
                    <span class="text-[10px] font-bold px-2 py-0.5 rounded-full text-white shrink-0" style="background:${esc(d.color)}">${dPins.length}</span>
                    ${dVisited > 0 ? `<span class="text-[10px] font-bold text-emerald-600 shrink-0">✓${dVisited}</span>` : ''}
                  </div>
                  ${d.jpName ? `<div class="text-[11px] text-slate-400">${esc(d.jpName)}</div>` : ''}
                </div>
              </div>
              <span class="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 bg-[#F3F2EC] px-2.5 py-1.5 rounded-xl shrink-0">
                Harita <i data-lucide="arrow-up-right" class="w-3.5 h-3.5"></i>
              </span>
            </div>
            <p class="text-xs text-slate-600 leading-relaxed mt-2">${esc(d.summary)}</p>
          </button>

          ${previewPins.length ? `
            <div class="px-3 pb-3 pt-1 space-y-1.5 border-t border-slate-100 bg-[#FAF9F5]">
              ${previewPins
                .map((p) => {
                  const cat = CATEGORY_META[p.category] || CATEGORY_META.landmark;
                  const distM = getPinDistance(p);
                  return `
                    <button data-card-pin="${esc(p.id)}" class="w-full flex items-center justify-between gap-2 p-2 rounded-xl bg-white border border-slate-200/70 hover:border-slate-300 transition text-left ${store.isVisited(p.id) ? 'opacity-65' : ''}">
                      <div class="flex items-center gap-2 min-w-0">
                        <span class="text-sm shrink-0">${store.isVisited(p.id) ? '✅' : cat.emoji}</span>
                        <div class="min-w-0">
                          <div class="text-xs font-bold text-slate-900 truncate">${store.isFavorite(p.id) ? '⭐ ' : ''}${esc(p.name)}</div>
                          <div class="text-[11px] text-slate-500 truncate">${distM != null && distM < 50000 ? `📍 ${formatDistance(distM)} • ` : ''}${esc(p.summary)}</div>
                        </div>
                      </div>
                      <i data-lucide="chevron-right" class="w-3.5 h-3.5 text-slate-400 shrink-0"></i>
                    </button>
                  `;
                })
                .join('')}
              ${moreCount > 0 ? `
                <button data-show-all-dist="${esc(d.id)}" class="w-full py-1.5 rounded-xl text-[11px] font-bold text-[#C54027] hover:bg-rose-50 transition">
                  +${moreCount} yer daha — Tüm ${esc(d.name)} listesini gör →
                </button>
              ` : ''}
            </div>
          ` : ''}
        </div>
      `;
    })
    .join('');

  return `
    ${cityHeaderCard}
    <div class="flex items-center justify-between mb-2.5">
      <h3 class="font-display font-bold text-xs uppercase tracking-wider text-slate-500">${esc(city.name)} Semtleri</h3>
      <div class="flex items-center gap-1.5">
        <button id="btn-add-pin-panel" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition">
          <i data-lucide="map-pin-plus" class="w-3.5 h-3.5"></i> Pin
        </button>
        <button id="btn-add-district" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#FFF1EE] hover:bg-rose-100 text-[#C54027] border border-[#F6C5BB] text-xs font-bold transition">
          <i data-lucide="plus" class="w-3.5 h-3.5"></i> Semt
        </button>
      </div>
    </div>
    <div class="space-y-3">${cards}</div>
  `;
}

function bindDistrictsInteractions(container) {
  container.querySelectorAll('[data-open-district]').forEach((btn) => {
    btn.addEventListener('click', () => selectDistrict(btn.dataset.openDistrict, { switchToMap: true }));
  });
  container.querySelectorAll('[data-card-pin]').forEach((btn) => {
    btn.addEventListener('click', () => selectPin(btn.dataset.cardPin, { switchToMap: true }));
  });
  container.querySelectorAll('[data-show-all-dist]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeDistrictId = btn.dataset.showAllDist;
      state.desktopTab = 'guide';
      state.guideViewMode = 'list';
      const dist = getDistrictMap()[state.activeDistrictId];
      if (dist) mapEngine.focusDistrict(dist, getCityPins());
      renderAll();
    });
  });
  container.querySelector('#btn-add-district')?.addEventListener('click', () => openAddDistrictModal());
  container.querySelector('#btn-add-pin-panel')?.addEventListener('click', () => startQuickAddPinFlow());
}

/* ---------------- TAB 2: LİSTE / GÜN GÜN PLAN / YAKINIMDA ---------------- */

function renderPinCardHTML(pin, distMap, { showDayAssign = false } = {}) {
  const dist = distMap[pin.districtId];
  const cat = CATEGORY_META[pin.category] || CATEGORY_META.landmark;
  const isVisited = store.isVisited(pin.id);
  const isFav = store.isFavorite(pin.id);
  const hasNote = (pin.highlights || []).some((h) => h.title.includes('Not'));
  const hasTax = (pin.highlights || []).some((h) => h.type === 'tax-free');
  const distM = getPinDistance(pin);

  return `
    <div class="rounded-2xl bg-white border ${
      state.selectedPinId === pin.id ? 'border-[#C54027] ring-2 ring-[#C54027]/15' : 'border-[#E5E3DA]'
    } hover:border-slate-300 transition overflow-hidden ${isVisited ? 'opacity-70' : ''}">
      <button data-timeline-pin="${esc(pin.id)}" class="w-full text-left p-3">
        <div class="flex items-start gap-2.5">
          <div class="w-8 h-8 rounded-xl text-white font-display font-bold text-sm flex items-center justify-center shrink-0 mt-0.5" style="background:${isVisited ? '#10B981' : esc(dist?.color || '#C54027')}">
            ${isVisited ? '✓' : cat.emoji}
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex items-center justify-between gap-1.5 flex-wrap">
              <span class="text-[10px] font-bold px-2 py-0.5 rounded-full" style="background:${esc(dist?.color || '#192F3A')}18; color:${esc(dist?.color || '#192F3A')}">
                ${esc(dist?.name || pin.districtId)}
              </span>
              <div class="flex items-center gap-1 flex-wrap">
                ${distM != null && distM < 50000 ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700">📍 ${formatDistance(distM)}</span>` : ''}
                ${isFav ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-50 text-amber-700">⭐</span>` : ''}
                ${pin.priceLevel ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600">${esc(pin.priceLevel)}</span>` : ''}
                ${hasTax ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700">🏷️ Tax-Free</span>` : ''}
                ${hasNote ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-700">💬 Notlu</span>` : ''}
              </div>
            </div>
            <h4 class="font-display font-bold text-sm text-slate-900 mt-1 ${isVisited ? 'line-through decoration-emerald-500' : ''}">${esc(pin.name)}</h4>
            ${pin.hours ? `<div class="text-[10px] text-slate-500 mt-0.5">🕒 ${esc(pin.hours)}</div>` : ''}
            <p class="text-xs text-slate-600 mt-0.5 line-clamp-2 leading-relaxed">${esc(pin.summary)}</p>
          </div>
        </div>
      </button>
      ${showDayAssign ? `
        <div class="px-3 py-1.5 bg-[#FAF9F5] border-t border-slate-100 flex items-center justify-between gap-2">
          <span class="text-[10px] font-semibold text-slate-500">Güne ata:</span>
          <select data-assign-day="${esc(pin.id)}" class="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700">
            <option value="0" ${!pin.day ? 'selected' : ''}>📌 Havuz</option>
            ${Array.from({ length: 10 }, (_, i) => i + 1)
              .map((d) => `<option value="${d}" ${pin.day === d ? 'selected' : ''}>Gün ${d}</option>`)
              .join('')}
          </select>
        </div>
      ` : ''}
    </div>
  `;
}

function renderGuideTabHTML() {
  const city = getActiveCity();
  const distMap = getDistrictMap();
  const filtered = getFilteredCityPins();
  const activeDist = state.activeDistrictId !== 'all' ? distMap[state.activeDistrictId] : null;

  const modeSwitcher = `
    <div class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F1F0EA] mb-3">
      <button data-guide-mode="list" class="py-1.5 rounded-lg text-[11px] font-bold transition ${state.guideViewMode === 'list' ? 'bg-white text-[#C54027] shadow-xs' : 'text-slate-600'}">
        📋 Liste (${filtered.length})
      </button>
      <button data-guide-mode="itinerary" class="py-1.5 rounded-lg text-[11px] font-bold transition ${state.guideViewMode === 'itinerary' ? 'bg-white text-[#C54027] shadow-xs' : 'text-slate-600'}">
        📅 Gün Planı
      </button>
      <button data-guide-mode="nearby" class="py-1.5 rounded-lg text-[11px] font-bold transition ${state.guideViewMode === 'nearby' ? 'bg-white text-[#C54027] shadow-xs' : 'text-slate-600'}">
        📍 Yakınımda
      </button>
    </div>
  `;

  const hasActiveFilters = state.activeDistrictId !== 'all' || state.activeCategory !== 'all' || state.statusFilter !== 'all';
  const headerInfo = `
    <div class="flex items-center justify-between gap-2 mb-2.5">
      <div class="text-xs font-bold text-slate-700">
        ${esc(city.emoji)} ${activeDist ? esc(activeDist.name) : `Tüm ${esc(city.name)}`} • <span class="text-[#C54027]">${filtered.length} yer</span>
      </div>
      ${hasActiveFilters ? `
        <button id="btn-reset-list-filters" class="text-[11px] font-bold text-slate-500 hover:text-slate-900 underline">Filtreleri Temizle</button>
      ` : ''}
    </div>
  `;

  // MODE 3: NEARBY (GPS)
  if (state.guideViewMode === 'nearby') {
    if (!state.userLocation) {
      return `
        ${modeSwitcher}
        <div class="p-6 text-center rounded-2xl bg-white border border-[#E5E3DA] space-y-3">
          <div class="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
            <i data-lucide="locate-fixed" class="w-6 h-6"></i>
          </div>
          <div>
            <h3 class="font-display font-bold text-sm text-slate-900">Çevrimdışı GPS Mesafe Sıralaması</h3>
            <p class="text-xs text-slate-500 mt-1 leading-relaxed">
              Uçak modunda bile telefonunun GPS çipi çalışır. Konumunu aç, etrafındaki kafe/ramen/gezi noktalarını mesafeye göre sıralayalım.
            </p>
          </div>
          <button id="btn-enable-gps-nearby" class="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold">
            📍 GPS Konumumu Aç
          </button>
        </div>
      `;
    }

    const sortedByDist = [...filtered]
      .map((p) => ({ pin: p, dist: distanceMeters(state.userLocation.lat, state.userLocation.lng, p.lat, p.lng) }))
      .sort((a, b) => a.dist - b.dist);

    if (!sortedByDist.length) {
      return `${modeSwitcher}${headerInfo}<div class="p-6 text-center rounded-2xl bg-white border border-slate-200 text-xs text-slate-500">Bu filtrede yer yok.</div>`;
    }

    return `
      ${modeSwitcher}
      <div class="mb-2.5 px-3 py-2 rounded-xl bg-blue-50 border border-blue-200 text-[11px] text-blue-800 flex items-center justify-between">
        <span>📍 GPS aktif — en yakından uzağa sıralandı</span>
        <button id="btn-enable-gps-nearby" class="font-bold underline">Yenile</button>
      </div>
      <div class="space-y-2">${sortedByDist.map((x) => renderPinCardHTML(x.pin, distMap)).join('')}</div>
    `;
  }

  // MODE 2: DAY-BY-DAY ITINERARY
  if (state.guideViewMode === 'itinerary') {
    const cityRoutes = getCityRoutes();
    const plannedMap = new Map();
    const poolPins = [];

    for (const p of filtered) {
      if (p.day && p.day > 0) {
        if (!plannedMap.has(p.day)) plannedMap.set(p.day, []);
        plannedMap.get(p.day).push(p);
      } else {
        poolPins.push(p);
      }
    }

    const sortedDays = [...plannedMap.keys()].sort((a, b) => a - b);

    const daysHTML = sortedDays.length
      ? sortedDays
          .map((dayNum) => {
            const dPins = plannedMap.get(dayNum);
            const dVisited = dPins.filter((p) => store.isVisited(p.id)).length;
            const dRoutes = cityRoutes.filter((r) => r.day === dayNum);
            const totalRouteMin = dRoutes.reduce((s, r) => s + (r.durationMin || 0), 0);

            return `
              <div class="space-y-2 mb-4">
                <div class="px-3 py-2 rounded-xl bg-[#192F3A] text-white flex items-center justify-between gap-2">
                  <div class="font-display font-bold text-xs">📅 ${esc(city.name)} • Gün ${dayNum}</div>
                  <div class="text-[10px] text-slate-200 flex items-center gap-2">
                    <span>${dPins.length} durak</span>
                    <span>✓ ${dVisited}/${dPins.length}</span>
                    ${totalRouteMin ? `<span>🚇 ~${totalRouteMin} dk</span>` : ''}
                  </div>
                </div>
                <div class="space-y-2">
                  ${dPins.map((p) => renderPinCardHTML(p, distMap, { showDayAssign: true })).join('')}
                </div>
              </div>
            `;
          })
          .join('')
      : `<div class="p-4 rounded-2xl bg-white border border-dashed border-slate-300 text-center text-xs text-slate-500 mb-4">
          ${esc(city.name)} için henüz güne atanmış durak yok. Aşağıdaki havuzdan istediğin yerleri <strong>Gün 1, Gün 2...</strong> olarak seçerek günlük rota oluşturabilirsin!
        </div>`;

    const poolHTML = poolPins.length
      ? `
        <details ${sortedDays.length === 0 ? 'open' : ''} class="mt-2">
          <summary class="cursor-pointer px-3 py-2 rounded-xl bg-[#F3F2EC] border border-[#E5E3DA] text-xs font-bold text-slate-700 flex items-center justify-between">
            <span>📌 Henüz Güne Atanmamış Havuz (${poolPins.length} yer)</span>
            <span class="text-[10px] text-slate-500">Aç / Kapat</span>
          </summary>
          <div class="space-y-2 mt-2">
            ${poolPins.map((p) => renderPinCardHTML(p, distMap, { showDayAssign: true })).join('')}
          </div>
        </details>
      `
      : '';

    return `${modeSwitcher}${headerInfo}${daysHTML}${poolHTML}`;
  }

  // MODE 1: STANDARD LIST
  if (!filtered.length) {
    return `${modeSwitcher}${headerInfo}<div class="p-6 text-center rounded-2xl bg-white border border-slate-200 text-xs text-slate-500">Bu filtrede kayıtlı yer yok.</div>`;
  }

  return `${modeSwitcher}${headerInfo}<div class="space-y-2">${filtered.map((p) => renderPinCardHTML(p, distMap)).join('')}</div>`;
}

function bindGuideInteractions(container) {
  container.querySelectorAll('[data-guide-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.guideViewMode = btn.dataset.guideMode;
      renderPanelContent();
      refreshIcons();
    });
  });

  container.querySelector('#btn-enable-gps-nearby')?.addEventListener('click', () => {
    triggerGPSLocate({ flyTo: false });
  });

  container.querySelector('#btn-reset-list-filters')?.addEventListener('click', () => {
    state.activeDistrictId = 'all';
    state.activeCategory = 'all';
    state.statusFilter = 'all';
    renderAll();
  });

  container.querySelectorAll('[data-timeline-pin]').forEach((btn) => {
    btn.addEventListener('click', () => selectPin(btn.dataset.timelinePin, { switchToMap: true }));
  });

  container.querySelectorAll('[data-assign-day]').forEach((sel) => {
    sel.addEventListener('change', async (e) => {
      const pinId = e.currentTarget.dataset.assignDay;
      const day = Number(e.currentTarget.value);
      state.data = await store.updatePin(pinId, { day });
      renderAll();
      showToast(day > 0 ? `📅 Gün ${day} planına eklendi!` : '📌 Havuza alındı');
    });
  });
}

/* ---------------- TAB 3: GÜNLÜK + ---------------- */

function renderDiaryTabHTML() {
  const city = getActiveCity();
  const canUseAI = (Boolean(state.settings.geminiApiKey) || store.serverAvailable) && navigator.onLine;
  const cityEntries = [...(state.data.diaryEntries || [])]
    .filter((e) => !e.cityId || e.cityId === city.id)
    .reverse();

  const historyHTML = cityEntries.length
    ? cityEntries
        .map((entry) => {
          const pinMap = getPinMap();
          const pinChips = (entry.createdPinIds || [])
            .map((pid) => pinMap[pid])
            .filter(Boolean)
            .map(
              (p) => `
              <button data-history-pin="${esc(p.id)}" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700">
                <span>${p.order}.</span>
                <span class="max-w-[140px] truncate">${esc(p.name)}</span>
              </button>
            `
            )
            .join('');

          return `
            <div class="p-3.5 rounded-2xl bg-white border border-[#E5E3DA] space-y-2">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-bold text-slate-900">Gün ${entry.day} • ${esc(entry.summary || 'Günlük Kaydı')}</span>
                <span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">${entry.source === 'ai' ? '✨ Gemini AI' : '📌 Kayıtlı'}</span>
              </div>
              <p class="text-xs text-slate-600 leading-relaxed italic">“${esc(entry.rawText)}”</p>
              ${pinChips ? `<div class="flex flex-wrap gap-1.5 pt-1">${pinChips}</div>` : ''}
            </div>
          `;
        })
        .join('')
    : `<div class="p-4 rounded-2xl bg-white border border-dashed border-slate-300 text-center text-xs text-slate-500">
        ${esc(city.name)} için yeni bir günlük notu yazıp haritaya pin ekleyebilirsin!
      </div>`;

  return `
    <div class="space-y-4">
      <div class="p-4 rounded-2xl bg-white border border-[#E5E3DA] shadow-xs space-y-3">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h2 class="font-display font-bold text-sm text-slate-900 flex items-center gap-1.5">
              <span>${esc(city.emoji)}</span>
              <span>${esc(city.name)} Günlüğü Ekle</span>
            </h2>
            <p class="text-[11px] text-slate-500 mt-0.5">7 şehirde hem çevrimdışı hem Gemini AI ile çalışır.</p>
          </div>
          <select id="diary-day-select" class="px-2.5 py-1.5 rounded-xl bg-[#F3F2EC] text-xs font-bold text-slate-800">
            ${Array.from({ length: 10 }, (_, i) => i + 1)
              .map((d) => `<option value="${d}" ${state.diaryDay === d ? 'selected' : ''}>Gün ${d}</option>`)
              .join('')}
          </select>
        </div>

        <textarea
          id="diary-textarea"
          rows="5"
          placeholder="${esc(city.name)} içinde nereye gittin, neye bindin, nerede indin, hangi mağazada vergi iadesi / indirim vardı?"
          class="w-full p-3 rounded-xl bg-[#FAF9F5] border border-[#E5E3DA] text-xs text-slate-900 leading-relaxed focus:outline-none focus:bg-white focus:border-[#C54027] resize-none"
        >${esc(state.diaryDraft)}</textarea>

        <div class="grid grid-cols-1 gap-2">
          <button id="btn-parse-ai" ${state.isParsing ? 'disabled' : ''} class="w-full py-2.5 px-4 rounded-xl bg-[#C54027] hover:opacity-95 disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition">
            <i data-lucide="sparkles" class="w-4 h-4"></i>
            <span>${
              state.isParsing
                ? 'Haritaya İşleniyor...'
                : canUseAI
                ? `Gemini AI ile ${city.name} Haritasına Ekle`
                : `${city.name} Haritasına Ekle (Çevrimdışı)`
            }</span>
          </button>

          <div class="grid grid-cols-2 gap-2">
            <button id="btn-diary-quick-pin" class="py-2 px-3 rounded-xl bg-[#FAF9F5] hover:bg-[#F1F0EA] text-slate-800 border border-[#E5E3DA] text-xs font-bold transition">
              📍 Haritadan Pin Ekle
            </button>
            <button id="btn-diary-add-district" class="py-2 px-3 rounded-xl bg-[#FAF9F5] hover:bg-[#F1F0EA] text-slate-800 border border-[#E5E3DA] text-xs font-bold transition">
              ＋ Yeni Semt Ekle
            </button>
          </div>
        </div>
      </div>

      <div>
        <h3 class="font-display font-bold text-xs uppercase tracking-wider text-slate-500 mb-2">${esc(city.name)} Günlük Geçmişi (${cityEntries.length})</h3>
        <div class="space-y-2.5">${historyHTML}</div>
      </div>
    </div>
  `;
}

function bindDiaryInteractions(container) {
  container.querySelector('#diary-textarea')?.addEventListener('input', (e) => {
    state.diaryDraft = e.target.value;
  });
  container.querySelector('#diary-day-select')?.addEventListener('change', (e) => {
    state.diaryDay = Number(e.target.value);
  });
  container.querySelector('#btn-parse-ai')?.addEventListener('click', () => {
    const canUseAI = (Boolean(state.settings.geminiApiKey) || store.serverAvailable) && navigator.onLine;
    handleDiarySubmit({ useGemini: canUseAI });
  });
  container.querySelector('#btn-diary-quick-pin')?.addEventListener('click', () => startQuickAddPinFlow());
  container.querySelector('#btn-diary-add-district')?.addEventListener('click', () => openAddDistrictModal());
  container.querySelectorAll('[data-history-pin]').forEach((btn) => {
    btn.addEventListener('click', () => selectPin(btn.dataset.historyPin, { switchToMap: true }));
  });
}

async function handleDiarySubmit({ useGemini }) {
  const rawText = (state.diaryDraft || '').trim();
  if (rawText.length < 5) {
    showToast('Lütfen en az bir cümle günlük notu yaz.');
    return;
  }

  state.isParsing = true;
  renderPanelContent();
  refreshIcons();

  try {
    let result;
    let source = 'local';

    if (useGemini && navigator.onLine && (state.settings.geminiApiKey || store.serverAvailable)) {
      try {
        result = await parseDiaryWithGemini({
          rawText,
          cityId: state.activeCityId,
          day: state.diaryDay,
          apiKey: state.settings.geminiApiKey,
          currentTrip: state.data,
          serverAvailable: store.serverAvailable,
        });
        source = 'ai';
      } catch (aiErr) {
        console.warn('[TabiPin] Gemini parse failed, falling back to offline parser:', aiErr);
        result = parseDiaryLocally({
          rawText,
          cityId: state.activeCityId,
          day: state.diaryDay,
          currentTrip: state.data,
        });
        source = 'local';
      }
    } else {
      result = parseDiaryLocally({
        rawText,
        cityId: state.activeCityId,
        day: state.diaryDay,
        currentTrip: state.data,
      });
      source = 'local';
    }

    const existingDistIds = new Set(state.data.districts.map((d) => d.id));
    const newDistricts = [];
    for (const nd of result.newDistricts || []) {
      if (!existingDistIds.has(nd.id)) {
        newDistricts.push({ ...nd, cityId: nd.cityId || state.activeCityId });
        existingDistIds.add(nd.id);
      }
    }

    const diaryId = `diary-${Date.now().toString(36)}`;
    const newPins = [];
    const createdPinIds = [];

    for (const np of result.newPins || []) {
      const targetCityId = np.cityId || state.activeCityId;
      const maxCityOrder = Math.max(0, ...state.data.pins.filter((p) => p.cityId === targetCityId).map((p) => p.order || 0));
      const pinObj = {
        ...np,
        cityId: targetCityId,
        order: maxCityOrder + newPins.length + 1,
        day: np.day || state.diaryDay,
        origin: 'diary',
        diaryEntryId: diaryId,
      };
      newPins.push(pinObj);
      createdPinIds.push(pinObj.id);
    }

    const newRoutes = (result.newRoutes || []).map((nr) => ({
      ...nr,
      cityId: nr.cityId || state.activeCityId,
      day: nr.day || state.diaryDay,
    }));

    const diaryEntry = {
      id: diaryId,
      cityId: state.activeCityId,
      day: state.diaryDay,
      createdAt: new Date().toISOString(),
      source,
      rawText,
      summary: result.entrySummary || `${createdPinIds.length} yeni durak`,
      createdPinIds,
    };

    state.data = await store.addDiaryBundle({ newDistricts, newPins, newRoutes, diaryEntry });
    state.diaryDraft = '';
    state.isParsing = false;

    const firstNewPin = state.data.pins.find((p) => p.id === createdPinIds[0]);
    if (firstNewPin) {
      state.activeCityId = firstNewPin.cityId;
      state.activeDistrictId = firstNewPin.districtId;
      selectPin(firstNewPin.id, { switchToMap: true });
    } else {
      renderAll();
    }
    showToast(`✓ ${createdPinIds.length} yeni pin eklendi!`);
  } catch (err) {
    console.error(err);
    state.isParsing = false;
    renderPanelContent();
    refreshIcons();
    showToast(`Hata: ${err.message}`, 4000);
  }
}

/* ---------------- PIN & ROUTE DETAILS ---------------- */

function renderPinDetailHTML(pin) {
  const city = state.data.cities.find((c) => c.id === pin.cityId) || getActiveCity();
  const dist = getDistrictMap()[pin.districtId];
  const cat = CATEGORY_META[pin.category] || CATEGORY_META.landmark;
  const distPins = getCityPins(pin.cityId).filter((p) => p.districtId === pin.districtId);
  const idx = distPins.findIndex((p) => p.id === pin.id);
  const prevPin = idx > 0 ? distPins[idx - 1] : null;
  const nextPin = idx >= 0 && idx < distPins.length - 1 ? distPins[idx + 1] : null;

  const isVisited = store.isVisited(pin.id);
  const isFav = store.isFavorite(pin.id);
  const distM = getPinDistance(pin);

  const incomingRoute = state.data.routes.find((r) => r.toPinId === pin.id);
  const outgoingRoute = state.data.routes.find((r) => r.fromPinId === pin.id);

  const stepsHTML = (pin.howToGetHere?.steps || [])
    .map((st) => {
      const modeEmoji = st.mode === 'walk' ? '🚶' : st.mode === 'transfer' ? '🔄' : st.mode === 'bus' ? '🚌' : st.mode === 'train' ? '🚅' : '🚇';
      return `
        <div class="relative pl-5 pb-3 last:pb-0 border-l-2" style="border-color:${esc(st.lineColor || '#94A3B8')}">
          <span class="absolute -left-[7px] top-0.5 w-3 h-3 rounded-full border-2 border-white shadow-xs" style="background:${esc(st.lineColor || '#64748B')}"></span>
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-bold text-slate-900">${modeEmoji} ${esc(st.lineName)}</span>
            ${st.durationMin ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600">${st.durationMin} dk</span>` : ''}
          </div>
          <div class="text-xs text-slate-700 mt-0.5">
            <span class="font-semibold">${esc(st.from)}</span>
            <span class="text-slate-400 mx-1">→</span>
            <span class="font-semibold">${esc(st.to)}</span>
          </div>
          ${st.exit ? `<div class="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">🚪 ${esc(st.exit)}</div>` : ''}
          ${st.note ? `<p class="text-[11px] text-slate-500 mt-1 leading-snug">${esc(st.note)}</p>` : ''}
        </div>
      `;
    })
    .join('');

  const highlightsHTML = (pin.highlights || [])
    .map((h) => {
      const st = HIGHLIGHT_STYLES[h.type] || HIGHLIGHT_STYLES.tip;
      const brandsHTML =
        h.brands && h.brands.length
          ? `<div class="flex flex-wrap gap-1 mt-2">
              ${h.brands.map((b) => `<span class="px-2 py-0.5 rounded-md bg-white/90 border border-black/10 text-[11px] font-bold text-slate-800">${esc(b)}</span>`).join('')}
            </div>`
          : '';
      return `
        <div class="p-3 rounded-2xl border ${st.box}">
          <div class="flex items-center gap-1.5">
            <span class="text-sm">${st.icon}</span>
            <span class="text-[10px] font-extrabold tracking-wider ${st.badge} px-1.5 py-0.5 rounded-md">${st.label}</span>
          </div>
          <div class="font-display font-bold text-xs mt-1.5">${esc(h.title)}</div>
          <p class="text-xs opacity-90 mt-0.5 leading-relaxed">${esc(h.detail)}</p>
          ${brandsHTML}
        </div>
      `;
    })
    .join('');

  // Place-card friendly Google Maps Search URL + Transit Directions URL
  const gmapsPlaceUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${pin.name} ${city.name}`)}`;
  const gmapsDirUrl = `https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}&travelmode=transit`;

  return `
    <div class="space-y-3.5 pb-2">
      <div class="flex items-start justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold text-white" style="background:${esc(dist?.color || '#C54027')}">
            ${esc(dist?.emoji || '📍')} ${esc(dist?.name || pin.districtId)}
          </span>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cat.bg}">${cat.emoji} ${cat.label}</span>
          ${pin.day > 0 ? `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-900 text-white">📅 Gün ${pin.day}</span>` : ''}
        </div>
        <button data-close-detail class="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 shrink-0">
          <i data-lucide="x" class="w-4 h-4"></i>
        </button>
      </div>

      <div>
        <h2 class="font-display font-extrabold text-lg text-slate-900 leading-tight">${esc(pin.name)}</h2>
        ${pin.address ? `<div class="text-[11px] text-slate-500 mt-1">${esc(pin.address)}</div>` : ''}
      </div>

      <!-- Quick Field Actions: Visited / Favorite / Edit -->
      <div class="grid grid-cols-3 gap-1.5">
        <button data-toggle-visited="${esc(pin.id)}" class="py-2 px-2 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1 ${
          isVisited ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-emerald-50'
        }">
          <span>${isVisited ? '✓ Gittim' : '○ Gittim'}</span>
        </button>
        <button data-toggle-favorite="${esc(pin.id)}" class="py-2 px-2 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1 ${
          isFav ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
        }">
          <span>${isFav ? '⭐ Favori' : '☆ Favori'}</span>
        </button>
        <button data-edit-pin="${esc(pin.id)}" class="py-2 px-2 rounded-xl text-xs font-bold bg-white text-slate-700 border border-slate-200 hover:bg-slate-100 transition flex items-center justify-center gap-1">
          <span>✏️ Düzenle</span>
        </button>
      </div>

      <!-- Practical Metadata Strip (Hours, Price, Distance, Booking) -->
      ${pin.hours || pin.priceLevel || pin.bookingNote || (distM != null && distM < 50000) ? `
        <div class="p-3 rounded-2xl bg-[#FAF9F5] border border-[#E5E3DA] space-y-1.5 text-xs">
          ${distM != null && distM < 50000 ? `<div class="font-bold text-blue-700">📍 Şu anki konumuna ${formatDistance(distM)} (yaklaşık ${estimateWalkMin(distM)} dk yürüme)</div>` : ''}
          ${pin.hours ? `<div class="text-slate-700"><strong>🕒 Saatler:</strong> ${esc(pin.hours)}</div>` : ''}
          ${pin.priceLevel ? `<div class="text-slate-700"><strong>💴 Bütçe:</strong> ${esc(pin.priceLevel)}</div>` : ''}
          ${pin.bookingNote ? `<div class="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">🎟️ ${esc(pin.bookingNote)}</div>` : ''}
        </div>
      ` : ''}

      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="text-xs font-extrabold text-slate-900">Notlar, Tax-Free & İpuçları</div>
          <button id="btn-toggle-tip-form" class="text-[11px] font-bold text-[#C54027] hover:underline">+ Not / İndirim Ekle</button>
        </div>

        <form id="quick-tip-form" data-tip-pin="${esc(pin.id)}" class="hidden p-3 rounded-2xl bg-[#FAF9F5] border border-[#E5E3DA] space-y-2">
          <div class="grid grid-cols-2 gap-2">
            <select name="type" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold">
              <option value="tip">💬 Kişisel Not</option>
              <option value="tax-free">🏷️ Vergi İadesi (Tax-Free)</option>
              <option value="discount">💸 İndirim / Marka</option>
              <option value="food">🍓 Yeme-İçme</option>
              <option value="view">✨ Manzara</option>
            </select>
            <input name="title" required placeholder="Başlık" class="px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs" />
          </div>
          <textarea name="detail" required rows="2" placeholder="Detay yaz..." class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs resize-none"></textarea>
          <input name="brands" placeholder="Markalar (opsiyonel, virgülle)" class="w-full px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 text-xs" />
          <div class="flex justify-end gap-1.5">
            <button type="button" id="btn-cancel-tip" class="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-200">İptal</button>
            <button type="submit" class="px-3.5 py-1.5 rounded-xl bg-[#C54027] text-white text-xs font-bold">Kaydet</button>
          </div>
        </form>

        ${highlightsHTML || '<p class="text-xs text-slate-400">Henüz ipucu eklenmemiş.</p>'}
      </div>

      ${pin.howToGetHere ? `
        <div class="p-3.5 rounded-2xl bg-[#FAF9F5] border border-[#E5E3DA] space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <i data-lucide="train-front" class="w-4 h-4 text-indigo-600"></i>
              Ulaşım & Aktarma
            </div>
            ${incomingRoute ? `<button data-show-route="${esc(incomingRoute.id)}" class="text-[11px] font-bold text-indigo-600 hover:underline">Rotayı Gör</button>` : ''}
          </div>
          <div class="text-[11px] font-semibold text-slate-600 bg-white px-2.5 py-1.5 rounded-xl border border-slate-200/70">
            ${esc(pin.howToGetHere.summary)}
          </div>
          <div class="pl-1 pt-1">${stepsHTML}</div>
        </div>
      ` : ''}

      <div class="grid grid-cols-2 gap-2 pt-1">
        <a href="${gmapsPlaceUrl}" target="_blank" rel="noopener noreferrer" class="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#192F3A] text-white text-xs font-bold hover:opacity-95">
          <i data-lucide="map-pin" class="w-3.5 h-3.5"></i> Mekân Kartı
        </a>
        <a href="${gmapsDirUrl}" target="_blank" rel="noopener noreferrer" class="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-sky-50 text-sky-800 border border-sky-200 text-xs font-bold hover:bg-sky-100">
          <i data-lucide="navigation" class="w-3.5 h-3.5"></i> Yol Tarifi
        </a>
      </div>

      <div class="grid grid-cols-2 gap-2">
        ${outgoingRoute ? `
          <button data-show-route="${esc(outgoingRoute.id)}" class="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold">
            <i data-lucide="route" class="w-3.5 h-3.5"></i> Sonraki Rota
          </button>
        ` : `<span></span>`}
        <button data-delete-pin="${esc(pin.id)}" class="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold ${outgoingRoute ? '' : 'col-span-2'}">
          <i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Pini Sil
        </button>
      </div>

      <div class="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
        ${prevPin ? `
          <button data-step-pin="${esc(prevPin.id)}" class="flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900 max-w-[48%] truncate">
            <i data-lucide="arrow-left" class="w-3.5 h-3.5 shrink-0"></i>
            <span class="truncate">${esc(prevPin.name)}</span>
          </button>
        ` : '<span></span>'}
        ${nextPin ? `
          <button data-step-pin="${esc(nextPin.id)}" class="flex items-center gap-1 text-xs font-bold text-slate-900 hover:text-[#C54027] max-w-[48%] truncate">
            <span class="truncate">${esc(nextPin.name)}</span>
            <i data-lucide="arrow-right" class="w-3.5 h-3.5 shrink-0"></i>
          </button>
        ` : '<span></span>'}
      </div>
    </div>
  `;
}

function renderRouteDetailHTML(route) {
  const pinMap = getPinMap();
  const toPin = pinMap[route.toPinId];
  const isWalk = route.mode === 'walk';

  return `
    <div class="space-y-3.5 pb-2">
      <div class="flex items-start justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="px-2.5 py-1 rounded-full text-xs font-bold text-white" style="background:${esc(route.lineColor || '#64748B')}">
            ${isWalk ? '🚶 Yürüyüş' : '🚇 ' + esc(route.lineName)}
          </span>
          <span class="text-xs font-bold text-slate-700">${route.durationMin} dk</span>
          ${route.fareYen ? `<span class="text-xs font-semibold text-slate-500">• ~¥${route.fareYen}</span>` : ''}
        </div>
        <button data-close-detail class="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500">
          <i data-lucide="x" class="w-4 h-4"></i>
        </button>
      </div>

      <h2 class="font-display font-extrabold text-base text-slate-900">${esc(route.summary)}</h2>

      <div class="p-3.5 rounded-2xl bg-[#FAF9F5] border border-[#E5E3DA] space-y-2.5">
        <div class="text-xs font-extrabold text-slate-900">Adım Adım Ulaşım</div>
        <ol class="space-y-2">
          ${(route.steps || [])
            .map(
              (st, idx) => `
            <li class="flex items-start gap-2.5 text-xs text-slate-700 leading-relaxed">
              <span class="w-5 h-5 rounded-full text-[10px] font-extrabold text-white flex items-center justify-center shrink-0 mt-0.5" style="background:${esc(route.lineColor || '#64748B')}">${idx + 1}</span>
              <span>${esc(st)}</span>
            </li>
          `
            )
            .join('')}
        </ol>
      </div>

      ${toPin ? `<button data-step-pin="${esc(toPin.id)}" class="w-full py-2.5 rounded-xl bg-[#192F3A] text-white text-xs font-bold">Varış Noktası: ${esc(toPin.name)} →</button>` : ''}
    </div>
  `;
}

function renderEmptyDetailHTML() {
  return `
    <div class="text-center py-12 px-4">
      <div class="w-12 h-12 rounded-2xl bg-[#F3F2EC] text-slate-400 flex items-center justify-center mx-auto mb-3">
        <i data-lucide="mouse-pointer-click" class="w-6 h-6"></i>
      </div>
      <h3 class="font-display font-bold text-sm text-slate-800">Haritadan bir pin seç</h3>
      <p class="text-xs text-slate-500 mt-1 leading-relaxed">
        Herhangi bir pine tıkladığında kişisel notunu, saat/rezervasyon bilgisini, ulaşım tarifini ve vergi iadesi ipuçlarını burada göreceksin.
      </p>
    </div>
  `;
}

function bindDetailInteractions(container) {
  container.querySelector('[data-close-detail]')?.addEventListener('click', () => {
    state.selectedPinId = null;
    state.selectedRouteId = null;
    if (isMobile()) closeMobileSheet();
    else state.desktopTab = 'districts';
    renderAll();
  });

  container.querySelector('[data-toggle-visited]')?.addEventListener('click', (e) => {
    const pid = e.currentTarget.dataset.toggleVisited;
    const nowVisited = store.toggleVisited(pid);
    renderAll();
    showToast(nowVisited ? '✓ Gidildi olarak işaretlendi!' : 'Gidildi işareti kaldırıldı');
  });

  container.querySelector('[data-toggle-favorite]')?.addEventListener('click', (e) => {
    const pid = e.currentTarget.dataset.toggleFavorite;
    const nowFav = store.toggleFavorite(pid);
    renderAll();
    showToast(nowFav ? '⭐ Favorilere eklendi!' : 'Favorilerden çıkarıldı');
  });

  container.querySelector('[data-edit-pin]')?.addEventListener('click', (e) => {
    const pin = getPinMap()[e.currentTarget.dataset.editPin];
    if (pin) openPinModal({ mode: 'edit', pin });
  });

  container.querySelectorAll('[data-step-pin]').forEach((btn) => {
    btn.addEventListener('click', () => selectPin(btn.dataset.stepPin));
  });
  container.querySelectorAll('[data-show-route]').forEach((btn) => {
    btn.addEventListener('click', () => selectRoute(btn.dataset.showRoute));
  });

  const tipForm = container.querySelector('#quick-tip-form');
  container.querySelector('#btn-toggle-tip-form')?.addEventListener('click', () => tipForm?.classList.toggle('hidden'));
  container.querySelector('#btn-cancel-tip')?.addEventListener('click', () => tipForm?.classList.add('hidden'));

  tipForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(tipForm);
    const pinId = tipForm.dataset.tipPin;
    const brandsRaw = String(fd.get('brands') || '').trim();
    const brands = brandsRaw ? brandsRaw.split(',').map((s) => s.trim()).filter(Boolean) : undefined;

    const highlight = {
      type: String(fd.get('type') || 'tip'),
      title: String(fd.get('title') || '').trim(),
      detail: String(fd.get('detail') || '').trim(),
      ...(brands?.length ? { brands } : {}),
    };

    state.data = await store.addPinHighlight(pinId, highlight, state.data);
    renderAll();
    showToast('✓ Not / İndirim güvenle kaydedildi!');
  });

  container.querySelector('[data-delete-pin]')?.addEventListener('click', async (e) => {
    const pinId = e.currentTarget.dataset.deletePin;
    if (!confirm('Bu pini rehberden silmek istiyor musun?')) return;
    state.data = await store.deletePin(pinId);
    state.selectedPinId = null;
    if (isMobile()) closeMobileSheet();
    else state.desktopTab = 'districts';
    renderAll();
    showToast('Pin silindi.');
  });
}

/* ---------------- ADD / EDIT PIN MODAL + QUICK PIN ---------------- */

function startQuickAddPinFlow() {
  if (isMobile()) setMobileTab('map');
  closeMobileSheet();
  const stage = document.getElementById('map-stage');
  const banner = document.getElementById('pick-mode-banner');
  document.getElementById('pick-mode-text').textContent = '📍 Yeni pin eklemek için haritada bir noktaya dokun';
  stage.classList.add('picking-location');
  banner.classList.remove('hidden');

  mapEngine.startPickLocation((latlng) => {
    stage.classList.remove('picking-location');
    banner.classList.add('hidden');
    const nearestDist = findNearestDistrict(state.activeCityId, latlng.lat, latlng.lng);
    openPinModal({
      mode: 'add',
      prefillCoords: [latlng.lat, latlng.lng],
      prefillDistrictId: nearestDist?.id,
    });
  });
}

function openPinModal({ mode = 'edit', pin = null, prefillCoords = null, prefillDistrictId = null, restoreDraft = null } = {}) {
  const modal = document.getElementById('pin-modal');
  const cityId = restoreDraft?.cityId || pin?.cityId || state.activeCityId;
  const cityDists = getCityDistricts(cityId);

  document.getElementById('pin-modal-title').textContent = mode === 'add' ? '📍 Yeni Pin Ekle' : '✏️ Pini Düzenle';
  document.getElementById('pin-modal-subtitle').textContent =
    mode === 'add' ? 'Haritada seçtiğin noktaya yeni durak kaydet' : 'Ad, kategori, gün, saat ve harita konumunu güncelle';

  const distSel = document.getElementById('pf-district');
  distSel.innerHTML = cityDists.map((d) => `<option value="${esc(d.id)}">${esc(d.emoji)} ${esc(d.name)}</option>`).join('');

  const src = restoreDraft || pin || {};
  document.getElementById('pf-id').value = mode === 'edit' ? src.id || '' : '';
  document.getElementById('pf-city').value = cityId;
  document.getElementById('pf-name').value = src.name || '';
  document.getElementById('pf-category').value = src.category || 'food';
  distSel.value = prefillDistrictId || src.districtId || cityDists[0]?.id || '';
  document.getElementById('pf-day').value = String(src.day || 0);
  document.getElementById('pf-hours').value = src.hours || '';
  document.getElementById('pf-price').value = src.priceLevel || '';
  document.getElementById('pf-booking').value = src.bookingNote || '';
  document.getElementById('pf-summary').value = src.summary || '';

  const coords = prefillCoords || (src.lat != null ? [src.lat, src.lng] : getActiveCity().center);
  document.getElementById('pf-lat').value = Number(coords[0]).toFixed(5);
  document.getElementById('pf-lng').value = Number(coords[1]).toFixed(5);

  modal.dataset.mode = mode;
  modal.classList.remove('hidden');
  refreshIcons();
}

function closePinModal() {
  document.getElementById('pin-modal').classList.add('hidden');
}

/* ---------------- ADD DISTRICT MODAL ---------------- */

function openAddDistrictModal(prefillCoords = null) {
  const city = getActiveCity();
  const modal = document.getElementById('district-modal');
  const select = document.getElementById('nd-city');
  select.innerHTML = state.data.cities
    .map((c) => `<option value="${esc(c.id)}" ${c.id === city.id ? 'selected' : ''}>${esc(c.emoji)} ${esc(c.name)}</option>`)
    .join('');

  document.getElementById('district-modal-title').textContent = `${city.emoji} ${city.name} — Yeni Semt Ekle`;
  const center = prefillCoords || city.center;
  document.getElementById('nd-lat').value = Number(center[0]).toFixed(5);
  document.getElementById('nd-lng').value = Number(center[1]).toFixed(5);
  modal.classList.remove('hidden');
  refreshIcons();
}

function closeAddDistrictModal() {
  document.getElementById('district-modal').classList.add('hidden');
}

/* ---------------- OFFLINE TOOLS MODAL (CURRENCY + TAX-FREE + BUDGET) ---------------- */

function toTRY(amount, currency, rates) {
  const n = Number(amount) || 0;
  if (currency === 'JPY') return n * rates.JPY_TRY;
  if (currency === 'EUR') return n * rates.EUR_TRY;
  return n;
}

function openToolsModal() {
  const modal = document.getElementById('tools-modal');
  renderToolsModalBody();
  modal.classList.remove('hidden');
  refreshIcons();
}

function closeToolsModal() {
  document.getElementById('tools-modal').classList.add('hidden');
}

function renderToolsModalBody() {
  const body = document.getElementById('tools-modal-body');
  const rates = store.getRates();
  const expenses = store.getExpenses();
  const city = getActiveCity();
  const defaultCurr = ['tokyo', 'kyoto', 'osaka'].includes(city.id) ? 'JPY' : 'EUR';

  const jpyVal = Number(state.convAmount.jpy) || 0;
  const tryFromJpy = jpyVal * rates.JPY_TRY;
  const eurFromJpy = rates.EUR_TRY ? tryFromJpy / rates.EUR_TRY : 0;

  const isTaxFreeOk = jpyVal >= 5500;
  const netJpy = Math.round(jpyVal / 1.1);
  const savedJpy = jpyVal - netJpy;

  const cityExpenses = expenses.filter((e) => e.cityId === city.id);
  const cityTotalTRY = cityExpenses.reduce((s, e) => s + toTRY(e.amount, e.currency, rates), 0);
  const grandTotalTRY = expenses.reduce((s, e) => s + toTRY(e.amount, e.currency, rates), 0);

  body.innerHTML = `
    <!-- 1. OFFLINE CURRENCY & TAX-FREE CALCULATOR -->
    <div class="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-3">
      <div class="flex items-center justify-between">
        <div class="text-xs font-extrabold text-amber-950">💱 Anlık Çevrimdışı Kur & Tax-Free</div>
        <span class="text-[10px] font-bold text-amber-800">1¥ = ₺${rates.JPY_TRY} • 1€ = ₺${rates.EUR_TRY}</span>
      </div>

      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="text-[10px] font-bold text-slate-600">🇯🇵 JPY (¥)</label>
          <input id="conv-jpy" type="number" step="any" value="${jpyVal || ''}" class="mt-0.5 w-full px-2.5 py-2 rounded-xl bg-white border border-amber-200 text-xs font-bold font-mono" />
        </div>
        <div>
          <label class="text-[10px] font-bold text-slate-600">🇪🇺 EUR (€)</label>
          <input id="conv-eur" type="number" step="any" value="${eurFromJpy ? eurFromJpy.toFixed(2) : ''}" class="mt-0.5 w-full px-2.5 py-2 rounded-xl bg-white border border-amber-200 text-xs font-bold font-mono" />
        </div>
        <div>
          <label class="text-[10px] font-bold text-slate-600">🇹🇷 TRY (₺)</label>
          <input id="conv-try" type="number" step="any" value="${tryFromJpy ? Math.round(tryFromJpy) : ''}" class="mt-0.5 w-full px-2.5 py-2 rounded-xl bg-white border border-amber-200 text-xs font-bold font-mono" />
        </div>
      </div>

      <div id="taxfree-calc-box" class="p-2.5 rounded-xl text-[11px] font-semibold ${
        isTaxFreeOk ? 'bg-emerald-100/80 text-emerald-900 border border-emerald-300' : 'bg-white/80 text-slate-700 border border-amber-200'
      }">
        ${
          isTaxFreeOk
            ? `🏷️ <strong>Japonya Tax-Free Uygun (≥5.500¥)!</strong> %10 muafiyetle net: <strong>¥${netJpy.toLocaleString('tr-TR')}</strong> (≈ <strong>₺${Math.round(netJpy * rates.JPY_TRY).toLocaleString('tr-TR')}</strong> • Kazanç: ¥${savedJpy.toLocaleString('tr-TR')})`
            : `🏷️ Japonya Tax-Free (5.500¥ eşiği) için <strong>¥${Math.max(0, 5500 - jpyVal).toLocaleString('tr-TR')}</strong> daha ekle.`
        }
      </div>

      <details class="text-[11px]">
        <summary class="cursor-pointer font-bold text-amber-900">⚙️ Çevrimdışı Kurları Güncelle</summary>
        <div class="grid grid-cols-3 gap-1.5 mt-2 items-end">
          <div>
            <label class="text-[10px] text-slate-600">1 JPY → TRY</label>
            <input id="rate-jpy" type="number" step="0.001" value="${rates.JPY_TRY}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-mono" />
          </div>
          <div>
            <label class="text-[10px] text-slate-600">1 EUR → TRY</label>
            <input id="rate-eur" type="number" step="0.01" value="${rates.EUR_TRY}" class="w-full px-2 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-mono" />
          </div>
          <button id="btn-save-rates" class="py-1.5 px-2 rounded-lg bg-slate-900 text-white text-xs font-bold">Kaydet</button>
        </div>
      </details>
    </div>

    <!-- 2. SIMPLE EXPENSE TRACKER -->
    <div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
      <div class="flex items-center justify-between">
        <div class="text-xs font-extrabold text-slate-900">🧾 Seyahat Harcama Defteri</div>
        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-900 text-white">Toplam: ₺${Math.round(grandTotalTRY).toLocaleString('tr-TR')}</span>
      </div>

      <div class="grid grid-cols-2 gap-2 text-center">
        <div class="p-2 rounded-xl bg-white border border-slate-200">
          <div class="text-[10px] text-slate-500">${esc(city.emoji)} ${esc(city.name)} Harcaması</div>
          <div class="font-display font-extrabold text-sm text-slate-900">₺${Math.round(cityTotalTRY).toLocaleString('tr-TR')}</div>
        </div>
        <div class="p-2 rounded-xl bg-white border border-slate-200">
          <div class="text-[10px] text-slate-500">🌍 Tüm Seyahat (${expenses.length} kayıt)</div>
          <div class="font-display font-extrabold text-sm text-[#C54027]">₺${Math.round(grandTotalTRY).toLocaleString('tr-TR')}</div>
        </div>
      </div>

      <form id="expense-form" class="space-y-2">
        <div class="grid grid-cols-3 gap-1.5">
          <input name="amount" type="number" step="any" required placeholder="Tutar" class="px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold" />
          <select name="currency" class="px-2 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold">
            <option value="JPY" ${defaultCurr === 'JPY' ? 'selected' : ''}>¥ JPY</option>
            <option value="EUR" ${defaultCurr === 'EUR' ? 'selected' : ''}>€ EUR</option>
            <option value="TRY">₺ TRY</option>
          </select>
          <select name="category" class="px-2 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold">
            ${EXPENSE_CATEGORIES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}
          </select>
        </div>
        <div class="flex gap-1.5">
          <input name="note" placeholder="Kısa not (örn: Ichiran Ramen, Suica yükleme)" class="flex-1 px-2.5 py-2 rounded-xl bg-white border border-slate-200 text-xs" />
          <button type="submit" class="px-3.5 py-2 rounded-xl bg-[#C54027] text-white text-xs font-bold shrink-0">Ekle</button>
        </div>
      </form>

      ${expenses.length ? `
        <div class="space-y-1.5 max-h-44 overflow-y-auto pt-1">
          ${expenses
            .slice(0, 30)
            .map((e) => {
              const cObj = state.data.cities.find((c) => c.id === e.cityId);
              const catLabel = (EXPENSE_CATEGORIES.find((x) => x.id === e.category) || EXPENSE_CATEGORIES[6]).label;
              const sym = e.currency === 'JPY' ? '¥' : e.currency === 'EUR' ? '€' : '₺';
              const tryEq = Math.round(toTRY(e.amount, e.currency, rates));
              return `
                <div class="p-2 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 text-xs">
                  <div class="min-w-0">
                    <div class="font-bold text-slate-900 truncate">${catLabel}${e.note ? ` • ${esc(e.note)}` : ''}</div>
                    <div class="text-[10px] text-slate-500">${esc(cObj?.emoji || '')} ${esc(cObj?.name || '')} • ${sym}${Number(e.amount).toLocaleString('tr-TR')} (≈ ₺${tryEq.toLocaleString('tr-TR')})</div>
                  </div>
                  <button data-del-expense="${esc(e.id)}" class="text-rose-500 hover:bg-rose-50 px-2 py-1 rounded-lg text-[11px] font-bold shrink-0">Sil</button>
                </div>
              `;
            })
            .join('')}
        </div>
      ` : `<div class="text-center text-[11px] text-slate-400 py-2">Henüz harcama eklenmedi.</div>`}
    </div>
  `;

  // Bind bidirectional converter
  const inpJpy = body.querySelector('#conv-jpy');
  const inpEur = body.querySelector('#conv-eur');
  const inpTry = body.querySelector('#conv-try');
  const tfBox = body.querySelector('#taxfree-calc-box');

  const updateTaxFreeBox = (jpy) => {
    const ok = jpy >= 5500;
    const net = Math.round(jpy / 1.1);
    const saved = Math.round(jpy - net);
    tfBox.className = `p-2.5 rounded-xl text-[11px] font-semibold ${
      ok ? 'bg-emerald-100/80 text-emerald-900 border border-emerald-300' : 'bg-white/80 text-slate-700 border border-amber-200'
    }`;
    tfBox.innerHTML = ok
      ? `🏷️ <strong>Japonya Tax-Free Uygun (≥5.500¥)!</strong> %10 muafiyetle net: <strong>¥${net.toLocaleString('tr-TR')}</strong> (≈ <strong>₺${Math.round(net * rates.JPY_TRY).toLocaleString('tr-TR')}</strong> • Kazanç: ¥${saved.toLocaleString('tr-TR')})`
      : `🏷️ Japonya Tax-Free (5.500¥ eşiği) için <strong>¥${Math.max(0, Math.round(5500 - jpy)).toLocaleString('tr-TR')}</strong> daha ekle.`;
  };

  inpJpy?.addEventListener('input', () => {
    const jpy = Number(inpJpy.value) || 0;
    state.convAmount.jpy = jpy;
    const tr = jpy * rates.JPY_TRY;
    inpTry.value = tr ? Math.round(tr) : '';
    inpEur.value = tr && rates.EUR_TRY ? (tr / rates.EUR_TRY).toFixed(2) : '';
    updateTaxFreeBox(jpy);
  });

  inpEur?.addEventListener('input', () => {
    const eur = Number(inpEur.value) || 0;
    const tr = eur * rates.EUR_TRY;
    const jpy = rates.JPY_TRY ? Math.round(tr / rates.JPY_TRY) : 0;
    state.convAmount.jpy = jpy;
    inpTry.value = tr ? Math.round(tr) : '';
    inpJpy.value = jpy || '';
    updateTaxFreeBox(jpy);
  });

  inpTry?.addEventListener('input', () => {
    const tr = Number(inpTry.value) || 0;
    const jpy = rates.JPY_TRY ? Math.round(tr / rates.JPY_TRY) : 0;
    state.convAmount.jpy = jpy;
    inpJpy.value = jpy || '';
    inpEur.value = tr && rates.EUR_TRY ? (tr / rates.EUR_TRY).toFixed(2) : '';
    updateTaxFreeBox(jpy);
  });

  body.querySelector('#btn-save-rates')?.addEventListener('click', () => {
    const jpyRate = Number(body.querySelector('#rate-jpy').value);
    const eurRate = Number(body.querySelector('#rate-eur').value);
    if (jpyRate > 0 && eurRate > 0) {
      store.saveRates({ JPY_TRY: jpyRate, EUR_TRY: eurRate });
      renderToolsModalBody();
      showToast('✓ Çevrimdışı kurlar güncellendi!');
    }
  });

  body.querySelector('#expense-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const amount = Number(fd.get('amount'));
    if (!amount || amount <= 0) return;
    store.addExpense({
      cityId: state.activeCityId,
      amount,
      currency: String(fd.get('currency') || 'JPY'),
      category: String(fd.get('category') || 'food'),
      note: String(fd.get('note') || '').trim(),
    });
    renderToolsModalBody();
    showToast('✓ Harcama kaydedildi!');
  });

  body.querySelectorAll('[data-del-expense]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.deleteExpense(btn.dataset.delExpense);
      renderToolsModalBody();
      showToast('Harcama silindi');
    });
  });
}

/* ---------------- OFFLINE MAP PACK & SETTINGS ---------------- */

async function refreshOfflineStats() {
  state.offlineManifest = await store.getOfflineManifest();
  state.cachedTileCount = await store.getCachedTileCount();
  updateOfflineStatusUI();
}

function updateOfflineStatusUI() {
  const total = state.offlineManifest?.totalTiles || 1155;
  const sizeMB = state.offlineManifest?.totalSizeMB || 36.3;
  const cached = state.cachedTileCount || 0;
  const isFullCached = cached >= total * 0.95;
  const activeCity = getActiveCity();
  const activeRegion = state.offlineManifest?.regions?.[activeCity.id];

  const pill = document.getElementById('btn-offline-pill');
  if (pill) {
    if (!navigator.onLine) {
      pill.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span> Çevrimdışı`;
    } else if (isFullCached) {
      pill.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> %100 Offline ✓`;
    } else {
      pill.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span> Harita İndir`;
    }
  }

  const netBadge = document.getElementById('offline-network-badge');
  if (netBadge) netBadge.textContent = navigator.onLine ? 'Çevrimiçi' : '✈️ Uçak Modu';

  const statusText = document.getElementById('offline-status-text');
  if (statusText) {
    statusText.innerHTML = isFullCached
      ? `<strong>Mükemmel!</strong> Tüm 7 şehrin sokak haritası (<strong>${cached}/${total} karo • ${sizeMB} MB</strong>) cihazında kayıtlı. Uçak modunda hepsi tam detaylı açılır.`
      : `7 şehrin <strong>${total} sokak haritası karosu (${sizeMB} MB)</strong> hazır (Cihazında kayıtlı: <strong>${cached}/${total}</strong>). Sadece aktif şehri veya tüm 7 şehri tek tıkla telefonuna indir!`;
  }

  const activeBtn = document.getElementById('btn-cache-active-city');
  if (activeBtn && activeRegion) {
    activeBtn.textContent = `${activeCity.emoji} Sadece ${activeCity.name} Haritasını İndir (${activeRegion.sizeMB} MB)`;
  }

  const allBtnText = document.getElementById('btn-cache-offline-text');
  if (allBtnText) {
    allBtnText.textContent = isFullCached
      ? '✓ Tüm 7 Şehir Cihazda Kayıtlı'
      : `Tüm 7 Şehri Cihaza Kaydet (${sizeMB} MB)`;
  }
}

function openSettingsModal() {
  const modal = document.getElementById('settings-modal');
  document.getElementById('input-gemini-key').value = state.settings.geminiApiKey || '';
  applyDarkMode();
  refreshOfflineStats();
  modal.classList.remove('hidden');
  refreshIcons();
}

function closeSettingsModal() {
  document.getElementById('settings-modal').classList.add('hidden');
}

async function runOfflineCache(regionIds = null) {
  const btnAll = document.getElementById('btn-cache-offline');
  const btnOne = document.getElementById('btn-cache-active-city');
  const wrap = document.getElementById('offline-progress-wrap');
  const bar = document.getElementById('offline-progress-bar');
  const label = document.getElementById('offline-progress-label');

  btnAll.disabled = true;
  btnOne.disabled = true;
  wrap.classList.remove('hidden');

  try {
    const res = await store.cacheOfflineTiles((done, total) => {
      const pct = Math.round((done / total) * 100);
      bar.style.width = `${pct}%`;
      label.textContent = `${done} / ${total} karo (%${pct})`;
    }, regionIds);
    state.cachedTileCount = await store.getCachedTileCount();
    updateOfflineStatusUI();
    showToast(`✓ ${res.cached} harita karosu cihaza indirildi!`);
  } catch (err) {
    showToast(`Hata: ${err.message}`, 4000);
  } finally {
    btnAll.disabled = false;
    btnOne.disabled = false;
  }
}

async function handleSyncFromServer() {
  try {
    state.data = await store.syncBaseFromServer();
    renderAll();
    showToast('✓ Atlas güncellendi — kişisel notların ve işaretlerin korundu!');
  } catch {
    showToast('Çevrimdışı moddasın — tüm veriler cihazında kayıtlı.');
  }
}

/* ---------------- BOOTSTRAP ---------------- */

async function init() {
  applyDarkMode();

  try {
    state.data = await store.loadTrip();
  } catch (err) {
    console.error(err);
    showToast('Veri yüklenemedi.');
    return;
  }

  mapEngine = new MapEngine('map', {
    onPinClick: (pinId) => selectPin(pinId),
    onRouteClick: (routeId) => selectRoute(routeId),
    onMapClick: () => {
      if (isMobile()) closeMobileSheet();
    },
    onLocationUpdate: (loc) => {
      state.userLocation = loc;
    },
  });

  // Desktop Search Input
  const searchInput = document.getElementById('search-input');
  const clearSearchBtn = document.getElementById('btn-clear-search');
  searchInput?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    clearSearchBtn.classList.toggle('hidden', !state.searchQuery.trim());
    renderAll();
  });
  clearSearchBtn?.addEventListener('click', () => {
    state.searchQuery = '';
    searchInput.value = '';
    clearSearchBtn.classList.add('hidden');
    renderAll();
  });

  // Mobile Floating Search
  document.getElementById('btn-mobile-search')?.addEventListener('click', () => {
    const bar = document.getElementById('mobile-search-bar');
    if (bar.classList.contains('hidden')) openMobileSearch();
    else closeMobileSearch();
  });
  document.getElementById('btn-close-mobile-search')?.addEventListener('click', () => {
    closeMobileSearch();
    state.searchQuery = '';
    if (searchInput) searchInput.value = '';
    renderAll();
  });
  document.getElementById('mobile-search-input')?.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    if (searchInput) searchInput.value = e.target.value;
    renderMobileSearchDropdown(e.target.value);
    mapEngine.render(state.data, {
      activeCityId: state.activeCityId,
      activeDistrictId: state.activeDistrictId,
      activeCategory: state.activeCategory,
      statusFilter: state.statusFilter,
      searchQuery: state.searchQuery,
      selectedPinId: state.selectedPinId,
      selectedRouteId: state.selectedRouteId,
      visitedMap: store.overlay.visited || {},
      favoritesMap: store.overlay.favorites || {},
    });
  });

  // Tabs
  document.querySelectorAll('.desktop-tabs .nav-pill').forEach((btn) => {
    btn.addEventListener('click', () => setDesktopTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-mobile-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setMobileTab(btn.dataset.mobileTab));
  });

  // Map FABs & Header Actions
  document.getElementById('btn-gps-locate')?.addEventListener('click', () => triggerGPSLocate({ flyTo: true }));
  document.getElementById('btn-quick-add-pin')?.addEventListener('click', () => startQuickAddPinFlow());
  document.getElementById('btn-quick-diary')?.addEventListener('click', () => setMobileTab('diary'));
  document.getElementById('sheet-handle')?.addEventListener('click', closeMobileSheet);
  document.getElementById('btn-fit-all')?.addEventListener('click', () => selectDistrict('all'));

  const btnRoutes = document.getElementById('btn-toggle-routes');
  btnRoutes?.addEventListener('click', () => {
    const next = !mapEngine.showRoutes;
    mapEngine.setShowRoutes(next);
    btnRoutes.classList.toggle('active', next);
    showToast(next ? 'Rota çizgileri açık' : 'Rota çizgileri gizlendi');
  });

  // Dark Mode & Tools Modal
  document.getElementById('btn-dark-mode')?.addEventListener('click', toggleDarkMode);
  document.getElementById('btn-settings-dark')?.addEventListener('click', toggleDarkMode);
  document.getElementById('btn-tools')?.addEventListener('click', openToolsModal);
  document.getElementById('btn-mobile-tools')?.addEventListener('click', openToolsModal);
  document.getElementById('btn-close-tools')?.addEventListener('click', closeToolsModal);
  document.getElementById('tools-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'tools-modal') closeToolsModal();
  });

  // Settings Modal
  document.getElementById('btn-offline-modal')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-offline-pill')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-sync')?.addEventListener('click', handleSyncFromServer);
  document.getElementById('btn-settings')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-mobile-settings')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-close-settings')?.addEventListener('click', closeSettingsModal);
  document.getElementById('settings-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'settings-modal') closeSettingsModal();
  });

  document.getElementById('btn-cache-offline')?.addEventListener('click', () => runOfflineCache(null));
  document.getElementById('btn-cache-active-city')?.addEventListener('click', () => {
    const cid = state.activeCityId;
    const regions = cid === 'tokyo' ? ['tokyo', 'tokyo_tama', 'japan'] : ['kyoto', 'osaka'].includes(cid) ? [cid, 'japan'] : [cid];
    runOfflineCache(regions);
  });

  document.getElementById('btn-save-key')?.addEventListener('click', () => {
    state.settings.geminiApiKey = document.getElementById('input-gemini-key').value.trim();
    store.saveSettings(state.settings);
    renderPanelContent();
    refreshIcons();
    closeSettingsModal();
    showToast(state.settings.geminiApiKey ? '✓ Gemini API anahtarı kaydedildi!' : 'API anahtarı temizlendi.');
  });

  document.getElementById('btn-export-json')?.addEventListener('click', () => {
    store.exportJSON(state.data);
    showToast('✓ Tam yedek (notlar, harcamalar & işaretler dahil) indirildi.');
  });

  document.getElementById('btn-copy-md')?.addEventListener('click', async () => {
    const md = store.toMarkdownGuide(state.data);
    try {
      await navigator.clipboard.writeText(md);
      showToast('✓ Markdown seyahat rehberi kopyalandı!');
    } catch {
      showToast('Kopyalama için tarayıcı izni gerekiyor.');
    }
  });

  document.getElementById('input-import-json')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      state.data = await store.importBackup(parsed);
      state.activeDistrictId = 'all';
      renderAll();
      mapEngine.focusCity(getActiveCity(), getCityPins());
      closeSettingsModal();
      showToast(`✓ ${state.data.pins.length} durak ve kişisel veriler içe aktarıldı!`);
    } catch (err) {
      showToast(`Hata: ${err.message}`);
    }
  });

  document.getElementById('btn-reset-demo')?.addEventListener('click', async () => {
    await handleSyncFromServer();
    closeSettingsModal();
  });

  document.getElementById('btn-hard-reset')?.addEventListener('click', async () => {
    if (!confirm('Bu cihazdaki tüm yerel düzenlemeler, gidildi/favori işaretleri ve harcamalar silinecek. Emin misin?')) return;
    try {
      state.data = await store.hardResetToServer();
      state.activeDistrictId = 'all';
      state.activeCategory = 'all';
      state.statusFilter = 'all';
      state.selectedPinId = null;
      state.selectedRouteId = null;
      renderAll();
      mapEngine.focusCity(getActiveCity(), getCityPins());
      closeSettingsModal();
      showToast('Yerel değişiklikler sıfırlandı.');
    } catch (err) {
      showToast(`Hata: ${err.message}`);
    }
  });

  // Pin Add/Edit Modal
  document.getElementById('btn-close-pin-modal')?.addEventListener('click', closePinModal);
  document.getElementById('btn-cancel-pin-modal')?.addEventListener('click', closePinModal);
  document.getElementById('pin-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'pin-modal') closePinModal();
  });

  document.getElementById('btn-pin-pick-on-map')?.addEventListener('click', () => {
    const modal = document.getElementById('pin-modal');
    const mode = modal.dataset.mode || 'edit';
    state.pinModalDraft = {
      id: document.getElementById('pf-id').value,
      cityId: document.getElementById('pf-city').value,
      name: document.getElementById('pf-name').value,
      category: document.getElementById('pf-category').value,
      districtId: document.getElementById('pf-district').value,
      day: Number(document.getElementById('pf-day').value) || 0,
      hours: document.getElementById('pf-hours').value,
      priceLevel: document.getElementById('pf-price').value,
      bookingNote: document.getElementById('pf-booking').value,
      summary: document.getElementById('pf-summary').value,
    };
    closePinModal();
    if (isMobile()) setMobileTab('map');
    const stage = document.getElementById('map-stage');
    const banner = document.getElementById('pick-mode-banner');
    document.getElementById('pick-mode-text').textContent = '📍 Pini taşımak için haritada yeni noktaya dokun';
    stage.classList.add('picking-location');
    banner.classList.remove('hidden');

    mapEngine.startPickLocation((latlng) => {
      stage.classList.remove('picking-location');
      banner.classList.add('hidden');
      openPinModal({ mode, prefillCoords: [latlng.lat, latlng.lng], restoreDraft: state.pinModalDraft });
      showToast('✓ Yeni konum seçildi!');
    });
  });

  document.getElementById('pin-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const modal = document.getElementById('pin-modal');
    const mode = modal.dataset.mode || 'edit';
    const fd = new FormData(e.target);

    const name = String(fd.get('name') || '').trim();
    if (!name) return;

    const cityId = String(fd.get('cityId') || state.activeCityId);
    const districtId = String(fd.get('districtId') || '');
    const category = String(fd.get('category') || 'landmark');
    const day = Number(fd.get('day') || 0);
    const hours = String(fd.get('hours') || '').trim();
    const priceLevel = String(fd.get('priceLevel') || '').trim();
    const bookingNote = String(fd.get('bookingNote') || '').trim();
    const summary = String(fd.get('summary') || '').trim();
    const lat = Number(fd.get('lat'));
    const lng = Number(fd.get('lng'));

    if (mode === 'add') {
      const id = `pin-user-${Date.now().toString(36)}`;
      const maxOrder = Math.max(0, ...getCityPins(cityId).map((p) => p.order || 0));
      const newPin = {
        id,
        cityId,
        order: maxOrder + 1,
        day,
        origin: 'diary',
        districtId,
        name,
        subtitle: `${(getDistrictMap()[districtId] || {}).name || cityId} • Kişisel Pin`,
        category,
        lat,
        lng,
        summary: summary || `${name} — haritadan eklendi.`,
        ...(hours ? { hours } : {}),
        ...(priceLevel ? { priceLevel } : {}),
        ...(bookingNote ? { bookingNote } : {}),
        highlights: summary ? [{ type: 'tip', title: 'Kişisel Not', detail: summary }] : [],
      };
      state.data = await store.addUserPin(newPin);
      closePinModal();
      selectPin(id, { switchToMap: true });
      showToast(`✓ "${name}" haritaya eklendi!`);
    } else {
      const pinId = String(fd.get('id') || '');
      state.data = await store.updatePin(pinId, {
        name,
        districtId,
        category,
        day,
        hours,
        priceLevel,
        bookingNote,
        summary,
        lat,
        lng,
      });
      closePinModal();
      selectPin(pinId, { switchToMap: isMobile() });
      showToast(`✓ "${name}" güncellendi!`);
    }
  });

  // Add District Modal
  document.getElementById('btn-close-district-modal')?.addEventListener('click', closeAddDistrictModal);
  document.getElementById('btn-cancel-district')?.addEventListener('click', closeAddDistrictModal);
  document.getElementById('district-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'district-modal') closeAddDistrictModal();
  });

  document.getElementById('nd-city')?.addEventListener('change', (e) => {
    const c = state.data.cities.find((x) => x.id === e.target.value);
    if (c) {
      document.getElementById('nd-lat').value = Number(c.center[0]).toFixed(5);
      document.getElementById('nd-lng').value = Number(c.center[1]).toFixed(5);
    }
  });

  document.getElementById('btn-pick-on-map')?.addEventListener('click', () => {
    closeAddDistrictModal();
    if (isMobile()) setMobileTab('map');
    const stage = document.getElementById('map-stage');
    const banner = document.getElementById('pick-mode-banner');
    document.getElementById('pick-mode-text').textContent = '📍 Yeni semtin konumunu seçmek için haritada bir noktaya dokun';
    stage.classList.add('picking-location');
    banner.classList.remove('hidden');

    mapEngine.startPickLocation((latlng) => {
      stage.classList.remove('picking-location');
      banner.classList.add('hidden');
      openAddDistrictModal([latlng.lat, latlng.lng]);
      showToast('✓ Konum seçildi!');
    });
  });

  document.getElementById('btn-cancel-pick')?.addEventListener('click', () => {
    mapEngine.cancelPickLocation();
    document.getElementById('map-stage').classList.remove('picking-location');
    document.getElementById('pick-mode-banner').classList.add('hidden');
  });

  document.getElementById('new-district-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const cityId = String(fd.get('cityId') || state.activeCityId);
    const name = String(fd.get('name') || '').trim();
    if (!name) return;

    const slugBase = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const id = `${cityId}-${slugBase || Date.now().toString(36)}`;

    const newDistrict = {
      id,
      cityId,
      name,
      jpName: String(fd.get('jpName') || '').trim(),
      color: String(fd.get('color') || '#C54027'),
      emoji: String(fd.get('emoji') || '📍').trim() || '📍',
      summary: String(fd.get('summary') || '').trim() || `${name} bölgesi kişisel semt rehberi.`,
      center: [Number(fd.get('lat')), Number(fd.get('lng'))],
      zoom: 15,
    };

    state.data = await store.addUserDistrict(newDistrict);
    e.target.reset();
    closeAddDistrictModal();
    state.activeCityId = cityId;
    selectDistrict(newDistrict.id, { switchToMap: true });
    showToast(`✓ "${name}" semti eklendi!`);
  });

  window.addEventListener('resize', () => mapEngine.invalidate());
  window.addEventListener('online', updateOfflineStatusUI);
  window.addEventListener('offline', updateOfflineStatusUI);

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  renderAll();
  refreshOfflineStats();
  setTimeout(() => mapEngine.focusCity(getActiveCity(), getCityPins()), 250);
}

init();
