/**
 * js/transform2dEditor.js
 * Interaktywne narzędzie „Przekształcenia 2D” (Ćwiczenie 8):
 *  - układ współrzędnych matematycznych na warstwie overlay (środek kanwy = (0,0), oś Y w górę, siatka),
 *  - wybór figury: trójkąt, prostokąt lub własny wielokąt (klikanie na kanwie + edycja liczbowa w tabeli),
 *  - przekształcenia: przesunięcie, skalowanie i obrót względem punktu odniesienia (wpisanego lub wskazanego
 *    myszą), odbicie względem osi X i Y,
 *  - podgląd na żywo, lista (sekwencja) przekształceń z dodawaniem, usuwaniem i zmianą kolejności,
 *    Cofnij i Resetuj,
 *  - wyświetlanie macierzy 3×3 aktualnego przekształcenia oraz macierzy wypadkowej złożenia.
 *
 * Wszystkie punkty wynikowe liczone są zawsze od oryginalnych wierzchołków przez PaintTransform2D,
 * bez kumulowania zaokrągleń i bez gotowych funkcji transformacji kanwy.
 */
window.PaintTransform2DEditor = {
  GRID_STEP: 50,
  HIT_RADIUS: 10,
  CIRCLE_SIDES: 20,

  shape: 'triangle',     // 'triangle' | 'rectangle' | 'custom'
  vertices: [],          // oryginalne wierzchołki [{x, y}] w układzie matematycznym
  steps: [],             // lista zatwierdzonych przekształceń
  draft: {
    type: null,          // null | 'translate' | 'scale' | 'rotate' | 'reflectX' | 'reflectY'
    tx: 0,
    ty: 0,
    sx: 1,
    sy: 1,
    angle: 0,
    px: 0,
    py: 0
  },
  // Czy bieżący formularz jest doliczany jako podgląd na żywo. Gdy false, macierz bieżąca
  // wyświetlana jest jako I, a „Dodaj do listy” jest nieaktywne — UI zawsze pokazuje dokładnie
  // to, co widać w podglądzie i co zostanie dodane do listy.
  draftActive: false,
  pickingPivot: false,
  draggingPivot: false,
  wasActive: false,
  els: {},

  init() {
    this.els = {
      section: document.getElementById('section-transform2d'),
      shapeBtns: Array.from(document.querySelectorAll('[data-t2d-shape]')),
      typeBtns: Array.from(document.querySelectorAll('[data-t2d-type]')),
      customHint: document.getElementById('t2d-custom-hint'),
      addVertexBtn: document.getElementById('btn-t2d-add-vertex'),
      verticesBody: document.getElementById('t2d-vertices-body'),

      // Parametry przekształceń
      boxTranslate: document.getElementById('t2d-box-translate'),
      boxScale: document.getElementById('t2d-box-scale'),
      boxRotate: document.getElementById('t2d-box-rotate'),
      boxReflect: document.getElementById('t2d-box-reflect'),
      boxPivot: document.getElementById('t2d-box-pivot'),

      txSlider: document.getElementById('t2d-tx-slider'),
      txNum: document.getElementById('t2d-tx-num'),
      tySlider: document.getElementById('t2d-ty-slider'),
      tyNum: document.getElementById('t2d-ty-num'),

      sxSlider: document.getElementById('t2d-sx-slider'),
      sxNum: document.getElementById('t2d-sx-num'),
      sySlider: document.getElementById('t2d-sy-slider'),
      syNum: document.getElementById('t2d-sy-num'),

      angleSlider: document.getElementById('t2d-angle-slider'),
      angleNum: document.getElementById('t2d-angle-num'),

      pxNum: document.getElementById('t2d-px-num'),
      pyNum: document.getElementById('t2d-py-num'),
      pickPivotBtn: document.getElementById('btn-t2d-pick-pivot'),

      addStepBtn: document.getElementById('btn-t2d-add-step'),
      undoStepBtn: document.getElementById('btn-t2d-undo-step'),
      resetBtn: document.getElementById('btn-t2d-reset'),

      stepsList: document.getElementById('t2d-steps-list'),
      currentMatrix: document.getElementById('t2d-current-matrix'),
      currentCaption: document.getElementById('t2d-current-caption'),
      totalMatrix: document.getElementById('t2d-total-matrix'),
      totalLabel: document.getElementById('t2d-total-label')
    };
    if (!this.els.section) return;

    this.vertices = window.PaintTransform2D.PRESETS.triangle.map((p) => ({ x: p.x, y: p.y }));

    // Wybór figury
    this.els.shapeBtns.forEach((btn) => {
      btn.addEventListener('click', () => this.selectShape(btn.dataset.t2dShape));
    });
    this.els.addVertexBtn.addEventListener('click', () => {
      this.vertices.push({ x: 0, y: 0 });
      this.renderVerticesTable();
      this.redraw();
    });

    // Wybór typu przekształcenia
    this.els.typeBtns.forEach((btn) => {
      btn.addEventListener('click', () => this.selectType(btn.dataset.t2dType));
    });

    // Powiązanie suwaków i pól liczbowych
    this.bindPair(this.els.txSlider, this.els.txNum, 'tx');
    this.bindPair(this.els.tySlider, this.els.tyNum, 'ty');
    this.bindPair(this.els.sxSlider, this.els.sxNum, 'sx');
    this.bindPair(this.els.sySlider, this.els.syNum, 'sy');
    this.bindPair(this.els.angleSlider, this.els.angleNum, 'angle');

    this.els.pxNum.addEventListener('input', () => this.setDraftParam('px', this.els.pxNum.value));
    this.els.pyNum.addEventListener('input', () => this.setDraftParam('py', this.els.pyNum.value));

    this.els.pickPivotBtn.addEventListener('click', () => {
      this.pickingPivot = !this.pickingPivot;
      this.syncPivotButton();
    });

    // Akcje na liście przekształceń
    this.els.addStepBtn.addEventListener('click', () => this.addStep());
    this.els.undoStepBtn.addEventListener('click', () => this.undoStep());
    this.els.resetBtn.addEventListener('click', () => this.resetAll());

    // Zdarzenia aplikacji
    window.addEventListener('paint:statechange', (e) => {
      if (e.detail && e.detail.key === 'currentTool') this.onToolChange();
    });
    window.addEventListener('paint:dimensionschange', () => this.redraw());
    window.addEventListener('paint:previewstate', () => this.redraw());

    this.syncUI();
    this.renderVerticesTable();
    this.renderStepsList();
    this.updateMatricesUI();
  },

  bindPair(slider, num, key) {
    slider.addEventListener('input', () => {
      const val = parseFloat(slider.value);
      if (!Number.isFinite(val)) return;
      this.draft[key] = val;
      this.draftActive = true;
      num.value = String(val);
      this.updateAll();
    });
    num.addEventListener('input', () => {
      const val = parseFloat(num.value.replace(',', '.'));
      if (!Number.isFinite(val)) return;
      this.draft[key] = val;
      this.draftActive = true;
      slider.value = String(Math.max(parseFloat(slider.min), Math.min(parseFloat(slider.max), val)));
      this.updateAll();
    });
  },

  setDraftParam(key, raw) {
    const val = parseFloat(String(raw).replace(',', '.'));
    if (!Number.isFinite(val)) return;
    this.draft[key] = val;
    this.draftActive = true;
    this.updateAll();
  },

  isActive() {
    if (window.PaintState.currentTool !== 'transform2d') return false;
    return !(window.PaintCompareView && window.PaintCompareView.active);
  },

  onToolChange() {
    const active = window.PaintState.currentTool === 'transform2d';
    this.els.section.hidden = !active;
    if (active) {
      this.redraw();
    } else if (this.wasActive) {
      this.pickingPivot = false;
      this.draggingPivot = false;
      this.syncPivotButton();
      window.PaintCanvas.overlayCanvas.style.cursor = '';
      if (!(window.PaintCompareView && window.PaintCompareView.active)) {
        window.PaintCanvas.clearOverlay();
      }
    }
    this.wasActive = active;
  },

  // ───────────────────────── wybór figury i typu ─────────────────────────

  selectShape(shapeId) {
    this.shape = shapeId;
    const T = window.PaintTransform2D;
    if (shapeId === 'triangle') {
      this.vertices = T.PRESETS.triangle.map((p) => ({ x: p.x, y: p.y }));
    } else if (shapeId === 'rectangle') {
      this.vertices = T.PRESETS.rectangle.map((p) => ({ x: p.x, y: p.y }));
    } else if (shapeId === 'custom') {
      this.vertices = [];
    }
    this.syncUI();
    this.renderVerticesTable();
    this.redraw();
  },

  selectType(typeId) {
    if (this.draft.type === typeId) {
      // Ponowne kliknięcie odznacza przekształcenie — można oglądać figurę bez aktywnego formularza
      this.draft.type = null;
      this.draftActive = false;
      this.pickingPivot = false;
      this.syncUI();
      this.updateAll();
      return;
    }
    this.draft.type = typeId;
    this.pickingPivot = false;
    // Wybór rodzaju włącza podgląd: dla odbić od razu widać efekt, dla pozostałych
    // przekształceń (parametry neutralne) macierz jest jednostkowa aż do zmiany parametru.
    this.draftActive = true;
    this.syncUI();
    this.updateAll();
  },

  // ───────────────────────── sekwencja przekształceń ─────────────────────────

  snapshotDraft() {
    const d = this.draft;
    return {
      type: d.type,
      tx: d.tx,
      ty: d.ty,
      sx: d.sx,
      sy: d.sy,
      angle: d.angle,
      px: d.px,
      py: d.py
    };
  },

  addStep() {
    // Dodajemy tylko to, co jest widoczne w podglądzie (zgodność z macierzą bieżącą)
    if (!this.draftActive || !this.draft.type) return;
    this.steps.push(this.snapshotDraft());
    // Zerujemy bieżący formularz po dodaniu do listy, aby podgląd nie dublował operacji
    this.draft.type = null;
    this.draft.tx = 0;
    this.draft.ty = 0;
    this.draft.sx = 1;
    this.draft.sy = 1;
    this.draft.angle = 0;
    this.draftActive = false;
    this.pickingPivot = false;
    this.syncUI();
    this.renderStepsList();
    this.updateAll();
  },

  undoStep() {
    if (this.steps.length === 0) return;
    this.steps.pop();
    this.renderStepsList();
    this.updateAll();
  },

  removeStep(index) {
    if (index < 0 || index >= this.steps.length) return;
    this.steps.splice(index, 1);
    this.renderStepsList();
    this.updateAll();
  },

  moveStep(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= this.steps.length) return;
    const tmp = this.steps[index];
    this.steps[index] = this.steps[target];
    this.steps[target] = tmp;
    this.renderStepsList();
    this.updateAll();
  },

  resetAll() {
    // Powrót do figury początkowej: trójkąt i prostokąt odzyskują wierzchołki wzorcowe
    // (także po ręcznej edycji w tabeli). Własny wielokąt zachowuje wskazane wierzchołki,
    // bo to one są jego figurą początkową.
    const preset = window.PaintTransform2D.PRESETS[this.shape];
    if (preset) {
      this.vertices = preset.map((p) => ({ x: p.x, y: p.y }));
    }
    this.steps = [];
    this.draft.type = null;
    this.draft.tx = 0;
    this.draft.ty = 0;
    this.draft.sx = 1;
    this.draft.sy = 1;
    this.draft.angle = 0;
    this.draft.px = 0;
    this.draft.py = 0;
    this.draftActive = false;
    this.pickingPivot = false;
    this.syncUI();
    this.renderStepsList();
    this.renderVerticesTable();
    this.updateAll();
  },

  // ───────────────────────── obliczenia i aktualizacja UI ─────────────────────────

  getMatrices() {
    const T = window.PaintTransform2D;
    const current = T.matrixForStep(this.draft);
    const composed = T.compose(this.steps);
    const preview = this.draftActive ? T.multiply(current, composed) : composed;
    return { current, composed, preview };
  },

  updateAll() {
    this.updateMatricesUI();
    this.updateTransformedCoordsInTable();
    this.redraw();
  },

  syncUI() {
    this.els.shapeBtns.forEach((btn) => {
      const active = btn.dataset.t2dShape === this.shape;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    this.els.customHint.hidden = this.shape !== 'custom';

    const t = this.draft.type;
    this.els.typeBtns.forEach((btn) => {
      const active = btn.dataset.t2dType === t;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    this.els.boxTranslate.hidden = t !== 'translate';
    this.els.boxScale.hidden = t !== 'scale';
    this.els.boxRotate.hidden = t !== 'rotate';
    this.els.boxReflect.hidden = t !== 'reflectX' && t !== 'reflectY';
    this.els.boxPivot.hidden = t !== 'scale' && t !== 'rotate';

    this.syncDraftInputs();
    this.syncPivotButton();
  },

  syncDraftInputs() {
    const d = this.draft;
    this.els.txSlider.value = String(d.tx);
    this.els.txNum.value = String(d.tx);
    this.els.tySlider.value = String(d.ty);
    this.els.tyNum.value = String(d.ty);
    this.els.sxSlider.value = String(d.sx);
    this.els.sxNum.value = String(d.sx);
    this.els.sySlider.value = String(d.sy);
    this.els.syNum.value = String(d.sy);
    this.els.angleSlider.value = String(d.angle);
    this.els.angleNum.value = String(d.angle);
    this.els.pxNum.value = String(d.px);
    this.els.pyNum.value = String(d.py);
  },

  syncPivotButton() {
    this.els.pickPivotBtn.classList.toggle('active', this.pickingPivot);
    this.els.pickPivotBtn.setAttribute('aria-pressed', String(this.pickingPivot));
    this.els.pickPivotBtn.textContent = this.pickingPivot ? 'Kliknij na kanwie…' : 'Wskaż myszą';
  },

  formatNum(v) {
    const clean = Math.abs(v) < 1e-9 ? 0 : v;
    return Number.isInteger(clean) ? String(clean) : clean.toFixed(2).replace(/\.?0+$/, '');
  },

  renderMatrixGrid(container, M) {
    if (!container) return;
    container.innerHTML = '';
    for (let i = 0; i < 9; i++) {
      const cell = document.createElement('span');
      cell.className = 't2d-matrix-cell';
      cell.textContent = this.formatNum(M[i]);
      container.appendChild(cell);
    }
  },

  updateMatricesUI() {
    const { current, preview } = this.getMatrices();
    const shownCurrent = this.draftActive ? current : window.PaintTransform2D.identity();
    this.renderMatrixGrid(this.els.currentMatrix, shownCurrent);
    if (this.els.currentCaption) this.els.currentCaption.hidden = this.draftActive;

    this.renderMatrixGrid(this.els.totalMatrix, preview);
    if (this.els.totalLabel) {
      this.els.totalLabel.textContent = this.draftActive
        ? 'Macierz wypadkowa 3×3 (lista + podgląd)'
        : 'Macierz wypadkowa 3×3 (lista)';
    }

    this.els.addStepBtn.disabled = !this.draftActive;
    this.els.undoStepBtn.disabled = this.steps.length === 0;
  },

  renderVerticesTable() {
    const body = this.els.verticesBody;
    if (!body) return;
    body.innerHTML = '';
    const { preview } = this.getMatrices();
    const transformed = window.PaintTransform2D.applyToPoints(preview, this.vertices);

    this.vertices.forEach((p, idx) => {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td');
      tdName.textContent = `P${idx}`;
      tr.appendChild(tdName);

      const tdOrig = document.createElement('td');
      tdOrig.className = 't2d-coord-inputs';
      const inX = document.createElement('input');
      inX.type = 'number';
      inX.className = 'input-number t2d-v-input';
      inX.value = String(p.x);
      inX.setAttribute('aria-label', `Wierzchołek P${idx} X`);
      inX.addEventListener('input', () => {
        const v = parseFloat(inX.value.replace(',', '.'));
        if (Number.isFinite(v)) {
          this.vertices[idx].x = v;
          this.updateTransformedCoordsInTable();
          this.redraw();
        }
      });

      const inY = document.createElement('input');
      inY.type = 'number';
      inY.className = 'input-number t2d-v-input';
      inY.value = String(p.y);
      inY.setAttribute('aria-label', `Wierzchołek P${idx} Y`);
      inY.addEventListener('input', () => {
        const v = parseFloat(inY.value.replace(',', '.'));
        if (Number.isFinite(v)) {
          this.vertices[idx].y = v;
          this.updateTransformedCoordsInTable();
          this.redraw();
        }
      });
      tdOrig.appendChild(inX);
      tdOrig.appendChild(inY);
      tr.appendChild(tdOrig);

      const tdRes = document.createElement('td');
      tdRes.className = 't2d-res-cell';
      const tp = transformed[idx];
      tdRes.textContent = `(${this.formatNum(tp.x)}, ${this.formatNum(tp.y)})`;
      tr.appendChild(tdRes);

      const tdDel = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-mini t2d-del-btn';
      delBtn.textContent = '×';
      delBtn.title = `Usuń P${idx}`;
      delBtn.addEventListener('click', () => {
        this.vertices.splice(idx, 1);
        this.renderVerticesTable();
        this.redraw();
      });
      tdDel.appendChild(delBtn);
      tr.appendChild(tdDel);

      body.appendChild(tr);
    });
  },

  updateTransformedCoordsInTable() {
    const body = this.els.verticesBody;
    if (!body) return;
    const { preview } = this.getMatrices();
    const transformed = window.PaintTransform2D.applyToPoints(preview, this.vertices);
    const cells = body.querySelectorAll('.t2d-res-cell');
    cells.forEach((cell, idx) => {
      if (transformed[idx]) {
        cell.textContent = `(${this.formatNum(transformed[idx].x)}, ${this.formatNum(transformed[idx].y)})`;
      }
    });
  },

  renderStepsList() {
    const list = this.els.stepsList;
    if (!list) return;
    list.innerHTML = '';

    if (this.steps.length === 0) {
      const empty = document.createElement('div');
      empty.className = 't2d-steps-empty';
      empty.textContent = 'Lista pusta (macierz jednostkowa I).';
      list.appendChild(empty);
      return;
    }

    this.steps.forEach((step, idx) => {
      const row = document.createElement('div');
      row.className = 't2d-step-item';

      const label = document.createElement('span');
      label.className = 't2d-step-label';
      label.textContent = `${idx + 1}. ${window.PaintTransform2D.formatStep(step)}`;
      row.appendChild(label);

      const actions = document.createElement('div');
      actions.className = 't2d-step-actions';

      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'btn-mini';
      up.textContent = '↑';
      up.title = 'Przesuń wyżej';
      up.disabled = idx === 0;
      up.addEventListener('click', () => this.moveStep(idx, -1));

      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'btn-mini';
      down.textContent = '↓';
      down.title = 'Przesuń niżej';
      down.disabled = idx === this.steps.length - 1;
      down.addEventListener('click', () => this.moveStep(idx, 1));

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn-mini';
      del.textContent = '×';
      del.title = 'Usuń krok';
      del.addEventListener('click', () => this.removeStep(idx));

      actions.appendChild(up);
      actions.appendChild(down);
      actions.appendChild(del);
      row.appendChild(actions);
      list.appendChild(row);
    });
  },

  // ───────────────────────── obsługa myszy na kanwie ─────────────────────────

  pixelScale() {
    const canvas = window.PaintCanvas.overlayCanvas;
    const rect = canvas.getBoundingClientRect();
    return rect.width > 0 ? canvas.width / rect.width : 1;
  },

  onPointerDown(e, coords) {
    if (!this.isActive()) return;
    const { mainCanvas } = window.PaintCanvas;
    const T = window.PaintTransform2D;
    const mathPt = T.screenToMath(coords.x, coords.y, mainCanvas.width, mainCanvas.height);

    // 1. Wskazywanie punktu odniesienia kliknięciem
    if (this.pickingPivot && e.button === 0) {
      this.draft.px = Math.round(mathPt.x);
      this.draft.py = Math.round(mathPt.y);
      this.draftActive = true;
      this.pickingPivot = false;
      this.syncDraftInputs();
      this.syncPivotButton();
      this.updateAll();
      return;
    }

    // 2. Chwycenie istniejącego krzyżyka punktu odniesienia (dla skalowania / obrotu)
    const showPivot = this.draft.type === 'scale' || this.draft.type === 'rotate';
    if (showPivot && e.button === 0) {
      const pivScreen = T.mathToScreen(this.draft.px, this.draft.py, mainCanvas.width, mainCanvas.height);
      const r = this.HIT_RADIUS * this.pixelScale();
      const dx = pivScreen.x - coords.x;
      const dy = pivScreen.y - coords.y;
      if (dx * dx + dy * dy <= r * r) {
        this.draggingPivot = true;
        window.PaintTools.isDrawing = true;
        return;
      }
    }

    // 3. Własny wielokąt: LPM dodaje wierzchołek, PPM usuwa trafiony (a gdy brak trafienia — ostatni)
    if (this.shape === 'custom') {
      if (e.button === 0) {
        this.vertices.push({ x: Math.round(mathPt.x), y: Math.round(mathPt.y) });
        this.renderVerticesTable();
        this.redraw();
      } else if (e.button === 2 && this.vertices.length > 0) {
        const r = this.HIT_RADIUS * this.pixelScale();
        let hit = -1;
        for (let i = this.vertices.length - 1; i >= 0; i--) {
          const sp = T.mathToScreen(this.vertices[i].x, this.vertices[i].y, mainCanvas.width, mainCanvas.height);
          if ((sp.x - coords.x) ** 2 + (sp.y - coords.y) ** 2 <= r * r) {
            hit = i;
            break;
          }
        }
        if (hit < 0) hit = this.vertices.length - 1;
        this.vertices.splice(hit, 1);
        this.renderVerticesTable();
        this.redraw();
      }
    }
  },

  onPointerMove(e, coords) {
    if (!this.isActive()) return;
    if (this.draggingPivot) {
      const { mainCanvas } = window.PaintCanvas;
      const mathPt = window.PaintTransform2D.screenToMath(coords.x, coords.y, mainCanvas.width, mainCanvas.height);
      this.draft.px = Math.round(mathPt.x);
      this.draft.py = Math.round(mathPt.y);
      this.draftActive = true;
      this.syncDraftInputs();
      this.updateAll();
    }
  },

  onPointerUp() {
    if (this.draggingPivot) {
      this.draggingPivot = false;
      window.PaintTools.isDrawing = false;
    }
  },

  cancelDrag() {
    this.draggingPivot = false;
    this.pickingPivot = false;
    window.PaintTools.isDrawing = false;
    this.syncPivotButton();
  },

  // ───────────────────────── rysowanie układu i figur na overlay ─────────────────────────

  traceCircle(ctx, cx, cy, radius) {
    const sides = this.CIRCLE_SIDES;
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = (i * 2 * Math.PI) / sides;
      const x = cx + radius * Math.cos(a);
      const y = cy + radius * Math.sin(a);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  },

  drawCoordinateSystem(ctx, w, h, scale) {
    const T = window.PaintTransform2D;
    const step = this.GRID_STEP;
    const halfW = Math.floor(w / 2);
    const halfH = Math.floor(h / 2);

    // Siatka
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = Math.max(1, scale);
    ctx.beginPath();
    for (let x = -Math.floor(halfW / step) * step; x <= halfW; x += step) {
      const p1 = T.mathToScreen(x, halfH, w, h);
      const p2 = T.mathToScreen(x, -halfH, w, h);
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
    }
    for (let y = -Math.floor(halfH / step) * step; y <= halfH; y += step) {
      const p1 = T.mathToScreen(-halfW, y, w, h);
      const p2 = T.mathToScreen(halfW, y, w, h);
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
    }
    ctx.stroke();

    // Osie X i Y
    const origin = T.mathToScreen(0, 0, w, h);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(1.5, 1.5 * scale);
    ctx.beginPath();
    // Oś X
    ctx.moveTo(0, origin.y);
    ctx.lineTo(w, origin.y);
    // Grot osi X
    ctx.moveTo(w - 10 * scale, origin.y - 5 * scale);
    ctx.lineTo(w - 2 * scale, origin.y);
    ctx.lineTo(w - 10 * scale, origin.y + 5 * scale);
    // Oś Y (w górę!)
    ctx.moveTo(origin.x, h);
    ctx.lineTo(origin.x, 0);
    // Grot osi Y
    ctx.moveTo(origin.x - 5 * scale, 10 * scale);
    ctx.lineTo(origin.x, 2 * scale);
    ctx.lineTo(origin.x + 5 * scale, 10 * scale);
    ctx.stroke();

    // Podpisy osi i podziałka
    ctx.fillStyle = '#334155';
    ctx.font = `600 ${Math.round(11 * scale)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let x = -Math.floor(halfW / (step * 2)) * (step * 2); x <= halfW; x += step * 2) {
      if (x === 0) continue;
      const p = T.mathToScreen(x, 0, w, h);
      ctx.fillText(String(x), p.x, origin.y + 4 * scale);
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let y = -Math.floor(halfH / (step * 2)) * (step * 2); y <= halfH; y += step * 2) {
      if (y === 0) continue;
      const p = T.mathToScreen(0, y, w, h);
      ctx.fillText(String(y), origin.x + 6 * scale, p.y);
    }
    ctx.fillText('0', origin.x + 5 * scale, origin.y + 10 * scale);
    ctx.fillText('X', w - 18 * scale, origin.y - 12 * scale);
    ctx.fillText('Y', origin.x + 10 * scale, 12 * scale);
  },

  drawPolygon(ctx, points, w, h, scale, opts) {
    if (!points || points.length === 0) return;
    const T = window.PaintTransform2D;
    const screenPts = points.map((p) => T.mathToScreen(p.x, p.y, w, h));

    ctx.beginPath();
    ctx.moveTo(screenPts[0].x, screenPts[0].y);
    for (let i = 1; i < screenPts.length; i++) {
      ctx.lineTo(screenPts[i].x, screenPts[i].y);
    }
    if (screenPts.length >= 3) ctx.closePath();

    if (screenPts.length >= 3 && opts.fill) {
      ctx.fillStyle = opts.fill;
      ctx.fill();
    }
    ctx.strokeStyle = opts.stroke;
    ctx.lineWidth = Math.max(2, 2 * scale);
    ctx.setLineDash(opts.dashed ? [6 * scale, 4 * scale] : []);
    ctx.stroke();
    ctx.setLineDash([]);

    // Wierzchołki i etykiety
    if (opts.noLabels) return;
    ctx.font = `600 ${Math.round(11 * scale)}px ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    for (let i = 0; i < screenPts.length; i++) {
      const sp = screenPts[i];
      this.traceCircle(ctx, sp.x, sp.y, 4 * scale);
      ctx.fillStyle = opts.stroke;
      ctx.fill();
      ctx.fillText(`${opts.prefix}${i}`, sp.x + 6 * scale, sp.y - 4 * scale);
    }
  },

  drawPivot(ctx, w, h, scale) {
    if (this.draft.type !== 'scale' && this.draft.type !== 'rotate') return;
    const p = window.PaintTransform2D.mathToScreen(this.draft.px, this.draft.py, w, h);
    const r = 7 * scale;

    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = Math.max(2, 2 * scale);
    this.traceCircle(ctx, p.x, p.y, r);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(p.x - r * 1.5, p.y);
    ctx.lineTo(p.x + r * 1.5, p.y);
    ctx.moveTo(p.x, p.y - r * 1.5);
    ctx.lineTo(p.x, p.y + r * 1.5);
    ctx.stroke();

    ctx.fillStyle = '#b45309';
    ctx.font = `600 ${Math.round(11 * scale)}px ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`O(${this.draft.px}, ${this.draft.py})`, p.x + 8 * scale, p.y + 6 * scale);
  },

  redraw() {
    if (!this.isActive()) return;
    const { mainCanvas, overlayCtx: ctx } = window.PaintCanvas;
    const w = mainCanvas.width;
    const h = mainCanvas.height;
    const scale = this.pixelScale();

    window.PaintCanvas.clearOverlay();
    this.drawCoordinateSystem(ctx, w, h, scale);

    // 1. Oryginał (zawsze widoczny, kolor szary)
    this.drawPolygon(ctx, this.vertices, w, h, scale, {
      stroke: '#64748b',
      fill: 'rgba(100, 116, 139, 0.14)',
      dashed: true,
      prefix: 'P'
    });

    const { composed, preview } = this.getMatrices();

    // 2. Stan po dotychczasowej liście (przed bieżącym krokiem podglądu) — błękitny obrys
    if (this.steps.length > 0 && this.draftActive && this.draft.type) {
      const beforeDraft = window.PaintTransform2D.applyToPoints(composed, this.vertices);
      this.drawPolygon(ctx, beforeDraft, w, h, scale, {
        stroke: '#38bdf8',
        fill: null,
        dashed: true,
        noLabels: true
      });
    }

    // 3. Wynik przekształcenia (liczony od oryginału)
    const transformed = window.PaintTransform2D.applyToPoints(preview, this.vertices);
    this.drawPolygon(ctx, transformed, w, h, scale, {
      stroke: '#7c3aed',
      fill: 'rgba(124, 58, 237, 0.22)',
      dashed: false,
      prefix: 'P′'
    });

    // 4. Punkt odniesienia (dla skalowania i obrotu)
    this.drawPivot(ctx, w, h, scale);
  }
};
