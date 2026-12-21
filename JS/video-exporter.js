/**
 * My Trail - By RHD
 * Client-Side Video Exporter (MediaRecorder + HiDPI Composite Canvas)
 * & PNG Snapshot Exporter
 */
(function (global) {
  'use strict';

  function pickBestMimeType(preferredFormat) {
    if (typeof MediaRecorder === 'undefined') {
      return { mimeType: '', ext: 'webm', label: 'Tidak didukung' };
    }

    const mp4Candidates = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=avc1',
      'video/mp4',
    ];
    const webmCandidates = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];

    const list =
      preferredFormat === 'mp4'
        ? mp4Candidates.concat(webmCandidates)
        : webmCandidates.concat(mp4Candidates);

    for (const mime of list) {
      try {
        if (MediaRecorder.isTypeSupported(mime)) {
          const isMp4 = mime.startsWith('video/mp4');
          return {
            mimeType: mime,
            ext: isMp4 ? 'mp4' : 'webm',
            label: isMp4 ? 'MP4 (H.264)' : mime.includes('vp9') ? 'WebM (VP9 HD)' : 'WebM',
          };
        }
      } catch (e) {
        // continue
      }
    }
    return { mimeType: '', ext: 'webm', label: 'WebM' };
  }

  function getExportDimensions(aspectKey, resolutionKey, stageRect) {
    const isFull = aspectKey === 'full';
    const shortSide = resolutionKey === '1080p' ? 1080 : resolutionKey === '4k' ? 2160 : 720;

    if (aspectKey === '9:16') {
      return { width: shortSide, height: Math.round((shortSide * 16) / 9) };
    }
    if (aspectKey === '1:1') {
      return { width: shortSide, height: shortSide };
    }
    if (aspectKey === '16:9') {
      return { width: Math.round((shortSide * 16) / 9), height: shortSide };
    }
    // full: match live container aspect ratio
    if (isFull && stageRect && stageRect.width > 0 && stageRect.height > 0) {
      const ratio = stageRect.width / stageRect.height;
      let w, h;
      if (ratio >= 1) {
        h = shortSide;
        w = Math.round(h * ratio);
      } else {
        w = shortSide;
        h = Math.round(w / ratio);
      }
      // Make even dimensions for codecs
      return { width: w - (w % 2), height: h - (h % 2) };
    }
    return { width: 1280, height: 720 };
  }

  /**
   * Draw source canvas into target canvas with "object-fit: cover" cropping (never stretches!)
   */
  function drawCover(ctx, srcCanvas, dstW, dstH) {
    const srcW = srcCanvas.width;
    const srcH = srcCanvas.height;
    if (!srcW || !srcH) return;

    const srcRatio = srcW / srcH;
    const dstRatio = dstW / dstH;
    let sx = 0,
      sy = 0,
      sw = srcW,
      sh = srcH;

    if (srcRatio > dstRatio) {
      sw = srcH * dstRatio;
      sx = (srcW - sw) / 2;
    } else if (srcRatio < dstRatio) {
      sh = srcW / dstRatio;
      sy = (srcH - sh) / 2;
    }

    ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, dstW, dstH);
  }

  function sanitizeFilename(name) {
    return (name || 'my-trail')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'my-trail';
  }

  class VideoExporter {
    constructor() {
      this.isRecording = false;
      this.cancelled = false;
      this.recorder = null;
      this.chunks = [];
    }

    getBestFormatInfo(preferredFormat) {
      return pickBestMimeType(preferredFormat);
    }

    checkCanvasExportable(mapCanvas) {
      try {
        const test = document.createElement('canvas');
        test.width = 4;
        test.height = 4;
        const tctx = test.getContext('2d');
        tctx.drawImage(mapCanvas, 0, 0, 4, 4);
        test.toDataURL('image/png');
        return true;
      } catch (e) {
        return false;
      }
    }

    exportSnapshotPNG(mapEngine, track, sample, progressDist, timelineNorm, state, stageRect) {
      const mapCanvas = mapEngine.getCanvas();
      if (!mapCanvas) throw new Error('Kanvas peta belum siap.');
      if (!this.checkCanvasExportable(mapCanvas)) {
        throw new Error(
          'Peta saat ini memblokir ekspor gambar (CORS). Silakan ganti gaya peta ke "Satelit 3D (Esri)", "Topografi (Esri)", atau "Carto".'
        );
      }

      const dims = getExportDimensions(state.aspectRatio, '1080p', stageRect);
      const canvas = document.createElement('canvas');
      canvas.width = dims.width;
      canvas.height = dims.height;
      const ctx = canvas.getContext('2d');

      drawCover(ctx, mapCanvas, dims.width, dims.height);
      global.HUDRenderer.drawHUD(
        ctx,
        dims.width,
        dims.height,
        track,
        sample,
        progressDist,
        timelineNorm,
        Object.assign({}, state, { isAnimatingOrExporting: false })
      );

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `my-trail-${sanitizeFilename(state.customTitle || track.name)}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    /**
     * Records a smooth real-time flyover animation from start (0) to finish (1)
     */
    recordFlyover(opts) {
      const {
        mapEngine,
        track,
        state,
        stageRect,
        durationSec,
        fps,
        resolution,
        preferredFormat,
        onProgress,
        onComplete,
        onError,
      } = opts;

      if (this.isRecording) return;

      const mapCanvas = mapEngine.getCanvas();
      if (!mapCanvas) {
        onError(new Error('Kanvas peta belum siap.'));
        return;
      }

      if (!this.checkCanvasExportable(mapCanvas)) {
        onError(
          new Error(
            'Gaya peta saat ini memblokir perekaman video (CORS). Ganti ke "Satelit 3D (Esri)", "Topografi (Esri)", atau "Carto".'
          )
        );
        return;
      }

      if (typeof MediaRecorder === 'undefined') {
        onError(
          new Error('Browser Anda tidak mendukung perekaman video (MediaRecorder). Gunakan Chrome/Edge/Firefox versi terbaru.')
        );
        return;
      }

      const fmt = pickBestMimeType(preferredFormat);
      const dims = getExportDimensions(state.aspectRatio, resolution, stageRect);
      const targetFps = fps || 30;
      const totalDurationMs = Math.max(4, durationSec || 20) * 1000;

      const compCanvas = document.createElement('canvas');
      compCanvas.width = dims.width;
      compCanvas.height = dims.height;
      const compCtx = compCanvas.getContext('2d');

      const stream = compCanvas.captureStream(targetFps);
      const bitrate =
        resolution === '4k'
          ? 18_000_000
          : resolution === '1080p'
          ? 8_000_000
          : 4_500_000;

      const recOptions = { videoBitsPerSecond: bitrate };
      if (fmt.mimeType) recOptions.mimeType = fmt.mimeType;

      let recorder;
      try {
        recorder = new MediaRecorder(stream, recOptions);
      } catch (e) {
        recorder = new MediaRecorder(stream);
      }

      this.isRecording = true;
      this.cancelled = false;
      this.recorder = recorder;
      this.chunks = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
      };

      recorder.onerror = (ev) => {
        this.isRecording = false;
        onError(ev.error || new Error('Terjadi kesalahan saat merekam video.'));
      };

      recorder.onstop = () => {
        const wasCancelled = this.cancelled;
        this.isRecording = false;
        stream.getTracks().forEach((t) => t.stop());

        if (wasCancelled) {
          this.chunks = [];
          return;
        }

        const blob = new Blob(this.chunks, {
          type: fmt.mimeType || 'video/webm',
        });
        this.chunks = [];
        const filename = `my-trail-${sanitizeFilename(state.customTitle || track.name)}-${dims.width}x${dims.height}.${fmt.ext}`;
        onComplete({
          blob,
          url: URL.createObjectURL(blob),
          filename,
          formatLabel: fmt.label,
          sizeMB: (blob.size / (1024 * 1024)).toFixed(1),
          width: dims.width,
          height: dims.height,
        });
      };

      // Timeline helper: map [0..1] video timeline -> route progress [0..1]
      // Includes slight hold at Start (0..0.06) and Finish (0.91..1.0)
      const routeProgressFromTimeline = (tn) => {
        const intro = 0.06;
        const outro = 0.91;
        if (tn <= intro) return 0;
        if (tn >= outro) return 1;
        return (tn - intro) / (outro - intro);
      };

      // Position camera at start & let map settle briefly before starting recording
      const startSample = global.GPXEngine.sampleTrackAt(track, 0, state.animMode);
      mapEngine.updateFrame(0, 0, startSample, true, 0.016, true);

      onProgress({ percent: 0, phase: 'Memuat peta 3D...', remainingSec: durationSec });

      mapEngine.waitForIdle(2400).then(() => {
        if (this.cancelled) {
          this.isRecording = false;
          return;
        }

        // Draw initial frame cleanly
        drawCover(compCtx, mapCanvas, dims.width, dims.height);
        global.HUDRenderer.drawHUD(
          compCtx,
          dims.width,
          dims.height,
          track,
          startSample,
          0,
          0,
          Object.assign({}, state, { isAnimatingOrExporting: true })
        );

        try {
          recorder.start(250);
        } catch (err) {
          this.isRecording = false;
          onError(err);
          return;
        }

        const startTs = performance.now();
        let lastTs = startTs;

        const step = (now) => {
          if (this.cancelled || !this.isRecording) return;

          const elapsed = now - startTs;
          const dtSec = Math.min(0.1, (now - lastTs) / 1000);
          lastTs = now;
          const tn = Math.min(1, elapsed / totalDurationMs);
          const rp = routeProgressFromTimeline(tn);
          const sample = global.GPXEngine.sampleTrackAt(track, rp, state.animMode);

          mapEngine.updateFrame(sample.progressDist, tn, sample, true, dtSec, false);

          // Composite map frame + sharp HUD overlay
          try {
            compCtx.clearRect(0, 0, dims.width, dims.height);
            drawCover(compCtx, mapCanvas, dims.width, dims.height);
            global.HUDRenderer.drawHUD(
              compCtx,
              dims.width,
              dims.height,
              track,
              sample,
              sample.progressDist,
              tn,
              Object.assign({}, state, { isAnimatingOrExporting: true })
            );
          } catch (drawErr) {
            this.cancel();
            onError(new Error('Gagal menggambar frame video (kemungkinan CORS peta).'));
            return;
          }

          const remSec = Math.max(0, Math.ceil((totalDurationMs - elapsed) / 1000));
          onProgress({
            percent: Math.round(tn * 100),
            phase: tn < 0.06 ? 'Intro sinematik...' : tn > 0.91 ? 'Outro ringkasan...' : 'Merekam animasi rute 3D...',
            remainingSec: remSec,
          });

          if (tn < 1) {
            requestAnimationFrame(step);
          } else {
            // Brief tail frame flush so final summary renders clearly
            setTimeout(() => {
              if (recorder.state === 'recording') recorder.stop();
            }, 350);
          }
        };

        requestAnimationFrame(step);
      });
    }

    cancel() {
      this.cancelled = true;
      if (this.recorder && this.recorder.state === 'recording') {
        try {
          this.recorder.stop();
        } catch (e) {
          // ignore
        }
      }
      this.isRecording = false;
    }
  }

  global.VideoExporter = VideoExporter;
})(window);
