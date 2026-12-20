/*
 * Skyline Draft Arena — pure game logic.
 * No DOM, no dependencies. Runs in the browser (window.SkylineLogic)
 * and in Node for unit tests (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SkylineLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TEAM_SIZE = 5;
  const SALARY_CAP = 60;

  const DIFFICULTIES = {
    rookie: { label: 'Rookie', enemySkill: 0.82, reactionWindowMs: 1500, fakeOutFromRound: 99 },
    pro:    { label: 'Pro',    enemySkill: 0.93, reactionWindowMs: 1150, fakeOutFromRound: 4 },
    legend: { label: 'Legend', enemySkill: 1.02, reactionWindowMs: 900,  fakeOutFromRound: 3 },
  };

  // Fictional roster. cost = salary-cap points; aim/speed/iq = 0..100.
  // Balance invariant: costs are tuned so that after ANY five picks are removed,
  // the cheapest five of the remaining seven still fit the 60 cap (worst case
  // exactly 60) — the AI can therefore always field a legal team.
  const ROSTER = [
    { id: 'vex',    name: 'VEX',    role: 'Entry',   cost: 15, aim: 94, speed: 92, iq: 71, trait: 'Rush',   hue: 199 },
    { id: 'nova',   name: 'NOVA',   role: 'Sniper',  cost: 16, aim: 97, speed: 72, iq: 88, trait: 'Calm',   hue: 222 },
    { id: 'orbit',  name: 'ORBIT',  role: 'IGL',     cost: 13, aim: 80, speed: 78, iq: 97, trait: 'Calm',   hue: 262 },
    { id: 'pico',   name: 'PICO',   role: 'Support', cost: 8,  aim: 68, speed: 80, iq: 82, trait: 'Anchor', hue: 160 },
    { id: 'rune',   name: 'RUNE',   role: 'Flex',    cost: 12, aim: 85, speed: 83, iq: 85, trait: 'Clutch', hue: 280 },
    { id: 'jett',   name: 'JETT',   role: 'Entry',   cost: 10, aim: 82, speed: 94, iq: 58, trait: 'Rush',   hue: 18 },
    { id: 'mira',   name: 'MIRA',   role: 'Sniper',  cost: 11, aim: 92, speed: 70, iq: 79, trait: 'Clutch', hue: 330 },
    { id: 'tako',   name: 'TAKO',   role: 'Support', cost: 7,  aim: 62, speed: 74, iq: 78, trait: 'Anchor', hue: 45 },
    { id: 'sable',  name: 'SABLE',  role: 'Flex',    cost: 14, aim: 90, speed: 88, iq: 80, trait: 'Clutch', hue: 190 },
    { id: 'echo',   name: 'ECHO',   role: 'IGL',     cost: 9,  aim: 70, speed: 76, iq: 88, trait: 'Calm',   hue: 140 },
    { id: 'bolt',   name: 'BOLT',   role: 'Entry',   cost: 8,  aim: 76, speed: 88, iq: 55, trait: 'Rush',   hue: 55 },
    { id: 'wren',   name: 'WREN',   role: 'Support', cost: 10, aim: 74, speed: 80, iq: 86, trait: 'Anchor', hue: 300 },
  ];

  const byId = (id) => ROSTER.find((p) => p.id === id) || null;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const round1 = (v) => Math.round(v * 10) / 10;

  /** Deterministic PRNG (mulberry32) so matches/tests are reproducible. */
  function makeRng(seed) {
    let a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function playerPower(p) {
    return round1(0.45 * p.aim + 0.3 * p.speed + 0.25 * p.iq);
  }

  /**
   * Synergy: +1.2 per distinct role beyond the first (max +4.8),
   * +1.5 for each trait shared by 2+ players (max +4.5).
   */
  function synergyBonus(players) {
    if (!players.length) return 0;
    const roles = new Set(players.map((p) => p.role)).size;
    const traitCounts = {};
    players.forEach((p) => { traitCounts[p.trait] = (traitCounts[p.trait] || 0) + 1; });
    const sharedTraits = Object.values(traitCounts).filter((n) => n >= 2).length;
    return round1(Math.min(4.8, (roles - 1) * 1.2) + Math.min(4.5, sharedTraits * 1.5));
  }

  function teamPower(players) {
    if (!players.length) return 0;
    const avg = players.reduce((s, p) => s + playerPower(p), 0) / players.length;
    return round1(avg + synergyBonus(players));
  }

  function draftCost(ids) {
    return ids.reduce((s, id) => s + (byId(id) ? byId(id).cost : 0), 0);
  }

  /** Returns { ok, errors[] } for a list of roster ids. */
  function validateDraft(ids) {
    const errors = [];
    if (!Array.isArray(ids)) return { ok: false, errors: ['Draft must be a list of player ids.'] };
    if (ids.length !== TEAM_SIZE) errors.push(`Pick exactly ${TEAM_SIZE} players (currently ${ids.length}).`);
    if (new Set(ids).size !== ids.length) errors.push('Each player can only be drafted once.');
    ids.forEach((id) => { if (!byId(id)) errors.push(`Unknown player: ${id}`); });
    const cost = draftCost(ids);
    if (cost > SALARY_CAP) errors.push(`Over the salary cap: ${cost}/${SALARY_CAP}.`);
    return { ok: errors.length === 0, errors, cost };
  }

  /** Can `id` still be added to the current partial draft? */
  function canAdd(ids, id) {
    const p = byId(id);
    if (!p || ids.includes(id) || ids.length >= TEAM_SIZE) return false;
    return draftCost(ids) + p.cost <= SALARY_CAP;
  }

  /**
   * AI opponent draft: greedy by power (slight cost aversion) with seeded jitter,
   * never reusing the player's picks, always respecting the cap.
   * Falls back to the cheapest legal completion if greedy stalls.
   */
  function aiDraft(excludedIds, rng) {
    const rand = rng || Math.random;
    const pool = ROSTER.filter((p) => !excludedIds.includes(p.id));
    const scored = pool
      .map((p) => ({ p, score: playerPower(p) * (0.92 + rand() * 0.16) - p.cost * 0.12 }))
      .sort((a, b) => b.score - a.score);
    const team = [];
    let spent = 0;
    for (const { p } of scored) {
      if (team.length >= TEAM_SIZE) break;
      // Keep enough cap to fill the remaining slots with the cheapest options.
      const rest = pool.filter((q) => q !== p && !team.includes(q)).sort((a, b) => a.cost - b.cost);
      const slotsAfter = TEAM_SIZE - team.length - 1;
      const reserve = rest.slice(0, slotsAfter).reduce((s, q) => s + q.cost, 0);
      if (spent + p.cost + reserve <= SALARY_CAP) { team.push(p); spent += p.cost; }
    }
    if (team.length < TEAM_SIZE) {
      const cheapest = pool.filter((p) => !team.includes(p)).sort((a, b) => a.cost - b.cost);
      for (const p of cheapest) {
        if (team.length >= TEAM_SIZE) break;
        if (spent + p.cost <= SALARY_CAP) { team.push(p); spent += p.cost; }
      }
    }
    return team;
  }

  /** Reaction quality 0..100. <=180ms is elite, >=850ms is near-zero. */
  function reactionScore(ms) {
    if (ms == null || !isFinite(ms) || ms < 0) return 0;
    if (ms <= 180) return 100;
    if (ms >= 850) return 5;
    return Math.round(100 - ((ms - 180) / 670) * 95);
  }

  /**
   * Your round score (0..~130): 55% player power, 45% your reaction,
   * plus a small synergy share. Wrong lane / timeout / false start = 0 reaction.
   */
  function playerRoundScore(player, reactionMs, correct, synergy) {
    const react = correct ? reactionScore(reactionMs) : 0;
    return round1(playerPower(player) * 0.55 + react * 0.45 + (synergy || 0) * 0.4);
  }

  /** Enemy round score: player power scaled by difficulty + seeded variance. */
  function enemyRoundScore(player, difficultyKey, rng, synergy) {
    const diff = DIFFICULTIES[difficultyKey] || DIFFICULTIES.pro;
    const rand = rng || Math.random;
    const variance = 0.86 + rand() * 0.3; // 0.86..1.16
    return round1(playerPower(player) * diff.enemySkill * variance + (synergy || 0) * 0.4);
  }

  /** Grade a finished match. rounds: [{you, enemy, reactionMs, correct}] */
  function gradeMatch(rounds) {
    const wins = rounds.filter((r) => r.you > r.enemy).length;
    const totalYou = round1(rounds.reduce((s, r) => s + r.you, 0));
    const totalEnemy = round1(rounds.reduce((s, r) => s + r.enemy, 0));
    const hits = rounds.filter((r) => r.correct && r.reactionMs != null);
    const avgReaction = hits.length
      ? Math.round(hits.reduce((s, r) => s + r.reactionMs, 0) / hits.length) : null;
    const fastest = hits.length ? Math.min(...hits.map((r) => r.reactionMs)) : null;
    const accuracy = rounds.length ? Math.round((hits.length / rounds.length) * 100) : 0;
    const won = totalYou > totalEnemy;
    let grade = 'D';
    if (won && wins >= 4 && avgReaction != null && avgReaction <= 320) grade = 'S';
    else if (won && wins >= 3) grade = 'A';
    else if (won) grade = 'B';
    else if (wins >= 2) grade = 'C';
    const mvpIndex = rounds.reduce((best, r, i) => (r.you > rounds[best].you ? i : best), 0);
    return { wins, losses: rounds.length - wins, totalYou, totalEnemy, avgReaction, fastest, accuracy, won, grade, mvpIndex };
  }

  return {
    TEAM_SIZE, SALARY_CAP, DIFFICULTIES, ROSTER,
    byId, clamp, makeRng, playerPower, synergyBonus, teamPower,
    draftCost, validateDraft, canAdd, aiDraft,
    reactionScore, playerRoundScore, enemyRoundScore, gradeMatch,
  };
});
