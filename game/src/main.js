// WORDLOOM — DOM UI + state machine. Classic script, no network, no libraries.
// The wordplay: every word you submit must match the active Loom Card pattern.
(function () {
  'use strict';

  const L = window.WordloomLogic;
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const shot = params.get('shot'); // start | play | chain | end (deterministic screenshot staging)
  const GAME_SECONDS = 120;

  // ---- state ----
  const state = {
    seed: 0,
    rng: null,
    board: [],
    seeds: [],
    card: null,
    selection: [], // tile indices in order
    usedWords: new Set(),
    found: [], // {word, points, card}
    score: 0,
    chain: 1,
    best: null, // {word, points}
    timeLeft: GAME_SECONDS,
    phase: 'start', // start | play | end
    timerId: null,
    shuffles: 0,
  };

  function seedForGame() {
    const s = params.get('seed');
    if (s !== null) return parseInt(s, 10) >>> 0;
    if (shot) return 20261204; // deterministic screenshots
    return (Math.random() * 0xffffffff) >>> 0;
  }

  function newGame() {
    state.seed = seedForGame();
    state.rng = L.mulberry32(state.seed);
    const gen = L.generateBoard(state.rng, WORDS);
    state.board = gen.board;
    state.seeds = gen.seeds;
    state.card = L.drawPlayableCard(state.rng, state.board, WORDS, null);
    state.selection = [];
    state.usedWords = new Set();
    state.found = [];
    state.score = 0;
    state.chain = 1;
    state.best = null;
    state.timeLeft = GAME_SECONDS;
    state.phase = 'play';
    state.shuffles = 0;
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

  function currentWord() {
    return state.selection.map((i) => state.board[i]).join('');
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

  // ---- submit ----
  function submitWord() {
    if (state.phase !== 'play') return;
    const word = currentWord();
    if (word.length < 3) {
      setMessage('Too short — words need at least 3 letters.', 'bad');
      return;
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
    const result = L.scoreWord(word, state.card, state.chain);
    state.score += result.points;
    state.usedWords.add(word);
    const entry = { word: word, points: result.points, card: state.card.name };
    state.found.push(entry);
    if (!state.best || result.points > state.best.points) state.best = entry;
    const removed = state.selection.slice();
    state.board = L.applyGravity(state.board, removed, state.rng);
    state.selection = [];
    state.chain = Math.min(state.chain + 1, 6);
    state.card = L.drawPlayableCard(state.rng, state.board, WORDS, state.card.id);
    setMessage('+' + result.points + ' — "' + word.toUpperCase() + '" (' + entry.card + ', x' + result.mult + ' chain)!', 'good');
    renderAll();
  }

  function failChain() {
    if (state.chain > 1) {
      state.chain = 1;
      renderChain();
    }
  }

  // ---- card / shuffle ----
  function skipCard() {
    if (state.phase !== 'play') return;
    state.card = L.drawPlayableCard(state.rng, state.board, WORDS, state.card.id);
    state.chain = 1;
    clearSelection();
    setMessage('New card: ' + state.card.name + '. Chain reset.', 'info');
    renderAll();
  }

  function shuffleBoard() {
    if (state.phase !== 'play') return;
    state.score = Math.max(0, state.score - 20);
    state.shuffles++;
    const gen = L.generateBoard(state.rng, WORDS);
    state.board = gen.board;
    state.seeds = gen.seeds;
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
    renderChain();
    renderTimer();
    renderWordBar();
    renderFound();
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
      t.textContent = (state.board[i] || '?').toUpperCase();
      t.classList.toggle('sel', state.selection.indexOf(i) !== -1);
      const pos = state.selection.indexOf(i);
      t.classList.toggle('last', pos !== -1 && pos === state.selection.length - 1);
    }
  }

  function renderCard() {
    const c = state.card;
    if (!c) return;
    $('card-name').textContent = c.name;
    $('card-desc').textContent = c.desc;
    $('card-bonus').textContent = '+' + c.bonus + ' bonus';
  }

  function renderScore() { $('score').textContent = state.score; }

  function renderChain() {
    $('chain').textContent = 'x' + (state.chain === 1 ? '1' : (1 + 0.5 * (state.chain - 1)).toFixed(1).replace(/\.0$/, ''));
    $('chain').classList.toggle('hot', state.chain >= 3);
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
    $('start-btn').addEventListener('click', () => { $('overlay-start').classList.remove('show'); newGame(); });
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
    };
    window.__shotReady = !shot;
  });
})();
