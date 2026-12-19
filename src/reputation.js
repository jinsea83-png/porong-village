/* 포롱 온실 마을 — 🏡 마을 명성 · 살림 장인 + 🎀 꾸미기 (싱글 S2)
   - 수확·의뢰·교배·호감도·방문·기념사진·낚시·생물 관찰 등 활동으로 마을 명성 점수 누적 → Lv.1~10
   - 레벨별 야외 가구 소품 12종 해금 → 🎀 꾸미기 드로어에서 풀밭('g') 타일 위 배치/이동/회수
   - 소품은 타일 보행 판정을 바꾸지 않는다(순수 장식 · drawScene 깊이 정렬에만 참여) */
import crypto from 'node:crypto';
import { MAP_N, MAP_TILES, idxOf, inMap, GH, isV3CourtTile } from './terrain.js';
import { LANDMARK_SITE } from './landmark.js';
import { MURAL_SITE } from './mural.js';
import { repBuffMul } from './cooking.js';   // Phase 11: 🍳 요리 '명성 부스트' 버프 배율(활성 버프 없으면 1)
import { coinGain } from './job_buffs.js';

export const REP_LEVELS = [
  { level: 1, min: 0, title: '새싹 살림꾼' },
  { level: 2, min: 40, title: '정원 손님' },
  { level: 3, min: 100, title: '살림 초보' },
  { level: 4, min: 180, title: '동네 살림꾼' },
  { level: 5, min: 280, title: '마을 살림꾼' },
  { level: 6, min: 420, title: '살림 달인' },
  { level: 7, min: 600, title: '온실 명인' },
  { level: 8, min: 820, title: '마을 명인' },
  { level: 9, min: 1100, title: '살림 장인' },
  { level: 10, min: 1500, title: '포롱 살림 장인' }
];
export const REP_MAX_LEVEL = REP_LEVELS.length;

/* ---------- 레벨업 보상 (Lv.2~10): 코인 + 꽃씨/희귀 씨앗, 레벨에 따라 점증 ---------- */
export const REP_LEVEL_REWARDS = {
  2:  { coins: 150, flowerSeeds: 2, rareSeeds: 0 },
  3:  { coins: 250, flowerSeeds: 2, rareSeeds: 1 },
  4:  { coins: 320, flowerSeeds: 3, rareSeeds: 0 },
  5:  { coins: 420, flowerSeeds: 3, rareSeeds: 1 },
  6:  { coins: 550, flowerSeeds: 4, rareSeeds: 2 },
  7:  { coins: 700, flowerSeeds: 4, rareSeeds: 2 },
  8:  { coins: 850, flowerSeeds: 5, rareSeeds: 2 },
  9:  { coins: 1050, flowerSeeds: 5, rareSeeds: 3 },
  10: { coins: 1500, flowerSeeds: 6, rareSeeds: 4 }
};
export function levelReward(level) {
  const r = REP_LEVEL_REWARDS[level];
  return r ? { ...r } : { coins: 0, flowerSeeds: 0, rareSeeds: 0 };
}

/* ---------- 야외 가구 소품 12종 (레벨별 해금) ---------- */
export const DECOR_ITEMS = [
  // Lv.1 — 시작부터 3종
  { id: 'bench', name: '나무 벤치', emoji: '🪑', unlock: 1, desc: '튼튼하게 이어 붙인 등받이 원목 벤치 · 누구나 앉아 쉬어 가는 자리' },
  { id: 'stone_path', name: '돌 징검다리', emoji: '🪨', unlock: 1, desc: '잔디 위로 살짝 솟은 둥근 징검다리 세 개' },
  { id: 'birdbath', name: '돌 새목욕탕', emoji: '🐦', unlock: 1, desc: '맑은 물이 고인 돌 대야 · 참새가 씻으러 와요' },
  // Lv.2
  { id: 'planter', name: '화분대', emoji: '🪴', unlock: 2, desc: '꽃이 가득 핀 테라코타 화분 세 개' },
  { id: 'birdhouse', name: '새집', emoji: '🐦', unlock: 2, desc: '기둥 위 작은 나무 새집 · 날아든 새가 머물러요' },
  { id: 'garden_table', name: '원목 티테이블', emoji: '☕', unlock: 2, desc: '따뜻한 차와 다과를 올려놓는 낮은 원목 티테이블' },
  // Lv.3
  { id: 'lamp', name: '가로등', emoji: '🏮', unlock: 3, desc: '밤이 되면 은은하게 불이 들어오는 정원 가로등' },
  { id: 'flower_cart', name: '꽃 수레', emoji: '🌼', unlock: 3, desc: '꽃바구니를 가득 실은 나무 두 바퀴 수레' },
  { id: 'flag_post', name: '마을 깃발', emoji: '🚩', unlock: 3, desc: '산들바람에 펄럭이는 포롱 마을 깃발' },
  // Lv.4
  { id: 'scarecrow', name: '허수아비', emoji: '🌾', unlock: 4, desc: '밀짚모자를 쓴 다정한 밭 지킴이 허수아비' },
  { id: 'hydrangea', name: '수국 화단', emoji: '💠', unlock: 4, desc: '하늘빛과 보랏빛 수국이 모여 핀 동그란 화단' },
  { id: 'lantern_stone', name: '정원 석등', emoji: '🪔', unlock: 4, desc: '돌기둥 위 따뜻한 불빛이 머무는 전통 정원 석등' },
  // Lv.5
  { id: 'picnic', name: '피크닉 매트', emoji: '🧺', unlock: 5, desc: '체크무늬 매트와 바구니 · 소풍 나온 기분' },
  { id: 'parasol', name: '줄무늬 파라솔', emoji: '🏖️', unlock: 5, desc: '햇살을 가려 주는 상큼한 줄무늬 정원 파라솔' },
  { id: 'bonsai', name: '소나무 분재', emoji: '🌲', unlock: 5, desc: '돌 받침 위 옹기종기 가지를 뻗은 소나무 분재' },
  // Lv.6
  { id: 'flower_arch', name: '꽃 아치', emoji: '🌺', unlock: 6, desc: '꽃덩굴이 타고 오른 하얀 정원 아치' },
  { id: 'pergola', name: '등나무 쉼터', emoji: '🌿', unlock: 6, desc: '보랏빛 등나무가 흐드러진 나무 그늘 쉼터' },
  { id: 'bunny_statue', name: '토끼 석상', emoji: '🐇', unlock: 6, desc: '긴 귀를 쫑긋 세운 다정한 돌 토끼 석상' },
  // Lv.7
  { id: 'mailbox', name: '포롱 우체통', emoji: '📮', unlock: 7, desc: '빨간 지붕의 포롱 우체통 · 편지가 모여요' },
  { id: 'clock_post', name: '정원 시계탑', emoji: '🕰️', unlock: 7, desc: '동그란 문자판이 달린 작은 정원 시계 기둥' },
  { id: 'pond_mini', name: '연꽃 연못', emoji: '🪷', unlock: 7, desc: '연잎과 연꽃이 떠 있는 작은 돌 연못' },
  // Lv.8
  { id: 'swing', name: '정원 그네', emoji: '🛝', unlock: 8, desc: '나무 기둥에 매단 흔들흔들 정원 그네' },
  { id: 'hammock', name: '나무 해먹', emoji: '🛖', unlock: 8, desc: '두 나무 기둥 사이에 느긋하게 매단 해먹' },
  { id: 'windmill', name: '미니 풍차', emoji: '🌬️', unlock: 8, desc: '바람에 슁글슁글 돌아가는 작은 풍차' },
  // Lv.9
  { id: 'fountain', name: '꽃분수', emoji: '⛲', unlock: 9, desc: '물이 찰랑이는 작은 돌 분수' },
  { id: 'campfire', name: '돌 화덕', emoji: '🔥', unlock: 9, desc: '장작불이 타닥타닥 타오르는 돌 화덕' },
  { id: 'wishing_well', name: '소원 우물', emoji: '🪣', unlock: 9, desc: '지붕 아래 동전을 던지는 돌 우물' },
  // Lv.10
  { id: 'star_lamp', name: '별빛 등대', emoji: '🗼', unlock: 10, desc: '밤하늘 별을 닮은 빛을 반짝이는 등대 소품' },
  { id: 'rainbow_arch', name: '무지개 아치', emoji: '🌈', unlock: 10, desc: '일곱 빛깔 리본이 걸린 축제용 무지개 아치' },
  { id: 'telescope', name: '별빛 망원경', emoji: '🔭', unlock: 10, desc: '밤하늘 별을 올려다보는 놋쇠 망원경과 삼각대' }
];
export const DECOR_BY_ID = Object.fromEntries(DECOR_ITEMS.map(d => [d.id, d]));
export const DECOR_ORDER = DECOR_ITEMS.map(d => d.id);
export const DECOR_LIMIT = 48;   // 마을당 최대 배치 수

/* ---------- 명성 점수표 (활동별) ---------- */
export const REP_POINTS = {
  harvest_crop: 3, farm_harvest: 2, greenhouse: 3, gather: 1, tree: 1, terraform: 1,
  request_claim: 4, breed: 3, craft: 2, npc_talk: 1, npc_gift: 2,
  visit: 3, photo: 4,
  fish_catch: 2, fish_new: 4, creature_observe: 1, creature_new: 2,
  mission_claim: 2, checkin: 2,
  coop_water: 2, coop_treasure: 3, coop_landmark: 2, coop_landmark_done: 10, coop_mural: 1, coop_beat: 5
};

/* ---------- 상태 ---------- */
export function freshRepState() {
  return { score: 0, level: 1, history: [] };
}
export function ensureRep(p) {
  if (!p.rep || typeof p.rep !== 'object') p.rep = freshRepState();
  const r = p.rep;
  if (!Number.isFinite(r.score) || r.score < 0) r.score = 0;
  if (!Array.isArray(r.history)) r.history = [];
  r.level = levelForScore(r.score).level;
  if (!Array.isArray(p.decor)) p.decor = [];
  p.decor = p.decor.filter(d => d && DECOR_BY_ID[d.item] && Number.isInteger(d.x) && Number.isInteger(d.y) && inMap(d.x, d.y));
  return r;
}

export function levelForScore(score) {
  let cur = REP_LEVELS[0];
  for (const l of REP_LEVELS) if (score >= l.min) cur = l;
  return cur;
}
export function levelInfo(level) {
  return REP_LEVELS[Math.max(1, Math.min(REP_MAX_LEVEL, level)) - 1] || REP_LEVELS[0];
}
export function unlocksForLevel(level) {
  return DECOR_ITEMS.filter(d => d.unlock === level).map(d => ({ id: d.id, name: d.name, emoji: d.emoji }));
}
export function unlockedItems(level) {
  return DECOR_ITEMS.filter(d => d.unlock <= level);
}

/** 명성 점수 더하기 — { gain, score, prevLevel, level, leveled, levelsUp, unlocks } */
export function addRep(p, n, reason = '') {
  const r = ensureRep(p);
  let mul = 1;
  try { mul = repBuffMul(p); } catch (e) { mul = 1; }
  const gain = Math.max(0, Math.round((Number(n) || 0) * mul));
  if (!gain) return { gain: 0, score: r.score, level: r.level, prevLevel: r.level, leveled: false, levelsUp: [], unlocks: [] };
  const prevLevel = r.level;
  r.score += gain;
  const li = levelForScore(r.score);
  r.level = li.level;
  r.history.push({ at: Date.now(), gain, reason, score: r.score, level: r.level });
  if (r.history.length > 40) r.history.splice(0, r.history.length - 40);
  const leveled = r.level > prevLevel;
  const levelsUp = [];
  const unlocks = [];
  const rewards = { coins: 0, flowerSeeds: 0, rareSeeds: 0 };
  const rewardList = [];
  for (let l = prevLevel + 1; l <= r.level; l++) {
    levelsUp.push(l);
    unlocks.push(...unlocksForLevel(l));
    const rw = levelReward(l);
    rewards.coins += rw.coins;
    rewards.flowerSeeds += rw.flowerSeeds;
    rewards.rareSeeds += rw.rareSeeds;
    rewardList.push({ level: l, ...rw });
  }
  if (leveled) {
    // 레벨업 즉시 계정에 지급 — 코인은 p.coins(황금 드래곤 +30% 반영), 꽃씨는 mats.seed, 희귀 씨앗은 rareSeeds
    if (rewards.coins) p.coins = (p.coins || 0) + coinGain(p, rewards.coins);
    if (rewards.flowerSeeds) { if (!p.mats) p.mats = { wood: 0, seed: 0, stone: 0 }; p.mats.seed = (p.mats.seed || 0) + rewards.flowerSeeds; }
    if (rewards.rareSeeds) p.rareSeeds = (p.rareSeeds || 0) + rewards.rareSeeds;
  }
  return { gain, score: r.score, prevLevel, level: r.level, title: li.title, leveled, levelsUp, unlocks, rewards, rewardList };
}

export function levelUpText(res) {
  if (!res || !res.leveled) return '';
  const parts = res.levelsUp.map(l => `Lv.${l} ${levelInfo(l).title}`);
  const un = res.unlocks.length ? ` · 🎀 해금: ${res.unlocks.map(u => `${u.emoji} ${u.name}`).join(', ')}` : '';
  const rw = res.rewards || {};
  const rewardBits = [];
  if (rw.coins) rewardBits.push(`🪙${rw.coins}`);
  if (rw.flowerSeeds) rewardBits.push(`🌸꽃씨 ${rw.flowerSeeds}`);
  if (rw.rareSeeds) rewardBits.push(`✨희귀 씨앗 ${rw.rareSeeds}`);
  const rwText = rewardBits.length ? ` · 🎁 보상: ${rewardBits.join(' · ')}` : '';
  return `🏅 마을 명성 ${parts.join(' → ')} 달성!${un}${rwText}`;
}

export function repView(p) {
  const r = ensureRep(p);
  const li = levelForScore(r.score);
  const next = REP_LEVELS.find(l => l.min > r.score) || null;
  const curMin = li.min;
  const span = next ? next.min - curMin : 1;
  const pct = next ? Math.round(((r.score - curMin) / span) * 100) : 100;
  return {
    score: r.score, level: r.level, title: li.title, maxLevel: REP_MAX_LEVEL,
    next: next ? { level: next.level, min: next.min, title: next.title, remaining: next.min - r.score } : null,
    progressPct: Math.max(0, Math.min(100, pct)),
    unlockedCount: unlockedItems(r.level).length,
    totalItems: DECOR_ITEMS.length
  };
}

export function decorView(p) {
  ensureRep(p);
  return (p.decor || []).map(d => ({ id: d.id, item: d.item, x: d.x, y: d.y, at: d.at || 0, rot: d.rot || 0, active: d.active !== false }));
}

export function reputationMeta() {
  return {
    levels: REP_LEVELS.map(l => ({ ...l, unlocks: unlocksForLevel(l.level), reward: levelReward(l.level) })),
    maxLevel: REP_MAX_LEVEL,
    items: DECOR_ITEMS,
    limit: DECOR_LIMIT,
    points: REP_POINTS
  };
}

/* ---------- 꾸미기 배치 / 이동 / 회수 ---------- */
function tileFreeForDecor(map, decor, x, y, ignoreId = null) {
  if (!inMap(x, y)) return { ok: false, code: 'out', error: '마을 밖에는 놓을 수 없어요.' };
  const i = idxOf(x, y);
  if (map.tiles[i] !== 'g') {
    const t = map.tiles[i];
    const why = t === 'w' ? '물 위' : t === 'd' ? '밭' : t === 'f' ? '꽃밭' : (t === 's' || t === 'p') ? '길 위' : '여기';
    return { ok: false, code: 'bad-tile', error: `소품은 풀밭 타일 위에만 놓을 수 있어요! (${why}는 안 돼요)` };
  }
  if ((map.buildings || []).some(b => b.x === x && b.y === y)) return { ok: false, code: 'bad-tile', error: '건물 위에는 놓을 수 없어요.' };
  if (GH.some(([gx, gy]) => gx === x && gy === y)) return { ok: false, code: 'bad-tile', error: '온실 위에는 소품을 놓을 수 없어요.' };
  if ((x === LANDMARK_SITE.x && y === LANDMARK_SITE.y) || (x === MURAL_SITE.x && y === MURAL_SITE.y)) return { ok: false, code: 'bad-tile', error: '랜드마크·벽화가 서는 자리예요.' };
  if (isV3CourtTile(x, y)) return { ok: false, code: 'bad-tile', error: '찻집·우체국·플리마켓 시설 구역이에요.' };
  if ((decor || []).some(d => d.x === x && d.y === y && d.id !== ignoreId)) return { ok: false, code: 'occupied', error: '이미 다른 소품이 놓여 있어요.' };
  return { ok: true };
}

export function decorPlace(p, itemId, x, y, now = Date.now(), rot = 0) {
  ensureRep(p);
  const def = DECOR_BY_ID[String(itemId || '')];
  if (!def) return { ok: false, code: 'no-item', error: '알 수 없는 소품이에요.' };
  if (p.rep.level < def.unlock) return { ok: false, code: 'locked', error: `${def.emoji} ${def.name}은(는) 마을 명성 Lv.${def.unlock}에서 해금돼요! (지금 Lv.${p.rep.level})` };
  x = Number(x); y = Number(y);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, code: 'bad-pos', error: '놓을 타일을 먼저 골라 주세요.' };
  if (p.decor.length >= DECOR_LIMIT) return { ok: false, code: 'limit', error: `소품은 마을에 ${DECOR_LIMIT}개까지 놓을 수 있어요.` };
  const chk = tileFreeForDecor(p.map, p.decor, x, y);
  if (!chk.ok) return chk;
  const d = { id: 'dc_' + crypto.randomUUID().slice(0, 8), item: def.id, x, y, at: now, rot: ((Number(rot) || 0) % 4 + 4) % 4, active: true };
  p.decor.push(d);
  return { ok: true, decor: { ...d }, item: def };
}

export function decorMove(p, id, x, y, rot = null) {
  ensureRep(p);
  const d = (p.decor || []).find(it => it.id === String(id || ''));
  if (!d) return { ok: false, code: 'no-decor', error: '그 소품을 찾을 수 없어요.' };
  x = Number(x); y = Number(y);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return { ok: false, code: 'bad-pos', error: '옮길 타일을 먼저 골라 주세요.' };
  const newRot = rot === null || rot === undefined ? (d.rot || 0) : (((Number(rot) || 0) % 4 + 4) % 4);
  if (d.x === x && d.y === y && (d.rot || 0) === newRot) return { ok: true, decor: { ...d }, unchanged: true };
  const chk = tileFreeForDecor(p.map, p.decor, x, y, d.id);
  if (!chk.ok) return chk;
  d.x = x; d.y = y; d.rot = newRot;
  return { ok: true, decor: { ...d }, item: DECOR_BY_ID[d.item] };
}
export function decorRotate(p, id, rot = null) {
  ensureRep(p);
  const d = (p.decor || []).find(it => it.id === String(id || ''));
  if (!d) return { ok: false, code: 'no-decor', error: '그 소품을 찾을 수 없어요.' };
  d.rot = rot === null || rot === undefined ? ((d.rot || 0) + 1) % 4 : (((Number(rot) || 0) % 4 + 4) % 4);
  return { ok: true, decor: { ...d }, item: DECOR_BY_ID[d.item] };
}
export function decorToggleActive(p, id) {
  ensureRep(p);
  const d = (p.decor || []).find(it => it.id === String(id || ''));
  if (!d) return { ok: false, code: 'no-decor', error: '그 소품을 찾을 수 없어요.' };
  d.active = d.active === false ? true : false;
  return { ok: true, decor: { ...d }, item: DECOR_BY_ID[d.item] };
}

export function decorRemove(p, id) {
  ensureRep(p);
  const i = (p.decor || []).findIndex(it => it.id === String(id || ''));
  if (i < 0) return { ok: false, code: 'no-decor', error: '그 소품을 찾을 수 없어요.' };
  const [d] = p.decor.splice(i, 1);
  return { ok: true, decor: { ...d }, item: DECOR_BY_ID[d.item] };
}

/** 공사로 타일이 바뀌면 그 자리의 소품을 정리한다 (풀밭 위 소품만 유효) */
export function dropDecorOnTiles(p, idxSet) {
  if (!Array.isArray(p.decor) || !p.decor.length) return [];
  const removed = [];
  p.decor = p.decor.filter(d => {
    const i = idxOf(d.x, d.y);
    if (idxSet.has(i) || p.map.tiles[i] !== 'g') { removed.push(d); return false; }
    return true;
  });
  return removed;
}
