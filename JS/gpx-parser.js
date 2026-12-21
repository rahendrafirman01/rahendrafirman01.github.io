/**
 * My Trail - By RHD
 * GPX Parser, Telemetry Calculator & Smooth Interpolator
 */
(function (global) {
  'use strict';

  const EARTH_RADIUS_M = 6371000;

  function toRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function toDeg(rad) {
    return (rad * 180) / Math.PI;
  }

  function haversineMeters(lat1, lon1, lat2, lon2) {
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return EARTH_RADIUS_M * c;
  }

  function computeBearing(lat1, lon1, lat2, lon2) {
    const phi1 = toRad(lat1);
    const phi2 = toRad(lat2);
    const lam = toRad(lon2 - lon1);
    const y = Math.sin(lam) * Math.cos(phi2);
    const x =
      Math.cos(phi1) * Math.sin(phi2) -
      Math.sin(phi1) * Math.cos(phi2) * Math.cos(lam);
    return (toDeg(Math.atan2(y, x)) + 360) % 360;
  }

  /**
   * Read numeric value from any matching local tag name inside extensions
   * (handles namespaces like gpxtpx:hr, ns3:hr, hr, heartrate, etc.)
   */
  function findExtensionNumber(node, localNames) {
    const ext = node.getElementsByTagName('extensions')[0];
    if (!ext) return null;
    const all = ext.getElementsByTagName('*');
    const wanted = new Set(localNames.map((n) => n.toLowerCase()));
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      const local = (el.localName || el.nodeName.split(':').pop() || '').toLowerCase();
      if (wanted.has(local)) {
        const val = parseFloat(el.textContent.trim());
        if (Number.isFinite(val)) return val;
      }
    }
    return null;
  }

  function getFirstChildText(parent, tagName) {
    if (!parent) return '';
    const el = parent.getElementsByTagName(tagName)[0];
    return el && el.textContent ? el.textContent.trim() : '';
  }

  function smoothArray(arr, halfWindow) {
    const out = new Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] == null || !Number.isFinite(arr[i])) {
        out[i] = null;
        continue;
      }
      let sum = 0;
      let count = 0;
      const start = Math.max(0, i - halfWindow);
      const end = Math.min(arr.length - 1, i + halfWindow);
      for (let j = start; j <= end; j++) {
        if (arr[j] != null && Number.isFinite(arr[j])) {
          sum += arr[j];
          count++;
        }
      }
      out[i] = count > 0 ? sum / count : arr[i];
    }
    return out;
  }

  /**
   * Densifies sparse GPX segments so routes look ultra-smooth in 3D flyover
   * (especially useful for demo routes or low-Hz GPS tracks)
   */
  function densifyPoints(rawPoints, maxStepMeters) {
    if (rawPoints.length < 2) return rawPoints;
    const out = [rawPoints[0]];
    for (let i = 1; i < rawPoints.length; i++) {
      const p0 = rawPoints[i - 1];
      const p1 = rawPoints[i];
      const dist = haversineMeters(p0.lat, p0.lon, p1.lat, p1.lon);
      if (dist > maxStepMeters) {
        const steps = Math.min(40, Math.ceil(dist / maxStepMeters));
        for (let s = 1; s < steps; s++) {
          const f = s / steps;
          out.push({
            lat: p0.lat + (p1.lat - p0.lat) * f,
            lon: p0.lon + (p1.lon - p0.lon) * f,
            ele: p0.ele != null && p1.ele != null ? p0.ele + (p1.ele - p0.ele) * f : (p0.ele ?? p1.ele),
            time: p0.time != null && p1.time != null ? Math.round(p0.time + (p1.time - p0.time) * f) : (p0.time ?? p1.time),
            hr: p0.hr != null && p1.hr != null ? p0.hr + (p1.hr - p0.hr) * f : (p0.hr ?? p1.hr),
            cad: p0.cad != null && p1.cad != null ? p0.cad + (p1.cad - p0.cad) * f : (p0.cad ?? p1.cad),
            temp: p0.temp != null && p1.temp != null ? p0.temp + (p1.temp - p0.temp) * f : (p0.temp ?? p1.temp),
            power: p0.power != null && p1.power != null ? p0.power + (p1.power - p0.power) * f : (p0.power ?? p1.power),
          });
        }
      }
      out.push(p1);
    }
    return out;
  }

  /**
   * Decimate very huge tracks (e.g. 20,000+ pts) while keeping shape and endpoints
   */
  function downsamplePoints(points, maxCount) {
    if (points.length <= maxCount) return points;
    const out = [];
    const step = (points.length - 1) / (maxCount - 1);
    for (let i = 0; i < maxCount; i++) {
      out.push(points[Math.round(i * step)]);
    }
    return out;
  }

  /**
   * Parse GPX XML string into structured telemetry object
   */
  function parseGPX(xmlText, fileName) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    const parseError = doc.getElementsByTagName('parsererror')[0];
    if (parseError) {
      throw new Error('File GPX tidak valid atau rusak. Pastikan format XML GPX benar.');
    }

    const meta = doc.getElementsByTagName('metadata')[0];
    const trk = doc.getElementsByTagName('trk')[0];
    const rte = doc.getElementsByTagName('rte')[0];

    let name =
      getFirstChildText(trk, 'name') ||
      getFirstChildText(meta, 'name') ||
      getFirstChildText(rte, 'name') ||
      (fileName ? fileName.replace(/\.gpx$/i, '') : 'Aktivitas Tanpa Nama');

    let activityType = getFirstChildText(trk, 'type') || 'running';

    let ptNodes = doc.getElementsByTagName('trkpt');
    if (!ptNodes || ptNodes.length < 2) {
      ptNodes = doc.getElementsByTagName('rtept');
    }
    if (!ptNodes || ptNodes.length < 2) {
      ptNodes = doc.getElementsByTagName('wpt');
    }
    if (!ptNodes || ptNodes.length < 2) {
      throw new Error('Tidak ditemukan titik rute yang cukup di file GPX (minimal 2 titik).');
    }

    const rawPoints = [];
    for (let i = 0; i < ptNodes.length; i++) {
      const node = ptNodes[i];
      const lat = parseFloat(node.getAttribute('lat'));
      const lon = parseFloat(node.getAttribute('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      const eleStr = getFirstChildText(node, 'ele');
      const eleVal = eleStr !== '' ? parseFloat(eleStr) : null;

      const timeStr = getFirstChildText(node, 'time');
      const timeMs = timeStr ? Date.parse(timeStr) : null;

      const hr = findExtensionNumber(node, ['hr', 'heartrate', 'heart_rate']);
      const cad = findExtensionNumber(node, ['cad', 'cadence']);
      const temp = findExtensionNumber(node, ['atemp', 'temp', 'temperature']);
      const power = findExtensionNumber(node, ['power', 'watts']);

      rawPoints.push({
        lat,
        lon,
        ele: Number.isFinite(eleVal) ? eleVal : null,
        time: Number.isFinite(timeMs) ? timeMs : null,
        hr,
        cad,
        temp,
        power,
      });
    }

    if (rawPoints.length < 2) {
      throw new Error('Koordinat GPS di file GPX tidak mencukupi.');
    }

    // Densify sparse routes for smooth flyover, cap huge ones for 60 FPS
    let pts = rawPoints.length < 300 ? densifyPoints(rawPoints, 28) : rawPoints;
    pts = downsamplePoints(pts, 1800);

    // Check data availability
    const hasEle = pts.some((p) => p.ele != null);
    const hasTime = pts.filter((p) => p.time != null).length >= 2;
    const hasHr = pts.some((p) => p.hr != null);
    const hasCad = pts.some((p) => p.cad != null);
    const hasTemp = pts.some((p) => p.temp != null);
    const hasPower = pts.some((p) => p.power != null);

    // Fill missing elevations cleanly if partial
    if (hasEle) {
      let lastEle = pts.find((p) => p.ele != null).ele;
      for (const p of pts) {
        if (p.ele == null) p.ele = lastEle;
        else lastEle = p.ele;
      }
    }

    // Bounds & cumulative metrics
    let minLat = Infinity,
      maxLat = -Infinity,
      minLon = Infinity,
      maxLon = -Infinity;
    let cumDist = 0;
    let startTime = hasTime ? pts.find((p) => p.time != null).time : null;
    let endTime = startTime;
    let maxEle = -Infinity,
      minEle = Infinity;
    let movingTimeSec = 0;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;

      if (hasEle) {
        if (p.ele > maxEle) maxEle = p.ele;
        if (p.ele < minEle) minEle = p.ele;
      }

      if (i > 0) {
        const prev = pts[i - 1];
        const segDist = haversineMeters(prev.lat, prev.lon, p.lat, p.lon);
        cumDist += segDist;
        if (hasTime && p.time != null && prev.time != null) {
          const dt = (p.time - prev.time) / 1000;
          if (dt > 0 && dt < 120) {
            const segSpeed = segDist / dt;
            if (segSpeed > 0.35) movingTimeSec += dt;
          }
          if (p.time > endTime) endTime = p.time;
        }
      }
      p.dist = cumDist;
      p.elapsedSec = hasTime && p.time != null && startTime != null ? Math.max(0, (p.time - startTime) / 1000) : 0;
    }

    const totalDistance = Math.max(cumDist, 1);
    const totalElapsedSec = hasTime && endTime > startTime ? (endTime - startTime) / 1000 : 0;
    const totalDurationSec = movingTimeSec > 0 ? movingTimeSec : totalElapsedSec;

    // Smooth elevation for realistic gain/loss & grade calculation
    const rawEleArr = pts.map((p) => p.ele);
    const smoothEleArr = hasEle ? smoothArray(rawEleArr, pts.length > 400 ? 4 : 2) : rawEleArr;

    let eleGain = 0;
    let eleLoss = 0;
    let lastGainRef = hasEle ? smoothEleArr[0] : 0;
    const gainThreshold = 2.0; // meters hysteresis to avoid GPS noise

    for (let i = 0; i < pts.length; i++) {
      pts[i].smoothEle = hasEle ? smoothEleArr[i] : null;
      pts[i].progress = pts[i].dist / totalDistance;
      if (hasTime && totalElapsedSec > 0) {
        pts[i].timeProgress = pts[i].elapsedSec / totalElapsedSec;
      } else {
        pts[i].timeProgress = pts[i].progress;
      }
      if (hasEle && i > 0) {
        const diff = smoothEleArr[i] - lastGainRef;
        if (diff >= gainThreshold) {
          eleGain += diff;
          lastGainRef = smoothEleArr[i];
        } else if (diff <= -gainThreshold) {
          eleLoss += -diff;
          lastGainRef = smoothEleArr[i];
        }
      }
    }

    // Instant speed, pace & grade over a distance window
    const rawSpeeds = new Array(pts.length).fill(null);
    const rawGrades = new Array(pts.length).fill(0);
    const lookHalf = Math.max(2, Math.min(12, Math.floor(pts.length / 80)));

    for (let i = 0; i < pts.length; i++) {
      const a = Math.max(0, i - lookHalf);
      const b = Math.min(pts.length - 1, i + lookHalf);
      const dd = pts[b].dist - pts[a].dist;

      if (hasEle && dd > 8) {
        const de = pts[b].smoothEle - pts[a].smoothEle;
        rawGrades[i] = Math.max(-45, Math.min(45, (de / dd) * 100));
      }

      if (hasTime) {
        const dt = pts[b].elapsedSec - pts[a].elapsedSec;
        if (dt > 0.5 && dd >= 0) {
          rawSpeeds[i] = dd / dt; // m/s
        }
      }
    }

    const smoothSpeeds = hasTime ? smoothArray(rawSpeeds, 4) : rawSpeeds;
    const smoothGrades = hasEle ? smoothArray(rawGrades, 3) : rawGrades;

    let maxSpeedMps = 0;
    let sumHr = 0,
      countHr = 0,
      maxHr = 0;
    let sumCad = 0,
      countCad = 0;

    for (let i = 0; i < pts.length; i++) {
      const sp = smoothSpeeds[i];
      pts[i].speedMps = sp != null && Number.isFinite(sp) ? Math.max(0, sp) : null;
      if (pts[i].speedMps != null && pts[i].speedMps < 18 && pts[i].speedMps > maxSpeedMps) {
        maxSpeedMps = pts[i].speedMps;
      }
      pts[i].paceSecPerKm =
        pts[i].speedMps != null && pts[i].speedMps > 0.45
          ? Math.min(1800, 1000 / pts[i].speedMps)
          : null;
      pts[i].grade = smoothGrades[i] != null ? smoothGrades[i] : 0;

      if (pts[i].hr != null) {
        sumHr += pts[i].hr;
        countHr++;
        if (pts[i].hr > maxHr) maxHr = pts[i].hr;
      }
      if (pts[i].cad != null) {
        sumCad += pts[i].cad;
        countCad++;
      }

      // Heading / bearing looking slightly ahead
      const aheadIdx = Math.min(pts.length - 1, i + Math.max(1, lookHalf));
      const behindIdx = Math.max(0, i - Math.max(1, Math.floor(lookHalf / 2)));
      pts[i].bearing = computeBearing(
        pts[behindIdx].lat,
        pts[behindIdx].lon,
        pts[aheadIdx].lat,
        pts[aheadIdx].lon
      );
    }

    // Build kilometer split markers
    const kmMarkers = [];
    const totalKm = Math.floor(totalDistance / 1000);
    if (totalKm >= 1 && totalKm <= 50) {
      let nextKm = 1;
      for (let i = 1; i < pts.length && nextKm <= totalKm; i++) {
        if (pts[i].dist >= nextKm * 1000) {
          kmMarkers.push({
            km: nextKm,
            lat: pts[i].lat,
            lon: pts[i].lon,
            ele: pts[i].smoothEle,
            progress: pts[i].progress,
            elapsedSec: pts[i].elapsedSec,
          });
          nextKm++;
        }
      }
    }

    // Activity date label
    let dateLabel = '';
    if (startTime) {
      try {
        dateLabel = new Date(startTime).toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
      } catch (e) {
        dateLabel = '';
      }
    }

    const avgSpeedMps = totalDurationSec > 0 ? totalDistance / totalDurationSec : null;
    const avgPaceSecPerKm =
      avgSpeedMps != null && avgSpeedMps > 0.2 ? 1000 / avgSpeedMps : null;

    return {
      name,
      activityType,
      dateLabel,
      points: pts,
      kmMarkers,
      bounds: [
        [minLon, minLat],
        [maxLon, maxLat],
      ],
      center: [(minLon + maxLon) / 2, (minLat + maxLat) / 2],
      hasEle,
      hasTime,
      hasHr,
      hasCad,
      hasTemp,
      hasPower,
      stats: {
        totalDistance,
        totalElapsedSec,
        totalDurationSec,
        eleGain: Math.round(eleGain),
        eleLoss: Math.round(eleLoss),
        minEle: hasEle ? Math.round(minEle) : null,
        maxEle: hasEle ? Math.round(maxEle) : null,
        avgSpeedMps,
        maxSpeedMps: maxSpeedMps > 0 ? maxSpeedMps : null,
        avgPaceSecPerKm,
        avgHr: countHr > 0 ? Math.round(sumHr / countHr) : null,
        maxHr: maxHr > 0 ? Math.round(maxHr) : null,
        avgCad: countCad > 0 ? Math.round(sumCad / countCad) : null,
      },
      rawPointCount: rawPoints.length,
    };
  }

  /**
   * Sample interpolated point state at normalized progress t in [0, 1]
   * mode: 'distance' | 'time'
   */
  function sampleTrackAt(track, t, mode) {
    const pts = track.points;
    const clamped = Math.max(0, Math.min(1, t));
    if (clamped <= 0) return Object.assign({ index: 0, progressDist: 0 }, pts[0]);
    if (clamped >= 1) {
      return Object.assign(
        { index: pts.length - 1, progressDist: 1 },
        pts[pts.length - 1]
      );
    }

    const key = mode === 'time' && track.hasTime ? 'timeProgress' : 'progress';
    // Binary search for segment [lo, lo + 1]
    let lo = 0;
    let hi = pts.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid][key] <= clamped) lo = mid;
      else hi = mid;
    }

    const a = pts[lo];
    const b = pts[hi];
    const span = b[key] - a[key];
    const f = span > 1e-9 ? (clamped - a[key]) / span : 0;

    function lerpOpt(v1, v2) {
      if (v1 == null && v2 == null) return null;
      if (v1 == null) return v2;
      if (v2 == null) return v1;
      return v1 + (v2 - v1) * f;
    }

    // Shortest-angle bearing lerp
    let db = ((b.bearing - a.bearing + 540) % 360) - 180;
    const bearing = (a.bearing + db * f + 360) % 360;

    return {
      index: lo,
      lat: a.lat + (b.lat - a.lat) * f,
      lon: a.lon + (b.lon - a.lon) * f,
      ele: lerpOpt(a.ele, b.ele),
      smoothEle: lerpOpt(a.smoothEle, b.smoothEle),
      time: lerpOpt(a.time, b.time),
      dist: a.dist + (b.dist - a.dist) * f,
      elapsedSec: a.elapsedSec + (b.elapsedSec - a.elapsedSec) * f,
      speedMps: lerpOpt(a.speedMps, b.speedMps),
      paceSecPerKm: lerpOpt(a.paceSecPerKm, b.paceSecPerKm),
      grade: a.grade + (b.grade - a.grade) * f,
      hr: lerpOpt(a.hr, b.hr),
      cad: lerpOpt(a.cad, b.cad),
      temp: lerpOpt(a.temp, b.temp),
      power: lerpOpt(a.power, b.power),
      bearing,
      progressDist: a.progress + (b.progress - a.progress) * f,
    };
  }

  /**
   * Format helpers
   */
  function formatDistance(meters, unitSystem) {
    if (unitSystem === 'imperial') {
      const mi = meters / 1609.344;
      return { value: mi < 10 ? mi.toFixed(2) : mi.toFixed(1), unit: 'mi' };
    }
    const km = meters / 1000;
    return { value: km < 10 ? km.toFixed(2) : km.toFixed(1), unit: 'km' };
  }

  function formatElevation(meters, unitSystem) {
    if (meters == null || !Number.isFinite(meters)) {
      return { value: '—', unit: unitSystem === 'imperial' ? 'ft' : 'm' };
    }
    if (unitSystem === 'imperial') {
      return { value: Math.round(meters * 3.28084).toLocaleString('id-ID'), unit: 'ft' };
    }
    return { value: Math.round(meters).toLocaleString('id-ID'), unit: 'm' };
  }

  function formatPace(secPerKm, unitSystem) {
    if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0) {
      return { value: '--:--', unit: unitSystem === 'imperial' ? '/mi' : '/km' };
    }
    const val = unitSystem === 'imperial' ? secPerKm * 1.609344 : secPerKm;
    const mins = Math.floor(val / 60);
    const secs = Math.round(val % 60);
    const mm = secs === 60 ? mins + 1 : mins;
    const ss = secs === 60 ? 0 : secs;
    return {
      value: `${mm}:${String(ss).padStart(2, '0')}`,
      unit: unitSystem === 'imperial' ? '/mi' : '/km',
    };
  }

  function formatSpeed(mps, unitSystem) {
    if (mps == null || !Number.isFinite(mps)) {
      return { value: '0.0', unit: unitSystem === 'imperial' ? 'mph' : 'km/j' };
    }
    if (unitSystem === 'imperial') {
      return { value: (mps * 2.23694).toFixed(1), unit: 'mph' };
    }
    return { value: (mps * 3.6).toFixed(1), unit: 'km/j' };
  }

  function formatDuration(sec) {
    if (sec == null || !Number.isFinite(sec) || sec < 0) return '00:00';
    const total = Math.floor(sec);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function formatClockTime(timeMs) {
    if (!timeMs) return '--:--';
    const d = new Date(timeMs);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /**
   * Built-in real-coordinate Indonesian scenic GPX demo tracks
   */
  function buildGpxFromWaypoints(name, type, startIso, waypoints) {
    const startMs = Date.parse(startIso);
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx version="1.1" creator="My Trail - By RHD" xmlns="http://www.topografix.com/GPX/1/1" xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">',
      `<metadata><name>${name}</name><time>${startIso}</time></metadata>`,
      `<trk><name>${name}</name><type>${type}</type><trkseg>`,
    ];
    for (const w of waypoints) {
      const iso = new Date(startMs + w.t * 1000).toISOString();
      lines.push(
        `<trkpt lat="${w.lat.toFixed(6)}" lon="${w.lon.toFixed(6)}"><ele>${w.ele}</ele><time>${iso}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${w.hr}</gpxtpx:hr><gpxtpx:cad>${w.cad}</gpxtpx:cad></gpxtpx:TrackPointExtension></extensions></trkpt>`
      );
    }
    lines.push('</trkseg></trk></gpx>');
    return lines.join('\n');
  }

  const DEMO_ROUTES = {
    bromo: {
      id: 'bromo',
      label: 'Gunung Bromo Trail',
      subtitle: 'Cemoro Lawang → Kawah Bromo • Jawa Timur',
      getGpx: function () {
        return buildGpxFromWaypoints('Bromo Sunrise Trail Run', 'running', '2026-12-20T05:15:00Z', [
          { lat: -7.92186, lon: 112.96516, ele: 2215, t: 0, hr: 122, cad: 76 },
          { lat: -7.92260, lon: 112.96390, ele: 2201, t: 90, hr: 128, cad: 80 },
          { lat: -7.92350, lon: 112.96240, ele: 2178, t: 190, hr: 133, cad: 83 },
          { lat: -7.92440, lon: 112.96120, ele: 2150, t: 285, hr: 136, cad: 84 },
          { lat: -7.92550, lon: 112.95980, ele: 2132, t: 380, hr: 138, cad: 86 },
          { lat: -7.92690, lon: 112.95850, ele: 2120, t: 475, hr: 141, cad: 87 },
          { lat: -7.92840, lon: 112.95740, ele: 2114, t: 575, hr: 144, cad: 88 },
          { lat: -7.93010, lon: 112.95620, ele: 2112, t: 675, hr: 147, cad: 88 },
          { lat: -7.93190, lon: 112.95540, ele: 2115, t: 775, hr: 149, cad: 88 },
          { lat: -7.93380, lon: 112.95470, ele: 2122, t: 880, hr: 152, cad: 87 },
          { lat: -7.93560, lon: 112.95410, ele: 2134, t: 995, hr: 155, cad: 86 },
          { lat: -7.93720, lon: 112.95350, ele: 2158, t: 1120, hr: 161, cad: 83 },
          { lat: -7.93840, lon: 112.95290, ele: 2190, t: 1270, hr: 166, cad: 79 },
          { lat: -7.93960, lon: 112.95220, ele: 2236, t: 1445, hr: 172, cad: 74 },
          { lat: -7.94080, lon: 112.95160, ele: 2278, t: 1630, hr: 176, cad: 71 },
          { lat: -7.94160, lon: 112.95100, ele: 2312, t: 1815, hr: 179, cad: 69 },
          { lat: -7.94240, lon: 112.95020, ele: 2326, t: 1980, hr: 177, cad: 70 },
        ]);
      },
    },
    campuhan: {
      id: 'campuhan',
      label: 'Campuhan Ridge Ubud',
      subtitle: 'Pura Gunung Lebah → Bangkiang Sidem • Bali',
      getGpx: function () {
        return buildGpxFromWaypoints('Campuhan Ridge Morning Run', 'running', '2026-12-18T06:05:00Z', [
          { lat: -8.50370, lon: 115.25480, ele: 195, t: 0, hr: 118, cad: 82 },
          { lat: -8.50260, lon: 115.25505, ele: 204, t: 65, hr: 129, cad: 85 },
          { lat: -8.50150, lon: 115.25545, ele: 213, t: 135, hr: 136, cad: 86 },
          { lat: -8.50020, lon: 115.25560, ele: 218, t: 205, hr: 140, cad: 87 },
          { lat: -8.49890, lon: 115.25550, ele: 221, t: 278, hr: 143, cad: 88 },
          { lat: -8.49760, lon: 115.25585, ele: 225, t: 350, hr: 146, cad: 88 },
          { lat: -8.49630, lon: 115.25620, ele: 229, t: 425, hr: 148, cad: 88 },
          { lat: -8.49500, lon: 115.25655, ele: 234, t: 500, hr: 151, cad: 87 },
          { lat: -8.49370, lon: 115.25690, ele: 239, t: 580, hr: 153, cad: 87 },
          { lat: -8.49240, lon: 115.25725, ele: 243, t: 660, hr: 155, cad: 87 },
          { lat: -8.49120, lon: 115.25750, ele: 248, t: 740, hr: 156, cad: 86 },
          { lat: -8.49260, lon: 115.25740, ele: 241, t: 810, hr: 152, cad: 88 },
          { lat: -8.49430, lon: 115.25685, ele: 235, t: 885, hr: 150, cad: 89 },
          { lat: -8.49610, lon: 115.25635, ele: 228, t: 960, hr: 149, cad: 90 },
          { lat: -8.49810, lon: 115.25575, ele: 221, t: 1035, hr: 147, cad: 90 },
          { lat: -8.50040, lon: 115.25570, ele: 215, t: 1110, hr: 146, cad: 91 },
          { lat: -8.50240, lon: 115.25515, ele: 204, t: 1185, hr: 148, cad: 92 },
          { lat: -8.50370, lon: 115.25480, ele: 195, t: 1255, hr: 150, cad: 92 },
        ]);
      },
    },
    penanjakan: {
      id: 'penanjakan',
      label: 'Penanjakan Ridge Loop',
      subtitle: 'Kaldera Tengger → Puncak Penanjakan • 2.770 mdpl',
      getGpx: function () {
        return buildGpxFromWaypoints('Penanjakan Summit Loop', 'hiking', '2026-12-19T04:00:00Z', [
          { lat: -7.92186, lon: 112.96516, ele: 2215, t: 0, hr: 115, cad: 64 },
          { lat: -7.91950, lon: 112.96420, ele: 2258, t: 220, hr: 126, cad: 62 },
          { lat: -7.91710, lon: 112.96280, ele: 2310, t: 460, hr: 134, cad: 60 },
          { lat: -7.91480, lon: 112.96090, ele: 2385, t: 740, hr: 142, cad: 58 },
          { lat: -7.91250, lon: 112.95890, ele: 2462, t: 1030, hr: 149, cad: 57 },
          { lat: -7.91020, lon: 112.95670, ele: 2545, t: 1340, hr: 155, cad: 55 },
          { lat: -7.90810, lon: 112.95440, ele: 2635, t: 1680, hr: 162, cad: 53 },
          { lat: -7.90620, lon: 112.95260, ele: 2712, t: 2010, hr: 167, cad: 52 },
          { lat: -7.90460, lon: 112.95110, ele: 2770, t: 2340, hr: 171, cad: 50 },
          { lat: -7.90680, lon: 112.95020, ele: 2690, t: 2620, hr: 152, cad: 60 },
          { lat: -7.91010, lon: 112.94980, ele: 2565, t: 2900, hr: 141, cad: 65 },
          { lat: -7.91360, lon: 112.95080, ele: 2410, t: 3180, hr: 135, cad: 68 },
          { lat: -7.91680, lon: 112.95320, ele: 2295, t: 3440, hr: 132, cad: 70 },
          { lat: -7.91940, lon: 112.95680, ele: 2220, t: 3690, hr: 130, cad: 72 },
          { lat: -7.92120, lon: 112.96120, ele: 2210, t: 3940, hr: 128, cad: 73 },
          { lat: -7.92186, lon: 112.96516, ele: 2215, t: 4180, hr: 126, cad: 73 },
        ]);
      },
    },
  };

  global.GPXEngine = {
    parseGPX,
    sampleTrackAt,
    formatDistance,
    formatElevation,
    formatPace,
    formatSpeed,
    formatDuration,
    formatClockTime,
    haversineMeters,
    DEMO_ROUTES,
  };
})(window);
