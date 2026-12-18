/* 포롱 온실 마을 — 온실 화단 · 희귀 교배 연구소 · NPC 최애 선물 제작 · 희귀 작물 도감
   (정의 + 순수 계산. 위치 검증·이벤트 발행은 world.js 의 plantCrop/tendCrop/harvestCrop/breedCrops/craftGift 가 맡는다)
   - 화단 6칸: 기본 작물 4종(바질·딸기·라벤더·황금사과묘목)을 키워 수확 → 보유 작물(garden.crops)이 쌓인다
   - 교배소: 보유 작물 2개(기본 + 희귀)를 조합해 희귀 품종 8종을 교배 (첫 교배는 반드시 성공!)
   - 선물 제작: 희귀 작물로 NPC 최애 선물 4종을 만들어 주민에게 선물 (+18~25 호감도)
   - 도감: 발견한 희귀 품종 / ??? 미발견 칸 + 간단한 교배 힌트 */
import { CRAFT_GIFT_ITEMS, NPC_TEMPLATES, templateOf } from './npc.js';

export const CROP_ORDER = ['basil', 'strawberry', 'lavender', 'goldapple'];

export const CROPS = {
  basil: { key: 'basil', name: '바질', emoji: '🌿', seed: 2, coins: 60, growMs: 60000, reward: { coins: 80, mats: { seed: 2 } } },
  strawberry: { key: 'strawberry', name: '딸기', emoji: '🍓', seed: 3, coins: 90, growMs: 150000, reward: { coins: 130, mats: { seed: 3 } } },
  lavender: { key: 'lavender', name: '라벤더', emoji: '💜', seed: 4, coins: 140, growMs: 240000, reward: { coins: 200, mats: { seed: 4 } } },
  goldapple: { key: 'goldapple', name: '황금사과묘목', emoji: '🍏', seed: 6, coins: 260, growMs: 360000, reward: { coins: 380, mats: { wood: 6, stone: 4 } } }
};

export const GARDEN_PLOTS = 6;
export const MAX_WATERS = 2;
/* 테스트에서 성장 시간을 줄일 수 있다 (기본 1 = 실제 시간) */
export const CROP_GROW_SCALE = Math.max(0.005, Math.min(1, Number(process.env.CROP_GROW_SCALE || 1)));

/* 새 플레이어(또는 구 상태 이전한 플레이어)가 바로 교배를 맛볼 수 있는 입문 작물 */
export const STARTER_CROPS = { basil: 2, strawberry: 2, lavender: 1, goldapple: 0 };

export const RARITIES = {
  R: { key: 'R', label: '레어', emoji: '⭐', order: 1 },
  SR: { key: 'SR', label: '슈퍼레어', emoji: '🌟', order: 2 },
  UR: { key: 'UR', label: '전설', emoji: '👑', order: 3 }
};

/* 희귀 품종 8종 — recipe 는 순서 없이 두 작물 조합. chance 는 % 성공 확률 */
export const RARE_BREEDS = [
  { key: 'dewberry', name: '이슬딸기', emoji: '🍓', sprite: 'gh_dewberry', rarity: 'R',
    recipe: ['strawberry', 'basil'], chance: 90, desc: '아침 이슬을 머금은 달콤한 딸기' },
  { key: 'moonlav', name: '달빛 라벤더', emoji: '🌙', sprite: 'gh_moonlav', rarity: 'R',
    recipe: ['lavender', 'basil'], chance: 90, desc: '은은한 달빛 향이 감도는 라벤더' },
  { key: 'sunsetbloom', name: '노을꽃', emoji: '🌺', sprite: 'gh_sunsetbloom', rarity: 'R',
    recipe: ['strawberry', 'lavender'], chance: 85, desc: '노을빛으로 물든 다정한 꽃' },
  { key: 'starmint', name: '별빛 민트', emoji: '✨', sprite: 'gh_starmint', rarity: 'R',
    recipe: ['basil', 'goldapple'], chance: 85, desc: '반짝이는 향이 피어오르는 민트' },
  { key: 'goldberry', name: '황금딸기', emoji: '🏅', sprite: 'gh_goldberry', rarity: 'SR',
    recipe: ['strawberry', 'goldapple'], chance: 75, desc: '금빛으로 반짝이는 고급 딸기' },
  { key: 'glasslav', name: '유리 라벤더', emoji: '🔮', sprite: 'gh_glasslav', rarity: 'SR',
    recipe: ['lavender', 'goldapple'], chance: 75, desc: '유리처럼 투명한 보랏빛 꽃' },
  { key: 'rubyberry', name: '루비 베리', emoji: '❤️', sprite: 'gh_rubyberry', rarity: 'SR',
    recipe: ['strawberry', 'strawberry'], chance: 70, desc: '쌍둥이 딸기가 맺은 루비 열매' },
  { key: 'rainbowcrown', name: '무지개 왕관', emoji: '👑', sprite: 'gh_rainbowcrown', rarity: 'UR',
    recipe: ['dewberry', 'moonlav'], chance: 65, desc: '일곱 빛깔로 빛나는 온실의 보석' }
];

export const RARE_BY_KEY = Object.fromEntries(RARE_BREEDS.map(b => [b.key, b]));

/* NPC 최애 선물 제작 레시피 4종 — 결과물 정보(이름·이모지)는 npc.js 의 CRAFT_GIFT_ITEMS */
export const CRAFT_RECIPES = [
  { id: 'dewberry_jam', sprite: 'gh_gift_jam', recipe: { dewberry: 1, strawberry: 1 } },
  { id: 'moontea', sprite: 'gh_gift_moontea', recipe: { moonlav: 1, starmint: 1 } },
  { id: 'goldberry_tart', sprite: 'gh_gift_tart', recipe: { goldberry: 1, glasslav: 1 } },
  { id: 'rainbow_wreath', sprite: 'gh_gift_wreath', recipe: { rainbowcrown: 1, sunsetbloom: 1 } }
];

/* 교배·선물 제작에 쓰이는 모든 작물(기본 4 + 희귀 8) 메타 */
export const ITEM_INFO = {};
for (const k of CROP_ORDER) {
  ITEM_INFO[k] = { key: k, name: CROPS[k].name, emoji: CROPS[k].emoji, kind: 'crop', rarity: null, sprite: null };
}
for (const b of RARE_BREEDS) {
  ITEM_INFO[b.key] = { key: b.key, name: b.name, emoji: b.emoji, kind: 'rare', rarity: b.rarity, sprite: b.sprite };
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

/** 플레이어의 온실 상태(화단·보유 작물·도감)를 보장한다 */
export function greenhouseOf(p) {
  if (!p.garden || typeof p.garden !== 'object') p.garden = {};
  const g = p.garden;
  if (!Array.isArray(g.plots) || g.plots.length !== GARDEN_PLOTS) g.plots = new Array(GARDEN_PLOTS).fill(null);
  if (!g.crops || typeof g.crops !== 'object' || Array.isArray(g.crops)) g.crops = { ...STARTER_CROPS };
  if (!Array.isArray(g.discovered)) g.discovered = [];
  if (!Number.isFinite(g.breedCount)) g.breedCount = 0;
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

/** 이번 교배의 실제 성공 확률 — 생애 첫 교배는 반드시 성공(100%) */
export function breedChance(p, breed) {
  const g = greenhouseOf(p);
  return (g.breedCount || 0) === 0 ? 100 : breed.chance;
}

function breedView(p, b) {
  const g = greenhouseOf(p);
  const rarity = RARITIES[b.rarity] || RARITIES.R;
  return {
    key: b.key, name: b.name, emoji: b.emoji, sprite: b.sprite, desc: b.desc,
    rarity: b.rarity, rarityLabel: rarity.label, rarityEmoji: rarity.emoji,
    recipe: b.recipe.slice(),
    recipeNames: b.recipe.map(k => ITEM_INFO[k].name),
    recipeIcons: b.recipe.map(k => ITEM_INFO[k].emoji),
    hint: b.recipe.map(k => ITEM_INFO[k].name).join(' + '),
    chance: b.chance,
    effectiveChance: breedChance(p, b),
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
  /* 이 마을에 지금 살고 있는 주민 중 이 선물을 최애로 여기는 주민 */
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

/** 온실 화면 전체 뷰 — 화단 6칸 + 보유 작물 + 희귀 도감 + 교배/제작 정보 */
export function gardenView(p, now = Date.now()) {
  const g = greenhouseOf(p);
  const crops = {};
  for (const k of ITEM_ORDER) crops[k] = g.crops[k] || 0;
  const rarityOf = c => c.reward;
  const plots = g.plots.map((pl, i) => {
    if (!pl) return { i, crop: null };
    const c = CROPS[pl.crop] || CROPS.basil;
    const total = Math.max(1, pl.growMs);
    const left = Math.max(0, pl.endAt - now);
    return {
      i, crop: c.key, name: c.name, emoji: c.emoji,
      progress: +clamp01((total - left) / total).toFixed(3),
      ready: left <= 0,
      leftMs: left,
      waters: pl.waters || 0,
      maxWaters: MAX_WATERS,
      seed: c.seed,
      plantCoins: c.coins,
      rewardText: (() => {
        const r = rarityOf(c);
        const parts = [];
        if (r.coins) parts.push(`🪙${r.coins}`);
        for (const [k, v] of Object.entries(r.mats || {})) parts.push(`${k === 'wood' ? '🪵' : k === 'seed' ? '🌸' : '🪨'}${v}`);
        return parts.join(' ');
      })(),
      bonusYield: (pl.waters || 0) >= MAX_WATERS
    };
  });
  return {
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
      recipeNames: b.recipe.map(k => ITEM_INFO[k].name), chance: b.chance, desc: b.desc
    })),
    craftRecipes: CRAFT_RECIPES.map(r => ({
      ...CRAFT_GIFT_ITEMS[r.id], id: r.id, sprite: r.sprite,
      recipe: Object.entries(r.recipe).map(([k, need]) => ({ key: k, name: ITEM_INFO[k].name, emoji: ITEM_INFO[k].emoji, need }))
    })),
    rareCount: RARE_BREEDS.length,
    craftCount: CRAFT_RECIPES.length
  };
}
