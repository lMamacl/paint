/**
 * tests/morphology.test.js
 * Testy operatorów morfologicznych na obrazach binarnych (Ćwiczenie 9):
 * erozja, dylatacja, otwarcie, zamknięcie, gradient, iteracje, reguła brzegu i statystyki.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/morphology.js');

const maskFrom = (rows) => new Uint8Array(rows.flat());

test('erozja i reguła czarnego brzegu: kwadrat 3×3 kurczy 3×3 do środka i ścina brzegi', () => {
  // Obraz 5×5 z kwadratem 3×3 białych pikseli w środku
  const src = maskFrom([
    [0, 0, 0, 0, 0],
    [0, 1, 1, 1, 0],
    [0, 1, 1, 1, 0],
    [0, 1, 1, 1, 0],
    [0, 0, 0, 0, 0]
  ]);
  const se = M.ELEMENTS.square3;
  const out = M.erode(src, 5, 5, se.size, se.grid);
  assert.equal(M.countWhite(src), 9);
  assert.equal(M.countWhite(out), 1);
  assert.equal(out[2 * 5 + 2], 1);

  // Obraz w całości biały 3×3: brzegi dotykają czarnej strefy poza obrazem, zostaje tylko środek
  const full = new Uint8Array(9).fill(1);
  const fullEroded = M.erode(full, 3, 3, se.size, se.grid);
  assert.equal(M.countWhite(fullEroded), 1);
  assert.equal(fullEroded[4], 1);
});

test('dylatacja: krzyż 3×3 rozszerza pojedynczy piksel do 5 pikseli w krzyżu', () => {
  const src = maskFrom([
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 1, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0]
  ]);
  const se = M.ELEMENTS.cross3;
  const out = M.dilate(src, 5, 5, se.size, se.grid);
  assert.equal(M.countWhite(out), 5);
  assert.equal(out[1 * 5 + 2], 1);
  assert.equal(out[2 * 5 + 1], 1);
  assert.equal(out[2 * 5 + 2], 1);
  assert.equal(out[2 * 5 + 3], 1);
  assert.equal(out[3 * 5 + 2], 1);
  // Narożniki sąsiedztwa pozostają 0
  assert.equal(out[1 * 5 + 1], 0);
});

test('otwarcie usuwa pojedynczą białą plamkę, zachowując większy kwadrat 3×3', () => {
  const src = maskFrom([
    [0, 0, 0, 0, 0, 0, 0],
    [0, 1, 1, 1, 0, 0, 0],
    [0, 1, 1, 1, 0, 1, 0],
    [0, 1, 1, 1, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0]
  ]);
  const se = M.ELEMENTS.square3;
  const out = M.open(src, 7, 5, se.size, se.grid, 1);
  assert.equal(M.countWhite(src), 10);
  assert.equal(M.countWhite(out), 9); // kwadrat 3×3 został, kropka zniknęła
  assert.equal(out[2 * 7 + 5], 0);
});

test('zamknięcie wypełnia pojedynczą czarną dziurę wewnątrz białego obiektu', () => {
  const src = maskFrom([
    [0, 0, 0, 0, 0],
    [0, 1, 1, 1, 0],
    [0, 1, 0, 1, 0],
    [0, 1, 1, 1, 0],
    [0, 0, 0, 0, 0]
  ]);
  const se = M.ELEMENTS.square3;
  const out = M.close(src, 5, 5, se.size, se.grid, 1);
  assert.equal(M.countWhite(src), 8);
  assert.equal(M.countWhite(out), 9);
  assert.equal(out[2 * 5 + 2], 1);
});

test('gradient morfologiczny zwraca kontur obiektu (dylatacja minus erozja)', () => {
  const src = maskFrom([
    [0, 0, 0, 0, 0],
    [0, 1, 1, 1, 0],
    [0, 1, 1, 1, 0],
    [0, 1, 1, 1, 0],
    [0, 0, 0, 0, 0]
  ]);
  const se = M.ELEMENTS.square3;
  const out = M.gradient(src, 5, 5, se.size, se.grid, 1);
  // Dylatacja 3×3 w 5×5 daje pełne 5×5 (25), erozja daje środek (1) → 25 − 1 = 24
  assert.equal(M.countWhite(out), 24);
  assert.equal(out[2 * 5 + 2], 0);
});

test('iteracje k > 1: otwarcie z k=2 to 2 erozje, a potem 2 dylatacje', () => {
  const src = new Uint8Array(7 * 7);
  // Kwadrat 5×5 w środku 7×7
  for (let y = 1; y <= 5; y++) {
    for (let x = 1; x <= 5; x++) src[y * 7 + x] = 1;
  }
  const se = M.ELEMENTS.square3;
  const opened2 = M.open(src, 7, 7, se.size, se.grid, 2);
  const manual = M.dilateN(M.erodeN(src, 7, 7, se.size, se.grid, 2), 7, 7, se.size, se.grid, 2);
  assert.deepEqual(Array.from(opened2), Array.from(manual));
  assert.equal(M.countWhite(opened2), 25);
});

test('pusty element strukturalny (same zera) zwraca kopię wejścia bez błędu, nie modyfikuje wejścia', () => {
  const src = maskFrom([[1, 0], [0, 1]]);
  const copy = src.slice();
  const empty = new Array(9).fill(0);
  const out = M.erode(src, 2, 2, 3, empty);
  assert.deepEqual(Array.from(out), Array.from(copy));
  assert.deepEqual(Array.from(src), Array.from(copy));
});

test('zamknięcie przy brzegu: obiekt dotykający brzegu kurczy się od brzegu (piksele poza obrazem są czarne)', () => {
  // Pas 3 kolumn dotykający lewego, górnego i dolnego brzegu obrazu 5×5
  const src = maskFrom([
    [1, 1, 1, 0, 0],
    [1, 1, 1, 0, 0],
    [1, 1, 1, 0, 0],
    [1, 1, 1, 0, 0],
    [1, 1, 1, 0, 0]
  ]);
  const se = M.ELEMENTS.square3;
  const out = M.close(src, 5, 5, se.size, se.grid, 1);
  assert.deepEqual(Array.from(out), [
    0, 0, 0, 0, 0,
    0, 1, 1, 0, 0,
    0, 1, 1, 0, 0,
    0, 1, 1, 0, 0,
    0, 0, 0, 0, 0
  ]);
});

test('dylatacja przy brzegu: piksel w narożniku rośnie tylko do wnętrza obrazu', () => {
  const src = new Uint8Array(4 * 4);
  src[0] = 1;
  const se = M.ELEMENTS.square3;
  const out = M.dilate(src, 4, 4, se.size, se.grid);
  assert.equal(M.countWhite(out), 4);
  assert.deepEqual([out[0], out[1], out[4], out[5]], [1, 1, 1, 1]);
});

test('erozja krzyżem 3×3 różni się od erozji kwadratem 3×3', () => {
  const plus = maskFrom([
    [0, 0, 0, 0, 0],
    [0, 0, 1, 0, 0],
    [0, 1, 1, 1, 0],
    [0, 0, 1, 0, 0],
    [0, 0, 0, 0, 0]
  ]);
  const byCross = M.erode(plus, 5, 5, 3, M.ELEMENTS.cross3.grid);
  const bySquare = M.erode(plus, 5, 5, 3, M.ELEMENTS.square3.grid);
  assert.equal(M.countWhite(byCross), 1);
  assert.equal(byCross[2 * 5 + 2], 1);
  assert.equal(M.countWhite(bySquare), 0);
});

test('kwadrat 5×5: erozja bloku 5×5 zostawia środek, dylatacja piksela daje 25 pikseli', () => {
  const se = M.ELEMENTS.square5;
  const block = new Uint8Array(7 * 7);
  for (let y = 1; y <= 5; y++) {
    for (let x = 1; x <= 5; x++) block[y * 7 + x] = 1;
  }
  const eroded = M.erode(block, 7, 7, se.size, se.grid);
  assert.equal(M.countWhite(eroded), 1);
  assert.equal(eroded[3 * 7 + 3], 1);

  const dot = new Uint8Array(7 * 7);
  dot[3 * 7 + 3] = 1;
  assert.equal(M.countWhite(M.dilate(dot, 7, 7, se.size, se.grid)), 25);
});

test('element niesymetryczny: dylatacja z odbiciem, otwarcie ⊆ wejście, wejście ⊆ zamknięcie', () => {
  // Element: środek + prawy sąsiad
  const asym = [0, 0, 0, 0, 1, 1, 0, 0, 0];

  // Dylatacja Minkowskiego: piksel p daje {p, p+1}
  const dot = new Uint8Array(7);
  dot[3] = 1;
  assert.deepEqual(Array.from(M.dilate(dot, 7, 1, 3, asym)), [0, 0, 0, 1, 1, 0, 0]);

  const src = new Uint8Array([0, 0, 1, 1, 1, 0, 0, 1, 0, 1, 1, 0]);
  const w = src.length;
  const opened = M.open(src, w, 1, 3, asym, 1);
  const closed = M.close(src, w, 1, 3, asym, 1);
  assert.ok(opened.every((v, i) => !v || src[i] === 1), 'otwarcie nie może dodawać pikseli');
  assert.ok(src.every((v, i) => !v || closed[i] === 1), 'zamknięcie nie może usuwać pikseli');
  // Pojedynczy piksel (szerokość 1 < szerokości elementu) znika przy otwarciu, przerwa 1 px jest wypełniona przy zamknięciu
  assert.equal(opened[7], 0);
  assert.equal(closed[8], 1);
});

test('żadna operacja nie modyfikuje maski wejściowej', () => {
  const src = maskFrom([
    [0, 1, 1, 0],
    [1, 1, 1, 1],
    [0, 1, 0, 1],
    [1, 1, 1, 0]
  ]);
  const copy = Array.from(src);
  for (const op of ['erode', 'dilate', 'open', 'close', 'gradient']) {
    M.apply(op, src, 4, 4, 3, M.ELEMENTS.square3.grid, 2);
    assert.deepEqual(Array.from(src), copy, op);
  }
});

test('liczba iteracji jest przycinana do zakresu 1–10', () => {
  const se = M.ELEMENTS.square3;
  const dot = new Uint8Array(41 * 41);
  dot[20 * 41 + 20] = 1;
  const white = (k) => M.countWhite(M.dilateN(dot, 41, 41, se.size, se.grid, k));
  assert.equal(white(0), 9);
  assert.equal(white(-3), 9);
  assert.equal(white(NaN), 9);
  assert.equal(white(undefined), 9);
  assert.equal(white(1.9), 9);
  assert.equal(white(11), 21 * 21);
  assert.equal(white(10), 21 * 21);
});

test('gradient z k=2: kontur o grubości wynikającej z 2 dylatacji i 2 erozji', () => {
  const src = new Uint8Array(9 * 9);
  for (let y = 2; y <= 6; y++) {
    for (let x = 2; x <= 6; x++) src[y * 9 + x] = 1;
  }
  const se = M.ELEMENTS.square3;
  const out = M.gradient(src, 9, 9, se.size, se.grid, 2);
  // dylatacja ×2 → 9×9 = 81, erozja ×2 → 1 piksel → 80
  assert.equal(M.countWhite(out), 80);
  assert.equal(out[4 * 9 + 4], 0);
});

test('pusty element: isEmptyElement i spójny wynik wszystkich operacji (kopia wejścia)', () => {
  const src = maskFrom([[1, 0], [0, 1]]);
  const empty = new Array(9).fill(0);
  assert.equal(M.isEmptyElement(empty), true);
  assert.equal(M.isEmptyElement(M.ELEMENTS.cross3.grid), false);
  for (const op of ['erode', 'dilate', 'open', 'close', 'gradient']) {
    assert.deepEqual(Array.from(M.apply(op, src, 2, 2, 3, empty, 1)), [1, 0, 0, 1], op);
  }
});

test('maskFromBinaryImage rozpoznaje obraz binarny i odrzuca szarości oraz kolory', () => {
  const bin = { width: 2, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255]) };
  assert.deepEqual(Array.from(M.maskFromBinaryImage(bin)), [0, 1]);
  const gray = { width: 1, height: 1, data: new Uint8ClampedArray([128, 128, 128, 255]) };
  assert.equal(M.maskFromBinaryImage(gray), null);
  const red = { width: 1, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255]) };
  assert.equal(M.maskFromBinaryImage(red), null);

  // Wynik morfologii zapisany na kanwę odczytuje się bez zmian (bez ponownego odwracania)
  const mask = new Uint8Array([1, 0, 1, 1, 0, 0]);
  const roundTrip = M.maskFromBinaryImage(M.maskToImageData(mask, 3, 2));
  assert.ok(M.masksEqual(roundTrip, mask));
});

test('imagesEqual i masksEqual', () => {
  const a = { width: 1, height: 1, data: new Uint8ClampedArray([1, 2, 3, 255]) };
  const b = { width: 1, height: 1, data: new Uint8ClampedArray([1, 2, 3, 255]) };
  const c = { width: 1, height: 1, data: new Uint8ClampedArray([1, 2, 4, 255]) };
  assert.equal(M.imagesEqual(a, b), true);
  assert.equal(M.imagesEqual(a, c), false);
  assert.equal(M.imagesEqual(a, null), false);
  assert.equal(M.masksEqual(new Uint8Array([1, 0]), new Uint8Array([1, 0])), true);
  assert.equal(M.masksEqual(new Uint8Array([1, 0]), new Uint8Array([0, 0])), false);
  assert.equal(M.masksEqual(new Uint8Array([1]), new Uint8Array([1, 0])), false);
});

test('invertMask zwraca odwróconą kopię maski bez modyfikacji wejścia', () => {
  const src = new Uint8Array([0, 1, 1, 0, 1]);
  const inv = M.invertMask(src);
  assert.deepEqual(Array.from(inv), [1, 0, 0, 1, 0]);
  assert.deepEqual(Array.from(src), [0, 1, 1, 0, 1]);
});

test('toBinaryMask z odwróceniem i maskToImageData', () => {
  const data = new Uint8ClampedArray([
    0, 0, 0, 255,       // czarny (Y=0)
    255, 255, 255, 255  // biały (Y=255)
  ]);
  const img = { width: 2, height: 1, data };
  assert.deepEqual(Array.from(M.toBinaryMask(img, 128, false)), [0, 1]);
  assert.deepEqual(Array.from(M.toBinaryMask(img, 128, true)), [1, 0]);

  const rebuilt = M.maskToImageData(new Uint8Array([0, 1]), 2, 1);
  assert.equal(rebuilt.data[0], 0);
  assert.equal(rebuilt.data[4], 255);
  assert.equal(rebuilt.data[7], 255);
});
