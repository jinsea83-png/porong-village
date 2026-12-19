/* 포롱 온실 마을 — 온실 화단 · 희귀 교배 연구소 · NPC 최애 선물 제작 · 희귀 작물 도감 · 온실 증축/환경 프리셋
   (정의 + 순수 계산. 위치 검증·이벤트 발행은 world.js 의 plantCrop/tendCrop/harvestCrop/harvestAllCrops/breedCrops/craftGift/upgradeGreenhouse/setGreenhousePreset 이 맡는다)
   - 화단: 기본 작물 4종(바질·딸기·라벤더·황금사과묘목) + 발견한 희귀 품종(온실 전용 · 계절 초월 작물)
   - 교배소: 보유 작물 2개를 조합해 희귀 품종 24종을 교배 (첫 교배는 반드시 성공!) · 온실 프리셋/날씨·시간대가 맞으면 확률 보너스
     · 기본 4종 조합 10가지 전부(같은 작물 2개 포함) + 기본×희귀 · 희귀×희귀 · 2차 유전(신규 R×기존 SR 등) 조합까지 단계별로 이어진다
   - 선물 제작: 희귀 작물로 NPC 최애 선물 4종을 만들어 주민에게 선물
   - 도감: 발견한 희귀 품종 / ??? 미발견 칸 + 교배 조건(재료 · 어울리는 프리셋 · 날씨/시간대) 힌트
   - 온실 레벨 1→2→3: 화단 슬롯 6→9→12칸 · 외형/배지 진화 */
import { CRAFT_GIFT_ITEMS, NPC_TEMPLATES, templateOf } from './npc.js';
import { breedChanceBonusPct } from './job_buffs.js';

export const CROP_ORDER = ['basil', 'strawberry', 'lavender', 'goldapple'];

export const CROPS = {
  basil: { key: 'basil', name: '바질', emoji: '🌿', seed: 2, coins: 60, growMs: 60000, preferred: 'sun', reward: { coins: 80, mats: { seed: 2 } } },
  strawberry: { key: 'strawberry', name: '딸기', emoji: '🍓', seed: 3, coins: 90, growMs: 150000, preferred: 'sun', reward: { coins: 130, mats: { seed: 3 } } },
  lavender: { key: 'lavender', name: '라벤더', emoji: '💜', seed: 4, coins: 140, growMs: 240000, preferred: 'mist', reward: { coins: 200, mats: { seed: 4 } } },
  goldapple: { key: 'goldapple', name: '황금사과묘목', emoji: '🍏', seed: 6, coins: 260, growMs: 360000, preferred: 'star', reward: { coins: 380, mats: { wood: 6, stone: 4 } } }
};

export const GARDEN_PLOTS = 6;                 // 1단계(기본) 화분 칸
export const MAX_WATERS = 2;
export const CROP_GROW_SCALE = Math.max(0.005, Math.min(1, Number(process.env.CROP_GROW_SCALE || 1)));

/* ---------- 온실 레벨 증축 · 자연 진화 (1 → 2 → 3 → 4 → 5단계) ----------
   1 새싹(6칸) → 2 햇살(9칸) → 3 별빛(12칸) → 4 달빛(16칸) → 5 오로라(20칸)
   온실 활동(심기·물주기·수확·교배·선물 제작)으로 쌓이는 온실 경험치(gh.xp)가 가득 차면 스스로 진화한다.
   (코인·자재로 바로 증축하는 길도 그대로 남아 있다) */
export const GREENHOUSE_MAX_LEVEL = 5;
export const GH_XP_GAIN = { plant: 5, tend: 3, harvest: 8, breed: 12, craft: 15 };
export const GH_LEVELS = {
  1: { level: 1, name: '새싹 온실', badge: '🌿', slots: 6, xpNext: 80, next: { coins: 400, wood: 40, stone: 25 }, desc: '화분 6칸 · 유리 한 겹 새싹 온실' },
  2: { level: 2, name: '햇살 온실', badge: '🌿🌿', slots: 9, xpNext: 160, next: { coins: 1200, wood: 90, stone: 70 }, desc: '화분 9칸 · 햇살 돔과 꽃 상자가 놓인 온실' },
  3: { level: 3, name: '별빛 온실', badge: '🌿🌿🌿', slots: 12, xpNext: 300, next: { coins: 2400, wood: 150, stone: 110 }, desc: '화분 12칸 · 처마 전구 가랜드와 별빛 지붕의 온실' },
  4: { level: 4, name: '달빛 온실', badge: '🌿🌿🌿🌿', slots: 16, xpNext: 500, next: { coins: 4200, wood: 220, stone: 170 }, desc: '화분 16칸 · 아치 지붕과 달빛 등불이 빛나는 온실' },
  5: { level: 5, name: '오로라 온실', badge: '🌿🌿🌿🌿🌿', slots: 20, xpNext: null, next: null, desc: '화분 20칸 · 황금빛 덩굴과 오로라 왕관이 빛나는 전설의 온실' }
};
export function slotsForLevel(level) {
  const l = Math.max(1, Math.min(GREENHOUSE_MAX_LEVEL, Math.floor(Number(level) || 1)));
  return GH_LEVELS[l].slots;
}

/** 온실 XP 적립 → 가득 차면 자동으로 한 단계 진화(무료)한다.
    지급량은 숫자(양) 또는 활동 이름('plant'|'tend'|'harvest'|'breed'|'craft') */
export function addGreenhouseXp(p, actionOrAmt) {
  const g = greenhouseOf(p);
  const gain = typeof actionOrAmt === 'number' ? Math.max(0, Math.floor(actionOrAmt)) : (GH_XP_GAIN[actionOrAmt] || 0);
  g.xp = Math.max(0, Math.floor(Number(g.xp) || 0));
  const before = g.level;
  if (gain > 0) g.xp += gain;
  const levels = [];
  let guard = 0;
  while (g.level < GREENHOUSE_MAX_LEVEL && guard++ < 8) {
    const need = GH_LEVELS[g.level].xpNext;
    if (!need || g.xp < need) break;
    g.xp -= need;
    g.level += 1;
    const slots = slotsForLevel(g.level);
    if (!Array.isArray(g.plots)) g.plots = new Array(slots).fill(null);
    while (g.plots.length < slots) g.plots.push(null);
    if (g.plots.length > slots) g.plots.length = slots;
    levels.push(g.level);
  }
  if (g.level >= GREENHOUSE_MAX_LEVEL) g.xp = Math.min(g.xp, 9999);
  return { gain, xp: g.xp, xpNext: GH_LEVELS[g.level].xpNext || 0, level: g.level, leveledUp: g.level > before, levels };
}

/* ---------- 가벼운 온도·빛 관리 — 원터치 프리셋 3종 (한 번 고르면 계속 유지 · 작물은 절대 죽지 않는다) ---------- */
export const PRESET_BONUS_PCT = 10;   // 프리셋이 맞으면 교배 성공 확률 +10%
export const AURA_BONUS_PCT = 10;     // 날씨·시간대 분위기가 맞으면 교배 성공 확률 +10%
export const GH_PRESET_ORDER = ['sun', 'mist', 'star'];
export const GH_PRESETS = {
  sun: { key: 'sun', name: '따뜻한 햇살', emoji: '☀️', desc: '햇살 가득 · ☀️ 햇살을 좋아하는 작물 수확 +1 · 교배 확률 +10%' },
  mist: { key: 'mist', name: '촉촉한 안개', emoji: '💧', desc: '촉촉한 물안개 · 💧 안개를 좋아하는 작물 수확 +1 · 교배 확률 +10%' },
  star: { key: 'star', name: '별빛 보온', emoji: '🌙', desc: '은은한 별빛 보온 · 🌙 별빛을 좋아하는 작물 수확 +1 · 교배 확률 +10%' }
};

/* 새 플레이어(또는 구 상태 이전한 플레이어)가 바로 교배를 맛볼 수 있는 입문 작물 */
export const STARTER_CROPS = { basil: 2, strawberry: 2, lavender: 1, goldapple: 0 };

export const RARITIES = {
  R: { key: 'R', label: '레어', emoji: '⭐', order: 1 },
  SR: { key: 'SR', label: '슈퍼레어', emoji: '🌟', order: 2 },
  UR: { key: 'UR', label: '전설', emoji: '👑', order: 3 }
};

/* 희귀 품종 24종 — recipe 는 순서 없이 두 작물 조합. chance 는 기본 성공 확률(%)
   preferred: 어울리는 온실 프리셋 / aura: 어울리는 날씨·시간대(분위기 보너스)
   기존 8종(기본 조합·1차 희귀) 뒤에 확장 16종을 붙였다:
   · R(4) 기본 4종의 남은 같은-작물 조합 3가지 + 달빛 라벤더×딸기
   · SR(8) 기본×희귀 · 1차 희귀×희귀(중급 조합)
   · UR(4) 2차 유전(신규 R×SR) · 전설×중급 조합 */
export const RARE_BREEDS = [
  { key: 'dewberry', name: '이슬딸기', emoji: '🍓', sprite: 'gh_dewberry', rarity: 'R',
    recipe: ['strawberry', 'basil'], chance: 90, preferred: 'mist', aura: { weather: 'rain' }, desc: '아침 이슬을 머금은 달콤한 딸기' },
  { key: 'moonlav', name: '달빛 라벤더', emoji: '🌙', sprite: 'gh_moonlav', rarity: 'R',
    recipe: ['lavender', 'basil'], chance: 90, preferred: 'star', aura: { phase: 'night' }, desc: '은은한 달빛 향이 감도는 라벤더' },
  { key: 'sunsetbloom', name: '노을꽃', emoji: '🌺', sprite: 'gh_sunsetbloom', rarity: 'R',
    recipe: ['strawberry', 'lavender'], chance: 85, preferred: 'sun', aura: { phase: 'sunset' }, desc: '노을빛으로 물든 다정한 꽃' },
  { key: 'starmint', name: '별빛 민트', emoji: '✨', sprite: 'gh_starmint', rarity: 'R',
    recipe: ['basil', 'goldapple'], chance: 85, preferred: 'star', aura: { weather: 'snow' }, desc: '반짝이는 향이 피어오르는 민트' },
  { key: 'goldberry', name: '황금딸기', emoji: '🏅', sprite: 'gh_goldberry', rarity: 'SR',
    recipe: ['strawberry', 'goldapple'], chance: 75, preferred: 'sun', aura: { phase: 'day' }, desc: '금빛으로 반짝이는 고급 딸기' },
  { key: 'glasslav', name: '유리 라벤더', emoji: '🔮', sprite: 'gh_glasslav', rarity: 'SR',
    recipe: ['lavender', 'goldapple'], chance: 75, preferred: 'mist', aura: { phase: 'morning' }, desc: '유리처럼 투명한 보랏빛 꽃' },
  { key: 'rubyberry', name: '루비 베리', emoji: '❤️', sprite: 'gh_rubyberry', rarity: 'SR',
    recipe: ['strawberry', 'strawberry'], chance: 70, preferred: 'sun', aura: { weather: 'clear' }, desc: '쌍둥이 딸기가 맺은 루비 열매' },
  { key: 'rainbowcrown', name: '무지개 왕관', emoji: '👑', sprite: 'gh_rainbowcrown', rarity: 'UR',
    recipe: ['dewberry', 'moonlav'], chance: 65, preferred: 'star', aura: { weather: 'blossom' }, desc: '일곱 빛깔로 빛나는 온실의 보석' },

  /* ── 확장 R 4종 ── */
  { key: 'forestbasil', name: '숲속 바질', emoji: '🌳', sprite: 'gh_forestbasil', rarity: 'R',
    recipe: ['basil', 'basil'], chance: 90, preferred: 'sun', aura: { weather: 'rain' }, desc: '숲그늘 이끼 냄새가 스며든 싱그러운 바질' },
  { key: 'violetlav', name: '보랏빛 라벤더', emoji: '🪻', sprite: 'gh_violetlav', rarity: 'R',
    recipe: ['lavender', 'lavender'], chance: 90, preferred: 'star', aura: { weather: 'autumn' }, desc: '깊은 보랏빛으로 물든 향기로운 라벤더' },
  { key: 'silverapple', name: '은빛 사과', emoji: '🍎', sprite: 'gh_silverapple', rarity: 'R',
    recipe: ['goldapple', 'goldapple'], chance: 85, preferred: 'mist', aura: { weather: 'snow' }, desc: '서리처럼 은은하게 빛나는 사과나무 열매' },
  { key: 'moonberry', name: '달빛 딸기', emoji: '🌙', sprite: 'gh_moonberry', rarity: 'R',
    recipe: ['moonlav', 'strawberry'], chance: 85, preferred: 'star', aura: { phase: 'night' }, desc: '달빛을 머금어 은은하게 빛나는 딸기' },

  /* ── 확장 SR 8종 (기본×희귀 · 희귀×희귀 중급 조합) ── */
  { key: 'forestberry', name: '숲딸기', emoji: '🍓', sprite: 'gh_forestberry', rarity: 'SR',
    recipe: ['forestbasil', 'strawberry'], chance: 80, preferred: 'sun', aura: { weather: 'rain' }, desc: '숲속 바질 향이 은은하게 스민 달콤한 딸기' },
  { key: 'silverlav', name: '은빛 라벤더', emoji: '🪻', sprite: 'gh_silverlav', rarity: 'SR',
    recipe: ['silverapple', 'lavender'], chance: 80, preferred: 'mist', aura: { weather: 'snow' }, desc: '서리 내린 듯 은빛으로 빛나는 라벤더' },
  { key: 'dewmint', name: '이슬 민트', emoji: '🌿', sprite: 'gh_dewmint', rarity: 'SR',
    recipe: ['dewberry', 'starmint'], chance: 75, preferred: 'mist', aura: { weather: 'rain' }, desc: '이슬을 닮은 맑은 잎을 가진 향긋한 민트' },
  { key: 'sunsetberry', name: '노을 딸기', emoji: '🌇', sprite: 'gh_sunsetberry', rarity: 'SR',
    recipe: ['sunsetbloom', 'dewberry'], chance: 75, preferred: 'sun', aura: { phase: 'sunset' }, desc: '노을빛으로 물든 이슬딸기' },
  { key: 'glassberry', name: '유리 딸기', emoji: '🍓', sprite: 'gh_glassberry', rarity: 'SR',
    recipe: ['glasslav', 'strawberry'], chance: 75, preferred: 'mist', aura: { phase: 'morning' }, desc: '유리처럼 맑고 투명한 껍질의 딸기' },
  { key: 'rubylav', name: '루비 라벤더', emoji: '❤️', sprite: 'gh_rubylav', rarity: 'SR',
    recipe: ['rubyberry', 'lavender'], chance: 75, preferred: 'sun', aura: { phase: 'sunset' }, desc: '루비빛 꽃이 피어나는 라벤더' },
  { key: 'goldbasil', name: '황금 바질', emoji: '🌿', sprite: 'gh_goldbasil', rarity: 'SR',
    recipe: ['goldberry', 'basil'], chance: 75, preferred: 'sun', aura: { phase: 'day' }, desc: '잎맥까지 금빛으로 빛나는 바질' },
  { key: 'moonorchid', name: '달빛 난초', emoji: '🌸', sprite: 'gh_moonorchid', rarity: 'SR',
    recipe: ['violetlav', 'glasslav'], chance: 72, preferred: 'star', aura: { phase: 'night' }, desc: '달빛 아래에서 보랏빛으로 피어나는 난초' },

  /* ── 확장 UR 4종 (2차 유전 · 전설×중급 조합) ── */
  { key: 'moonlightlily', name: '달빛 백합', emoji: '🪷', sprite: 'gh_moonlightlily', rarity: 'UR',
    recipe: ['moonberry', 'glasslav'], chance: 65, preferred: 'star', aura: { phase: 'night' }, desc: '달빛 아래에서만 꽃잎이 열리는 신비한 백합' },
  { key: 'auroraberry', name: '오로라 베리', emoji: '🌈', sprite: 'gh_auroraberry', rarity: 'UR',
    recipe: ['rainbowcrown', 'goldberry'], chance: 62, preferred: 'star', aura: { weather: 'snow' }, desc: '하늘의 오로라를 닮은 일곱 빛깔 열매' },
  { key: 'galaxycrown', name: '은하 왕관', emoji: '🌌', sprite: 'gh_galaxycrown', rarity: 'UR',
    recipe: ['rainbowcrown', 'starmint'], chance: 60, preferred: 'star', aura: { phase: 'night' }, desc: '별가루를 엮어 만든 은하수 왕관' },
  { key: 'phoenixbloom', name: '불사조꽃', emoji: '🔥', sprite: 'gh_phoenixbloom', rarity: 'UR',
    recipe: ['rubyberry', 'sunsetbloom'], chance: 62, preferred: 'sun', aura: { phase: 'sunset' }, desc: '노을 속에서 다시 피어나는 불꽃 같은 꽃' }
];

export const RARE_BY_KEY = Object.fromEntries(RARE_BREEDS.map(b => [b.key, b]));

/* 날씨·시간대(분위기) 조건 문구 */
export const AURA_INFO = {
  rain: { icon: '🌧️', label: '비 오는 날' },
  snow: { icon: '❄️', label: '눈 오는 날' },
  clear: { icon: '☀️', label: '맑은 날' },
  blossom: { icon: '🌸', label: '봄꽃 흩날리는 날' },
  autumn: { icon: '🍁', label: '가을단풍 날' },
  morning: { icon: '🌅', label: '아침 시간대' },
  day: { icon: '🌤️', label: '한낮 시간대' },
  sunset: { icon: '🌇', label: '노을 시간대' },
  night: { icon: '🌙', label: '밤 시간대' }
};
const VALID_WEATHERS = ['clear', 'rain', 'snow', 'blossom', 'autumn'];
const VALID_PHASES = ['morning', 'day', 'sunset', 'night'];

export function auraLabelOf(b) {
  if (!b || !b.aura) return '';
  const a = b.aura;
  if (a.weather) return `${AURA_INFO[a.weather]?.icon || '🌦️'} ${AURA_INFO[a.weather]?.label || a.weather}`;
  if (a.phase) return `${AURA_INFO[a.phase]?.icon || '🕒'} ${AURA_INFO[a.phase]?.label || a.phase}`;
  return '';
}

/** 교배할 때 클라이언트가 알려 준 현재 날씨·시간대(분위기)가 이 품종의 조건과 맞는지 */
export function auraMatches(breed, opt = {}) {
  if (!breed || !breed.aura || !opt) return false;
  const a = breed.aura;
  const weather = VALID_WEATHERS.includes(opt.weather) ? opt.weather : null;
  const phase = VALID_PHASES.includes(opt.phase) ? opt.phase : null;
  return !!((a.weather && weather === a.weather) || (a.phase && phase === a.phase));
}

/* NPC 최애 선물 제작 레시피 4종 — 결과물 정보(이름·이모지)는 npc.js 의 CRAFT_GIFT_ITEMS */
export const CRAFT_RECIPES = [
  { id: 'dewberry_jam', sprite: 'gh_gift_jam', recipe: { dewberry: 1, strawberry: 1 } },
  { id: 'moontea', sprite: 'gh_gift_moontea', recipe: { moonlav: 1, starmint: 1 } },
  { id: 'goldberry_tart', sprite: 'gh_gift_tart', recipe: { goldberry: 1, glasslav: 1 } },
  { id: 'rainbow_wreath', sprite: 'gh_gift_wreath', recipe: { rainbowcrown: 1, sunsetbloom: 1 } }
];

/* ---------- 온실 전용 · 계절 초월 희귀 작물 재배 (발견한 희귀 품종을 화단에 심는다) ----------
   희귀 씨앗 1개 + 코인으로 심고, 다 자라면 그 희귀 작물을 수확한다. 야외 밭에서는 자라지 않는다. */
export const RARE_PLANT_SPEC = {
  R: { growMs: 300000, coins: 60, rewardCoins: 80 },     // 5분
  SR: { growMs: 600000, coins: 120, rewardCoins: 160 },  // 10분
  UR: { growMs: 900000, coins: 240, rewardCoins: 320 }   // 15분
};
/** 남은 성장 시간에 비례한 코인 시간 단축 비용 — 1분당 약 18코인, 최소 5코인 */
export function speedUpCostMs(remainMs) {
  const sec = Math.max(0, Math.ceil(Number(remainMs || 0) / 1000));
  if (sec <= 0) return 0;
  return Math.max(5, Math.ceil(sec / 10) * 3);
}
export const RARE_PLANTS = {};
for (const b of RARE_BREEDS) {
  const spec = RARE_PLANT_SPEC[b.rarity];
  RARE_PLANTS[b.key] = {
    key: b.key, name: b.name, emoji: b.emoji, sprite: b.sprite, rarity: b.rarity, rare: true,
    preferred: b.preferred, needRareSeed: 1, seed: 0, coins: spec.coins, growMs: spec.growMs, rewardCoins: spec.rewardCoins
  };
}
export const RARE_PLANT_ORDER = RARE_BREEDS.map(b => b.key);

/** 화단에 심을 수 있는 모든 작물(기본 4 + 희귀 24) */
export function plantInfoOf(key) {
  if (CROPS[key]) return { ...CROPS[key], rare: false, sprite: null, needRareSeed: 0 };
  if (RARE_PLANTS[key]) return { ...RARE_PLANTS[key] };
  return null;
}

/* 교배·선물 제작에 쓰이는 모든 작물(기본 4 + 희귀 24) 메타 */
export const ITEM_INFO = {};
for (const k of CROP_ORDER) {
  ITEM_INFO[k] = { key: k, name: CROPS[k].name, emoji: CROPS[k].emoji, kind: 'crop', rarity: null, sprite: null, preferred: CROPS[k].preferred };
}
for (const b of RARE_BREEDS) {
  ITEM_INFO[b.key] = { key: b.key, name: b.name, emoji: b.emoji, kind: 'rare', rarity: b.rarity, sprite: b.sprite, preferred: b.preferred };
}
export const ITEM_ORDER = Object.keys(ITEM_INFO);

function pairKey(a, b) {
  return [a, b].sort().join('+');
}
const BREED_BY_PAIR = new Map(RARE_BREEDS.map(b => [pairKey(b.recipe[0], b.recipe[1]), b]));
export function findBreed(a, b) {
  return BREED_BY_PAIR.get(pairKey(a, b)) || null;
}
export function recipeKeyOf(a, b) { return pairKey(a, b); }

/** 플레이어의 온실 상태(화단·보유 작물·도감·레벨·프리셋)를 보장한다 */
export function greenhouseOf(p) {
  if (!p.garden || typeof p.garden !== 'object') p.garden = {};
  const g = p.garden;
  let lv = Math.floor(Number(g.level) || 1);
  if (!Number.isFinite(lv) || lv < 1) lv = 1;
  if (lv > GREENHOUSE_MAX_LEVEL) lv = GREENHOUSE_MAX_LEVEL;
  g.level = lv;
  const slots = slotsForLevel(lv);
  if (!Array.isArray(g.plots)) g.plots = new Array(slots).fill(null);
  while (g.plots.length < slots) g.plots.push(null);
  if (g.plots.length > slots) g.plots.length = slots;
  if (!GH_PRESETS[g.preset]) g.preset = 'sun';
  if (!g.crops || typeof g.crops !== 'object' || Array.isArray(g.crops)) g.crops = { ...STARTER_CROPS };
  if (!Array.isArray(g.discovered)) g.discovered = [];
  if (!Number.isFinite(g.breedCount)) g.breedCount = 0;
  if (!Number.isFinite(g.xp) || g.xp < 0) g.xp = Math.max(0, Math.floor(Number(g.xp) || 0));
  return g;
}

/** 수확·교배로 보유 작물 늘리기 */
export function addCrop(p, key, n = 1) {
  const g = greenhouseOf(p);
  if (!ITEM_INFO[key] || n <= 0) return g.crops[key] || 0;
  g.crops[key] = (g.crops[key] || 0) + n;
  return g.crops[key];
}

/* 야외 밭 — 한 번 수확한 작물은 이 시간 뒤 스스로 다시 자란다 (테스트에서는 CROP_GROW_SCALE 로 줄어든다) */
export const FARM_REGROW_MS = { basil: 15000, strawberry: 20000, lavender: 30000, goldapple: 45000 };
export function farmGrowMs(cropKey) {
  return Math.max(1200, Math.round(((CROPS[cropKey] || CROPS.basil).growMs) * CROP_GROW_SCALE));
}
export function farmRegrowMs(cropKey) {
  return Math.max(1200, Math.round((FARM_REGROW_MS[cropKey] || 20000) * CROP_GROW_SCALE));
}

/** 이번 교배의 실제 성공 확률 — 생애 첫 교배는 반드시 성공(100%)
    + 어울리는 온실 프리셋(+10%) + 날씨·시간대 분위기(+10%) + 새싹 돌보미(+10%p) */
export function breedChance(p, breed, opt = {}) {
  const g = greenhouseOf(p);
  if ((g.breedCount || 0) === 0) return 100;
  let ch = breed.chance;
  if (breed.preferred && g.preset === breed.preferred) ch += PRESET_BONUS_PCT;
  if (auraMatches(breed, opt)) ch += AURA_BONUS_PCT;
  ch += breedChanceBonusPct(p);
  return Math.min(100, ch);
}

function conditionHintOf(b) {
  const parts = [];
  const pr = GH_PRESETS[b.preferred];
  if (pr) parts.push(`${pr.emoji} ${pr.name}에서 교배하면 확률 +${PRESET_BONUS_PCT}%`);
  const al = auraLabelOf(b);
  if (al) parts.push(`${al}에 교배하면 반짝 보너스 +${AURA_BONUS_PCT}%`);
  return parts.join(' · ');
}

function breedView(p, b) {
  const g = greenhouseOf(p);
  const rarity = RARITIES[b.rarity] || RARITIES.R;
  const pr = GH_PRESETS[b.preferred];
  const presetBonus = g.preset === b.preferred ? PRESET_BONUS_PCT : 0;
  const baseChance = breedChance(p, b);                 // 프리셋 보너스 반영(분위기 제외)
  return {
    key: b.key, name: b.name, emoji: b.emoji, sprite: b.sprite, desc: b.desc,
    rarity: b.rarity, rarityLabel: rarity.label, rarityEmoji: rarity.emoji,
    recipe: b.recipe.slice(),
    recipeNames: b.recipe.map(k => ITEM_INFO[k].name),
    recipeIcons: b.recipe.map(k => ITEM_INFO[k].emoji),
    hint: b.recipe.map(k => ITEM_INFO[k].name).join(' + '),
    conditionHint: conditionHintOf(b),
    preferredPreset: b.preferred, preferredName: pr ? pr.name : '', preferredEmoji: pr ? pr.emoji : '',
    presetBonus, aura: b.aura || null, auraLabel: auraLabelOf(b), auraBonus: AURA_BONUS_PCT,
    chance: b.chance,
    effectiveChance: baseChance,
    maxChance: Math.min(100, breedChance(p, b, { weather: b.aura?.weather, phase: b.aura?.phase })),
    discovered: g.discovered.includes(b.key),
    owned: g.crops[b.key] || 0
  };
}

function giftRecipeView(p, r) {
  const g = greenhouseOf(p);
  const item = CRAFT_GIFT_ITEMS[r.id] || { id: r.id, name: r.id, emoji: '🎁', desc: '' };
  const ingredients = Object.entries(r.recipe).map(([k, need]) => ({
    key: k, name: ITEM_INFO[k].name, emoji: ITEM_INFO[k].emoji,
    sprite: ITEM_INFO[k].sprite || null, rarity: ITEM_INFO[k].rarity || null,
    need, have: g.crops[k] || 0, ok: (g.crops[k] || 0) >= need
  }));
  const lovers = (p.npcs || []).map(n => {
    const t = templateOf(n);
    return { npcId: n.id, name: t.name, role: t.role, species: t.species, sprite: t.sprite, templateId: t.id, loves: (t.favoriteGifts || []).includes(r.id) };
  }).filter(x => x.loves).map(({ npcId, name, role, species, sprite }) => ({ npcId, name, role, species, sprite }));
  const universal = NPC_TEMPLATES.every(t => (t.favoriteGifts || []).includes(r.id));
  return {
    id: r.id, name: item.name, emoji: item.emoji, desc: item.desc || '', sprite: r.sprite,
    ingredients,
    canCraft: ingredients.every(x => x.ok),
    owned: (p.gifts && p.gifts[r.id]) || 0,
    lovers, universal
  };
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }

function matIcon(k) { return k === 'wood' ? '🪵' : k === 'seed' ? '🌸' : '🪨'; }

/** 다음 레벨 증축 정보 (비용 · 부족분) */
function nextLevelView(p, level) {
  const lv = GH_LEVELS[level];
  if (!lv || !lv.next) return null;
  const c = lv.next;
  const lacks = [];
  if ((p.coins || 0) < c.coins) lacks.push(`🪙${c.coins - (p.coins || 0)}`);
  if ((p.mats?.wood || 0) < c.wood) lacks.push(`🪵${c.wood - (p.mats?.wood || 0)}`);
  if ((p.mats?.stone || 0) < c.stone) lacks.push(`🪨${c.stone - (p.mats?.stone || 0)}`);
  const nl = GH_LEVELS[level + 1];
  return {
    level: level + 1, name: nl.name, badge: nl.badge, slots: nl.slots,
    cost: { coins: c.coins, wood: c.wood, stone: c.stone },
    xpNext: nl.xpNext,
    affordable: lacks.length === 0, lacks
  };
}

/** 온실 화면 전체 뷰 — 화단(레벨별 슬롯) + 프리셋 + 보유 작물 + 희귀 도감 + 교배/제작 정보 */
export function gardenView(p, now = Date.now()) {
  const g = greenhouseOf(p);
  const crops = {};
  for (const k of ITEM_ORDER) crops[k] = g.crops[k] || 0;
  const plots = g.plots.map((pl, i) => {
    if (!pl) return { i, crop: null };
    const c = CROPS[pl.crop] || RARE_PLANTS[pl.crop] || null;
    if (!c) return { i, crop: null };
    const rare = !!RARE_PLANTS[pl.crop];
    const total = Math.max(1, pl.growMs);
    const left = Math.max(0, pl.endAt - now);
    const presetBonus = (c.preferred && g.preset === c.preferred) ? 1 : 0;
    const waterBonus = (pl.waters || 0) >= MAX_WATERS ? 1 : 0;
    const yieldCount = 1 + waterBonus + presetBonus;
    let rewardText = '';
    if (rare) {
      rewardText = `🪙${c.rewardCoins}`;
    } else {
      const r = c.reward;
      const parts = [];
      if (r.coins) parts.push(`🪙${r.coins}`);
      for (const [k, v] of Object.entries(r.mats || {})) parts.push(`${matIcon(k)}${v}`);
      rewardText = parts.join(' ');
    }
    return {
      i, crop: c.key, name: c.name, emoji: c.emoji, sprite: c.sprite || null, rare,
      progress: +clamp01((total - left) / total).toFixed(3),
      ready: left <= 0,
      leftMs: left,
      waters: pl.waters || 0,
      maxWaters: MAX_WATERS,
      seed: c.seed,
      plantCoins: c.coins,
      preferred: c.preferred || null,
      presetBonus: !!presetBonus,
      yield: yieldCount,
      rewardText,
      bonusYield: waterBonus > 0
    };
  });
  /* 화단에 심을 수 있는 희귀 품종(발견한 것만) */
  const rareOptions = RARE_BREEDS.map(b => {
    const rp = RARE_PLANTS[b.key];
    return {
      key: rp.key, name: rp.name, emoji: rp.emoji, sprite: rp.sprite, rarity: rp.rarity,
      coins: rp.coins, needRareSeed: rp.needRareSeed, haveRareSeed: p.rareSeeds || 0,
      growMs: rp.growMs, preferred: rp.preferred, preferredName: GH_PRESETS[rp.preferred]?.name || '',
      discovered: g.discovered.includes(b.key), owned: g.crops[b.key] || 0,
      growLabel: `${Math.round(rp.growMs / 60000)}분`
    };
  });
  return {
    level: g.level,
    levelName: GH_LEVELS[g.level].name,
    levelBadge: GH_LEVELS[g.level].badge,
    levelDesc: GH_LEVELS[g.level].desc,
    slots: g.plots.length,
    maxLevel: GREENHOUSE_MAX_LEVEL,
    xp: g.xp || 0,
    xpNext: GH_LEVELS[g.level].xpNext,
    xpGain: { ...GH_XP_GAIN },
    nextLevel: nextLevelView(p, g.level),
    preset: g.preset,
    presets: GH_PRESET_ORDER.map(k => ({
      key: k, name: GH_PRESETS[k].name, emoji: GH_PRESETS[k].emoji, desc: GH_PRESETS[k].desc, active: g.preset === k
    })),
    rareSeeds: p.rareSeeds || 0,
    rareOptions,
    plots,
    crops,
    discovered: g.discovered.slice(),
    progress: { found: g.discovered.length, total: RARE_BREEDS.length },
    firstBreed: (g.breedCount || 0) === 0,
    breedCount: g.breedCount || 0,
    breeds: RARE_BREEDS.map(b => breedView(p, b)),
    recipes: CRAFT_RECIPES.map(r => giftRecipeView(p, r))
  };
}

/** /api/meta 용 정적 메타 */
export function greenhouseMeta() {
  return {
    cropOrder: CROP_ORDER,
    starterCrops: STARTER_CROPS,
    rarities: Object.values(RARITIES),
    breeds: RARE_BREEDS.map(b => ({
      key: b.key, name: b.name, emoji: b.emoji, sprite: b.sprite, rarity: b.rarity,
      rarityLabel: RARITIES[b.rarity].label, recipe: b.recipe.slice(),
      recipeNames: b.recipe.map(k => ITEM_INFO[k].name), chance: b.chance, desc: b.desc,
      preferred: b.preferred, aura: b.aura || null, conditionHint: conditionHintOf(b)
    })),
    craftRecipes: CRAFT_RECIPES.map(r => ({
      ...CRAFT_GIFT_ITEMS[r.id], id: r.id, sprite: r.sprite,
      recipe: Object.entries(r.recipe).map(([k, need]) => ({ key: k, name: ITEM_INFO[k].name, emoji: ITEM_INFO[k].emoji, need }))
    })),
    levels: Object.values(GH_LEVELS).map(l => ({ level: l.level, name: l.name, badge: l.badge, slots: l.slots, xpNext: l.xpNext, next: l.next ? { ...l.next } : null, desc: l.desc })),
    xpGain: { ...GH_XP_GAIN },
    presets: GH_PRESET_ORDER.map(k => ({ key: k, name: GH_PRESETS[k].name, emoji: GH_PRESETS[k].emoji, desc: GH_PRESETS[k].desc })),
    presetBonusPct: PRESET_BONUS_PCT,
    auraBonusPct: AURA_BONUS_PCT,
    rarePlants: RARE_BREEDS.map(b => ({
      key: b.key, name: b.name, emoji: b.emoji, sprite: b.sprite, rarity: b.rarity,
      coins: RARE_PLANTS[b.key].coins, growMs: RARE_PLANTS[b.key].growMs, rewardCoins: RARE_PLANTS[b.key].rewardCoins,
      preferred: b.preferred
    })),
    rareCount: RARE_BREEDS.length,
    craftCount: CRAFT_RECIPES.length
  };
}
