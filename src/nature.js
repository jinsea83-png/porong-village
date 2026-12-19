/* 포롱 온실 마을 — 🦋 계절 생물 도감 (싱글 S3)
   - 시간대·날씨·계절·타일 종류(꽃밭 'f' / 풀밭 'g' / 물가)에 따라 나비·꿀벌·잠자리·반딧불이·부엉이·개구리·
     우산 달팽이·눈토끼·멧새·벚꽃벌 등 24종이 지도에 등장한다.
   - 다가가 탭하면 관찰 연출 후 도감 기록 + 보상(꽃씨 / 희귀 씨앗) 지급.
   등장 위치(클라이언트)는 환경·시드로 정하고, 관찰 보상·도감 기록은 서버가 검증해 지급한다. */
import { MAP_N, idxOf, inMap } from './terrain.js';
import { kstDate } from './dates.js';
import { exploreReward } from './job_buffs.js';

export const CREATURE_RARITIES = {
  common: { key: 'common', label: '흔함', emoji: '🍀', color: '#6d8b4e', seed: 2, rareSeeds: 0 },
  uncommon: { key: 'uncommon', label: '관찰', emoji: '🔍', color: '#3f86bd', seed: 3, rareSeeds: 0 },
  rare: { key: 'rare', label: '희귀', emoji: '✨', color: '#9b63d3', seed: 5, rareSeeds: 1 }
};

const PHASE_KO = { morning: '아침', day: '낮', sunset: '노을', night: '밤' };
const WEATHER_KO = { clear: '맑음', rain: '비', snow: '눈', blossom: '봄꽃', autumn: '가을단풍' };
const SEASON_KO = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울' };
const TILE_KO = { f: '꽃밭', g: '풀밭', water: '물가' };

/* habitat: 'f'(꽃밭) | 'g'(풀밭) | ['f','g'] | 'water'(물가 — 물 타일에 4방향으로 닿은 땅) */
export const CREATURE_SPECIES = [
  { id: 'butterfly', name: '나비', emoji: '🦋', rarity: 'common', habitat: ['f'], time: ['day'], weather: ['clear', 'blossom'], season: ['spring', 'summer'], desc: '꽃밭 위를 팔랑팔랑 나는 봄·여름의 친구' },
  { id: 'bee', name: '꿀벌', emoji: '🐝', rarity: 'common', habitat: ['f'], time: ['day'], weather: ['clear', 'blossom'], season: ['spring', 'summer'], desc: '꽃밭에서 꿀을 모으느라 바쁜 꿀벌' },
  { id: 'cherry_bee', name: '벚꽃벌', emoji: '🌸', rarity: 'common', habitat: ['f'], time: ['day'], weather: ['blossom'], season: ['spring'], desc: '봄꽃 흩날리는 날에만 보이는 분홍빛 꿀벌' },
  { id: 'dragonfly', name: '잠자리', emoji: '🪰', rarity: 'common', habitat: ['g'], time: ['day'], weather: ['clear', 'blossom'], season: ['summer', 'autumn'], desc: '풀밭 위를 잔잔히 활공하는 잠자리' },
  { id: 'firefly', name: '반딧불이', emoji: '✨', rarity: 'common', habitat: ['g'], time: ['night'], weather: ['clear', 'blossom', 'autumn'], season: ['summer'], desc: '여름 밤 풀밭에서 은은하게 반짝이는 불빛' },
  { id: 'owl', name: '부엉이', emoji: '🦉', rarity: 'uncommon', habitat: ['g'], time: ['night'], weather: null, season: null, desc: '밤 풀밭 나무 위에서 이글거리는 큰 눈' },
  { id: 'frog', name: '개구리', emoji: '🐸', rarity: 'common', habitat: 'water', time: ['day', 'night'], weather: ['rain', 'clear'], season: ['summer'], desc: '물가 풀숲에서 폴짝거리는 개구리' },
  { id: 'umbrella_snail', name: '우산 달팽이', emoji: '🐌', rarity: 'common', habitat: ['g', 'f'], time: null, weather: ['rain'], season: null, desc: '비 오는 날 풀밭을 천천히 산책하는 달팽이' },
  { id: 'snow_rabbit', name: '눈토끼', emoji: '🐇', rarity: 'uncommon', habitat: ['g'], time: ['morning', 'day'], weather: ['snow'], season: ['winter'], desc: '눈 내리는 겨울 풀밭의 하얀 토끼' },
  { id: 'bunting', name: '멧새', emoji: '🐦', rarity: 'common', habitat: ['g'], time: ['morning', 'day'], weather: ['snow', 'clear'], season: ['winter'], desc: '겨울 아침 풀밭에서 쪼르륵 노래하는 멧새' },
  { id: 'cicada', name: '매미', emoji: '🦗', rarity: 'common', habitat: ['g'], time: ['day'], weather: ['clear'], season: ['summer'], desc: '여름 한낮 풀밭에서 맴맴 울어 대는 매미' },
  { id: 'stag_beetle', name: '사슴벌레', emoji: '🪲', rarity: 'uncommon', habitat: ['g'], time: ['sunset', 'night'], weather: ['clear'], season: ['summer'], desc: '여름 저녁 풀밭을 느릿느릿 걷는 사슴벌레' },
  { id: 'ladybug', name: '무당벌레', emoji: '🐞', rarity: 'common', habitat: ['f', 'g'], time: ['day'], weather: ['clear'], season: ['spring', 'summer'], desc: '빨간 날개에 점이 콕콕 박힌 무당벌레' },
  { id: 'katydid', name: '여치', emoji: '🦗', rarity: 'common', habitat: ['g'], time: ['day'], weather: ['clear', 'autumn'], season: ['autumn'], desc: '가을 풀밭에서 긴 더듬이를 흔드는 여치' },
  { id: 'squirrel', name: '다람쥐', emoji: '🐿️', rarity: 'common', habitat: ['g'], time: ['morning'], weather: null, season: ['autumn'], desc: '가을 아침 도토리를 모으는 다람쥐' },
  { id: 'hedgehog', name: '고슴도치', emoji: '🦔', rarity: 'uncommon', habitat: ['g'], time: ['night'], weather: ['clear', 'autumn'], season: ['autumn'], desc: '가을 밤 풀숲을 바삭바삭 다니는 고슴도치' },
  { id: 'toad', name: '두꺼비', emoji: '🐸', rarity: 'common', habitat: ['g'], time: ['night'], weather: ['rain'], season: ['spring', 'summer'], desc: '비 오는 밤 풀밭에 나타나는 두꺼비' },
  { id: 'kingfisher', name: '물총새', emoji: '🐦', rarity: 'uncommon', habitat: 'water', time: ['day'], weather: ['clear'], season: ['summer'], desc: '여름 맑은 날 물가에 앉아 물고기를 노려보는 물총새' },
  { id: 'heron', name: '왜가리', emoji: '🕊️', rarity: 'uncommon', habitat: 'water', time: ['morning'], weather: null, season: null, desc: '아침 물가에 한 발로 서 있는 왜가리' },
  { id: 'swan', name: '백조', emoji: '🦢', rarity: 'uncommon', habitat: 'water', time: ['day'], weather: ['clear'], season: null, desc: '맑은 낮 물가를 우아하게 거니는 백조' },
  { id: 'moon_moth', name: '달빛나방', emoji: '🌙', rarity: 'uncommon', habitat: ['f', 'g'], time: ['night'], weather: ['clear', 'snow'], season: null, desc: '달빛 아래 은은하게 빛나는 나방' },
  { id: 'rainbow_butterfly', name: '무지개 나비', emoji: '🌈', rarity: 'rare', habitat: ['f'], time: ['morning'], weather: ['blossom'], season: ['spring'], desc: '봄꽃 아침에만 찾아오는 무지개빛 나비' },
  { id: 'golden_frog', name: '황금개구리', emoji: '🌟', rarity: 'rare', habitat: 'water', time: ['sunset'], weather: ['rain'], season: ['summer'], desc: '여름 비 오는 노을 물가의 황금 개구리' },
  { id: 'crystal_deer', name: '수정 사슴', emoji: '🦌', rarity: 'rare', habitat: ['g'], time: ['night'], weather: ['snow'], season: ['winter'], desc: '눈 내리는 겨울밤 풀밭에 나타나는 전설의 수정 사슴' }
];
export const CREATURE_BY_ID = Object.fromEntries(CREATURE_SPECIES.map(c => [c.id, c]));
export const CREATURE_ORDER = CREATURE_SPECIES.map(c => c.id);
export const CREATURE_TOTAL = CREATURE_SPECIES.length;   // 24

const VALID_PHASES = ['morning', 'day', 'sunset', 'night'];
const VALID_WEATHERS = ['clear', 'rain', 'snow', 'blossom', 'autumn'];
const VALID_SEASONS = ['spring', 'summer', 'autumn', 'winter'];
export const CREATURE_REPEAT_DAILY_CAP = 8;

function habitatText(c) {
  const h = c.habitat;
  if (h === 'water') return '물가';
  return (Array.isArray(h) ? h : [h]).map(k => TILE_KO[k] || k).join('/');
}
export function creatureConditionText(c) {
  const parts = [habitatText(c)];
  if (c.time) parts.push(c.time.map(t => PHASE_KO[t] || t).join('/'));
  if (c.weather) parts.push(c.weather.map(w => WEATHER_KO[w] || w).join('/'));
  if (c.season) parts.push(c.season.map(s => SEASON_KO[s] || s).join('/'));
  if (parts.length === 1) parts.push('아무 때');
  return parts.join(' · ');
}
export function creaturePublic(c) {
  const r = CREATURE_RARITIES[c.rarity];
  return {
    id: c.id, name: c.name, emoji: c.emoji, rarity: c.rarity, rarityLabel: r.label, rarityEmoji: r.emoji, rarityColor: r.color,
    habitat: c.habitat, habitatText: habitatText(c), time: c.time, weather: c.weather, season: c.season,
    conditionText: creatureConditionText(c), desc: c.desc,
    reward: { seeds: r.seed, rareSeeds: r.rareSeeds }, rewardText: `🌸+${r.seed}${r.rareSeeds ? ` 🌰+${r.rareSeeds}` : ''}`
  };
}

/* ---------- 상태 ---------- */
export function freshCreatureState() {
  return { seen: {}, dailyReward: { date: kstDate(), count: 0 }, totalObserved: 0 };
}
export function ensureCreatures(p) {
  if (!p.creatures || typeof p.creatures !== 'object') p.creatures = freshCreatureState();
  const c = p.creatures;
  if (!c.seen || typeof c.seen !== 'object' || Array.isArray(c.seen)) c.seen = {};
  for (const k of Object.keys(c.seen)) if (!CREATURE_BY_ID[k]) delete c.seen[k];
  const today = kstDate();
  if (!c.dailyReward || c.dailyReward.date !== today) c.dailyReward = { date: today, count: 0 };
  if (!Number.isFinite(c.totalObserved)) c.totalObserved = 0;
  return c;
}

export function creatureView(p) {
  const c = ensureCreatures(p);
  const seenIds = Object.keys(c.seen).filter(k => (c.seen[k]?.count || 0) > 0);
  return {
    seen: c.seen, speciesCount: seenIds.length, total: CREATURE_TOTAL,
    totalObserved: c.totalObserved,
    dailyRepeat: { date: c.dailyReward.date, count: c.dailyReward.count, cap: CREATURE_REPEAT_DAILY_CAP, remaining: Math.max(0, CREATURE_REPEAT_DAILY_CAP - c.dailyReward.count) }
  };
}

export function creatureMeta() {
  return {
    total: CREATURE_TOTAL,
    rarities: Object.values(CREATURE_RARITIES),
    repeatDailyCap: CREATURE_REPEAT_DAILY_CAP,
    species: CREATURE_SPECIES.map(creaturePublic)
  };
}

/* ---------- 조건 검증 ---------- */
function tileKindAt(map, x, y) {
  if (!inMap(x, y)) return null;
  if (map.tiles[idxOf(x, y)] === 'w') return 'w';
  if ((map.buildings || []).some(b => b.x === x && b.y === y)) return 'b';
  return map.tiles[idxOf(x, y)];
}
function adjacentToWater(map, x, y) {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (inMap(nx, ny) && map.tiles[idxOf(nx, ny)] === 'w') return true;
  }
  return false;
}

/** 생물이 지금 환경(시간대·날씨·계절)과 타일 종류에 어울리는지 */
export function creatureMatches(c, env) {
  const clean = {
    phase: VALID_PHASES.includes(env.phase) ? env.phase : 'day',
    weather: VALID_WEATHERS.includes(env.weather) ? env.weather : 'clear',
    season: VALID_SEASONS.includes(env.season) ? env.season : 'spring'
  };
  if (c.time && !c.time.includes(clean.phase)) return false;
  if (c.weather && !c.weather.includes(clean.weather)) return false;
  if (c.season && !c.season.includes(clean.season)) return false;
  return true;
}
export function creatureHabitatMatches(c, kind, isWaterAdjacent) {
  if (c.habitat === 'water') return isWaterAdjacent === true;
  const arr = Array.isArray(c.habitat) ? c.habitat : [c.habitat];
  return arr.includes(kind);
}

/** 관찰 처리 — 환경·타일·거리 검증 후 도감 기록 + 보상(첫 관찰: 꽃씨/희귀 씨앗 · 반복: 꽃씨 +1 하루 8회) */
export function creatureObserve(p, map, payload, pos, now = Date.now()) {
  const c = ensureCreatures(p);
  const sp = CREATURE_BY_ID[String(payload.speciesId || '')];
  if (!sp) return { ok: false, code: 'no-species', error: '알 수 없는 생물이에요.' };
  const x = Number(payload.x), y = Number(payload.y);
  if (!Number.isInteger(x) || !Number.isInteger(y) || !inMap(x, y)) return { ok: false, code: 'no-pos', error: '생물 자리를 찾을 수 없어요.' };
  const kind = tileKindAt(map, x, y);
  if (kind === 'w' || kind === 'b') return { ok: false, code: 'bad-tile', error: '거기엔 생물이 없어요.' };
  const nearWater = adjacentToWater(map, x, y);
  if (!creatureHabitatMatches(sp, kind, nearWater)) return { ok: false, code: 'bad-habitat', error: `${sp.name}이(가) 좋아하는 자리가 아니에요.` };
  const env = { phase: payload.phase, weather: payload.weather, season: payload.season };
  if (!creatureMatches(sp, env)) return { ok: false, code: 'bad-env', error: `지금 환경(시간대·날씨·계절)에서는 ${sp.name}을(를) 만날 수 없어요.` };
  if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.y)) {
    const d = Math.hypot(pos.x - (x + 0.5), pos.y - (y + 0.5));
    if (d > 3.2) return { ok: false, code: 'too-far', error: `${sp.name}에게 좀 더 다가가서 관찰해 보세요!` };
  } else {
    return { ok: false, code: 'no-pos', error: '위치를 확인할 수 없어요. 다시 시도해 주세요.' };
  }
  const prev = c.seen[sp.id];
  const first = !prev || !(prev.count > 0);
  const rec = c.seen[sp.id] || (c.seen[sp.id] = { count: 0, firstAt: now, lastAt: 0 });
  rec.count += 1;
  rec.lastAt = now;
  if (first) rec.firstAt = now;
  c.totalObserved = (c.totalObserved || 0) + 1;
  const R = CREATURE_RARITIES[sp.rarity];
  let seeds = 0, rareSeeds = 0, repeatCapped = false;
  if (first) {
    seeds = R.seed; rareSeeds = R.rareSeeds;
  } else if (c.dailyReward.count < CREATURE_REPEAT_DAILY_CAP) {
    seeds = 1; c.dailyReward.count += 1;
  } else {
    repeatCapped = true;
  }
  /* 탐험 보상 버프(탐험가 +15% · 별빛 기사 +25%): 꽃씨·희귀 씨앗 */
  if (seeds) seeds = exploreReward(p, seeds);
  if (rareSeeds) rareSeeds = exploreReward(p, rareSeeds);
  if (seeds) { p.mats = p.mats || {}; p.mats.seed = (p.mats.seed || 0) + seeds; }
  if (rareSeeds) p.rareSeeds = (p.rareSeeds || 0) + rareSeeds;
  return {
    ok: true, species: creaturePublic(sp), first, isNew: first, seeds, rareSeeds, repeatCapped,
    rewardText: `${seeds ? `🌸+${seeds}` : ''}${rareSeeds ? ` 🌰+${rareSeeds}` : ''}`.trim(),
    record: rec, speciesCount: Object.keys(c.seen).filter(k => (c.seen[k]?.count || 0) > 0).length, total: CREATURE_TOTAL,
    dailyRepeat: { count: c.dailyReward.count, cap: CREATURE_REPEAT_DAILY_CAP }
  };
}
