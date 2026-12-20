/* Skyline Draft Arena — UI / game flow. Pure rules live in game-logic.js. */
(function () {
  'use strict';
  const L = window.SkylineLogic;
  const $ = (id) => document.getElementById(id);
  const LANE_KEYS = ['A', 'S', 'D', 'F', 'G'];
  const LANE_NAMES = ['Top', 'Jungle', 'Mid', 'Bot', 'Support'];

  const params = new URLSearchParams(location.search);
  const state = {
    difficulty: 'pro',
    picks: [],
    enemy: [],
    round: 0,               // 0-based
    rounds: [],             // resolved round records
    phase: 'menu',          // menu | draft | waiting | decoy | live | resolved | result
    litLane: -1,
    signalAt: 0,
    timers: [],
    rng: L.makeRng(Number(params.get('seed')) || (Date.now() % 2147483647)),
    sound: true,
  };

  /* ---------- sound (WebAudio synth, no assets) ---------- */
  let audioCtx = null;
  function tone(freq, dur, type, delay) {
    if (!state.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const t = audioCtx.currentTime + (delay || 0);
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t); osc.stop(t + dur);
    } catch (e) { /* audio is optional */ }
  }
  const sfx = {
    click: () => tone(620, 0.07, 'triangle'),
    pick: () => { tone(520, 0.08, 'triangle'); tone(780, 0.1, 'triangle', 0.06); },
    go: () => tone(980, 0.16, 'square'),
    hit: () => { tone(880, 0.1, 'triangle'); tone(1320, 0.16, 'triangle', 0.07); },
    miss: () => tone(160, 0.28, 'sawtooth'),
    win: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.24, 'triangle', i * 0.13)),
    lose: () => [392, 330, 262].forEach((f, i) => tone(f, 0.26, 'triangle', i * 0.15)),
  };

  /* ---------- helpers ---------- */
  function show(screen) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
    $('screen-' + screen).classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function later(fn, ms) { state.timers.push(setTimeout(fn, ms)); }
  function clearTimers() { state.timers.forEach(clearTimeout); state.timers = []; }
  function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function avatar(p, cls) {
    return `<div class="avatar ${cls || ''}" style="background:linear-gradient(145deg,hsl(${p.hue} 90% 68%),hsl(${(p.hue + 45) % 360} 85% 52%))">${esc(p.name.slice(0, 2))}</div>`;
  }
  function statBar(label, v) {
    return `<div class="stat-row"><span>${label}</span><div class="stat-bar"><div class="stat-fill" style="width:${v}%"></div></div><span>${v}</span></div>`;
  }

  /* ---------- best result (localStorage) ---------- */
  const GRADE_RANK = { S: 5, A: 4, B: 3, C: 2, D: 1 };
  function loadBest() {
    try {
      const best = JSON.parse(localStorage.getItem('skyline-best') || 'null');
      if (best) {
        $('best-badge').hidden = false;
        $('best-badge').textContent = `Best: ${best.grade} · ${best.totalYou} pts`;
      }
      return best;
    } catch (e) { return null; }
  }
  function saveBest(summary) {
    try {
      const prev = loadBest();
      if (!prev || GRADE_RANK[summary.grade] > GRADE_RANK[prev.grade] ||
          (summary.grade === prev.grade && summary.totalYou > prev.totalYou)) {
        localStorage.setItem('skyline-best', JSON.stringify({ grade: summary.grade, totalYou: summary.totalYou }));
      }
      loadBest();
    } catch (e) { /* storage optional */ }
  }

  /* ---------- menu ---------- */
  document.querySelectorAll('.diff-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.difficulty = btn.dataset.diff;
      document.querySelectorAll('.diff-btn').forEach((b) => {
        b.classList.toggle('selected', b === btn);
        b.setAttribute('aria-checked', b === btn ? 'true' : 'false');
      });
      sfx.click();
    });
  });
  $('start-btn').addEventListener('click', () => { sfx.pick(); state.phase = 'draft'; renderDraft(); show('draft'); });
  $('sound-btn').addEventListener('click', () => {
    state.sound = !state.sound;
    $('sound-btn').textContent = 'Sound: ' + (state.sound ? 'On' : 'Off');
    $('sound-btn').setAttribute('aria-pressed', String(state.sound));
    if (state.sound) sfx.click();
  });
  $('help-btn').addEventListener('click', () => { const d = $('help-dialog'); if (d.showModal) d.showModal(); else d.setAttribute('open', ''); });
  $('help-close').addEventListener('click', () => $('help-dialog').close());

  /* ---------- draft ---------- */
  function renderDraft() {
    const picks = state.picks.map(L.byId);
    const cost = L.draftCost(state.picks);
    $('cap-text').textContent = `${cost} / ${L.SALARY_CAP}`;
    $('cap-fill').style.width = Math.min(100, (cost / L.SALARY_CAP) * 100) + '%';
    $('cap-fill').classList.toggle('over', cost > L.SALARY_CAP);
    $('power-text').textContent = picks.length ? L.teamPower(picks).toFixed(1) : '—';
    $('synergy-text').textContent = '+' + L.synergyBonus(picks).toFixed(1);

    $('team-slots').innerHTML = Array.from({ length: L.TEAM_SIZE }, (_, i) => {
      const p = picks[i];
      return p
        ? `<div class="slot filled"><span class="slot-role">${esc(p.role)}</span><span class="slot-name">${esc(p.name)}</span><span>${p.cost} pts · ${esc(p.trait)}</span></div>`
        : `<div class="slot"><span>Slot ${i + 1}</span><span>empty</span></div>`;
    }).join('');

    $('roster').innerHTML = L.ROSTER.map((p) => {
      const selected = state.picks.includes(p.id);
      const disabled = !selected && !L.canAdd(state.picks, p.id);
      return `<button type="button" class="player-card${selected ? ' selected' : ''}" data-id="${p.id}"
          ${disabled ? 'disabled' : ''} aria-pressed="${selected}"
          aria-label="${esc(p.name)}, ${esc(p.role)}, cost ${p.cost}${selected ? ', drafted' : ''}">
        <div class="pc-top">${avatar(p)}
          <div><div class="pc-name">${esc(p.name)}</div><div class="pc-role">${esc(p.role)}</div></div>
          <div class="pc-cost"><strong>${p.cost}</strong><span>salary</span></div>
        </div>
        ${statBar('Aim', p.aim)}${statBar('Speed', p.speed)}${statBar('IQ', p.iq)}
        <div class="pc-foot"><span class="trait">${esc(p.trait)}</span>
        <span class="pc-power">Power <strong>${L.playerPower(p).toFixed(0)}</strong></span></div>
      </button>`;
    }).join('');

    document.querySelectorAll('.player-card').forEach((card) => {
      card.addEventListener('click', () => togglePick(card.dataset.id));
    });

    const v = L.validateDraft(state.picks);
    $('lock-btn').disabled = !v.ok;
    const msg = $('draft-msg');
    if (v.ok) {
      msg.className = 'draft-msg';
      msg.textContent = `Legal five locked at ${cost}/${L.SALARY_CAP} — team power ${L.teamPower(picks).toFixed(1)}. Hit “Lock in” when ready.`;
    } else if (state.picks.length === L.TEAM_SIZE) {
      msg.className = 'draft-msg error';
      msg.textContent = v.errors.join(' ');
    } else {
      msg.className = 'draft-msg';
      msg.textContent = `${L.TEAM_SIZE - state.picks.length} slot(s) left · ${L.SALARY_CAP - cost} salary points remaining. Cover roles, match traits.`;
    }
  }

  function togglePick(id) {
    if (state.picks.includes(id)) {
      state.picks = state.picks.filter((x) => x !== id);
      sfx.click();
    } else if (L.canAdd(state.picks, id)) {
      state.picks.push(id);
      sfx.pick();
    } else {
      return;
    }
    renderDraft();
  }

  $('auto-btn').addEventListener('click', () => {
    state.picks = L.aiDraft([], state.rng).map((p) => p.id);
    sfx.pick(); renderDraft();
  });
  $('clear-btn').addEventListener('click', () => { state.picks = []; sfx.click(); renderDraft(); });
  $('lock-btn').addEventListener('click', () => { if (L.validateDraft(state.picks).ok) startMatch(); });

  /* ---------- arena ---------- */
  function buildLanes() {
    $('lanes').innerHTML = LANE_KEYS.map((k, i) =>
      `<button type="button" class="lane" data-lane="${i}" aria-label="Lane ${LANE_NAMES[i]}, key ${k}">${k}<small>${LANE_NAMES[i]}</small></button>`
    ).join('');
    document.querySelectorAll('.lane').forEach((el) => {
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); pressLane(Number(el.dataset.lane)); });
    });
  }

  function duelCard(p, side) {
    return `${avatar(p)}<h3>${esc(p.name)}</h3>
      <p>${esc(p.role)} · ${esc(p.trait)}</p>
      <p>Power <strong>${L.playerPower(p).toFixed(0)}</strong> · Aim ${p.aim} · Spd ${p.speed} · IQ ${p.iq}</p>
      <p>${side === 'you' ? 'Your reflexes drive this player' : 'AI-controlled'}</p>`;
  }

  function startMatch() {
    clearTimers();
    state.enemy = L.aiDraft(state.picks, state.rng);
    // Shuffle enemy order so matchups differ every series.
    for (let i = state.enemy.length - 1; i > 0; i--) {
      const j = Math.floor(state.rng() * (i + 1));
      [state.enemy[i], state.enemy[j]] = [state.enemy[j], state.enemy[i]];
    }
    state.round = 0;
    state.rounds = [];
    buildLanes();
    show('arena');
    startRound();
  }

  function renderScoreboard() {
    const you = state.rounds.reduce((s, r) => s + r.you, 0);
    const enemy = state.rounds.reduce((s, r) => s + r.enemy, 0);
    $('sb-you').textContent = Math.round(you);
    $('sb-enemy').textContent = Math.round(enemy);
    $('sb-round').textContent = `Round ${Math.min(state.round + 1, 5)} / 5 · ${L.DIFFICULTIES[state.difficulty].label}`;
    $('sb-pips').innerHTML = Array.from({ length: 5 }, (_, i) => {
      const r = state.rounds[i];
      const cls = r ? (r.you > r.enemy ? 'win' : 'lose') : (i === state.round ? 'current' : '');
      return `<span class="pip ${cls}"></span>`;
    }).join('');
  }

  function setStatus(text, cls) {
    const el = $('arena-status');
    el.textContent = text;
    el.className = 'arena-status' + (cls ? ' ' + cls : '');
  }

  function startRound() {
    clearTimers();
    const you = L.byId(state.picks[state.round]);
    const foe = state.enemy[state.round];
    $('card-you').innerHTML = duelCard(you, 'you');
    $('card-enemy').innerHTML = duelCard(foe, 'enemy');
    $('bar-you').style.width = '0'; $('bar-enemy').style.width = '0';
    $('bar-you-val').textContent = '—'; $('bar-enemy-val').textContent = '—';
    $('next-btn').hidden = true;
    document.querySelectorAll('.lane').forEach((el) => el.className = 'lane');
    renderScoreboard();

    const diff = L.DIFFICULTIES[state.difficulty];
    const fakeOut = state.round + 1 >= diff.fakeOutFromRound;
    $('commentary').textContent = state.round === 0
      ? `AI squad power ${L.teamPower(state.enemy).toFixed(1)} vs your ${L.teamPower(state.picks.map(L.byId)).toFixed(1)}. First duel: ${you.name} vs ${foe.name}.`
      : `${you.name} steps up against ${foe.name}.`;
    setStatus('Wait for the signal…', 'wait');
    state.phase = 'waiting';

    const waitMs = 900 + state.rng() * 1600;
    if (fakeOut) {
      later(() => {
        if (state.phase !== 'waiting') return;
        state.phase = 'decoy';
        const decoy = Math.floor(state.rng() * 5);
        document.querySelectorAll('.lane')[decoy].classList.add('decoy');
        setStatus('Decoy pulse — hold!', 'wait');
        tone(300, 0.12, 'triangle');
        later(() => {
          document.querySelectorAll('.lane').forEach((el) => el.classList.remove('decoy'));
          if (state.phase === 'decoy') { state.phase = 'waiting'; setStatus('Wait for the real signal…', 'wait'); }
        }, 420);
      }, Math.max(450, waitMs - 750));
    }
    later(goSignal, waitMs);
  }

  function goSignal() {
    if (state.phase !== 'waiting' && state.phase !== 'decoy') return;
    document.querySelectorAll('.lane').forEach((el) => el.classList.remove('decoy'));
    state.litLane = Math.floor(state.rng() * 5);
    state.phase = 'live';
    state.signalAt = performance.now();
    document.querySelectorAll('.lane')[state.litLane].classList.add('lit');
    setStatus(`GO — hit ${LANE_KEYS[state.litLane]} (${LANE_NAMES[state.litLane]})!`, 'go');
    sfx.go();
    later(() => { if (state.phase === 'live') resolveRound(false, null, 'timeout'); },
      L.DIFFICULTIES[state.difficulty].reactionWindowMs);
  }

  function pressLane(i) {
    if (state.phase === 'waiting' || state.phase === 'decoy') {
      resolveRound(false, null, 'false-start');
    } else if (state.phase === 'live') {
      const ms = Math.round(performance.now() - state.signalAt);
      if (i === state.litLane) resolveRound(true, ms, 'hit');
      else {
        document.querySelectorAll('.lane')[i].classList.add('wrong');
        resolveRound(false, ms, 'wrong-lane');
      }
    }
  }

  const LINES = {
    elite: ['Blink and you missed it. Elite hands.', 'That reaction belongs on a highlight reel.', 'Instant. The arena felt that one.'],
    good: ['Clean hit, clean round.', 'Sharp. That is pro-level timing.', 'Right lane, right moment.'],
    slow: ['You got there — barely.', 'A hit, but the AI nearly stole it.', 'Slow hands, still counts.'],
    miss: ['The lane went dark. Round lost on reflexes.', 'No reaction, no points. Reset and go again.', 'That one slipped away.'],
    false: ['False start! Patience wins duels.', 'Jumped the signal — zero reaction points.', 'Too eager. Wait for green.'],
  };
  function pickLine(kind) {
    const arr = LINES[kind];
    return arr[Math.floor(state.rng() * arr.length)];
  }

  function resolveRound(correct, reactionMs, kind) {
    if (state.phase === 'resolved') return;
    clearTimers();
    state.phase = 'resolved';
    const you = L.byId(state.picks[state.round]);
    const foe = state.enemy[state.round];
    const yourSynergy = L.synergyBonus(state.picks.map(L.byId));
    const foeSynergy = L.synergyBonus(state.enemy);
    const yourScore = L.playerRoundScore(you, reactionMs, correct, yourSynergy);
    const foeScore = L.enemyRoundScore(foe, state.difficulty, state.rng, foeSynergy);
    state.rounds.push({ you: yourScore, enemy: foeScore, reactionMs, correct, kind, youName: you.name, foeName: foe.name });

    document.querySelectorAll('.lane').forEach((el) => el.classList.remove('lit', 'decoy'));
    $('bar-you').style.width = Math.min(100, (yourScore / 130) * 100) + '%';
    $('bar-enemy').style.width = Math.min(100, (foeScore / 130) * 100) + '%';
    $('bar-you-val').textContent = yourScore.toFixed(0);
    $('bar-enemy-val').textContent = foeScore.toFixed(0);
    renderScoreboard();

    if (kind === 'hit') {
      sfx.hit();
      setStatus(`${reactionMs} ms — ${yourScore > foeScore ? 'round won!' : 'hit, but outscored.'}`, yourScore > foeScore ? 'go' : 'bad');
      $('commentary').textContent = pickLine(reactionMs <= 260 ? 'elite' : reactionMs <= 450 ? 'good' : 'slow');
    } else {
      sfx.miss();
      const label = { 'false-start': 'False start!', 'wrong-lane': 'Wrong lane!', timeout: 'Too slow — time expired!' }[kind];
      setStatus(label, 'bad');
      $('commentary').textContent = pickLine(kind === 'false-start' ? 'false' : 'miss');
    }

    const last = state.round >= 4;
    $('next-btn').textContent = last ? 'See the result' : 'Next round';
    $('next-btn').hidden = false;
    $('next-btn').focus({ preventScroll: true });
  }

  $('next-btn').addEventListener('click', advance);
  function advance() {
    if (state.phase !== 'resolved') return;
    sfx.click();
    if (state.round >= 4) showResult();
    else { state.round += 1; startRound(); }
  }

  document.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const key = e.key.toUpperCase();
    const lane = LANE_KEYS.indexOf(key);
    if (lane >= 0 && ['waiting', 'decoy', 'live'].includes(state.phase)) {
      e.preventDefault(); pressLane(lane);
    } else if (e.key === 'Enter' && state.phase === 'resolved') {
      advance();
    }
  });

  /* ---------- result ---------- */
  function showResult() {
    state.phase = 'result';
    const s = L.gradeMatch(state.rounds);
    const mvp = state.rounds[s.mvpIndex];
    $('grade-badge').textContent = s.grade;
    $('grade-badge').classList.toggle('lose', !s.won);
    $('result-title').textContent = s.won ? 'Victory — series taken!' : 'Defeat — the AI holds the sky.';
    $('result-sub').textContent =
      `${s.totalYou.toFixed(0)} vs ${s.totalEnemy.toFixed(0)} points · ${s.wins}–${s.losses} in rounds · ` +
      `${L.DIFFICULTIES[state.difficulty].label} difficulty. ` +
      (s.won ? 'Draft smart, react faster, run it back for the S.' : 'Adjust the draft or sharpen the reflexes and rematch.');
    $('result-stats').innerHTML = [
      [s.avgReaction != null ? s.avgReaction + ' ms' : '—', 'Avg reaction'],
      [s.fastest != null ? s.fastest + ' ms' : '—', 'Fastest hit'],
      [s.accuracy + '%', 'Lane accuracy'],
      [esc(mvp.youName), 'MVP (best round)'],
      [L.teamPower(state.picks.map(L.byId)).toFixed(1), 'Your team power'],
      [L.teamPower(state.enemy).toFixed(1), 'AI team power'],
    ].map(([v, label]) => `<div class="rstat"><strong>${v}</strong><span>${label}</span></div>`).join('');

    $('result-rounds').innerHTML = `<table><thead><tr>
      <th>Round</th><th>Matchup</th><th>Reaction</th><th>You</th><th>AI</th><th></th></tr></thead><tbody>` +
      state.rounds.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.youName)} vs ${esc(r.foeName)}</td>
        <td>${r.correct && r.reactionMs != null ? r.reactionMs + ' ms' : esc(r.kind.replace('-', ' '))}</td>
        <td>${r.you.toFixed(0)}</td><td>${r.enemy.toFixed(0)}</td>
        <td class="${r.you > r.enemy ? 'win-txt' : 'lose-txt'}">${r.you > r.enemy ? 'WIN' : 'LOSS'}</td></tr>`).join('') +
      '</tbody></table>';

    saveBest(s);
    show('result');
    if (s.won) { sfx.win(); confetti(); } else sfx.lose();
    state.lastSummary = s;
  }

  $('rematch-btn').addEventListener('click', () => { sfx.pick(); startMatch(); });
  $('redraft-btn').addEventListener('click', () => { state.phase = 'draft'; renderDraft(); show('draft'); });
  $('copy-btn').addEventListener('click', async () => {
    const s = state.lastSummary;
    if (!s) return;
    const text = `Skyline Draft Arena — ${s.won ? 'VICTORY' : 'DEFEAT'} ${s.totalYou.toFixed(0)}–${s.totalEnemy.toFixed(0)} ` +
      `(${s.wins}–${s.losses} rounds, grade ${s.grade}, avg reaction ${s.avgReaction != null ? s.avgReaction + ' ms' : 'n/a'}, ` +
      `${L.DIFFICULTIES[state.difficulty].label}). Draft: ${state.picks.map((id) => L.byId(id).name).join(', ')}.`;
    try {
      await navigator.clipboard.writeText(text);
      $('copy-msg').textContent = 'Result copied to clipboard.';
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); ta.remove();
      $('copy-msg').textContent = 'Result copied to clipboard.';
    }
  });

  /* ---------- confetti ---------- */
  function confetti() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = $('confetti');
    const ctx = canvas.getContext('2d');
    canvas.width = innerWidth; canvas.height = innerHeight;
    const colors = ['#38bdf8', '#ffc94d', '#3ddc97', '#8ab6ff', '#fb5e7e'];
    const parts = Array.from({ length: 150 }, () => ({
      x: Math.random() * canvas.width, y: -20 - Math.random() * canvas.height * 0.4,
      w: 6 + Math.random() * 7, h: 8 + Math.random() * 9,
      vy: 2.2 + Math.random() * 3.2, vx: -1.4 + Math.random() * 2.8,
      rot: Math.random() * Math.PI, vr: -0.12 + Math.random() * 0.24,
      color: colors[Math.floor(Math.random() * colors.length)],
    }));
    const start = performance.now();
    (function frame(now) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      parts.forEach((p) => {
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      });
      if (now - start < 2800) requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, canvas.width, canvas.height);
    })(start);
  }

  /* ---------- boot (+ screenshot/demo deep links) ---------- */
  loadBest();
  const demo = params.get('demo');
  if (demo === 'draft' || demo === 'arena' || demo === 'result') {
    state.picks = L.aiDraft([], L.makeRng(42)).map((p) => p.id);
    if (demo === 'draft') { state.phase = 'draft'; renderDraft(); show('draft'); }
    if (demo === 'arena') startMatch();
    if (demo === 'result') {
      state.enemy = L.aiDraft(state.picks, L.makeRng(7));
      const rng = L.makeRng(99);
      state.rounds = state.picks.map((id, i) => {
        const ms = 230 + Math.floor(rng() * 220);
        return {
          you: L.playerRoundScore(L.byId(id), ms, true, L.synergyBonus(state.picks.map(L.byId))),
          enemy: L.enemyRoundScore(state.enemy[i], state.difficulty, rng, L.synergyBonus(state.enemy)),
          reactionMs: ms, correct: true, kind: 'hit',
          youName: L.byId(id).name, foeName: state.enemy[i].name,
        };
      });
      showResult();
    }
  }
})();
