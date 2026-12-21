/**
 * My Trail - By RHD
 * 3D Map & Cinematic Flyover Engine (MapLibre GL JS + Free AWS Terrarium DEM)
 */
(function (global) {
  'use strict';

  const BASEMAPS = {
    satellite: {
      id: 'satellite',
      label: 'Satelit 3D (Esri)',
      desc: 'Foto satelit asli gratis',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© Esri, Maxar, Earthstar Geographics',
      bgColor: '#0b1420',
      fogColor: '#8fb3d9',
      skyTop: '#16355b',
      skyHorizon: '#a8c8e8',
    },
    topo: {
      id: 'topo',
      label: 'Topografi (Esri)',
      desc: 'Peta kontur & jalan asli',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© Esri, USGS, NOAA',
      bgColor: '#d7e3eb',
      fogColor: '#dce8f2',
      skyTop: '#6d9ec8',
      skyHorizon: '#e5eff7',
    },
    opentopo: {
      id: 'opentopo',
      label: 'Trail / Gunung (OpenTopo)',
      desc: 'Kontur pendakian & jalur',
      tiles: ['https://tile.opentopomap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 17,
      attribution: '© OpenTopoMap (CC-BY-SA)',
      bgColor: '#d9e5cf',
      fogColor: '#dce8e0',
      skyTop: '#6d9dc5',
      skyHorizon: '#e6f0ea',
    },
    dark: {
      id: 'dark',
      label: 'Gelap Modern (Carto)',
      desc: 'Gaya Strava Dark',
      tiles: [
        'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap © CARTO',
      bgColor: '#0a0e14',
      fogColor: '#1a2230',
      skyTop: '#070a0f',
      skyHorizon: '#1f2937',
    },
    voyager: {
      id: 'voyager',
      label: 'Terang Minimal (Carto)',
      desc: 'Bersih & modern',
      tiles: [
        'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap © CARTO',
      bgColor: '#e9ecef',
      fogColor: '#dfe8ef',
      skyTop: '#7aa7d1',
      skyHorizon: '#ebf1f5',
    },
    osm: {
      id: 'osm',
      label: 'OpenStreetMap',
      desc: 'Peta komunitas standar',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
      bgColor: '#e5e9ed',
      fogColor: '#dbe5ec',
      skyTop: '#78a2cc',
      skyHorizon: '#e8f0f6',
    },
  };

  const TERRAIN_TILES = [
    'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
  ];

  // Color ramp helpers for Elevation / Pace / Grade visualization
  function lerpColor(c1, c2, t) {
    const f = Math.max(0, Math.min(1, t));
    const r = Math.round(c1[0] + (c2[0] - c1[0]) * f);
    const g = Math.round(c1[1] + (c2[1] - c1[1]) * f);
    const b = Math.round(c1[2] + (c2[2] - c1[2]) * f);
    return `rgb(${r},${g},${b})`;
  }

  function multiStopColor(stops, t) {
    const f = Math.max(0, Math.min(1, t));
    for (let i = 1; i < stops.length; i++) {
      if (f <= stops[i].pos) {
        const local = (f - stops[i - 1].pos) / Math.max(1e-6, stops[i].pos - stops[i - 1].pos);
        return lerpColor(stops[i - 1].rgb, stops[i].rgb, local);
      }
    }
    return lerpColor(stops[stops.length - 1].rgb, stops[stops.length - 1].rgb, 1);
  }

  const ELEV_STOPS = [
    { pos: 0.0, rgb: [34, 197, 94] },   // Green low
    { pos: 0.45, rgb: [250, 204, 21] }, // Yellow mid
    { pos: 0.78, rgb: [252, 76, 2] },   // Strava orange
    { pos: 1.0, rgb: [239, 68, 68] },   // Red peak
  ];

  const PACE_STOPS = [
    { pos: 0.0, rgb: [34, 211, 238] },  // Cyan fast
    { pos: 0.4, rgb: [52, 211, 153] },  // Emerald
    { pos: 0.7, rgb: [250, 204, 21] },  // Yellow moderate
    { pos: 1.0, rgb: [244, 63, 94] },   // Rose slow
  ];

  const GRADE_STOPS = [
    { pos: 0.0, rgb: [56, 189, 248] },  // Blue downhill
    { pos: 0.45, rgb: [52, 211, 153] }, // Green flat
    { pos: 0.72, rgb: [251, 146, 60] }, // Orange uphill
    { pos: 1.0, rgb: [220, 38, 38] },   // Red steep
  ];

  /**
   * Generate crisp canvas-rendered icons (works offline & exports into video!)
   */
  function createPinImage(label, bgHex, size, borderColor) {
    const px = size * 2; // HiDPI
    const canvas = document.createElement('canvas');
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext('2d');
    const r = px * 0.42;
    const cx = px / 2;
    const cy = px / 2;

    // Shadow
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = px * 0.14;
    ctx.shadowOffsetY = px * 0.04;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = bgHex;
    ctx.fill();
    ctx.restore();

    // Outer white ring
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = px * 0.085;
    ctx.strokeStyle = borderColor || '#FFFFFF';
    ctx.stroke();

    // Label text
    ctx.fillStyle = '#FFFFFF';
    const fontSize = label.length >= 2 ? px * 0.34 : px * 0.44;
    ctx.font = `800 ${fontSize}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + px * 0.02);

    return {
      width: px,
      height: px,
      data: ctx.getImageData(0, 0, px, px).data,
    };
  }

  function createCheckerFinishImage(size) {
    const px = size * 2;
    const canvas = document.createElement('canvas');
    canvas.width = px;
    canvas.height = px;
    const ctx = canvas.getContext('2d');
    const r = px * 0.42;
    const cx = px / 2;
    const cy = px / 2;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = px * 0.14;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#111827';
    ctx.fill();
    ctx.restore();

    // Clip inner circle for checkered pattern
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
    ctx.clip();
    const cells = 4;
    const cellSize = (r * 1.68) / cells;
    const ox = cx - r * 0.84;
    const oy = cy - r * 0.84;
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#FFFFFF' : '#111827';
        ctx.fillRect(ox + x * cellSize, oy + y * cellSize, cellSize + 0.5, cellSize + 0.5);
      }
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = px * 0.085;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    return {
      width: px,
      height: px,
      data: ctx.getImageData(0, 0, px, px).data,
    };
  }

  class TrailMapEngine {
    constructor(containerId, options) {
      this.containerId = containerId;
      this.options = Object.assign(
        {
          basemap: 'satellite',
          terrainEnabled: true,
          terrainExaggeration: 1.45,
          hillshadeEnabled: true,
          routeColor: '#FC4C02',
          routeColorMode: 'solid', // 'solid' | 'elevation' | 'pace' | 'grade'
          routeWidth: 5.5,
          routeGlow: true,
          showGhostRoute: true,
          showStartFinish: true,
          showKmMarkers: false,
          cameraMode: 'cinematic', // 'cinematic' | 'chase' | 'orbit' | 'topdown'
          pitchBias: 58,
          zoomOffset: 0,
        },
        options || {}
      );

      this.map = null;
      this.isReady = false;
      this.track = null;
      this.progress = 0;
      this.smoothedBearing = 0;
      this.smoothedCenter = null;
      this.pulsePhase = 0;
      this.registeredKmIcons = new Set();
      this.routeCoords = [];
      this.routeSegFeatures = [];
      this.tileErrorWarned = false;
      this.onStatusChange = null;
      this.onUserInteract = null;
    }

    buildStyle(basemapKey) {
      const bm = BASEMAPS[basemapKey] || BASEMAPS.satellite;
      const style = {
        version: 8,
        name: `MyTrail-${bm.id}`,
        sources: {
          basemap: {
            type: 'raster',
            tiles: bm.tiles,
            tileSize: bm.tileSize,
            maxzoom: bm.maxzoom,
            attribution: bm.attribution,
          },
          'terrain-dem': {
            type: 'raster-dem',
            tiles: TERRAIN_TILES,
            tileSize: 256,
            encoding: 'terrarium',
            maxzoom: 15,
          },
          'hillshade-dem': {
            type: 'raster-dem',
            tiles: TERRAIN_TILES,
            tileSize: 256,
            encoding: 'terrarium',
            maxzoom: 15,
          },
        },
        layers: [
          {
            id: 'background-layer',
            type: 'background',
            paint: { 'background-color': bm.bgColor },
          },
          {
            id: 'basemap-layer',
            type: 'raster',
            source: 'basemap',
            paint: {
              'raster-fade-duration': 200,
              'raster-contrast': bm.id === 'satellite' ? 0.08 : 0.02,
              'raster-saturation': bm.id === 'satellite' ? 0.08 : 0,
            },
          },
          {
            id: 'hillshade-layer',
            type: 'hillshade',
            source: 'hillshade-dem',
            layout: {
              visibility: this.options.hillshadeEnabled && this.options.terrainEnabled ? 'visible' : 'none',
            },
            paint: {
              'hillshade-exaggeration': bm.id === 'dark' ? 0.55 : bm.id === 'satellite' ? 0.35 : 0.45,
              'hillshade-shadow-color': bm.id === 'dark' ? '#000000' : '#1f2937',
              'hillshade-highlight-color': bm.id === 'dark' ? '#334155' : '#ffffff',
              'hillshade-accent-color': bm.id === 'dark' ? '#0f172a' : '#475569',
            },
          },
        ],
        sky: {
          'sky-color': bm.skyTop,
          'horizon-color': bm.skyHorizon,
          'fog-color': bm.fogColor,
          'sky-horizon-blend': 0.55,
          'horizon-fog-blend': 0.7,
          'fog-ground-blend': 0.4,
          'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 6, 0.75, 13, 0.35, 16, 0.1],
        },
      };

      if (this.options.terrainEnabled) {
        style.terrain = {
          source: 'terrain-dem',
          exaggeration: this.options.terrainExaggeration,
        };
      }

      return style;
    }

    init(onReady) {
      if (!global.maplibregl) {
        throw new Error('Library MapLibre GL JS gagal dimuat. Periksa koneksi internet.');
      }

      const bm = BASEMAPS[this.options.basemap] || BASEMAPS.satellite;
      this.map = new maplibregl.Map({
        container: this.containerId,
        style: this.buildStyle(bm.id),
        center: [112.956, -7.932],
        zoom: 13.5,
        pitch: 58,
        bearing: -25,
        maxPitch: 82,
        antialias: true,
        preserveDrawingBuffer: true, // CRITICAL for Canvas captureStream() video recording!
        attributionControl: false,
      });

      this.map.addControl(
        new maplibregl.AttributionControl({ compact: true }),
        'bottom-right'
      );

      this.map.on('load', () => {
        this.isReady = true;
        this.setupRouteLayers();
        if (this.track) {
          this.applyTrackData();
          this.fitRouteOverview(true);
        }
        if (onReady) onReady();
      });

      this.map.on('error', (e) => {
        if (e && e.error && !this.tileErrorWarned) {
          const msg = String(e.error.message || '');
          if (msg.includes('Failed to fetch') || msg.includes('403') || msg.includes('429')) {
            this.tileErrorWarned = true;
            if (this.onStatusChange) {
              this.onStatusChange('Beberapa tile peta gagal dimuat. Coba ganti gaya peta (Satelit Esri / Carto).', 'warn');
            }
          }
        }
      });

      // Notify app if user manually drags/rotates while playing
      this.map.on('dragstart', (e) => {
        if (e.originalEvent && this.onUserInteract) this.onUserInteract('drag');
      });
      this.map.on('wheel', (e) => {
        if (e.originalEvent && this.onUserInteract) this.onUserInteract('zoom');
      });
    }

    registerCustomImages() {
      if (!this.map) return;
      if (!this.map.hasImage('pin-start')) {
        this.map.addImage('pin-start', createPinImage('S', '#10B981', 30, '#FFFFFF'));
      }
      if (!this.map.hasImage('pin-finish')) {
        this.map.addImage('pin-finish', createCheckerFinishImage(30));
      }
    }

    ensureKmIcon(km) {
      const key = `pin-km-${km}`;
      if (!this.map.hasImage(key)) {
        this.map.addImage(key, createPinImage(String(km), '#0f172a', 24, '#FFFFFF'));
        this.registeredKmIcons.add(key);
      }
      return key;
    }

    setupRouteLayers() {
      const map = this.map;
      if (!map) return;

      this.registerCustomImages();

      const emptyLine = {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: [] },
      };
      const emptyFC = { type: 'FeatureCollection', features: [] };

      if (!map.getSource('route-ghost')) {
        map.addSource('route-ghost', { type: 'geojson', data: emptyLine });
      }
      if (!map.getSource('route-segments')) {
        map.addSource('route-segments', { type: 'geojson', data: emptyFC });
      }
      if (!map.getSource('route-tip')) {
        map.addSource('route-tip', { type: 'geojson', data: emptyLine });
      }
      if (!map.getSource('route-endpoints')) {
        map.addSource('route-endpoints', { type: 'geojson', data: emptyFC });
      }
      if (!map.getSource('route-km-markers')) {
        map.addSource('route-km-markers', { type: 'geojson', data: emptyFC });
      }
      if (!map.getSource('runner-source')) {
        map.addSource('runner-source', { type: 'geojson', data: emptyFC });
      }

      const w = this.options.routeWidth;

      // Ghost full route (faded preview)
      if (!map.getLayer('route-ghost-layer')) {
        map.addLayer({
          id: 'route-ghost-layer',
          type: 'line',
          source: 'route-ghost',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
            visibility: this.options.showGhostRoute ? 'visible' : 'none',
          },
          paint: {
            'line-color': '#ffffff',
            'line-opacity': 0.35,
            'line-width': Math.max(2, w * 0.65),
            'line-dasharray': [1.8, 1.8],
          },
        });
      }

      // Outer glow
      if (!map.getLayer('route-glow-layer')) {
        map.addLayer({
          id: 'route-glow-layer',
          type: 'line',
          source: 'route-segments',
          filter: ['<=', ['get', 't'], 0],
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
            visibility: this.options.routeGlow ? 'visible' : 'none',
          },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': w * 3.1,
            'line-blur': w * 1.4,
            'line-opacity': 0.55,
          },
        });
      }

      // Dark casing for crisp separation over any map
      if (!map.getLayer('route-casing-layer')) {
        map.addLayer({
          id: 'route-casing-layer',
          type: 'line',
          source: 'route-segments',
          filter: ['<=', ['get', 't'], 0],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': 'rgba(10,14,20,0.85)',
            'line-width': w + 3.2,
          },
        });
      }

      // Active colored route segments
      if (!map.getLayer('route-active-layer')) {
        map.addLayer({
          id: 'route-active-layer',
          type: 'line',
          source: 'route-segments',
          filter: ['<=', ['get', 't'], 0],
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': w,
          },
        });
      }

      // Exact tip segment connecting last complete vertex to live runner coordinate
      if (!map.getLayer('route-tip-casing')) {
        map.addLayer({
          id: 'route-tip-casing',
          type: 'line',
          source: 'route-tip',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': 'rgba(10,14,20,0.85)',
            'line-width': w + 3.2,
          },
        });
      }
      if (!map.getLayer('route-tip-layer')) {
        map.addLayer({
          id: 'route-tip-layer',
          type: 'line',
          source: 'route-tip',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': this.options.routeColor,
            'line-width': w,
          },
        });
      }

      // KM Split Markers
      if (!map.getLayer('route-km-layer')) {
        map.addLayer({
          id: 'route-km-layer',
          type: 'symbol',
          source: 'route-km-markers',
          layout: {
            'icon-image': ['get', 'icon'],
            'icon-size': 0.55,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            visibility: this.options.showKmMarkers ? 'visible' : 'none',
          },
        });
      }

      // Start & Finish markers
      if (!map.getLayer('route-endpoints-layer')) {
        map.addLayer({
          id: 'route-endpoints-layer',
          type: 'symbol',
          source: 'route-endpoints',
          layout: {
            'icon-image': ['get', 'icon'],
            'icon-size': 0.56,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            visibility: this.options.showStartFinish ? 'visible' : 'none',
          },
        });
      }

      // Runner animated marker (rendered inside WebGL canvas so it's in the video!)
      if (!map.getLayer('runner-pulse-layer')) {
        map.addLayer({
          id: 'runner-pulse-layer',
          type: 'circle',
          source: 'runner-source',
          paint: {
            'circle-radius': 20,
            'circle-color': this.options.routeColor,
            'circle-opacity': 0.35,
            'circle-blur': 0.45,
            'circle-pitch-alignment': 'map',
          },
        });
      }
      if (!map.getLayer('runner-ring-layer')) {
        map.addLayer({
          id: 'runner-ring-layer',
          type: 'circle',
          source: 'runner-source',
          paint: {
            'circle-radius': 9.5,
            'circle-color': '#FFFFFF',
            'circle-stroke-width': 2,
            'circle-stroke-color': 'rgba(0,0,0,0.4)',
            'circle-pitch-alignment': 'viewport',
          },
        });
      }
      if (!map.getLayer('runner-core-layer')) {
        map.addLayer({
          id: 'runner-core-layer',
          type: 'circle',
          source: 'runner-source',
          paint: {
            'circle-radius': 6.2,
            'circle-color': this.options.routeColor,
            'circle-pitch-alignment': 'viewport',
          },
        });
      }
    }

    computeSegmentColor(pt) {
      const mode = this.options.routeColorMode;
      if (mode === 'elevation' && this.track && this.track.hasEle) {
        const min = this.track.stats.minEle;
        const max = this.track.stats.maxEle;
        const range = Math.max(1, max - min);
        return multiStopColor(ELEV_STOPS, (pt.smoothEle - min) / range);
      }
      if (mode === 'pace' && this.track && this.track.hasTime && pt.paceSecPerKm != null) {
        const avg = this.track.stats.avgPaceSecPerKm || 360;
        const fast = avg * 0.72;
        const slow = avg * 1.32;
        return multiStopColor(PACE_STOPS, (pt.paceSecPerKm - fast) / Math.max(1, slow - fast));
      }
      if (mode === 'grade' && this.track && this.track.hasEle) {
        const norm = (pt.grade + 12) / 24;
        return multiStopColor(GRADE_STOPS, norm);
      }
      return this.options.routeColor;
    }

    setTrack(track) {
      this.track = track;
      this.progress = 0;
      this.smoothedCenter = null;
      this.smoothedBearing = track && track.points.length ? track.points[0].bearing : 0;
      if (this.isReady) {
        this.applyTrackData();
        this.fitRouteOverview(true);
      }
    }

    applyTrackData() {
      const map = this.map;
      const track = this.track;
      if (!map || !this.isReady || !track) return;

      const pts = track.points;
      this.routeCoords = pts.map((p) => [p.lon, p.lat]);

      // Update ghost full line
      map.getSource('route-ghost').setData({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: this.routeCoords },
      });

      // Build colored segments with normalized progress `t`
      this.rebuildSegments();

      // Start & Finish endpoints
      const startPt = pts[0];
      const endPt = pts[pts.length - 1];
      map.getSource('route-endpoints').setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { icon: 'pin-start', role: 'start' },
            geometry: { type: 'Point', coordinates: [startPt.lon, startPt.lat] },
          },
          {
            type: 'Feature',
            properties: { icon: 'pin-finish', role: 'finish' },
            geometry: { type: 'Point', coordinates: [endPt.lon, endPt.lat] },
          },
        ],
      });

      // KM Split icons
      const kmFeatures = [];
      for (const km of track.kmMarkers) {
        const iconKey = this.ensureKmIcon(km.km);
        kmFeatures.push({
          type: 'Feature',
          properties: { icon: iconKey, km: km.km, t: km.progress },
          geometry: { type: 'Point', coordinates: [km.lon, km.lat] },
        });
      }
      map.getSource('route-km-markers').setData({
        type: 'FeatureCollection',
        features: kmFeatures,
      });

      this.updateProgress(this.progress, 0, false);
    }

    rebuildSegments() {
      if (!this.track || !this.isReady) return;
      const pts = this.track.points;
      const features = [];
      // Build 1 feature per pair for smooth exact filtering & gradient coloring
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        features.push({
          type: 'Feature',
          properties: {
            t: b.progress,
            color: this.computeSegmentColor(b),
          },
          geometry: {
            type: 'LineString',
            coordinates: [
              [a.lon, a.lat],
              [b.lon, b.lat],
            ],
          },
        });
      }
      this.routeSegFeatures = features;
      this.map.getSource('route-segments').setData({
        type: 'FeatureCollection',
        features,
      });
    }

    updateStyleOptions(partial) {
      const prevBasemap = this.options.basemap;
      const prevTerrain = this.options.terrainEnabled;
      const prevColorMode = this.options.routeColorMode;
      const prevRouteColor = this.options.routeColor;

      Object.assign(this.options, partial);
      if (!this.isReady) return;

      // Basemap change requires full style reload (preserve camera & route!)
      if (partial.basemap && partial.basemap !== prevBasemap) {
        this.tileErrorWarned = false;
        this.isReady = false;
        const cam = {
          center: this.map.getCenter(),
          zoom: this.map.getZoom(),
          pitch: this.map.getPitch(),
          bearing: this.map.getBearing(),
        };
        this.map.setStyle(this.buildStyle(this.options.basemap));
        this.map.once('style.load', () => {
          this.isReady = true;
          this.setupRouteLayers();
          if (this.track) this.applyTrackData();
          this.map.jumpTo(cam);
        });
        return;
      }

      // Terrain toggle / exaggeration
      if (
        partial.terrainEnabled !== undefined ||
        partial.terrainExaggeration !== undefined
      ) {
        if (this.options.terrainEnabled) {
          this.map.setTerrain({
            source: 'terrain-dem',
            exaggeration: this.options.terrainExaggeration,
          });
        } else {
          this.map.setTerrain(null);
        }
      }

      if (partial.hillshadeEnabled !== undefined || partial.terrainEnabled !== prevTerrain) {
        if (this.map.getLayer('hillshade-layer')) {
          this.map.setLayoutProperty(
            'hillshade-layer',
            'visibility',
            this.options.hillshadeEnabled && this.options.terrainEnabled ? 'visible' : 'none'
          );
        }
      }

      // Route visual properties
      if (partial.routeWidth !== undefined) {
        const w = this.options.routeWidth;
        if (this.map.getLayer('route-active-layer')) {
          this.map.setPaintProperty('route-active-layer', 'line-width', w);
          this.map.setPaintProperty('route-casing-layer', 'line-width', w + 3.2);
          this.map.setPaintProperty('route-glow-layer', 'line-width', w * 3.1);
          this.map.setPaintProperty('route-glow-layer', 'line-blur', w * 1.4);
          this.map.setPaintProperty('route-tip-layer', 'line-width', w);
          this.map.setPaintProperty('route-tip-casing', 'line-width', w + 3.2);
          this.map.setPaintProperty('route-ghost-layer', 'line-width', Math.max(2, w * 0.65));
        }
      }

      if (partial.routeGlow !== undefined && this.map.getLayer('route-glow-layer')) {
        this.map.setLayoutProperty(
          'route-glow-layer',
          'visibility',
          this.options.routeGlow ? 'visible' : 'none'
        );
      }
      if (partial.showGhostRoute !== undefined && this.map.getLayer('route-ghost-layer')) {
        this.map.setLayoutProperty(
          'route-ghost-layer',
          'visibility',
          this.options.showGhostRoute ? 'visible' : 'none'
        );
      }
      if (partial.showStartFinish !== undefined && this.map.getLayer('route-endpoints-layer')) {
        this.map.setLayoutProperty(
          'route-endpoints-layer',
          'visibility',
          this.options.showStartFinish ? 'visible' : 'none'
        );
      }
      if (partial.showKmMarkers !== undefined && this.map.getLayer('route-km-layer')) {
        this.map.setLayoutProperty(
          'route-km-layer',
          'visibility',
          this.options.showKmMarkers ? 'visible' : 'none'
        );
      }

      if (
        (partial.routeColorMode !== undefined && partial.routeColorMode !== prevColorMode) ||
        (partial.routeColor !== undefined && partial.routeColor !== prevRouteColor)
      ) {
        this.rebuildSegments();
        this.updateProgress(this.progress, 0, false);
      }
    }

    /**
     * Compute optimal overview zoom that frames the whole route nicely
     */
    getRouteOverviewCamera(aspectRatio) {
      if (!this.track) {
        return { center: [112.956, -7.932], zoom: 13.5, pitch: 52, bearing: -25 };
      }
      const b = this.track.bounds;
      const dx = Math.abs(b[1][0] - b[0][0]);
      const dy = Math.abs(b[1][1] - b[0][1]);
      const distMeters = this.track.stats.totalDistance;

      // Estimate comfortable zoom from track span
      const maxDeg = Math.max(dx * 1.15, dy * (aspectRatio < 1 ? 1.05 : 1.45), 0.004);
      let zoom = Math.log2(360 / maxDeg) - 1.35;
      if (distMeters < 1800) zoom = Math.min(zoom, 15.6);
      zoom = Math.max(9.0, Math.min(16.2, zoom));

      return {
        center: this.track.center,
        zoom: zoom + this.options.zoomOffset * 0.4,
        pitch: this.options.cameraMode === 'topdown' ? 0 : 48,
        bearing: -22,
      };
    }

    fitRouteOverview(instant) {
      if (!this.isReady || !this.track) return;
      const rect = this.map.getContainer().getBoundingClientRect();
      const aspect = rect.height > 0 ? rect.width / rect.height : 1.77;
      const cam = this.getRouteOverviewCamera(aspect);
      if (instant) {
        this.map.jumpTo(cam);
      } else {
        this.map.easeTo(Object.assign({ duration: 900 }, cam));
      }
    }

    /**
     * Smoothly updates route progress, runner puck, pulsing aura, and optional 3D camera
     * @param {number} progressDist - normalized distance progress [0..1]
     * @param {number} timelineNorm - normalized total video timeline [0..1] (includes intro/outro)
     * @param {boolean} moveCamera - whether to drive camera this frame
     * @param {object} sample - interpolated telemetry sample from GPXEngine.sampleTrackAt
     * @param {number} dtSec - delta time in seconds for smooth spring damping
     * @param {boolean} instantCam - jump directly (for scrubbing / offline frame seeking)
     */
    updateFrame(progressDist, timelineNorm, sample, moveCamera, dtSec, instantCam) {
      if (!this.isReady || !this.track || !sample) return;
      this.progress = progressDist;
      const map = this.map;

      // Update segment filter for instant GPU reveal
      const filterExpr = ['<=', ['get', 't'], progressDist];
      if (map.getLayer('route-active-layer')) {
        map.setFilter('route-active-layer', filterExpr);
        map.setFilter('route-casing-layer', filterExpr);
        map.setFilter('route-glow-layer', filterExpr);
      }

      // Connect last fully-revealed vertex cleanly to live interpolated runner coordinate
      const prevPt = this.track.points[sample.index] || this.track.points[0];
      const tipColor = this.computeSegmentColor(sample);
      map.getSource('route-tip').setData({
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [prevPt.lon, prevPt.lat],
            [sample.lon, sample.lat],
          ],
        },
      });
      if (map.getLayer('route-tip-layer')) {
        map.setPaintProperty('route-tip-layer', 'line-color', tipColor);
      }

      // Update pulsing runner marker
      this.pulsePhase += (dtSec || 0.016) * 4.2;
      const pulse = 0.5 + 0.5 * Math.sin(this.pulsePhase);
      map.getSource('runner-source').setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: [sample.lon, sample.lat] },
          },
        ],
      });
      if (map.getLayer('runner-pulse-layer')) {
        map.setPaintProperty('runner-pulse-layer', 'circle-radius', 13 + pulse * 14);
        map.setPaintProperty('runner-pulse-layer', 'circle-opacity', 0.48 - pulse * 0.3);
        map.setPaintProperty('runner-pulse-layer', 'circle-color', tipColor);
        map.setPaintProperty('runner-core-layer', 'circle-color', tipColor);
      }

      // Drive cinematic 3D camera
      if (moveCamera) {
        this.applyCameraFrame(progressDist, timelineNorm, sample, dtSec, instantCam);
      }
    }

    updateProgress(progressDist, dtSec, moveCamera) {
      if (!this.track) return;
      const sample = global.GPXEngine.sampleTrackAt(this.track, progressDist, 'distance');
      this.updateFrame(progressDist, progressDist, sample, moveCamera, dtSec, true);
    }

    applyCameraFrame(progressDist, timelineNorm, sample, dtSec, instant) {
      const map = this.map;
      const mode = this.options.cameraMode;
      const rect = map.getContainer().getBoundingClientRect();
      const aspect = rect.height > 0 ? rect.width / rect.height : 1.77;
      const overview = this.getRouteOverviewCamera(aspect);

      // Base tracking zoom scaled to route length
      const distKm = this.track.stats.totalDistance / 1000;
      let followZoom = 14.8;
      if (distKm < 2.5) followZoom = 15.6;
      else if (distKm < 6) followZoom = 14.8;
      else if (distKm < 15) followZoom = 13.8;
      else if (distKm < 35) followZoom = 12.7;
      else followZoom = 11.7;
      followZoom = Math.max(9.5, Math.min(16.8, followZoom + this.options.zoomOffset));

      const smoothFactor = instant ? 1 : 1 - Math.exp(-(dtSec || 0.016) * 3.2);

      // Smooth bearing wrap-around
      let targetBearing = sample.bearing;
      if (mode === 'orbit') {
        targetBearing = (overview.bearing + timelineNorm * 130) % 360;
      } else if (mode === 'topdown') {
        targetBearing = 0;
      } else if (mode === 'cinematic') {
        // Gentle scenic sweep added on top of trail direction
        targetBearing = (sample.bearing + Math.sin(timelineNorm * Math.PI * 2) * 28) % 360;
      }

      if (!this.smoothedCenter || instant) {
        this.smoothedCenter = [sample.lon, sample.lat];
        this.smoothedBearing = targetBearing;
      } else {
        this.smoothedCenter[0] += (sample.lon - this.smoothedCenter[0]) * smoothFactor;
        this.smoothedCenter[1] += (sample.lat - this.smoothedCenter[1]) * smoothFactor;
        const db = ((targetBearing - this.smoothedBearing + 540) % 360) - 180;
        this.smoothedBearing = (this.smoothedBearing + db * (smoothFactor * 0.55) + 360) % 360;
      }

      let center = this.smoothedCenter;
      let zoom = followZoom;
      let pitch = this.options.pitchBias;
      let bearing = this.smoothedBearing;

      if (mode === 'topdown') {
        pitch = 0;
        zoom = followZoom - 0.35;
      } else if (mode === 'chase') {
        pitch = Math.min(76, this.options.pitchBias + 11);
        zoom = followZoom + 0.55;
      } else if (mode === 'orbit') {
        center = overview.center;
        zoom = overview.zoom + 0.25;
        pitch = 52;
        bearing = targetBearing;
      }

      // Cinematic Intro (0 -> 0.09) & Outro (0.90 -> 1.0)
      if (mode === 'cinematic' || mode === 'chase') {
        const introEnd = 0.09;
        const outroStart = 0.90;
        if (timelineNorm < introEnd) {
          const e = easeInOutCubic(timelineNorm / introEnd);
          center = [
            overview.center[0] + (sample.lon - overview.center[0]) * e,
            overview.center[1] + (sample.lat - overview.center[1]) * e,
          ];
          zoom = overview.zoom + (zoom - overview.zoom) * e;
          pitch = 42 + (pitch - 42) * e;
          const bDiff = ((sample.bearing - overview.bearing + 540) % 360) - 180;
          bearing = (overview.bearing + bDiff * e + 360) % 360;
          this.smoothedCenter = [center[0], center[1]];
          this.smoothedBearing = bearing;
        } else if (timelineNorm > outroStart) {
          const e = easeInOutCubic((timelineNorm - outroStart) / (1 - outroStart));
          const outroBearing = overview.bearing + 28 * e;
          center = [
            this.smoothedCenter[0] + (overview.center[0] - this.smoothedCenter[0]) * e,
            this.smoothedCenter[1] + (overview.center[1] - this.smoothedCenter[1]) * e,
          ];
          zoom = zoom + (overview.zoom - zoom) * e;
          pitch = pitch + (46 - pitch) * e;
          const bDiff = ((outroBearing - this.smoothedBearing + 540) % 360) - 180;
          bearing = (this.smoothedBearing + bDiff * e + 360) % 360;
        }
      }

      map.jumpTo({
        center,
        zoom,
        pitch,
        bearing,
      });
    }

    getCanvas() {
      return this.map ? this.map.getCanvas() : null;
    }

    resize() {
      if (this.map) this.map.resize();
    }

    /**
     * Wait for currently visible tiles to settle (useful before snapshot/export start)
     */
    waitForIdle(timeoutMs) {
      return new Promise((resolve) => {
        if (!this.map || this.map.loaded()) {
          resolve();
          return;
        }
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve();
        };
        this.map.once('idle', finish);
        setTimeout(finish, timeoutMs || 3500);
      });
    }
  }

  function easeInOutCubic(x) {
    const t = Math.max(0, Math.min(1, x));
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  global.TrailMapEngine = TrailMapEngine;
  global.BASEMAP_LIST = Object.values(BASEMAPS);
})(window);
