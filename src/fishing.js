/* 포롱 온실 마을 — 🎣 포롱 낚시 일지 (싱글 S1)
   - 물 타일(개울·연못) 인접 시 낚싯대(상점에서 목재+코인으로 1회 구매 · 3단계)로 찌 던지기 → 타이밍 바 → 물고기 낚기
   - 28종 물고기: 개울·연못·희귀·전설 · 타일(수역 종류)·시간대·날씨·계절 반영
   - 물고기 도감 · 어종 크기 기록 · NPC 선호 생선 선물 / 판매 연계
   서버 권위 규칙(찌 던지기 위치·물 인접·타이밍 판정·보상). 네트워크 전달/이벤트 조립은 world.js·server.js 가 맡는다. */
import crypto from 'node:crypto';
import { MAP_N, MAP_TILES, idxOf, inMap, GH } from './terrain.js';
import { coinGain, trophyThreshold } from './job_buffs.js';

const uid = () => 'fc_' + crypto.randomUUID().slice(0, 8);

/* ---------- 낚싯대 3단계 (1회 구매 + 2회 강화) ---------- */
export const ROD_LEVELS = [
  { level: 1, name: '나무 낚싯대', emoji: '🎣', zoneHalf: 0.145, luck: 1.0, desc: '초보 낚시꾼의 첫 낚싯대 · 타이밍 바 초록 구간이 좁아요' },
  { level: 2, name: '튼튼한 낚싯대', emoji: '🎣', zoneHalf: 0.185, luck: 1.35, desc: '흔들림이 적어 구간이 넓고 희귀 물고기 확률이 올라요' },
  { level: 3, name: '별빛 낚싯대', emoji: '✨', zoneHalf: 0.225, luck: 1.8, desc: '별빛이 감도는 명품 낚싯대 · 가장 넓은 구간과 전설 확률 보너스!' }
];
export const ROD_MAX = 3;
/* 구매: 목재+코인 1회 · 강화: 단계마다 재료+코인 */
export const ROD_COST = {
  buy: { coins: 120, wood: 15 },
  up2: { coins: 350, wood: 30, stone: 15 },
  up3: { coins: 800, wood: 60, stone: 40 }
};
export function rodCostFor(level) {
  if (level === 0) return { action: 'buy', ...ROD_COST.buy };
  if (level === 1) return { action: 'up2', ...ROD_COST.up2 };
  if (level === 2) return { action: 'up3', ...ROD_COST.up3 };
  return null;
}

/* ---------- 희귀도 ---------- */
export const FISH_RARITIES = {
  common: { key: 'common', label: '일반', emoji: '🐟', color: '#6d8b4e', weight: 60, order: 1 },
  uncommon: { key: 'uncommon', label: '고급', emoji: '🐠', color: '#3f86bd', weight: 26, order: 2 },
  rare: { key: 'rare', label: '희귀', emoji: '✨', color: '#9b63d3', weight: 10, order: 3 },
  legendary: { key: 'legendary', label: '전설', emoji: '👑', color: '#dd9a22', weight: 2.2, order: 4 }
};
export const RARITY_ORDER = ['common', 'uncommon', 'rare', 'legendary'];

const PHASE_KO = { morning: '아침', day: '낮', sunset: '노을', night: '밤' };
const WEATHER_KO = { clear: '맑음', rain: '비', snow: '눈', blossom: '봄꽃', autumn: '가을단풍' };
const SEASON_KO = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
const HABITAT_KO = { stream: '개울', pond: '연못', any: '아무 물가' };

/* ---------- 물고기 28종 ----------
   habitat: stream(개울) | pond(연못) | any
   time: null(아무 때) 또는 ['morning','day','sunset','night']
   weather: null 또는 ['clear','rain','snow','blossom','autumn']
   season: null 또는 ['spring','summer','autumn','winter']
   lovers: 이 생선을 좋아하는 주민 템플릿 id (수달 몽글은 모든 생선을 좋아한다) */
export const FISH_SPECIES = [
  /* ── 개울(stream) 12종 ── */
  { id: 'piri', name: '피라미', emoji: '🐟', rarity: 'common', habitat: 'stream', time: null, weather: null, season: null, size: [6, 14], price: 22, lovers: ['otter', 'cat'], desc: '개울에서 가장 흔히 만나는 잔물결 친구' },
  { id: 'galgyeoni', name: '갈겨니', emoji: '🐟', rarity: 'common', habitat: 'stream', time: ['day'], weather: null, season: ['summer'], size: [8, 16], price: 28, lovers: ['otter', 'frog'], desc: '여름 한낮 물살을 가르며 노는 활발한 물고기' },
  { id: 'dolkogi', name: '돌고기', emoji: '🐟', rarity: 'common', habitat: 'stream', time: null, weather: null, season: ['autumn'], size: [5, 11], price: 24, lovers: ['otter', 'cat'], desc: '가을 개울 바닥 돌 틈에 몸을 숨겨요' },
  { id: 'beodeulchi', name: '버들치', emoji: '🐠', rarity: 'common', habitat: 'stream', time: ['day'], weather: null, season: ['spring'], size: [7, 15], price: 26, lovers: ['otter', 'cat'], desc: '봄날 버들잎처럼 가볍게 헤엄쳐요' },
  { id: 'euneo', name: '은어', emoji: '🐠', rarity: 'uncommon', habitat: 'stream', time: ['morning'], weather: ['clear'], season: ['summer', 'autumn'], size: [14, 26], price: 55, lovers: ['otter', 'corgi'], desc: '맑은 아침 개울에 은빛으로 번쩍이는 물고기' },
  { id: 'songeo', name: '송어', emoji: '🐟', rarity: 'uncommon', habitat: 'stream', time: ['morning'], weather: ['rain'], season: ['spring', 'autumn'], size: [20, 42], price: 70, lovers: ['otter', 'bear'], desc: '비 오는 아침 물살이 센 개울에서 힘차게 뛰어요' },
  { id: 'kkeokji', name: '꺽지', emoji: '🐟', rarity: 'uncommon', habitat: 'stream', time: ['sunset'], weather: null, season: ['autumn'], size: [12, 24], price: 60, lovers: ['otter', 'frog'], desc: '노을 진 개울 바위 아래에 사는 고집센 물고기' },
  { id: 'megi', name: '메기', emoji: '🐟', rarity: 'uncommon', habitat: 'stream', time: ['night'], weather: ['rain'], season: null, size: [25, 55], price: 75, lovers: ['otter', 'frog'], desc: '비 오는 밤에 콧수염을 흔들며 나타나요' },
  { id: 'sseogari', name: '쏘가리', emoji: '🐠', rarity: 'rare', habitat: 'stream', time: ['night'], weather: ['clear'], season: ['summer'], size: [22, 44], price: 160, lovers: ['otter', 'cat'], desc: '맑은 여름밤 개울의 작은 포식자' },
  { id: 'sancheon', name: '산천어', emoji: '🐟', rarity: 'rare', habitat: 'stream', time: ['morning'], weather: ['snow'], season: ['winter'], size: [16, 32], price: 180, lovers: ['otter', 'deer'], desc: '눈 내리는 겨울 아침의 차가운 개울에 사는 산천어' },
  { id: 'yeolmok', name: '열목어', emoji: '🐠', rarity: 'rare', habitat: 'stream', time: ['morning'], weather: ['clear'], season: ['winter'], size: [24, 50], price: 200, lovers: ['otter', 'deer'], desc: '겨울 맑은 아침, 붉은 지느러미가 반짝이는 냉수성 물고기' },
  { id: 'hwangsseogari', name: '황쏘가리', emoji: '👑', rarity: 'legendary', habitat: 'stream', time: ['night'], weather: ['clear'], season: ['summer'], size: [40, 70], price: 520, lovers: ['otter', 'cat', 'raccoon'], desc: '여름밤 개울에 전해 내려오는 황금빛 전설의 쏘가리' },
  /* ── 연못(pond) 13종 ── */
  { id: 'chambungeo', name: '참붕어', emoji: '🐟', rarity: 'common', habitat: 'pond', time: null, weather: null, season: null, size: [8, 16], price: 22, lovers: ['otter', 'cat'], desc: '연못 어디서나 만나는 수수한 붕어' },
  { id: 'geumbungeo', name: '금붕어', emoji: '🐠', rarity: 'common', habitat: 'pond', time: null, weather: null, season: null, size: [6, 13], price: 30, lovers: ['otter', 'cat', 'fox'], desc: '주홍빛 꼬리가 연못 물결에 반짝여요' },
  { id: 'michuraji', name: '미꾸라지', emoji: '🐟', rarity: 'common', habitat: 'pond', time: ['night'], weather: ['rain'], season: null, size: [10, 20], price: 26, lovers: ['otter', 'frog'], desc: '비 오는 밤 연못 바닥 진흙 속에서 기어 나와요' },
  { id: 'ingeo', name: '잉어', emoji: '🐟', rarity: 'uncommon', habitat: 'pond', time: ['day'], weather: null, season: null, size: [30, 65], price: 65, lovers: ['otter', 'corgi'], desc: '낮의 연못을 유유히 누비는 큰 잉어' },
  { id: 'dongjagae', name: '동자개', emoji: '🐟', rarity: 'uncommon', habitat: 'pond', time: ['night'], weather: null, season: ['summer'], size: [15, 30], price: 70, lovers: ['otter', 'raccoon'], desc: '여름밤 연못에 울리는 동자개 소리' },
  { id: 'hyangeo', name: '향어', emoji: '🐠', rarity: 'uncommon', habitat: 'pond', time: ['day'], weather: ['clear'], season: ['spring'], size: [28, 55], price: 72, lovers: ['otter', 'sheep'], desc: '봄날 맑은 연못의 향긋한 미소를 가진 물고기' },
  { id: 'baeseu', name: '배스', emoji: '🐟', rarity: 'uncommon', habitat: 'pond', time: ['sunset'], weather: null, season: ['summer'], size: [25, 52], price: 68, lovers: ['otter', 'bear'], desc: '여름 노을 연못에서 입을 큼직하게 벌린 큰입배스' },
  { id: 'yeonkkot', name: '연꽃잉어', emoji: '🐠', rarity: 'rare', habitat: 'pond', time: ['morning'], weather: ['blossom'], season: ['spring'], size: [30, 58], price: 170, lovers: ['otter', 'swan', 'rabbit'], desc: '봄꽃 흩날리는 아침, 연꽃 사이를 헤엄치는 잉어' },
  { id: 'dalbit', name: '달빛잉어', emoji: '🌙', rarity: 'rare', habitat: 'pond', time: ['night'], weather: ['clear'], season: null, size: [32, 60], price: 190, lovers: ['otter', 'raccoon', 'swan'], desc: '맑은 밤 연못 수면에 달빛을 머금은 잉어' },
  { id: 'eoreum', name: '얼음붕어', emoji: '❄️', rarity: 'rare', habitat: 'pond', time: ['morning'], weather: ['snow'], season: ['winter'], size: [20, 40], price: 180, lovers: ['otter', 'deer'], desc: '눈 오는 겨울 아침, 살얼음 밑에서 반짝이는 붕어' },
  { id: 'bidan', name: '비단잉어', emoji: '🎀', rarity: 'rare', habitat: 'pond', time: ['day'], weather: ['clear'], season: ['summer'], size: [35, 62], price: 210, lovers: ['otter', 'swan', 'sheep'], desc: '여름 맑은 낮, 비단결 비늘이 빛나는 잉어' },
  { id: 'byeolbit', name: '별빛잉어', emoji: '✨', rarity: 'legendary', habitat: 'pond', time: ['night'], weather: ['snow'], season: ['winter'], size: [45, 80], price: 560, lovers: ['otter', 'raccoon', 'swan'], desc: '눈 내리는 겨울밤, 별빛을 삼킨 전설의 잉어' },
  { id: 'mujigae', name: '무지개송어', emoji: '🌈', rarity: 'legendary', habitat: 'pond', time: ['morning'], weather: ['blossom'], season: ['spring'], size: [42, 78], price: 540, lovers: ['otter', 'swan', 'fox'], desc: '봄꽃 아침 연못에 무지개가 내려앉은 전설의 송어' },
  /* ── 아무 물가(any) 3종 ── */
  { id: 'bamjangeo', name: '뱀장어', emoji: '🐍', rarity: 'uncommon', habitat: 'any', time: ['night'], weather: ['rain'], season: ['autumn'], size: [40, 80], price: 80, lovers: ['otter', 'frog'], desc: '가을 비 오는 밤 개울과 연못을 오가는 긴 몸집' },
  { id: 'cheolgap', name: '철갑상어', emoji: '🛡️', rarity: 'legendary', habitat: 'any', time: ['night'], weather: ['rain'], season: null, size: [80, 140], price: 600, lovers: ['otter', 'bear'], desc: '비 오는 밤에만 모습을 드러내는 살아있는 화석' },
  { id: 'porong', name: '전설의 포롱물고기', emoji: '🌟', rarity: 'legendary', habitat: 'any', time: null, weather: ['blossom'], season: ['spring'], size: [50, 100], price: 650, lovers: ['otter', 'rabbit', 'painter', 'fox'], desc: '봄꽃 흩날리는 날 어디서든 만날 수 있다는 마을의 전설' }
];
export const FISH_BY_ID = Object.fromEntries(FISH_SPECIES.map(f => [f.id, f]));
export const FISH_ORDER = FISH_SPECIES.map(f => f.id);
export const FISH_TOTAL = FISH_SPECIES.length;   // 28

/* ---------- 조건 문구 ---------- */
export function fishConditionText(sp) {
  const parts = [];
  parts.push(HABITAT_KO[sp.habitat] || '물가');
  if (sp.time) parts.push(sp.time.map(t => PHASE_KO[t] || t).join('/'));
  if (sp.weather) parts.push(sp.weather.map(w => WEATHER_KO[w] || w).join('/'));
  if (sp.season) parts.push(sp.season.map(s => SEASON_KO[s] || s).join('/'));
  if (parts.length === 1) parts.push('아무 때');
  return parts.join(' · ');
}
export function fishPublic(sp) {
  const r = FISH_RARITIES[sp.rarity];
  return {
    id: sp.id, name: sp.name, emoji: sp.emoji, rarity: sp.rarity, rarityLabel: r.label, rarityEmoji: r.emoji, rarityColor: r.color,
    habitat: sp.habitat, habitatLabel: HABITAT_KO[sp.habitat], time: sp.time, weather: sp.weather, season: sp.season,
    conditionText: fishConditionText(sp), size: sp.size, price: sp.price, lovers: sp.lovers, desc: sp.desc
  };
}

const VALID_PHASES = ['morning', 'day', 'sunset', 'night'];
const VALID_WEATHERS = ['clear', 'rain', 'snow', 'blossom', 'autumn'];
const VALID_SEASONS = ['spring', 'summer', 'autumn', 'winter'];

/* ---------- 상태 ---------- */
export function freshFishingState() {
  return { rod: 0, cast: null, bag: {}, caught: {} };
}
export function ensureFishing(p) {
  if (!p.fishing || typeof p.fishing !== 'object') p.fishing = freshFishingState();
  const f = p.fishing;
  if (!Number.isInteger(f.rod) || f.rod < 0 || f.rod > ROD_MAX) f.rod = Math.max(0, Math.min(ROD_MAX, Math.floor(Number(f.rod) || 0)));
  if (!f.bag || typeof f.bag !== 'object' || Array.isArray(f.bag)) f.bag = {};
  if (!f.caught || typeof f.caught !== 'object' || Array.isArray(f.caught)) f.caught = {};
  for (const k of Object.keys(f.bag)) {
    const it = f.bag[k];
    if (!FISH_BY_ID[k] || !it || !(it.count > 0)) delete f.bag[k];
    else { it.count = Math.max(0, Math.floor(it.count)); it.bestSize = Math.max(0, Number(it.bestSize) || 0); }
  }
  for (const k of Object.keys(f.caught)) {
    if (!FISH_BY_ID[k]) delete f.caught[k];
  }
  // 보관함(bag)에 남은 물고기의 최고 크기도 도감 기록에 합쳐 둔다
  for (const [k, it] of Object.entries(f.bag)) {
    const c = f.caught[k] || (f.caught[k] = { count: 0, bestSize: 0, firstAt: 0, lastAt: 0 });
    if ((it.bestSize || 0) > (c.bestSize || 0)) c.bestSize = it.bestSize;
  }
  if (f.cast && (!f.cast.id || !FISH_BY_ID[f.cast.fishId] || Date.now() > (f.cast.expiresAt || 0))) f.cast = null;
  return f;
}

export function fishingView(p) {
  const f = ensureFishing(p);
  const caughtIds = Object.keys(f.caught).filter(k => (f.caught[k]?.count || 0) > 0);
  let biggest = null, total = 0;
  for (const [k, c] of Object.entries(f.caught)) {
    total += c.count || 0;
    if (!biggest || (c.bestSize || 0) > biggest.size) {
      const sp = FISH_BY_ID[k];
      if (sp && (c.count || 0) > 0) biggest = { id: k, name: sp.name, emoji: sp.emoji, size: c.bestSize || 0 };
    }
  }
  return {
    rod: f.rod, rodInfo: f.rod > 0 ? ROD_LEVELS[f.rod - 1] : null,
    nextCost: rodCostFor(f.rod),
    caught: f.caught,
    bag: f.bag,
    speciesCount: caughtIds.length, total: FISH_TOTAL,
    totalCaught: total,
    biggest,
    pendingCast: f.cast ? { id: f.cast.id, endsAt: f.cast.endsAt } : null
  };
}

export function fishingMeta() {
  return {
    total: FISH_TOTAL,
    rodLevels: ROD_LEVELS,
    rodMax: ROD_MAX,
    rodCost: ROD_COST,
    rarities: RARITY_ORDER.map(k => FISH_RARITIES[k]),
    habitats: HABITAT_KO,
    species: FISH_SPECIES.map(fishPublic)
  };
}

/* ---------- 낚싯대 구매 / 강화 ---------- */
export function rodBuy(p, action) {
  const f = ensureFishing(p);
  const cost = rodCostFor(f.rod);
  if (!cost) return { ok: false, code: 'max', error: '낚싯대는 이미 최고 단계(✨ 3단계 별빛 낚싯대)예요!' };
  if (action && action !== cost.action) {
    return { ok: false, code: 'bad-action', error: f.rod === 0 ? '먼저 상점에서 낚싯대를 구매해 주세요.' : '낚싯대 강화 순서를 확인해 주세요.' };
  }
  if ((p.coins || 0) < (cost.coins || 0)) return { ok: false, code: 'no-coin', error: `온실 코인이 부족해요. (필요 🪙${cost.coins})` };
  if (cost.wood && ((p.mats?.wood || 0) < cost.wood)) return { ok: false, code: 'no-mat', error: `목재가 부족해요. (필요 🪵${cost.wood})` };
  if (cost.stone && ((p.mats?.stone || 0) < cost.stone)) return { ok: false, code: 'no-mat', error: `돌이 부족해요. (필요 🪨${cost.stone})` };
  p.coins -= cost.coins || 0;
  if (cost.wood) p.mats.wood -= cost.wood;
  if (cost.stone) p.mats.stone -= cost.stone;
  const prev = f.rod;
  f.rod += 1;
  const lv = ROD_LEVELS[f.rod - 1];
  return { ok: true, action: prev === 0 ? 'buy' : 'upgrade', prev, rod: f.rod, level: lv, cost };
}

/* ---------- 수역 종류 판정 (개울 vs 연못) — 물 덩어리의 두께(가장자리에서의 거리)로 가른다 ---------- */
const _waterClassCache = new WeakMap();
function classifyWaterAt(map, wx, wy) {
  const tiles = map.tiles;
  const w0 = idxOf(wx, wy);
  if (tiles[w0] !== 'w') return 'stream';
  let cache = _waterClassCache.get(tiles);
  if (!cache) { cache = new Map(); _waterClassCache.set(tiles, cache); }
  if (cache.has(w0)) return cache.get(w0);
  const seen = new Uint8Array(MAP_TILES);
  const comp = [];
  const q = [w0]; seen[w0] = 1;
  for (let h = 0; h < q.length; h++) {
    const i = q[h]; comp.push(i);
    const x = i % MAP_N, y = Math.floor(i / MAP_N);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inMap(nx, ny)) continue;
      const ni = idxOf(nx, ny);
      if (seen[ni] || tiles[ni] !== 'w') continue;
      seen[ni] = 1; q.push(ni);
    }
  }
  const inComp = new Uint8Array(MAP_TILES);
  for (const i of comp) inComp[i] = 1;
  const dist = new Uint8Array(MAP_TILES);
  const dq = [];
  for (const i of comp) {
    const x = i % MAP_N, y = Math.floor(i / MAP_N);
    let edge = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inMap(nx, ny) || tiles[idxOf(nx, ny)] !== 'w') { edge = true; break; }
    }
    if (edge) { dist[i] = 1; dq.push(i); }
  }
  for (let h = 0; h < dq.length; h++) {
    const i = dq[h]; const x = i % MAP_N, y = Math.floor(i / MAP_N);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inMap(nx, ny)) continue;
      const ni = idxOf(nx, ny);
      if (!inComp[ni] || dist[ni]) continue;
      dist[ni] = dist[i] + 1; dq.push(ni);
    }
  }
  let maxD = 0;
  for (const i of comp) if (dist[i] > maxD) maxD = dist[i];
  const kind = maxD >= 4 ? 'pond' : 'stream';
  for (const i of comp) cache.set(i, kind);
  return kind;
}
export function waterKindAt(map, wx, wy) { return classifyWaterAt(map, wx, wy); }

function walkableStand(map, x, y) {
  if (!inMap(x, y)) return false;
  const i = idxOf(x, y);
  if (map.tiles[i] === 'w') return false;
  if (GH.some(([gx, gy]) => gx === x && gy === y)) return false;
  if ((map.buildings || []).some(b => b.x === x && b.y === y)) return false;
  return true;
}

/** 지금 서 있는 자리(또는 1.6칸 안)에 닿는 물 타일을 찾는다 — 물 타일(개울·연못) 인접 판정 */
export function adjacentWaterTile(map, pos) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return null;
  const sx = Math.floor(pos.x), sy = Math.floor(pos.y);
  if (!walkableStand(map, sx, sy)) return null;
  let best = null, bd = 1e9;
  for (let y = sy - 1; y <= sy + 1; y++) {
    for (let x = sx - 1; x <= sx + 1; x++) {
      if (!inMap(x, y)) continue;
      if (map.tiles[idxOf(x, y)] !== 'w') continue;
      const d = Math.hypot(pos.x - (x + 0.5), pos.y - (y + 0.5));
      if (d <= 1.95 && d < bd) { bd = d; best = [x, y]; }
    }
  }
  return best;
}

/* ---------- 조건에 맞는 물고기 뽑기 ---------- */
function matchFish(sp, habitat, env) {
  if (sp.habitat !== 'any' && sp.habitat !== habitat) return false;
  if (sp.time && !sp.time.includes(env.phase)) return false;
  if (sp.weather && !sp.weather.includes(env.weather)) return false;
  if (sp.season && !sp.season.includes(env.season)) return false;
  return true;
}

export function fishPoolFor(habitat, env, rod = 1) {
  const clean = {
    phase: VALID_PHASES.includes(env.phase) ? env.phase : 'day',
    weather: VALID_WEATHERS.includes(env.weather) ? env.weather : 'clear',
    season: VALID_SEASONS.includes(env.season) ? env.season : 'spring'
  };
  const luck = ROD_LEVELS[Math.max(0, Math.min(ROD_MAX - 1, rod - 1))].luck;
  let pool = FISH_SPECIES.filter(sp => matchFish(sp, habitat, clean));
  // 조건에 맞는 물고기가 없으면 완화: 계절 → 날씨 → 시간대 순으로 풀어 준다
  if (!pool.length) pool = FISH_SPECIES.filter(sp => matchFish(sp, habitat, { ...clean, season: null }));
  if (!pool.length) pool = FISH_SPECIES.filter(sp => sp.habitat === habitat || sp.habitat === 'any');
  if (!pool.length) pool = FISH_SPECIES.slice();
  const weights = pool.map(sp => {
    const base = FISH_RARITIES[sp.rarity].weight;
    const mult = sp.rarity === 'legendary' ? Math.pow(luck, 1.4) : sp.rarity === 'rare' ? Math.pow(luck, 1.0) : 1;
    const exact = (sp.time ? 1.15 : 1) * (sp.weather ? 1.1 : 1) * (sp.season ? 1.1 : 1);   // 조건이 딱 맞은 물고기 우대
    return base * mult * exact;
  });
  return { pool, weights, env: clean };
}

function weightedPick(pool, weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = crypto.randomInt(0, 1_000_000) / 1_000_000 * total;
  for (let i = 0; i < pool.length; i++) { r -= weights[i]; if (r <= 0) return pool[i]; }
  return pool[pool.length - 1];
}

function rollSize(sp) {
  const [lo, hi] = sp.size;
  // 큰 물고기일수록 조금 더 드물게 (제곱 편향) — 도감 최고 크기 기록용
  const r = crypto.randomInt(0, 1000) / 1000;
  const t = Math.pow(r, 1.5);
  return Math.max(lo, Math.round(lo + (hi - lo) * t));
}

/* ---------- 찌 던지기 ---------- */
export function fishCastStart(p, pos, env = {}, now = Date.now()) {
  const f = ensureFishing(p);
  if (f.rod < 1) return { ok: false, code: 'no-rod', error: '🎣 낚싯대가 없어요. 🛒 상점의 🎣 낚시 탭에서 목재+코인으로 구매해 주세요!' };
  if (f.cast && now < (f.cast.expiresAt || 0)) return { ok: false, code: 'busy', error: '이미 찌를 던졌어요! 타이밍 바에서 찌를 멈춰 주세요.' };
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return { ok: false, code: 'no-pos', error: '위치를 확인할 수 없어요. 다시 시도해 주세요.' };
  const water = adjacentWaterTile(p.map, pos);
  if (!water) return { ok: false, code: 'no-water', error: '물가(개울·연못)에 바짝 다가가서 찌를 던져야 해요!' };
  const habitat = waterKindAt(p.map, water[0], water[1]);
  const { pool, weights } = fishPoolFor(habitat, env || {}, f.rod);
  const sp = weightedPick(pool, weights);
  const rarity = FISH_RARITIES[sp.rarity];
  const rodInfo = ROD_LEVELS[f.rod - 1];
  const size = rollSize(sp);
  const durationMs = 3400 - (f.rod - 1) * 250;                    // 0→1→0 한 번 왕복 시간(ms)
  const zoneHalf = Math.max(0.07, rodInfo.zoneHalf * (sp.rarity === 'legendary' ? 0.8 : sp.rarity === 'rare' ? 0.9 : 1));
  const zoneCenter = 0.24 + (crypto.randomInt(0, 1000) / 1000) * 0.52;
  const cast = {
    id: uid(), fishId: sp.id, size, habitat, water: { x: water[0], y: water[1] },
    zoneCenter: Math.round(zoneCenter * 1000) / 1000, zoneHalf: Math.round(zoneHalf * 1000) / 1000,
    durationMs, startedAt: now, expiresAt: now + durationMs * 2 + 1800
  };
  f.cast = cast;
  return {
    ok: true,
    cast: { id: cast.id, durationMs, zoneCenter: cast.zoneCenter, zoneHalf: cast.zoneHalf, startedAt: now, expiresAt: cast.expiresAt, habitat, water: cast.water, rarityHint: rarity.label }
  };
}

/** 타이밍 바 판정 + 물고기 확정. pos(0..1)는 클라이언트가 본 마커 위치 — 서버 시간과 ±0.2 이내일 때만 인정 */
export function fishReelResolve(p, castId, posMsg, now = Date.now()) {
  const f = ensureFishing(p);
  const cast = f.cast;
  if (!cast || cast.id !== String(castId || '')) return { ok: false, code: 'no-cast', error: '찌를 다시 던져 주세요.' };
  const elapsed = now - cast.startedAt;
  if (elapsed < 0 || now > cast.expiresAt) {
    f.cast = null;
    return { ok: false, code: 'expired', error: '찌가 너무 오래 떠 있었어요. 물고기가 도망갔어요!' };
  }
  const loop = (elapsed % (cast.durationMs * 2)) / cast.durationMs;
  const expected = loop <= 1 ? loop : 2 - loop;
  const pos = (Number.isFinite(Number(posMsg)) && Math.abs(Number(posMsg) - expected) <= 0.2)
    ? Math.max(0, Math.min(1, Number(posMsg))) : expected;
  const dist = Math.abs(pos - cast.zoneCenter);
  const hit = dist <= cast.zoneHalf + 0.012;
  const sp = FISH_BY_ID[cast.fishId];
  f.cast = null;
  if (!hit) {
    return { ok: true, success: false, castId: cast.id, dist: Math.round(dist * 1000) / 1000, zoneHalf: cast.zoneHalf };
  }
  /* 낚았다! 보관함 + 도감 기록 */
  const r = FISH_RARITIES[sp.rarity];
  const prev = f.caught[sp.id];
  const isNew = !prev || !(prev.count > 0);
  const prevBest = prev?.bestSize || 0;
  const size = cast.size;
  const newRecord = size > prevBest;
  const rec = f.caught[sp.id] || (f.caught[sp.id] = { count: 0, bestSize: 0, firstAt: now, lastAt: 0 });
  rec.count += 1;
  rec.lastAt = now;
  if (isNew) rec.firstAt = now;
  if (newRecord) rec.bestSize = size;
  const bag = f.bag[sp.id] || (f.bag[sp.id] = { count: 0, bestSize: 0 });
  bag.count += 1;
  if (size > (bag.bestSize || 0)) bag.bestSize = size;
  // 첫 도감 등록 보너스 + 대물 보너스
  const [lo, hi] = sp.size;
  /* 물길지기: 대물 확률 +15% — 트로피 기준을 낮춘다 */
  const trophy = size >= lo + (hi - lo) * trophyThreshold(p, 0.88);
  let bonusCoins = 0;
  if (isNew) bonusCoins += 30 + (sp.rarity === 'uncommon' ? 20 : sp.rarity === 'rare' ? 50 : sp.rarity === 'legendary' ? 120 : 0);
  if (trophy) bonusCoins += 25;
  if (bonusCoins) p.coins = (p.coins || 0) + coinGain(p, bonusCoins);
  return {
    ok: true, success: true, castId: cast.id, fish: fishPublic(sp), size, isNew, newRecord, record: rec.bestSize,
    prevBest, trophy, bonusCoins, habitat: cast.habitat, rarityLabel: r.label
  };
}

/* ---------- 판매 (보관함의 물고기 → 코인) ---------- */
export function fishSell(p, fishId, n = 1) {
  const f = ensureFishing(p);
  const sp = FISH_BY_ID[fishId];
  if (!sp) return { ok: false, code: 'no-fish', error: '그런 물고기가 없어요.' };
  const bag = f.bag[fishId];
  const count = Math.max(1, Math.floor(Number(n) || 1));
  if (!bag || bag.count < count) return { ok: false, code: 'no-item', error: `${sp.name}이(가) 보관함에 없어요.` };
  const unit = Math.round(sp.price * (1 + Math.max(0, (bag.bestSize - sp.size[0]) / Math.max(1, sp.size[1] - sp.size[0])) * 0.35));
  const coins = coinGain(p, unit * count);
  bag.count -= count;
  if (bag.count <= 0) delete f.bag[fishId];
  p.coins = (p.coins || 0) + coins;
  return { ok: true, fishId, name: sp.name, emoji: sp.emoji, count, coins, unit, coinsAfter: p.coins };
}

/* ---------- 보관함에서 하나 꺼내기 (NPC 선물용 — world/npc 쪽에서 검증 후 호출) ---------- */
export function fishTakeFromBag(p, fishId) {
  const f = ensureFishing(p);
  const bag = f.bag[fishId];
  if (!bag || bag.count < 1) return null;
  const size = bag.bestSize || FISH_BY_ID[fishId]?.size?.[0] || 0;
  bag.count -= 1;
  if (bag.count <= 0) delete f.bag[fishId];
  return { id: fishId, size };
}
