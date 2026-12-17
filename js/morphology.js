/**
 * js/morphology.js
 * Operatory morfologiczne na obrazach binarnych (Ćwiczenie 9):
 * erozja, dylatacja, otwarcie, zamknięcie i gradient morfologiczny z obsługą iteracji (1–10)
 * oraz dowolnych elementów strukturalnych o nieparzystych wymiarach (3×3, 5×5).
 *
 * REGUŁY:
 *  - obraz binarny: 1 (255, biały) = obiekt, 0 (0, czarny) = tło,
 *  - środek elementu strukturalnego jest punktem odniesienia; liczą się tylko jedynki,
 *  - piksele poza granicami obrazu są czarne (0), więc obiekty przy brzegu kurczą się przy erozji,
 *  - wynik zawsze liczony jest do nowej tablicy z obrazu wejściowego (nigdy w miejscu),
 *  - dylatacja używa elementu ODBITEGO względem środka (dylatacja Minkowskiego): dla elementów
 *    symetrycznych (kwadraty, krzyż) wynik jest identyczny z definicją „co najmniej jeden biały pod
 *    jedynkami”, a dla niesymetrycznych elementów własnych zapewnia własności otwarcia (wynik ⊆ wejście)
 *    i zamknięcia (wejście ⊆ wynik); bez odbicia obie operacje przesuwałyby obiekty,
 *  - element pusty (same zera) nie definiuje operacji — każda funkcja zwraca wtedy kopię wejścia
 *    (panel blokuje taki przypadek komunikatem).
 *
 * ZAKRES: czyste funkcje bez DOM-u — testowane w Node (tests/morphology.test.js).
 */
(function () {
  'use strict';

  const ELEMENTS = {
    square3: {
      label: 'Kwadrat 3×3',
      size: 3,
      grid: [
        1, 1, 1,
        1, 1, 1,
        1, 1, 1
      ]
    },
    cross3: {
      label: 'Krzyż 3×3',
      size: 3,
      grid: [
        0, 1, 0,
        1, 1, 1,
        0, 1, 0
      ]
    },
    square5: {
      label: 'Kwadrat 5×5',
      size: 5,
      grid: new Array(25).fill(1)
    }
  };

  function imageOps() {
    if (typeof window !== 'undefined' && window.PaintImageOps) return window.PaintImageOps;
    if (typeof require === 'function') return require('./imageOps.js');
    throw new Error('PaintMorphology: brak modułu PaintImageOps (załaduj js/imageOps.js wcześniej).');
  }

  function createLike(width, height) {
    if (typeof ImageData !== 'undefined') {
      return new ImageData(width, height);
    }
    return { width, height, data: new Uint8ClampedArray(width * height * 4) };
  }

  // ───────────────────────── konwersja i statystyki ─────────────────────────

  /**
   * Zamienia obraz RGBA na maskę binarną Uint8Array(w * h) o wartościach 0 (tło) i 1 (obiekt).
   * Najpierw liczy skalę szarości (lumaOf z Ćw. 3), potem stosuje próg T i opcjonalne odwrócenie.
   */
  function toBinaryMask(src, threshold, invert) {
    const n = src.width * src.height;
    const mask = new Uint8Array(n);
    const s = src.data;
    const lumaOf = imageOps().lumaOf;
    const t = typeof threshold === 'number' && Number.isFinite(threshold) ? threshold : 128;

    for (let i = 0; i < n; i++) {
      const idx = i * 4;
      const y = lumaOf(s[idx], s[idx + 1], s[idx + 2]);
      const white = y >= t ? 1 : 0;
      mask[i] = invert ? (1 - white) : white;
    }
    return mask;
  }

  /** Konwertuje maskę binarną (0/1) z powrotem na ImageData (0 lub 255 w R, G, B; alfa = 255). */
  function maskToImageData(mask, width, height) {
    const out = createLike(width, height);
    const d = out.data;
    for (let i = 0; i < mask.length; i++) {
      const v = mask[i] ? 255 : 0;
      const idx = i * 4;
      d[idx] = v;
      d[idx + 1] = v;
      d[idx + 2] = v;
      d[idx + 3] = 255;
    }
    return out;
  }

  /**
   * Odczytuje maskę z obrazu, który JUŻ jest binarny (każdy piksel szary 0 lub 255).
   * Zwraca null, jeśli choć jeden piksel ma inną wartość — wtedy obraz trzeba progować.
   * Używane po zmianach historii, aby nie progować (i nie odwracać) ponownie wyniku morfologii.
   */
  function maskFromBinaryImage(src) {
    const n = src.width * src.height;
    const d = src.data;
    const mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const j = i * 4;
      const r = d[j];
      if ((r !== 0 && r !== 255) || d[j + 1] !== r || d[j + 2] !== r) return null;
      mask[i] = r === 255 ? 1 : 0;
    }
    return mask;
  }

  /** Porównanie dwóch obrazów RGBA piksel po pikselu (ten sam rozmiar i identyczne dane). */
  function imagesEqual(a, b) {
    if (!a || !b || a.width !== b.width || a.height !== b.height) return false;
    const da = a.data;
    const db = b.data;
    if (da.length !== db.length) return false;
    for (let i = 0; i < da.length; i++) {
      if (da[i] !== db[i]) return false;
    }
    return true;
  }

  /** Porównanie dwóch masek binarnych. */
  function masksEqual(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  }

  /** Zwraca odwróconą kopię maski binarnej (0 ↔ 1). */
  function invertMask(mask) {
    const out = new Uint8Array(mask.length);
    for (let i = 0; i < mask.length; i++) {
      out[i] = mask[i] ? 0 : 1;
    }
    return out;
  }

  /** Zlicza białe piksele (wartość 1) w masce binarnej. */
  function countWhite(mask) {
    let count = 0;
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] === 1) count++;
    }
    return count;
  }

  // ───────────────────────── element strukturalny ─────────────────────────

  /**
   * Wyciąga listę przesunięć (dx, dy) względem środka elementu wyłącznie dla pól równych 1.
   * Dzięki temu w pętli morfologicznej sprawdzamy tylko aktywne pozycje elementu.
   */
  function extractOffsets(size, grid) {
    const half = Math.floor(size / 2);
    const offsets = [];
    for (let gy = 0; gy < size; gy++) {
      for (let gx = 0; gx < size; gx++) {
        if (grid[gy * size + gx]) {
          offsets.push({ dx: gx - half, dy: gy - half });
        }
      }
    }
    return offsets;
  }

  /** Czy element strukturalny nie ma żadnej jedynki (operacja byłaby nieokreślona). */
  function isEmptyElement(grid) {
    if (!grid) return true;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i]) return false;
    }
    return true;
  }

  // ───────────────────────── erozja i dylatacja ─────────────────────────

  /**
   * Erozja binarna: piksel wyniku = 1 tylko wtedy, gdy WSZYSTKIE piksele pod jedynkami elementu
   * leżą wewnątrz obrazu i mają wartość 1. Piksele poza obrazem traktowane są jako czarne (0).
   */
  function erode(mask, width, height, size, grid) {
    const offsets = extractOffsets(size, grid);
    if (offsets.length === 0) return mask.slice();

    const out = new Uint8Array(width * height);
    const count = offsets.length;

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        let allWhite = 1;
        for (let k = 0; k < count; k++) {
          const nx = x + offsets[k].dx;
          const ny = y + offsets[k].dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height || mask[ny * width + nx] === 0) {
            allWhite = 0;
            break;
          }
        }
        out[row + x] = allWhite;
      }
    }
    return out;
  }

  /**
   * Dylatacja binarna: piksel wyniku = 1, gdy CO NAJMNIEJ JEDEN piksel pod jedynkami ODBITEGO
   * elementu (przesunięcia −dx, −dy) leży wewnątrz obrazu i ma wartość 1. Piksele poza obrazem
   * są czarne (0). Dla elementów symetrycznych odbicie niczego nie zmienia.
   */
  function dilate(mask, width, height, size, grid) {
    const offsets = extractOffsets(size, grid);
    if (offsets.length === 0) return mask.slice();

    const out = new Uint8Array(width * height);
    const count = offsets.length;

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        let anyWhite = 0;
        for (let k = 0; k < count; k++) {
          const nx = x - offsets[k].dx;
          const ny = y - offsets[k].dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height && mask[ny * width + nx] === 1) {
            anyWhite = 1;
            break;
          }
        }
        out[row + x] = anyWhite;
      }
    }
    return out;
  }

  function clampIterations(k) {
    const n = Math.floor(Number(k));
    if (!Number.isFinite(n) || n < 1) return 1;
    return Math.min(10, n);
  }

  function erodeN(mask, width, height, size, grid, iterations) {
    const k = clampIterations(iterations);
    let cur = mask;
    for (let i = 0; i < k; i++) {
      cur = erode(cur, width, height, size, grid);
    }
    return cur;
  }

  function dilateN(mask, width, height, size, grid, iterations) {
    const k = clampIterations(iterations);
    let cur = mask;
    for (let i = 0; i < k; i++) {
      cur = dilate(cur, width, height, size, grid);
    }
    return cur;
  }

  // ───────────────────────── otwarcie, zamknięcie, gradient ─────────────────────────

  /** Otwarcie (k iteracji): k razy erozja, a następnie k razy dylatacja tym samym elementem. */
  function open(mask, width, height, size, grid, iterations) {
    const eroded = erodeN(mask, width, height, size, grid, iterations);
    return dilateN(eroded, width, height, size, grid, iterations);
  }

  /** Zamknięcie (k iteracji): k razy dylatacja, a następnie k razy erozja tym samym elementem. */
  function close(mask, width, height, size, grid, iterations) {
    const dilated = dilateN(mask, width, height, size, grid, iterations);
    return erodeN(dilated, width, height, size, grid, iterations);
  }

  /** Gradient morfologiczny: dylatacja minus erozja (piksel biały, gdy w dylatacji 1, a w erozji 0). */
  function gradient(mask, width, height, size, grid, iterations) {
    if (isEmptyElement(grid)) return mask.slice();
    const dilated = dilateN(mask, width, height, size, grid, iterations);
    const eroded = erodeN(mask, width, height, size, grid, iterations);
    const out = new Uint8Array(mask.length);
    for (let i = 0; i < mask.length; i++) {
      out[i] = dilated[i] === 1 && eroded[i] === 0 ? 1 : 0;
    }
    return out;
  }

  /** Uruchamia wskazany operator morfologiczny na masce binarnej. */
  function apply(op, mask, width, height, size, grid, iterations) {
    if (op === 'erode') return erodeN(mask, width, height, size, grid, iterations);
    if (op === 'dilate') return dilateN(mask, width, height, size, grid, iterations);
    if (op === 'open') return open(mask, width, height, size, grid, iterations);
    if (op === 'close') return close(mask, width, height, size, grid, iterations);
    if (op === 'gradient') return gradient(mask, width, height, size, grid, iterations);
    return mask.slice();
  }

  const api = {
    ELEMENTS,
    toBinaryMask,
    maskToImageData,
    countWhite,
    invertMask,
    maskFromBinaryImage,
    imagesEqual,
    masksEqual,
    extractOffsets,
    isEmptyElement,
    erode,
    dilate,
    erodeN,
    dilateN,
    open,
    close,
    gradient,
    apply
  };

  if (typeof window !== 'undefined') {
    window.PaintMorphology = api;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})();
