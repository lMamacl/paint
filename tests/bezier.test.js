/**
 * tests/bezier.test.js
 * Testy krzywej Béziera dowolnego stopnia (de Casteljau), próbkowania, hit-testingu
 * oraz zapisu/odczytu pliku tekstowego (Ćwiczenie 7).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../js/bezier.js');

test('stopień krzywej: liczba punktów − 1, a dla 0 punktów null', () => {
  assert.equal(B.degree([]), null);
  assert.equal(B.degree([{ x: 0, y: 0 }]), 0);
  assert.equal(B.degree([{ x: 0, y: 0 }, { x: 10, y: 10 }]), 1);
  assert.equal(B.degree(new Array(10).fill({ x: 0, y: 0 })), 9);
});

test('de Casteljau: krzywa sześcienna z zadania wykładowego dla t = 1/2', () => {
  const pts = [{ x: 0, y: -2 }, { x: 2, y: 4 }, { x: 16, y: 8 }, { x: 24, y: 0 }];
  const mid = B.deCasteljau(pts, 0.5);
  assert.equal(mid.x, 9.75);
  assert.equal(mid.y, 4.25);
});

test('samplePoints: 0 punktów, 1 punkt, 2 punkty, N = 1 oraz końce krzywej', () => {
  assert.deepEqual(B.samplePoints([], 50), []);
  assert.deepEqual(B.samplePoints([{ x: 5, y: 7 }], 50), [{ x: 5, y: 7 }]);

  const line = B.samplePoints([{ x: 10, y: 20 }, { x: 30, y: 40 }], 4);
  assert.equal(line.length, 5);
  assert.deepEqual(line[0], { x: 10, y: 20 });
  assert.deepEqual(line[2], { x: 20, y: 30 });
  assert.deepEqual(line[4], { x: 30, y: 40 });

  // N = 1: odcinek łączący pierwszy i ostatni punkt kontrolny
  const n1 = B.samplePoints([{ x: 0, y: 0 }, { x: 50, y: 100 }, { x: 100, y: 0 }], 1);
  assert.deepEqual(n1, [{ x: 0, y: 0 }, { x: 100, y: 0 }]);
});

test('krzywa wysokiego stopnia (10 punktów = stopień 9): zaczyna i kończy się w P0 i P9', () => {
  const pts = Array.from({ length: 10 }, (_, i) => ({ x: i * 20, y: (i % 2) * 100 }));
  assert.equal(B.degree(pts), 9);
  const sampled = B.samplePoints(pts, 100);
  assert.equal(sampled.length, 101);
  assert.deepEqual(sampled[0], pts[0]);
  assert.deepEqual(sampled[100], pts[9]);
  assert.ok(sampled.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
});

test('hitTest: trafia w najbliższy punkt w promieniu i wybiera ostatni przy nakładaniu', () => {
  const pts = [{ x: 10, y: 10 }, { x: 12, y: 12 }, { x: 100, y: 100 }];
  assert.equal(B.hitTest(pts, 12, 12, 9), 1);
  assert.equal(B.hitTest(pts, 105, 100, 9), 2);
  assert.equal(B.hitTest(pts, 50, 50, 9), -1);
});

test('zapis i odczyt (serialize / parse): format n + n linii „x y” oraz błędy formatu', () => {
  const pts = [{ x: 10, y: 20 }, { x: 30.5, y: 40.25 }, { x: 100, y: 0 }];
  const text = B.serialize(pts);
  assert.equal(text, '3\n10 20\n30.5 40.25\n100 0\n');
  assert.deepEqual(B.parse(text), pts);
  assert.deepEqual(B.parse('0\n'), []);

  assert.throws(() => B.parse(''), /pusty/);
  assert.throws(() => B.parse('abc\n1 2'), /liczbę punktów/);
  assert.throws(() => B.parse('3\n1 2\n3 4'), /tylko 2/);
  assert.throws(() => B.parse('1\n10 20 30'), /oczekiwano dwóch/);
  assert.throws(() => B.parse('1\n10 xyz'), /niepoprawne/);
});
