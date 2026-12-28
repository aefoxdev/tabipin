/**
 * store.js — Hybrid persistence + Offline Tile Cache Manager for TabiPin
 */

const STORAGE_KEY = 'tabipin_trip_data_v3';
const SETTINGS_KEY = 'tabipin_settings_v3';
const TILES_CACHE_NAME = 'tabipin-tiles-v3';

export const store = {
  serverAvailable: false,

  async _fetchRemoteTrip() {
    // 1. Try local Python server API if running locally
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

    // 2. Fall back to static ./data/trip.json (GitHub Pages / Netlify / PWA!)
    try {
      const res = await fetch('./data/trip.json', { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json && Array.isArray(json.cities) && Array.isArray(json.pins)) {
          return json;
        }
      }
    } catch {
      // Offline — will fall back to localStorage
    }
    return null;
  },

  async loadTrip() {
    const serverData = await this._fetchRemoteTrip();

    const localRaw = localStorage.getItem(STORAGE_KEY);
    let localData = null;
    if (localRaw) {
      try {
        const parsed = JSON.parse(localRaw);
        if (parsed && Array.isArray(parsed.cities)) {
          localData = parsed;
        }
      } catch {
        localData = null;
      }
    }

    if (serverData && localData) {
      const serverTs = Date.parse(serverData?.trip?.updatedAt || 0) || 0;
      const localTs = Date.parse(localData?.trip?.updatedAt || 0) || 0;
      if (serverTs >= localTs) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(serverData));
        return serverData;
      }
      return localData;
    }

    if (serverData) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serverData));
      return serverData;
    }

    if (localData) return localData;

    throw new Error('Seyahat verisi yüklenemedi.');
  },

  async saveTrip(data) {
    data.trip.updatedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));

    if (this.serverAvailable) {
      try {
        await fetch('./api/trip', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });
      } catch (err) {
        console.warn('[TabiPin] Server sync skipped:', err);
      }
    }
    return data;
  },

  async forceReloadFromServer() {
    const data = await this._fetchRemoteTrip();
    if (!data) throw new Error('Sunucudan güncel veri alınamadı');
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return data;
  },

  loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      return raw ? JSON.parse(raw) : { geminiApiKey: '', mapMode: 'offline' };
    } catch {
      return { geminiApiKey: '', mapMode: 'offline' };
    }
  },

  saveSettings(settings) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  },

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
    const manifest = await this.getOfflineManifest();
    if (!manifest || !manifest.regions) {
      throw new Error('Çevrimdışı harita paketi bulunamadı.');
    }

    const selectedRegions = regionIds
      ? regionIds.map((id) => manifest.regions[id]).filter(Boolean)
      : Object.values(manifest.regions);

    const allUrls = [];
    for (const region of selectedRegions) {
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

    return { cached: done, total, sizeMB: manifest.totalSizeMB };
  },

  async cacheAllOfflineTiles(onProgress) {
    return this.cacheOfflineTiles(onProgress, null);
  },

  exportJSON(data) {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${data.trip.id || 'tabipin-japonya'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  },

  toMarkdownGuide(data) {
    const lines = [];
    lines.push(`# ${data.trip.title}`);
    lines.push(`_${data.cities.map((c) => c.name).join(' • ')} • ${data.pins.length} durak • ${data.districts.length} semt_\n`);

    const distMap = Object.fromEntries(data.districts.map((d) => [d.id, d]));

    for (const city of data.cities) {
      lines.push(`## ${city.emoji} ${city.name} (${city.jpName})`);
      const cityPins = data.pins.filter((p) => p.cityId === city.id).sort((a, b) => a.order - b.order);
      for (const pin of cityPins) {
        const dist = distMap[pin.districtId];
        lines.push(`### ${pin.order}. ${pin.name} (${dist ? dist.name : pin.districtId} — Gün ${pin.day})`);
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
