/**
 * mapEngine.js — 100% Offline-First Leaflet Map Engine for TabiPin
 * Serves bundled bilingual street maps (/tiles/{z}/{x}/{y}.jpg) up to Z15
 * with crisp overzoom to Z18 (zero blank tiles in Airplane Mode!),
 * plus seamless online Esri fallback if panning outside pre-downloaded areas.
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
        // Subtle offline grid placeholder only if completely outside Japan offline bounds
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
  constructor(containerId, { onPinClick, onRouteClick, onMapClick }) {
    this.onPinClick = onPinClick;
    this.onRouteClick = onRouteClick;
    this.onMapClick = onMapClick;
    this.showRoutes = true;
    this.pickCallback = null;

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

    this.map.on('click', (e) => {
      if (this.pickCallback) {
        const cb = this.pickCallback;
        this.pickCallback = null;
        cb(e.latlng);
        return;
      }
      if (this.onMapClick) this.onMapClick();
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

  render(
    tripData,
    {
      activeCityId = 'tokyo',
      activeDistrictId = 'all',
      activeCategory = 'all',
      searchQuery = '',
      selectedPinId = null,
      selectedRouteId = null,
    }
  ) {
    this.pinsLayer.clearLayers();
    this.routesLayer.clearLayers();

    const cityPins = tripData.pins.filter((p) => p.cityId === activeCityId);
    const cityRoutes = tripData.routes.filter((r) => r.cityId === activeCityId);
    const districtMap = Object.fromEntries(tripData.districts.map((d) => [d.id, d]));
    const pinMap = Object.fromEntries(cityPins.map((p) => [p.id, p]));
    const q = (searchQuery || '').trim().toLocaleLowerCase('tr-TR');

    const matchesFilter = (pin) => {
      if (activeCategory !== 'all' && pin.category !== activeCategory) return false;
      if (q) {
        const hay = `${pin.name} ${pin.subtitle || ''} ${pin.summary || ''} ${pin.address || ''} ${(pin.highlights || []).map((h) => h.title + ' ' + h.detail).join(' ')}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    // 1. Render Routes for Active City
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

    // 2. Render Pins for Active City (compact mode when >24 pins visible so map stays clean!)
    const sortedPins = [...cityPins].sort((a, b) => a.order - b.order);
    const visibleMatches = sortedPins.filter(
      (p) => (activeDistrictId === 'all' || p.districtId === activeDistrictId) && matchesFilter(p)
    );
    const useCompact = visibleMatches.length > 22;

    for (const pin of sortedPins) {
      if (!matchesFilter(pin) && selectedPinId !== pin.id) continue;

      const dist = districtMap[pin.districtId];
      const color = dist?.color || '#C54027';
      const emoji = CATEGORY_EMOJI[pin.category] || '📍';
      const isSelected = selectedPinId === pin.id;
      const isDimmed = activeDistrictId !== 'all' && pin.districtId !== activeDistrictId && !isSelected;
      const showLabel = isSelected || (!useCompact && activeDistrictId !== 'all') || (Boolean(q) && visibleMatches.length <= 12);

      const html = `
        <div class="tabi-pin ${useCompact && !isSelected ? 'compact' : ''} ${isSelected ? 'selected' : ''} ${isDimmed ? 'dimmed' : ''}" style="--pin-color:${color}">
          <div class="tabi-pin-head">
            ${!useCompact || isSelected ? `<span class="tabi-pin-order">${pin.order}</span>` : ''}
            <span class="tabi-pin-emoji">${emoji}</span>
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
        zIndexOffset: isSelected ? 1000 : isDimmed ? 30 : pin.origin === 'diary' ? 450 : 250 + pin.order,
      }).addTo(this.pinsLayer);

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        if (this.onPinClick) this.onPinClick(pin.id);
      });
    }
  }

  focusCity(city, cityPins) {
    if (cityPins && cityPins.length >= 2) {
      const bounds = L.latLngBounds(cityPins.map((p) => [p.lat, p.lng]));
      this.map.flyToBounds(bounds, {
        paddingTopLeft: [40, 120],
        paddingBottomRight: [40, 90],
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
      const bounds = L.latLngBounds(distPins.map((p) => [p.lat, p.lng]));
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
      this.map.flyTo([pin.lat - 0.0022, pin.lng], targetZoom, { duration: 0.65 });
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
