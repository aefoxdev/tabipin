/**
 * mapEngine.js — 100% Offline-First Leaflet Map Engine for TabiPin v4
 * Features:
 *  - Bundled bilingual offline street maps (./tiles/{z}/{x}/{y}.jpg) up to Z15 + smooth overzoom to Z18
 *  - Real-time offline GPS location tracking (blue pulsing dot + accuracy ring)
 *  - Zero-dependency screen-space pin clustering for dense cities (e.g., Tokyo 107 pins)
 *  - Visited (✓) and Favorite (⭐) marker badges
 *  - Outlier-safe city framing + pixel-accurate mobile bottom-sheet centering
 */

const CATEGORY_EMOJI = {
  hotel: '🏨',
  transit: '🚇',
  landmark: '🗼',
  shopping: '🛍️',
  market: '🛒',
  food: '🍜',
  bar: '🍹',
  cafe: '☕',
  nature: '🌿',
};

export function distanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistance(meters) {
  if (meters == null || !Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters / 10) * 10 || Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export function estimateWalkMin(meters) {
  if (meters == null || !Number.isFinite(meters)) return 0;
  return Math.max(1, Math.round(meters / 75));
}

// Custom Leaflet Layer: tries local bundled offline tile first, seamlessly falls back online if missing
const OfflineFirstTileLayer = L.TileLayer.extend({
  createTile(coords, done) {
    const tile = document.createElement('img');
    tile.alt = '';
    tile.setAttribute('role', 'presentation');

    const z = coords.z;
    const x = coords.x;
    const y = coords.y;

    const localUrl = `./tiles/${z}/${x}/${y}.jpg`;
    const onlineUrl = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;

    let triedFallback = false;

    tile.onload = () => done(null, tile);
    tile.onerror = () => {
      if (!triedFallback && navigator.onLine) {
        triedFallback = true;
        tile.src = onlineUrl;
      } else {
        tile.src =
          'data:image/svg+xml;charset=UTF-8,' +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#EEF2F6"/><path d="M0 0h256v256" fill="none" stroke="#E2E8F0" stroke-width="1"/></svg>'
          );
        done(null, tile);
      }
    };

    tile.src = localUrl;
    return tile;
  },
});

export class MapEngine {
  constructor(containerId, { onPinClick, onRouteClick, onMapClick, onLocationUpdate }) {
    this.onPinClick = onPinClick;
    this.onRouteClick = onRouteClick;
    this.onMapClick = onMapClick;
    this.onLocationUpdate = onLocationUpdate;
    this.showRoutes = true;
    this.pickCallback = null;
    this.lastRenderArgs = null;
    this.watchId = null;
    this.userLocation = null;

    this.map = L.map(containerId, {
      zoomControl: false,
      attributionControl: true,
      tap: true,
      minZoom: 7,
      maxZoom: 18,
    }).setView([35.6812, 139.7671], 12);

    this.tileLayer = new OfflineFirstTileLayer('', {
      attribution: 'TabiPin Çevrimdışı Harita • Esri World Street Map',
      maxNativeZoom: 15,
      maxZoom: 18,
      minZoom: 7,
    }).addTo(this.map);

    this.routesLayer = L.layerGroup().addTo(this.map);
    this.pinsLayer = L.layerGroup().addTo(this.map);
    this.userLayer = L.layerGroup().addTo(this.map);

    this.map.on('click', (e) => {
      if (this.pickCallback) {
        const cb = this.pickCallback;
        this.pickCallback = null;
        cb(e.latlng);
        return;
      }
      if (this.onMapClick) this.onMapClick();
    });

    // Re-evaluate screen-space clusters smoothly on zoom
    this.map.on('zoomend', () => {
      if (this.lastRenderArgs) {
        this._renderPinsOnly(this.lastRenderArgs.tripData, this.lastRenderArgs.opts);
      }
    });
  }

  startPickLocation(callback) {
    this.pickCallback = callback;
  }

  cancelPickLocation() {
    this.pickCallback = null;
  }

  setShowRoutes(show) {
    this.showRoutes = show;
    if (show) {
      this.routesLayer.addTo(this.map);
    } else {
      this.map.removeLayer(this.routesLayer);
    }
  }

  /* -------- OFFLINE-CAPABLE GPS TRACKING -------- */

  locateUser({ flyTo = true } = {}) {
    return new Promise((resolve, reject) => {
      if (!('geolocation' in navigator)) {
        reject(new Error('Tarayıcın GPS konumunu desteklemiyor.'));
        return;
      }

      const handleSuccess = (pos) => {
        const loc = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy || 30,
        };
        this.userLocation = loc;
        this._drawUserLocation(loc);
        if (this.onLocationUpdate) this.onLocationUpdate(loc);
        if (flyTo) {
          this.map.flyTo([loc.lat, loc.lng], Math.max(this.map.getZoom(), 15), { duration: 0.7 });
        }
        resolve(loc);
      };

      const handleError = (err) => {
        const msg =
          err.code === 1
            ? 'Konum izni reddedildi.'
            : err.code === 2
            ? 'GPS sinyali alınamıyor (açık alana çık veya konum servisini aç).'
            : 'Konum zaman aşımına uğradı.';
        reject(new Error(msg));
      };

      navigator.geolocation.getCurrentPosition(handleSuccess, handleError, {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 15000,
      });

      if (this.watchId == null) {
        this.watchId = navigator.geolocation.watchPosition(
          (pos) => {
            const loc = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: pos.coords.accuracy || 30,
            };
            this.userLocation = loc;
            this._drawUserLocation(loc);
            if (this.onLocationUpdate) this.onLocationUpdate(loc);
          },
          () => {},
          { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }
        );
      }
    });
  }

  _drawUserLocation(loc) {
    this.userLayer.clearLayers();
    if (!loc) return;

    const radius = Math.min(Math.max(loc.accuracy || 25, 15), 250);
    L.circle([loc.lat, loc.lng], {
      radius,
      color: '#2563EB',
      weight: 1.5,
      fillColor: '#3B82F6',
      fillOpacity: 0.14,
      interactive: false,
    }).addTo(this.userLayer);

    const userIcon = L.divIcon({
      className: 'user-gps-wrapper',
      iconSize: [22, 22],
      iconAnchor: [11, 11],
      html: `<div class="user-gps-dot"><span class="user-gps-pulse"></span><span class="user-gps-core"></span></div>`,
    });

    L.marker([loc.lat, loc.lng], {
      icon: userIcon,
      zIndexOffset: 2000,
      interactive: false,
    }).addTo(this.userLayer);
  }

  /* -------- RENDER ROUTES + CLUSTERED PINS -------- */

  render(tripData, opts = {}) {
    this.lastRenderArgs = { tripData, opts };
    this._renderRoutesOnly(tripData, opts);
    this._renderPinsOnly(tripData, opts);
  }

  _renderRoutesOnly(tripData, opts) {
    const { activeCityId = 'tokyo', activeDistrictId = 'all', selectedRouteId = null } = opts;
    this.routesLayer.clearLayers();

    const cityPins = tripData.pins.filter((p) => p.cityId === activeCityId);
    const cityRoutes = tripData.routes.filter((r) => r.cityId === activeCityId);
    const pinMap = Object.fromEntries(cityPins.map((p) => [p.id, p]));

    for (const route of cityRoutes) {
      const fromPin = pinMap[route.fromPinId];
      const toPin = pinMap[route.toPinId];
      if (!fromPin || !toPin) continue;

      const isRelevant =
        activeDistrictId === 'all' ||
        fromPin.districtId === activeDistrictId ||
        toPin.districtId === activeDistrictId;

      const isSelected = selectedRouteId === route.id;
      const latlngs = [
        [fromPin.lat, fromPin.lng],
        ...(route.waypoints || []),
        [toPin.lat, toPin.lng],
      ];

      const isWalk = route.mode === 'walk';
      const baseColor = route.lineColor || (isWalk ? '#64748B' : '#0EA5E9');
      const opacity = isSelected ? 1 : isRelevant ? 0.9 : 0.14;

      if (!isWalk && isRelevant) {
        L.polyline(latlngs, {
          color: '#FFFFFF',
          weight: isSelected ? 9 : 7,
          opacity: isSelected ? 0.96 : 0.85,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(this.routesLayer);
      }

      const line = L.polyline(latlngs, {
        color: baseColor,
        weight: isSelected ? 5.5 : isWalk ? 3.5 : 4.5,
        opacity,
        dashArray: isWalk ? '6, 8' : null,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(this.routesLayer);

      line.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (this.onRouteClick) this.onRouteClick(route.id);
      });

      if (isRelevant && (activeDistrictId !== 'all' || !isWalk || isSelected)) {
        const mid = this._getMidpoint(latlngs);
        const iconEmoji = isWalk ? '🚶' : '🚇';
        const shortLabel = isWalk
          ? `${route.durationMin || 5} dk`
          : `${route.lineName} • ${route.durationMin || 12} dk`;

        const badgeIcon = L.divIcon({
          className: 'route-badge-wrapper',
          iconSize: [0, 0],
          html: `<div class="route-badge" style="--route-color:${baseColor}">
            <span>${iconEmoji}</span>
            <span>${this._escape(shortLabel)}</span>
          </div>`,
        });

        const badgeMarker = L.marker(mid, {
          icon: badgeIcon,
          zIndexOffset: isSelected ? 600 : 100,
        }).addTo(this.routesLayer);

        badgeMarker.on('click', (e) => {
          L.DomEvent.stopPropagation(e);
          if (this.onRouteClick) this.onRouteClick(route.id);
        });
      }
    }
  }

  _renderPinsOnly(tripData, opts) {
    const {
      activeCityId = 'tokyo',
      activeDistrictId = 'all',
      activeCategory = 'all',
      statusFilter = 'all',
      searchQuery = '',
      selectedPinId = null,
      visitedMap = {},
      favoritesMap = {},
    } = opts;

    this.pinsLayer.clearLayers();

    const cityPins = tripData.pins.filter((p) => p.cityId === activeCityId);
    const districtMap = Object.fromEntries(tripData.districts.map((d) => [d.id, d]));
    const q = (searchQuery || '').trim().toLocaleLowerCase('tr-TR');

    const matchesFilter = (pin) => {
      if (activeCategory !== 'all' && pin.category !== activeCategory) return false;
      if (statusFilter === 'favorites' && !favoritesMap[pin.id]) return false;
      if (statusFilter === 'visited' && !visitedMap[pin.id]) return false;
      if (statusFilter === 'unvisited' && visitedMap[pin.id]) return false;
      if (q) {
        const hay = `${pin.name} ${pin.subtitle || ''} ${pin.summary || ''} ${pin.address || ''} ${pin.hours || ''} ${(pin.highlights || []).map((h) => h.title + ' ' + h.detail).join(' ')}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    const sortedPins = [...cityPins].sort((a, b) => a.order - b.order);
    const matchingPins = sortedPins.filter((p) => matchesFilter(p) || selectedPinId === p.id);
    const visibleActivePins = matchingPins.filter((p) => activeDistrictId === 'all' || p.districtId === activeDistrictId);

    const zoom = this.map.getZoom();
    const shouldCluster = zoom <= 14 && visibleActivePins.length > 16 && !q;
    const useCompact = visibleActivePins.length > 22;

    if (shouldCluster) {
      const cellSize = 44; // pixels
      const cells = new Map();
      const singlePins = [];

      for (const pin of matchingPins) {
        const isSelected = selectedPinId === pin.id;
        const isDimmed = activeDistrictId !== 'all' && pin.districtId !== activeDistrictId && !isSelected;
        if (isSelected || isDimmed) {
          singlePins.push({ pin, isSelected, isDimmed });
          continue;
        }
        const pt = this.map.project([pin.lat, pin.lng], zoom);
        const key = `${Math.floor(pt.x / cellSize)}:${Math.floor(pt.y / cellSize)}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(pin);
      }

      for (const group of cells.values()) {
        if (group.length === 1) {
          singlePins.push({ pin: group[0], isSelected: false, isDimmed: false });
        } else {
          const avgLat = group.reduce((s, p) => s + p.lat, 0) / group.length;
          const avgLng = group.reduce((s, p) => s + p.lng, 0) / group.length;
          const dist = districtMap[group[0].districtId];
          const color = dist?.color || '#C54027';
          const favCount = group.filter((p) => favoritesMap[p.id]).length;

          const clusterIcon = L.divIcon({
            className: 'tabi-cluster-wrapper',
            iconSize: [36, 36],
            iconAnchor: [18, 18],
            html: `<div class="tabi-cluster" style="--cluster-color:${color}">
              <span>${group.length}</span>
              ${favCount ? `<span class="tabi-cluster-star">★</span>` : ''}
            </div>`,
          });

          const cm = L.marker([avgLat, avgLng], {
            icon: clusterIcon,
            zIndexOffset: 380,
          }).addTo(this.pinsLayer);

          cm.on('click', (e) => {
            L.DomEvent.stopPropagation(e);
            const bounds = L.latLngBounds(group.map((p) => [p.lat, p.lng]));
            if (bounds.getNorthEast().equals(bounds.getSouthWest())) {
              this.map.flyTo([avgLat, avgLng], Math.min(zoom + 2, 16), { duration: 0.55 });
            } else {
              this.map.flyToBounds(bounds, {
                paddingTopLeft: [50, 140],
                paddingBottomRight: [50, 120],
                maxZoom: Math.max(zoom + 2, 15),
                duration: 0.55,
              });
            }
          });
        }
      }

      for (const item of singlePins) {
        this._addPinMarker(item.pin, {
          dist: districtMap[item.pin.districtId],
          isSelected: item.isSelected,
          isDimmed: item.isDimmed,
          isVisited: Boolean(visitedMap[item.pin.id]),
          isFavorite: Boolean(favoritesMap[item.pin.id]),
          useCompact,
          showLabel: item.isSelected || (Boolean(q) && visibleActivePins.length <= 12),
        });
      }
      return;
    }

    for (const pin of matchingPins) {
      const isSelected = selectedPinId === pin.id;
      const isDimmed = activeDistrictId !== 'all' && pin.districtId !== activeDistrictId && !isSelected;
      const showLabel = isSelected || (!useCompact && activeDistrictId !== 'all') || (Boolean(q) && visibleActivePins.length <= 12);

      this._addPinMarker(pin, {
        dist: districtMap[pin.districtId],
        isSelected,
        isDimmed,
        isVisited: Boolean(visitedMap[pin.id]),
        isFavorite: Boolean(favoritesMap[pin.id]),
        useCompact,
        showLabel,
      });
    }
  }

  _addPinMarker(pin, { dist, isSelected, isDimmed, isVisited, isFavorite, useCompact, showLabel }) {
    const color = dist?.color || '#C54027';
    const emoji = CATEGORY_EMOJI[pin.category] || '📍';

    const html = `
      <div class="tabi-pin ${useCompact && !isSelected ? 'compact' : ''} ${isSelected ? 'selected' : ''} ${isDimmed ? 'dimmed' : ''} ${isVisited && !isSelected ? 'visited' : ''} ${isFavorite ? 'favorite' : ''}" style="--pin-color:${color}">
        <div class="tabi-pin-head">
          ${!useCompact || isSelected ? `<span class="tabi-pin-order">${pin.order}</span>` : ''}
          <span class="tabi-pin-emoji">${emoji}</span>
          ${isVisited ? `<span class="tabi-pin-badge visited-badge">✓</span>` : ''}
          ${isFavorite ? `<span class="tabi-pin-badge fav-badge">★</span>` : ''}
        </div>
        <div class="tabi-pin-tail"></div>
        ${showLabel ? `<div class="tabi-pin-label">${this._escape(pin.name)}</div>` : ''}
      </div>
    `;

    const markerIcon = L.divIcon({
      className: 'tabi-pin-wrapper',
      iconSize: [0, 0],
      html,
    });

    const marker = L.marker([pin.lat, pin.lng], {
      icon: markerIcon,
      zIndexOffset: isSelected ? 1000 : isFavorite ? 650 : isDimmed ? 30 : isVisited ? 120 : pin.origin === 'diary' ? 450 : 250 + pin.order,
    }).addTo(this.pinsLayer);

    marker.on('click', (e) => {
      L.DomEvent.stopPropagation(e);
      if (this.onPinClick) this.onPinClick(pin.id);
    });
  }

  focusCity(city, cityPins) {
    if (cityPins && cityPins.length >= 2) {
      // Exclude extreme geographic outliers (>16 km from city center, e.g. Tama Outlet 28km away)
      let corePins = cityPins;
      if (city?.center) {
        const nearby = cityPins.filter(
          (p) => distanceMeters(city.center[0], city.center[1], p.lat, p.lng) <= 16000
        );
        if (nearby.length >= 2) corePins = nearby;
      }
      const bounds = L.latLngBounds(corePins.map((p) => [p.lat, p.lng]));
      this.map.flyToBounds(bounds, {
        paddingTopLeft: [40, 125],
        paddingBottomRight: [40, 95],
        maxZoom: 14,
        duration: 0.75,
      });
    } else if (city?.center) {
      this.map.flyTo(city.center, city.zoom || 13, { duration: 0.75 });
    }
  }

  focusDistrict(district, pins) {
    const distPins = pins.filter((p) => p.districtId === district.id);
    if (distPins.length >= 2) {
      let corePins = distPins;
      if (district.center) {
        const nearby = distPins.filter(
          (p) => distanceMeters(district.center[0], district.center[1], p.lat, p.lng) <= 16000
        );
        if (nearby.length >= 2) corePins = nearby;
      }
      const bounds = L.latLngBounds(corePins.map((p) => [p.lat, p.lng]));
      this.map.flyToBounds(bounds, {
        paddingTopLeft: [46, 150],
        paddingBottomRight: [46, 125],
        maxZoom: 15,
        duration: 0.75,
      });
    } else if (distPins.length === 1) {
      this.map.flyTo([distPins[0].lat, distPins[0].lng], 15, { duration: 0.7 });
    } else if (district.center) {
      this.map.flyTo(district.center, Math.min(district.zoom || 15, 15), { duration: 0.7 });
    }
  }

  focusPin(pin) {
    if (!pin) return;
    const isMobile = window.innerWidth < 900;
    const targetZoom = Math.min(Math.max(this.map.getZoom(), 15), 16);
    if (isMobile) {
      // Pixel-accurate offset so pin stays centered above the mobile bottom sheet at any zoom/latitude
      const projected = this.map.project([pin.lat, pin.lng], targetZoom);
      projected.y += Math.round(window.innerHeight * 0.21);
      const shifted = this.map.unproject(projected, targetZoom);
      this.map.flyTo(shifted, targetZoom, { duration: 0.65 });
    } else {
      this.map.flyTo([pin.lat, pin.lng], targetZoom, { duration: 0.65 });
    }
  }

  focusRoute(route, pinMap) {
    const fromPin = pinMap[route.fromPinId];
    const toPin = pinMap[route.toPinId];
    if (!fromPin || !toPin) return;
    const pts = [[fromPin.lat, fromPin.lng], ...(route.waypoints || []), [toPin.lat, toPin.lng]];
    const bounds = L.latLngBounds(pts);
    this.map.flyToBounds(bounds, {
      paddingTopLeft: [50, 130],
      paddingBottomRight: [50, 140],
      maxZoom: 15,
      duration: 0.75,
    });
  }

  invalidate() {
    setTimeout(() => this.map.invalidateSize(), 120);
  }

  _getMidpoint(latlngs) {
    if (latlngs.length === 2) {
      return [(latlngs[0][0] + latlngs[1][0]) / 2, (latlngs[0][1] + latlngs[1][1]) / 2];
    }
    return latlngs[Math.floor(latlngs.length / 2)];
  }

  _escape(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
