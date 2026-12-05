// WORDLOOM — pure game logic (no DOM).
// Works as a classic browser script (window.WordloomLogic) and in Node (module.exports).
(function (global) {
  'use strict';

  // ---- seeded PRNG (mulberry32) — deterministic boards & cards ----
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- letters weighted by English frequency (x10, rounded) ----
  const LETTER_FREQ = {
    a: 82, b: 15, c: 28, d: 43, e: 127, f: 22, g: 20, h: 61, i: 70, j: 2,
    k: 8, l: 40, m: 24, n: 67, o: 75, p: 19, q: 1, r: 60, s: 63, t: 91,
    u: 28, v: 10, w: 24, x: 2, y: 20, z: 1,
  };
  const LETTER_BAG = [];
  for (const [letter, weight] of Object.entries(LETTER_FREQ)) {
    for (let i = 0; i < weight; i++) LETTER_BAG.push(letter);
  }

  function randomLetter(rng) {
    return LETTER_BAG[Math.floor(rng() * LETTER_BAG.length)];
  }

  // ---- 5x5 board helpers ----
  const SIZE = 5;

  function idx(r, c) { return r * SIZE + c; }

  function neighbors(i) {
    const r = Math.floor(i / SIZE), c = i % SIZE, out = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE) out.push(idx(nr, nc));
      }
    }
    return out;
  }

  // DFS: can `word` be spelled on `board` (25 letters) via adjacent tiles, no reuse?
  // Returns the tile path (array of indices) or null.
  function findPath(word, board) {
    const w = String(word).toLowerCase();
    if (w.length < 1 || w.length > 25) return null;
    const used = new Array(25).fill(false);
    function search(cell, k, path) {
      if (board[cell] !== w[k]) return null;
      if (k === w.length - 1) return path.concat(cell);
      used[cell] = true;
      for (const n of neighbors(cell)) {
        if (!used[n] && board[n] === w[k + 1]) {
          const r = search(n, k + 1, path.concat(cell));
          if (r) return r;
        }
      }
      used[cell] = false;
      return null;
    }
    for (let i = 0; i < 25; i++) {
      if (board[i] === w[0]) {
        used.fill(false);
        const p = search(i, 0, []);
        if (p) return p;
      }
    }
    return null;
  }

  // Random self-avoiding walk of n tiles; null if it gets stuck.
  function randomWalk(rng, n) {
    const start = Math.floor(rng() * 25);
    const path = [start];
    const seen = new Set([start]);
    let cur = start;
    for (let k = 1; k < n; k++) {
      const opts = neighbors(cur).filter((x) => !seen.has(x));
      if (opts.length === 0) return null;
      cur = opts[Math.floor(rng() * opts.length)];
      seen.add(cur);
      path.push(cur);
    }
    return path;
  }

  // Generate a board: hide 2-3 real dictionary words as paths, fill the rest
  // with frequency-weighted random letters. Seeded words are findable by construction.
  function generateBoard(rng, dict) {
    const long = dict.filter((w) => w.length >= 4 && w.length <= 6);
    const board = new Array(25).fill(null);
    const seeds = [];
    let attempts = 0;
    while (seeds.length < 3 && attempts < 60) {
      attempts++;
      const w = long[Math.floor(rng() * long.length)];
      if (seeds.indexOf(w) !== -1) continue;
      const path = randomWalk(rng, w.length);
      if (!path) continue;
      let ok = true;
      for (let i = 0; i < w.length; i++) {
        const cell = path[i];
        if (board[cell] !== null && board[cell] !== w[i]) { ok = false; break; }
      }
      if (!ok) continue;
      for (let i = 0; i < w.length; i++) board[path[i]] = w[i];
      seeds.push(w);
    }
    for (let i = 0; i < 25; i++) {
      if (board[i] === null) board[i] = randomLetter(rng);
    }
    return { board: board, seeds: seeds };
  }

  // Gravity: clear `removed` tiles, let letters above fall, new letters drop in on top.
  function applyGravity(board, removed, rng) {
    return applyGravityWithBonus(board, removed, rng, null).board;
  }

  function applyGravityWithBonus(board, removed, rng, bonus) {
    const b = board.slice();
    const bn = bonus ? bonus.slice() : new Array(25).fill(null);
    for (const cell of removed) { b[cell] = null; bn[cell] = null; }
    for (let c = 0; c < SIZE; c++) {
      const col = [];
      for (let r = SIZE - 1; r >= 0; r--) {
        const v = b[idx(r, c)];
        if (v !== null) col.push({ letter: v, bonus: bn[idx(r, c)] });
      }
      for (let r = SIZE - 1, k = 0; r >= 0; r--, k++) {
        if (k < col.length) {
          b[idx(r, c)] = col[k].letter;
          bn[idx(r, c)] = col[k].bonus;
        } else {
          b[idx(r, c)] = randomLetter(rng);
          bn[idx(r, c)] = null;
        }
      }
    }
    return { board: b, bonus: bn };
  }

  // ---- Loom Cards: the twist. Every word you submit must match the active card. ----
  const CARDS = [
    { id: 'any3', name: 'ANY 3+', desc: 'Any word, 3 letters or more', bonus: 0, test: (w) => w.length >= 3 },
    { id: 'four', name: 'FOUR PLAY', desc: 'A word of 4+ letters', bonus: 10, test: (w) => w.length >= 4 },
    { id: 'five', name: 'FIVE ALIVE', desc: 'A word of 5+ letters', bonus: 25, test: (w) => w.length >= 5 },
    { id: 'six', name: 'SIX SHOOTER', desc: 'A word of exactly 6 letters', bonus: 50, test: (w) => w.length === 6 },
    { id: 'starts-s', name: 'S-WEAVE', desc: 'Starts with the letter S', bonus: 15, test: (w) => w[0] === 's' },
    { id: 'ends-ed', name: 'PAST TENSE', desc: 'Ends in -ED', bonus: 20, test: (w) => w.endsWith('ed') },
    { id: 'ends-ing', name: 'IN PROGRESS', desc: 'Ends in -ING', bonus: 25, test: (w) => w.endsWith('ing') },
    { id: 'ends-er', name: 'THE DOER', desc: 'Ends in -ER', bonus: 15, test: (w) => w.endsWith('er') },
    { id: 'double', name: 'DOUBLE TROUBLE', desc: 'Contains a double letter (LL, EE, …)', bonus: 20, test: (w) => /(.)\1/.test(w) },
    { id: 'qu', name: 'QU QUANDARY', desc: 'Contains QU', bonus: 30, test: (w) => w.indexOf('qu') !== -1 },
    { id: 'no-e', name: 'NO E', desc: 'No letter E anywhere', bonus: 20, test: (w) => w.indexOf('e') === -1 },
    { id: 'bookends', name: 'BOOKENDS', desc: 'Starts and ends with the same letter', bonus: 25, test: (w) => w[0] === w[w.length - 1] },
  ];

  function drawCard(rng, excludeId) {
    const pool = CARDS.filter((c) => c.id !== excludeId);
    return pool[Math.floor(rng() * pool.length)];
  }

  // A card is playable only if some dictionary word matching it is spellable
  // on the current board. Draw cards in random order until one is playable;
  // fall back to ANY 3+, which any live board satisfies.
  function hasPlayableWord(board, dict, card) {
    for (const w of dict) {
      if (card.test(w) && findPath(w, board)) return true;
    }
    return false;
  }

  function drawPlayableCard(rng, board, dict, excludeId) {
    const pool = CARDS.filter((c) => c.id !== excludeId);
    const order = pool.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
    }
    for (const c of order) {
      if (hasPlayableWord(board, dict, c)) return c;
    }
    return CARDS[0];
  }

  // Scoring: length x10 + card bonus, times the streak multiplier (up to x5).
  // opts.double (a x2 bonus tile in the word) doubles the points.
  function scoreWord(word, card, chain, opts) {
    const base = word.length * 10 + (card ? card.bonus : 0);
    const mult = Math.min(5, 1 + 0.5 * (chain - 1));
    let points = Math.round(base * mult);
    if (opts && opts.double) points *= 2;
    return { points: points, base: base, mult: mult, doubled: !!(opts && opts.double) };
  }

  // Wild tile: `pathLetters` is an array of letters where '★' stands for any
  // letter. Returns the best dictionary word consistent with the fixed letters:
  // one that also matches `card` if any exists, else the first dictionary
  // match, else null. (The caller still enforces the card test on the result.)
  function resolveWild(pathLetters, dict, card) {
    const n = pathLetters.length;
    let fallback = null;
    for (const w of dict) {
      if (w.length !== n) continue;
      let ok = true;
      for (let i = 0; i < n; i++) {
        if (pathLetters[i] !== '★' && pathLetters[i] !== w[i]) { ok = false; break; }
      }
      if (!ok) continue;
      if (card && card.test(w)) return { word: w, matchedCard: true };
      if (fallback === null) fallback = { word: w, matchedCard: false };
    }
    return fallback;
  }

  // How many dictionary words are spellable on this board (solver / test helper).
  function countFindable(board, dict, maxLen) {
    let n = 0;
    const sample = [];
    for (const w of dict) {
      if (maxLen && w.length > maxLen) continue;
      if (findPath(w, board)) {
        n++;
        if (sample.length < 12) sample.push(w);
      }
    }
    return { count: n, sample: sample };
  }

  const api = {
    mulberry32: mulberry32,
    SIZE: SIZE,
    randomLetter: randomLetter,
    neighbors: neighbors,
    findPath: findPath,
    randomWalk: randomWalk,
    generateBoard: generateBoard,
    applyGravity: applyGravity,
    applyGravityWithBonus: applyGravityWithBonus,
    resolveWild: resolveWild,
    CARDS: CARDS,
    drawCard: drawCard,
    drawPlayableCard: drawPlayableCard,
    hasPlayableWord: hasPlayableWord,
    scoreWord: scoreWord,
    countFindable: countFindable,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.WordloomLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
