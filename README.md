# Skyline Draft Arena

**Draft · React · Win** — a 90-second esports mini-game in the browser.

You get a salary cap of **60** and five roster slots. Draft five fictional pros
from a pool of twelve — stars cost more, but role coverage and shared traits
build free synergy. Then your five face an AI-drafted squad in five
head-to-head duels, where each round is decided by *your* reaction time:
wait for the signal, smash the lit lane, and don't bite on the decoy pulse.

Built for the **Cloud9 × JetBrains “Sky’s The Limit” Hackathon 2026**
(mini-game category). All players are fictional; this is a fan-made project,
not affiliated with or endorsed by Cloud9 or JetBrains.

![Menu](screenshot-menu.png)
![Draft](screenshot-draft.png)
![Arena](screenshot-arena.png)

## Play it

No build step, no dependencies, no account. Either:

- open `index.html` directly in any modern browser, or
- serve the folder: `npx serve .` / `python3 -m http.server` and visit the URL.

Keyboard (`A S D F G` lanes, `Enter` to advance) and touch/mouse both work.
One match takes about 90 seconds. Your best grade is kept in `localStorage`.

Useful URL parameters (for demos, screenshots, and reproducible matches):

| Parameter | Effect |
|---|---|
| `?seed=42` | Seeds the RNG — same enemy draft, lanes, and timings every load |
| `?demo=draft` | Opens on a pre-filled legal draft |
| `?demo=arena` | Jumps straight into round 1 |
| `?demo=result` | Shows a sample result screen |

## How a match works

1. **Draft** — pick exactly 5 players for ≤ 60 salary points. Cards show
   Aim / Speed / IQ, role (Entry, Sniper, IGL, Support, Flex), trait
   (Rush, Calm, Clutch, Anchor), and salary. Illegal picks (over cap, duplicate,
   sixth player) are disabled in the UI and rejected by the logic layer.
2. **Duels** — five rounds, one of your players vs one AI player each.
   After a random wait (0.9–2.5 s) one of five lanes lights up; press its key
   or tap it before the reaction window closes. Pressing early is a
   **false start**; the wrong lane and timeouts also score zero reaction.
   On Pro (round 4+) and Legend (round 3+) a dim **decoy pulse** fires
   before the real signal.
3. **Result** — total points decide the series. You get a grade (S/A/B/C/D),
   average and fastest reaction, lane accuracy, MVP, a round-by-round table,
   and a copyable result summary. Rematch with the same five or re-draft.

### Scoring formulas

```
playerPower   = 0.45·Aim + 0.30·Speed + 0.25·IQ
synergy       = min(4.8, 1.2·(distinct roles − 1)) + min(4.5, 1.5·shared traits)
teamPower     = average playerPower + synergy

reactionScore = 100 at ≤180 ms, fading linearly to 5 at 850 ms (0 for a miss)
your round    = 0.55·playerPower + 0.45·reactionScore + 0.4·synergy
AI round      = playerPower · difficultySkill · U(0.86, 1.16) + 0.4·synergy
```

| Difficulty | AI skill | Reaction window | Decoy fake-outs |
|---|---|---|---|
| Rookie | 0.82 | 1500 ms | never |
| Pro | 0.93 | 1150 ms | round 4+ |
| Legend | 1.02 | 900 ms | round 3+ |

An **S grade** needs a series win, at least 4 round wins, and an average
reaction of 320 ms or faster.

## Methodology

**Design goal.** Esports fandom has two beloved rituals — the draft and the
clutch reaction — so the game fuses them into one short loop: strategy first
(salary-cap team building), then execution (pure reflex). A full match fits
in ~90 seconds, which suits both casual play and a ≤3-minute demo video.

**Architecture.** Plain HTML/CSS/JavaScript, zero dependencies, zero assets
(sound is synthesized with WebAudio, avatars are CSS gradients, confetti is a
small canvas routine). The code is split by responsibility:

| File | Role |
|---|---|
| `index.html` | Page structure: menu, draft, arena, result screens |
| `styles.css` | Dark arena theme, responsive layout, focus states |
| `game-logic.js` | **Pure rules** — roster, draft validation, synergy, AI draft, scoring, grading. No DOM. |
| `app.js` | UI state machine, timers, input, sound, confetti, persistence |
| `tests/game-logic.test.js` | Node unit tests for the rules layer |

`game-logic.js` is a UMD module: the browser loads it as `window.SkylineLogic`,
Node `require()`s the exact same file for tests — so what is tested is
byte-for-byte what ships.

**AI opponent.** The AI drafts greedily by player power (slight cost aversion,
seeded jitter), never reusing your picks, and always reserving enough salary
to complete a legal five. Roster costs were tuned to a hard invariant:
*after any five players are removed, the cheapest five of the remaining seven
still fit the 60 cap* (worst case exactly 60) — so the AI can always field a
legal team, whatever you draft. A unit test verifies this across 500 seeds.

**Balance.** Difficulty was tuned by Monte-Carlo simulation (2,000 matches per
cell, auto-drafted teams, 8% miss rate, reaction spread ±110 ms):

| Avg reaction | Rookie win rate | Pro win rate | Legend win rate |
|---|---|---|---|
| 250 ms | 98% | 82% | 43% |
| 320 ms | 96% | 65% | 15% |
| 400 ms | 89% | 30% | 2% |

Rookie is a forgiving on-ramp, Pro is a fair fight for a decent reaction
time, and Legend is deliberately elite-only. Draft quality shifts these odds:
spending the full cap on a high-synergy five is worth several points a round,
which is the strategic depth under the reflex game.

**Reproducibility.** All randomness (enemy draft, lane choice, wait times,
commentary) flows through a seeded mulberry32 PRNG. `?seed=N` replays the
same match setup, which made balance testing and screenshot capture exact.

**Accessibility & polish.** Full keyboard play, visible focus rings,
`aria-live` status announcements, `prefers-reduced-motion` support, touch
targets sized for phones, and a responsive layout verified at 420 px wide.

## Tests

```bash
node --test tests/game-logic.test.js   # 11 tests, no dependencies
node --check app.js && node --check game-logic.js
```

Coverage includes draft legality (cap, duplicates, team size), synergy
ordering, AI-draft legality over 500 seeds, reaction-score curve, difficulty
scaling, grading, and a full simulated match.

## JetBrains workflow

The project is a plain static site, so it opens directly in **WebStorm**
(or IntelliJ IDEA Ultimate) with no import step: open the folder, use the
built-in preview / run configuration for `index.html`, and run the Node test
file from the IDE's test runner. No plugins or build tools are required.

> **Before submitting:** do the final editing/QA pass in the JetBrains IDE
> (trial codes are emailed within 5 business days of registering on Devpost —
> register early), then record the exact tool + version here and in the
> Devpost “Built with” field.

## Roadmap ideas

- Optional GRID data integration: seed fictional-player stats from real match
  aggregates, or a “beat the pro's reaction” ghost mode.
- Draft-vs-draft multiplayer over WebSockets.
- Season ladder with persistent grades and shareable result cards.

## License

[MIT](LICENSE)
