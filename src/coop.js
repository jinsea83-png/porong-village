/* 포롱 온실 마을 — Phase 8: 함께 노는 마을(협동 5종) · 첫 시작 튜토리얼 · NPC 선제 상호작용
   - 품앗이 물주기 / 즉석 선물·재료 / 반짝 협동 미션 / 광장 보물찾기 / 나란히 기념사진 & 방명록
   - 토토 할머니의 첫 시작 튜토리얼(4단계 + 환영 보상)
   - 주민 NPC가 먼저 다가와 말 걸기(인사·퀴즈·부탁·응원 선물)
   서버 권위 규칙 + 뷰. 네트워크 배달/점유자(presence) 계산은 server.js 가 맡는다. */
import crypto from 'node:crypto';
import { MAP_N, MAP_TILES, GH, inMap, idxOf } from './terrain.js';
import { kstDate } from './dates.js';
import {
  greenhouseOf, CROPS, RARE_PLANTS, ITEM_INFO, plantInfoOf, MAX_WATERS, addCrop
} from './greenhouse.js';
import { templateOf, addNews } from './npc.js';
import { waterCoinReward, coinGain } from './job_buffs.js';

/* ---------- 설정 (테스트에서 env 로 단축) ---------- */
export const COOP = {
  missionMs: Math.max(2000, Number(process.env.COOP_MISSION_SEC || 300) * 1000),
  missionCooldownMs: Math.max(0, Number(process.env.COOP_MISSION_COOLDOWN_SEC ?? 8) * 1000),
  treasureMs: Math.max(2000, Number(process.env.COOP_TREASURE_SEC || 120) * 1000),
  /* 💎 보물찾기 쿨다운 — 한 판이 끝난 뒤 마을당 3분(180초) 동안 새 판을 열 수 없다. 테스트는 env 로 단축 */
  treasureCooldownMs: Math.max(0, Number(process.env.COOP_TREASURE_COOLDOWN_SEC ?? 180) * 1000),
  waterDailyLimit: 5,
  waterReward: { coins: 10, seed: 2 },
  /* 🎁 즉석 선물 어뷰징 방지 — 하루 총 10회 · 같은 대상 하루 5회 · 한 번에 최대 10개 */
  giftDailyLimit: Math.max(1, Math.floor(Number(process.env.COOP_GIFT_DAILY_LIMIT || 10))),
  giftSameTargetDailyLimit: Math.max(1, Math.floor(Number(process.env.COOP_GIFT_TARGET_LIMIT || 5))),
  giftMaxAmount: Math.max(1, Math.floor(Number(process.env.COOP_GIFT_MAX_AMOUNT || 10))),
  npcApproachMs: Math.max(1000, Number(process.env.NPC_APPROACH_SEC || 75) * 1000),
  npcFirstApproachMs: Math.max(1000, Number(process.env.NPC_FIRST_APPROACH_SEC || 6) * 1000),
  npcAskTtlMs: Math.max(6000, Math.min(90000, Number(process.env.NPC_ASK_TTL_SEC || 30) * 1000))
};

const MAT_INFO = {
  wood: { label: '목재', emoji: '🪵' },
  seed: { label: '꽃씨', emoji: '🌸' },
  stone: { label: '돌', emoji: '🪨' }
};

const uid = () => crypto.randomUUID().slice(0, 8);

/** 남은 대기 시간을 사람이읽는 한국어로 — 예: 2분 30초 · 45초 */
function fmtWait(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec >= 60) {
    const m = Math.floor(sec / 60), s = sec % 60;
    return s ? `${m}분 ${s}초` : `${m}분`;
  }
  return `${sec}초`;
}

function kstDateTime(d = new Date()) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${date} ${time}`;
}

function rewardTextOf(r) {
  if (!r) return '';
  const parts = [];
  if (r.coins) parts.push(`🪙${r.coins}`);
  if (r.rareSeeds) parts.push(`🌰${r.rareSeeds}`);
  if (r.gems) parts.push(`✦${r.gems}`);
  for (const [k, v] of Object.entries(r.mats || {})) parts.push(`${MAT_INFO[k]?.emoji || ''}${v}`);
  return parts.join(' ');
}

/* =========================================================
   1) 상태 초기화
   ========================================================= */
export function freshCoopState() {
  return {
    date: kstDate(),
    waterGiven: 0,
    giftGiven: 0,
    giftByTarget: {},
    mission: null,
    missionSeq: 0,
    lastMissionEndAt: 0,
    treasure: null,
    treasureSeq: 0,
    lastTreasureEndAt: 0,
    guestbook: [],
    lastNpcAskAt: 0,
    askSeq: 0
  };
}

export function ensureCoopState(p, now = Date.now()) {
  if (!p) return null;
  if (!p.coop || typeof p.coop !== 'object') p.coop = freshCoopState();
  const c = p.coop;
  const today = kstDate(new Date(now));
  if (c.date !== today) { c.date = today; c.waterGiven = 0; c.giftGiven = 0; c.giftByTarget = {}; }
  if (!Number.isFinite(c.waterGiven)) c.waterGiven = 0;
  if (!Number.isFinite(c.giftGiven)) c.giftGiven = 0;
  if (!c.giftByTarget || typeof c.giftByTarget !== 'object' || Array.isArray(c.giftByTarget)) c.giftByTarget = {};
  if (c.mission === undefined) c.mission = null;
  if (!Number.isFinite(c.missionSeq)) c.missionSeq = 0;
  if (!Number.isFinite(c.lastMissionEndAt)) c.lastMissionEndAt = 0;
  if (c.treasure === undefined) c.treasure = null;
  if (!Number.isFinite(c.treasureSeq)) c.treasureSeq = 0;
  if (!Number.isFinite(c.lastTreasureEndAt)) c.lastTreasureEndAt = 0;
  if (!Array.isArray(c.guestbook)) c.guestbook = [];
  if (!Number.isFinite(c.lastNpcAskAt)) c.lastNpcAskAt = 0;
  if (!Number.isFinite(c.askSeq)) c.askSeq = 0;
  return c;
}

/* =========================================================
   2) 첫 시작 튜토리얼 + 환영 보상
   ========================================================= */
export const TUTORIAL_STEPS = [
  { icon: '🌾', title: '야외 밭 수확 · 걷기', text: '화면을 톡 누르면 그곳으로 걸어가요. 다 자란 밭 작물을 톡 누르면 바로 수확! 🌾 버튼으로 온실도 수확해요.' },
  { icon: '🌿', title: '온실 화단 · 교배', text: '온실을 톡 누르면 화단에 씨앗을 심고 물을 줄 수 있어요. 다 자란 작물은 🧬 교배소에서 희귀 품종으로 바꿔 보세요!' },
  { icon: '💬', title: '주민 대화 · 선물 · 의뢰판', text: '주민을 톡 누르면 대화와 선물을 나눠요. 📋 오늘의 의뢰판에서 하루 3건을 납품하면 보상도 받아요.' },
  { icon: '🚪', title: '친구 코드로 놀러가기', text: '⚙️ 설정에서 내 친구 코드(PRG-XXXX)를 복사해 알려 주세요. 마을회관의 🚪 놀러가기에 코드를 넣으면 친구 마을에 함께 놀러 가요!' }
];
export const TUTORIAL_REWARD = { coins: 100, mats: { wood: 20, seed: 15 }, rareSeeds: 1 };
export const TUTORIAL_REWARD_TEXT = '🪙+100 · 🪵+20 · 🌸+15 · 🌰+1';

export function ensureTutorial(p, now = Date.now()) {
  if (!p) return null;
  if (!p.tutorial || typeof p.tutorial !== 'object') {
    p.tutorial = { done: false, step: 0, rewarded: false, skipped: false, startedAt: now, doneAt: null };
  }
  const t = p.tutorial;
  if (!Number.isFinite(t.step)) t.step = 0;
  t.done = !!t.done; t.rewarded = !!t.rewarded; t.skipped = !!t.skipped;
  return t;
}

export function tutorialView(p) {
  ensureTutorial(p);
  const t = p.tutorial;
  return {
    done: t.done, step: t.step, rewarded: t.rewarded, skipped: t.skipped, doneAt: t.doneAt || null,
    total: TUTORIAL_STEPS.length, steps: TUTORIAL_STEPS, reward: TUTORIAL_REWARD, rewardText: TUTORIAL_REWARD_TEXT
  };
}

export function tutorialSetStep(p, step) {
  ensureTutorial(p);
  const n = Math.floor(Number(step));
  if (Number.isFinite(n)) p.tutorial.step = Math.max(0, Math.min(TUTORIAL_STEPS.length, n));
  return { ok: true, tutorial: tutorialView(p) };
}

export function tutorialComplete(p, now = Date.now()) {
  ensureTutorial(p, now);
  const t = p.tutorial;
  if (t.rewarded) {
    t.done = true;
    return { ok: true, already: true, reward: null, tutorial: tutorialView(p) };
  }
  t.done = true; t.rewarded = true; t.skipped = false; t.doneAt = now; t.step = TUTORIAL_STEPS.length;
  p.coins = (p.coins || 0) + coinGain(p, TUTORIAL_REWARD.coins);
  p.mats = p.mats || {};
  p.mats.wood = (p.mats.wood || 0) + TUTORIAL_REWARD.mats.wood;
  p.mats.seed = (p.mats.seed || 0) + TUTORIAL_REWARD.mats.seed;
  p.rareSeeds = (p.rareSeeds || 0) + TUTORIAL_REWARD.rareSeeds;
  return { ok: true, already: false, reward: TUTORIAL_REWARD, tutorial: tutorialView(p) };
}

export function tutorialSkip(p, now = Date.now()) {
  ensureTutorial(p, now);
  const t = p.tutorial;
  if (t.done) return { ok: true, already: true, tutorial: tutorialView(p) };
  t.done = true; t.skipped = true; t.doneAt = now;
  return { ok: true, tutorial: tutorialView(p) };
}

/* =========================================================
   3) 🎯 반짝 협동 미션
   ========================================================= */
export const MISSION_DEFS = [
  { defId: 'harvest', icon: '🌾', title: '5분 안에 함께 작물 6개 수확하기', short: '함께 작물 6개 수확', goal: 6, types: ['crop', 'farm', 'harvest'], reward: { coins: 120, rareSeeds: 1 } },
  { defId: 'gather', icon: '🪓', title: '5분 안에 함께 자재 8번 채집하기', short: '함께 자재 8번 채집', goal: 8, types: ['gather', 'tree'], reward: { coins: 120, rareSeeds: 1 } }
];

export function missionView(owner, now = Date.now()) {
  ensureCoopState(owner, now);
  const m = owner.coop.mission;
  const nextAt = owner.coop.lastMissionEndAt ? owner.coop.lastMissionEndAt + COOP.missionCooldownMs : 0;
  if (!m) {
    return { active: false, status: 'idle', id: null, defId: null, icon: '🎯', title: '', goal: 0, progress: 0, contributors: [], startedAt: 0, endsAt: 0, reward: null, rewardText: '', durationMs: COOP.missionMs, nextAt };
  }
  const def = MISSION_DEFS.find(d => d.defId === m.defId) || MISSION_DEFS[0];
  return {
    active: m.status === 'active' && now < m.endsAt,
    status: m.status,
    id: m.id, defId: m.defId, icon: def.icon, title: def.title, short: def.short,
    goal: def.goal, progress: Math.min(def.goal, m.progress || 0),
    contributors: Object.entries(m.contributors || {}).map(([id, v]) => ({ id, nick: v.nick, count: v.count })),
    startedAt: m.startedAt, endsAt: m.endsAt,
    reward: def.reward, rewardText: rewardTextOf(def.reward),
    durationMs: COOP.missionMs, nextAt
  };
}

/** 2명 이상이 모인 마을에 반짝 협동 미션을 연다 (자동/버튼 공용) */
export function missionStart(owner, occupants, now = Date.now(), opts = {}) {
  ensureCoopState(owner, now);
  const occ = occupants || [];
  const cur = owner.coop.mission;
  if (cur && cur.status === 'active' && cur.endsAt > now) {
    return { ok: false, code: 'active', error: '이미 반짝 협동 미션이 진행 중이에요!' };
  }
  if (occ.length < 2) {
    return { ok: false, code: 'need-two', error: '같은 마을에 2명 이상 모이면 협동 미션이 열려요!' };
  }
  if (!opts.force && now < (owner.coop.lastMissionEndAt || 0) + COOP.missionCooldownMs) {
    return { ok: false, code: 'cooldown', error: '아직 새 협동 미션을 열 시간이 아니에요. 잠시만 기다려 주세요!' };
  }
  const seq = owner.coop.missionSeq || 0;
  owner.coop.missionSeq = seq + 1;
  const def = MISSION_DEFS[seq % MISSION_DEFS.length];
  owner.coop.mission = {
    id: 'cm_' + uid(), defId: def.defId,
    startedAt: now, endsAt: now + COOP.missionMs,
    progress: 0, contributors: {}, status: 'active'
  };
  return { ok: true, mission: owner.coop.mission, def, view: missionView(owner, now) };
}

/** 각자의 기여도를 합산 */
export function missionNote(owner, actor, type, amount = 1, now = Date.now()) {
  ensureCoopState(owner, now);
  const m = owner.coop.mission;
  if (!m || m.status !== 'active' || now >= m.endsAt) return { changed: false };
  const def = MISSION_DEFS.find(d => d.defId === m.defId);
  if (!def || !def.types.includes(type)) return { changed: false };
  m.progress = Math.min(def.goal, (m.progress || 0) + amount);
  const c = m.contributors[actor.id] || (m.contributors[actor.id] = { nick: actor.nick, count: 0 });
  c.nick = actor.nick;
  c.count += amount;
  if (m.progress >= def.goal) {
    m.status = 'done';
    m.doneAt = now;
    owner.coop.lastMissionEndAt = now;
    return { changed: true, completed: true, def, mission: m, view: missionView(owner, now) };
  }
  return { changed: true, completed: false, def, mission: m, view: missionView(owner, now) };
}

/** 틱: 시간 종료 처리 + 2명 이상 모인 마을에 자동 시작 */
export function missionTick(owner, occupants, now = Date.now()) {
  ensureCoopState(owner, now);
  const out = { expired: false, started: false, view: null };
  const m = owner.coop.mission;
  if (m && m.status === 'active' && now >= m.endsAt) {
    m.status = 'expired';
    m.endedAt = now;
    owner.coop.lastMissionEndAt = now;
    out.expired = true;
  }
  const cur = owner.coop.mission;
  if ((!cur || cur.status !== 'active') && (occupants || []).length >= 2
    && now >= (owner.coop.lastMissionEndAt || 0) + COOP.missionCooldownMs) {
    const r = missionStart(owner, occupants, now, { force: false });
    if (r.ok) { out.started = true; out.def = r.def; }
  }
  out.view = missionView(owner, now);
  return out;
}

/* =========================================================
   4) 💎 광장 보물찾기 한 판
   ========================================================= */
const TREASURE_COUNT = 3;
const TREASURE_SPOTS = [
  [22, 26], [25, 25], [21, 22], [26, 23], [21, 26], [26, 26],
  [23, 21], [24, 27], [19, 24], [28, 24], [20, 21], [27, 21],
  [20, 28], [27, 28], [18, 23], [29, 23], [23, 18], [24, 30],
  [16, 24], [31, 24], [22, 28], [25, 20], [18, 20], [30, 29]
];

export function treasureView(owner, now = Date.now()) {
  ensureCoopState(owner, now);
  const t = owner.coop.treasure;
  const cooldownMs = COOP.treasureCooldownMs;
  const liveNow = !!(t && t.status === 'active' && now < t.endsAt);
  const nextAt = liveNow ? 0 : ((owner.coop.lastTreasureEndAt || 0) > 0 ? (owner.coop.lastTreasureEndAt + cooldownMs) : 0);
  const cooldownRemainingMs = liveNow ? 0 : Math.max(0, nextAt - now);
  const extra = { cooldownMs, nextAt, cooldownRemainingMs };
  if (!t) return { active: false, status: 'idle', id: null, chests: [], endsAt: 0, startedAt: 0, remaining: 0, durationMs: COOP.treasureMs, ...extra };
  const live = t.status === 'active' && now < t.endsAt;
  return {
    active: live, status: t.status, id: t.id, startedAt: t.startedAt, endsAt: t.endsAt,
    chests: (t.chests || []).map(c => ({
      id: c.id, x: c.x, y: c.y, opened: !!c.openedBy, openedBy: c.openedBy || null,
      openedByNick: c.openedByNick || null, openedAt: c.openedAt || 0
    })),
    remaining: (t.chests || []).filter(c => !c.openedBy).length,
    durationMs: COOP.treasureMs,
    ...extra
  };
}

function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function treasureStart(owner, occupants, now = Date.now()) {
  ensureCoopState(owner, now);
  const occ = occupants || [];
  if (occ.length < 2) return { ok: false, code: 'need-two', error: '💎 보물찾기는 같은 마을에 2명 이상 모였을 때 시작할 수 있어요!' };
  const cur = owner.coop.treasure;
  if (cur && cur.status === 'active' && cur.endsAt > now) {
    return { ok: false, code: 'active', error: '이미 보물찾기가 진행 중이에요! 남은 상자를 찾아보세요.' };
  }
  if (now < (owner.coop.lastTreasureEndAt || 0) + COOP.treasureCooldownMs) {
    const nextAt = (owner.coop.lastTreasureEndAt || 0) + COOP.treasureCooldownMs;
    const remainingMs = Math.max(0, nextAt - now);
    return {
      ok: false, code: 'cooldown', nextAt, remainingMs, remainingText: fmtWait(remainingMs),
      error: `💎 보물상자가 다시 나타나려면 ${fmtWait(remainingMs)} 남았어요! (한 판 끝나고 ${Math.round(COOP.treasureCooldownMs / 1000)}초 쿨다운)`
    };
  }
  const map = owner.map;
  const okSpot = (x, y) => inMap(x, y) && walkableOnMap(map, x, y)
    && !(map.buildings || []).some(b => (b.x === x && b.y === y) || (b.door && b.door.x === x && b.door.y === y));
  let pool = TREASURE_SPOTS.filter(([x, y]) => okSpot(x, y));
  if (pool.length < TREASURE_COUNT) {
    for (let r = 3; r <= 9 && pool.length < TREASURE_COUNT * 2; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (const dy of [-r, r]) {
          const x = Math.round(23.5 + dx), y = Math.round(23.5 + dy);
          if (okSpot(x, y) && !pool.some(([a, b]) => a === x && b === y)) pool.push([x, y]);
        }
      }
    }
  }
  if (pool.length < TREASURE_COUNT) return { ok: false, code: 'no-spot', error: '보물상자를 숨길 자리를 찾지 못했어요.' };
  const pick = shuffled(pool).slice(0, TREASURE_COUNT);
  const seq = (owner.coop.treasureSeq || 0) + 1;
  owner.coop.treasureSeq = seq;
  owner.coop.treasure = {
    id: 'tr_' + uid(),
    startedAt: now, endsAt: now + COOP.treasureMs,
    status: 'active',
    chests: pick.map(([x, y], i) => ({ id: 'c' + (i + 1), x, y, openedBy: null, openedAt: 0, openedByNick: null }))
  };
  return { ok: true, treasure: owner.coop.treasure, view: treasureView(owner, now) };
}

export function treasureOpen(owner, actor, chestId, pos, now = Date.now()) {
  ensureCoopState(owner, now);
  const t = owner.coop.treasure;
  if (!t || t.status !== 'active' || t.endsAt <= now) {
    return { ok: false, code: 'no-round', error: '지금은 보물찾기가 진행 중이 아니에요.' };
  }
  const ch = (t.chests || []).find(c => c.id === String(chestId || ''));
  if (!ch) return { ok: false, code: 'no-chest', error: '그 보물상자는 없어요.' };
  if (ch.openedBy) return { ok: false, code: 'opened', error: '이미 누군가 연 상자예요!' };
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)
    || Math.abs(pos.x - (ch.x + 0.5)) > 1.8 || Math.abs(pos.y - (ch.y + 0.5)) > 1.8) {
    return { ok: false, code: 'too-far', error: '보물상자 가까이 걸어가서 열어 보세요!' };
  }
  ch.openedBy = actor.id; ch.openedAt = now; ch.openedByNick = actor.nick;
  const remaining = t.chests.filter(c => !c.openedBy).length;
  if (remaining === 0) { t.status = 'done'; t.doneAt = now; owner.coop.lastTreasureEndAt = now; }
  return { ok: true, chest: { ...ch }, remaining, allOpened: remaining === 0, view: treasureView(owner, now) };
}

export function treasureTick(owner, now = Date.now()) {
  ensureCoopState(owner, now);
  const t = owner.coop.treasure;
  if (t && t.status === 'active' && now >= t.endsAt) {
    t.status = 'expired';
    t.endedAt = now;
    owner.coop.lastTreasureEndAt = now;
    return { expired: true, view: treasureView(owner, now) };
  }
  return { expired: false, view: null };
}

/* =========================================================
   5) 🌿 품앗이 물주기
   ========================================================= */
const ADJ_TILES = 1.6;

function walkableOnMap(map, x, y) {
  if (!inMap(x, y)) return false;
  const i = idxOf(x, y);
  if (map.tiles[i] === 'w') return false;
  if (GH.some(([gx, gy]) => gx === x && gy === y)) return false;
  if ((map.buildings || []).some(b => b.x === x && b.y === y)) return false;
  return true;
}

function canWalkOnMap(map, sx, sy, tx, ty) {
  if (!walkableOnMap(map, sx, sy) || !walkableOnMap(map, tx, ty)) return false;
  if (sx === tx && sy === ty) return true;
  const seen = new Uint8Array(MAP_TILES);
  const q = [[sx, sy]];
  seen[idxOf(sx, sy)] = 1;
  for (let head = 0; head < q.length; head++) {
    const [x, y] = q[head];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!walkableOnMap(map, nx, ny)) continue;
      if (nx === tx && ny === ty) return true;
      const ni = idxOf(nx, ny);
      if (seen[ni]) continue;
      seen[ni] = 1;
      q.push([nx, ny]);
    }
  }
  return false;
}

function nearTile(pos, tx, ty, max = ADJ_TILES) {
  return Math.abs(pos.x - (tx + 0.5)) <= max && Math.abs(pos.y - (ty + 0.5)) <= max;
}

function standNeighbors(x, y) {
  return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1], [x, y]];
}

function greenhouseStands() {
  const out = [];
  for (const [gx, gy] of GH) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = gx + dx, ny = gy + dy;
      if (inMap(nx, ny) && !GH.some(([a, b]) => a === nx && b === ny) && !out.some(([a, b]) => a === nx && b === ny)) out.push([nx, ny]);
    }
  }
  return out;
}

function checkNearOnOwner(owner, pos, targetTiles, standTiles) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
    return { ok: false, code: 'no-pos', error: '위치를 확인할 수 없어요. 다시 시도해 주세요.' };
  }
  const sx = Math.floor(pos.x), sy = Math.floor(pos.y);
  const reachable = (standTiles || targetTiles).some(([x, y]) => walkableOnMap(owner.map, x, y) && canWalkOnMap(owner.map, sx, sy, x, y));
  if (!reachable) return { ok: false, code: 'blocked', error: '물이 가로막고 있어 갈 수 없어요! 다른 길로 걸어가 보세요.' };
  if (!targetTiles.some(([x, y]) => nearTile(pos, x, y))) {
    return { ok: false, code: 'too-far', error: '가까이 걸어가야 품앗이 물을 줄 수 있어요.' };
  }
  return { ok: true };
}

/** 마을 주인의 화분/밭 중 아직 자라는(물 줄 수 있는) 자리 목록 */
export function waterTargetsView(owner, now = Date.now()) {
  if (!owner || !owner.map) return { garden: [], farm: [] };
  const garden = [];
  const g = greenhouseOf(owner);
  g.plots.forEach((pl, i) => {
    if (!pl) return;
    if (pl.endAt <= now) return;
    const info = plantInfoOf(pl.crop) || CROPS.basil;
    garden.push({ kind: 'garden', idx: i, crop: pl.crop, name: info.name, emoji: info.emoji || '🌿', leftMs: Math.max(0, pl.endAt - now), helped: !!pl.helped });
  });
  const farm = [];
  for (const k of Object.keys(owner.map.farm || {})) {
    const f = owner.map.farm[k];
    if (!f || !f.crop) continue;
    if (f.readyAt <= now) continue;
    const idx = Number(k);
    const info = CROPS[f.crop] || CROPS.basil;
    farm.push({ kind: 'farm', idx, x: idx % MAP_N, y: Math.floor(idx / MAP_N), crop: f.crop, name: info.name, emoji: info.emoji || '🌱', leftMs: Math.max(0, f.readyAt - now), helped: !!f.helped });
  }
  return { garden, farm };
}

export function waterApply(actor, owner, kind, idx, pos, now = Date.now()) {
  ensureCoopState(actor, now);
  ensureCoopState(owner, now);
  if (!owner || !owner.map) return { ok: false, code: 'no-owner', error: '그 마을은 지금 없어요.' };
  if (owner.id === actor.id) return { ok: false, code: 'self', error: '친구 마을에 놀러 가서 그 마을의 화분·밭에 품앗이 물을 줄 수 있어요!' };
  idx = Number(idx);
  let label = ''; let crop = '';
  if (kind === 'garden') {
    const g = greenhouseOf(owner);
    const pl = Number.isInteger(idx) ? g.plots[idx] : null;
    if (!pl) return { ok: false, code: 'empty', error: '그 화분에는 작물이 없어요.' };
    const chk = checkNearOnOwner(owner, pos, GH, greenhouseStands());
    if (!chk.ok) return chk;
    if (pl.endAt <= now) return { ok: false, code: 'ready', error: '이미 다 자란 작물이에요! 수확을 기다리는 중이에요.', hint: 'ready' };
    if (pl.helped) return { ok: false, code: 'already', error: '이미 품앗이 물을 준 화분이에요.' };
    pl.endAt = Math.max(now + 1000, pl.endAt - Math.round((pl.growMs || 0) * 0.25));
    pl.helped = true;
    const info = plantInfoOf(pl.crop) || CROPS.basil;
    label = `${info.emoji} ${info.name}`; crop = pl.crop;
  } else if (kind === 'farm') {
    const farm = owner.map.farm || (owner.map.farm = {});
    const f = Number.isInteger(idx) ? farm[idx] : null;
    if (!f || !f.crop) return { ok: false, code: 'empty', error: '그 밭에는 작물이 없어요.' };
    const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
    const chk = checkNearOnOwner(owner, pos, [[x, y]], standNeighbors(x, y));
    if (!chk.ok) return chk;
    if (f.readyAt <= now) return { ok: false, code: 'ready', error: '이미 다 자란 작물이에요! 수확을 기다리는 중이에요.', hint: 'ready' };
    if (f.helped) return { ok: false, code: 'already', error: '이미 품앗이 물을 준 밭이에요.' };
    f.readyAt = Math.max(now + 1000, f.readyAt - Math.round((f.growMs || 0) * 0.25));
    f.helped = true;
    const info = CROPS[f.crop] || CROPS.basil;
    label = `${info.emoji} ${info.name}`; crop = f.crop;
  } else {
    return { ok: false, code: 'bad-kind', error: '물을 줄 곳을 찾을 수 없어요.' };
  }

  let rewarded = false;
  let rewardCoins = 0;
  if (actor.coop.waterGiven < COOP.waterDailyLimit) {
    actor.coop.waterGiven += 1;
    rewarded = true;
    /* 꽃지기: 물주기·돌봄 코인 보상 +20% (황금 드래곤 코인 +30% 중첩) */
    rewardCoins = waterCoinReward(actor, COOP.waterReward.coins);
    actor.coins = (actor.coins || 0) + rewardCoins;
    actor.mats.seed = (actor.mats.seed || 0) + COOP.waterReward.seed;
  }
  return {
    ok: true, kind, idx, label, crop, rewarded,
    reward: rewarded ? { coins: rewardCoins, mats: { seed: COOP.waterReward.seed } } : null,
    rewardText: rewarded ? `🪙+${rewardCoins} 🌸+${COOP.waterReward.seed}` : '',
    waterGiven: actor.coop.waterGiven, dailyLimit: COOP.waterDailyLimit,
    remaining: Math.max(0, COOP.waterDailyLimit - actor.coop.waterGiven)
  };
}

/* =========================================================
   6) 🎁 즉석 선물·재료 주고받기
   ========================================================= */
export function giftItemInfo(kind, key) {
  if (kind === 'crop') {
    const info = ITEM_INFO[key];
    return info ? { label: info.name, emoji: info.emoji } : null;
  }
  if (kind === 'mat') {
    const m = MAT_INFO[key];
    return m ? { label: m.label, emoji: m.emoji } : null;
  }
  if (kind === 'gem') return { label: '별빛 보석', emoji: '✦' };
  if (kind === 'rareSeed') return { label: '희귀 씨앗', emoji: '🌰' };
  return null;
}

export function giftApply(actor, target, payload = {}, now = Date.now()) {
  ensureCoopState(actor, now);
  const kind = String(payload.kind || '');
  const amount = Math.floor(Number(payload.amount));
  if (!Number.isFinite(amount) || amount < 1 || amount > COOP.giftMaxAmount) {
    return { ok: false, code: 'bad-amount', error: `보낼 수량은 1~${COOP.giftMaxAmount}개 사이로 정해 주세요.` };
  }
  const info = giftItemInfo(kind, payload.key);
  if (!info) return { ok: false, code: 'bad-item', error: '알 수 없는 선물이에요.' };
  /* 🎁 어뷰징 방지 — 서버 권위 일일 선물 상한: 1인 하루 총 10회 · 같은 대상 하루 5회 */
  const targetId = String((target && target.id) || '');
  const sentToday = actor.coop.giftGiven || 0;
  const sentToTarget = (actor.coop.giftByTarget || {})[targetId] || 0;
  if (sentToday >= COOP.giftDailyLimit) {
    return {
      ok: false, code: 'gift-daily-limit', error: `🎁 오늘 보낸 선물이 ${COOP.giftDailyLimit}회로 가득 찼어요! 내일 다시 선물해 주세요.`,
      giftGiven: sentToday, giftLimit: COOP.giftDailyLimit, remaining: 0
    };
  }
  if (sentToTarget >= COOP.giftSameTargetDailyLimit) {
    return {
      ok: false, code: 'gift-target-limit', error: `🎁 오늘 이 친구에게는 선물을 ${COOP.giftSameTargetDailyLimit}번까지 보낼 수 있어요. 내일 또 선물해 주세요!`,
      targetGiven: sentToTarget, targetLimit: COOP.giftSameTargetDailyLimit, targetRemaining: 0
    };
  }
  let key = String(payload.key || '');
  if (kind === 'crop') {
    const g = greenhouseOf(actor);
    const have = g.crops[key] || 0;
    if (have < amount) return { ok: false, code: 'lack', error: `${info.label}이(가) 부족해요. (보유 ${have}개)` };
    g.crops[key] = have - amount;
    addCrop(target, key, amount);
  } else if (kind === 'mat') {
    key = ['wood', 'seed', 'stone'].includes(payload.key) ? payload.key : '';
    if (!key) return { ok: false, code: 'bad-item', error: '알 수 없는 자재예요.' };
    actor.mats = actor.mats || {};
    target.mats = target.mats || {};
    const have = actor.mats[key] || 0;
    if (have < amount) return { ok: false, code: 'lack', error: `${info.label}이(가) 부족해요. (보유 ${have}개)` };
    actor.mats[key] = have - amount;
    target.mats[key] = (target.mats[key] || 0) + amount;
  } else if (kind === 'gem') {
    key = 'gem';
    const have = actor.gems || 0;
    if (have < amount) return { ok: false, code: 'lack', error: `별빛 보석이 부족해요. (보유 ${have}개)` };
    actor.gems = have - amount;
    target.gems = (target.gems || 0) + amount;
  } else if (kind === 'rareSeed') {
    key = 'rareSeed';
    const have = actor.rareSeeds || 0;
    if (have < amount) return { ok: false, code: 'lack', error: `희귀 씨앗이 부족해요. (보유 ${have}개)` };
    actor.rareSeeds = have - amount;
    target.rareSeeds = (target.rareSeeds || 0) + amount;
  } else {
    return { ok: false, code: 'bad-item', error: '알 수 없는 선물이에요.' };
  }
  /* 성공한 선물만 일일 카운트에 더한다 */
  actor.coop.giftGiven = sentToday + 1;
  if (!actor.coop.giftByTarget || typeof actor.coop.giftByTarget !== 'object') actor.coop.giftByTarget = {};
  actor.coop.giftByTarget[targetId] = sentToTarget + 1;
  return {
    ok: true, kind, key, amount, label: info.label, emoji: info.emoji,
    giftGiven: actor.coop.giftGiven, giftLimit: COOP.giftDailyLimit,
    giftRemaining: Math.max(0, COOP.giftDailyLimit - actor.coop.giftGiven),
    targetGiven: actor.coop.giftByTarget[targetId], targetLimit: COOP.giftSameTargetDailyLimit,
    targetRemaining: Math.max(0, COOP.giftSameTargetDailyLimit - actor.coop.giftByTarget[targetId])
  };
}

/* =========================================================
   7) 📸 나란히 기념사진 & 📖 방명록 스탬프
   ========================================================= */
export const GUESTBOOK_STAMPS = ['🌿', '🌸', '✨', '🏡', '💛'];

export function guestbookView(p) {
  ensureCoopState(p);
  const entries = (p.coop.guestbook || []).slice(-40).reverse();
  return { total: (p.coop.guestbook || []).length, entries };
}

function stampFor(pid, now) {
  let h = (now >>> 0);
  for (let i = 0; i < String(pid).length; i++) h = (Math.imul(h, 31) + String(pid).charCodeAt(i)) >>> 0;
  return GUESTBOOK_STAMPS[h % GUESTBOOK_STAMPS.length];
}

export function photoStamp(owner, occupants, actor, now = Date.now()) {
  ensureCoopState(owner, now);
  const occ = (occupants && occupants.length) ? occupants : [{ id: actor.id, nick: actor.nick, player: actor }];
  const date = kstDateTime(new Date(now));
  const made = [];
  /* 이 마을(집주인)의 방명록에 참여한 모두의 날짜·닉네임·스탬프를 자동으로 찍는다 */
  for (const o of occ) {
    const entry = {
      id: 'gb_' + uid(), at: now, date,
      nick: o.nick, playerId: o.id,
      stamp: stampFor(o.id, now),
      msg: o.id === owner.id ? '함께 기념사진 📸' : '함께 기념사진 · 방명록 도장 📸'
    };
    owner.coop.guestbook.push(entry);
    made.push(entry);
  }
  if (owner.coop.guestbook.length > 60) owner.coop.guestbook.splice(0, owner.coop.guestbook.length - 60);
  /* 서로의 마을 방명록: 방문객의 내 마을 방명록에도 '놀러 온 기념' 한 줄을 남긴다 */
  const visitEntries = [];
  for (const o of occ) {
    if (o.id === owner.id) continue;
    const op = o.player || o;
    ensureCoopState(op, now);
    const entry = {
      id: 'gb_' + uid(), at: now, date,
      nick: owner.nick, playerId: owner.id,
      stamp: stampFor(owner.id, now),
      msg: `${actor.nick} 님이 ${owner.nick}의 마을에서 함께 기념사진 📸`
    };
    op.coop.guestbook.push(entry);
    if (op.coop.guestbook.length > 60) op.coop.guestbook.splice(0, op.coop.guestbook.length - 60);
    visitEntries.push({ playerId: o.id, entry });
  }
  return { ok: true, date, entries: made, visitEntries, names: occ.map(o => o.nick), ownerId: owner.id };
}

/* =========================================================
   8) 주민 NPC 선제 상호작용 (먼저 다가와 인사·퀴즈·부탁·응원 선물)
   ========================================================= */
const QUIZ_POOL = [
  { question: '해바라기는 어느 쪽을 향해 필까요?', options: ['해님 쪽 ☀️', '달님 쪽 🌙'], correct: 0 },
  { question: '딸기가 빨갛게 익으면 어떻게 될까요?', options: ['달콤해져요 🍓', '매워져요 🌶️'], correct: 0 },
  { question: '비 온 뒤 숲에서 자주 보는 것은?', options: ['버섯 🍄', '선인장 🌵'], correct: 0 },
  { question: '꽃에 물을 언제 주면 좋을까요?', options: ['흙이 마를 때 💧', '하루 종일 계속 🌊'], correct: 0 },
  { question: '나무의 나이를 알려 주는 것은?', options: ['나무의 나이테 🪵', '잎사귀 개수 🍃'], correct: 0 }
];
export const NPC_ASK_KINDS = ['cheer', 'quiz', 'favor', 'greet'];
export const NPC_ASK_REWARD = { coins: 10 };

export function npcAskCreate(target, owner, npc, now = Date.now()) {
  ensureCoopState(target, now);
  const t = templateOf(npc);
  const seq = target.coop.askSeq || 0;
  target.coop.askSeq = seq + 1;
  const kind = NPC_ASK_KINDS[seq % NPC_ASK_KINDS.length];
  let line = ''; let question = null; let options = null; let correct = null;
  if (kind === 'cheer') line = `${t.name}: "오늘도 마을을 정성껏 가꾸고 있네요! 작은 응원의 선물이에요 🪙+10"`;
  else if (kind === 'greet') line = `${t.name}: "안녕! 오늘도 만나서 반가워요. 잠깐 인사 나눠요!"`;
  else if (kind === 'favor') line = `${t.name}: "혹시 꽃밭에 물 한 번 줘 볼래요? 고맙다고 선물 드릴게요!"`;
  else {
    const q = QUIZ_POOL[(target.coop.askSeq + seq) % QUIZ_POOL.length];
    question = q.question; options = q.options.slice(); correct = q.correct;
    line = `${t.name}: "잠깐 퀴즈 하나! ${q.question}"`;
  }
  const ask = {
    id: 'ask_' + uid(), npcId: npc.id, npcName: t.name, npcSprite: t.sprite, kind,
    line, question, options, correct,
    reward: { coins: NPC_ASK_REWARD.coins },
    createdAt: now, expiresAt: now + COOP.npcAskTtlMs
  };
  target.npcAsk = ask;
  target.coop.lastNpcAskAt = now;
  return ask;
}

export function npcAskAnswer(target, id, choice, now = Date.now()) {
  const ask = target.npcAsk;
  if (!ask || ask.id !== String(id || '')) {
    return { ok: false, code: 'no-ask', error: '주민의 이야기가 이미 끝났어요.' };
  }
  if (now > ask.expiresAt) {
    target.npcAsk = null;
    return { ok: false, code: 'expired', error: '이야기가 끝났어요. 다음에 또 인사해요!' };
  }
  target.npcAsk = null;
  let correct = true;
  if (ask.kind === 'quiz') correct = Number(choice) === Number(ask.correct);
  let coins = 0;
  if (correct) {
    coins = ask.reward?.coins || NPC_ASK_REWARD.coins;
    target.coins = (target.coins || 0) + coins;
  }
  let reply;
  if (ask.kind === 'quiz') {
    reply = correct
      ? `${ask.npcName}: "딩동댕! 정답이에요. 최고예요! 🪙+${coins}"`
      : `${ask.npcName}: "아쉽네요! 정답은 '${ask.options?.[ask.correct] ?? ''}'이었어요. 다음엔 꼭 맞혀요~"`;
  } else if (ask.kind === 'cheer') {
    reply = `${ask.npcName}: "고마워요! 오늘도 힘차게 지내요! 🪙+${coins}"`;
  } else if (ask.kind === 'favor') {
    reply = `${ask.npcName}: "고마워요! 덕분에 꽃밭이 더 예뻐지겠네요. 🪙+${coins}"`;
  } else {
    reply = `${ask.npcName}: "반가웠어요! 좋은 하루 보내요. 🪙+${coins}"`;
  }
  return { ok: true, correct, coins, granted: coins > 0, reply, kind: ask.kind, npcId: ask.npcId, npcName: ask.npcName, rewardText: coins ? `🪙+${coins}` : '' };
}

/* =========================================================
   9) 마을 뷰 (villageView 에 붙는다)
   ========================================================= */
export function coopView(owner, now = Date.now()) {
  ensureCoopState(owner, now);
  return {
    mission: missionView(owner, now),
    treasure: treasureView(owner, now),
    guestbook: guestbookView(owner),
    waterTargets: waterTargetsView(owner, now),
    waterMeta: { dailyLimit: COOP.waterDailyLimit, reward: COOP.waterReward, rewardText: `🪙+${COOP.waterReward.coins} 🌸+${COOP.waterReward.seed}` },
    treasureMeta: { durationMs: COOP.treasureMs, count: TREASURE_COUNT, cooldownMs: COOP.treasureCooldownMs },
    giftMeta: { dailyLimit: COOP.giftDailyLimit, sameTargetDailyLimit: COOP.giftSameTargetDailyLimit, maxAmount: COOP.giftMaxAmount },
    missionMeta: { durationMs: COOP.missionMs }
  };
}

export function coopMeta() {
  return {
    missionSec: Math.round(COOP.missionMs / 1000),
    missionCooldownSec: Math.round(COOP.missionCooldownMs / 1000),
    treasureSec: Math.round(COOP.treasureMs / 1000),
    treasureCooldownSec: Math.round(COOP.treasureCooldownMs / 1000),
    giftDailyLimit: COOP.giftDailyLimit,
    giftSameTargetDailyLimit: COOP.giftSameTargetDailyLimit,
    giftMaxAmount: COOP.giftMaxAmount,
    waterDailyLimit: COOP.waterDailyLimit,
    waterReward: COOP.waterReward,
    npcApproachSec: Math.round(COOP.npcApproachMs / 1000),
    npcAskReward: NPC_ASK_REWARD,
    missionDefs: MISSION_DEFS.map(d => ({ defId: d.defId, icon: d.icon, title: d.title, goal: d.goal, reward: d.reward })),
    treasureCount: TREASURE_COUNT,
    tutorialSteps: TUTORIAL_STEPS,
    tutorialReward: TUTORIAL_REWARD,
    tutorialRewardText: TUTORIAL_REWARD_TEXT,
    guestbookStamps: GUESTBOOK_STAMPS
  };
}
