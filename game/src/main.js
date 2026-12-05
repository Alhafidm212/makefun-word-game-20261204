// WORDLOOM v2 — DOM UI + state machine. Classic script, no network, no libraries.
// The wordplay: every word you submit must match the active Loom Card pattern.
// v2: visible tapestry + thread, streak multiplier to x5, bonus tiles (x2 / wild),
// +5s for long words, 3-step onboarding, warm woven palette.
(function () {
  'use strict';

  const L = window.WordloomLogic;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot'); // start | play | chain | end (deterministic screenshot staging)
  const GAME_SECONDS = 120;
  const TIME_BONUS_CAP = 30; // total extra seconds earnable per game
  const CHAIN_CAP = 9; // streak count at which the x5 multiplier maxes out

  const CARD_COLORS = {
    any3: '#e8a93c', four: '#c96f4a', five: '#8fae6b', six: '#d96a7a',
    'starts-s': '#f2cc8f', 'ends-ed': '#81b29a', 'ends-ing': '#e07a5f', 'ends-er': '#a3b18a',
    double: '#b56576', qu: '#6a994e', 'no-e': '#dda15e', bookends: '#bc6c25',
  };
  const CARD_SHORT = {
    any3: 'ANY', four: '4+', five: '5+', six: '6!', 'starts-s': 'S-',
    'ends-ed': '-ED', 'ends-ing': '-ING', 'ends-er': '-ER', double: '×2',
    qu: 'QU', 'no-e': 'NO E', bookends: 'A-A',
  };

  // ---- state ----
  const state = {
    seed: 0,
    rng: null,
    board: [],
    seeds: [],
    bonus: new Array(25).fill(null), // per-tile: null | '2x' | 'wild'
    card: null,
    selection: [], // tile indices in order
    usedWords: new Set(),
    found: [], // {word, points, card, cardId}
    patternsLit: new Set(), // card ids completed at least once
    score: 0,
    chain: 1, // streak count: consecutive woven words (1 = no streak)
    bestStreak: 1,
    best: null, // {word, points}
    timeLeft: GAME_SECONDS,
    timeBonusTotal: 0,
    phase: 'start', // start | play | end
    timerId: null,
    shuffles: 0,
    fresh: new Set(), // tiles that just dropped in (cascade animation)
  };
  let threadHold = false; // keep the woven thread visible briefly after a submit

  function seedForGame() {
    const s = params.get('seed');
    if (s !== null) return parseInt(s, 10) >>> 0;
    if (shot) return 20261204; // deterministic screenshots
    return (Math.random() * 0xffffffff) >>> 0;
  }

  function streakMult() {
    return Math.min(5, 1 + 0.5 * (state.chain - 1));
  }

  function newGame() {
    state.seed = seedForGame();
    state.rng = L.mulberry32(state.seed);
    const gen = L.generateBoard(state.rng, WORDS);
    state.board = gen.board;
    state.seeds = gen.seeds;
    state.bonus = new Array(25).fill(null);
    state.card = L.drawPlayableCard(state.rng, state.board, WORDS, null);
    state.selection = [];
    state.usedWords = new Set();
    state.found = [];
    state.patternsLit = new Set();
    state.score = 0;
    state.chain = 1;
    state.bestStreak = 1;
    state.best = null;
    state.timeLeft = GAME_SECONDS;
    state.timeBonusTotal = 0;
    state.phase = 'play';
    state.shuffles = 0;
    state.fresh = new Set();
    stopTimer();
    state.timerId = setInterval(tick, 1000);
    renderAll();
    setMessage('Spell a word that matches the Loom Card. Tap adjacent tiles!');
  }

  function stopTimer() {
    if (state.timerId !== null) { clearInterval(state.timerId); state.timerId = null; }
  }

  function tick() {
    if (state.phase !== 'play') return;
    state.timeLeft--;
    renderTimer();
    if (state.timeLeft <= 0) endGame();
  }

  // ---- selection ----
  function tilePos(i) { return { r: Math.floor(i / 5), c: i % 5 }; }

  function isAdjacent(a, b) {
    const pa = tilePos(a), pb = tilePos(b);
    return Math.abs(pa.r - pb.r) <= 1 && Math.abs(pa.c - pb.c) <= 1 && a !== b;
  }

  function pathLetters() {
    return state.selection.map((i) => (state.bonus[i] === 'wild' ? '★' : state.board[i]));
  }

  function currentWord() {
    return pathLetters().join('');
  }

  function selectTile(i) {
    if (state.phase !== 'play') return;
    const sel = state.selection;
    if (sel.length > 0 && sel[sel.length - 1] === i) {
      sel.pop(); // backtrack
    } else if (sel.indexOf(i) !== -1) {
      return; // already used in this word — no reuse
    } else if (sel.length === 0) {
      sel.push(i);
    } else if (isAdjacent(sel[sel.length - 1], i)) {
      sel.push(i);
    } else {
      state.selection = [i]; // restart from this tile
    }
    renderBoard();
    renderWordBar();
  }

  function clearSelection() {
    state.selection = [];
    renderBoard();
    renderWordBar();
  }

  // ---- bonus tiles ----
  function spawnBonusTile() {
    const free = [];
    for (let i = 0; i < 25; i++) if (!state.bonus[i]) free.push(i);
    if (free.length === 0) return null;
    const i = free[Math.floor(state.rng() * free.length)];
    const type = state.rng() < 0.5 ? '2x' : 'wild';
    state.bonus[i] = type;
    return type;
  }

  // ---- submit ----
  function submitWord() {
    if (state.phase !== 'play') return;
    const letters = pathLetters();
    const hasWild = letters.indexOf('★') !== -1;
    let word = currentWord();
    if (word.length < 3) {
      setMessage('Too short — words need at least 3 letters.', 'bad');
      return;
    }
    if (hasWild) {
      const resolved = L.resolveWild(letters, WORDS, state.card);
      if (!resolved) {
        setMessage('No word fits that path — the ★ could not complete a word.', 'bad');
        failChain();
        clearSelection();
        return;
      }
      word = resolved.word; // the wild tile stands for the missing letter
    }
    if (!WORD_SET.has(word)) {
      setMessage('"' + word.toUpperCase() + '" is not in the dictionary.', 'bad');
      failChain();
      clearSelection();
      return;
    }
    if (state.usedWords.has(word)) {
      setMessage('You already wove "' + word.toUpperCase() + '". Try a new one!', 'bad');
      failChain();
      clearSelection();
      return;
    }
    if (!state.card.test(word)) {
      setMessage('"' + word.toUpperCase() + '" does not match the card: ' + state.card.name + ' — ' + state.card.desc + '.', 'bad');
      failChain();
      clearSelection();
      return;
    }
    // success!
    const usesDouble = state.selection.some((i) => state.bonus[i] === '2x');
    const result = L.scoreWord(word, state.card, state.chain, { double: usesDouble });
    state.score += result.points;
    state.usedWords.add(word);
    const entry = { word: word, points: result.points, card: state.card.name, cardId: state.card.id };
    state.found.push(entry);
    state.patternsLit.add(state.card.id);
    if (!state.best || result.points > state.best.points) state.best = entry;
    if (state.chain > state.bestStreak) state.bestStreak = state.chain;

    // Long words buy time: +5s, up to +30s total per game.
    let timeNote = '';
    if (word.length >= 5 && state.timeBonusTotal < TIME_BONUS_CAP) {
      const add = Math.min(5, TIME_BONUS_CAP - state.timeBonusTotal);
      state.timeLeft += add;
      state.timeBonusTotal += add;
      timeNote = ' +' + add + 's';
      popup('+' + add + 's', 'time', 58);
    }

    const removed = state.selection.slice();
    const before = state.board.slice();
    const res = L.applyGravityWithBonus(state.board, removed, state.rng, state.bonus);
    state.board = res.board;
    state.bonus = res.bonus;
    state.selection = [];
    // Cascade: tiles whose letter changed drop in with a staggered animation.
    state.fresh = new Set();
    for (let i = 0; i < 25; i++) if (res.board[i] !== before[i]) state.fresh.add(i);
    setTimeout(() => { state.fresh.clear(); renderBoard(); }, 550);

    state.chain = Math.min(state.chain + 1, CHAIN_CAP);
    state.card = L.drawPlayableCard(state.rng, state.board, WORDS, state.card.id);

    // Every 3rd woven word spawns a bonus tile.
    let bonusNote = '';
    if (state.found.length % 3 === 0) {
      const t = spawnBonusTile();
      if (t) bonusNote = t === 'wild' ? ' A ★ wild tile appeared!' : ' A ×2 tile appeared!';
    }

    // Hold the woven thread on screen while it flashes, then clear it.
    const svg = $('thread-svg');
    threadHold = true;
    if (svg) svg.classList.add('flash');
    setTimeout(() => { threadHold = false; if (svg) svg.classList.remove('flash'); drawThread(); }, 450);

    popup('+' + result.points, '', 38);
    setMessage(
      '+' + result.points + ' — "' + word.toUpperCase() + '" (' + entry.card +
      ', ×' + result.mult + ' streak)' + (result.doubled ? ' ×2 tile!' : '') +
      timeNote + '!' + bonusNote,
      'good',
    );
    renderAll();
  }

  function failChain() {
    if (state.chain > 1) {
      state.chain = 1;
      renderStreak();
    }
  }

  // ---- card / shuffle ----
  function skipCard() {
    if (state.phase !== 'play') return;
    state.card = L.drawPlayableCard(state.rng, state.board, WORDS, state.card.id);
    state.chain = 1;
    clearSelection();
    setMessage('New card: ' + state.card.name + '. Streak reset.', 'info');
    renderAll();
  }

  function shuffleBoard() {
    if (state.phase !== 'play') return;
    state.score = Math.max(0, state.score - 20);
    state.shuffles++;
    const gen = L.generateBoard(state.rng, WORDS);
    state.board = gen.board;
    state.seeds = gen.seeds;
    state.bonus = new Array(25).fill(null);
    state.fresh = new Set(Array.from({ length: 25 }, (_, i) => i));
    setTimeout(() => { state.fresh.clear(); renderBoard(); }, 550);
    clearSelection();
    setMessage('Board shuffled (-20 pts). Fresh letters, fresh chances!', 'info');
    renderAll();
  }

  // ---- end ----
  function endGame() {
    stopTimer();
    state.phase = 'end';
    state.selection = [];
    renderAll();
    $('end-score').textContent = state.score;
    $('end-words').textContent = state.found.length;
    $('end-best').textContent = state.best
      ? state.best.word.toUpperCase() + ' (+' + state.best.points + ')'
      : '—';
    $('end-streak').textContent = '×' + streakMult() + ' (' + (state.bestStreak - 1) + ' in a row)';
    $('end-patterns').textContent = state.patternsLit.size + '/12';
    const list = $('end-list');
    list.innerHTML = '';
    const sorted = state.found.slice().sort((a, b) => b.points - a.points);
    for (const f of sorted) {
      const li = document.createElement('li');
      li.textContent = f.word.toUpperCase() + '  +' + f.points + '  (' + f.card + ')';
      list.appendChild(li);
    }
    $('overlay-end').classList.add('show');
  }

  // ---- rendering ----
  function renderAll() {
    renderBoard();
    renderCard();
    renderScore();
    renderStreak();
    renderTimer();
    renderWordBar();
    renderFound();
    renderTapestry();
    renderPatterns();
    $('overlay-start').classList.toggle('show', state.phase === 'start');
    $('overlay-end').classList.toggle('show', state.phase === 'end');
  }

  function renderBoard() {
    const grid = $('board');
    if (grid.children.length === 0) {
      for (let i = 0; i < 25; i++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tile';
        b.setAttribute('aria-label', 'tile ' + (i + 1));
        b.addEventListener('click', () => selectTile(i));
        grid.appendChild(b);
      }
    }
    for (let i = 0; i < 25; i++) {
      const t = grid.children[i];
      const isWild = state.bonus[i] === 'wild';
      t.textContent = isWild ? '★' : (state.board[i] || '?').toUpperCase();
      t.classList.toggle('sel', state.selection.indexOf(i) !== -1);
      const pos = state.selection.indexOf(i);
      t.classList.toggle('last', pos !== -1 && pos === state.selection.length - 1);
      t.classList.toggle('bonus2x', state.bonus[i] === '2x');
      t.classList.toggle('wild', isWild);
      const fresh = state.fresh.has(i);
      t.classList.toggle('fresh', fresh);
      t.style.animationDelay = fresh ? (Math.floor(i / 5) * 45) + 'ms' : '';
    }
    drawThread();
  }

  // The golden thread: an SVG path through the selected tiles' centers.
  function drawThread() {
    const svg = $('thread-svg');
    const wrap = $('board-wrap');
    const board = $('board');
    if (!svg || !wrap || !board) return;
    if (threadHold) return;
    const sel = state.selection;
    if (sel.length === 0) { svg.innerHTML = ''; return; }
    const wrapRect = wrap.getBoundingClientRect();
    const pts = sel.map((i) => {
      const r = board.children[i].getBoundingClientRect();
      return { x: r.left - wrapRect.left + r.width / 2, y: r.top - wrapRect.top + r.height / 2 };
    });
    svg.setAttribute('viewBox', '0 0 ' + wrapRect.width + ' ' + wrapRect.height);
    let d = 'M ' + pts[0].x.toFixed(1) + ' ' + pts[0].y.toFixed(1);
    for (let k = 1; k < pts.length; k++) d += ' L ' + pts[k].x.toFixed(1) + ' ' + pts[k].y.toFixed(1);
    let html = '<path d="' + d + '"/>';
    for (const p of pts) html += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4"/>';
    svg.innerHTML = html;
  }

  function popup(text, kind, topPct) {
    const box = $('popups');
    if (!box) return;
    const el = document.createElement('div');
    el.className = 'popup' + (kind ? ' ' + kind : '');
    el.textContent = text;
    if (topPct) el.style.top = topPct + '%';
    box.appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }

  function renderTapestry() {
    const t = $('tapestry');
    if (!t) return;
    t.innerHTML = '';
    const recent = state.found.slice(-8);
    if (recent.length === 0) {
      const s = document.createElement('span');
      s.className = 'empty';
      s.textContent = 'Your woven words will hang here, thread by thread.';
      t.appendChild(s);
      return;
    }
    for (const f of recent) {
      const chip = document.createElement('span');
      chip.className = 'thread-chip';
      chip.textContent = f.word.toUpperCase();
      chip.style.background = CARD_COLORS[f.cardId] || '#e8a93c';
      t.appendChild(chip);
    }
  }

  function renderPatterns() {
    const box = $('patterns');
    if (!box) return;
    if (box.children.length === 0) {
      for (const c of L.CARDS) {
        const cell = document.createElement('div');
        cell.className = 'pattern-cell';
        cell.textContent = CARD_SHORT[c.id] || c.name;
        cell.title = c.name + ' — ' + c.desc;
        box.appendChild(cell);
      }
    }
    for (let i = 0; i < L.CARDS.length; i++) {
      box.children[i].classList.toggle('lit', state.patternsLit.has(L.CARDS[i].id));
    }
    const pc = $('patterns-count');
    if (pc) pc.textContent = state.patternsLit.size + '/12';
  }

  function renderCard() {
    const c = state.card;
    if (!c) return;
    $('card-name').textContent = c.name;
    $('card-desc').textContent = c.desc;
    $('card-bonus').textContent = '+' + c.bonus + ' bonus';
  }

  function renderScore() { $('score').textContent = state.score; }

  function renderStreak() {
    const el = $('streak');
    if (!el) return;
    const mult = streakMult();
    const shown = Number.isInteger(mult) ? String(mult) : mult.toFixed(1);
    el.innerHTML = '×' + shown + (state.chain > 1
      ? ' <small>' + (state.chain - 1) + ' in a row</small>'
      : '');
    el.classList.toggle('hot', state.chain >= 4);
  }

  function renderTimer() {
    const t = Math.max(0, state.timeLeft);
    const m = Math.floor(t / 60), s = t % 60;
    $('timer').textContent = m + ':' + String(s).padStart(2, '0');
    $('timer').classList.toggle('low', t <= 15);
  }

  function renderWordBar() {
    const w = currentWord();
    $('word').textContent = w ? w.toUpperCase() : '—';
    $('word').classList.toggle('empty', !w);
    $('submit').disabled = state.phase !== 'play' || w.length < 3;
  }

  function renderFound() {
    const list = $('found-list');
    list.innerHTML = '';
    for (const f of state.found.slice(-8).reverse()) {
      const li = document.createElement('li');
      li.textContent = f.word.toUpperCase() + '  +' + f.points;
      list.appendChild(li);
    }
    $('found-count').textContent = state.found.length;
  }

  function setMessage(text, kind) {
    const m = $('message');
    m.textContent = text;
    m.className = 'message' + (kind ? ' ' + kind : '');
  }

  // ---- onboarding: 3 steps, dismissible, never blocking ----
  function showStep(n) {
    for (let i = 1; i <= 3; i++) {
      const el = $('step-' + i);
      if (el) el.classList.toggle('active', i === n);
    }
    const dots = $('step-dots');
    if (dots) dots.innerHTML = [1, 2, 3].map((i) => (i === n ? '<b>●</b>' : '○')).join(' ');
  }

  function startGame() {
    $('overlay-start').classList.remove('show');
    showStep(1);
    newGame();
  }

  // ---- deterministic screenshot staging (?shot=...) ----
  function stageShot() {
    if (!shot) return;
    // Highest-bonus card a word matches (so scripted plays always score).
    const bestCardFor = (word) => {
      let best = null;
      for (const c of L.CARDS) {
        if (c.test(word) && (!best || c.bonus > best.bonus)) best = c;
      }
      return best;
    };
    // A dictionary word on the board that matches the current card.
    const pickMatching = () => {
      for (const w of WORDS) {
        if (!state.card.test(w) || state.usedWords.has(w)) continue;
        const p = L.findPath(w, state.board);
        if (p) return { word: w, path: p };
      }
      return null;
    };
    if (shot === 'start') {
      state.phase = 'start';
      state.seed = 20261204;
      state.rng = L.mulberry32(state.seed);
      const gen = L.generateBoard(state.rng, WORDS);
      state.board = gen.board;
      state.seeds = gen.seeds;
      state.card = L.drawPlayableCard(state.rng, state.board, WORDS, null);
      renderAll();
      setMessage('Spell a word that matches the Loom Card. Tap adjacent tiles!');
    } else if (shot === 'play' || shot === 'chain' || shot === 'end') {
      newGame();
      stopTimer(); // screenshots never show a running clock
      // Play the seeded words for real, so the shot shows genuine game state.
      const seeds = state.seeds.slice();
      const plays = shot === 'play' ? 0 : shot === 'chain' ? 3 : 4;
      for (let k = 0; k < plays && k < seeds.length; k++) {
        const w = seeds[k];
        const card = bestCardFor(w);
        if (card) state.card = card;
        const path = L.findPath(w, state.board);
        if (!path) continue;
        state.selection = path.slice();
        submitWord();
      }
      // A skipped word still changed the card: re-render so the DOM matches state.
      renderAll();
      if (shot === 'play' || shot === 'chain') {
        // Select a word that matches the current card, tiles lit + word bar filled.
        const m = pickMatching();
        if (m) { state.selection = m.path.slice(); renderBoard(); renderWordBar(); }
      } else if (shot === 'end') {
        state.timeLeft = 0;
        endGame();
      }
    }
    // Let the browser paint, then signal readiness to the screenshot harness.
    requestAnimationFrame(() => {
      setTimeout(() => { window.__shotReady = true; }, 60);
    });
  }

  // ---- wire up ----
  document.addEventListener('DOMContentLoaded', () => {
    $('next-1').addEventListener('click', () => showStep(2));
    $('next-2').addEventListener('click', () => showStep(3));
    $('skip-1').addEventListener('click', startGame);
    $('skip-2').addEventListener('click', startGame);
    $('start-btn').addEventListener('click', startGame);
    $('again-btn').addEventListener('click', () => { $('overlay-end').classList.remove('show'); newGame(); });
    $('submit').addEventListener('click', submitWord);
    $('clear').addEventListener('click', clearSelection);
    $('skip').addEventListener('click', skipCard);
    $('shuffle').addEventListener('click', shuffleBoard);
    $('newgame').addEventListener('click', newGame);
    document.addEventListener('keydown', (e) => {
      if (state.phase !== 'play') return;
      if (e.key === 'Enter') submitWord();
      else if (e.key === 'Escape' || e.key === 'Backspace') clearSelection();
    });
    if (shot) {
      stageShot();
    } else {
      state.phase = 'start';
      state.seed = seedForGame();
      state.rng = L.mulberry32(state.seed);
      const gen = L.generateBoard(state.rng, WORDS);
      state.board = gen.board;
      state.seeds = gen.seeds;
      state.card = L.drawPlayableCard(state.rng, state.board, WORDS, null);
      renderAll();
    }
    // Test hook: live game state for scripted playthroughs.
    window.__game = {
      state: state,
      submit: submitWord,
      select: selectTile,
      clear: clearSelection,
      newGame: newGame,
      endGame: endGame,
      findPath: L.findPath,
      scoreWord: L.scoreWord,
      spawnBonus: spawnBonusTile,
      setBonus: (i, t) => { state.bonus[i] = t; renderBoard(); },
      logic: L,
    };
    window.__shotReady = !shot;
  });
})();
