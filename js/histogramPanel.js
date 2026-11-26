/**
 * js/histogramPanel.js
 * Obsługa histogramu i binaryzacji (Ćwiczenie 6):
 *  - przyciski operacji i suwak progu w prawym panelu bocznym,
 *  - dolny panel z wykresem pod kanwą (ukryty, gdy nieużywany; otwiera się automatycznie
 *    przy wyborze operacji histogramowej lub ręcznie przyciskiem „Wykres”),
 *  - dwa wykresy obok siebie („Przed” i „Po operacji”) przy rozciąganiu, wyrównywaniu
 *    oraz aktywnym podglądzie korekcji/filtrów z Ćwiczeń 4–5.
 */
window.PaintHistogramPanel = {
  dockOpen: false,
  channel: 'gray',       // 'gray' | 'rgb' | 'r' | 'g' | 'b'
  logScale: false,
  op: null,              // null | 'manual' | 'auto' | 'stretch' | 'equalize'
  manualThreshold: 128,
  autoMethod: 'otsu',    // 'otsu' | 'mean'
  hoverBin: -1,
  hoverTarget: 'before', // 'before' | 'after'
  layoutBefore: null,
  layoutAfter: null,
  docHist: null,
  previewHist: null,
  source: null,
  frame: 0,
  els: {},

  init() {
    this.els = {
      dock: document.getElementById('hist-dock'),
      toggleBtn: document.getElementById('btn-hist-toggle'),
      closeBtn: document.getElementById('btn-hist-close'),
      canvas: document.getElementById('hist-canvas'),
      canvasAfter: document.getElementById('hist-canvas-after'),
      afterCard: document.getElementById('hist-after-card'),
      beforeTitle: document.getElementById('hist-before-title'),
      logBtn: document.getElementById('btn-hist-log'),
      channelBtns: Array.from(document.querySelectorAll('[data-hist-channel]')),
      stats: document.getElementById('hist-stats'),
      statsAfter: document.getElementById('hist-stats-after'),
      hover: document.getElementById('hist-hover'),
      opBtns: Array.from(document.querySelectorAll('[data-hist-op]')),
      controls: document.getElementById('hist-controls'),
      manualBox: document.getElementById('hist-manual-box'),
      threshSlider: document.getElementById('hist-thresh-slider'),
      threshNumber: document.getElementById('hist-thresh-number'),
      autoBox: document.getElementById('hist-auto-box'),
      autoBtns: Array.from(document.querySelectorAll('[data-hist-auto]')),
      autoMeanVal: document.getElementById('hist-auto-mean-val'),
      autoOtsuVal: document.getElementById('hist-auto-otsu-val')
    };
    if (!this.els.canvas || !this.els.dock) return;

    this.els.toggleBtn.addEventListener('click', () => this.setDockOpen(!this.dockOpen));
    this.els.closeBtn.addEventListener('click', () => this.setDockOpen(false));

    this.els.channelBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.channel = btn.dataset.histChannel;
        this.syncButtons();
        this.draw();
      });
    });

    this.els.logBtn.addEventListener('click', () => {
      this.logScale = !this.logScale;
      this.syncButtons();
      this.draw();
    });

    this.els.opBtns.forEach((btn) => {
      btn.addEventListener('click', () => this.selectOp(btn.dataset.histOp));
    });

    this.els.threshSlider.addEventListener('input', () => {
      this.setManualThreshold(parseInt(this.els.threshSlider.value, 10), 'slider');
    });
    this.els.threshNumber.addEventListener('input', () => {
      const v = parseInt(this.els.threshNumber.value, 10);
      if (Number.isFinite(v)) this.setManualThreshold(v, 'number');
    });
    this.els.threshNumber.addEventListener('blur', () => {
      this.els.threshNumber.value = String(this.manualThreshold);
    });

    this.els.autoBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.autoMethod = btn.dataset.histAuto;
        this.syncButtons();
        this.requestRenderOp();
      });
    });

    // Odczyt dokładnej pozycji słupka pod kursorem na obu wykresach
    this.bindHover(this.els.canvas, 'before');
    this.bindHover(this.els.canvasAfter, 'after');

    // Odświeżanie po każdej zmianie dokumentu (także po narzędziach i Ćw. 4–5)
    window.addEventListener('paint:historychange', () => this.refreshFromCanvas());
    window.addEventListener('paint:dimensionschange', () => this.refreshFromCanvas());
    window.addEventListener('paint:previewstate', (e) => this.onPreviewState(e.detail));
    window.addEventListener('resize', () => {
      if (this.dockOpen) this.draw();
    });

    this.syncButtons();
  },

  bindHover(canvas, target) {
    if (!canvas) return;
    canvas.addEventListener('mousemove', (e) => {
      const lay = target === 'after' ? this.layoutAfter : this.layoutBefore;
      if (!lay || !window.PaintHistogramChart) return;
      const rect = canvas.getBoundingClientRect();
      const bin = window.PaintHistogramChart.binFromX(e.clientX - rect.left, lay);
      if (bin !== this.hoverBin || this.hoverTarget !== target) {
        this.hoverBin = bin;
        this.hoverTarget = target;
        this.updateHoverText();
        this.draw();
      }
    });
    canvas.addEventListener('mouseleave', () => {
      if (this.hoverBin !== -1) {
        this.hoverBin = -1;
        this.updateHoverText();
        this.draw();
      }
    });
  },

  setDockOpen(open) {
    this.dockOpen = !!open;
    this.els.dock.hidden = !this.dockOpen;
    this.syncButtons();
    if (this.dockOpen) {
      if (!this.docHist) this.refreshFromCanvas();
      else this.draw();
    }
  },

  // ───────────────────────── odczyt dokumentu i sesja ─────────────────────────

  refreshFromCanvas() {
    if (!window.PaintCanvas || !window.PaintCanvas.mainCtx) return;
    const { mainCanvas, mainCtx } = window.PaintCanvas;
    const img = mainCtx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
    this.docHist = window.PaintHistogramOps.computeHistograms(img);
    if (this.dockOpen) this.draw();
  },

  onPreviewState(detail) {
    const own = detail.active && detail.owner === 'histogram';
    if (!own && this.op) this.resetOp();

    // Drugi wykres („Po operacji”) pokazujemy dla rozciągania, wyrównywania i podglądów z Ćw. 4–5.
    // Dla binaryzacji (0/255) nie ma sensu rysować osobnego histogramu dwusłupkowego.
    const useful = detail.active && this.op !== 'manual' && this.op !== 'auto';
    if (useful && window.PaintCompareView && window.PaintCompareView.previewImage) {
      this.previewHist = window.PaintHistogramOps.computeHistograms(window.PaintCompareView.previewImage);
    } else {
      this.previewHist = null;
    }
    if (this.dockOpen) this.draw();
  },

  selectOp(opId) {
    if (this.op === opId) {
      window.PaintCompareView.cancel();
      return;
    }
    const { mainCanvas, mainCtx } = window.PaintCanvas;
    this.source = mainCtx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
    this.docHist = window.PaintHistogramOps.computeHistograms(this.source);
    this.op = opId;
    this.channel = 'gray'; // progi i normalizacja dotyczą jasności

    if (opId === 'manual') {
      this.els.threshSlider.value = String(this.manualThreshold);
      this.els.threshNumber.value = String(this.manualThreshold);
    }

    if (!this.dockOpen) this.setDockOpen(true);
    this.showControls();
    this.renderOp();
  },

  setManualThreshold(raw, from) {
    if (this.op !== 'manual') return;
    this.manualThreshold = Math.max(0, Math.min(255, Math.round(raw)));
    if (from !== 'slider') this.els.threshSlider.value = String(this.manualThreshold);
    if (from !== 'number') this.els.threshNumber.value = String(this.manualThreshold);
    this.requestRenderOp();
  },

  requestRenderOp() {
    if (this.frame) window.cancelAnimationFrame(this.frame);
    this.frame = window.requestAnimationFrame(() => {
      this.frame = 0;
      this.renderOp();
    });
  },

  renderOp() {
    if (!this.op || !this.source) return;
    const Ops = window.PaintHistogramOps;
    let image;
    let label;

    if (this.op === 'manual') {
      image = Ops.threshold(this.source, this.manualThreshold);
      label = `Progowanie (T = ${this.manualThreshold})`;
    } else if (this.op === 'auto') {
      const tMean = Ops.meanThreshold(this.docHist.gray, this.docHist.total);
      const tOtsu = Ops.otsuThreshold(this.docHist.gray, this.docHist.total);
      this.els.autoMeanVal.textContent = String(tMean);
      this.els.autoOtsuVal.textContent = String(tOtsu);
      const t = this.autoMethod === 'mean' ? tMean : tOtsu;
      image = Ops.threshold(this.source, t);
      label = this.autoMethod === 'mean' ? `Próg średniej (T = ${t})` : `Próg Otsu (T = ${t})`;
    } else if (this.op === 'stretch') {
      image = Ops.stretchHistogram(this.source);
      label = 'Rozciąganie histogramu';
    } else if (this.op === 'equalize') {
      image = Ops.equalizeHistogram(this.source);
      label = 'Wyrównywanie histogramu';
    }

    if (image) {
      window.PaintCompareView.showImage(image, label, this.source, 'histogram');
    }
  },

  resetOp() {
    if (this.frame) {
      window.cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    this.op = null;
    this.source = null;
    this.els.controls.hidden = true;
    this.syncButtons();
  },

  // ───────────────────────── rysowanie wykresów i statystyk ─────────────────────────

  showControls() {
    const hasControls = this.op === 'manual' || this.op === 'auto';
    this.els.controls.hidden = !hasControls;
    this.els.manualBox.hidden = this.op !== 'manual';
    this.els.autoBox.hidden = this.op !== 'auto';
    this.syncButtons();
  },

  syncButtons() {
    this.els.toggleBtn.classList.toggle('active', this.dockOpen);
    this.els.toggleBtn.setAttribute('aria-pressed', String(this.dockOpen));
    this.els.channelBtns.forEach((btn) => {
      const active = btn.dataset.histChannel === this.channel;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    this.els.logBtn.classList.toggle('active', this.logScale);
    this.els.logBtn.setAttribute('aria-pressed', String(this.logScale));
    this.els.opBtns.forEach((btn) => {
      const active = btn.dataset.histOp === this.op;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    this.els.autoBtns.forEach((btn) => {
      const active = btn.dataset.histAuto === this.autoMethod;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  },

  buildSeries(histData, isAfter) {
    const C = window.PaintHistogramChart.COLORS;
    if (this.channel === 'rgb') {
      return [
        { hist: histData.r, color: C.r },
        { hist: histData.g, color: C.g },
        { hist: histData.b, color: C.b }
      ];
    }
    const colorMap = { gray: isAfter ? C.preview : C.gray, r: C.r, g: C.g, b: C.b };
    return [{ hist: histData[this.channel], color: colorMap[this.channel] }];
  },

  draw() {
    if (!this.dockOpen || !this.docHist || !window.PaintHistogramChart) return;
    const Chart = window.PaintHistogramChart;
    const C = Chart.COLORS;
    const showAfter = !!this.previewHist;

    this.els.afterCard.hidden = !showAfter;
    this.els.beforeTitle.textContent = showAfter ? 'Przed' : 'Histogram';

    const markers = [];
    if (this.op === 'manual') {
      markers.push({ value: this.manualThreshold, color: C.preview, label: `T = ${this.manualThreshold}` });
    } else if (this.op === 'auto') {
      const tMean = window.PaintHistogramOps.meanThreshold(this.docHist.gray, this.docHist.total);
      const tOtsu = window.PaintHistogramOps.otsuThreshold(this.docHist.gray, this.docHist.total);
      markers.push({ value: tMean, color: '#38bdf8', label: `Śr = ${tMean}` });
      markers.push({ value: tOtsu, color: C.preview, label: `Otsu = ${tOtsu}` });
    }

    const xLabel = this.channel === 'gray' ? 'jasność (0–255)' : `kanał ${this.channel.toUpperCase()} (0–255)`;

    this.layoutBefore = Chart.render(this.els.canvas, {
      series: this.buildSeries(this.docHist, false),
      logScale: this.logScale,
      additive: this.channel === 'rgb',
      markers,
      highlight: this.hoverBin,
      xLabel
    });

    if (showAfter) {
      this.layoutAfter = Chart.render(this.els.canvasAfter, {
        series: this.buildSeries(this.previewHist, true),
        logScale: this.logScale,
        additive: this.channel === 'rgb',
        markers: [],
        highlight: this.hoverBin,
        xLabel
      });
    } else {
      this.layoutAfter = null;
    }

    this.updateStatsText();
    this.updateHoverText();
  },

  updateStatsText() {
    if (!this.docHist) return;
    const Ops = window.PaintHistogramOps;
    const key = this.channel === 'rgb' ? 'gray' : this.channel;
    const s = Ops.stats(this.docHist[key], this.docHist.total);
    this.els.stats.textContent = `Min ${s.min} · Max ${s.max} · Śr ${s.mean.toFixed(1)}`;

    if (this.previewHist) {
      const ps = Ops.stats(this.previewHist[key], this.previewHist.total);
      this.els.statsAfter.textContent = `Min ${ps.min} · Max ${ps.max} · Śr ${ps.mean.toFixed(1)}`;
    } else {
      this.els.statsAfter.textContent = '';
    }
  },

  updateHoverText() {
    if (this.hoverBin < 0 || !this.docHist) {
      this.els.hover.textContent = '';
      return;
    }
    const v = this.hoverBin;
    const data = this.hoverTarget === 'after' && this.previewHist ? this.previewHist : this.docHist;
    const total = data.total || 1;
    const prefix = this.previewHist ? (this.hoverTarget === 'after' ? 'Po · ' : 'Przed · ') : '';

    if (this.channel === 'rgb') {
      this.els.hover.textContent = `${prefix}${v}: R ${data.r[v]} · G ${data.g[v]} · B ${data.b[v]}`;
    } else {
      const count = data[this.channel][v];
      const pct = ((count / total) * 100).toFixed(1);
      this.els.hover.textContent = `${prefix}${v}: ${window.PaintHistogramChart.formatCount(count)} px (${pct}%)`;
    }
  }
};
