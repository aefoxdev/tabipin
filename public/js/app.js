/**
 * app.js — TabiPin 7-City Personal World Atlas (Offline-First PWA)
 * Tokyo • Kyoto • Osaka • Budapeşte • Viyana • Paris • Lyon
 */

import { store } from './store.js';
import { MapEngine } from './mapEngine.js';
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

function getActiveCity() {
  return state.data.cities.find((c) => c.id === state.activeCityId) || state.data.cities[0];
}

function getCityDistricts(cityId = state.activeCityId) {
  return state.data.districts.filter((d) => d.cityId === cityId);
}

function getCityPins(cityId = state.activeCityId) {
  return state.data.pins.filter((p) => p.cityId === cityId).sort((a, b) => a.order - b.order);
}

function getFilteredCityPins(cityId = state.activeCityId) {
  const q = (state.searchQuery || '').trim().toLocaleLowerCase('tr-TR');
  return getCityPins(cityId).filter((p) => {
    if (state.activeDistrictId !== 'all' && p.districtId !== state.activeDistrictId) return false;
    if (state.activeCategory !== 'all' && p.category !== state.activeCategory) return false;
    if (q) {
      const hay = `${p.name} ${p.subtitle || ''} ${p.summary || ''} ${p.address || ''} ${(p.highlights || []).map((h) => h.title + ' ' + h.detail).join(' ')}`.toLocaleLowerCase('tr-TR');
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

/* ---------------- NAVIGATION & SELECTION ---------------- */

function selectCity(cityId) {
  state.activeCityId = cityId;
  state.activeDistrictId = 'all';
  state.activeCategory = 'all';
  state.selectedPinId = null;
  state.selectedRouteId = null;

  const cityPins = getCityPins(cityId);
  const maxDay = Math.max(1, ...cityPins.map((p) => p.day || 1));
  state.diaryDay = maxDay + 1;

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
    searchQuery: state.searchQuery,
    selectedPinId: state.selectedPinId,
    selectedRouteId: state.selectedRouteId,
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
  const cityDists = getCityDistricts();

  document.getElementById('trip-title').textContent = state.data.trip.title;
  document.getElementById('trip-meta').textContent = `${city.emoji} ${city.name} (${cityPins.length} pin, ${cityDists.length} semt) • Toplam ${state.data.pins.length} yer`;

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
  for (const p of basePins) counts[p.category] = (counts[p.category] || 0) + 1;

  const chips = QUICK_CATEGORIES.filter((c) => c.id === 'all' || counts[c.id] > 0)
    .map((c) => {
      const active = state.activeCategory === c.id;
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

  container.innerHTML = chips;
  container.querySelectorAll('[data-cat-chip]').forEach((btn) => {
    btn.addEventListener('click', () => selectCategory(btn.dataset.catChip));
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
            <span>${(CATEGORY_META[p.category] || CATEGORY_META.landmark).emoji}</span>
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

/* ---------------- INSTANT SEARCH RESULTS ---------------- */

function renderSearchResultsHTML() {
  const q = state.searchQuery.trim().toLocaleLowerCase('tr-TR');
  const distMap = getDistrictMap();
  const cityMap = Object.fromEntries(state.data.cities.map((c) => [c.id, c]));

  // Search across ALL 7 cities so user can type "stitch" or "christmas" or "sg club" from anywhere!
  const matches = state.data.pins.filter((p) => {
    const dist = distMap[p.districtId];
    const city = cityMap[p.cityId];
    const hay = `${p.name} ${p.subtitle || ''} ${p.summary || ''} ${p.address || ''} ${dist?.name || ''} ${city?.name || ''} ${(p.highlights || []).map((h) => h.title + ' ' + h.detail).join(' ')}`.toLocaleLowerCase('tr-TR');
    return hay.includes(q);
  });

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
          return `
            <button data-timeline-pin="${esc(p.id)}" class="w-full text-left p-3 rounded-2xl bg-white border border-slate-200 hover:border-[#C54027] transition">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">${esc(city?.emoji || '')} ${esc(city?.name || '')} • ${esc(dist?.name || '')}</span>
                <span class="text-[10px] font-semibold text-slate-400">${cat.emoji} ${cat.label}</span>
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

/* ---------------- TAB 1: SEMTLER ---------------- */

function renderDistrictsTabHTML() {
  const city = getActiveCity();
  const cityDists = getCityDistricts();
  const cityPins = getCityPins();
  const cityRoutes = getCityRoutes();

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

      <div class="grid grid-cols-3 gap-1.5 pt-0.5 text-center">
        <div class="py-1.5 rounded-xl bg-white/10">
          <div class="font-display font-extrabold text-sm">${cityDists.length}</div>
          <div class="text-[10px] text-slate-300">Semt</div>
        </div>
        <div class="py-1.5 rounded-xl bg-white/10">
          <div class="font-display font-extrabold text-sm">${cityPins.length}</div>
          <div class="text-[10px] text-slate-300">İşaretli Yer</div>
        </div>
        <div class="py-1.5 rounded-xl bg-white/10">
          <div class="font-display font-extrabold text-sm">${cityRoutes.length}</div>
          <div class="text-[10px] text-slate-300">Kayıtlı Rota</div>
        </div>
      </div>
    </div>
  `;

  const cards = cityDists
    .map((d) => {
      const dPins = cityPins.filter((p) => p.districtId === d.id);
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
                  return `
                    <button data-card-pin="${esc(p.id)}" class="w-full flex items-center justify-between gap-2 p-2 rounded-xl bg-white border border-slate-200/70 hover:border-slate-300 transition text-left">
                      <div class="flex items-center gap-2 min-w-0">
                        <span class="text-sm shrink-0">${cat.emoji}</span>
                        <div class="min-w-0">
                          <div class="text-xs font-bold text-slate-900 truncate">${esc(p.name)}</div>
                          <div class="text-[11px] text-slate-500 truncate">${esc(p.summary)}</div>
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
      <button id="btn-add-district" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#FFF1EE] hover:bg-rose-100 text-[#C54027] border border-[#F6C5BB] text-xs font-bold transition">
        <i data-lucide="plus" class="w-3.5 h-3.5"></i> Semt Ekle
      </button>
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
      const dist = getDistrictMap()[state.activeDistrictId];
      if (dist) mapEngine.focusDistrict(dist, getCityPins());
      renderAll();
    });
  });
  container.querySelector('#btn-add-district')?.addEventListener('click', () => openAddDistrictModal());
}

/* ---------------- TAB 2: LİSTE / REHBER ---------------- */

function renderGuideTabHTML() {
  const city = getActiveCity();
  const distMap = getDistrictMap();
  const filtered = getFilteredCityPins();
  const activeDist = state.activeDistrictId !== 'all' ? distMap[state.activeDistrictId] : null;

  const headerInfo = `
    <div class="flex items-center justify-between gap-2 mb-3">
      <div class="text-xs font-bold text-slate-700">
        ${esc(city.emoji)} ${activeDist ? esc(activeDist.name) : `Tüm ${esc(city.name)}`} • <span class="text-[#C54027]">${filtered.length} yer</span>
      </div>
      ${state.activeDistrictId !== 'all' || state.activeCategory !== 'all' ? `
        <button id="btn-reset-list-filters" class="text-[11px] font-bold text-slate-500 hover:text-slate-900 underline">Filtreleri Temizle</button>
      ` : ''}
    </div>
  `;

  if (!filtered.length) {
    return `${headerInfo}<div class="p-6 text-center rounded-2xl bg-white border border-slate-200 text-xs text-slate-500">Bu filtrede kayıtlı yer yok.</div>`;
  }

  const listHTML = filtered
    .map((pin) => {
      const dist = distMap[pin.districtId];
      const cat = CATEGORY_META[pin.category] || CATEGORY_META.landmark;
      const hasNote = (pin.highlights || []).some((h) => h.title.includes('Not'));
      const hasTax = (pin.highlights || []).some((h) => h.type === 'tax-free');
      return `
        <button data-timeline-pin="${esc(pin.id)}" class="w-full text-left p-3 rounded-2xl bg-white border ${
        state.selectedPinId === pin.id ? 'border-[#C54027] ring-2 ring-[#C54027]/15' : 'border-[#E5E3DA]'
      } hover:border-slate-300 transition">
          <div class="flex items-start gap-2.5">
            <div class="w-8 h-8 rounded-xl text-white font-display font-bold text-sm flex items-center justify-center shrink-0 mt-0.5" style="background:${esc(dist?.color || '#C54027')}">
              ${cat.emoji}
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-1.5">
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full" style="background:${esc(dist?.color || '#192F3A')}18; color:${esc(dist?.color || '#192F3A')}">
                  ${esc(dist?.name || pin.districtId)}
                </span>
                <div class="flex items-center gap-1">
                  ${hasTax ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700">🏷️ Tax-Free</span>` : ''}
                  ${hasNote ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-700">💬 Notlu</span>` : ''}
                </div>
              </div>
              <h4 class="font-display font-bold text-sm text-slate-900 mt-1">${esc(pin.name)}</h4>
              <p class="text-xs text-slate-600 mt-0.5 line-clamp-2 leading-relaxed">${esc(pin.summary)}</p>
            </div>
          </div>
        </button>
      `;
    })
    .join('');

  return `${headerInfo}<div class="space-y-2">${listHTML}</div>`;
}

function bindGuideInteractions(container) {
  container.querySelector('#btn-reset-list-filters')?.addEventListener('click', () => {
    state.activeDistrictId = 'all';
    state.activeCategory = 'all';
    renderAll();
  });
  container.querySelectorAll('[data-timeline-pin]').forEach((btn) => {
    btn.addEventListener('click', () => selectPin(btn.dataset.timelinePin, { switchToMap: true }));
  });
}

/* ---------------- TAB 3: GÜNLÜK + ---------------- */

function renderDiaryTabHTML() {
  const city = getActiveCity();
  const hasApiKey = Boolean(state.settings.geminiApiKey);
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
            <p class="text-[11px] text-slate-500 mt-0.5">Çevrimdışı da çalışır — semt, pin, vergi iadesi ve indirimleri çıkarır.</p>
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
                : hasApiKey && navigator.onLine
                ? `Gemini AI ile ${city.name} Haritasına Ekle`
                : `${city.name} Haritasına Ekle`
            }</span>
          </button>

          <button id="btn-diary-add-district" class="w-full py-2 px-4 rounded-xl bg-[#FAF9F5] hover:bg-[#F1F0EA] text-slate-800 border border-[#E5E3DA] text-xs font-bold transition">
            ＋ ${esc(city.name)} İçin Yeni Semt Oluştur
          </button>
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
    handleDiarySubmit({ useGemini: Boolean(state.settings.geminiApiKey) && navigator.onLine });
  });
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

    if (useGemini && state.settings.geminiApiKey && navigator.onLine) {
      result = await parseDiaryWithGemini({
        rawText,
        cityId: state.activeCityId,
        day: state.diaryDay,
        apiKey: state.settings.geminiApiKey,
        currentTrip: state.data,
        serverAvailable: store.serverAvailable,
      });
      source = 'ai';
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
    for (const nd of result.newDistricts || []) {
      if (!existingDistIds.has(nd.id)) {
        state.data.districts.push({ ...nd, cityId: nd.cityId || state.activeCityId });
        existingDistIds.add(nd.id);
      }
    }

    const diaryId = `diary-${Date.now().toString(36)}`;
    const createdPinIds = [];

    for (const np of result.newPins || []) {
      const targetCityId = np.cityId || state.activeCityId;
      const maxCityOrder = Math.max(0, ...state.data.pins.filter((p) => p.cityId === targetCityId).map((p) => p.order || 0));
      const pinObj = {
        ...np,
        cityId: targetCityId,
        order: maxCityOrder + 1,
        day: np.day || state.diaryDay,
        origin: 'diary',
        diaryEntryId: diaryId,
      };
      state.data.pins.push(pinObj);
      createdPinIds.push(pinObj.id);
    }

    for (const nr of result.newRoutes || []) {
      state.data.routes.push({ ...nr, cityId: nr.cityId || state.activeCityId, day: nr.day || state.diaryDay });
    }

    state.data.diaryEntries = state.data.diaryEntries || [];
    state.data.diaryEntries.push({
      id: diaryId,
      cityId: state.activeCityId,
      day: state.diaryDay,
      createdAt: new Date().toISOString(),
      source,
      rawText,
      summary: result.entrySummary || `${createdPinIds.length} yeni durak`,
      createdPinIds,
    });

    await store.saveTrip(state.data);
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
  const dist = getDistrictMap()[pin.districtId];
  const cat = CATEGORY_META[pin.category] || CATEGORY_META.landmark;
  const distPins = getCityPins(pin.cityId).filter((p) => p.districtId === pin.districtId);
  const idx = distPins.findIndex((p) => p.id === pin.id);
  const prevPin = idx > 0 ? distPins[idx - 1] : null;
  const nextPin = idx >= 0 && idx < distPins.length - 1 ? distPins[idx + 1] : null;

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

  const gmapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}&travelmode=transit`;

  return `
    <div class="space-y-3.5 pb-2">
      <div class="flex items-start justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold text-white" style="background:${esc(dist?.color || '#C54027')}">
            ${esc(dist?.emoji || '📍')} ${esc(dist?.name || pin.districtId)}
          </span>
          <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cat.bg}">${cat.emoji} ${cat.label}</span>
        </div>
        <button data-close-detail class="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-500 shrink-0">
          <i data-lucide="x" class="w-4 h-4"></i>
        </button>
      </div>

      <div>
        <h2 class="font-display font-extrabold text-lg text-slate-900 leading-tight">${esc(pin.name)}</h2>
        ${pin.address ? `<div class="text-[11px] text-slate-500 mt-1">${esc(pin.address)}</div>` : ''}
      </div>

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
        <a href="${gmapsUrl}" target="_blank" rel="noopener noreferrer" class="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#192F3A] text-white text-xs font-bold hover:opacity-95">
          <i data-lucide="navigation" class="w-3.5 h-3.5"></i> Google Maps
        </a>
        ${outgoingRoute ? `
          <button data-show-route="${esc(outgoingRoute.id)}" class="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold">
            <i data-lucide="route" class="w-3.5 h-3.5"></i> Sonraki Rota
          </button>
        ` : `
          <button data-delete-pin="${esc(pin.id)}" class="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i> Pini Sil
          </button>
        `}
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
  const fromPin = pinMap[route.fromPinId];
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
        Herhangi bir pine tıkladığında kişisel Google Maps notunu, metro/yürüyüş tarifini ve vergi iadesi ipuçlarını burada göreceksin.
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
    const pin = getPinMap()[tipForm.dataset.tipPin];
    if (!pin) return;

    const brandsRaw = String(fd.get('brands') || '').trim();
    const brands = brandsRaw ? brandsRaw.split(',').map((s) => s.trim()).filter(Boolean) : undefined;

    pin.highlights = pin.highlights || [];
    pin.highlights.unshift({
      type: String(fd.get('type') || 'tip'),
      title: String(fd.get('title') || '').trim(),
      detail: String(fd.get('detail') || '').trim(),
      ...(brands?.length ? { brands } : {}),
    });

    await store.saveTrip(state.data);
    renderAll();
    showToast('✓ Not / İndirim eklendi!');
  });

  container.querySelector('[data-delete-pin]')?.addEventListener('click', async (e) => {
    const pinId = e.currentTarget.dataset.deletePin;
    if (!confirm('Bu pini rehberden silmek istiyor musun?')) return;
    state.data.pins = state.data.pins.filter((p) => p.id !== pinId);
    state.data.routes = state.data.routes.filter((r) => r.fromPinId !== pinId && r.toPinId !== pinId);
    state.selectedPinId = null;
    await store.saveTrip(state.data);
    if (isMobile()) closeMobileSheet();
    else state.desktopTab = 'districts';
    renderAll();
    showToast('Pin silindi.');
  });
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

/* ---------------- OFFLINE MAP PACK & SETTINGS ---------------- */

async function refreshOfflineStats() {
  state.offlineManifest = await store.getOfflineManifest();
  state.cachedTileCount = await store.getCachedTileCount();
  updateOfflineStatusUI();
}

function updateOfflineStatusUI() {
  const total = state.offlineManifest?.totalTiles || 1114;
  const sizeMB = state.offlineManifest?.totalSizeMB || 35.1;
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
    state.data = await store.forceReloadFromServer();
    renderAll();
    showToast('✓ 7 şehir atlası güncellendi!');
  } catch {
    showToast('Çevrimdışı moddasın — tüm veriler cihazında kayıtlı.');
  }
}

/* ---------------- BOOTSTRAP ---------------- */

async function init() {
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
  });

  // Search Input Wiring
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

  document.querySelectorAll('.desktop-tabs .nav-pill').forEach((btn) => {
    btn.addEventListener('click', () => setDesktopTab(btn.dataset.tab));
  });
  document.querySelectorAll('[data-mobile-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setMobileTab(btn.dataset.mobileTab));
  });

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

  document.getElementById('btn-offline-modal')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-offline-pill')?.addEventListener('click', openSettingsModal);
  document.getElementById('btn-mobile-offline')?.addEventListener('click', openSettingsModal);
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
    const regions = ['tokyo', 'kyoto', 'osaka'].includes(cid) ? [cid, 'japan'] : [cid];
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
    showToast('✓ 7 şehir atlası JSON indirildi.');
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
      if (!parsed.cities || !parsed.pins || !parsed.districts) throw new Error('Geçersiz TabiPin JSON');
      state.data = parsed;
      await store.saveTrip(state.data);
      state.activeDistrictId = 'all';
      renderAll();
      mapEngine.focusCity(getActiveCity(), getCityPins());
      closeSettingsModal();
      showToast(`✓ ${parsed.pins.length} durak içe aktarıldı!`);
    } catch (err) {
      showToast(`Hata: ${err.message}`);
    }
  });

  document.getElementById('btn-reset-demo')?.addEventListener('click', async () => {
    await handleSyncFromServer();
    state.activeDistrictId = 'all';
    state.activeCategory = 'all';
    state.selectedPinId = null;
    state.selectedRouteId = null;
    renderAll();
    mapEngine.focusCity(getActiveCity(), getCityPins());
    closeSettingsModal();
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

    state.data.districts.push(newDistrict);
    await store.saveTrip(state.data);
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
