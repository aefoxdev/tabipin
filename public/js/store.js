/**
 * store.js — Non-Destructive Merge Store + Offline Tile Cache Manager for TabiPin v4
 * Separates base atlas (./data/trip.json) from local device edits (userOverlay)
 * so GitHub Pages updates NEVER wipe notes, visited flags, favorites, or expenses.
 */

const LEGACY_STORAGE_KEY = 'tabipin_trip_data_v3';
const BASE_STORAGE_KEY = 'tabipin_base_data_v4';
const OVERLAY_STORAGE_KEY = 'tabipin_user_overlay_v1';
const SETTINGS_KEY = 'tabipin_settings_v3';
const TILES_CACHE_NAME = 'tabipin-tiles-v3';

function defaultOverlay() {
  return {
    visited: {},
    favorites: {},
    pinEdits: {},
    addedPins: [],
    deletedPinIds: [],
    addedDistricts: [],
    addedRoutes: [],
    addedDiaryEntries: [],
    expenses: [],
    rates: {
      JPY_TRY: 0.24,
      EUR_TRY: 38.5,
      updatedAt: null,
    },
    updatedAt: null,
  };
}

function isLocalDevHost() {
  const h = window.location.hostname || '';
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '' ||
    /^192\.168\./.test(h) ||
    /^10\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h)
  );
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export const store = {
  serverAvailable: false,
  baseData: null,
  overlay: defaultOverlay(),

  async requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        await navigator.storage.persist();
      }
    } catch {
      // Non-critical
    }
  },

  loadOverlay() {
    try {
      const raw = localStorage.getItem(OVERLAY_STORAGE_KEY);
      if (!raw) {
        this.overlay = defaultOverlay();
        return this.overlay;
      }
      const parsed = JSON.parse(raw);
      this.overlay = {
        ...defaultOverlay(),
        ...parsed,
        visited: parsed.visited || {},
        favorites: parsed.favorites || {},
        pinEdits: parsed.pinEdits || {},
        addedPins: Array.isArray(parsed.addedPins) ? parsed.addedPins : [],
        deletedPinIds: Array.isArray(parsed.deletedPinIds) ? parsed.deletedPinIds : [],
        addedDistricts: Array.isArray(parsed.addedDistricts) ? parsed.addedDistricts : [],
        addedRoutes: Array.isArray(parsed.addedRoutes) ? parsed.addedRoutes : [],
        addedDiaryEntries: Array.isArray(parsed.addedDiaryEntries) ? parsed.addedDiaryEntries : [],
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
        rates: {
          ...defaultOverlay().rates,
          ...(parsed.rates || {}),
        },
      };
      return this.overlay;
    } catch {
      this.overlay = defaultOverlay();
      return this.overlay;
    }
  },

  saveOverlay() {
    this.overlay.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(OVERLAY_STORAGE_KEY, JSON.stringify(this.overlay));
    } catch (err) {
      console.warn('[TabiPin] Overlay save error:', err);
    }
    return this.overlay;
  },

  _migrateLegacyIfNeeded(baseData) {
    if (localStorage.getItem(OVERLAY_STORAGE_KEY)) return;
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!legacyRaw) return;
    try {
      const legacy = JSON.parse(legacyRaw);
      if (!legacy || !Array.isArray(legacy.pins)) return;
      const basePinIds = new Set(baseData.pins.map((p) => p.id));
      const baseDistIds = new Set(baseData.districts.map((d) => d.id));
      const baseRouteIds = new Set(baseData.routes.map((r) => r.id));
      const baseDiaryIds = new Set((baseData.diaryEntries || []).map((e) => e.id));

      const overlay = defaultOverlay();
      for (const d of legacy.districts || []) {
        if (!baseDistIds.has(d.id)) overlay.addedDistricts.push(d);
      }
      for (const p of legacy.pins || []) {
        if (!basePinIds.has(p.id) && p.origin === 'diary') overlay.addedPins.push(p);
      }
      for (const r of legacy.routes || []) {
        if (!baseRouteIds.has(r.id)) overlay.addedRoutes.push(r);
      }
      for (const e of legacy.diaryEntries || []) {
        if (!baseDiaryIds.has(e.id)) overlay.addedDiaryEntries.push(e);
      }
      if (
        overlay.addedDistricts.length ||
        overlay.addedPins.length ||
        overlay.addedRoutes.length ||
        overlay.addedDiaryEntries.length
      ) {
        this.overlay = overlay;
        this.saveOverlay();
      }
    } catch {
      // Ignore corrupt legacy cache
    }
  },

  mergeTrip(baseData, overlay = this.overlay) {
    const merged = deepClone(baseData);
    merged.districts = merged.districts || [];
    merged.pins = merged.pins || [];
    merged.routes = merged.routes || [];
    merged.diaryEntries = merged.diaryEntries || [];

    // 1. Merge user-added districts
    const distIds = new Set(merged.districts.map((d) => d.id));
    for (const d of overlay.addedDistricts || []) {
      if (!distIds.has(d.id)) {
        merged.districts.push(deepClone(d));
        distIds.add(d.id);
      }
    }

    // 2. Filter deleted pins & apply edits to base pins
    const deletedSet = new Set(overlay.deletedPinIds || []);
    merged.pins = merged.pins.filter((p) => !deletedSet.has(p.id));

    const applyEdit = (pin) => {
      const edit = overlay.pinEdits?.[pin.id];
      if (!edit) return pin;
      const updated = { ...pin };
      for (const key of ['name', 'subtitle', 'category', 'day', 'districtId', 'lat', 'lng', 'summary', 'address', 'hours', 'priceLevel', 'bookingNote', 'bookingUrl']) {
        if (edit[key] !== undefined) updated[key] = edit[key];
      }
      if (Array.isArray(edit.extraHighlights) && edit.extraHighlights.length) {
        const existingTitles = new Set((updated.highlights || []).map((h) => `${h.title}::${h.detail}`));
        const toAdd = edit.extraHighlights.filter((h) => !existingTitles.has(`${h.title}::${h.detail}`));
        updated.highlights = [...toAdd, ...(updated.highlights || [])];
      }
      return updated;
    };

    merged.pins = merged.pins.map(applyEdit);

    // 3. Append user-added pins
    const pinIds = new Set(merged.pins.map((p) => p.id));
    for (const p of overlay.addedPins || []) {
      if (!pinIds.has(p.id) && !deletedSet.has(p.id)) {
        merged.pins.push(applyEdit(deepClone(p)));
        pinIds.add(p.id);
      }
    }

    // 4. Append user-added routes (and drop routes whose pins were deleted)
    const routeIds = new Set(merged.routes.map((r) => r.id));
    for (const r of overlay.addedRoutes || []) {
      if (!routeIds.has(r.id)) {
        merged.routes.push(deepClone(r));
        routeIds.add(r.id);
      }
    }
    merged.routes = merged.routes.filter((r) => !deletedSet.has(r.fromPinId) && !deletedSet.has(r.toPinId));

    // 5. Append user-added diary entries
    const diaryIds = new Set(merged.diaryEntries.map((e) => e.id));
    for (const e of overlay.addedDiaryEntries || []) {
      if (!diaryIds.has(e.id)) {
        merged.diaryEntries.push(deepClone(e));
        diaryIds.add(e.id);
      }
    }

    return merged;
  },

  async _fetchRemoteTrip() {
    // 1. Only probe local Python server API when on localhost / LAN (eliminates 404 noise on GitHub Pages)
    if (isLocalDevHost()) {
      try {
        const res = await fetch('./api/trip', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (json && Array.isArray(json.cities) && Array.isArray(json.pins)) {
            this.serverAvailable = true;
            return json;
          }
        }
      } catch {
        this.serverAvailable = false;
      }
    } else {
      this.serverAvailable = false;
    }

    // 2. Fetch static ./data/trip.json (GitHub Pages / PWA)
    try {
      const res = await fetch('./data/trip.json', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.cities) && Array.isArray(json.pins)) {
          return json;
        }
      }
    } catch {
      // Offline — will fall back to cached baseData in localStorage
    }
    return null;
  },

  async loadTrip() {
    this.requestPersistentStorage();
    this.loadOverlay();

    const remoteData = await this._fetchRemoteTrip();

    let cachedBase = null;
    try {
      const raw = localStorage.getItem(BASE_STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.cities) && Array.isArray(parsed.pins)) {
          cachedBase = parsed;
        }
      }
    } catch {
      cachedBase = null;
    }

    if (remoteData) {
      this.baseData = remoteData;
      try {
        localStorage.setItem(BASE_STORAGE_KEY, JSON.stringify(remoteData));
      } catch {
        // Storage full fallback
      }
      this._migrateLegacyIfNeeded(remoteData);
      return this.mergeTrip(this.baseData, this.overlay);
    }

    if (cachedBase) {
      this.baseData = cachedBase;
      return this.mergeTrip(this.baseData, this.overlay);
    }

    throw new Error('Seyahat verisi yüklenemedi.');
  },

  // Safe reload: fetches latest GitHub trip.json and KEEPS user overlay intact!
  async syncBaseFromServer() {
    const remote = await this._fetchRemoteTrip();
    if (!remote) throw new Error('Sunucudan güncel veri alınamadı');
    this.baseData = remote;
    localStorage.setItem(BASE_STORAGE_KEY, JSON.stringify(remote));
    return this.mergeTrip(this.baseData, this.overlay);
  },

  // Explicit hard reset (only when user confirms wiping local edits)
  async hardResetToServer() {
    const remote = await this._fetchRemoteTrip();
    if (!remote) throw new Error('Sunucudan güncel veri alınamadı');
    this.baseData = remote;
    this.overlay = defaultOverlay();
    localStorage.setItem(BASE_STORAGE_KEY, JSON.stringify(remote));
    localStorage.removeItem(OVERLAY_STORAGE_KEY);
    return this.mergeTrip(this.baseData, this.overlay);
  },

  async _syncToLocalServer(mergedData) {
    if (!this.serverAvailable) return;
    try {
      const toSend = deepClone(mergedData);
      toSend.trip.updatedAt = new Date().toISOString();
      await fetch('./api/trip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(toSend),
      });
    } catch (err) {
      console.warn('[TabiPin] Local server sync skipped:', err);
    }
  },

  /* -------- GRANULAR USER MUTATIONS (NEVER LOST ON GITHUB UPDATE) -------- */

  isVisited(pinId) {
    return Boolean(this.overlay.visited[pinId]);
  },

  isFavorite(pinId) {
    return Boolean(this.overlay.favorites[pinId]);
  },

  toggleVisited(pinId) {
    if (this.overlay.visited[pinId]) {
      delete this.overlay.visited[pinId];
    } else {
      this.overlay.visited[pinId] = true;
    }
    this.saveOverlay();
    return Boolean(this.overlay.visited[pinId]);
  },

  toggleFavorite(pinId) {
    if (this.overlay.favorites[pinId]) {
      delete this.overlay.favorites[pinId];
    } else {
      this.overlay.favorites[pinId] = true;
    }
    this.saveOverlay();
    return Boolean(this.overlay.favorites[pinId]);
  },

  async addPinHighlight(pinId, highlight, currentMerged) {
    const edit = this.overlay.pinEdits[pinId] || {};
    edit.extraHighlights = [highlight, ...(edit.extraHighlights || [])];
    this.overlay.pinEdits[pinId] = edit;
    this.saveOverlay();
    const merged = this.mergeTrip(this.baseData, this.overlay);
    await this._syncToLocalServer(merged);
    return merged;
  },

  async updatePin(pinId, patch) {
    // If pin is in addedPins, update there too
    const addedIdx = this.overlay.addedPins.findIndex((p) => p.id === pinId);
    if (addedIdx >= 0) {
      this.overlay.addedPins[addedIdx] = { ...this.overlay.addedPins[addedIdx], ...patch };
    }
    this.overlay.pinEdits[pinId] = {
      ...(this.overlay.pinEdits[pinId] || {}),
      ...patch,
    };
    this.saveOverlay();
    const merged = this.mergeTrip(this.baseData, this.overlay);
    await this._syncToLocalServer(merged);
    return merged;
  },

  async addUserPin(pinObj) {
    this.overlay.addedPins.push(deepClone(pinObj));
    this.saveOverlay();
    const merged = this.mergeTrip(this.baseData, this.overlay);
    await this._syncToLocalServer(merged);
    return merged;
  },

  async addUserDistrict(districtObj) {
    this.overlay.addedDistricts.push(deepClone(districtObj));
    this.saveOverlay();
    const merged = this.mergeTrip(this.baseData, this.overlay);
    await this._syncToLocalServer(merged);
    return merged;
  },

  async addDiaryBundle({ newDistricts = [], newPins = [], newRoutes = [], diaryEntry = null }) {
    for (const d of newDistricts) {
      if (!this.overlay.addedDistricts.some((x) => x.id === d.id)) {
        this.overlay.addedDistricts.push(deepClone(d));
      }
    }
    for (const p of newPins) {
      this.overlay.addedPins.push(deepClone(p));
    }
    for (const r of newRoutes) {
      this.overlay.addedRoutes.push(deepClone(r));
    }
    if (diaryEntry) {
      this.overlay.addedDiaryEntries.push(deepClone(diaryEntry));
    }
    this.saveOverlay();
    const merged = this.mergeTrip(this.baseData, this.overlay);
    await this._syncToLocalServer(merged);
    return merged;
  },

  async deletePin(pinId) {
    this.overlay.addedPins = this.overlay.addedPins.filter((p) => p.id !== pinId);
    if (!this.overlay.deletedPinIds.includes(pinId)) {
      this.overlay.deletedPinIds.push(pinId);
    }
    delete this.overlay.visited[pinId];
    delete this.overlay.favorites[pinId];
    delete this.overlay.pinEdits[pinId];
    this.saveOverlay();
    const merged = this.mergeTrip(this.baseData, this.overlay);
    await this._syncToLocalServer(merged);
    return merged;
  },

  /* -------- EXPENSES & CURRENCY RATES -------- */

  getRates() {
    return this.overlay.rates;
  },

  saveRates({ JPY_TRY, EUR_TRY }) {
    this.overlay.rates = {
      JPY_TRY: Number(JPY_TRY) || 0.24,
      EUR_TRY: Number(EUR_TRY) || 38.5,
      updatedAt: new Date().toISOString(),
    };
    this.saveOverlay();
    return this.overlay.rates;
  },

  getExpenses() {
    return this.overlay.expenses || [];
  },

  addExpense(expense) {
    const item = {
      id: `exp-${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
      ...expense,
    };
    this.overlay.expenses = [item, ...(this.overlay.expenses || [])];
    this.saveOverlay();
    return item;
  },

  deleteExpense(expenseId) {
    this.overlay.expenses = (this.overlay.expenses || []).filter((e) => e.id !== expenseId);
    this.saveOverlay();
  },

  /* -------- IMPORT / EXPORT -------- */

  async importBackup(parsed) {
    if (!parsed || !Array.isArray(parsed.cities) || !Array.isArray(parsed.pins) || !Array.isArray(parsed.districts)) {
      throw new Error('Geçersiz TabiPin JSON');
    }
    if (parsed._tabipinOverlay) {
      this.overlay = { ...defaultOverlay(), ...parsed._tabipinOverlay };
      this.saveOverlay();
      const baseClean = deepClone(parsed);
      delete baseClean._tabipinOverlay;
      this.baseData = baseClean;
      localStorage.setItem(BASE_STORAGE_KEY, JSON.stringify(baseClean));
      return this.mergeTrip(this.baseData, this.overlay);
    }
    this.baseData = parsed;
    localStorage.setItem(BASE_STORAGE_KEY, JSON.stringify(parsed));
    const merged = this.mergeTrip(this.baseData, this.overlay);
    await this._syncToLocalServer(merged);
    return merged;
  },

  exportJSON(mergedData) {
    const payload = {
      ...mergedData,
      _tabipinOverlay: this.overlay,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${mergedData.trip.id || 'tabipin-atlas'}-yedek.json`;
    a.click();
    URL.revokeObjectURL(url);
  },

  /* -------- SETTINGS -------- */

  loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return { geminiApiKey: '', mapMode: 'offline', darkMode: false, ...parsed };
    } catch {
      return { geminiApiKey: '', mapMode: 'offline', darkMode: false };
    }
  },

  saveSettings(settings) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  },

  /* -------- OFFLINE TILES -------- */

  async getOfflineManifest() {
    try {
      const res = await fetch('./tiles/manifest.json');
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  },

  async getCachedTileCount() {
    if (!('caches' in window)) return 0;
    try {
      const cache = await caches.open(TILES_CACHE_NAME);
      const keys = await cache.keys();
      return keys.filter((req) => new URL(req.url).pathname.includes('/tiles/')).length;
    } catch {
      return 0;
    }
  },

  async cacheOfflineTiles(onProgress, regionIds = null) {
    if (!('caches' in window)) {
      throw new Error('Bu tarayıcı Cache Storage desteklemiyor.');
    }
    await this.requestPersistentStorage();
    const manifest = await this.getOfflineManifest();
    if (!manifest || !manifest.regions) {
      throw new Error('Çevrimdışı harita paketi bulunamadı.');
    }

    const selectedRegions = regionIds
      ? regionIds.map((id) => manifest.regions[id]).filter(Boolean)
      : Object.values(manifest.regions);

    const allUrls = [];
    let selectedSizeMB = 0;
    for (const region of selectedRegions) {
      selectedSizeMB += Number(region.sizeMB || 0);
      for (const rawPath of region.tiles || []) {
        const cleanRel = rawPath.startsWith('/') ? `.${rawPath}` : `./${rawPath.replace(/^\.\//, '')}`;
        allUrls.push(new URL(cleanRel, window.location.href).href);
      }
    }

    const uniqueUrls = [...new Set(allUrls)];
    const cache = await caches.open(TILES_CACHE_NAME);

    let done = 0;
    const total = uniqueUrls.length;
    const concurrency = 12;

    for (let i = 0; i < total; i += concurrency) {
      const batch = uniqueUrls.slice(i, i + concurrency);
      await Promise.allSettled(
        batch.map(async (url) => {
          const exists = await cache.match(url);
          if (!exists) {
            const resp = await fetch(url);
            if (resp.ok) await cache.put(url, resp);
          }
          done++;
        })
      );
      if (onProgress) onProgress(done, total);
    }

    return {
      cached: done,
      total,
      sizeMB: Number((regionIds ? selectedSizeMB : manifest.totalSizeMB).toFixed(2)),
    };
  },

  async cacheAllOfflineTiles(onProgress) {
    return this.cacheOfflineTiles(onProgress, null);
  },

  toMarkdownGuide(data) {
    const lines = [];
    lines.push(`# ${data.trip.title}`);
    lines.push(`_${data.cities.map((c) => c.name).join(' • ')} • ${data.pins.length} durak • ${data.districts.length} semt_\n`);

    const distMap = Object.fromEntries(data.districts.map((d) => [d.id, d]));

    for (const city of data.cities) {
      lines.push(`## ${city.emoji} ${city.name} (${city.jpName || ''})`);
      const cityPins = data.pins.filter((p) => p.cityId === city.id).sort((a, b) => a.order - b.order);
      for (const pin of cityPins) {
        const dist = distMap[pin.districtId];
        const status = `${this.isVisited(pin.id) ? '✓ ' : ''}${this.isFavorite(pin.id) ? '⭐ ' : ''}`;
        const dayStr = pin.day > 0 ? `Gün ${pin.day}` : 'Havuz';
        lines.push(`### ${status}${pin.order}. ${pin.name} (${dist ? dist.name : pin.districtId} — ${dayStr})`);
        if (pin.hours) lines.push(`- **Saat:** ${pin.hours}`);
        if (pin.priceLevel) lines.push(`- **Bütçe:** ${pin.priceLevel}`);
        if (pin.bookingNote) lines.push(`- **Rezervasyon:** ${pin.bookingNote}`);
        if (pin.summary) lines.push(pin.summary);
        if (pin.howToGetHere?.summary) lines.push(`- **Ulaşım:** ${pin.howToGetHere.summary}`);
        for (const h of pin.highlights || []) {
          const b = h.brands?.length ? ` [${h.brands.join(', ')}]` : '';
          lines.push(`- **${h.title}:** ${h.detail}${b}`);
        }
        lines.push('');
      }
    }
    return lines.join('\n');
  },
};
