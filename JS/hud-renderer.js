/**
 * My Trail - By RHD
 * 2D Canvas Telemetry Overlay / HUD Renderer
 * Draws identically for BOTH Live Preview & Video Export!
 */
(function (global) {
  'use strict';

  const THEMES = {
    darkGlass: {
      id: 'darkGlass',
      label: 'Dark Glass',
      cardBg: 'rgba(11, 15, 23, 0.72)',
      cardBorder: 'rgba(255, 255, 255, 0.14)',
      textPrimary: '#FFFFFF',
      textSecondary: 'rgba(226, 232, 240, 0.72)',
      chartFillTop: 'rgba(252, 76, 2, 0.45)',
      chartFillBot: 'rgba(252, 76, 2, 0.03)',
      trackBg: 'rgba(255, 255, 255, 0.18)',
      pillBg: 'rgba(11, 15, 23, 0.75)',
      shadow: true,
    },
    lightClean: {
      id: 'lightClean',
      label: 'Minimal Putih',
      cardBg: 'rgba(255, 255, 255, 0.86)',
      cardBorder: 'rgba(15, 23, 42, 0.12)',
      textPrimary: '#0F172A',
      textSecondary: 'rgba(51, 65, 85, 0.78)',
      chartFillTop: 'rgba(252, 76, 2, 0.35)',
      chartFillBot: 'rgba(252, 76, 2, 0.04)',
      trackBg: 'rgba(15, 23, 42, 0.14)',
      pillBg: 'rgba(255, 255, 255, 0.88)',
      shadow: true,
    },
    stravaNeon: {
      id: 'stravaNeon',
      label: 'Sporty Gelap',
      cardBg: 'rgba(5, 7, 10, 0.86)',
      cardBorder: 'rgba(252, 76, 2, 0.55)',
      textPrimary: '#FFFFFF',
      textSecondary: 'rgba(255, 237, 213, 0.75)',
      chartFillTop: 'rgba(252, 76, 2, 0.58)',
      chartFillBot: 'rgba(252, 76, 2, 0.05)',
      trackBg: 'rgba(255, 255, 255, 0.16)',
      pillBg: 'rgba(5, 7, 10, 0.88)',
      shadow: true,
    },
    transparent: {
      id: 'transparent',
      label: 'Transparan Sinematik',
      cardBg: 'rgba(0, 0, 0, 0.0)',
      cardBorder: 'rgba(0, 0, 0, 0.0)',
      textPrimary: '#FFFFFF',
      textSecondary: 'rgba(255, 255, 255, 0.82)',
      chartFillTop: 'rgba(255, 255, 255, 0.35)',
      chartFillBot: 'rgba(255, 255, 255, 0.02)',
      trackBg: 'rgba(255, 255, 255, 0.25)',
      pillBg: 'rgba(0, 0, 0, 0.42)',
      shadow: false,
      textShadow: true,
    },
  };

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function hexToRgba(hex, alpha) {
    const clean = (hex || '#FC4C02').replace('#', '');
    const full = clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean;
    const n = parseInt(full, 16);
    if (!Number.isFinite(n)) return `rgba(252,76,2,${alpha})`;
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return `rgba(${r},${g},${b},${alpha})`;
  }

  function drawRoundedCard(ctx, x, y, w, h, r, theme, accentBorder) {
    ctx.save();
    if (theme.shadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.32)';
      ctx.shadowBlur = 22;
      ctx.shadowOffsetY = 8;
    }
    roundRect(ctx, x, y, w, h, r);
    if (theme.cardBg && !theme.cardBg.endsWith(', 0.0)')) {
      ctx.fillStyle = theme.cardBg;
      ctx.fill();
    }
    ctx.restore();

    if (theme.cardBorder && !theme.cardBorder.endsWith(', 0.0)')) {
      ctx.save();
      roundRect(ctx, x, y, w, h, r);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = accentBorder || theme.cardBorder;
      ctx.stroke();
      ctx.restore();
    }
  }

  function buildMetricItems(track, sample, state) {
    const G = global.GPXEngine;
    const items = [];
    const u = state.unitSystem;
    const f = state.fields;

    if (f.distance) {
      const d = G.formatDistance(sample.dist, u);
      items.push({ key: 'distance', label: 'JARAK', value: d.value, unit: d.unit });
    }
    if (f.pace && track.hasTime) {
      const p = G.formatPace(sample.paceSecPerKm, u);
      items.push({ key: 'pace', label: 'PACE', value: p.value, unit: p.unit });
    }
    if (f.speed && track.hasTime) {
      const s = G.formatSpeed(sample.speedMps, u);
      items.push({ key: 'speed', label: 'KECEPATAN', value: s.value, unit: s.unit });
    }
    if (f.elevation && track.hasEle) {
      const e = G.formatElevation(sample.smoothEle, u);
      items.push({ key: 'elevation', label: 'ELEVASI', value: e.value, unit: e.unit });
    }
    if (f.eleGain && track.hasEle) {
      // Progressive gain estimate up to current index
      const gainSoFar = computeProgressiveGain(track, sample.index);
      const eg = G.formatElevation(gainSoFar, u);
      items.push({ key: 'eleGain', label: 'TANJAKAN', value: `+${eg.value}`, unit: eg.unit });
    }
    if (f.duration && track.hasTime) {
      items.push({
        key: 'duration',
        label: 'DURASI',
        value: G.formatDuration(sample.elapsedSec),
        unit: '',
      });
    }
    if (f.grade && track.hasEle) {
      const g = Math.round(sample.grade || 0);
      items.push({
        key: 'grade',
        label: 'KEMIRINGAN',
        value: `${g > 0 ? '+' : ''}${g}`,
        unit: '%',
      });
    }
    if (f.hr && track.hasHr && sample.hr != null) {
      items.push({
        key: 'hr',
        label: 'DETAK JANTUNG',
        value: Math.round(sample.hr).toString(),
        unit: 'bpm',
        accent: '#FB7185',
      });
    }
    if (f.cad && track.hasCad && sample.cad != null) {
      items.push({
        key: 'cad',
        label: 'KADENS',
        value: Math.round(sample.cad).toString(),
        unit: 'spm',
      });
    }
    if (f.clock && track.hasTime && sample.time) {
      items.push({
        key: 'clock',
        label: 'WAKTU',
        value: G.formatClockTime(sample.time),
        unit: '',
      });
    }

    return items;
  }

  function computeProgressiveGain(track, uptoIdx) {
    if (!track || !track.hasEle || uptoIdx <= 0) return 0;
    const pts = track.points;
    let gain = 0;
    let ref = pts[0].smoothEle;
    const thresh = 2.0;
    const end = Math.min(uptoIdx, pts.length - 1);
    for (let i = 1; i <= end; i++) {
      const diff = pts[i].smoothEle - ref;
      if (diff >= thresh) {
        gain += diff;
        ref = pts[i].smoothEle;
      } else if (diff <= -thresh) {
        ref = pts[i].smoothEle;
      }
    }
    return Math.round(gain);
  }

  /**
   * Draws all enabled HUD widgets onto `ctx` sized `width x height`
   */
  function drawHUD(ctx, width, height, track, sample, progressDist, timelineNorm, state) {
    if (!ctx || !track || !sample) return;
    const theme = THEMES[state.hudTheme] || THEMES.darkGlass;
    const accent = state.routeColor || '#FC4C02';
    const isPortrait = height > width * 1.1;
    const scale = Math.max(0.62, Math.min(1.55, Math.min(width, height) / (isPortrait ? 720 : 720)));
    const pad = Math.round((isPortrait ? 24 : 30) * scale);

    ctx.save();
    // Subtle top & bottom gradient scrims for readability over bright satellite maps
    if (state.showScrim !== false) {
      const topG = ctx.createLinearGradient(0, 0, 0, height * 0.22);
      topG.addColorStop(0, 'rgba(0,0,0,0.42)');
      topG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = topG;
      ctx.fillRect(0, 0, width, height * 0.22);

      const botG = ctx.createLinearGradient(0, height * 0.72, 0, height);
      botG.addColorStop(0, 'rgba(0,0,0,0)');
      botG.addColorStop(1, 'rgba(0,0,0,0.52)');
      ctx.fillStyle = botG;
      ctx.fillRect(0, height * 0.72, width, height * 0.28);
    }

    const fontStack = '"Inter", "Space Grotesk", system-ui, -apple-system, sans-serif';
    if (theme.textShadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.8)';
      ctx.shadowBlur = 12 * scale;
    }

    // 1. TOP-LEFT: Activity Title Card
    if (state.fields.title) {
      const titleText = (state.customTitle || track.name || 'My Trail').trim();
      const subParts = [];
      if (state.customSubtitle && state.customSubtitle.trim()) {
        subParts.push(state.customSubtitle.trim());
      } else {
        if (track.dateLabel) subParts.push(track.dateLabel);
        const typeMap = {
          running: 'Lari',
          trail: 'Trail Run',
          cycling: 'Bersepeda',
          hiking: 'Pendakian',
          walking: 'Jalan Kaki',
        };
        subParts.push(typeMap[(track.activityType || '').toLowerCase()] || track.activityType || 'Aktivitas');
      }
      const subText = subParts.join(' • ');

      ctx.font = `800 ${Math.round(21 * scale)}px ${fontStack}`;
      const tw = ctx.measureText(titleText).width;
      ctx.font = `500 ${Math.round(12 * scale)}px ${fontStack}`;
      const sw = ctx.measureText(subText).width;

      const cardW = Math.min(width - pad * 2 - (state.fields.watermark ? 150 * scale : 0), Math.max(tw, sw) + 52 * scale);
      const cardH = Math.round(62 * scale);

      drawRoundedCard(
        ctx,
        pad,
        pad,
        cardW,
        cardH,
        14 * scale,
        theme,
        theme.id === 'stravaNeon' ? hexToRgba(accent, 0.55) : null
      );

      // Vertical accent bar
      ctx.fillStyle = accent;
      roundRect(ctx, pad + 12 * scale, pad + 13 * scale, 4.5 * scale, cardH - 26 * scale, 3 * scale);
      ctx.fill();

      // Title text
      ctx.fillStyle = theme.textPrimary;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.font = `800 ${Math.round(20 * scale)}px ${fontStack}`;
      const maxTextW = cardW - 38 * scale;
      ctx.fillText(truncateText(ctx, titleText, maxTextW), pad + 26 * scale, pad + 12 * scale);

      // Subtitle
      ctx.fillStyle = theme.textSecondary;
      ctx.font = `600 ${Math.round(11.5 * scale)}px ${fontStack}`;
      ctx.fillText(truncateText(ctx, subText, maxTextW), pad + 26 * scale, pad + 37 * scale);
    }

    // 2. TOP-RIGHT: Brand Watermark ("My Trail - By RHD")
    if (state.fields.watermark) {
      const brandMain = 'MY TRAIL';
      const brandSub = 'BY RHD';
      ctx.font = `900 ${Math.round(13 * scale)}px ${fontStack}`;
      const bw1 = ctx.measureText(brandMain).width;
      ctx.font = `700 ${Math.round(9.5 * scale)}px ${fontStack}`;
      const bw2 = ctx.measureText(brandSub).width;
      const pillW = Math.round(Math.max(bw1 + bw2 + 44 * scale, 128 * scale));
      const pillH = Math.round(32 * scale);
      const px = width - pad - pillW;
      const py = pad;

      drawRoundedCard(ctx, px, py, pillW, pillH, 999, theme, theme.id === 'stravaNeon' ? hexToRgba(accent, 0.6) : null);

      // Tiny mountain icon dot
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(px + 15 * scale, py + pillH / 2, 4.5 * scale, 0, Math.PI * 2);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = theme.textPrimary;
      ctx.font = `900 ${Math.round(11.5 * scale)}px ${fontStack}`;
      ctx.fillText(brandMain, px + 26 * scale, py + pillH / 2 + 0.5);

      ctx.fillStyle = accent;
      ctx.font = `800 ${Math.round(9.5 * scale)}px ${fontStack}`;
      ctx.fillText(brandSub, px + 26 * scale + bw1 + 2 * scale, py + pillH / 2 + 0.5);
    }

    // 3. BOTTOM AREA: Telemetry Stats Panel + Elevation Chart + Progress Bar
    const metrics = buildMetricItems(track, sample, state);
    const showChart = Boolean(state.fields.elevChart && track.hasEle);
    const showBar = Boolean(state.fields.progressBar);
    const barH = showBar ? Math.round(5 * scale) : 0;
    const bottomAnchorY = height - pad;

    let cursorBottom = bottomAnchorY;

    if (showBar) {
      const barW = width - pad * 2;
      const barY = cursorBottom - barH;
      roundRect(ctx, pad, barY, barW, barH, barH / 2);
      ctx.fillStyle = theme.trackBg;
      ctx.fill();

      const fillW = Math.max(barH, barW * Math.max(0, Math.min(1, progressDist)));
      roundRect(ctx, pad, barY, fillW, barH, barH / 2);
      ctx.fillStyle = accent;
      ctx.fill();

      cursorBottom = barY - Math.round(12 * scale);
    }

    // Determine layout for stats + elevation chart
    const availW = width - pad * 2;

    if (isPortrait) {
      // Stacked clean Reels/TikTok 9:16 layout
      if (showChart) {
        const chH = Math.round(82 * scale);
        const chY = cursorBottom - chH;
        drawElevationChart(ctx, pad, chY, availW, chH, track, sample, progressDist, theme, accent, scale, fontStack, state.unitSystem);
        cursorBottom = chY - Math.round(12 * scale);
      }
      if (metrics.length > 0) {
        const cols = metrics.length <= 2 ? metrics.length : metrics.length <= 4 ? 2 : 3;
        const rows = Math.ceil(metrics.length / cols);
        const cellH = Math.round(56 * scale);
        const cardH = rows * cellH + Math.round(18 * scale);
        const cardY = cursorBottom - cardH;
        drawMetricGridCard(ctx, pad, cardY, availW, cardH, metrics, cols, theme, accent, scale, fontStack);
      }
    } else {
      // Landscape 16:9 / wide layout — Stats on left, Elevation chart on right!
      const hasBoth = metrics.length > 0 && showChart && availW > 540 * scale;
      const chartW = hasBoth ? Math.round(Math.min(310 * scale, availW * 0.34)) : availW;
      const gap = hasBoth ? Math.round(14 * scale) : 0;
      const statsW = hasBoth ? availW - chartW - gap : availW;

      const cardH = Math.round(
        metrics.length > 5 ? 118 * scale : 86 * scale
      );
      const cardY = cursorBottom - cardH;

      if (metrics.length > 0) {
        const cols =
          metrics.length <= 5
            ? metrics.length
            : Math.ceil(metrics.length / 2);
        drawMetricGridCard(ctx, pad, cardY, statsW, cardH, metrics, cols, theme, accent, scale, fontStack);
      }

      if (showChart) {
        const chX = hasBoth ? pad + statsW + gap : pad;
        const chY = hasBoth ? cardY : cursorBottom - Math.round(86 * scale);
        const chH = hasBoth ? cardH : Math.round(86 * scale);
        drawElevationChart(ctx, chX, chY, chartW, chH, track, sample, progressDist, theme, accent, scale, fontStack, state.unitSystem);
      }
    }

    // 4. OUTRO FINISH SUMMARY BADGE (last 8% of timeline)
    if (state.showOutroSummary !== false && timelineNorm >= 0.92 && state.isAnimatingOrExporting) {
      const alpha = Math.max(0, Math.min(1, (timelineNorm - 0.92) / 0.05));
      drawOutroBanner(ctx, width, height, track, state, theme, accent, scale, fontStack, alpha);
    }

    ctx.restore();
  }

  function drawMetricGridCard(ctx, x, y, w, h, metrics, cols, theme, accent, scale, fontStack) {
    drawRoundedCard(
      ctx,
      x,
      y,
      w,
      h,
      16 * scale,
      theme,
      theme.id === 'stravaNeon' ? hexToRgba(accent, 0.55) : null
    );

    const rows = Math.ceil(metrics.length / cols);
    const padX = Math.round(16 * scale);
    const padY = Math.round(11 * scale);
    const cellW = (w - padX * 2) / cols;
    const cellH = (h - padY * 2) / rows;

    metrics.forEach((m, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = x + padX + col * cellW;
      const cy = y + padY + row * cellH;

      // Subtle vertical divider
      if (col > 0 && theme.cardBorder && !theme.cardBorder.endsWith(', 0.0)')) {
        ctx.save();
        ctx.strokeStyle = theme.cardBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx, cy + 6 * scale);
        ctx.lineTo(cx, cy + cellH - 6 * scale);
        ctx.stroke();
        ctx.restore();
      }

      const innerX = cx + Math.round(10 * scale);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';

      // Label
      ctx.fillStyle = theme.textSecondary;
      ctx.font = `700 ${Math.round((rows > 1 ? 9.5 : 10.5) * scale)}px ${fontStack}`;
      ctx.fillText(m.label, innerX, cy + Math.round((rows > 1 ? 5 : 10) * scale));

      // Value
      const valFontPx = Math.round((rows > 1 ? 20 : 27) * scale);
      ctx.font = `800 ${valFontPx}px ${fontStack}`;
      ctx.fillStyle = m.accent || theme.textPrimary;
      const valY = cy + Math.round((rows > 1 ? 20 : 28) * scale);
      ctx.fillText(m.value, innerX, valY);

      if (m.unit) {
        const vw = ctx.measureText(m.value).width;
        ctx.font = `700 ${Math.round((rows > 1 ? 10.5 : 12.5) * scale)}px ${fontStack}`;
        ctx.fillStyle = m.accent || accent;
        ctx.fillText(m.unit, innerX + vw + 4 * scale, valY + Math.round((rows > 1 ? 6 : 10) * scale));
      }
    });
  }

  function drawElevationChart(ctx, x, y, w, h, track, sample, progressDist, theme, accent, scale, fontStack, unitSystem) {
    drawRoundedCard(
      ctx,
      x,
      y,
      w,
      h,
      16 * scale,
      theme,
      theme.id === 'stravaNeon' ? hexToRgba(accent, 0.55) : null
    );

    const padX = Math.round(14 * scale);
    const padTop = Math.round(24 * scale);
    const padBot = Math.round(10 * scale);
    const plotX = x + padX;
    const plotY = y + padTop;
    const plotW = w - padX * 2;
    const plotH = h - padTop - padBot;

    const G = global.GPXEngine;
    const minE = track.stats.minEle;
    const maxE = track.stats.maxEle;
    const spanE = Math.max(10, maxE - minE);

    // Header label
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = theme.textSecondary;
    ctx.font = `700 ${Math.round(9.5 * scale)}px ${fontStack}`;
    ctx.fillText('PROFIL ELEVASI', plotX, y + Math.round(8 * scale));

    ctx.textAlign = 'right';
    const maxFmt = G.formatElevation(maxE, unitSystem);
    ctx.fillStyle = theme.textSecondary;
    ctx.fillText(`Maks ${maxFmt.value} ${maxFmt.unit}`, x + w - padX, y + Math.round(8 * scale));

    const pts = track.points;
    const step = Math.max(1, Math.floor(pts.length / 90));
    const sampledPts = [];
    for (let i = 0; i < pts.length; i += step) sampledPts.push(pts[i]);
    if (sampledPts[sampledPts.length - 1] !== pts[pts.length - 1]) sampledPts.push(pts[pts.length - 1]);

    function ptXY(p) {
      return {
        px: plotX + p.progress * plotW,
        py: plotY + plotH - ((p.smoothEle - minE) / spanE) * plotH,
      };
    }

    // Background full profile curve
    ctx.beginPath();
    sampledPts.forEach((p, idx) => {
      const { px, py } = ptXY(p);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = theme.trackBg;
    ctx.lineWidth = 2 * scale;
    ctx.stroke();

    // Completed filled area clipped by progressDist
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotX, plotY - 6 * scale, plotW * progressDist + 1, plotH + 10 * scale);
    ctx.clip();

    ctx.beginPath();
    const first = ptXY(sampledPts[0]);
    ctx.moveTo(first.px, plotY + plotH);
    ctx.lineTo(first.px, first.py);
    for (let i = 1; i < sampledPts.length; i++) {
      const { px, py } = ptXY(sampledPts[i]);
      ctx.lineTo(px, py);
    }
    const last = ptXY(sampledPts[sampledPts.length - 1]);
    ctx.lineTo(last.px, plotY + plotH);
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, plotY, 0, plotY + plotH);
    grad.addColorStop(0, hexToRgba(accent, 0.55));
    grad.addColorStop(1, hexToRgba(accent, 0.04));
    ctx.fillStyle = grad;
    ctx.fill();

    // Active line
    ctx.beginPath();
    sampledPts.forEach((p, idx) => {
      const { px, py } = ptXY(p);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.6 * scale;
    ctx.stroke();
    ctx.restore();

    // Moving cursor dot
    const dotX = plotX + progressDist * plotW;
    const dotY = plotY + plotH - ((sample.smoothEle - minE) / spanE) * plotH;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 6.5 * scale, 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(accent, 0.35);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(dotX, dotY, 3.8 * scale, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.6 * scale;
    ctx.strokeStyle = accent;
    ctx.stroke();
  }

  function drawOutroBanner(ctx, width, height, track, state, theme, accent, scale, fontStack, alpha) {
    const G = global.GPXEngine;
    ctx.save();
    ctx.globalAlpha = alpha;

    const bw = Math.min(width * 0.84, 380 * scale);
    const bh = Math.round(92 * scale);
    const bx = (width - bw) / 2;
    const by = Math.round(height * 0.14);

    drawRoundedCard(ctx, bx, by, bw, bh, 18 * scale, theme, hexToRgba(accent, 0.65));

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = accent;
    ctx.font = `800 ${Math.round(10.5 * scale)}px ${fontStack}`;
    ctx.fillText('FINISH • RINGKASAN RUTE', bx + bw / 2, by + 13 * scale);

    const d = G.formatDistance(track.stats.totalDistance, state.unitSystem);
    const eg = G.formatElevation(track.stats.eleGain, state.unitSystem);
    const dur = G.formatDuration(track.stats.totalDurationSec);

    const summary = track.hasEle
      ? `${d.value} ${d.unit}  •  +${eg.value} ${eg.unit}  •  ${dur}`
      : `${d.value} ${d.unit}  •  ${dur}`;

    ctx.fillStyle = theme.textPrimary;
    ctx.font = `800 ${Math.round(20 * scale)}px ${fontStack}`;
    ctx.fillText(summary, bx + bw / 2, by + 35 * scale);

    ctx.fillStyle = theme.textSecondary;
    ctx.font = `600 ${Math.round(11 * scale)}px ${fontStack}`;
    ctx.fillText('Dibuat dengan My Trail - By RHD', bx + bw / 2, by + 64 * scale);

    ctx.restore();
  }

  function truncateText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let t = text;
    while (t.length > 3 && ctx.measureText(t + '…').width > maxW) {
      t = t.slice(0, -1);
    }
    return t + '…';
  }

  global.HUDRenderer = {
    drawHUD,
    THEMES: Object.values(THEMES),
  };
})(window);
