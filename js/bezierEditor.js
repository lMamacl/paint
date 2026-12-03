/**
 * js/bezierEditor.js
 * Edytor krzywej Béziera — narzędzie „Krzywa Béziera” (Ćwiczenie 7).
 *
 *  - kliknięcie w kanwę dodaje punkt kontrolny (kolejność dodania = kolejność na wielokącie kontrolnym),
 *  - punkty są rysowane jako małe koła, wielokąt kontrolny (linia łamana łącząca punkty) można włączać i wyłączać,
 *  - krzywa rysuje się na bieżąco jako łamana z N odcinków (suwak N), punkty liczy PaintBezier (de Casteljau),
 *  - przeciąganie punktu myszą aktualizuje krzywą podczas ruchu; Esc w trakcie przeciągania cofa zmianę,
 *  - usuwanie punktu: prawy przycisk myszy na punkcie albo klawisz Delete (usuwa zaznaczony punkt — ostatnio dodany
 *    lub przeciągany — a gdy żaden nie jest zaznaczony, ostatni punkt),
 *  - „Wyczyść punkty” usuwa wszystkie punkty, „Zapisz” i „Wczytaj” zapisują i odczytują plik tekstowy,
 *  - „Zatwierdź” utrwala krzywą na obrazie (kolorem obrysu i grubością linii z panelu z Ćwiczenia 1) jako jeden krok
 *    historii, a potem czyści edytor. Utrwalona krzywa jest zwykłymi pikselami, więc trafia do zapisu PNG/PPM.
 *
 * PODZIAŁ ODPOWIEDZIALNOŚCI:
 *  - js/bezier.js — matematyka krzywej i format pliku (czyste funkcje),
 *  - ten plik     — stan edytora, rysowanie na warstwie overlay, obsługa myszy i przycisków,
 *  - js/tools.js  — przekazuje zdarzenia myszy tego narzędzia do onPointerDown / onPointerMove / onPointerUp,
 *  - js/ui.js     — skrót klawiszowy narzędzia (C), klawisz Delete, nazwa i podpowiedź narzędzia.
 *
 * ZAKAZ GOTOWYCH FUNKCJI KRZYWYCH: rysujemy wyłącznie odcinki (moveTo / lineTo) między obliczonymi punktami.
 * Także koła punktów kontrolnych są rysowane jako wielokąty foremne z odcinków, bez arc / ellipse / bezierCurveTo.
 *
 * Edytor rysuje na overlay tylko wtedy, gdy narzędzie jest aktywne i nie trwa żaden podgląd obrazu
 * (korekcje, filtry, histogram). Punkty zostają w pamięci po zmianie narzędzia i są rysowane po powrocie.
 */
window.PaintBezierEditor = {
  HIT_RADIUS: 9,         // promień łapania punktu myszą (piksele ekranu)
  POINT_RADIUS: 5,       // promień koła punktu kontrolnego (piksele ekranu)
  CIRCLE_SIDES: 24,      // liczba boków wielokąta rysowanego zamiast koła
  FILE_NAME: 'krzywa-beziera.txt',

  points: [],            // punkty kontrolne {x, y} we współrzędnych kanwy (liczby całkowite z kliknięć)
  selected: -1,          // zaznaczony punkt (ostatnio dodany lub przeciągany) albo −1
  hover: -1,             // punkt pod kursorem albo −1
  drag: null,            // { index, isNew, origin } w trakcie przeciągania
  showPolygon: true,
  segments: 50,          // N — liczba odcinków łamanej
  wasActive: false,
  els: {},

  // ───────────────────────── inicjalizacja ─────────────────────────

  init() {
    this.els = {
      segmentsSlider: document.getElementById('bezier-segments-slider'),
      segmentsVal: document.getElementById('bezier-segments-val'),
      widthSlider: document.getElementById('bezier-width-slider'),
      widthVal: document.getElementById('bezier-width-val'),
      polygon: document.getElementById('btn-bezier-polygon'),
      info: document.getElementById('bezier-info'),
      commit: document.getElementById('btn-bezier-commit'),
      clear: document.getElementById('btn-bezier-clear'),
      save: document.getElementById('btn-bezier-save'),
      load: document.getElementById('btn-bezier-load')
    };
    if (!this.els.info) return;

    this.segments = parseInt(this.els.segmentsSlider.value, 10) || 50;
    this.els.segmentsVal.textContent = String(this.segments);
    this.els.widthSlider.value = String(window.PaintState.lineWidth);
    this.els.widthVal.textContent = `${window.PaintState.lineWidth}px`;

    this.els.segmentsSlider.addEventListener('input', () => {
      this.segments = parseInt(this.els.segmentsSlider.value, 10) || 1;
      this.els.segmentsVal.textContent = String(this.segments);
      this.redraw();
    });
    this.els.widthSlider.addEventListener('input', () => {
      const width = parseInt(this.els.widthSlider.value, 10) || 1;
      window.PaintState.set('lineWidth', width);
      if (window.PaintUI) window.PaintUI.syncLineWidthUI(width);
    });
    this.els.polygon.addEventListener('click', () => {
      this.showPolygon = !this.showPolygon;
      this.els.polygon.classList.toggle('active', this.showPolygon);
      this.els.polygon.setAttribute('aria-pressed', String(this.showPolygon));
      this.redraw();
    });
    this.els.commit.addEventListener('click', () => this.commit());
    this.els.clear.addEventListener('click', () => this.clear());
    this.els.save.addEventListener('click', () => this.save());
    this.els.load.addEventListener('click', () => this.load());

    // zmiany, po których trzeba odtworzyć rysunek edytora na overlay
    window.addEventListener('paint:statechange', (e) => {
      const key = e.detail && e.detail.key;
      if (key === 'currentTool') this.onToolChange();
      else if (key === 'strokeColor' || key === 'lineWidth') this.redraw();
    });
    window.addEventListener('paint:dimensionschange', () => this.redraw());
    window.addEventListener('paint:historychange', () => this.redraw());
    window.addEventListener('paint:previewstate', () => this.redraw());

    this.updateInfo();
  },

  /** Czy edytor ma teraz prawo rysować na overlay (narzędzie aktywne i brak podglądu obrazu). */
  isActive() {
    if (window.PaintState.currentTool !== 'bezier') return false;
    return !(window.PaintCompareView && window.PaintCompareView.active);
  },

  onToolChange() {
    const active = window.PaintState.currentTool === 'bezier';
    if (active) {
      this.redraw();
    } else if (this.wasActive) {
      // opuszczamy narzędzie: przerwij przeciąganie i zdejmij rysunek edytora z overlay
      this.drag = null;
      this.hover = -1;
      window.PaintCanvas.overlayCanvas.style.cursor = '';
      if (!(window.PaintCompareView && window.PaintCompareView.active)) window.PaintCanvas.clearOverlay();
    }
    this.wasActive = active;
  },

  /** Ile pikseli kanwy przypada na jeden piksel ekranu (zależy od powiększenia). */
  pixelScale() {
    const canvas = window.PaintCanvas.overlayCanvas;
    const rect = canvas.getBoundingClientRect();
    return rect.width > 0 ? canvas.width / rect.width : 1;
  },

  // ───────────────────────── mysz (wołane z js/tools.js) ─────────────────────────

  onPointerDown(e, coords) {
    const radius = this.HIT_RADIUS * this.pixelScale();
    const hit = window.PaintBezier.hitTest(this.points, coords.x, coords.y, radius);

    if (e.button === 2) {
      // prawy przycisk: usuń punkt pod kursorem (poza punktem nic się nie dzieje)
      if (hit >= 0) this.removePoint(hit);
      return;
    }
    if (e.button !== 0) return;

    let index = hit;
    let isNew = false;
    let origin = null;
    if (index < 0) {
      // kliknięcie w puste miejsce dodaje punkt (i można go od razu przeciągnąć)
      this.points.push({ x: Math.round(coords.x), y: Math.round(coords.y) });
      index = this.points.length - 1;
      isNew = true;
    } else {
      origin = { x: this.points[index].x, y: this.points[index].y };
    }

    this.selected = index;
    this.drag = { index, isNew, origin };
    window.PaintTools.isDrawing = true; // dzięki temu Esc wywołuje cancelGesture
    this.redraw();
    this.updateInfo();
  },

  onPointerMove(e, coords) {
    if (this.drag) {
      const point = this.points[this.drag.index];
      point.x = Math.round(coords.x);
      point.y = Math.round(coords.y);
      this.redraw();
      return;
    }

    // bez przeciągania: podświetlenie punktu pod kursorem
    const radius = this.HIT_RADIUS * this.pixelScale();
    const inside = coords.x >= 0 && coords.y >= 0 && coords.x < window.PaintCanvas.mainCanvas.width &&
      coords.y < window.PaintCanvas.mainCanvas.height;
    const hit = inside && this.isActive() ? window.PaintBezier.hitTest(this.points, coords.x, coords.y, radius) : -1;
    if (hit !== this.hover) {
      this.hover = hit;
      window.PaintCanvas.overlayCanvas.style.cursor = hit >= 0 ? 'pointer' : '';
      this.redraw();
    }
  },

  onPointerUp() {
    if (!this.drag) return;
    this.drag = null;
    window.PaintTools.isDrawing = false;
    this.redraw();
  },

  /** Esc w trakcie przeciągania: nowy punkt znika, istniejący wraca na dawne miejsce. */
  cancelDrag() {
    if (!this.drag) return;
    if (this.drag.isNew) {
      this.points.splice(this.drag.index, 1);
      this.selected = -1;
    } else {
      this.points[this.drag.index].x = this.drag.origin.x;
      this.points[this.drag.index].y = this.drag.origin.y;
    }
    this.drag = null;
    window.PaintTools.isDrawing = false;
    this.redraw();
    this.updateInfo();
  },

  // ───────────────────────── edycja ─────────────────────────

  removePoint(index) {
    if (index < 0 || index >= this.points.length) return;
    this.points.splice(index, 1);
    this.selected = -1;
    this.hover = -1;
    window.PaintCanvas.overlayCanvas.style.cursor = '';
    this.redraw();
    this.updateInfo();
  },

  /** Klawisz Delete: usuwa zaznaczony punkt, a gdy żaden nie jest zaznaczony — ostatni. */
  deleteSelected() {
    if (this.points.length === 0) return;
    const index = this.selected >= 0 && this.selected < this.points.length ? this.selected : this.points.length - 1;
    this.removePoint(index);
  },

  /** „Wyczyść punkty”: usuwa wszystkie punkty kontrolne. */
  clear() {
    this.points = [];
    this.selected = -1;
    this.hover = -1;
    this.drag = null;
    window.PaintTools.isDrawing = false;
    window.PaintCanvas.overlayCanvas.style.cursor = '';
    this.redraw();
    this.updateInfo();
  },

  // ───────────────────────── zatwierdzanie ─────────────────────────

  /** Rysuje łamaną na podanym kontekście: odcinki między kolejnymi punktami (pojedynczy punkt to kropka). */
  traceCurve(ctx, curve) {
    ctx.beginPath();
    ctx.moveTo(curve[0].x, curve[0].y);
    if (curve.length === 1) {
      ctx.lineTo(curve[0].x, curve[0].y); // zerowej długości odcinek z okrągłym zakończeniem = kropka
    } else {
      for (let i = 1; i < curve.length; i++) ctx.lineTo(curve[i].x, curve[i].y);
    }
    ctx.stroke();
  },

  /**
   * „Zatwierdź”: utrwala krzywą na obrazie kolorem obrysu i grubością linii z panelu (linia ciągła), jako jeden krok
   * historii (Ctrl+Z cofa całą krzywą), a następnie czyści edytor. Przy zerze punktów nic nie robi (bez błędu).
   */
  commit() {
    if (this.points.length === 0) {
      if (window.PaintUI) window.PaintUI.showToast('Brak punktów kontrolnych — nie ma czego zatwierdzić.');
      return;
    }
    const { mainCtx, history } = window.PaintCanvas;
    const B = window.PaintBezier;
    const curve = B.samplePoints(this.points, this.segments);
    const box = B.bounds(curve);
    const width = window.PaintState.lineWidth;
    const area = window.PaintRect.fromPoints(box.minX, box.minY, box.maxX, box.maxY, Math.ceil(width / 2) + 2);
    const degree = B.degree(this.points);
    const count = this.points.length;

    history.begin(mainCtx, area);
    window.PaintTools.applyStrokeStyle(mainCtx, window.PaintState.strokeColor, width, 'solid');
    this.traceCurve(mainCtx, curve);
    history.commit(mainCtx);

    this.points = [];
    this.selected = -1;
    this.hover = -1;
    this.drag = null;
    window.PaintCanvas.overlayCanvas.style.cursor = '';
    this.redraw();
    this.updateInfo();
    if (window.PaintUI) window.PaintUI.showToast(`Zatwierdzono krzywą (stopień ${degree}, punktów: ${count}). Cofnij: Ctrl+Z.`);
  },

  // ───────────────────────── zapis i odczyt ─────────────────────────

  /** „Zapisz”: pobiera plik tekstowy (pierwsza linia n, potem n linii „x y”). */
  save() {
    const text = window.PaintBezier.serialize(this.points);
    window.PaintFiles.downloadBlob(new Blob([text], { type: 'text/plain' }), this.FILE_NAME);
    if (window.PaintUI) window.PaintUI.showToast(`Zapisano ${this.points.length} punktów do pliku ${this.FILE_NAME}.`);
  },

  /** „Wczytaj”: wybór pliku tekstowego, odczyt i zastąpienie punktów (dalej można je edytować). */
  load() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.txt,text/plain';
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onerror = () => {
        if (window.PaintUI) window.PaintUI.showErrorModal('Błąd odczytu pliku', 'Nie udało się odczytać pliku z punktami krzywej.');
      };
      reader.onload = () => this.loadFromText(String(reader.result), file.name);
      reader.readAsText(file);
    };
    input.click();
  },

  /** Wczytuje punkty z tekstu; błędny format kończy się oknem błędu, a obecne punkty zostają bez zmian. */
  loadFromText(text, name) {
    let points;
    try {
      points = window.PaintBezier.parse(text);
    } catch (error) {
      if (window.PaintUI) window.PaintUI.showErrorModal('Błąd pliku krzywej', error.message);
      return false;
    }
    if (this.points.length > 0 && !window.confirm('Zastąpić bieżące punkty kontrolne punktami z pliku?')) return false;

    this.points = points;
    this.selected = -1;
    this.hover = -1;
    this.drag = null;
    this.redraw();
    this.updateInfo();
    if (window.PaintUI) window.PaintUI.showToast(`Wczytano ${points.length} punktów${name ? ` z pliku ${name}` : ''}.`);
    return true;
  },

  // ───────────────────────── rysowanie na overlay ─────────────────────────

  /** Wielokąt foremny zamiast koła: samymi odcinkami (bez arc i ellipse). */
  traceCircle(ctx, cx, cy, radius) {
    const sides = this.CIRCLE_SIDES;
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const angle = (i * 2 * Math.PI) / sides;
      const x = cx + radius * Math.cos(angle);
      const y = cy + radius * Math.sin(angle);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  },

  /** Odtwarza rysunek edytora: wielokąt kontrolny, krzywą i punkty (od spodu do wierzchu). */
  redraw() {
    if (!this.isActive()) return;
    const { overlayCtx: ctx } = window.PaintCanvas;
    window.PaintCanvas.clearOverlay();
    if (this.points.length === 0) return;

    const scale = this.pixelScale();
    const points = this.points;

    // 1. wielokąt kontrolny (cienka przerywana linia)
    if (this.showPolygon && points.length >= 2) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.95)';
      ctx.lineWidth = Math.max(1, scale);
      ctx.lineCap = 'butt';
      ctx.setLineDash([6 * scale, 4 * scale]);
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 2. krzywa: N odcinków, kolorem i grubością z panelu (tak będzie wyglądać po zatwierdzeniu)
    const curve = window.PaintBezier.samplePoints(points, this.segments);
    window.PaintTools.applyStrokeStyle(ctx, window.PaintState.strokeColor, window.PaintState.lineWidth, 'solid');
    this.traceCurve(ctx, curve);

    // 3. punkty kontrolne jako małe koła
    ctx.setLineDash([]);
    for (let i = 0; i < points.length; i++) {
      const emphasized = i === this.selected || i === this.hover;
      const radius = this.POINT_RADIUS * scale * (emphasized ? 1.3 : 1);
      this.traceCircle(ctx, points[i].x, points[i].y, radius);
      ctx.fillStyle = i === this.selected ? '#8b5cf6' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = i === 0 || i === points.length - 1 ? '#f59e0b' : '#8b5cf6';
      ctx.lineWidth = Math.max(1.5, 2 * scale);
      ctx.lineCap = 'butt';
      ctx.stroke();
    }
  },

  /** „Stopień: 9 · Punkty: 10” (dla zera punktów stopień to myślnik). */
  updateInfo() {
    if (!this.els.info) return;
    const degree = window.PaintBezier.degree(this.points);
    this.els.info.textContent = `Stopień: ${degree === null ? '–' : degree} · Punkty: ${this.points.length}`;
  }
};
