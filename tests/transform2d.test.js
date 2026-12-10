/**
 * tests/transform2d.test.js
 * Testy przekształceń geometrycznych 2D w układzie współrzędnych jednorodnych 3×3 (Ćwiczenie 8).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../js/transform2d.js');

const approx = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} !== ${b}`);

test('pusta lista przekształceń daje macierz jednostkową i nie zmienia figury', () => {
  const M = T.compose([]);
  assert.deepEqual(M, T.identity());
  const pts = T.PRESETS.triangle;
  assert.deepEqual(T.applyToPoints(M, pts), pts);
});

test('przesunięcie o wektor (tx, ty)', () => {
  const M = T.translation(30, -15);
  const p = T.applyToPoint(M, { x: 10, y: 20 });
  assert.deepEqual(p, { x: 40, y: 5 });
});

test('skalowanie względem punktu odniesienia T(p)·S·T(−p) oraz skalowanie o 0', () => {
  // Punkt (10, 10) skalowany ×2 względem (10, 10) pozostaje na miejscu
  const M = T.aroundPoint(T.scaling(2, 3), 10, 10);
  assert.deepEqual(T.applyToPoint(M, { x: 10, y: 10 }), { x: 10, y: 10 });
  // Punkt (15, 12) → (10 + 5*2, 10 + 2*3) = (20, 16)
  assert.deepEqual(T.applyToPoint(M, { x: 15, y: 12 }), { x: 20, y: 16 });

  // Skalowanie o 0 nie powoduje błędu i ściąga figurę do punktu odniesienia
  const M0 = T.aroundPoint(T.scaling(0, 0), 25, -10);
  const res = T.applyToPoints(M0, T.PRESETS.rectangle);
  res.forEach((pt) => assert.deepEqual(pt, { x: 25, y: -10 }));
});

test('obrót CCW w układzie matematycznym, wokół punktu oraz obrót o 360°', () => {
  // +90° (CCW): (10, 0) → (0, 10)
  const R90 = T.rotation(90);
  const p90 = T.applyToPoint(R90, { x: 10, y: 0 });
  approx(p90.x, 0);
  approx(p90.y, 10);

  // Obrót o +90° wokół punktu (5, 5): (15, 5) → (5, 15)
  const Rp = T.aroundPoint(T.rotation(90), 5, 5);
  const pp = T.applyToPoint(Rp, { x: 15, y: 5 });
  approx(pp.x, 5);
  approx(pp.y, 15);

  // Obrót o 360° przywraca figurę wyjściową
  const R360 = T.compose([{ type: 'rotate', angle: 360, px: 12, py: -8 }]);
  const out = T.applyToPoints(R360, T.PRESETS.triangle);
  out.forEach((pt, i) => {
    approx(pt.x, T.PRESETS.triangle[i].x);
    approx(pt.y, T.PRESETS.triangle[i].y);
  });
});

test('odbicie względem osi X i Y oraz dwukrotne odbicie przywraca oryginał', () => {
  assert.deepEqual(T.applyToPoint(T.reflectionX(), { x: 12, y: 34 }), { x: 12, y: -34 });
  assert.deepEqual(T.applyToPoint(T.reflectionY(), { x: 12, y: 34 }), { x: -12, y: 34 });

  const doubleX = T.compose([{ type: 'reflectX' }, { type: 'reflectX' }]);
  assert.deepEqual(T.applyToPoints(doubleX, T.PRESETS.rectangle), T.PRESETS.rectangle);

  const doubleY = T.compose([{ type: 'reflectY' }, { type: 'reflectY' }]);
  assert.deepEqual(T.applyToPoints(doubleY, T.PRESETS.rectangle), T.PRESETS.rectangle);
});

test('kolejność składania: lista stosowana od pierwszego do ostatniego (brak przemienności)', () => {
  const p = { x: 10, y: 0 };
  // Najpierw przesunięcie o (+10, 0) → (20, 0), potem obrót o 90° → (0, 20)
  const M1 = T.compose([
    { type: 'translate', tx: 10, ty: 0 },
    { type: 'rotate', angle: 90, px: 0, py: 0 }
  ]);
  const r1 = T.applyToPoint(M1, p);
  approx(r1.x, 0);
  approx(r1.y, 20);

  // Odwrotna kolejność: najpierw obrót o 90° → (0, 10), potem przesunięcie (+10, 0) → (10, 10)
  const M2 = T.compose([
    { type: 'rotate', angle: 90, px: 0, py: 0 },
    { type: 'translate', tx: 10, ty: 0 }
  ]);
  const r2 = T.applyToPoint(M2, p);
  approx(r2.x, 10);
  approx(r2.y, 10);
});

test('przeliczenie układu matematycznego (oś Y w górę, środek kanwy) na ekran i z powrotem', () => {
  const w = 1024;
  const h = 640;
  assert.deepEqual(T.mathToScreen(0, 0, w, h), { x: 512, y: 320 });
  // Dodatnie Y w układzie matematycznym leży WYŻEJ (mniejsze sy na ekranie)
  assert.deepEqual(T.mathToScreen(100, 50, w, h), { x: 612, y: 270 });
  assert.deepEqual(T.screenToMath(612, 270, w, h), { x: 100, y: 50 });
});
