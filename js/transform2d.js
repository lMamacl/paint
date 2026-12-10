/**
 * js/transform2d.js
 * Matematyka przekształceń geometrycznych 2D we współrzędnych jednorodnych (Ćwiczenie 8):
 * macierze 3×3, własne mnożenie macierzy, stosowanie do wektora [x, y, 1], składanie
 * sekwencji przekształceń, złożenie T(p)·M·T(−p) dla obrotu i skalowania wokół punktu
 * oraz przeliczenie układu matematycznego (oś Y w górę, początek w środku) na ekran.
 *
 * ZAKRES: czyste funkcje bez DOM-u i bez gotowych funkcji przekształceń (DOMMatrix, ctx.rotate itp.).
 * Moduł jest testowany bezpośrednio w Node (tests/transform2d.test.js).
 */
(function () {
  'use strict';

  /** Gotowe figury startowe we współrzędnych matematycznych (środek kanwy = (0, 0), oś Y w górę). */
  const PRESETS = {
    triangle: [
      { x: 0, y: 90 },
      { x: -80, y: -50 },
      { x: 80, y: -50 }
    ],
    rectangle: [
      { x: -80, y: 50 },
      { x: 80, y: 50 },
      { x: 80, y: -50 },
      { x: -80, y: -50 }
    ]
  };

  function finiteOr(v, fallback) {
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  }

  /** Normalizuje −0 oraz bardzo małe błędy zmiennoprzecinkowe (np. sin(180°) ≈ 1e−16) do 0. */
  function cleanZero(v) {
    return Math.abs(v) < 1e-10 ? 0 : v;
  }

  // ───────────────────────── macierze bazowe 3×3 ─────────────────────────

  /** Macierz jednostkowa I (brak przekształcenia). */
  function identity() {
    return [
      1, 0, 0,
      0, 1, 0,
      0, 0, 1
    ];
  }

  /** Macierz przesunięcia T(tx, ty). */
  function translation(tx, ty) {
    return [
      1, 0, finiteOr(tx, 0),
      0, 1, finiteOr(ty, 0),
      0, 0, 1
    ];
  }

  /** Macierz skalowania S(sx, sy) względem początku układu (0, 0). */
  function scaling(sx, sy) {
    return [
      finiteOr(sx, 1), 0, 0,
      0, finiteOr(sy, 1), 0,
      0, 0, 1
    ];
  }

  /**
   * Macierz obrotu R(α) wokół początku układu (0, 0).
   * Dodatni kąt α (w stopniach) oznacza obrót przeciwnie do ruchu wskazówek zegara (CCW)
   * w układzie matematycznym (oś Y skierowana w górę).
   */
  function rotation(angleDeg) {
    const rad = (finiteOr(angleDeg, 0) * Math.PI) / 180;
    const c = cleanZero(Math.cos(rad));
    const s = cleanZero(Math.sin(rad));
    return [
      c, -s, 0,
      s,  c, 0,
      0,  0, 1
    ];
  }

  /** Macierz odbicia względem osi X: (x, y) → (x, −y). */
  function reflectionX() {
    return [
      1,  0, 0,
      0, -1, 0,
      0,  0, 1
    ];
  }

  /** Macierz odbicia względem osi Y: (x, y) → (−x, y). */
  function reflectionY() {
    return [
      -1, 0, 0,
       0, 1, 0,
       0, 0, 1
    ];
  }

  // ───────────────────────── mnożenie i składanie ─────────────────────────

  /** Własne mnożenie dwóch macierzy 3×3: C = A · B. */
  function multiply(A, B) {
    const out = new Array(9);
    for (let r = 0; r < 3; r++) {
      const r3 = r * 3;
      for (let c = 0; c < 3; c++) {
        out[r3 + c] = cleanZero(
          A[r3] * B[c] +
          A[r3 + 1] * B[3 + c] +
          A[r3 + 2] * B[6 + c]
        );
      }
    }
    return out;
  }

  /**
   * Przekształcenie względem dowolnego punktu odniesienia p = (px, py)
   * realizowane przez złożenie macierzy: T(p) · M · T(−p).
   */
  function aroundPoint(M, px, py) {
    const x = finiteOr(px, 0);
    const y = finiteOr(py, 0);
    return multiply(translation(x, y), multiply(M, translation(-x, -y)));
  }

  /** Buduje macierz 3×3 dla pojedynczego kroku przekształcenia. */
  function matrixForStep(step) {
    if (!step) return identity();
    if (step.type === 'translate') return translation(step.tx, step.ty);
    if (step.type === 'scale') return aroundPoint(scaling(step.sx, step.sy), step.px, step.py);
    if (step.type === 'rotate') return aroundPoint(rotation(step.angle), step.px, step.py);
    if (step.type === 'reflectX') return reflectionX();
    if (step.type === 'reflectY') return reflectionY();
    return identity();
  }

  /**
   * Składa listę przekształceń w jedną macierz wypadkową.
   * Przekształcenia stosowane są do figury w kolejności od pierwszego (indeks 0) do ostatniego,
   * więc przy wektorach kolumnowych mnożymy z lewej strony: M = M_n · … · M_2 · M_1.
   * Pusta lista daje macierz jednostkową I.
   */
  function compose(steps) {
    let total = identity();
    if (!steps || steps.length === 0) return total;
    for (let i = 0; i < steps.length; i++) {
      total = multiply(matrixForStep(steps[i]), total);
    }
    return total;
  }

  /** Mnoży macierz 3×3 przez wektor jednorodny [x, y, 1]^T i zwraca nowy punkt {x, y}. */
  function applyToPoint(M, p) {
    const x = M[0] * p.x + M[1] * p.y + M[2];
    const y = M[3] * p.x + M[4] * p.y + M[5];
    const w = M[6] * p.x + M[7] * p.y + M[8];
    if (w !== 0 && w !== 1) {
      return { x: cleanZero(x / w), y: cleanZero(y / w) };
    }
    return { x: cleanZero(x), y: cleanZero(y) };
  }

  /** Stosuje macierz M do wszystkich wierzchołków figury (zawsze liczone od oryginału). */
  function applyToPoints(M, points) {
    if (!points) return [];
    const out = new Array(points.length);
    for (let i = 0; i < points.length; i++) {
      out[i] = applyToPoint(M, points[i]);
    }
    return out;
  }

  // ───────────────────────── przeliczenie układu współrzędnych ─────────────────────────

  /**
   * Przelicza współrzędne matematyczne (początek (0,0) w środku kanwy, oś Y w górę)
   * na współrzędne pikselowe ekranu/kanwy (początek w lewym górnym rogu, oś Y w dół).
   */
  function mathToScreen(x, y, width, height) {
    return {
      x: width / 2 + x,
      y: height / 2 - y
    };
  }

  /**
   * Przelicza współrzędne pikselowe kanwy (oś Y w dół) na współrzędne matematyczne
   * (początek (0,0) w środku kanwy, oś Y w górę).
   */
  function screenToMath(sx, sy, width, height) {
    return {
      x: sx - width / 2,
      y: height / 2 - sy
    };
  }

  /** Czytelny opis pojedynczego kroku do wyświetlenia na liście przekształceń. */
  function formatStep(step) {
    const num = (v) => {
      const n = cleanZero(finiteOr(v, 0));
      return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
    };
    if (step.type === 'translate') return `Przesunięcie (${num(step.tx)}, ${num(step.ty)})`;
    if (step.type === 'scale') return `Skalowanie (${num(step.sx)}, ${num(step.sy)}) wokół (${num(step.px)}, ${num(step.py)})`;
    if (step.type === 'rotate') return `Obrót ${num(step.angle)}° wokół (${num(step.px)}, ${num(step.py)})`;
    if (step.type === 'reflectX') return 'Odbicie względem osi X';
    if (step.type === 'reflectY') return 'Odbicie względem osi Y';
    return 'Przekształcenie';
  }

  const api = {
    PRESETS,
    identity,
    translation,
    scaling,
    rotation,
    reflectionX,
    reflectionY,
    multiply,
    aroundPoint,
    matrixForStep,
    compose,
    applyToPoint,
    applyToPoints,
    mathToScreen,
    screenToMath,
    formatStep
  };

  if (typeof window !== 'undefined') {
    window.PaintTransform2D = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
