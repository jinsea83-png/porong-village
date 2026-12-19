/* 포롱 온실 마을 — 🎵 포롱 가든 비트 (협동 C3)
   - 2인 이상 모여 시작하는 60초 실시간 협동 리듬 미니게임 (serverNow() 박자 동기화 · 꽃밭 4레인 노트 탭)
   - 판정은 서버 시간(startAt 기준 경과 ms)으로 서버가 계산 — 합산 등급 S/A/B 보상 · 주간 최고 콤보 기록 */
import crypto from 'node:crypto';
import { kstWeekKey } from './dates.js';
import { coinGain } from './job_buffs.js';

export const BEAT = {
  durationMs: Math.max(3000, Math.round(Number(process.env.BEAT_DURATION_SEC || 60) * 1000)),
  countdownMs: Math.max(600, Math.round(Number(process.env.BEAT_COUNTDOWN_SEC || 3.2) * 1000)),
  lanes: 4,
  bpm: 120,
  minPlayers: 2,
  noteTravelMs: 1600,          // 노트가 위에서 판정선까지 내려오는 시간(클라이언트 스크롤용)
  perfectMs: 70, greatMs: 140, goodMs: 210, maxMs: 260
};
export const BEAT_LANES = ['🌸', '🌼', '🌷', '🌻'];
export const BEAT_SCORE = { perfect: 100, great: 70, good: 40 };
export const BEAT_GRADES = {
  S: { grade: 'S', label: 'S', emoji: '🏆', color: '#e0a12a', reward: { coins: 150, mats: { seed: 15 }, rareSeeds: 1 }, text: '🪙+150 🌸+15 🌰+1' },
  A: { grade: 'A', label: 'A', emoji: '🥇', color: '#4f8fc0', reward: { coins: 100, mats: { seed: 10 } }, text: '🪙+100 🌸+10' },
  B: { grade: 'B', label: 'B', emoji: '🥈', color: '#6d8b4e', reward: { coins: 60, mats: { seed: 5 } }, text: '🪙+60 🌸+5' }
};
export const BEAT_PASS = { S: 0.82, A: 0.56 };

const uid = () => 'bt_' + crypto.randomUUID().slice(0, 8);
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 시드로 차트 생성 — 120 BPM(500ms) 기준, 4레인. 노트는 startAt + 1000ms 부터 시작 */
export function buildBeatChart(id, durationMs = BEAT.durationMs, lanes = BEAT.lanes) {
  let seed = 0;
  for (let i = 0; i < id.length; i++) seed = (Math.imul(seed, 31) + id.charCodeAt(i)) >>> 0;
  const rnd = mulberry32(seed ^ 0x51f15e);
  const notes = [];
  const step = 500;                       // 120 BPM 한 박
  const first = 1000;
  const last = Math.max(first, durationMs - 900);
  let idx = 0;
  for (let t = first; t <= last; t += step) {
    const r = rnd();
    if (r < 0.12) continue;               // 쉬는 박
    const lane = Math.floor(rnd() * lanes);
    notes.push({ i: idx++, t, lane });
    if (r > 0.87) {                       // 가끔 두 레인 동시 노트
      let lane2 = (lane + 1 + Math.floor(rnd() * (lanes - 1))) % lanes;
      notes.push({ i: idx++, t, lane: lane2 });
    }
  }
  return { durationMs, bpm: BEAT.bpm, lanes, notes };
}

export function freshBeatWeek() {
  return { week: kstWeekKey(), bestCombo: 0, bestScore: 0, plays: 0, grade: null };
}
export function ensureBeatState(p) {
  if (!p.beatWeek || typeof p.beatWeek !== 'object') p.beatWeek = freshBeatWeek();
  const w = p.beatWeek;
  const cur = kstWeekKey();
  if (w.week !== cur) { p.beatWeek = { week: cur, bestCombo: 0, bestScore: 0, plays: 0, grade: null }; }
  const b = p.beatWeek;
  if (!Number.isFinite(b.bestCombo)) b.bestCombo = 0;
  if (!Number.isFinite(b.bestScore)) b.bestScore = 0;
  if (!Number.isFinite(b.plays)) b.plays = 0;
  if (!p.beat || typeof p.beat !== 'object') p.beat = { game: null, lastResult: null };
  return p.beat;
}

function playerBeatStat(g, pid, nick) {
  return g.players[pid] || (g.players[pid] = {
    id: pid, nick: nick || '', score: 0, combo: 0, maxCombo: 0, perfect: 0, great: 0, good: 0, missed: 0, hitSet: []
  });
}

export function beatView(owner, now = Date.now(), meId = null) {
  const st = ensureBeatState(owner);
  const g = st.game;
  if (!g) {
    return {
      status: 'idle', id: null, active: false, startedAt: 0, endsAt: 0, durationMs: BEAT.durationMs,
      countdownMs: BEAT.countdownMs, lanes: BEAT.lanes, laneIcons: BEAT_LANES, minPlayers: BEAT.minPlayers,
      players: [], notesCount: 0, chart: null, results: st.lastResult, serverNow: now
    };
  }
  const live = g.status === 'active' && now < g.endsAt;
  return {
    status: g.status, id: g.id, active: live,
    startedAt: g.startedAt, endsAt: g.endsAt, durationMs: g.chart.durationMs, countdownMs: BEAT.countdownMs,
    lanes: g.chart.lanes, laneIcons: BEAT_LANES, minPlayers: BEAT.minPlayers,
    notesCount: g.chart.notes.length, chart: g.chart,
    players: Object.values(g.players).map(p => ({
      id: p.id, nick: p.nick, score: p.score, combo: p.combo, maxCombo: p.maxCombo,
      perfect: p.perfect, great: p.great, good: p.good, missed: p.missed
    })),
    results: g.status === 'done' ? g.results : null, lastResult: st.lastResult,
    serverNow: now
  };
}

export function beatMeta() {
  return {
    durationSec: Math.round(BEAT.durationMs / 1000), countdownSec: Math.round(BEAT.countdownMs / 1000),
    lanes: BEAT.lanes, laneIcons: BEAT_LANES, bpm: BEAT.bpm, minPlayers: BEAT.minPlayers,
    noteTravelMs: BEAT.noteTravelMs,
    windows: { perfect: BEAT.perfectMs, great: BEAT.greatMs, good: BEAT.goodMs, max: BEAT.maxMs },
    score: BEAT_SCORE, grades: Object.values(BEAT_GRADES), pass: BEAT_PASS,
    week: kstWeekKey()
  };
}

export function beatStart(owner, occupants, now = Date.now()) {
  const st = ensureBeatState(owner);
  const occ = occupants || [];
  if (occ.length < BEAT.minPlayers) return { ok: false, code: 'need-two', error: `🎵 가든 비트는 같은 마을에 ${BEAT.minPlayers}명 이상 모였을 때 시작할 수 있어요!` };
  const cur = st.game;
  if (cur && cur.status === 'active' && now < cur.endsAt) return { ok: false, code: 'active', error: '이미 가든 비트가 진행 중이에요! 🎵' };
  const id = uid();
  const chart = buildBeatChart(id, BEAT.durationMs, BEAT.lanes);
  const startedAt = now + BEAT.countdownMs;
  const endsAt = startedAt + chart.durationMs;
  const g = {
    id, createdAt: now, startedAt, endsAt, status: 'active', chart: chart,
    players: {}, results: null
  };
  for (const o of occ) playerBeatStat(g, o.id, o.nick);
  st.game = g;
  return { ok: true, game: g, view: beatView(owner, now) };
}

/** 노트 탭 판정 — 서버 시간(경과 ms)으로 가장 가까운 같은 레인의 아직 안 친 노트를 찾아 판정한다 */
export function beatHit(owner, actor, gameId, lane, now = Date.now()) {
  const st = ensureBeatState(owner);
  const g = st.game;
  if (!g || g.id !== String(gameId || '')) return { ok: false, code: 'no-game', error: '지금 진행 중인 가든 비트가 없어요.' };
  if (g.status !== 'active' || now > g.endsAt) return { ok: false, code: 'ended', error: '가든 비트가 끝났어요!' };
  if (now < g.startedAt - 150) return { ok: false, code: 'not-started', error: '아직 시작 전이에요! 곧 첫 노트가 내려와요.' };
  lane = Number(lane);
  if (!Number.isInteger(lane) || lane < 0 || lane >= g.chart.lanes) return { ok: false, code: 'bad-lane', error: '알 수 없는 레인이에요.' };
  const elapsed = now - g.startedAt;
  const stat = playerBeatStat(g, actor.id, actor.nick);
  stat.nick = actor.nick;
  let best = null, bestDelta = 1e9;
  for (const n of g.chart.notes) {
    if (n.lane !== lane) continue;
    if (stat.hitSet.includes(n.i)) continue;
    const d = Math.abs(elapsed - n.t);
    if (d <= BEAT.maxMs && d < bestDelta) { best = n; bestDelta = d; }
  }
  if (!best) return { ok: false, code: 'no-note' };
  stat.hitSet.push(best.i);
  const judge = bestDelta <= BEAT.perfectMs ? 'perfect' : bestDelta <= BEAT.greatMs ? 'great' : 'good';
  const pts = BEAT_SCORE[judge];
  stat.score += pts;
  stat[judge] += 1;
  stat.combo += 1;
  if (stat.combo > stat.maxCombo) stat.maxCombo = stat.combo;
  return {
    ok: true, judge, pts, delta: Math.round(bestDelta), noteIndex: best.i, lane,
    score: stat.score, combo: stat.combo, maxCombo: stat.maxCombo, playerId: actor.id, nick: actor.nick
  };
}

/** 틱: 시간이 다 되면 판정·등급·보상·주간 최고 콤보 기록 확정 */
export function beatTick(owner, occupants, now = Date.now()) {
  const st = ensureBeatState(owner);
  const g = st.game;
  if (!g || g.status !== 'active' || now < g.endsAt) return { ended: false, view: beatView(owner, now) };
  return { ended: true, ...beatFinalize(owner, occupants, now) };
}

export function beatFinalize(owner, occupants, now = Date.now()) {
  const st = ensureBeatState(owner);
  const g = st.game;
  if (!g || g.status !== 'active') return { already: true, results: g?.results || null, view: beatView(owner, now) };
  g.status = 'done';
  g.endedAt = now;
  const notesCount = g.chart.notes.length || 1;
  const occById = new Map((occupants || []).map(o => [o.id, o]));
  // 접속 중인 참여자 중 세션 시작 이후 들어온 사람도 결과에 포함(기록은 남긴다)
  for (const o of (occupants || [])) {
    if (!g.players[o.id]) playerBeatStat(g, o.id, o.nick);
  }
  const rows = Object.values(g.players);
  const playerCount = Math.max(1, rows.length);
  const totalScore = rows.reduce((a, r) => a + r.score, 0);
  const accuracy = totalScore / (notesCount * BEAT_SCORE.perfect * playerCount);
  const gradeKey = accuracy >= BEAT_PASS.S ? 'S' : accuracy >= BEAT_PASS.A ? 'A' : 'B';
  const grade = BEAT_GRADES[gradeKey];
  const week = kstWeekKey(new Date(now));
  const players = rows.map(r => {
    const hits = r.perfect + r.great + r.good;
    const missed = Math.max(0, notesCount - hits);
    const occ = occById.get(r.id);
    const pl = occ?.player || null;
    let record = null, newBestCombo = false, newBestScore = false;
    if (pl) {
      ensureBeatState(pl);
      if (pl.beatWeek.week !== week) pl.beatWeek = { week, bestCombo: 0, bestScore: 0, plays: 0, grade: null };
      pl.beatWeek.plays += 1;
      newBestCombo = r.maxCombo > pl.beatWeek.bestCombo;
      newBestScore = r.score > pl.beatWeek.bestScore;
      if (newBestCombo) pl.beatWeek.bestCombo = r.maxCombo;
      if (newBestScore) pl.beatWeek.bestScore = r.score;
      pl.beatWeek.grade = gradeKey;
      record = { ...pl.beatWeek };
      // 보상 지급
      pl.coins = (pl.coins || 0) + coinGain(pl, grade.reward.coins || 0);
      pl.mats = pl.mats || {};
      for (const [k, v] of Object.entries(grade.reward.mats || {})) pl.mats[k] = (pl.mats[k] || 0) + v;
      if (grade.reward.rareSeeds) pl.rareSeeds = (pl.rareSeeds || 0) + grade.reward.rareSeeds;
    }
    return {
      id: r.id, nick: r.nick, score: r.score, combo: r.combo, maxCombo: r.maxCombo,
      perfect: r.perfect, great: r.great, good: r.good, missed,
      accuracy: Math.round((r.score / (notesCount * BEAT_SCORE.perfect)) * 100),
      rewarded: !!pl, record, newBestCombo, newBestScore
    };
  });
  const results = {
    id: g.id, at: now, grade: gradeKey, gradeEmoji: grade.emoji, gradeLabel: grade.label,
    accuracy: Math.round(accuracy * 100), totalScore, notesCount, playerCount,
    reward: grade.reward, rewardText: grade.text,
    players, week
  };
  g.results = results;
  st.lastResult = results;
  return { already: false, results, view: beatView(owner, now) };
}
