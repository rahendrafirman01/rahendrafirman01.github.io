/**
 * My Trail - By RHD
 * Main Application Controller
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'my_trail_rhd_prefs_v1';

  const DEFAULT_STATE = {
    aspectRatio: '16:9', // '16:9' | '9:16' | '1:1' | 'full'
    unitSystem: 'metric', // 'metric' | 'imperial'
    animMode: 'distance', // 'distance' | 'time'
    durationSec: 22,
    cameraMode: 'cinematic', // 'cinematic' | 'chase' | 'orbit' | 'topdown'
    pitchBias: 58,
    zoomOffset: 0,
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
    hudTheme: 'darkGlass',
    customTitle: '',
    customSubtitle: '',
    showScrim: true,
    showOutroSummary: true,
    exportResolution: '1080p',
    exportFps: 30,
    exportFormat: 'mp4',
    fields: {
      title: true,
      watermark: true,
      distance: true,
      pace: true,
      speed: false,
      elevation: true,
      eleGain: true,
      duration: true,
      grade: false,
      hr: true,
      cad: false,
      clock: false,
      elevChart: true,
      progressBar: true,
    },
  };

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
      const saved = JSON.parse(raw);
      return Object.assign({}, DEFAULT_STATE, saved, {
        fields: Object.assign({}, DEFAULT_STATE.fields, saved.fields || {}),
        customTitle: '',
        customSubtitle: '',
      });
    } catch (e) {
      return JSON.parse(JSON.stringify(DEFAULT_STATE));
    }
  }

  function savePrefs(state) {
    try {
      const copy = Object.assign({}, state);
      delete copy.customTitle;
      delete copy.customSubtitle;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(copy));
    } catch (e) {
      // ignore storage quota errors
    }
  }

  // App runtime state
  const state = loadPrefs();
  let track = null;
  let timelineNorm = 0; // 0..1 (includes intro/outro when playing)
  let isPlaying = false;
  let isManualCamOverride = false;
  let rafId = null;
  let lastFrameTs = 0;
  let lastExportUrl = null;
  let activeDemoId = 'bromo';

  const mapEngine = new window.TrailMapEngine('map', {
    basemap: state.basemap,
    terrainEnabled: state.terrainEnabled,
    terrainExaggeration: state.terrainExaggeration,
    hillshadeEnabled: state.hillshadeEnabled,
    routeColor: state.routeColor,
    routeColorMode: state.routeColorMode,
    routeWidth: state.routeWidth,
    routeGlow: state.routeGlow,
    showGhostRoute: state.showGhostRoute,
    showStartFinish: state.showStartFinish,
    showKmMarkers: state.showKmMarkers,
    cameraMode: state.cameraMode,
    pitchBias: state.pitchBias,
    zoomOffset: state.zoomOffset,
  });

  const exporter = new window.VideoExporter();

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const hudCanvas = $('hudCanvas');
  const hudCtx = hudCanvas.getContext('2d');
  const viewportFrame = $('viewportFrame');
  const stageWrapper = $('stageWrapper');
  const scrubber = $('timelineScrubber');

  function routeProgressFromTimeline(tn) {
    if (state.cameraMode === 'cinematic' || state.cameraMode === 'chase') {
      const intro = 0.06;
      const outro = 0.91;
      if (tn <= intro) return 0;
      if (tn >= outro) return 1;
      return (tn - intro) / (outro - intro);
    }
    return tn;
  }

  function resizeHudCanvas() {
    const rect = viewportFrame.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    hudCanvas.width = Math.max(1, Math.round(rect.width * dpr));
    hudCanvas.height = Math.max(1, Math.round(rect.height * dpr));
    hudCanvas.style.width = rect.width + 'px';
    hudCanvas.style.height = rect.height + 'px';
    hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mapEngine.resize();
    renderHudOnly();
  }

  function applyAspectRatio() {
    viewportFrame.classList.remove('ratio-16-9', 'ratio-9-16', 'ratio-1-1', 'ratio-full');
    if (state.aspectRatio === '9:16') viewportFrame.classList.add('ratio-9-16');
    else if (state.aspectRatio === '1:1') viewportFrame.classList.add('ratio-1-1');
    else if (state.aspectRatio === 'full') viewportFrame.classList.add('ratio-full');
    else viewportFrame.classList.add('ratio-16-9');

    // Give layout a frame to settle then resize map + HUD
    requestAnimationFrame(() => {
      resizeHudCanvas();
      if (track && !isPlaying) {
        mapEngine.fitRouteOverview(true);
      }
    });
  }

  function renderHudOnly() {
    if (!track) return;
    const rect = viewportFrame.getBoundingClientRect();
    const rp = routeProgressFromTimeline(timelineNorm);
    const sample = window.GPXEngine.sampleTrackAt(track, rp, state.animMode);
    hudCtx.clearRect(0, 0, rect.width, rect.height);
    window.HUDRenderer.drawHUD(
      hudCtx,
      rect.width,
      rect.height,
      track,
      sample,
      sample.progressDist,
      timelineNorm,
      Object.assign({}, state, { isAnimatingOrExporting: isPlaying || timelineNorm > 0.91 })
    );
  }

  function updatePlaybackUI() {
    const playBtn = $('btnPlayPause');
    const iconPlay = $('iconPlay');
    const iconPause = $('iconPause');
    if (isPlaying) {
      iconPlay.classList.add('hidden');
      iconPause.classList.remove('hidden');
      playBtn.setAttribute('title', 'Jeda (Space)');
    } else {
      iconPlay.classList.remove('hidden');
      iconPause.classList.add('hidden');
      playBtn.setAttribute('title', 'Putar Animasi 3D (Space)');
    }

    scrubber.value = Math.round(timelineNorm * 1000);
    const pct = Math.round(routeProgressFromTimeline(timelineNorm) * 100);
    $('progressLabel').textContent = `${pct}%`;

    const curSec = Math.round(timelineNorm * state.durationSec);
    $('timeCurrentLabel').textContent = window.GPXEngine.formatDuration(curSec);
    $('timeTotalLabel').textContent = window.GPXEngine.formatDuration(state.durationSec);

    if (track) {
      const rp = routeProgressFromTimeline(timelineNorm);
      const sample = window.GPXEngine.sampleTrackAt(track, rp, state.animMode);
      const d = window.GPXEngine.formatDistance(sample.dist, state.unitSystem);
      $('liveDistMini').textContent = `${d.value} ${d.unit}`;
    }

    const followPill = $('btnRecenterCam');
    if (isManualCamOverride && isPlaying) {
      followPill.classList.remove('hidden');
    } else {
      followPill.classList.add('hidden');
    }
  }

  function startAnimation() {
    if (!track || exporter.isRecording) return;
    if (timelineNorm >= 0.995) {
      timelineNorm = 0;
    }
    isPlaying = true;
    isManualCamOverride = false;
    lastFrameTs = performance.now();
    updatePlaybackUI();
    tick(lastFrameTs);
  }

  function pauseAnimation() {
    isPlaying = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    updatePlaybackUI();
    renderHudOnly();
  }

  function restartAnimation() {
    timelineNorm = 0;
    isManualCamOverride = false;
    const sample = window.GPXEngine.sampleTrackAt(track, 0, state.animMode);
    mapEngine.updateFrame(0, 0, sample, true, 0.016, true);
    renderHudOnly();
    updatePlaybackUI();
  }

  function tick(now) {
    if (!isPlaying || exporter.isRecording) return;
    const dtSec = Math.min(0.1, (now - lastFrameTs) / 1000);
    lastFrameTs = now;

    timelineNorm = Math.min(1, timelineNorm + dtSec / state.durationSec);
    const rp = routeProgressFromTimeline(timelineNorm);
    const sample = window.GPXEngine.sampleTrackAt(track, rp, state.animMode);

    mapEngine.updateFrame(
      sample.progressDist,
      timelineNorm,
      sample,
      !isManualCamOverride,
      dtSec,
      false
    );
    renderHudOnly();
    updatePlaybackUI();

    if (timelineNorm < 1) {
      rafId = requestAnimationFrame(tick);
    } else {
      isPlaying = false;
      rafId = null;
      updatePlaybackUI();
    }
  }

  function loadTrack(parsedTrack, sourceLabel) {
    pauseAnimation();
    track = parsedTrack;
    timelineNorm = 0;
    isManualCamOverride = false;

    state.customTitle = '';
    $('inputTitle').value = '';
    $('inputTitle').placeholder = parsedTrack.name;
    $('inputSubtitle').value = '';

    // Update summary bar in Data tab
    const G = window.GPXEngine;
    const d = G.formatDistance(track.stats.totalDistance, state.unitSystem);
    const eg = G.formatElevation(track.stats.eleGain, state.unitSystem);
    const avgPace = G.formatPace(track.stats.avgPaceSecPerKm, state.unitSystem);
    const dur = G.formatDuration(track.stats.totalDurationSec);

    $('routeInfoName').textContent = track.name;
    $('routeInfoMeta').textContent = `${sourceLabel} • ${track.rawPointCount} titik GPS`;
    $('statTotalDist').textContent = `${d.value} ${d.unit}`;
    $('statTotalEle').textContent = track.hasEle ? `+${eg.value} ${eg.unit}` : 'N/A';
    $('statTotalDur').textContent = track.hasTime ? dur : 'N/A';
    $('statAvgPace').textContent = track.hasTime ? `${avgPace.value} ${avgPace.unit}` : 'N/A';

    // Show availability badges on optional sensor toggles
    $('toggleHr').disabled = !track.hasHr;
    $('wrapHr').classList.toggle('disabled', !track.hasHr);
    $('toggleCad').disabled = !track.hasCad;
    $('wrapCad').classList.toggle('disabled', !track.hasCad);
    $('togglePace').disabled = !track.hasTime;
    $('wrapPace').classList.toggle('disabled', !track.hasTime);
    $('toggleSpeed').disabled = !track.hasTime;
    $('wrapSpeed').classList.toggle('disabled', !track.hasTime);
    $('toggleDuration').disabled = !track.hasTime;
    $('wrapDuration').classList.toggle('disabled', !track.hasTime);
    $('toggleClock').disabled = !track.hasTime;
    $('wrapClock').classList.toggle('disabled', !track.hasTime);
    $('toggleElevation').disabled = !track.hasEle;
    $('wrapElevation').classList.toggle('disabled', !track.hasEle);
    $('toggleEleGain').disabled = !track.hasEle;
    $('wrapEleGain').classList.toggle('disabled', !track.hasEle);
    $('toggleGrade').disabled = !track.hasEle;
    $('wrapGrade').classList.toggle('disabled', !track.hasEle);
    $('toggleElevChart').disabled = !track.hasEle;
    $('wrapElevChart').classList.toggle('disabled', !track.hasEle);

    mapEngine.setTrack(track);
    renderHudOnly();
    updatePlaybackUI();
    showToast(`Rute dimuat: ${track.name} (${d.value} ${d.unit})`, 'success');
  }

  function loadDemoRoute(demoId) {
    const demo = window.GPXEngine.DEMO_ROUTES[demoId];
    if (!demo) return;
    activeDemoId = demoId;
    document.querySelectorAll('.demo-chip').forEach((el) => {
      el.classList.toggle('active', el.dataset.demo === demoId);
    });
    const parsed = window.GPXEngine.parseGPX(demo.getGpx(), demo.label + '.gpx');
    loadTrack(parsed, 'Demo Rute');
  }

  function handleGpxFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = window.GPXEngine.parseGPX(String(reader.result), file.name);
        activeDemoId = null;
        document.querySelectorAll('.demo-chip').forEach((el) => el.classList.remove('active'));
        loadTrack(parsed, file.name);
      } catch (err) {
        showToast(err.message || 'Gagal membaca file GPX.', 'error');
      }
    };
    reader.onerror = () => showToast('Gagal membaca file dari perangkat.', 'error');
    reader.readAsText(file);
  }

  function showToast(msg, type) {
    const container = $('toastContainer');
    const el = document.createElement('div');
    el.className = `toast toast-${type || 'info'}`;
    el.textContent = msg;
    container.appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 300);
    }, 3600);
  }

  function updateFormatHint() {
    const info = exporter.getBestFormatInfo(state.exportFormat);
    $('detectedFormatBadge').textContent = info.label;
  }

  // Bind UI controls to state
  function syncUiFromState() {
    // Aspect ratios
    document.querySelectorAll('[data-aspect]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.aspect === state.aspectRatio);
    });
    // Camera modes
    document.querySelectorAll('[data-cam]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cam === state.cameraMode);
    });
    // Anim mode
    document.querySelectorAll('[data-anim-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.animMode === state.animMode);
    });
    // Units
    document.querySelectorAll('[data-unit]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.unit === state.unitSystem);
    });
    // Color mode
    document.querySelectorAll('[data-color-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.colorMode === state.routeColorMode);
    });
    // Swatches
    document.querySelectorAll('.swatch-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.color.toLowerCase() === state.routeColor.toLowerCase());
    });
    $('routeColorPicker').value = state.routeColor;

    // Basemap cards
    document.querySelectorAll('[data-basemap]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.basemap === state.basemap);
    });

    // HUD Themes
    document.querySelectorAll('[data-hud-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.hudTheme === state.hudTheme);
    });

    // Sliders
    $('rangeDuration').value = state.durationSec;
    $('valDuration').textContent = `${state.durationSec} dtk`;
    $('rangeExaggeration').value = state.terrainExaggeration;
    $('valExaggeration').textContent = `${state.terrainExaggeration.toFixed(1)}×`;
    $('rangePitch').value = state.pitchBias;
    $('valPitch').textContent = `${state.pitchBias}°`;
    $('rangeZoomOffset').value = state.zoomOffset;
    $('valZoomOffset').textContent = state.zoomOffset >= 0 ? `+${state.zoomOffset.toFixed(1)}` : state.zoomOffset.toFixed(1);
    $('rangeRouteWidth').value = state.routeWidth;
    $('valRouteWidth').textContent = `${state.routeWidth.toFixed(1)} px`;

    // Checkboxes
    $('toggleTerrain').checked = state.terrainEnabled;
    $('toggleHillshade').checked = state.hillshadeEnabled;
    $('toggleGlow').checked = state.routeGlow;
    $('toggleGhost').checked = state.showGhostRoute;
    $('toggleStartFinish').checked = state.showStartFinish;
    $('toggleKmMarkers').checked = state.showKmMarkers;
    $('toggleOutro').checked = state.showOutroSummary;

    // HUD Field toggles
    const fieldMap = {
      toggleTitle: 'title',
      toggleWatermark: 'watermark',
      toggleDistance: 'distance',
      togglePace: 'pace',
      toggleSpeed: 'speed',
      toggleElevation: 'elevation',
      toggleEleGain: 'eleGain',
      toggleDuration: 'duration',
      toggleGrade: 'grade',
      toggleHr: 'hr',
      toggleCad: 'cad',
      toggleClock: 'clock',
      toggleElevChart: 'elevChart',
      toggleProgressBar: 'progressBar',
    };
    Object.entries(fieldMap).forEach(([id, key]) => {
      const el = $(id);
      if (el) el.checked = Boolean(state.fields[key]);
    });

    // Export settings
    $('selectRes').value = state.exportResolution;
    $('selectFps').value = String(state.exportFps);
    $('selectFormat').value = state.exportFormat;
    updateFormatHint();
  }

  function bindEvents() {
    // Tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));
      });
    });

    // Mobile / collapse sidebar toggle
    $('btnToggleSidebar').addEventListener('click', () => {
      document.body.classList.toggle('sidebar-collapsed');
      setTimeout(resizeHudCanvas, 260);
    });

    // File upload & Drag-Drop
    const fileInput = $('gpxFileInput');
    $('btnUploadGpx').addEventListener('click', () => fileInput.click());
    $('dropZone').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) handleGpxFile(e.target.files[0]);
      e.target.value = '';
    });

    const handleDragOver = (e) => {
      e.preventDefault();
      document.body.classList.add('drag-active');
    };
    const handleDragLeave = (e) => {
      if (!e.relatedTarget || e.relatedTarget === document.documentElement) {
        document.body.classList.remove('drag-active');
      }
    };
    const handleDrop = (e) => {
      e.preventDefault();
      document.body.classList.remove('drag-active');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) {
        if (!file.name.toLowerCase().endsWith('.gpx')) {
          showToast('Silakan unggah file berekstensi .gpx', 'warn');
          return;
        }
        handleGpxFile(file);
      }
    };
    window.addEventListener('dragover', handleDragOver);
    window.addEventListener('dragleave', handleDragLeave);
    window.addEventListener('drop', handleDrop);

    // Demo route chips
    document.querySelectorAll('.demo-chip').forEach((btn) => {
      btn.addEventListener('click', () => loadDemoRoute(btn.dataset.demo));
    });

    // Download sample GPX
    $('btnDownloadSampleGpx').addEventListener('click', () => {
      const demo = window.GPXEngine.DEMO_ROUTES[activeDemoId || 'bromo'] || window.GPXEngine.DEMO_ROUTES.bromo;
      const blob = new Blob([demo.getGpx()], { type: 'application/gpx+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${demo.id}-sample.gpx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    // Playback buttons
    $('btnPlayPause').addEventListener('click', () => {
      if (isPlaying) pauseAnimation();
      else startAnimation();
    });
    $('btnRestart').addEventListener('click', () => {
      restartAnimation();
    });
    $('btnOverview').addEventListener('click', () => {
      pauseAnimation();
      isManualCamOverride = true;
      mapEngine.fitRouteOverview(false);
    });
    $('btnRecenterCam').addEventListener('click', () => {
      isManualCamOverride = false;
      updatePlaybackUI();
    });

    // Timeline scrubber
    scrubber.addEventListener('input', () => {
      if (!track) return;
      if (isPlaying) pauseAnimation();
      timelineNorm = parseFloat(scrubber.value) / 1000;
      const rp = routeProgressFromTimeline(timelineNorm);
      const sample = window.GPXEngine.sampleTrackAt(track, rp, state.animMode);
      mapEngine.updateFrame(sample.progressDist, timelineNorm, sample, true, 0.016, true);
      renderHudOnly();
      updatePlaybackUI();
    });

    // Title & subtitle custom inputs
    $('inputTitle').addEventListener('input', (e) => {
      state.customTitle = e.target.value;
      renderHudOnly();
    });
    $('inputSubtitle').addEventListener('input', (e) => {
      state.customSubtitle = e.target.value;
      renderHudOnly();
    });

    // Aspect ratio selector
    document.querySelectorAll('[data-aspect]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.aspectRatio = btn.dataset.aspect;
        savePrefs(state);
        syncUiFromState();
        applyAspectRatio();
      });
    });

    // Camera modes
    document.querySelectorAll('[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cameraMode = btn.dataset.cam;
        isManualCamOverride = false;
        mapEngine.updateStyleOptions({ cameraMode: state.cameraMode });
        savePrefs(state);
        syncUiFromState();
        if (track) {
          const rp = routeProgressFromTimeline(timelineNorm);
          const sample = window.GPXEngine.sampleTrackAt(track, rp, state.animMode);
          mapEngine.updateFrame(sample.progressDist, timelineNorm, sample, true, 0.016, true);
        }
      });
    });

    // Anim mode (distance/time)
    document.querySelectorAll('[data-anim-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.animMode = btn.dataset.animMode;
        savePrefs(state);
        syncUiFromState();
        renderHudOnly();
      });
    });

    // Unit system
    document.querySelectorAll('[data-unit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.unitSystem = btn.dataset.unit;
        savePrefs(state);
        syncUiFromState();
        if (track) {
          const G = window.GPXEngine;
          const d = G.formatDistance(track.stats.totalDistance, state.unitSystem);
          const eg = G.formatElevation(track.stats.eleGain, state.unitSystem);
          const avgPace = G.formatPace(track.stats.avgPaceSecPerKm, state.unitSystem);
          $('statTotalDist').textContent = `${d.value} ${d.unit}`;
          $('statTotalEle').textContent = track.hasEle ? `+${eg.value} ${eg.unit}` : 'N/A';
          $('statAvgPace').textContent = track.hasTime ? `${avgPace.value} ${avgPace.unit}` : 'N/A';
        }
        renderHudOnly();
        updatePlaybackUI();
      });
    });

    // Basemap selector
    document.querySelectorAll('[data-basemap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.basemap = btn.dataset.basemap;
        mapEngine.updateStyleOptions({ basemap: state.basemap });
        savePrefs(state);
        syncUiFromState();
      });
    });

    // Terrain toggles & sliders
    $('toggleTerrain').addEventListener('change', (e) => {
      state.terrainEnabled = e.target.checked;
      mapEngine.updateStyleOptions({ terrainEnabled: state.terrainEnabled });
      savePrefs(state);
    });
    $('toggleHillshade').addEventListener('change', (e) => {
      state.hillshadeEnabled = e.target.checked;
      mapEngine.updateStyleOptions({ hillshadeEnabled: state.hillshadeEnabled });
      savePrefs(state);
    });
    $('rangeExaggeration').addEventListener('input', (e) => {
      state.terrainExaggeration = parseFloat(e.target.value);
      $('valExaggeration').textContent = `${state.terrainExaggeration.toFixed(1)}×`;
      mapEngine.updateStyleOptions({ terrainExaggeration: state.terrainExaggeration });
      savePrefs(state);
    });
    $('rangeDuration').addEventListener('input', (e) => {
      state.durationSec = parseInt(e.target.value, 10);
      $('valDuration').textContent = `${state.durationSec} dtk`;
      savePrefs(state);
      updatePlaybackUI();
    });
    $('rangePitch').addEventListener('input', (e) => {
      state.pitchBias = parseInt(e.target.value, 10);
      $('valPitch').textContent = `${state.pitchBias}°`;
      mapEngine.updateStyleOptions({ pitchBias: state.pitchBias });
      if (track && !isPlaying) {
        mapEngine.map.setPitch(state.pitchBias);
      }
      savePrefs(state);
    });
    $('rangeZoomOffset').addEventListener('input', (e) => {
      state.zoomOffset = parseFloat(e.target.value);
      $('valZoomOffset').textContent = state.zoomOffset >= 0 ? `+${state.zoomOffset.toFixed(1)}` : state.zoomOffset.toFixed(1);
      mapEngine.updateStyleOptions({ zoomOffset: state.zoomOffset });
      savePrefs(state);
    });

    // Route styling
    document.querySelectorAll('[data-color-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.routeColorMode = btn.dataset.colorMode;
        mapEngine.updateStyleOptions({ routeColorMode: state.routeColorMode });
        savePrefs(state);
        syncUiFromState();
      });
    });
    document.querySelectorAll('.swatch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.routeColor = btn.dataset.color;
        mapEngine.updateStyleOptions({ routeColor: state.routeColor });
        savePrefs(state);
        syncUiFromState();
        renderHudOnly();
      });
    });
    $('routeColorPicker').addEventListener('input', (e) => {
      state.routeColor = e.target.value;
      mapEngine.updateStyleOptions({ routeColor: state.routeColor });
      savePrefs(state);
      syncUiFromState();
      renderHudOnly();
    });
    $('rangeRouteWidth').addEventListener('input', (e) => {
      state.routeWidth = parseFloat(e.target.value);
      $('valRouteWidth').textContent = `${state.routeWidth.toFixed(1)} px`;
      mapEngine.updateStyleOptions({ routeWidth: state.routeWidth });
      savePrefs(state);
    });
    $('toggleGlow').addEventListener('change', (e) => {
      state.routeGlow = e.target.checked;
      mapEngine.updateStyleOptions({ routeGlow: state.routeGlow });
      savePrefs(state);
    });
    $('toggleGhost').addEventListener('change', (e) => {
      state.showGhostRoute = e.target.checked;
      mapEngine.updateStyleOptions({ showGhostRoute: state.showGhostRoute });
      savePrefs(state);
    });
    $('toggleStartFinish').addEventListener('change', (e) => {
      state.showStartFinish = e.target.checked;
      mapEngine.updateStyleOptions({ showStartFinish: state.showStartFinish });
      savePrefs(state);
    });
    $('toggleKmMarkers').addEventListener('change', (e) => {
      state.showKmMarkers = e.target.checked;
      mapEngine.updateStyleOptions({ showKmMarkers: state.showKmMarkers });
      savePrefs(state);
    });
    $('toggleOutro').addEventListener('change', (e) => {
      state.showOutroSummary = e.target.checked;
      savePrefs(state);
      renderHudOnly();
    });

    // HUD Theme
    document.querySelectorAll('[data-hud-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.hudTheme = btn.dataset.hudTheme;
        savePrefs(state);
        syncUiFromState();
        renderHudOnly();
      });
    });

    // HUD Field toggles
    const fieldMap = {
      toggleTitle: 'title',
      toggleWatermark: 'watermark',
      toggleDistance: 'distance',
      togglePace: 'pace',
      toggleSpeed: 'speed',
      toggleElevation: 'elevation',
      toggleEleGain: 'eleGain',
      toggleDuration: 'duration',
      toggleGrade: 'grade',
      toggleHr: 'hr',
      toggleCad: 'cad',
      toggleClock: 'clock',
      toggleElevChart: 'elevChart',
      toggleProgressBar: 'progressBar',
    };
    Object.entries(fieldMap).forEach(([id, key]) => {
      $(id).addEventListener('change', (e) => {
        state.fields[key] = e.target.checked;
        savePrefs(state);
        renderHudOnly();
      });
    });

    // Export settings
    $('selectRes').addEventListener('change', (e) => {
      state.exportResolution = e.target.value;
      savePrefs(state);
    });
    $('selectFps').addEventListener('change', (e) => {
      state.exportFps = parseInt(e.target.value, 10);
      savePrefs(state);
    });
    $('selectFormat').addEventListener('change', (e) => {
      state.exportFormat = e.target.value;
      savePrefs(state);
      updateFormatHint();
    });

    // Export Snapshot PNG
    $('btnSnapshot').addEventListener('click', () => {
      if (!track) return;
      try {
        const rp = routeProgressFromTimeline(timelineNorm);
        const sample = window.GPXEngine.sampleTrackAt(track, rp, state.animMode);
        exporter.exportSnapshotPNG(
          mapEngine,
          track,
          sample,
          sample.progressDist,
          timelineNorm,
          state,
          viewportFrame.getBoundingClientRect()
        );
        showToast('Gambar PNG berhasil diunduh!', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Export Video button
    $('btnExportVideo').addEventListener('click', startVideoExport);
    $('btnTopExport').addEventListener('click', () => {
      // Switch to Export tab & open sidebar if collapsed
      document.body.classList.remove('sidebar-collapsed');
      document.querySelector('[data-tab="export"]').click();
    });

    $('btnCancelExport').addEventListener('click', () => {
      exporter.cancel();
      $('exportModal').classList.add('hidden');
      showToast('Ekspor video dibatalkan.', 'info');
    });

    $('btnCloseResult').addEventListener('click', () => {
      $('exportResultModal').classList.add('hidden');
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (isPlaying) pauseAnimation();
        else startAnimation();
      } else if (e.key === 'r' || e.key === 'R') {
        restartAnimation();
      } else if (e.key === 'h' || e.key === 'H') {
        document.body.classList.toggle('sidebar-collapsed');
        setTimeout(resizeHudCanvas, 260);
      } else if (e.key === 'f' || e.key === 'F') {
        if (!document.fullscreenElement) {
          stageWrapper.requestFullscreen && stageWrapper.requestFullscreen();
        } else {
          document.exitFullscreen && document.exitFullscreen();
        }
      }
    });

    window.addEventListener('resize', resizeHudCanvas);
  }

  function startVideoExport() {
    if (!track || exporter.isRecording) return;
    pauseAnimation();

    const modal = $('exportModal');
    const bar = $('exportProgressBar');
    const pctText = $('exportPercent');
    const phaseText = $('exportPhase');
    const etaText = $('exportEta');

    modal.classList.remove('hidden');
    bar.style.width = '0%';
    pctText.textContent = '0%';
    phaseText.textContent = 'Menyiapkan peta 3D...';
    etaText.textContent = `Estimasi: ~${state.durationSec} dtk`;

    exporter.recordFlyover({
      mapEngine,
      track,
      state,
      stageRect: viewportFrame.getBoundingClientRect(),
      durationSec: state.durationSec,
      fps: state.exportFps,
      resolution: state.exportResolution,
      preferredFormat: state.exportFormat,
      onProgress: ({ percent, phase, remainingSec }) => {
        bar.style.width = `${percent}%`;
        pctText.textContent = `${percent}%`;
        phaseText.textContent = phase;
        etaText.textContent = `Sisa waktu: ~${remainingSec} dtk`;
      },
      onComplete: ({ url, filename, formatLabel, sizeMB, width, height }) => {
        modal.classList.add('hidden');
        if (lastExportUrl) URL.revokeObjectURL(lastExportUrl);
        lastExportUrl = url;

        const video = $('resultVideoPreview');
        video.src = url;
        $('resultMeta').textContent = `${formatLabel} • ${width}×${height} • ${sizeMB} MB`;
        const dl = $('btnDownloadVideo');
        dl.href = url;
        dl.download = filename;

        $('exportResultModal').classList.remove('hidden');
        showToast('Video berhasil dibuat! Siap diunduh.', 'success');
        restartAnimation();
      },
      onError: (err) => {
        modal.classList.add('hidden');
        showToast(err.message || 'Gagal mengekspor video.', 'error');
      },
    });
  }

  // Boot app
  function init() {
    syncUiFromState();
    bindEvents();
    applyAspectRatio();

    mapEngine.onStatusChange = (msg, type) => showToast(msg, type);
    mapEngine.onUserInteract = () => {
      if (isPlaying) {
        isManualCamOverride = true;
        updatePlaybackUI();
      }
    };

    try {
      mapEngine.init(() => {
        $('mapLoadingOverlay').classList.add('hidden');
        resizeHudCanvas();
        loadDemoRoute('bromo');
      });
    } catch (err) {
      $('mapLoadingOverlay').innerHTML = `<div class="loading-box"><p style="color:#fb7185;font-weight:700;">${err.message}</p></div>`;
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
