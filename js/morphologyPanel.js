/**
 * js/morphologyPanel.js
 * Panel operatorów morfologicznych (Ćwiczenie 9):
 *  - sekcja „Morfologia” w prawym panelu bocznym (binaryzacja Otsu/ręczna z odwróceniem,
 *    wybór elementu strukturalnego 3×3 / 5×5 z siatką 0/1 i zaznaczonym środkiem,
 *    wybór operatora, liczba iteracji 1–10 oraz przyciski Zastosuj / Anuluj / Resetuj),
 *  - dolny panel podglądu #morph-dock (obok siebie: Obraz wejściowy binarny oraz Wynik)
 *    wraz ze statystyką białych pikseli obu obrazów,
 *  - podgląd na żywo wyniku na warstwie overlay (PaintCompareView, owner: 'morphology').
 *
 * SYNCHRONIZACJA Z KANWĄ (zmiany historii spoza panelu: Ctrl+Z / Ctrl+Y / rysowanie / wczytanie pliku):
 *  - nowy dokument (historia wyczyszczona) albo zmiana rozmiaru → kanwa staje się nowym źródłem (pkt 1),
 *  - kanwa identyczna z oryginalnym źródłem → odtworzenie obrazu binarnego z pkt 1,
 *  - kanwa już binarna (albo panel pracuje na obrazie binarnym) → kanwa staje się wejściem BEZ
 *    ponownego progowania z odwróceniem; obraz z pkt 1 (cel „Resetuj”) pozostaje bez zmian,
 *  - inna treść niebinarna → nowe źródło (pkt 1).
 *
 * Miniatury w doku są skalowane metodą najbliższego sąsiada — przy dużych obrazach mogą gubić
 * 1-pikselowe linie (np. kontur gradientu); statystyki i podgląd na kanwie mają pełną rozdzielczość.
 */
window.PaintMorphologyPanel = {
  OPS: {
    erode: 'Erozja',
    dilate: 'Dylatacja',
    open: 'Otwarcie',
    close: 'Zamknięcie',
    gradient: 'Gradient'
  },

  openDock: false,
  op: null,                 // null | 'erode' | 'dilate' | 'open' | 'close' | 'gradient'
  threshMode: 'otsu',       // 'otsu' | 'manual'
  manualThreshold: 128,
  otsuValue: 128,
  otsuUniform: false,       // obraz jednolity: Otsu nieokreślony, używamy T = 128
  invert: false,

  seId: 'square3',          // 'square3' | 'cross3' | 'square5' | 'custom3' | 'custom5'
  seSize: 3,
  seGrid: [1, 1, 1, 1, 1, 1, 1, 1, 1],
  custom3: [0, 1, 0, 1, 1, 1, 0, 1, 0],
  custom5: new Array(25).fill(1),
  seEmpty: false,           // element bez jedynek — operacja zablokowana
  iterations: 1,

  width: 0,
  height: 0,
  sourceImage: null,        // oryginalny dokument z mainCanvas (do historii i ponownej binaryzacji)
  baseMask: null,           // obraz binarny z punktu 1 (cel przycisku „Resetuj”)
  inputMask: null,          // aktualny obraz wejściowy morfologii (aktualizowany przez „Zastosuj”)
  resultMask: null,         // wynik bieżącej operacji
  inputModified: false,     // wejście różni się od baseMask (zastosowano kroki)
  pendingInput: false,      // zmieniono binaryzację/odwrócenie i podgląd czeka na Zastosuj
  canvasIsBinary: false,    // kanwa zawiera obraz binarny zapisany/odczytany przez panel
  applying: false,          // blokada odświeżania podczas własnego zapisu na kanwę
  ownCancel: false,         // własne zamknięcie podglądu bez kasowania wybranego operatora
  rafId: 0,
  els: {},

  init() {
    this.els = {
      dock: document.getElementById('morph-dock'),
      dockBtn: document.getElementById('btn-morph-dock'),
      dockClose: document.getElementById('btn-morph-close'),
      dockInfo: document.getElementById('morph-dock-info'),
      canvasIn: document.getElementById('morph-canvas-in'),
      canvasOut: document.getElementById('morph-canvas-out'),
      statsIn: document.getElementById('morph-stats-in'),
      statsOut: document.getElementById('morph-stats-out'),

      controls: document.getElementById('morph-controls'),
      opBtns: Array.from(document.querySelectorAll('[data-morph-op]')),
      threshModeBtns: Array.from(document.querySelectorAll('[data-morph-thresh]')),
      otsuBtn: document.getElementById('btn-morph-otsu'),
      threshSliderBox: document.getElementById('morph-thresh-slider-box'),
      threshSlider: document.getElementById('morph-thresh-slider'),
      threshNum: document.getElementById('morph-thresh-num'),
      invertCheck: document.getElementById('morph-invert'),

      seBtns: Array.from(document.querySelectorAll('[data-morph-se]')),
      seGridEl: document.getElementById('morph-se-grid'),

      iterSlider: document.getElementById('morph-iter-slider'),
      iterNum: document.getElementById('morph-iter-num'),

      applyBtn: document.getElementById('btn-morph-apply'),
      cancelBtn: document.getElementById('btn-morph-cancel'),
      resetBtn: document.getElementById('btn-morph-reset')
    };
    if (!this.els.dock || !this.els.controls) return;

    // Otwieranie / zamykanie dolnego panelu porównawczego
    this.els.dockBtn.addEventListener('click', () => this.toggleDock(!this.openDock));
    this.els.dockClose.addEventListener('click', () => this.toggleDock(false));

    // Wybór operatora morfologicznego
    this.els.opBtns.forEach((btn) => {
      btn.addEventListener('click', () => this.selectOp(btn.dataset.morphOp));
    });

    // Binaryzacja wejścia: Otsu / Ręczny + odwrócenie
    this.els.threshModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.threshMode = btn.dataset.morphThresh;
        this.onBinarizationChanged();
      });
    });

    this.els.threshSlider.addEventListener('input', () => {
      this.manualThreshold = parseInt(this.els.threshSlider.value, 10) || 0;
      this.els.threshNum.value = String(this.manualThreshold);
      this.onBinarizationChanged();
    });
    this.els.threshNum.addEventListener('input', () => {
      const v = parseInt(this.els.threshNum.value, 10);
      if (!Number.isFinite(v)) return;
      this.manualThreshold = Math.max(0, Math.min(255, v));
      this.els.threshSlider.value = String(this.manualThreshold);
      this.onBinarizationChanged();
    });
    // Po zatwierdzeniu pola pokaż faktycznie używaną (przyciętą) wartość
    this.els.threshNum.addEventListener('change', () => {
      this.els.threshNum.value = String(this.manualThreshold);
    });
    this.els.invertCheck.addEventListener('change', () => {
      this.invert = this.els.invertCheck.checked;
      this.onInvertChanged();
    });

    // Element strukturalny
    this.els.seBtns.forEach((btn) => {
      btn.addEventListener('click', () => this.selectSE(btn.dataset.morphSe));
    });

    // Iteracje (1–10)
    this.els.iterSlider.addEventListener('input', () => {
      this.iterations = parseInt(this.els.iterSlider.value, 10) || 1;
      this.els.iterNum.value = String(this.iterations);
      this.scheduleRecompute();
    });
    this.els.iterNum.addEventListener('input', () => {
      const v = parseInt(this.els.iterNum.value, 10);
      if (!Number.isFinite(v)) return;
      this.iterations = Math.max(1, Math.min(10, v));
      this.els.iterSlider.value = String(this.iterations);
      this.scheduleRecompute();
    });
    this.els.iterNum.addEventListener('change', () => {
      this.els.iterNum.value = String(this.iterations);
    });

    // Przyciski Zastosuj / Anuluj / Resetuj (Zastosuj i Anuluj działają też ze wspólnego #preview-bar)
    if (this.els.applyBtn) this.els.applyBtn.addEventListener('click', () => this.applyStep());
    if (this.els.cancelBtn) this.els.cancelBtn.addEventListener('click', () => this.cancelSession());
    this.els.resetBtn.addEventListener('click', () => this.resetToBase());

    // Reakcja na zmiany dokumentu i sesji podglądu
    window.addEventListener('paint:historychange', (e) => {
      if (this.openDock && !this.applying) this.syncFromCanvas(e.detail);
    });
    window.addEventListener('paint:dimensionschange', () => {
      if (this.openDock && !this.applying) this.refreshSourceFromCanvas();
    });
    window.addEventListener('paint:previewstate', (e) => {
      if (this.ownCancel) return;
      const own = e.detail && e.detail.active && e.detail.owner === 'morphology';
      if (!own && (this.op || this.pendingInput)) {
        this.op = null;
        this.pendingInput = false;
        this.resultMask = this.inputMask ? this.inputMask.slice() : null;
        this.syncUI();
        this.drawDock();
      }
    });
    window.addEventListener('resize', () => {
      if (this.openDock) this.drawDock();
    });

    this.renderSEGrid();
    this.syncUI();
  },

  // ───────────────────────── etykiety ─────────────────────────

  seLabel() {
    const M = window.PaintMorphology;
    if (M.ELEMENTS[this.seId]) return M.ELEMENTS[this.seId].label;
    return `Własny ${this.seSize}×${this.seSize}`;
  },

  opLabel() {
    return `${this.OPS[this.op]} (${this.seLabel()}, k=${this.iterations})`;
  },

  thresholdLabel() {
    if (this.threshMode !== 'otsu') return `Ręczny T=${this.manualThreshold}`;
    return this.otsuUniform ? `Otsu: obraz jednolity, T=${this.otsuValue}` : `Otsu T=${this.otsuValue}`;
  },

  // ───────────────────────── otwieranie i stan bazowy ─────────────────────────

  toggleDock(show) {
    this.openDock = !!show;
    this.els.dock.hidden = !this.openDock;
    this.els.controls.hidden = !this.openDock;

    if (this.openDock) {
      // Zamknij dok histogramu, jeśli jest otwarty, aby nie zabierać wysokości kanwie
      const histDock = document.getElementById('hist-dock');
      if (histDock && !histDock.hidden && window.PaintHistogramPanel && window.PaintHistogramPanel.setDockOpen) {
        window.PaintHistogramPanel.setDockOpen(false);
      }
      this.refreshSourceFromCanvas();
    } else {
      this.hidePreview();
      this.op = null;
      this.pendingInput = false;
    }

    this.syncUI();
    if (window.PaintCanvas && window.PaintCanvas.fitToScreen) {
      window.requestAnimationFrame(() => {
        if (this.openDock) this.drawDock();
      });
    }
  },

  /** Traktuje bieżącą zawartość kanwy jako nowe źródło (nowy obraz binarny z punktu 1). */
  refreshSourceFromCanvas() {
    if (!window.PaintCanvas || !window.PaintCanvas.mainCtx) return;
    const { mainCanvas, mainCtx } = window.PaintCanvas;
    const H = window.PaintHistogramOps;
    this.width = mainCanvas.width;
    this.height = mainCanvas.height;
    this.sourceImage = mainCtx.getImageData(0, 0, this.width, this.height);
    this.canvasIsBinary = false;
    this.invert = false;
    this.pendingInput = false;
    if (this.els.invertCheck) this.els.invertCheck.checked = false;

    const hist = H.computeHistograms(this.sourceImage);
    const st = H.stats(hist.gray, hist.total);
    // Obraz jednolity: Otsu zwróciłby T = poziom obrazu, więc czarny obraz stałby się w całości
    // obiektem (Y ≥ T). Używamy wtedy środka skali: czarny → tło, biały → obiekt.
    this.otsuUniform = st.min === st.max;
    this.otsuValue = this.otsuUniform ? 128 : H.otsuThreshold(hist.gray, hist.total);
    if (this.els.otsuBtn) {
      this.els.otsuBtn.textContent = this.otsuUniform ? 'Otsu (jednolity: 128)' : `Otsu (${this.otsuValue})`;
      this.els.otsuBtn.title = this.otsuUniform
        ? 'Obraz jednolity — próg Otsu jest nieokreślony, użyto T = 128'
        : 'Próg wyznaczony metodą Otsu (Ćwiczenie 6)';
    }

    this.rebuildBaseMask();
    this.recompute();
  },

  /**
   * Reakcja na zmianę historii spoza panelu (Ctrl+Z / Ctrl+Y / rysowanie / wczytanie pliku).
   * Nie progujemy ponownie obrazu, który jest już wynikiem morfologii — inaczej zaznaczone
   * „Odwróć” odwracałoby go drugi raz, a „Resetuj” traciłby obraz z punktu 1.
   */
  syncFromCanvas(detail) {
    if (!window.PaintCanvas || !window.PaintCanvas.mainCtx) return;
    const { mainCanvas, mainCtx } = window.PaintCanvas;
    const M = window.PaintMorphology;
    const newDocument = !!detail && !detail.canUndo && !detail.canRedo; // history.reset(): nowy plik / nowy obraz

    if (newDocument || !this.sourceImage || mainCanvas.width !== this.width || mainCanvas.height !== this.height) {
      this.refreshSourceFromCanvas();
      return;
    }

    const img = mainCtx.getImageData(0, 0, this.width, this.height);
    if (M.imagesEqual(img, this.sourceImage)) {
      // Cofnięto do oryginału → odtwórz obraz binarny z punktu 1
      this.canvasIsBinary = false;
      this.rebuildBaseMask();
    } else {
      let mask = M.maskFromBinaryImage(img);
      if (!mask && this.canvasIsBinary) {
        // Rysunek (np. z antyaliasingiem) na obrazie binarnym: progujemy środkiem skali, bez odwracania
        mask = M.toBinaryMask(img, 128, false);
      }
      if (!mask) {
        this.refreshSourceFromCanvas();
        return;
      }
      this.canvasIsBinary = true;
      this.inputMask = mask;
      this.inputModified = !M.masksEqual(mask, this.baseMask);
    }
    this.pendingInput = false;
    this.recompute();
  },

  rebuildBaseMask() {
    if (!this.sourceImage) return;
    const t = this.threshMode === 'otsu' ? this.otsuValue : this.manualThreshold;
    this.baseMask = window.PaintMorphology.toBinaryMask(this.sourceImage, t, this.invert);
    this.inputMask = this.baseMask.slice();
    this.resultMask = this.inputMask.slice();
    this.inputModified = false;
  },

  /**
   * Przełączenie „Odwróć”:
   *  - przed pierwszym „Zastosuj” odwraca obraz z punktu 1,
   *  - po „Zastosuj” odwraca bieżące wejście (zachowując zastosowane operacje morfologiczne)
   *    oraz pokazuje podgląd na kanwie, aby można było zatwierdzić odwrócony obraz.
   */
  onInvertChanged() {
    if (!this.sourceImage) return;
    const M = window.PaintMorphology;
    const t = this.threshMode === 'otsu' ? this.otsuValue : this.manualThreshold;
    this.baseMask = M.toBinaryMask(this.sourceImage, t, this.invert);
    if (this.inputModified && this.inputMask) {
      this.inputMask = M.invertMask(this.inputMask);
    } else {
      this.inputMask = this.baseMask.slice();
    }
    this.pendingInput = true;
    this.syncUI();
    this.scheduleRecompute();
  },

  /** Zmiana progu / trybu: nowy obraz z punktu 1 staje się wejściem. */
  onBinarizationChanged() {
    const hadAppliedSteps = this.inputModified;
    this.rebuildBaseMask();
    this.pendingInput = true;
    this.syncUI();
    this.scheduleRecompute();
    if (hadAppliedSteps && window.PaintUI && window.PaintUI.showToast) {
      window.PaintUI.showToast('Zmieniono próg binaryzacji — wejście wróciło do obrazu z pkt 1 (kliknij „Zastosuj” lub „Resetuj”, aby zaktualizować kanwę).');
    }
  },

  // ───────────────────────── wybór operatora i elementu ─────────────────────────

  selectOp(opId) {
    if (!this.OPS[opId]) return;
    if (this.op === opId) {
      this.cancelOp();
      return;
    }
    if (!this.openDock) {
      this.toggleDock(true);
    }
    if (!this.inputMask) this.refreshSourceFromCanvas();
    this.op = opId;
    this.syncUI();
    this.recompute();
  },

  selectSE(seId) {
    this.seId = seId;
    const M = window.PaintMorphology;
    if (seId === 'square3' || seId === 'cross3' || seId === 'square5') {
      this.seSize = M.ELEMENTS[seId].size;
      this.seGrid = M.ELEMENTS[seId].grid.slice();
    } else if (seId === 'custom3') {
      this.seSize = 3;
      this.seGrid = this.custom3.slice();
    } else if (seId === 'custom5') {
      this.seSize = 5;
      this.seGrid = this.custom5.slice();
    }
    this.renderSEGrid();
    this.syncUI();
    this.recompute();
  },

  renderSEGrid() {
    const container = this.els.seGridEl;
    if (!container) return;
    const editable = this.seId === 'custom3' || this.seId === 'custom5';
    const center = Math.floor(this.seSize / 2) * this.seSize + Math.floor(this.seSize / 2);

    container.style.gridTemplateColumns = `repeat(${this.seSize}, 28px)`;
    container.innerHTML = '';

    for (let i = 0; i < this.seGrid.length; i++) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'morph-se-cell';
      if (this.seGrid[i] === 1) cell.classList.add('on');
      if (i === center) cell.classList.add('center');
      cell.textContent = String(this.seGrid[i]);
      cell.disabled = !editable;
      cell.title = i === center ? 'Środek elementu (punkt odniesienia)' : (editable ? 'Kliknij, aby przełączyć 0/1' : '');

      if (editable) {
        cell.addEventListener('click', () => {
          this.seGrid[i] = this.seGrid[i] ? 0 : 1;
          if (this.seId === 'custom3') this.custom3[i] = this.seGrid[i];
          if (this.seId === 'custom5') this.custom5[i] = this.seGrid[i];
          this.renderSEGrid();
          this.recompute();
        });
      }
      container.appendChild(cell);
    }
  },

  // ───────────────────────── akcje: Zastosuj, Anuluj, Resetuj ─────────────────────────

  /**
   * Zapisuje maskę binarną na głównej kanwie jako jeden krok historii bez utraty baseMask.
   * @returns {boolean} true, jeśli piksele kanwy faktycznie się zmieniły
   */
  commitMaskToCanvas(mask) {
    const { mainCanvas, mainCtx, history } = window.PaintCanvas;
    const img = window.PaintMorphology.maskToImageData(mask, this.width, this.height);
    const full = window.PaintRect.full(mainCanvas.width, mainCanvas.height);
    let changed = false;
    this.applying = true;
    try {
      history.begin(mainCtx, full);
      mainCtx.putImageData(img, 0, 0);
      changed = history.commit(mainCtx);
    } finally {
      this.applying = false;
    }
    this.canvasIsBinary = true;
    return changed;
  },

  /** Zamyka podgląd na nakładce bez kasowania wybranego operatora. */
  hidePreview() {
    if (!window.PaintCompareView || window.PaintCompareView.owner !== 'morphology') return;
    this.ownCancel = true;
    try {
      window.PaintCompareView.cancel();
    } finally {
      this.ownCancel = false;
    }
  },

  canApply() {
    if (!this.resultMask) return false;
    if (this.op) return !this.seEmpty;
    return this.pendingInput;
  },

  /** „Zastosuj”: utrwala wynik na kanwie i ustawia go jako nowe wejście. */
  applyStep() {
    if (!this.canApply()) return;
    const label = this.op ? this.opLabel() : (this.invert ? 'Odwrócenie obrazu binarnego' : 'Obraz binarny');
    const applied = this.resultMask.slice();

    const changed = this.commitMaskToCanvas(applied);
    this.inputMask = applied;
    this.resultMask = applied.slice();
    this.inputModified = !window.PaintMorphology.masksEqual(applied, this.baseMask);
    this.pendingInput = false;
    this.op = null;

    this.hidePreview();
    this.syncUI();
    this.drawDock();
    if (window.PaintUI) {
      if (window.PaintUI.refreshPixelReadout) window.PaintUI.refreshPixelReadout();
      if (window.PaintUI.showToast) {
        window.PaintUI.showToast(changed
          ? `Zastosowano: ${label}. Wynik jest na kanwie i jako nowe wejście (Cofnij: Ctrl+Z).`
          : `Zastosowano: ${label}. Wynik jest nowym wejściem (kanwa bez zmian pikseli).`);
      }
    }
  },

  /** Wyłącza sam wybrany operator (np. ponowne kliknięcie jego przycisku), bez zamykania panelu. */
  cancelOp() {
    this.op = null;
    this.resultMask = this.inputMask ? this.inputMask.slice() : null;
    if (this.pendingInput) {
      this.recompute();
      return;
    }
    this.hidePreview();
    this.syncUI();
    this.drawDock();
  },

  /** „Anuluj”: anuluje sesję morfologii — odrzuca podgląd, przywraca obraz sprzed sesji i zamyka panel. */
  cancelSession() {
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.hidePreview();

    let restored = false;
    if (this.sourceImage && window.PaintCanvas && window.PaintCanvas.mainCtx) {
      const { mainCanvas, mainCtx, history } = window.PaintCanvas;
      if (mainCanvas.width === this.sourceImage.width && mainCanvas.height === this.sourceImage.height) {
        const current = mainCtx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
        if (!window.PaintMorphology.imagesEqual(current, this.sourceImage)) {
          const full = window.PaintRect.full(mainCanvas.width, mainCanvas.height);
          this.applying = true;
          try {
            history.begin(mainCtx, full);
            mainCtx.putImageData(this.sourceImage, 0, 0);
            restored = history.commit(mainCtx);
          } finally {
            this.applying = false;
          }
        }
      }
    }

    this.op = null;
    this.pendingInput = false;
    this.inputModified = false;
    this.canvasIsBinary = false;
    this.openDock = false;
    this.els.dock.hidden = true;
    this.els.controls.hidden = true;
    this.syncUI();

    if (window.PaintUI) {
      if (window.PaintUI.refreshPixelReadout) window.PaintUI.refreshPixelReadout();
      if (window.PaintUI.showToast) {
        window.PaintUI.showToast(restored
          ? 'Anulowano morfologię — przywrócono obraz sprzed rozpoczęcia sesji.'
          : 'Anulowano morfologię.');
      }
    }
  },

  /** „Resetuj”: wraca do początkowego obrazu binarnego z punktu 1 (w panelu i na kanwie). */
  resetToBase() {
    if (!this.baseMask) return;
    this.commitMaskToCanvas(this.baseMask);
    this.inputMask = this.baseMask.slice();
    this.inputModified = false;
    this.pendingInput = false;
    this.recompute();
    if (window.PaintUI && window.PaintUI.showToast) {
      window.PaintUI.showToast('Przywrócono początkowy obraz binarny.');
    }
  },

  // ───────────────────────── obliczenia i rysowanie podglądów ─────────────────────────

  /** Łączy szybkie zdarzenia suwaków w jedno przeliczenie na klatkę (ostatnia wartość wygrywa). */
  scheduleRecompute() {
    if (this.rafId) return;
    this.rafId = window.requestAnimationFrame(() => {
      this.rafId = 0;
      this.recompute();
    });
  },

  recompute() {
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (!this.inputMask) return;
    const M = window.PaintMorphology;
    this.seEmpty = M.isEmptyElement(this.seGrid);

    if (this.op && !this.seEmpty) {
      this.resultMask = M.apply(this.op, this.inputMask, this.width, this.height, this.seSize, this.seGrid, this.iterations);
      const previewImg = M.maskToImageData(this.resultMask, this.width, this.height);
      window.PaintCompareView.showImage(previewImg, this.opLabel(), this.sourceImage, 'morphology');
    } else if (!this.op && this.pendingInput) {
      this.resultMask = this.inputMask.slice();
      const previewImg = M.maskToImageData(this.resultMask, this.width, this.height);
      const label = this.invert ? 'Obraz binarny (odwrócony)' : 'Obraz binarny';
      window.PaintCompareView.showImage(previewImg, label, this.sourceImage, 'morphology');
    } else {
      // Brak operatora albo pusty element: wynik = wejście, bez podglądu (nie da się zastosować)
      this.resultMask = this.inputMask.slice();
      this.hidePreview();
    }

    this.drawDock();
    this.syncUI();
  },

  drawMaskOnCanvas(canvas, mask) {
    if (!canvas || !mask || !this.width || !this.height) return;
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (!cssW || !cssH) return;

    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(cssW * dpr);
    const ph = Math.round(cssH * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0e0e11';
    ctx.fillRect(0, 0, cssW, cssH);

    // Skalowanie z zachowaniem proporcji bez rozmywania pikseli binarnych
    const tmp = document.createElement('canvas');
    tmp.width = this.width;
    tmp.height = this.height;
    tmp.getContext('2d').putImageData(
      window.PaintMorphology.maskToImageData(mask, this.width, this.height),
      0,
      0
    );

    const ratio = Math.min(cssW / this.width, cssH / this.height);
    const dw = Math.max(1, Math.round(this.width * ratio));
    const dh = Math.max(1, Math.round(this.height * ratio));
    const dx = Math.floor((cssW - dw) / 2);
    const dy = Math.floor((cssH - dh) / 2);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tmp, dx, dy, dw, dh);
  },

  drawDock() {
    if (!this.openDock || !this.inputMask) return;
    const M = window.PaintMorphology;
    const nf = new Intl.NumberFormat('pl-PL');

    const inWhite = M.countWhite(this.inputMask);
    const outWhite = this.resultMask ? M.countWhite(this.resultMask) : inWhite;
    const diff = outWhite - inWhite;
    const diffText = diff === 0 ? '±0' : (diff > 0 ? `+${nf.format(diff)}` : nf.format(diff));

    this.els.statsIn.textContent = `Białe: ${nf.format(inWhite)} px`;
    this.els.statsOut.textContent = `Białe: ${nf.format(outWhite)} px (${diffText})`;

    const t = `${this.thresholdLabel()}${this.invert ? ' (odwr.)' : ''}`;
    let info;
    if (this.seEmpty) {
      info = `Element pusty — zaznacz co najmniej jedną jedynkę · ${t}`;
    } else if (this.op) {
      info = `${this.OPS[this.op]} · ${this.seLabel()} · k=${this.iterations} · ${t}`;
    } else {
      info = `Wybierz operator morfologiczny · ${t}`;
    }
    this.els.dockInfo.textContent = info;

    this.drawMaskOnCanvas(this.els.canvasIn, this.inputMask);
    this.drawMaskOnCanvas(this.els.canvasOut, this.resultMask || this.inputMask);
  },

  syncUI() {
    this.els.dockBtn.classList.toggle('active', this.openDock);
    this.els.dockBtn.setAttribute('aria-pressed', String(this.openDock));

    this.els.opBtns.forEach((btn) => {
      const active = btn.dataset.morphOp === this.op;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    this.els.threshModeBtns.forEach((btn) => {
      const active = btn.dataset.morphThresh === this.threshMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    this.els.threshSliderBox.hidden = this.threshMode !== 'manual';

    this.els.seBtns.forEach((btn) => {
      const active = btn.dataset.morphSe === this.seId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    if (this.els.applyBtn) this.els.applyBtn.disabled = !this.canApply();
  }
};
