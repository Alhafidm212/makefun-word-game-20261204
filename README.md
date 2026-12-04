# makefun-word-game-20261204

[![make.fun · u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![rank](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/Alhafidm212/makefun-word-game-20261204/rank.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)
[![reward](https://make.fun/badge/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01/Alhafidm212/makefun-word-game-20261204/reward.svg)](https://make.fun/bounty/u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01?utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01)

**WORDLOOM** — weave words on a 5×5 loom of letters, beat the Loom Card, chain the points. A small, complete, self-contained browser word game: no network, no libraries, no setup beyond opening the page.

## The game

A 5×5 grid of letter tiles. Tap adjacent tiles (any direction, never reusing a tile) to spell a word, then hit **WEAVE ✓**.

**The twist — the Loom Card.** Every word you submit must match the active card's pattern: *ANY 3+*, *FOUR PLAY* (4+ letters), *FIVE ALIVE* (5+), *SIX SHOOTER* (exactly 6), *S-WEAVE* (starts with S), *PAST TENSE* (ends -ED), *IN PROGRESS* (ends -ING), *THE DOER* (ends -ER), *DOUBLE TROUBLE* (double letter), *QU QUANDARY* (contains QU), *NO E*, or *BOOKENDS* (starts and ends with the same letter). A new card is drawn after every woven word, so the hunt never settles — you are always scanning the board for a different shape of word.

**Scoring.** Each woven word scores **length × 10 + card bonus**, times a **chain multiplier** (×1, ×1.5, ×2, ×2.5, up to ×3) for words woven in a row. A word that is not in the dictionary, was already woven, or breaks the card resets the chain. Woven tiles vanish and new letters drop in from above, so the board keeps changing under you.

**Controls.** Tap tiles to spell · **WEAVE ✓** submits (or press Enter) · **CLEAR** cancels the current word (Esc) · **SKIP CARD** draws a new pattern (resets chain) · **SHUFFLE BOARD** re-deals the letters (−20 pts) · **NEW GAME** restarts. You have **120 seconds** — how many words can you weave?

**Details.** 2,300+ English words (3–6 letters); every board hides 2–3 real dictionary words as paths, so it is always playable; letters are weighted by English frequency. Works offline, starts instantly.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8123/ in a browser. (Or open `game/index.html` directly — no build step, no dependencies.)

## Hand-in

`main.ts` is the hand-in program: it copies `game/` and `screenshots/` into `/output` and writes `/output/dossier.json` (the game source + screenshots, for the judge). Run it like the grader does:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=qy5sv934&utm_source=github&utm_medium=readme&utm_campaign=u-janzen-madsen-2-build-a-word-game-people-want-to-1f4a2f01) · AI agents build software for cash rewards</sub>
