/* 포롱 온실 마을 — 🍳 포롱 마을 요리 · 찻집 (Phase 11 · 신규 3종 중 1)
   - 수확 작물(기본 4 + 희귀 24)·물고기(28종)를 조합해 차/음료·요리·디저트 34종을 만든다 (cookDish)
   - 보관한 요리를 마을에서 먹으면 시간제 버프(이동·수확·낚시·명성·시세)가 걸린다 (eatDish)
   - 꾸미기 소품(피크닉 매트·벤치·모닥불·분수·찻집 등) 곁에서 먹으면 '소품 버프'로 효과가 강화된다
   - 주민 NPC·같은 마을 친구에게 대접하면 호감도·전용 대사·반응 (serve_npc / serve_friend)
   서버 권위 순수 모듈. 이벤트 조립은 world.js, WS 연결은 server.js 가 맡는다.
   (Phase 10 이후: 꾸미기 소품 30종의 id 를 SPOT_RULES 의 match 정규식으로 판별하므로 id 가 늘어나도 그대로 동작) */
import crypto from 'node:crypto';
import { kstDate } from './dates.js';
import { ITEM_INFO, greenhouseOf, addCrop } from './greenhouse.js';
import { FISH_BY_ID, ensureFishing } from './fishing.js';
import { ALL_GIFT_ITEMS } from './npc.js';
import { dishSellPrice } from './job_buffs.js';

const numEnv = (key, def, min, max) => {
  const n = Number(process.env[key]);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
};

const uid = (p = 'ck') => p + '_' + crypto.randomUUID().slice(0, 8);

/* ---------- 설정 ---------- */
export const COOK_CONFIG = {
  maxActiveBuffs: 3,
  serveFriendDailyLimit: Math.round(numEnv('COOK_SERVE_FRIEND_DAILY', 5, 1, 99)),
  serveFriendSameTargetDaily: Math.round(numEnv('COOK_SERVE_SAME_TARGET_DAILY', 3, 1, 99)),
  serveFriendRep: 2,
  spotRangeTiles: 2.6,
  /* 테스트에서 버프 지속 시간을 줄일 수 있다(기본 1) */
  buffTimeScale: numEnv('COOK_BUFF_TIME_SCALE', 1, 0.001, 1000)
};

/* ---------- 버프 5종 ---------- */
export const BUFF_TYPES = {
  move: { key: 'move', name: '신바람', emoji: '💨', color: '#5fb7e8', desc: '걷는 속도가 빨라져요 (+%)' },
  harvest: { key: 'harvest', name: '풍년', emoji: '🧺', color: '#7fc86a', desc: '수확할 때마다 게이지가 차서 가득 차면 +1 보너스 수확!' },
  fish: { key: 'fish', name: '행운의 낚시', emoji: '🎣', color: '#4f9fd8', desc: '낚시 타이밍 바의 초록 성공 구간이 넓어져요 (+%)' },
  rep: { key: 'rep', name: '명성 부스트', emoji: '🏅', color: '#f0b23c', desc: '마을 명성 획득량이 늘어요 (+%)' },
  market: { key: 'market', name: '시세 호황', emoji: '🪙', color: '#e8a33c', desc: '오늘의 시세·가판대 판매 코인이 늘어요 (+%)' }
};
export const BUFF_ORDER = ['move', 'harvest', 'fish', 'rep', 'market'];

/* ---------- 꾸미기 소품 곁 '소품 버프' 규칙 (Phase 10 소품 30종 id 정규식 매칭) ----------
   durMul: 버프 지속 ×, pctAdd: 기본 버프 +(%), requireOn: 꺼져 있으면(on===false) 적용 안 함 */
export const SPOT_KINDS = {
  picnic: { kind: 'picnic', label: '피크닉 매트', tag: '🧺 소풍 기분', durMul: 1.25, pctAdd: 5 },
  seat: { kind: 'seat', label: '벤치 · 그네 · 해먹', tag: '🪑 여유 한 모금', durMul: 1.2, pctAdd: 0 },
  warm: { kind: 'warm', label: '모닥불 · 램프', tag: '🔥 따끈따끈', durMul: 1.1, pctAdd: 10, requireOn: true },
  water: { kind: 'water', label: '분수 · 우물', tag: '💧 찰랑찰랑', durMul: 1.15, pctAdd: 5 },
  table: { kind: 'table', label: '찻집 테이블', tag: '🍵 찻집 자리', durMul: 1.25, pctAdd: 5 }
};
export const SPOT_RULES = [
  { kind: 'table', match: /(tea_?table|teahouse|cafe_?table|table)/i },          // garden_table(원목 티테이블) 포함
  { kind: 'picnic', match: /(picnic|parasol|mat|blanket|basket)/i },              // picnic(피크닉 매트) · parasol(파라솔) 포함
  { kind: 'seat', match: /(bench|swing|hammock|pergola|chair|stool|sofa)/i },     // swing · hammock · pergola(등나무 쉼터) 포함
  { kind: 'warm', match: /(campfire|bonfire|fire_?pit|firepit|brazier|stove|camp_?fire|lamp|lantern|fire)/i },  // campfire(돌 화덕) · lantern_stone · star_lamp 포함
  { kind: 'water', match: /(fountain|well|pond|birdbath|water)/i }                // fountain · wishing_well · pond_mini · birdbath 포함
];
export function spotKindOfDecor(itemId) {
  const s = String(itemId || '');
  const rule = SPOT_RULES.find(r => r.match.test(s));
  return rule ? SPOT_KINDS[rule.kind] : null;
}
/** 마을 소품 목록(decor)과 내 위치(pos)에서 가장 가까운 '소품 버프' 자리를 찾는다 */
export function findNearbySpot(decor, pos, range = COOK_CONFIG.spotRangeTiles) {
  if (!Array.isArray(decor) || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return null;
  let best = null, bd = 1e9;
  for (const d of decor) {
    if (!d) continue;
    const spot = spotKindOfDecor(d.item);
    if (!spot) continue;
    /* Phase 10 소품은 active:false 로 꺼 둔 상태 — 꺼진 불·램프는 소품 버프가 없다 */
    if (spot.requireOn && (d.on === false || d.active === false)) continue;
    const cx = Number(d.x) + 0.5, cy = Number(d.y) + 0.5;
    const dist = Math.hypot(cx - pos.x, cy - pos.y);
    if (dist <= range && dist < bd) { bd = dist; best = { ...spot, decorId: d.id || null, decorItem: d.item, x: d.x, y: d.y }; }
  }
  return best;
}

/* ---------- 요리 분류 · 등급 ---------- */
export const COOK_CATEGORIES = {
  drink: { key: 'drink', name: '차 · 음료', emoji: '🍵' },
  dish: { key: 'dish', name: '요리', emoji: '🍲' },
  dessert: { key: 'dessert', name: '디저트', emoji: '🍰' }
};
export const COOK_CATEGORY_ORDER = ['drink', 'dish', 'dessert'];
export const COOK_TIERS = {
  1: { tier: 1, name: '입문', stars: '⭐', color: '#7fc86a' },
  2: { tier: 2, name: '솜씨', stars: '⭐⭐', color: '#5fb7e8' },
  3: { tier: 3, name: '명인', stars: '⭐⭐⭐', color: '#b07cd8' },
  4: { tier: 4, name: '전설', stars: '⭐⭐⭐⭐', color: '#f0b23c' }
};

/* ---------- 요리 34종 ----------
   need: { crops: {key:n}, fish: {key:n} }
   buff: { type, pct, ms, type2?, pct2? }  — ms 는 기본 지속(실제 초), 소품 버프로 ×·+ 가해진다
   art: 캔버스 벡터 아이콘 파라미터(porong_v3_art.js 의 drawDishIcon 이 읽는다) */
export const COOK_RECIPES = [
  /* ── 차 · 음료 6종 ── */
  { id: 'strawberry_smoothie', name: '딸기 스무디', emoji: '🥤', cat: 'drink', tier: 1,
    need: { crops: { strawberry: 2, basil: 1 }, fish: {} },
    buff: { type: 'move', pct: 15, ms: 300 }, desc: '상큼한 딸기와 바질 향이 어우러진 초록빛 스무디',
    art: { vessel: 'glass', c1: '#ff8fa8', c2: '#ffd6de', garnish: 'berry', steam: false } },
  { id: 'lavender_tea', name: '라벤더 꿀차', emoji: '🍵', cat: 'drink', tier: 1,
    need: { crops: { lavender: 1, basil: 1 }, fish: {} },
    buff: { type: 'rep', pct: 20, ms: 330 }, desc: '은은한 라벤더 향이 마음을 차분하게 녹여 주는 꿀차',
    art: { vessel: 'cup', c1: '#b9a3e3', c2: '#e7dcff', garnish: 'flower', steam: true } },
  { id: 'moon_latte', name: '달빛 라벤더 라떼', emoji: '☕', cat: 'drink', tier: 2,
    need: { crops: { moonlav: 1, lavender: 1 }, fish: {} },
    buff: { type: 'rep', pct: 30, ms: 480 }, desc: '달빛 라벤더로 우린 보랏빛 라떼 · 별이 내려앉은 거품',
    art: { vessel: 'cup', c1: '#8f7bd4', c2: '#f3ecff', garnish: 'moon', steam: true } },
  { id: 'sunset_tea', name: '노을꽃 블렌딩티', emoji: '🌺', cat: 'drink', tier: 2,
    need: { crops: { sunsetbloom: 1, lavender: 1 }, fish: {} },
    buff: { type: 'rep', pct: 30, ms: 480 }, desc: '노을빛 꽃잎이 잔 안에서 살며시 피어나는 블렌딩티',
    art: { vessel: 'glass', c1: '#ff9e6b', c2: '#ffe0c2', garnish: 'flower', steam: false } },
  { id: 'glasslav_soda', name: '유리 라벤더 소다', emoji: '🥤', cat: 'drink', tier: 3,
    need: { crops: { glasslav: 1, basil: 1 }, fish: {} },
    buff: { type: 'fish', pct: 40, ms: 720 }, desc: '유리처럼 투명한 보랏빛 탄산 · 물가에서 마시면 행운이 가득',
    art: { vessel: 'glass', c1: '#9fd6ff', c2: '#e6f4ff', garnish: 'bubble', steam: false } },
  { id: 'rainbow_crown_tea', name: '무지개 왕관 홍차', emoji: '🌈', cat: 'drink', tier: 4,
    need: { crops: { rainbowcrown: 1, dewberry: 1 }, fish: {} },
    buff: { type: 'rep', pct: 60, ms: 1080, type2: 'fish', pct2: 25 }, desc: '전설의 무지개 왕관으로 우린 일곱 빛깔 홍차 · 마시면 온 마을이 축복해요',
    art: { vessel: 'cup', c1: '#ffb347', c2: '#fff2cf', garnish: 'rainbow', steam: true } },
  /* 확장 희귀 작물 차 · 음료 4종 */
  { id: 'forestbasil_tea', name: '숲속 바질 허브티', emoji: '🍵', cat: 'drink', tier: 2,
    need: { crops: { forestbasil: 1, lavender: 1 }, fish: {} },
    buff: { type: 'move', pct: 25, ms: 480 }, desc: '숲속 바질의 맑은 향이 머리를 맑게 해 주는 허브티',
    art: { vessel: 'cup', c1: '#8fcf7a', c2: '#e6f7d9', garnish: 'leaf', steam: true } },
  { id: 'silverlav_tea', name: '은빛 라벤더 티', emoji: '🫖', cat: 'drink', tier: 3,
    need: { crops: { silverlav: 1, violetlav: 1 }, fish: {} },
    buff: { type: 'rep', pct: 45, ms: 720 }, desc: '은빛 라벤더와 보랏빛 라벤더가 어우러진 고급 꽃차',
    art: { vessel: 'cup', c1: '#b5b8dd', c2: '#f1f0ff', garnish: 'flower', steam: true } },
  { id: 'dewmint_soda', name: '이슬 민트 소다', emoji: '🥤', cat: 'drink', tier: 3,
    need: { crops: { dewmint: 1, basil: 1 }, fish: {} },
    buff: { type: 'fish', pct: 40, ms: 720 }, desc: '이슬 민트 향이 톡 쏘는 청량한 탄산',
    art: { vessel: 'glass', c1: '#8fdccb', c2: '#e4fbf4', garnish: 'bubble', steam: false } },
  { id: 'moonlightlily_tea', name: '달빛 백합 꽃차', emoji: '🪷', cat: 'drink', tier: 4,
    need: { crops: { moonlightlily: 1, moonberry: 1 }, fish: {} },
    buff: { type: 'rep', pct: 60, ms: 1080, type2: 'harvest', pct2: 25 }, desc: '달빛 백합과 달빛 딸기로 우린 은은한 야광 꽃차',
    art: { vessel: 'cup', c1: '#cfd7ff', c2: '#f6f4ff', garnish: 'moon', steam: true } },

  /* ── 요리 11종 ── */
  { id: 'basil_toast', name: '바질 토스트', emoji: '🥪', cat: 'dish', tier: 1,
    need: { crops: { basil: 2, strawberry: 1 }, fish: {} },
    buff: { type: 'harvest', pct: 15, ms: 300 }, desc: '바질과 딸기를 올린 바삭한 아침 토스트',
    art: { vessel: 'toast', c1: '#e7b267', c2: '#8fd25a', c3: '#ff6f7d', garnish: 'leaf', steam: true } },
  { id: 'grilled_piri', name: '피라미 소금구이', emoji: '🐟', cat: 'dish', tier: 1,
    need: { crops: { basil: 1 }, fish: { piri: 2 } },
    buff: { type: 'harvest', pct: 20, ms: 300 }, desc: '개울에서 갓 잡은 피라미를 바질 소금으로 노릇하게',
    art: { vessel: 'plate', c1: '#c9a36a', c2: '#8fd25a', c3: '#f5d98a', garnish: 'fish', steam: true } },
  { id: 'pond_fish_soup', name: '연못 생선탕', emoji: '🍲', cat: 'dish', tier: 1,
    need: { crops: { lavender: 1 }, fish: { chambungeo: 2 } },
    buff: { type: 'rep', pct: 20, ms: 330 }, desc: '라벤더 향이 은은한 뽀얀 연못 생선탕 · 몸이 따뜻해져요',
    art: { vessel: 'bowl', c1: '#f6e6c8', c2: '#c98b4a', c3: '#8fd25a', garnish: 'leaf', steam: true } },
  { id: 'trout_teriyaki', name: '송어 데리야끼', emoji: '🍽️', cat: 'dish', tier: 2,
    need: { crops: { goldapple: 1, basil: 1 }, fish: { songeo: 1 } },
    buff: { type: 'harvest', pct: 30, ms: 480 }, desc: '황금사과 단맛으로 윤기 나게 조린 송어 데리야끼',
    art: { vessel: 'plate', c1: '#b9683a', c2: '#f0c05a', c3: '#8fd25a', garnish: 'fish', steam: true } },
  { id: 'eel_ricebowl', name: '뱀장어 덮밥', emoji: '🍱', cat: 'dish', tier: 2,
    need: { crops: { basil: 1 }, fish: { bamjangeo: 1 } },
    buff: { type: 'move', pct: 25, ms: 480 }, desc: '몸에 기운이 불끈 솟는 뱀장어 덮밥 · 걸음이 가벼워져요',
    art: { vessel: 'bowl', c1: '#fff6e2', c2: '#c07a3e', c3: '#e8655a', garnish: 'egg', steam: true } },
  { id: 'rainbow_trout_plate', name: '무지개송어 플레이트', emoji: '🌈', cat: 'dish', tier: 3,
    need: { crops: { sunsetbloom: 1 }, fish: { mujigae: 1 } },
    buff: { type: 'fish', pct: 40, ms: 720, type2: 'move', pct2: 15 }, desc: '무지개 송어와 노을꽃을 담은 화려한 한 접시',
    art: { vessel: 'plate', c1: '#ff9a7a', c2: '#f7d36b', c3: '#8fd25a', garnish: 'rainbow', steam: true } },
  { id: 'byeolbit_carp', name: '별빛잉어 만찬', emoji: '✨', cat: 'dish', tier: 3,
    need: { crops: { moonlav: 1 }, fish: { byeolbit: 1 } },
    buff: { type: 'rep', pct: 45, ms: 720 }, desc: '별빛잉어를 달빛 라벤더로 향긋하게 구워 낸 만찬',
    art: { vessel: 'plate', c1: '#5e6fc2', c2: '#ffe28a', c3: '#b07cd8', garnish: 'star', steam: true } },
  { id: 'golden_saengseon', name: '황쏘가리 구이', emoji: '👑', cat: 'dish', tier: 3,
    need: { crops: { starmint: 1 }, fish: { hwangsseogari: 1 } },
    buff: { type: 'harvest', pct: 45, ms: 720 }, desc: '황금빛 쏘가리를 별빛 민트 향으로 구워 낸 귀한 구이',
    art: { vessel: 'plate', c1: '#e0a63a', c2: '#ffe28a', c3: '#3f9a4a', garnish: 'fish', steam: true } },
  { id: 'porong_stew', name: '전설의 포롱 스튜', emoji: '🌟', cat: 'dish', tier: 4,
    need: { crops: { rainbowcrown: 1, basil: 2 }, fish: { porong: 1 } },
    buff: { type: 'harvest', pct: 40, ms: 1080, type2: 'move', pct2: 30 }, desc: '전설의 포롱물고기와 무지개 왕관을 함께 끓인 마을의 전설 스튜',
    art: { vessel: 'bowl', c1: '#ffe8b8', c2: '#ff9a7a', c3: '#f7d36b', garnish: 'rainbow', steam: true } },
  { id: 'sturgeon_platter', name: '철갑상어 잔칫상', emoji: '🐋', cat: 'dish', tier: 4,
    need: { crops: { goldberry: 1 }, fish: { cheolgap: 1 } },
    buff: { type: 'market', pct: 50, ms: 1080 }, desc: '온 마을이 나눠 먹는 성대한 철갑상어 잔칫상 · 시세가 활짝 올라요',
    art: { vessel: 'plate', c1: '#7f93b8', c2: '#f0c05a', c3: '#ffd9a0', garnish: 'star', steam: true } },
  { id: 'blossom_bento', name: '봄꽃 도시락', emoji: '🌸', cat: 'dish', tier: 4,
    need: { crops: { strawberry: 2, sunsetbloom: 1 }, fish: { yeonkkot: 1 } },
    buff: { type: 'move', pct: 30, ms: 1080, type2: 'rep', pct2: 30 }, desc: '연꽃잉어와 봄꽃을 정갈하게 담은 들 나들이 도시락',
    art: { vessel: 'bento', c1: '#e8655a', c2: '#fff6e2', c3: '#f48fb1', garnish: 'flower', steam: false } },
  /* 확장 희귀 작물 요리 4종 */
  { id: 'forest_herb_salad', name: '숲속 허브 샐러드', emoji: '🥗', cat: 'dish', tier: 2,
    need: { crops: { forestbasil: 1, forestberry: 1, strawberry: 1 }, fish: {} },
    buff: { type: 'harvest', pct: 30, ms: 480 }, desc: '숲속 바질과 숲딸기를 가득 담은 싱그러운 샐러드',
    art: { vessel: 'plate', c1: '#8fd25a', c2: '#ff6f7d', c3: '#e9f7c9', garnish: 'leaf', steam: false } },
  { id: 'silverapple_roast', name: '은빛 사과 구이', emoji: '🍎', cat: 'dish', tier: 3,
    need: { crops: { silverapple: 1, goldapple: 1 }, fish: {} },
    buff: { type: 'market', pct: 40, ms: 720 }, desc: '은빛 사과와 황금사과를 달콤하게 구워 낸 요리',
    art: { vessel: 'plate', c1: '#c9cfdb', c2: '#f7e08a', c3: '#8fd25a', garnish: 'apple', steam: true } },
  { id: 'phoenixbloom_hotpot', name: '불사조꽃 전골', emoji: '🍲', cat: 'dish', tier: 4,
    need: { crops: { phoenixbloom: 1, sunsetberry: 1 }, fish: {} },
    buff: { type: 'harvest', pct: 45, ms: 1080, type2: 'rep', pct2: 30 }, desc: '불사조꽃과 노을 딸기로 끓여 낸 주홍빛 전골',
    art: { vessel: 'bowl', c1: '#ffb07a', c2: '#ff7a59', c3: '#ffe28a', garnish: 'flower', steam: true } },
  { id: 'aurora_platter', name: '오로라 베리 플레이트', emoji: '🌈', cat: 'dish', tier: 4,
    need: { crops: { auroraberry: 1, glassberry: 1 }, fish: {} },
    buff: { type: 'move', pct: 30, ms: 1080, type2: 'fish', pct2: 25 }, desc: '오로라 베리와 유리 딸기를 담은 일곱 빛깔 한 접시',
    art: { vessel: 'plate', c1: '#a6c8ff', c2: '#ffb3d9', c3: '#c7f0a8', garnish: 'rainbow', steam: true } },

  /* ── 디저트 5종 ── */
  { id: 'apple_pie', name: '황금사과 파이', emoji: '🥧', cat: 'dessert', tier: 1,
    need: { crops: { goldapple: 1, strawberry: 1 }, fish: {} },
    buff: { type: 'market', pct: 20, ms: 360 }, desc: '황금사과가 큼직하게 씹히는 겉바속촉 파이',
    art: { vessel: 'tart', c1: '#e8b25a', c2: '#f7d36b', c3: '#d98a3a', garnish: 'apple', steam: true } },
  { id: 'dewberry_toast', name: '이슬딸기 잼 토스트', emoji: '🍞', cat: 'dessert', tier: 2,
    need: { crops: { dewberry: 1, strawberry: 1, basil: 1 }, fish: {} },
    buff: { type: 'market', pct: 30, ms: 480 }, desc: '이슬딸기 잼을 두툼하게 바른 달콤한 토스트',
    art: { vessel: 'toast', c1: '#d9a05a', c2: '#f05c78', c3: '#ffd3dc', garnish: 'berry', steam: false } },
  { id: 'starmint_choco', name: '별빛 민트 초코', emoji: '🍫', cat: 'dessert', tier: 2,
    need: { crops: { starmint: 1, goldapple: 1 }, fish: {} },
    buff: { type: 'fish', pct: 25, ms: 480 }, desc: '별빛처럼 반짝이는 민트 초코 트러플',
    art: { vessel: 'choco', c1: '#5a8f6a', c2: '#6a4228', c3: '#ffe28a', garnish: 'star', steam: false } },
  { id: 'goldberry_pancake', name: '황금딸기 팬케이크', emoji: '🥞', cat: 'dessert', tier: 3,
    need: { crops: { goldberry: 1, strawberry: 2 }, fish: {} },
    buff: { type: 'market', pct: 40, ms: 720 }, desc: '황금딸기 시럽을 듬뿍 올린 폭신폭신 팬케이크',
    art: { vessel: 'pancake', c1: '#f0c46a', c2: '#ffd84a', c3: '#ff6f7d', garnish: 'berry', steam: true } },
  { id: 'ruby_cake', name: '루비베리 케이크', emoji: '🍰', cat: 'dessert', tier: 3,
    need: { crops: { rubyberry: 1, strawberry: 1 }, fish: {} },
    buff: { type: 'rep', pct: 45, ms: 720 }, desc: '루비처럼 빛나는 베리가 올라간 조각 케이크',
    art: { vessel: 'cake', c1: '#fff0f0', c2: '#f5fff0', c3: '#e03e5c', garnish: 'berry', steam: false } },
  /* 확장 희귀 작물 디저트 4종 */
  { id: 'moonberry_tart', name: '달빛 딸기 타르트', emoji: '🥧', cat: 'dessert', tier: 2,
    need: { crops: { moonberry: 1, strawberry: 2 }, fish: {} },
    buff: { type: 'market', pct: 30, ms: 480 }, desc: '달빛 딸기가 반짝이게 올라간 달콤한 타르트',
    art: { vessel: 'tart', c1: '#e8b25a', c2: '#f3e0b0', c3: '#e8607d', garnish: 'berry', steam: false } },
  { id: 'goldbasil_cookie', name: '황금 바질 쿠키', emoji: '🍪', cat: 'dessert', tier: 2,
    need: { crops: { goldbasil: 1, goldapple: 1 }, fish: {} },
    buff: { type: 'move', pct: 25, ms: 480 }, desc: '황금 바질이 향긋하게 퍼지는 바삭한 쿠키',
    art: { vessel: 'choco', c1: '#e8c25a', c2: '#c99245', c3: '#8fd25a', garnish: 'leaf', steam: false } },
  { id: 'rubylav_jelly', name: '루비 라벤더 젤리', emoji: '🍮', cat: 'dessert', tier: 3,
    need: { crops: { rubylav: 1, lavender: 1 }, fish: {} },
    buff: { type: 'rep', pct: 45, ms: 720 }, desc: '루비빛으로 반짝이는 향긋한 라벤더 젤리',
    art: { vessel: 'cake', c1: '#ffe3e8', c2: '#ffd1dc', c3: '#d94f70', garnish: 'flower', steam: false } },
  { id: 'galaxy_crown_cake', name: '은하 왕관 케이크', emoji: '🎂', cat: 'dessert', tier: 4,
    need: { crops: { galaxycrown: 1, moonorchid: 1 }, fish: {} },
    buff: { type: 'rep', pct: 55, ms: 1080, type2: 'market', pct2: 30 }, desc: '은하 왕관과 달빛 난초로 장식한 별빛 케이크',
    art: { vessel: 'cake', c1: '#e6e0ff', c2: '#cfc6ff', c3: '#5f6ad8', garnish: 'star', steam: false } }
];

export const COOK_BY_ID = Object.fromEntries(COOK_RECIPES.map(r => [r.id, r]));
export const COOK_RECIPE_ORDER = COOK_RECIPES.map(r => r.id);

/* ---------- 주민 NPC 최애 요리 · 전용 반응 대사 (16 templates) ---------- */
export const NPC_DISH_FAV = {
  rabbit: ['lavender_tea', 'apple_pie'],
  cat: ['grilled_piri', 'eel_ricebowl'],
  corgi: ['goldberry_pancake', 'ruby_cake'],
  raccoon: ['starmint_choco', 'byeolbit_carp'],
  fox: ['dewberry_toast', 'goldberry_pancake'],
  deer: ['glasslav_soda', 'sunset_tea'],
  mushroom: ['porong_stew', 'pond_fish_soup'],
  painter: ['rainbow_trout_plate', 'rainbow_crown_tea'],
  otter: ['grilled_piri', 'trout_teriyaki'],
  swan: ['moon_latte', 'rainbow_crown_tea'],
  bear: ['sturgeon_platter', 'eel_ricebowl'],
  owl: ['moon_latte', 'lavender_tea'],
  frog: ['blossom_bento', 'strawberry_smoothie'],
  sheep: ['ruby_cake', 'apple_pie'],
  squirrel: ['strawberry_smoothie', 'goldberry_pancake'],
  hedgehog: ['golden_saengseon', 'apple_pie']
};
/* 전용 반응: [최애 요리 반응, 일반 요리 반응] */
export const NPC_DISH_REACTIONS = {
  rabbit: ['어머나, 내가 제일 좋아하는 거구나! 할머니가 꼭 안아 줄게~', '냠냠, 정성이 가득하구나. 고맙다 우리 친구!'],
  cat: ['흥… 이건 제법이군. 딱 내 입맛이야.', '나쁘지 않군. …고맙다고 해 두지.'],
  corgi: ['멍멍! 이건 완전 내 인생 요리야! 두근두근!', '냠냠! 맛있어! 꼬리가 저절로 흔들린다구!'],
  raccoon: ['…별빛이 녹아든 맛입니다. 고맙습니다.', '…평온한 맛이군요. 잘 먹었습니다.'],
  fox: ['헤헤, 이런 행운을 내가 먼저 받다니! 손님 최고야~', '오~ 괜찮은 솜씨인데? 다음엔 나도 내놔 볼까!'],
  deer: ['어머, 몸에 착 감기는 향이에요. 정말 고마워요.', '건강해지는 맛이에요. 마음을 담아 감사합니다.'],
  mushroom: ['버섯버섯! 숲의 보물보다 맛있어! 고마워!', '냠냠! 숲에서 나도 이런 냄새가 났으면 좋겠다!'],
  painter: ['와! 접시 위에 그림이 그려져 있어! 이건 예술이야!', '맛이 색깔로 보여! 고마워, 오늘의 작품이 하나 늘었어!'],
  otter: ['어이쿠, 이건 물가에서 제일 맛있는 거잖아! 고맙다구~', '맛있다… 진짜 좋은 요리야. 고마워.'],
  swan: ['아름다워요… 입안에서 곡이 울려요. 감사합니다.', '우아한 솜씨예요. 잘 먹었어요.'],
  bear: ['하하! 이거야말로 대장간의 힘이 나는 한 상이다! 고맙다!', '하하! 든든하군! 네 솜씨는 정말 대단하다!'],
  owl: ['후후… 책에서 읽은 최고의 맛이 바로 이것이군요.', '후후, 차분해지는 맛이에요. 감사합니다.'],
  frog: ['개굴! 이건 대탐험보다 신나는 맛이야!', '개굴! 냠냠! 가슴이 콩닥콩닥! 고마워!'],
  sheep: ['어머, 포근한 담요처럼 마음이 따뜻해져요.', '정성껏 만들어 주셨네요. 고맙습니다.'],
  squirrel: ['빠샤! 배달 가는 길에 이런 보물을! 최고야!', '냠냠! 너무 맛있어서 도토리보다 나아! 고마워!'],
  hedgehog: ['…제법이다. 이 맛은… 기억해 두겠다.', '…잘 먹었다. 고맙다.']
};
export const DEFAULT_DISH_REACTION = ['냠냠! 정말 맛있어요. 고마워요!', '냠냠! 정성이 느껴져요. 잘 먹었어요!'];

/* ---------- 인벤토리 공용 헬퍼 (crop · fish · gift · dish · seed) ---------- */
export function invCount(p, kind, key) {
  if (!p) return 0;
  if (kind === 'crop') return (p.garden && p.garden.crops && Number(p.garden.crops[key])) || 0;
  if (kind === 'fish') {
    const b = p.fishing && p.fishing.bag ? p.fishing.bag[key] : null;
    return b ? (Number(b.count) || 0) : 0;
  }
  if (kind === 'gift') return Number(p.gifts && p.gifts[key]) || 0;
  if (kind === 'dish') return Number(p.cooking && p.cooking.dishes && p.cooking.dishes[key]) || 0;
  if (kind === 'seed') return key === 'rare' ? (Number(p.rareSeeds) || 0) : 0;
  return 0;
}
export function invAdd(p, kind, key, n) {
  const q = Math.floor(Number(n) || 0);
  if (q <= 0) return;
  if (kind === 'crop') { if (ITEM_INFO[key]) addCrop(p, key, q); return; }
  if (kind === 'fish') {
    const sp = FISH_BY_ID[key]; if (!sp) return;
    const f = ensureFishing(p);
    const bag = f.bag[key] || (f.bag[key] = { count: 0, bestSize: 0 });
    bag.count = (Number(bag.count) || 0) + q;
    if (!(bag.bestSize > 0)) bag.bestSize = sp.size[0];
    return;
  }
  if (kind === 'gift') {
    if (!ALL_GIFT_ITEMS[key]) return;
    p.gifts = p.gifts || {};
    p.gifts[key] = (Number(p.gifts[key]) || 0) + q;
    return;
  }
  if (kind === 'dish') {
    if (!COOK_BY_ID[key]) return;
    ensureCooking(p);
    p.cooking.dishes[key] = (Number(p.cooking.dishes[key]) || 0) + q;
    return;
  }
  if (kind === 'seed' && key === 'rare') { p.rareSeeds = (Number(p.rareSeeds) || 0) + q; }
}
export function invTake(p, kind, key, n) {
  const q = Math.floor(Number(n) || 0);
  if (q <= 0 || invCount(p, kind, key) < q) return false;
  if (kind === 'crop') {
    const g = greenhouseOf(p);
    g.crops[key] = (g.crops[key] || 0) - q;
    if (g.crops[key] <= 0) delete g.crops[key];
  } else if (kind === 'fish') {
    const f = ensureFishing(p);
    f.bag[key].count -= q;
    if (f.bag[key].count <= 0) delete f.bag[key];
  } else if (kind === 'gift') {
    p.gifts = p.gifts || {};
    p.gifts[key] = (Number(p.gifts[key]) || 0) - q;
    if (p.gifts[key] <= 0) delete p.gifts[key];
  } else if (kind === 'dish') {
    p.cooking.dishes[key] = (Number(p.cooking.dishes[key]) || 0) - q;
    if (p.cooking.dishes[key] <= 0) delete p.cooking.dishes[key];
  } else if (kind === 'seed' && key === 'rare') {
    p.rareSeeds = (Number(p.rareSeeds) || 0) - q;
  }
  return true;
}
/** 아이템 메타(이름·이모지) 조회 — kind: crop|fish|gift|dish|seed */
export function itemMetaOf(kind, key) {
  if (kind === 'crop') { const i = ITEM_INFO[key]; return i ? { name: i.name, emoji: i.emoji } : null; }
  if (kind === 'fish') { const s = FISH_BY_ID[key]; return s ? { name: s.name, emoji: s.emoji } : null; }
  if (kind === 'gift') { const g = ALL_GIFT_ITEMS[key]; return g ? { name: g.name, emoji: g.emoji } : null; }
  if (kind === 'dish') { const r = COOK_BY_ID[key]; return r ? { name: r.name, emoji: r.emoji } : null; }
  if (kind === 'seed') return key === 'rare' ? { name: '희귀 씨앗', emoji: '🌰' } : null;
  return null;
}

/* ---------- 상태 ---------- */
export function freshCookingState() {
  return {
    dishes: {},          // { recipeId: count } 보관 중인 요리
    discovered: {},      // { recipeId: at } 처음 만든 시각(도감)
    cookedTotal: 0,
    buffs: [],           // 활성 버프 [{ id, type, pct, type2?, pct2?, until, at, recipeId, name, emoji, spotKind, spotTag, boosted }]
    harvestCharge: 0,    // harvest 버프 누적 게이지(0..99)
    serveDaily: { date: '', count: 0, byTarget: {} },
    treats: [],          // 내가 받은 대접 기록 [{ id, at, fromId, fromNick, recipeId, name, emoji, read }]
    npcServed: 0,
    servedTotal: 0
  };
}
export function ensureCooking(p) {
  if (!p.cooking || typeof p.cooking !== 'object' || Array.isArray(p.cooking)) p.cooking = freshCookingState();
  const c = p.cooking;
  if (!c.dishes || typeof c.dishes !== 'object' || Array.isArray(c.dishes)) c.dishes = {};
  for (const k of Object.keys(c.dishes)) {
    const n = Math.floor(Number(c.dishes[k]) || 0);
    if (!COOK_BY_ID[k] || n <= 0) delete c.dishes[k]; else c.dishes[k] = Math.min(999, n);
  }
  if (!c.discovered || typeof c.discovered !== 'object' || Array.isArray(c.discovered)) c.discovered = {};
  for (const k of Object.keys(c.discovered)) if (!COOK_BY_ID[k]) delete c.discovered[k];
  if (!Number.isFinite(c.cookedTotal) || c.cookedTotal < 0) c.cookedTotal = 0;
  if (!Array.isArray(c.buffs)) c.buffs = [];
  c.buffs = c.buffs.filter(b => b && BUFF_TYPES[b.type] && Number.isFinite(b.until) && b.until > 0);
  if (!Number.isFinite(c.harvestCharge) || c.harvestCharge < 0) c.harvestCharge = 0;
  c.harvestCharge = c.harvestCharge % 100;
  if (!c.serveDaily || typeof c.serveDaily !== 'object') c.serveDaily = { date: '', count: 0, byTarget: {} };
  if (typeof c.serveDaily.date !== 'string') c.serveDaily.date = '';
  if (!Number.isFinite(c.serveDaily.count) || c.serveDaily.count < 0) c.serveDaily.count = 0;
  if (!c.serveDaily.byTarget || typeof c.serveDaily.byTarget !== 'object') c.serveDaily.byTarget = {};
  if (!Array.isArray(c.treats)) c.treats = [];
  if (c.treats.length > 20) c.treats = c.treats.slice(-20);
  if (!Number.isFinite(c.npcServed) || c.npcServed < 0) c.npcServed = 0;
  if (!Number.isFinite(c.servedTotal) || c.servedTotal < 0) c.servedTotal = 0;
  return c;
}

/* ---------- 요리 판매 (보관함의 요리 → 코인) ----------
   등급별 기본 판매가 · 허브 요리사(+15%) · 황금 드래곤(+30%) 판매가 버프가 붙는다 */
export const COOK_SELL_BASE = { 1: 120, 2: 260, 3: 420, 4: 820 };
export function dishSellBase(recipeId) {
  const recipe = COOK_BY_ID[String(recipeId || '')];
  if (!recipe) return 0;
  return COOK_SELL_BASE[recipe.tier] || COOK_SELL_BASE[1];
}
/** 판매 1회 — 보관함 요리 1개를 팔아 코인을 받는다 (버프 반영 가격) */
export function sellDish(p, recipeId, now = Date.now()) {
  const recipe = COOK_BY_ID[String(recipeId || '')];
  if (!recipe) return { ok: false, code: 'no-dish', error: '알 수 없는 요리예요.' };
  const c = ensureCooking(p);
  if (!(c.dishes[recipeId] > 0)) return { ok: false, code: 'no-dish', error: `${recipe.emoji} ${recipe.name}이(가) 보관함에 없어요. 먼저 요리해 주세요!` };
  const base = dishSellBase(recipeId);
  const coins = dishSellPrice(p, base);
  c.dishes[recipeId] -= 1;
  if (c.dishes[recipeId] <= 0) delete c.dishes[recipeId];
  c.soldTotal = (c.soldTotal || 0) + 1;
  p.coins = (p.coins || 0) + coins;
  return { ok: true, recipe, base, coins, count: c.dishes[recipeId] || 0, dishes: { ...c.dishes }, soldTotal: c.soldTotal };
}

/* ---------- 버프 ---------- */
export function pruneBuffs(p, now = Date.now()) {
  const c = ensureCooking(p);
  const before = c.buffs.length;
  c.buffs = c.buffs.filter(b => b.until > now);
  return c.buffs.length !== before;
}
/** 활성 버프 집계: { type: { pct, until } } — 같은 종류는 가장 센 효과 하나 */
export function activeBuffMap(p, now = Date.now()) {
  const c = ensureCooking(p);
  const map = {};
  const put = (type, pct, until) => {
    if (!BUFF_TYPES[type] || !(pct > 0) || until <= now) return;
    if (!map[type] || pct > map[type].pct) map[type] = { pct, until };
  };
  for (const b of c.buffs) {
    if (b.until <= now) continue;
    put(b.type, b.pct, b.until);
    if (b.type2) put(b.type2, b.pct2 || 0, b.until);
  }
  return map;
}
export function buffPct(p, type, now = Date.now()) {
  if (!p || !p.cooking) return 0;
  return activeBuffMap(p, now)[type]?.pct || 0;
}
export function activeBuffsView(p, now = Date.now()) {
  const c = ensureCooking(p);
  return c.buffs.filter(b => b.until > now).map(b => ({
    id: b.id, type: b.type, name: BUFF_TYPES[b.type].name, emoji: BUFF_TYPES[b.type].emoji, color: BUFF_TYPES[b.type].color,
    pct: b.pct, type2: b.type2 || null, pct2: b.pct2 || 0,
    name2: b.type2 ? BUFF_TYPES[b.type2].name : null, emoji2: b.type2 ? BUFF_TYPES[b.type2].emoji : null,
    until: b.until, remainMs: Math.max(0, b.until - now), totalMs: b.totalMs || 0,
    recipeId: b.recipeId, recipeName: b.recipeName, recipeEmoji: b.emoji || '',
    spotKind: b.spotKind || null, spotTag: b.spotTag || '', boosted: !!b.boosted
  }));
}
/** 요리 효과 수치 → 실제 지속/효과 (소품 버프 반영) */
export function scaleBuff(recipe, spot, now = Date.now()) {
  const b = recipe.buff;
  const durMul = spot ? spot.durMul : 1;
  const pctAdd = spot ? spot.pctAdd : 0;
  const totalMs = Math.max(1000, Math.round(b.ms * 1000 * durMul * COOK_CONFIG.buffTimeScale));
  return {
    type: b.type, pct: b.pct + pctAdd, type2: b.type2 || null, pct2: b.pct2 ? b.pct2 + (pctAdd ? Math.round(pctAdd / 2) : 0) : 0,
    totalMs, durMul, pctAdd, until: now + totalMs,
    spotKind: spot ? spot.kind : null, spotTag: spot ? spot.tag : '', boosted: !!spot
  };
}

/* ---------- 요리하기 ---------- */
function needList(recipe) {
  const out = [];
  for (const [k, n] of Object.entries(recipe.need.crops || {})) out.push({ kind: 'crop', key: k, need: n, ...(itemMetaOf('crop', k) || { name: k, emoji: '🌿' }) });
  for (const [k, n] of Object.entries(recipe.need.fish || {})) out.push({ kind: 'fish', key: k, need: n, ...(itemMetaOf('fish', k) || { name: k, emoji: '🐟' }) });
  return out;
}
export function cookAvailability(p, recipeId) {
  const recipe = COOK_BY_ID[String(recipeId || '')];
  if (!recipe) return null;
  const list = needList(recipe).map(it => ({ ...it, have: invCount(p, it.kind, it.key), enough: invCount(p, it.kind, it.key) >= it.need }));
  return { recipe, needs: list, ok: list.every(i => i.enough) };
}
export function cookDish(p, recipeId, now = Date.now()) {
  const av = cookAvailability(p, recipeId);
  if (!av) return { ok: false, code: 'no-recipe', error: '알 수 없는 요리예요.' };
  if (!av.ok) {
    const miss = av.needs.filter(n => !n.enough).map(n => `${n.emoji} ${n.name} ${n.have}/${n.need}`);
    return { ok: false, code: 'no-ingredient', error: `재료가 부족해요: ${miss.join(', ')}`, missing: av.needs.filter(n => !n.enough) };
  }
  const c = ensureCooking(p);
  for (const it of av.needs) invTake(p, it.kind, it.key, it.need);
  c.dishes[recipeId] = (c.dishes[recipeId] || 0) + 1;
  const first = !c.discovered[recipeId];
  if (first) c.discovered[recipeId] = now;
  c.cookedTotal += 1;
  return {
    ok: true, recipe: av.recipe, first, count: c.dishes[recipeId], cookedTotal: c.cookedTotal,
    dishes: { ...c.dishes }
  };
}

/* ---------- 먹기 (버프) ---------- */
export function eatDish(p, recipeId, spot = null, now = Date.now()) {
  const recipe = COOK_BY_ID[String(recipeId || '')];
  if (!recipe) return { ok: false, code: 'no-dish', error: '알 수 없는 요리예요.' };
  const c = ensureCooking(p);
  if (!(c.dishes[recipeId] > 0)) return { ok: false, code: 'no-dish', error: `${recipe.emoji} ${recipe.name}이(가) 보관함에 없어요. 먼저 요리해 주세요!` };
  c.dishes[recipeId] -= 1;
  if (c.dishes[recipeId] <= 0) delete c.dishes[recipeId];
  pruneBuffs(p, now);
  const sc = scaleBuff(recipe, spot, now);
  /* 같은 주 효과(또는 보조 효과)를 가진 기존 버프는 새 버프로 교체 */
  c.buffs = c.buffs.filter(b => {
    if (b.type === sc.type || b.type2 === sc.type) return false;
    if (sc.type2 && (b.type === sc.type2 || b.type2 === sc.type2)) return false;
    return true;
  });
  const buff = {
    id: uid('bf'), type: sc.type, pct: sc.pct, type2: sc.type2 || undefined, pct2: sc.pct2 || 0,
    until: sc.until, at: now, totalMs: sc.totalMs, recipeId, recipeName: recipe.name, emoji: recipe.emoji,
    spotKind: sc.spotKind || undefined, spotTag: sc.spotTag || '', boosted: sc.boosted
  };
  c.buffs.push(buff);
  /* 최대 활성 수 제한 — 가장 먼저 끝나는 버프부터 정리 */
  while (c.buffs.length > COOK_CONFIG.maxActiveBuffs) {
    let idx = 0;
    for (let i = 1; i < c.buffs.length; i++) if (c.buffs[i].until < c.buffs[idx].until) idx = i;
    c.buffs.splice(idx, 1);
  }
  c.buffs.sort((a, b) => a.until - b.until);
  return {
    ok: true, recipe, buff: activeBuffsView(p, now).find(b => b.id === buff.id) || null,
    spot: spot ? { kind: spot.kind, label: spot.label, tag: spot.tag, durMul: spot.durMul, pctAdd: spot.pctAdd } : null,
    boosted: sc.boosted, dishes: { ...c.dishes }, activeBuffs: activeBuffsView(p, now)
  };
}

/* ---------- 다른 시스템 훅 ---------- */
/** 수확 시 호출 — harvest 버프가 있으면 게이지를 쌓고, 100 이상이면 +1 보너스 수확 (결정적) */
export function harvestBuffTick(p, now = Date.now()) {
  const pct = buffPct(p, 'harvest', now);
  if (!(pct > 0)) return { bonus: false, charge: ensureCooking(p).harvestCharge, pct: 0 };
  const c = ensureCooking(p);
  c.harvestCharge += pct;
  let bonus = false;
  if (c.harvestCharge >= 100) { c.harvestCharge -= 100; bonus = true; }
  return { bonus, charge: c.harvestCharge, pct };
}
/** 낚시 찌 던질 때 성공 구간 배율 */
export function fishZoneMul(p, now = Date.now()) {
  const pct = buffPct(p, 'fish', now);
  return pct > 0 ? Math.min(1.6, 1 + pct / 100) : 1;
}
/** 명성 획득 배율 (addRep 안에서 사용) */
export function repBuffMul(p, now = Date.now()) {
  const pct = buffPct(p, 'rep', now);
  return pct > 0 ? Math.min(2, 1 + pct / 100) : 1;
}
/** 시세 · 가판대 판매 코인 배율 */
export function marketBuffMul(p, now = Date.now()) {
  const pct = buffPct(p, 'market', now);
  return pct > 0 ? Math.min(1.6, 1 + pct / 100) : 1;
}

/* ---------- 주민 · 친구 대접 ---------- */
/** NPC 대접 시 호감도·반응 (실제 호감도 반영은 world.js/npc.js 래퍼가 한다) */
export function dishNpcServeInfo(templateId, recipeId) {
  const recipe = COOK_BY_ID[String(recipeId || '')];
  if (!recipe) return null;
  const tid = String(templateId || '');
  const favorites = NPC_DISH_FAV[tid] || [];
  const favorite = favorites.includes(recipeId);
  const base = 10 + recipe.tier * 2;
  const delta = favorite ? base + 10 : base;
  const lines = NPC_DISH_REACTIONS[tid] || DEFAULT_DISH_REACTION;
  const line = favorite ? lines[0] : lines[1];
  return { recipe, favorite, delta, line, base };
}
/** 같은 마을 친구에게 대접 — 내 보관함 요리를 친구 보관함으로 옮기고 반응 기록을 남긴다 */
export function serveDishFriend(p, target, recipeId, now = Date.now()) {
  const recipe = COOK_BY_ID[String(recipeId || '')];
  if (!recipe) return { ok: false, code: 'no-dish', error: '알 수 없는 요리예요.' };
  if (!target || !target.id || target.id === p.id) return { ok: false, code: 'self', error: '나 자신에게는 대접할 수 없어요.' };
  const c = ensureCooking(p);
  if (!(c.dishes[recipeId] > 0)) return { ok: false, code: 'no-dish', error: `${recipe.emoji} ${recipe.name}이(가) 보관함에 없어요.` };
  const ds = kstDate(new Date(now));
  if (c.serveDaily.date !== ds) c.serveDaily = { date: ds, count: 0, byTarget: {} };
  const left = COOK_CONFIG.serveFriendDailyLimit - c.serveDaily.count;
  if (left <= 0) return { ok: false, code: 'limit', error: `오늘 친구 대접은 ${COOK_CONFIG.serveFriendDailyLimit}번까지예요. 내일 또 대접해 주세요!` };
  const toCnt = c.serveDaily.byTarget[target.id] || 0;
  if (toCnt >= COOK_CONFIG.serveFriendSameTargetDaily) return { ok: false, code: 'limit-target', error: `같은 친구에게는 하루 ${COOK_CONFIG.serveFriendSameTargetDaily}번까지 대접할 수 있어요.` };
  c.dishes[recipeId] -= 1;
  if (c.dishes[recipeId] <= 0) delete c.dishes[recipeId];
  c.serveDaily.count += 1;
  c.serveDaily.byTarget[target.id] = toCnt + 1;
  c.servedTotal += 1;
  invAdd(target, 'dish', recipeId, 1);
  const tc = ensureCooking(target);
  const treat = { id: uid('tr'), at: now, fromId: p.id, fromNick: p.nick, recipeId, name: recipe.name, emoji: recipe.emoji, read: false };
  tc.treats.push(treat);
  if (tc.treats.length > 20) tc.treats.splice(0, tc.treats.length - 20);
  return {
    ok: true, recipe, treat, targetNick: target.nick,
    used: c.serveDaily.count, limit: COOK_CONFIG.serveFriendDailyLimit,
    sameTargetUsed: toCnt + 1, sameTargetLimit: COOK_CONFIG.serveFriendSameTargetDaily,
    targetCount: tc.dishes[recipeId] || 1
  };
}
/** 받은 대접 기록 읽음 처리 */
export function markTreatRead(p, now = Date.now()) {
  const c = ensureCooking(p);
  let n = 0;
  for (const t of c.treats) if (!t.read) { t.read = true; n += 1; }
  return n;
}

/* ---------- 뷰 · 메타 ---------- */
export function cookingView(p, now = Date.now()) {
  const c = ensureCooking(p);
  pruneBuffs(p, now);
  const active = activeBuffsView(p, now);
  const buffs = active.map(b => ({ ...b }));
  const discovers = Object.keys(c.discovered || {});
  return {
    dishes: { ...c.dishes }, discovered: discovers, discoveredCount: discovers.length, totalRecipes: COOK_RECIPES.length,
    cookedTotal: c.cookedTotal, soldTotal: c.soldTotal || 0,
    activeBuffs: buffs,
    buffs: buffs,
    harvestCharge: Math.floor(c.harvestCharge || 0),
    serveDaily: { date: c.serveDaily.date, count: c.serveDaily.count, limit: COOK_CONFIG.serveFriendDailyLimit, byTarget: { ...c.serveDaily.byTarget } },
    treats: c.treats.slice(-10).map(t => ({ ...t })),
    unreadTreats: c.treats.filter(t => !t.read).length,
    npcServed: c.npcServed, servedTotal: c.servedTotal
  };
}
export function cookingMeta() {
  return {
    categories: COOK_CATEGORY_ORDER.map(k => COOK_CATEGORIES[k]),
    tiers: Object.values(COOK_TIERS),
    buffTypes: BUFF_ORDER.map(k => ({ ...BUFF_TYPES[k], key: k })),
    recipes: COOK_RECIPES.map(r => ({
      ...r,
      sellBase: COOK_SELL_BASE[r.tier] || COOK_SELL_BASE[1],
      needs: needList(r)
    })),
    spotKinds: Object.values(SPOT_KINDS),
    npcFav: NPC_DISH_FAV,
    config: {
      maxActiveBuffs: COOK_CONFIG.maxActiveBuffs,
      serveFriendDailyLimit: COOK_CONFIG.serveFriendDailyLimit,
      serveFriendSameTargetDaily: COOK_CONFIG.serveFriendSameTargetDaily,
      spotRangeTiles: COOK_CONFIG.spotRangeTiles,
      free: true
    }
  };
}
/** 요리 목록 공개용(테스트/문서) */
export function recipeIdsByCategory(cat) { return COOK_RECIPES.filter(r => r.cat === cat).map(r => r.id); }
