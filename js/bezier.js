/**
 * js/bezier.js
 * Matematyka krzywej Béziera dowolnego stopnia (algorytm de Casteljau), hit-testing
 * punktów kontrolnych oraz zapis/odczyt pliku tekstowego (Ćwiczenie 7).
 *
 * ZAKRES: czyste funkcje bez zależności od DOM-u i kanwy — testowane w Node (tests/bezier.test.js).
 * Żadne gotowe funkcje do liczenia ani rysowania krzywych nie są używane.
 */
(function () {
  'use strict';

  /** Stopień krzywej Béziera: liczba punktów − 1, albo null przy zerze punktów. */
  function degree(points) {
    return points && points.length > 0 ? points.length - 1 : null;
  }

  /**
   * Algorytm de Casteljau: wyznacza punkt na krzywej Béziera dla parametru t ∈ [0, 1]
   * przez kolejne kroki interpolacji liniowej P_i^(k) = (1 − t)·P_i^(k−1) + t·P_{i+1}^(k−1).
   * Działa stabilnie dla dowolnego stopnia krzywej (także ≥ 10 punktów).
   * @param {{x:number, y:number}[]} points
   * @param {number} t
   * @returns {{x:number, y:number}|null}
   */
  function deCasteljau(points, t) {
    if (!points || points.length === 0) return null;
    if (points.length === 1) return { x: points[0].x, y: points[0].y };

    const n = points.length;
    const work = points.map((p) => ({ x: p.x, y: p.y }));
    const oneMinusT = 1 - t;

    for (let k = 1; k < n; k++) {
      for (let i = 0; i < n - k; i++) {
        work[i] = {
          x: oneMinusT * work[i].x + t * work[i + 1].x,
          y: oneMinusT * work[i].y + t * work[i + 1].y
        };
      }
    }
    return work[0];
  }

  /**
   * Wylicza N + 1 punktów krzywej do narysowania łamanej z N odcinków.
   * Gwarantuje dokładny początek w pierwszym punkcie i koniec w ostatnim punkcie kontrolnym.
   * Dla N = 1 zwraca [pierwszy, ostatni]; dla 1 punktu — [punkt]; dla 0 — [].
   * @param {{x:number, y:number}[]} points
   * @param {number} segments  liczba odcinków N ≥ 1
   * @returns {{x:number, y:number}[]}
   */
  function samplePoints(points, segments) {
    if (!points || points.length === 0) return [];
    if (points.length === 1) return [{ x: points[0].x, y: points[0].y }];

    const n = Math.max(1, Math.floor(Number(segments)) || 1);
    const result = [];
    for (let i = 0; i <= n; i++) {
      if (i === 0) {
        result.push({ x: points[0].x, y: points[0].y });
      } else if (i === n) {
        const last = points[points.length - 1];
        result.push({ x: last.x, y: last.y });
      } else {
        result.push(deCasteljau(points, i / n));
      }
    }
    return result;
  }

  /** Zwraca indeks punktu kontrolnego leżącego w promieniu `radius` od (x, y) albo −1. */
  function hitTest(points, x, y, radius) {
    const r2 = radius * radius;
    for (let i = points.length - 1; i >= 0; i--) {
      const dx = points[i].x - x;
      const dy = points[i].y - y;
      if (dx * dx + dy * dy <= r2) return i;
    }
    return -1;
  }

  /** Prostokąt otaczający zbiór punktów (do wyznaczenia obszaru Dirty Rect w historii). */
  function bounds(points) {
    if (!points || points.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    let minX = points[0].x;
    let minY = points[0].y;
    let maxX = points[0].x;
    let maxY = points[0].y;
    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  }

  /**
   * Zapis punktów do tekstu w wymaganym formacie:
   * pierwsza linia = liczba punktów n, kolejne n linii = „x y”.
   */
  function serialize(points) {
    const list = points || [];
    const lines = [String(list.length)];
    for (let i = 0; i < list.length; i++) {
      lines.push(`${list[i].x} ${list[i].y}`);
    }
    return lines.join('\n') + '\n';
  }

  /**
   * Odczyt punktów z tekstu w formacie „n” w pierwszej linii oraz „x y” w kolejnych n liniach.
   * Rzuca czytelny Error w razie błędnego formatu.
   */
  function parse(text) {
    if (typeof text !== 'string') throw new Error('Niepoprawna zawartość pliku.');
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
    if (lines.length === 0) throw new Error('Plik jest pusty.');

    if (!/^\d+$/.test(lines[0])) {
      throw new Error('Pierwsza linia pliku musi zawierać całkowitą liczbę punktów n (≥ 0).');
    }
    const n = parseInt(lines[0], 10);
    if (lines.length - 1 < n) {
      throw new Error(`Zadeklarowano ${n} punktów, ale w pliku jest tylko ${lines.length - 1} linii współrzędnych.`);
    }

    const points = [];
    for (let i = 1; i <= n; i++) {
      const parts = lines[i].split(/\s+/);
      if (parts.length !== 2) {
        throw new Error(`Linia ${i + 1}: oczekiwano dwóch liczb „x y”, otrzymano „${lines[i]}”.`);
      }
      const x = Number(parts[0].replace(',', '.'));
      const y = Number(parts[1].replace(',', '.'));
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        throw new Error(`Linia ${i + 1}: niepoprawne współrzędne „${lines[i]}”.`);
      }
      points.push({ x, y });
    }
    return points;
  }

  const api = {
    degree,
    deCasteljau,
    samplePoints,
    hitTest,
    bounds,
    serialize,
    parse
  };

  if (typeof window !== 'undefined') {
    window.PaintBezier = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
