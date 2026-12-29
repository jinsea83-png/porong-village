/* 포롱 온실 마을 — 게임 상태/규칙 (서버 권위)
   방(방 코드) · 자유 프로필(닉네임·외형·선택 관계) · 마을 지형 · 재화 · 테라포밍 · 소식꾼 파견 · 채팅 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  MAP_N, MAP_TILES, MAP_VERSION, BLOCK, blockCount, blockTiles, blockProtected,
  PRESETS, PRESET_ORDER, OPS, MAT_INFO, generateVillage, genFarm, waterRatio, countWater, idxOf, inMap, GH, hash2,
  V3_LOTS, isV3CourtTile
} from './terrain.js';
import { checkChat, translate, LANGS } from './filter.js';
import * as jobBuffs from './job_buffs.js';
import { kstDate, kstWeekKey, kstMinutes } from './dates.js';
import {
  GIFT_ITEMS, GIFT_ORDER, CRAFT_GIFT_ITEMS, CRAFT_GIFT_ORDER, ALL_GIFT_ITEMS, NPC_TEMPLATES, TIERS, PARTY_COST, PARTY_BOOST,
  AFFINITY_MIN, AFFINITY_MAX, FRIEND_AT, MOVE_OUT_AT, DAILY_TALK_CAP, DAILY_CAP_MSG, LETTER_REWARD_AT,
  ensureNpcState, npcPublicList, townhallView, talkToNpc, chooseNpcReply, giveNpcGift,
  claimNpcGift, hostParty, tickNpcs, advanceNpcDays, visitTalkToNpc, visitChooseNpcReply,
  lettersView, maybeAwardLetter, addNews
} from './npc.js';
import {
  CROPS, CROP_ORDER, GARDEN_PLOTS, MAX_WATERS, CROP_GROW_SCALE, STARTER_CROPS,
  RARE_BREEDS, RARE_BY_KEY, RARITIES, CRAFT_RECIPES, ITEM_INFO, ITEM_ORDER,
  GH_LEVELS, GH_PRESETS, GH_PRESET_ORDER, GREENHOUSE_MAX_LEVEL, slotsForLevel, RARE_PLANTS, RARE_PLANT_ORDER,
  PRESET_BONUS_PCT, AURA_BONUS_PCT, plantInfoOf, auraMatches, speedUpCostMs,
  greenhouseOf, addCrop, addGreenhouseXp, GH_XP_GAIN, findBreed, breedChance, gardenView, greenhouseMeta, farmGrowMs, farmRegrowMs
} from './greenhouse.js';
import { requestsOf, requestsView, deliverRequest, claimRequest, requestsMeta, REQUESTS_PER_DAY } from './requests.js';
import {
  COOP, ensureCoopState, freshCoopState, ensureTutorial, tutorialView, guestbookView, coopView,
  TUTORIAL_STEPS, TUTORIAL_REWARD, TUTORIAL_REWARD_TEXT
} from './coop.js';
import {
  FISH_SPECIES, FISH_BY_ID, FISH_ORDER, FISH_TOTAL, FISH_RARITIES, RARITY_ORDER, ROD_LEVELS, ROD_MAX, ROD_COST, rodCostFor,
  ensureFishing, freshFishingState, fishingView, fishingMeta, rodBuy, fishCastStart, fishReelResolve, fishSell, fishTakeFromBag,
  waterKindAt, fishPublic
} from './fishing.js';
import {
  CREATURE_SPECIES, CREATURE_BY_ID, CREATURE_ORDER, CREATURE_TOTAL, CREATURE_RARITIES, CREATURE_REPEAT_DAILY_CAP,
  ensureCreatures, freshCreatureState, creatureView, creatureMeta, creatureObserve, creaturePublic
} from './nature.js';
import {
  REP_LEVELS, REP_MAX_LEVEL, REP_POINTS, DECOR_ITEMS, DECOR_BY_ID, DECOR_ORDER, DECOR_LIMIT,
  ensureRep, freshRepState, addRep, levelUpText, repView, decorView, reputationMeta,
  decorPlace, decorMove, decorRemove, decorRotate, decorToggleActive, dropDecorOnTiles, unlockedItems, unlocksForLevel, levelInfo
} from './reputation.js';
import {
  LANDMARKS, LANDMARK_ORDER, LANDMARK_SITE, LANDMARKS as LM_DEFS, LANDMARK_GOAL, LANDMARK_BUNDLES, LANDMARK_BUNDLE_ORDER,
  ensureLandmark, freshLandmarkState, landmarkView, landmarkMeta, landmarkStart, landmarkContribute, landmarkStage, landmarkRewardFor
} from './landmark.js';
import {
  MURAL_W, MURAL_H, MURAL_CELLS, MURAL_PALETTE, MURAL_THEMES, MURAL_SITE, MURAL_COLOR_CHARS,
  ensureMural, freshMuralState, muralView, muralMeta, muralApplyPaint, muralSaveSnapshot, themeForDate
} from './mural.js';
import {
  BEAT, BEAT_LANES, BEAT_GRADES, BEAT_SCORE, BEAT_PASS, ensureBeatState, freshBeatWeek, beatView, beatMeta, beatStart, beatHit, beatTick, beatFinalize, buildBeatChart
} from './beat.js';
import { giveNpcFishGift, templateOf, giveNpcDishGift } from './npc.js';
/* Phase 11 — 🍳 요리·찻집 · 🛍️ 주간 플리마켓 · ✉️ 마을 우체국·타임캡슐 (독립 모듈) */
import {
  COOK_CONFIG, COOK_RECIPES, COOK_BY_ID, COOK_CATEGORIES, COOK_CATEGORY_ORDER, COOK_TIERS, BUFF_TYPES, BUFF_ORDER, SPOT_KINDS, SPOT_RULES,
  ensureCooking, cookingView, cookingMeta, cookDish, eatDish, findNearbySpot, harvestBuffTick, fishZoneMul, marketBuffMul,
  dishNpcServeInfo, serveDishFriend, markTreatRead, activeBuffsView, buffPct, sellDish
} from './cooking.js';
import {
  FLEA, BARTER_ITEMS, BARTER_BY_ID, fleaMeta, fleaView, fleaStatus, fleaTick, fleaCheer, fleaManualStart,
  barterList as fleaList, barterUnlist as fleaUnlist, barterExchange as fleaExchange,
  barterView, fleaPublicView, fleaDailyView, ensureFlea, FLEA_NPC_LINES, FLEA_CHEER_LINES
} from './flea.js';
import {
  POST, postMeta, postView, postSummary, postDailyView, sendLetter, readLetter, claimGift as postClaimGift, deleteLetter, capsuleList, capsulePublic,
  buryCapsule, addCapsuleNote, openCapsule, capsuleReadyCount, capsuleLeftText, ensurePost
} from './postoffice.js';
import {
  MARKET, MARKET_KIND_KO, MARKET_ITEMS, MARKET_BY_ID, MARKET_KEYS, dailyTrend, marketPrice, marketView, marketMeta,
  freshMarketState, ensureMarket, marketDailyView, inventoryOf, marketSell, stallList, stallUnlist, stallBuy, stallView
} from './market.js';
import {
  FESTIVAL, festivalStatus, festivalStart, festivalMeta, ensureFestival, freshFestivalState, isWeekendEvening, kstClock
} from './festival.js';
import {
  PETS, PET_ORDER, petView, petsMeta, ensurePets, freshPetState, equippedPetOf, buyPet, equipPet
} from './pets.js';
export { CROPS, CROP_ORDER, GARDEN_PLOTS, RARE_BREEDS, RARE_BY_KEY, RARITIES, CRAFT_RECIPES, ITEM_INFO, ITEM_ORDER, greenhouseMeta, gardenView, findBreed, breedChance };
export { kstDate, kstWeekKey, kstMinutes };
export { GH_LEVELS, GH_PRESETS, GH_PRESET_ORDER, GREENHOUSE_MAX_LEVEL, RARE_PLANTS, slotsForLevel, plantInfoOf, speedUpCostMs, addGreenhouseXp, GH_XP_GAIN };
export { requestsOf, requestsView, requestsMeta, REQUESTS_PER_DAY, lettersView, maybeAwardLetter, DAILY_TALK_CAP, DAILY_CAP_MSG, LETTER_REWARD_AT };
export { COOP, TUTORIAL_STEPS, TUTORIAL_REWARD, TUTORIAL_REWARD_TEXT };
export { tutorialView, guestbookView, coopView };
export {
  FISH_SPECIES, FISH_BY_ID, FISH_ORDER, FISH_TOTAL, FISH_RARITIES, ROD_LEVELS, ROD_MAX, ROD_COST, rodCostFor, fishingView, fishingMeta,
  CREATURE_SPECIES, CREATURE_BY_ID, CREATURE_ORDER, CREATURE_TOTAL, CREATURE_RARITIES, CREATURE_REPEAT_DAILY_CAP, creatureView, creatureMeta,
  REP_LEVELS, REP_MAX_LEVEL, REP_POINTS, DECOR_ITEMS, DECOR_BY_ID, DECOR_ORDER, DECOR_LIMIT, addRep, repView, decorView, reputationMeta,
  LANDMARKS, LANDMARK_ORDER, LANDMARK_SITE, LANDMARK_GOAL, LANDMARK_BUNDLES, LANDMARK_BUNDLE_ORDER, landmarkView, landmarkMeta, landmarkStage,
  MURAL_W, MURAL_H, MURAL_CELLS, MURAL_PALETTE, MURAL_THEMES, MURAL_SITE, muralView, muralMeta, themeForDate,
  BEAT, BEAT_LANES, BEAT_GRADES, BEAT_SCORE, BEAT_PASS, beatView, beatMeta, beatFinalize, buildBeatChart,
  fishPublic, creaturePublic, levelInfo, unlocksForLevel
};
export {
  MARKET, MARKET_KIND_KO, MARKET_ITEMS, MARKET_BY_ID, MARKET_KEYS, dailyTrend, marketPrice, marketView, marketMeta, marketDailyView, stallView,
  FESTIVAL, festivalStatus, festivalMeta, isWeekendEvening, kstClock,
  PETS, PET_ORDER, petView, petsMeta, equippedPetOf
};

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = process.env.DATA_FILE || path.join(DATA_DIR, 'state.json');

export const CONFIG = {
  defaultRoom: 'PORONG-HOME',
  maxPlayers: 8,
  harvestCooldownMs: Number(process.env.HARVEST_COOLDOWN_SEC || 90) * 1000,
  nodeRespawnMs: Number(process.env.NODE_RESPAWN_SEC || 30) * 1000,
  treeCooldownMs: Number(process.env.TREE_COOLDOWN_SEC || 30) * 1000,
  dispatchArriveMs: Number(process.env.DISPATCH_ARRIVE_SEC || 6) * 1000,
  dispatchDurationMs: Number(process.env.DISPATCH_DURATION_SEC || 180) * 1000,
  dispatchCost: 30,
  dailyCoinExchange: 200,
  dailyDispatchMat: 60,
  dailyDispatchCoin: 75,
  gemPerCoin: 100,
  matPriceCoins: 60,
  matPerPurchase: 30,
  /* 호감도 +50 이상 이웃이 먼저 말 걸고 선물을 보내는 주기 (기본 2분, 테스트에서 단축) */
  npcProactiveMs: Number(process.env.NPC_PROACTIVE_SEC || 120) * 1000,
  /* E2E 테스트용 날짜 넘기기 훅 (NPC_TEST_HOOKS=1 일 때만 허용) */
  npcTestHooks: process.env.NPC_TEST_HOOKS === '1'
};

/* 캐릭터 외형(스타일) — 누구나 자유롭게 고르는 스프라이트. 가족 역할과 무관하다. */
const STYLE_ORDER = ['gardener', 'florist', 'traveler', 'leaf', 'slime', 'mushroom', 'fox', 'rabbit', 'cat', 'squirrel', 'bear', 'cactus', 'duck', 'frog'];
/* 5% 히든 레어 외형 — #styleGrid 에서 직접 고를 수 없고, 로비 🎲 랜덤 뽑기에서만 5% 확률로 등장한다. */
const RARE_STYLE_ORDER = ['starlight_knight', 'moon_fairy', 'golden_dragon'];
const RARE_STYLE_INFO = {
  starlight_knight: { key: 'starlight_knight', label: '별빛 기사', emoji: '✨', sprite: 'rare_starlight_knight', rare: true },
  moon_fairy: { key: 'moon_fairy', label: '달빛 요정', emoji: '🌙', sprite: 'rare_moon_fairy', rare: true },
  golden_dragon: { key: 'golden_dragon', label: '황금 드래곤', emoji: '👑', sprite: 'rare_golden_dragon', rare: true }
};
const STYLE_INFO = {
  gardener: { key: 'gardener', label: '정원사', emoji: '🌿', sprite: 'char_gardener' },
  florist: { key: 'florist', label: '꽃지기', emoji: '🌸', sprite: 'char_florist' },
  traveler: { key: 'traveler', label: '나그네', emoji: '🧢', sprite: 'char_traveler' },
  leaf: { key: 'leaf', label: '잎새', emoji: '🍃', sprite: 'char_leaf' },
  slime: { key: 'slime', label: '새싹 슬라임', emoji: '💚', sprite: 'char_slime' },
  mushroom: { key: 'mushroom', label: '버섯 요정', emoji: '🍄', sprite: 'char_mushroom' },
  fox: { key: 'fox', label: '아기 여우', emoji: '🦊', sprite: 'char_fox' },
  rabbit: { key: 'rabbit', label: '아기 토끼', emoji: '🐰', sprite: 'char_rabbit' },
  cat: { key: 'cat', label: '아기 고양이', emoji: '🐱', sprite: 'char_cat' },
  squirrel: { key: 'squirrel', label: '다람쥐', emoji: '🐿️', sprite: 'char_squirrel' },
  bear: { key: 'bear', label: '아기 곰', emoji: '🐻', sprite: 'char_bear' },
  cactus: { key: 'cactus', label: '선인장 요정', emoji: '🌵', sprite: 'char_cactus' },
  duck: { key: 'duck', label: '아기 오리', emoji: '🦆', sprite: 'char_duck' },
  frog: { key: 'frog', label: '개구리', emoji: '🐸', sprite: 'char_frog' },
  ...RARE_STYLE_INFO
};

/* 관계 태그 설정은 없앴다 — 방 코드·닉네임·캐릭터 외형만 고른다. */
const NICK_SUGGESTIONS = ['포롱이', '민들레', '해바라기', '구름', '이슬', '단풍', '별빛', '바람'];
/* 랜덤 직업/칭호 — 마을에서 어울리는 다정한 직업들 (가족 역할 아님) */
const JOB_POOL = ['정원사', '꽃지기', '나무꾼', '연금술사', '탐험가', '온실 관리인', '새싹 돌보미', '별빛 채집가', '씨앗 상인', '허브 요리사', '물길지기', '바람 손님'];
const DEFAULT_NICK = '포롱이';

export { STYLE_INFO, STYLE_ORDER, RARE_STYLE_INFO, RARE_STYLE_ORDER, NICK_SUGGESTIONS, JOB_POOL, PRESETS, PRESET_ORDER, OPS, MAT_INFO, LANGS };

/* ---------- 날짜(한국 시간) — dates.js 에서 공유 ---------- */

/* ---------- 상태 저장 ---------- */
let STATE = null;
let saveTimer = null;

function emptyState() {
  return { v: 2, createdAt: new Date().toISOString(), rooms: {}, accounts: {}, reports: [] };
}

export function loadState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DATA_FILE)) {
      STATE = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (!STATE.rooms) STATE = emptyState();
      migrateState(STATE);
    } else {
      STATE = emptyState();
    }
  } catch (e) {
    console.error('[porong] state load failed:', e.message);
    STATE = emptyState();
  }
  ensureRoom(CONFIG.defaultRoom, '포롱 온실 마을');
  return STATE;
}

export function saveNow() {
  if (!STATE) return;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(STATE));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    console.error('[porong] state save failed:', e.message);
  }
}

export function saveSoon() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; saveNow(); }, 600);
}

export const getState = () => STATE;

function ensureRoom(code, name) {
  const c = String(code || CONFIG.defaultRoom).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20) || CONFIG.defaultRoom;
  if (!STATE.rooms[c]) {
    STATE.rooms[c] = {
      code: c,
      name: name || (c === CONFIG.defaultRoom ? '포롱 온실 마을' : `${c} 마을`),
      createdAt: new Date().toISOString(),
      players: {},
      chats: [],
      respawns: []
    };
    saveSoon();
  }
  return STATE.rooms[c];
}
export const getRoom = code => STATE.rooms[String(code || '').toUpperCase()] || null;

/* ---------- 친구 코드 (친구코드 → 마을/방) ---------- */
const FRIEND_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** 'prg-ab3d' / 'AB3D' → 'PRG-AB3D' */
export function normalizeFriendCode(code) {
  const raw = String(code == null ? '' : code).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = raw.startsWith('PRG') ? raw.slice(3) : raw;
  return body ? `PRG-${body.slice(0, 4)}` : '';
}
export function findPlayerByFriendCode(code) {
  const norm = normalizeFriendCode(code);
  if (!norm || !STATE) return null;
  for (const r of Object.values(STATE.rooms || {})) {
    for (const p of Object.values(r.players || {})) {
      if (p.friendCode === norm) return { room: r, player: p };
    }
  }
  return null;
}
function newFriendCode() {
  for (let i = 0; i < 200; i++) {
    let s = '';
    for (let k = 0; k < 4; k++) s += FRIEND_ALPHABET[crypto.randomInt(0, FRIEND_ALPHABET.length)];
    const code = `PRG-${s}`;
    if (!findPlayerByFriendCode(code)) return code;
  }
  return `PRG-${String(Date.now()).slice(-4)}`;
}

/* 개인 고유 마을 코드 — 신규 유저가 이름·캐릭터만 정하고 입장하면 자기만의 마을이 만들어진다 */
function newVillageCode() {
  for (let i = 0; i < 300; i++) {
    let s = '';
    for (let k = 0; k < 6; k++) s += FRIEND_ALPHABET[crypto.randomInt(0, FRIEND_ALPHABET.length)];
    const code = `V-${s}`;
    if (!STATE.rooms[code]) return code;
  }
  return `V-${String(Date.now()).slice(-6)}`;
}

/* ---------- 신규 기능(Phase 9) 상태 초기화 ---------- */
function ensureFeatureState(p) {
  ensureFishing(p);
  ensureCreatures(p);
  ensureRep(p);
  ensureLandmark(p);
  ensureMural(p);
  ensureBeatState(p);
  ensureMarket(p);
  ensureFestival(p);
  ensurePets(p);
  ensureCooking(p);
  ensureFlea(p);
  ensurePost(p);
  if (!Array.isArray(p.souvenirs)) p.souvenirs = [];
  if (typeof p.title !== 'string') p.title = '';
  return p;
}
/** 예전 저장 파일에도 새 기능 상태를 붙인다 */
export function migrateFeatureState(p) { return ensureFeatureState(p); }

/* ---------- 플레이어 ---------- */
function newSeed() {
  return crypto.randomInt(1, 2 ** 31 - 1);
}

/** 예전 상태 파일(역할 기반 p_dad/p_mom·관계 태그)을 자유 설정 플레이어로 옮긴다 */
function migrateState(state) {
  if (!state.accounts || typeof state.accounts !== 'object') state.accounts = {};
  if (!Array.isArray(state.reports)) state.reports = [];
  const legacy = { dad: 'gardener', mom: 'florist', sprout: 'leaf', guest: 'traveler' };
  for (const r of Object.values(state.rooms || {})) {
    for (const p of Object.values(r.players || {})) {
      if (!p.style) p.style = legacy[p.role] || 'traveler';
      if (!p.friendCode) p.friendCode = newFriendCode();
      if (!p.job) p.job = JOB_POOL[crypto.randomInt(0, JOB_POOL.length)];
      if (!p.missions) p.missions = { daily: { date: kstDate(), prog: {}, claimed: {} }, weekly: { week: kstWeekKey(), prog: {}, claimed: {} } };
      if (!p.attend) p.attend = { month: kstDate().slice(0, 7), count: 0, last: null };
      if (!p.garden) p.garden = { plots: new Array(6).fill(null) };
      greenhouseOf(p);
      if (!p.scout || typeof p.scout !== 'object') p.scout = { run: null, daily: { date: kstDate(), mat: 0, coin: 0 }, news: [] };
      if (!p.mats) p.mats = { wood: 0, seed: 0, stone: 0 };
      if (!Number.isFinite(p.rareSeeds)) p.rareSeeds = 1;
      if (!Array.isArray(p.letters)) p.letters = [];
      if (!p.visited) p.visited = {};
      if (!['look','play','decorate'].includes(p.visitPolicy)) p.visitPolicy = 'play';
      if (!Array.isArray(p.blockedIds)) p.blockedIds = [];
      if (!p.treeCd) p.treeCd = {};
      if (!p.terra) p.terra = { undo: null };
      // Phase 8: 예전부터 살던 플레이어는 첫 시작 튜토리얼을 이미 마친 것으로 본다 (새 마을 유저에게만 안내)
      if (!p.tutorial || typeof p.tutorial !== 'object') p.tutorial = { done: true, step: 4, rewarded: false, skipped: true, startedAt: null, doneAt: null };
      ensureCoopState(p);
      ensureFeatureState(p);
      delete p.relationship;
      delete p.role;
      // 24×24 시절 저장 지도·예전 배치 지도는 지금 판으로 다시 만든다 (온실·건물·NPC 포함)
      if (!p.map || !Array.isArray(p.map.tiles) || p.map.tiles.length !== MAP_TILES || !Array.isArray(p.map.buildings)
        || (p.map.v || 1) !== MAP_VERSION) {
        const seed = p.seed || newSeed();
        // 살던 이웃의 기억(누가·호감도·대화 횟수)은 집 순서대로 새 집에 옮겨 심는다
        const memory = (Array.isArray(p.npcs) ? p.npcs : []).map(n => ({
          templateId: n.templateId, affinity: n.affinity, talkCount: n.talkCount, giftCount: n.giftCount
        }));
        p.seed = seed;
        p.map = generateVillage(p.preset || 'river', seed);
        p.npcs = undefined;
        p.mailbox = [];
        p.treeCd = {};
        p.harvestAt = 0;
        p.terra = { undo: null };
        ensureNpcState(p);
        const houses = (p.map.buildings || []).filter(b => b.kind === 'house');
        memory.slice(0, houses.length).forEach((m, i) => {
          const npc = (p.npcs || []).find(n => n.houseId === houses[i].id);
          if (!npc || !m.templateId) return;
          npc.templateId = m.templateId;
          npc.affinity = Number(m.affinity) || 0;
          npc.talkCount = Number(m.talkCount) || 0;
          npc.giftCount = Number(m.giftCount) || 0;
        });
      }
      if (!p.map.farm || typeof p.map.farm !== 'object') p.map.farm = genFarm(p.map.tiles, p.seed || 1);
      ensureNpcState(p);
      // 빈집·주민 집 주인 id 를 서로 맞춘다
      for (const b of p.map.buildings || []) {
        if (b.kind !== 'house') continue;
        const npc = (p.npcs || []).find(n => n.houseId === b.id);
        b.npcId = npc ? npc.id : null;
        if (!b.door) b.door = { x: b.x, y: b.y + 1 };
      }
    }
  }
}

export function cleanText(raw, max) {
  return String(raw == null ? '' : raw)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** 닉네임·관계 태그처럼 다른 사람에게 보이는 짧은 문구 검증 (채팅 필터와 같은 기준) */
function checkLabel(raw, max) {
  const cleaned = cleanText(raw, max);
  if (!cleaned) return { ok: false, code: 'empty', error: '이름을 입력해 주세요.' };
  const res = checkChat(cleaned);
  if (!res.ok) return { ok: false, code: res.code, error: res.reason };
  const text = cleanText(res.text, max);
  if (!text) return { ok: false, code: 'empty', error: '이름을 입력해 주세요.' };
  return { ok: true, text, masked: !!res.masked };
}

function sanitizeAvatar(avatar, base) {
  const out = { skin: 0, outfit: 0, hat: 0, ...(base || {}) };
  if (avatar && typeof avatar === 'object') {
    for (const k of ['skin', 'outfit', 'hat']) {
      if (avatar[k] !== undefined && Number.isFinite(Number(avatar[k]))) {
        out[k] = Math.abs(Math.round(Number(avatar[k]))) % 16;
      }
    }
  }
  return out;
}

function pickStyle(style) {
  if (STYLE_INFO[style]) return style;
  return STYLE_ORDER[crypto.randomInt(0, STYLE_ORDER.length)];
}

function uniqueNick(r, nick, selfId) {
  const taken = new Set(Object.values(r.players).filter(p => p.id !== selfId).map(p => p.nick));
  if (!taken.has(nick)) return nick;
  let i = 2;
  const base = nick.slice(0, 11);
  while (taken.has(`${base}${i}`)) i += 1;
  return `${base}${i}`;
}

function freshPlayer({ id, nick, style, avatar }) {
  const seed = newSeed();
  const preset = PRESET_ORDER[crypto.randomInt(0, PRESET_ORDER.length)];
  const map = generateVillage(preset, seed);
  const p = {
    id,
    token: crypto.randomUUID(),
    friendCode: newFriendCode(),
    nick,
    style,
    avatar: sanitizeAvatar(avatar),
    lang: 'ko',
    autoTranslate: true,
    preset,
    seed,
    map,
    gems: 30,
    coins: 480,
    mats: { wood: 120, seed: 80, stone: 60 },
    rare: 0,
    exchange: { date: kstDate(), spent: 0 },
    harvestAt: 0,
    treeCd: {},
    terra: { undo: null },
    scout: { run: null, daily: { date: kstDate(), mat: 0, coin: 0 }, news: [] },
    job: JOB_POOL[crypto.randomInt(0, JOB_POOL.length)],
    missions: {
      daily: { date: kstDate(), prog: {}, claimed: {} },
      weekly: { week: kstWeekKey(), prog: {}, claimed: {} }
    },
    attend: { month: kstDate().slice(0, 7), count: 0, last: null },
    garden: { level: 1, preset: 'sun', plots: new Array(GARDEN_PLOTS).fill(null), crops: { ...STARTER_CROPS }, discovered: [], breedCount: 0 },
    rareSeeds: 1,
    letters: [],
    lettersHint: 0,
    visited: {},
    visitPolicy: 'play', /* 방문 정책: look=구경만 play=함께 놀기 decorate=꾸미기 돕기 */
    blockedIds: [],
    tutorial: { done: false, step: 0, rewarded: false, skipped: false, startedAt: new Date().toISOString(), doneAt: null },
    coop: freshCoopState(),
    fishing: freshFishingState(),
    creatures: freshCreatureState(),
    rep: freshRepState(),
    decor: [],
    landmark: freshLandmarkState(),
    mural: null,
    beatWeek: freshBeatWeek(),
    souvenirs: [],
    title: '',
    market: freshMarketState(),
    festival: freshFestivalState(),
    pets: freshPetState(),
    createdAt: new Date().toISOString(),
    lastSeen: Date.now()
  };
  ensureNpcState(p); // 주민 NPC 8명 · 마을회관 소식 · 우편함 · 선물 주머니 초기화
  ensureTutorial(p);
  ensureCoopState(p);
  ensureFeatureState(p);
  return p;
}

/**
 * 입장 / 재접속 / 프로필 수정.
 * - 토큰을 보냈는데 그 토큰을 모르면(서버 휴면·재배포로 상태 초기화) 새 손님을 만들지 않고 token-expired를 돌려준다.
 * - 토큰과 함께 저장해 둔 프로필(nick/style/relationship/avatar…)이 오면 재접속 때 그대로 반영한다.
 */
export function joinRoom({ room, nick, style, avatar, job, token }) {
  const rawRoom = cleanText(room, 20).toUpperCase();
  const explicitRoom = !!rawRoom && rawRoom !== 'AUTO';

  if (token) {
    // 토큰 재접속 — 방 코드가 오면 그 방에서, 없으면 모든 방에서 토큰을 찾는다
    let r = null, found = null;
    if (explicitRoom) {
      r = getRoom(rawRoom);
      found = r ? (Object.values(r.players).find(p => p.token === token) || null) : null;
    } else {
      for (const rr of Object.values(STATE.rooms || {})) {
        const f = Object.values(rr.players || {}).find(p => p.token === token);
        if (f) { found = f; r = rr; break; }
      }
    }
    if (!found) {
      return { ok: false, code: 'token-expired', error: '이전 입장 정보를 찾을 수 없어요. 다시 입장해 주세요.' };
    }
    const res = applyProfile(found, r, { nick, style, avatar, job });
    if (!res.ok) return res;
    found.lastSeen = Date.now();
    saveSoon();
    return { ok: true, player: found, room: r, resumed: true };
  }

  /* 신규 입장:
     - 방 코드를 직접 준 경우(테스트 호환·?room=CODE) → 그 방에 함께 입장 (기존 동작)
     - 방 코드가 없으면 → 이 유저만의 고유 마을(방)을 자동으로 만들어 준다 */
  const r = explicitRoom ? ensureRoom(rawRoom) : ensureRoom(newVillageCode(), '내 온실 마을');
  const players = Object.values(r.players);

  if (players.length >= CONFIG.maxPlayers) {
    return { ok: false, code: 'room-full', error: `이 방은 정원(${CONFIG.maxPlayers}명)이 가득 찼어요.` };
  }

  let finalNick = DEFAULT_NICK;
  if (cleanText(nick, 12)) {
    const res = checkLabel(nick, 12);
    if (!res.ok) return res;
    finalNick = res.text;
  }
  finalNick = uniqueNick(r, finalNick, null);

  let id = 'p_' + crypto.randomUUID().slice(0, 8);
  while (r.players[id]) id = 'p_' + crypto.randomUUID().slice(0, 8);

  const p = freshPlayer({
    id,
    nick: finalNick,
    style: pickStyle(style),
    avatar
  });
  if (JOB_POOL.includes(job)) p.job = job;
  r.players[p.id] = p;
  if (!explicitRoom) {
    r.name = `${p.nick}의 온실 마을`;
    r.personal = true;
    r.ownerId = p.id;
  }
  saveSoon();

  pushSysChat(r, `${p.nick} 님이 마을에 들어왔어요.`);
  return { ok: true, player: p, room: r, resumed: false, personal: !explicitRoom };
}

/** 마을에서 나가기 — 입장 토큰을 가진 플레이어를 방에서 제거한다 */
export function leaveRoom(roomCode, token) {
  const r = getRoom(roomCode);
  if (!r) return { ok: false, code: 'no-room', error: '방을 찾을 수 없어요.' };
  const p = Object.values(r.players).find(x => x.token === token);
  if (!p) return { ok: false, code: 'token-expired', error: '참가자를 찾을 수 없어요.' };
  delete r.players[p.id];
  r.respawns = r.respawns.filter(rs => rs.ownerId !== p.id);
  r.chats = r.chats.filter(m => m.from !== p.id);
  for (const o of Object.values(r.players)) {
    if (o.scout?.run?.toId === p.id) o.scout.run = null;
  }
  pushSysChat(r, `${p.nick} 님이 마을을 나갔어요.`);
  saveSoon();
  return { ok: true, playerId: p.id, nick: p.nick };
}

export function findPlayer(roomCode, playerIdOrToken) {
  const r = getRoom(roomCode);
  if (!r) return { room: null, player: null };
  const p = r.players[playerIdOrToken] || Object.values(r.players).find(x => x.token === playerIdOrToken) || null;
  return { room: r, player: p };
}

/* ---------- 뷰 ---------- */
export function meView(p) {
  const coopState = ensureCoopState(p);
  return {
    id: p.id, nick: p.nick, style: p.style, avatar: p.avatar, lang: p.lang,
    tutorial: tutorialView(p),
    guestbook: guestbookView(p),
    coopDaily: {
      waterGiven: coopState.waterGiven, limit: COOP.waterDailyLimit, reward: COOP.waterReward,
      giftGiven: coopState.giftGiven || 0, giftLimit: COOP.giftDailyLimit,
      giftSameTargetLimit: COOP.giftSameTargetDailyLimit, giftMaxAmount: COOP.giftMaxAmount,
      giftByTarget: { ...(coopState.giftByTarget || {}) }
    },
    friendCode: p.friendCode || null,
    visitPolicy: p.visitPolicy || 'play',
    blockedIds: [...(p.blockedIds || [])],
    accountId: p.accountId || null,
    job: p.job || JOB_POOL[0],
    jobBuff: jobBuffs.jobBuffView(p),
    autoTranslate: p.autoTranslate,
    gems: p.gems, coins: p.coins, mats: p.mats, rare: p.rare,
    shopBuyback: shopBuybackView(p),
    preset: p.preset, presetName: PRESETS[p.preset]?.name || p.preset, seed: p.seed,
    water: Number(waterRatio(p.map.tiles).toFixed(3)),
    harvestAt: p.harvestAt,
    treeCd: liveTreeCd(p),
    exchange: p.exchange,
    scout: {
      run: p.scout.run,
      daily: p.scout.daily,
      news: (p.scout.news || []).slice(-5)
    },
    canUndo: !!p.terra.undo,
    missions: missionsView(p),
    garden: gardenView(p),
    rareSeeds: p.rareSeeds || 0,
    letters: lettersView(p),
    requests: requestsView(p),
    mailbox: p.mailbox || [],
    gifts: p.gifts || {},
    townhall: townhallView(p),
    rep: repView(p),
    decor: decorView(p),
    fishing: fishingView(p),
    creatures: creatureView(p),
    landmark: landmarkView(p),
    mural: muralView(p),
    beatRec: { ...(p.beatWeek || freshBeatWeek()) },
    souvenirs: p.souvenirs || [],
    title: p.title || '',
    pets: petView(p),
    marketDaily: marketDailyView(p),
    cooking: cookingView(p),
    post: postSummary(p),
    harvestCooldownMs: CONFIG.harvestCooldownMs
  }; 
}

export function publicPlayers(r) {
  return Object.values(r.players).map(p => ({
    id: p.id, nick: p.nick, style: p.style, avatar: p.avatar,
    job: p.job || JOB_POOL[0],
    pet: equippedPetOf(p),
    preset: p.preset, presetName: PRESETS[p.preset]?.name || p.preset,
    villageName: `${p.nick}의 온실 마을`,
    scout: p.scout.run ? { toId: p.scout.run.toId, arriveAt: p.scout.run.arriveAt, endAt: p.scout.run.endAt, arrived: !!p.scout.run.arrived } : null
  }));
}

/** 마을 자리(place) 해석 — 같은 방이면 playerId, 다른 방 놀러가기는 "ROOM:playerId" */
export function resolvePlace(r, place) {
  const s = String(place || '');
  const i = s.indexOf(':');
  if (i > 0) {
    const rc = s.slice(0, i).toUpperCase();
    const pid = s.slice(i + 1);
    const rr = getRoom(rc);
    if (rr && rr.players[pid]) return { room: rr, owner: rr.players[pid], key: s };
  }
  if (r && r.players[s]) return { room: r, owner: r.players[s], key: s };
  return null;
}

/** 친구 코드로 놀러 갈 마을 찾기 */
export function visitByCode(code) {
  const norm = normalizeFriendCode(code);
  const found = norm ? findPlayerByFriendCode(norm) : null;
  if (!found) {
    return { ok: false, code: 'no-friend', error: norm ? `친구 코드 ${norm} 를 찾을 수 없어요. 코드를 다시 확인해 주세요.` : '친구 코드를 입력해 주세요.' };
  }
  return { ok: true, room: found.room, player: found.player, friendCode: norm };
}

export function villageView(r, ownerId) {
  const res = resolvePlace(r, ownerId);
  if (!res) return null;
  const { room, owner: p, key } = res;
  const scouts = Object.values(room.players)
    .filter(x => x.scout.run && x.scout.run.toId === p.id && x.scout.run.arrived)
    .map(x => ({
      fromId: x.id, fromNick: x.nick, avatar: x.avatar,
      endAt: x.scout.run.endAt, greets: x.scout.run.greets || 0,
      greetedByMe: false
    }));
  return {
    ownerId: key,
    ownerPlayerId: p.id,
    ownerNick: p.nick,
    friendCode: p.friendCode || null,
    roomCode: room.code,
    villageName: `${p.nick}의 온실 마을`,
    preset: p.preset,
    presetName: PRESETS[p.preset]?.name || p.preset,
    presetEmoji: PRESETS[p.preset]?.emoji || '🌿',
    seed: p.seed,
    water: Number(waterRatio(p.map.tiles).toFixed(3)),
    map: p.map,
    buildings: p.map.buildings || [],
    npcs: npcPublicList(p),
    townhall: townhallView(p),
    scouts,
    blocks: blockCount,
    coop: coopView(p),
    decor: decorView(p),
    landmark: landmarkView(p),
    mural: muralView(p),
    stall: stallView(p),
    festival: festivalStatus(p),
    flea: fleaPublicView(p),
    postCapsules: capsuleList(p),
    ownerTitle: p.title || '',
    visitPolicy: p.visitPolicy || 'play'
  };
}

export function chatView(r) {
  return r.chats.slice(-40).map(m => {
    if (m.kind === 'sys') return m;
    return { ...m, tr: m.tr || translate(m.text, m.lang) || null };
  });
}

export function snapshotFor(r, p, place) {
  return {
    me: meView(p),
    room: { code: r.code, name: r.name, personal: !!r.personal },
    players: publicPlayers(r),
    place: place || p.id,
    village: villageView(r, place || p.id),
    market: marketView(),
    chats: chatView(r),
    serverTime: Date.now(),
    config: {
      dispatchCost: CONFIG.dispatchCost,
      dispatchArriveMs: CONFIG.dispatchArriveMs,
      dispatchDurationMs: CONFIG.dispatchDurationMs,
      harvestCooldownMs: CONFIG.harvestCooldownMs,
      treeCooldownMs: CONFIG.treeCooldownMs,
      dailyCoinExchange: CONFIG.dailyCoinExchange,
      gemPerCoin: CONFIG.gemPerCoin,
      maxPlayers: CONFIG.maxPlayers
    }
  };
}

/* ---------- 채팅 ---------- */
function pushSysChat(r, text) {
  r.chats.push({ id: crypto.randomUUID().slice(0, 8), at: Date.now(), kind: 'sys', text });
  if (r.chats.length > 80) r.chats.splice(0, r.chats.length - 80);
}

export function say(p, r, text, lang) {
  const res = checkChat(text);
  if (!res.ok) return { ok: false, code: res.code, error: res.reason };

  const msg = {
    id: crypto.randomUUID().slice(0, 8),
    at: Date.now(),
    kind: 'user',
    from: p.id,
    nick: p.nick,
    style: p.style,
    lang: LANGS.includes(lang) ? lang : p.lang,
    text: res.text,
    masked: !!res.masked,
    tr: translate(res.text, lang) || null
  };
  r.chats.push(msg);
  if (r.chats.length > 80) r.chats.splice(0, r.chats.length - 80);
  saveSoon();
  return { ok: true, msg, masked: !!res.masked };
}

/* ---------- 재화 ---------- */
function resetDaily(p) {
  const today = kstDate();
  if (p.exchange.date !== today) p.exchange = { date: today, spent: 0 };
  if (!p.scout.daily || p.scout.daily.date !== today) p.scout.daily = { date: today, mat: 0, coin: 0 };
}

function addMats(p, kind, n) {
  if (!p.mats[kind]) p.mats[kind] = 0;
  p.mats[kind] += n;
}

/** 프로필 패치 적용 — 정의된 항목만 바꾼다 (재접속 시 저장 프로필과 프로필 설정에 공용) */
function applyProfile(p, r, patch) {
  if (!patch || typeof patch !== 'object') return { ok: true, masked: false };
  let masked = false;
  if (patch.nick !== undefined) {
    const res = checkLabel(patch.nick, 12);
    if (!res.ok) return res;
    p.nick = uniqueNick(r, res.text, p.id);
    masked = masked || !!res.masked;
  }
  if (patch.style !== undefined && STYLE_INFO[patch.style]) p.style = patch.style;
  if (patch.job !== undefined && JOB_POOL.includes(patch.job)) p.job = patch.job;
  if (patch.avatar !== undefined) p.avatar = sanitizeAvatar(patch.avatar, p.avatar);
  if (patch.lang !== undefined && LANGS.includes(patch.lang)) p.lang = patch.lang;
  if (typeof patch.autoTranslate === 'boolean') p.autoTranslate = patch.autoTranslate;
  return { ok: true, masked };
}

export function profile(p, r, patch) {
  const res = applyProfile(p, r, patch);
  if (!res.ok) return { ok: false, code: res.code, error: res.error };
  saveSoon();
  return { ok: true, me: meView(p), masked: !!res.masked };
}

/* ---------- 걸어가서 수확 (물 건너 원격 수확 금지) ----------
   자재 노드·나무·온실은 반드시 '걸어서' 가까이(<=1.6타일) 간 뒤에만 수확할 수 있고,
   현재 서 있는 타일에서 그 목표 타일까지 물을 건너지 않고 걸어갈 길이 있어야 한다. */
export const BLOCKED_BY_WATER = '물이 가로막고 있어 갈 수 없어요! 🛠 공사로 길·매립을 놓아 건너가 보세요.';
const ADJ_TILES = 1.6;

function walkableTile(map, x, y) {
  if (!inMap(x, y)) return false;
  const i = idxOf(x, y);
  if (map.tiles[i] === 'w') return false;
  if (GH.some(([gx, gy]) => gx === x && gy === y)) return false;
  // 건물(집·상점·마을회관) 발자리는 막고, 그 앞마당(door)은 걸어갈 수 있다
  if ((map.buildings || []).some(b => b.x === x && b.y === y)) return false;
  return true;
}

/** (sx,sy) → (tx,ty)까지 물(물·온실)을 피해 4방향으로 걸어갈 수 있는가 (BFS) */
function canWalkTo(map, sx, sy, tx, ty) {
  if (!walkableTile(map, sx, sy) || !walkableTile(map, tx, ty)) return false;
  if (sx === tx && sy === ty) return true;
  const seen = new Uint8Array(MAP_TILES);
  const q = [[sx, sy]];
  seen[idxOf(sx, sy)] = 1;
  for (let head = 0; head < q.length; head++) {
    const [x, y] = q[head];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!walkableTile(map, nx, ny)) continue;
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

/* 걸어가서 해야 하는 행동의 '너무 멀어요' 안내 문구 — 맥락에 맞게 골라 쓴다 (code 는 항상 'too-far')
   ※ 온실 돌보기(심기·물 주기·시간 단축·수확·일괄 수확·교배·선물 제작·증축·온실 수확)는 거리 제한 없이 마을 어디서든 원격으로 실행된다. */
const FAR_HARVEST_MSG = '가까이 걸어가야 수확할 수 있어요.';
const FAR_FARM_MSG = '가까이 걸어가야 밭을 돌볼 수 있어요.';

/** 목표 타일들까지 걸어갈 수 있는지 + 지금 가까이 있는지 검증 (지도 지정 버전 — 놀러 온 친구 마을에서도)
 *  farError 를 주면 너무 멀 때 그 문구로 안내한다 (code 는 그대로 'too-far'). */
function checkWalkHarvestOn(map, pos, targetTiles, standTiles, farError = FAR_HARVEST_MSG) {
  if (!pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.y)) {
    return { ok: false, code: 'no-pos', error: '위치를 확인할 수 없어요. 다시 시도해 주세요.' };
  }
  const sx = Math.floor(pos.x), sy = Math.floor(pos.y);
  const reachableOk = (standTiles || targetTiles).some(([x, y]) => walkableTile(map, x, y) && canWalkTo(map, sx, sy, x, y));
  if (!reachableOk) return { ok: false, code: 'blocked', error: BLOCKED_BY_WATER };
  if (!targetTiles.some(([x, y]) => nearTile(pos, x, y))) {
    return { ok: false, code: 'too-far', error: farError || FAR_HARVEST_MSG };
  }
  return { ok: true };
}

/** 목표 타일들까지 걸어갈 수 있는지 + 지금 가까이 있는지 검증 */
function checkWalkHarvest(p, pos, targetTiles, standTiles, farError = FAR_HARVEST_MSG) {
  return checkWalkHarvestOn(p.map, pos, targetTiles, standTiles, farError);
}

/** 노드·나무 타일 주변 4방향 + 타일 자신 (걸어가 설 자리) */
function standNeighbors(x, y) {
  return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1], [x, y]];
}
/** 아직 유효한 나무 쿨다운만 남긴다 */
function liveTreeCd(p) {
  const now = Date.now();
  const src = p.treeCd || {};
  const out = {};
  for (const k of Object.keys(src)) if (src[k] > now) out[k] = src[k];
  p.treeCd = out;
  return out;
}

/* ---------- 채집/수확 (owner 를 주면 그 친구 마을의 자재·밭을 함께 거둔다 — 보상은 한 일꾼에게) ---------- */
export function gather(p, r, idx, pos, owner) {
  const o = owner || p;
  const key = String(idx);
  if (!(key in o.map.nodes)) return { ok: false, error: '이미 채집했어요. 잠시 뒤 다시 자라요.' };
  const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
  const chk = checkWalkHarvestOn(o.map, pos, [[x, y]], standNeighbors(x, y));
  if (!chk.ok) return chk;
  const kind = o.map.nodes[key];
  const n = 1 + crypto.randomInt(0, 3) + jobBuffs.gatherMatBonus(p, kind);
  addMats(p, kind, n);
  bumpMission(p, 'gather');
  const repRes = addRep(p, REP_POINTS.gather, 'gather');
  delete o.map.nodes[key];
  r.respawns.push({ ownerId: o.id, idx: Number(idx), at: Date.now() + CONFIG.nodeRespawnMs });
  saveSoon();
  return {
    ok: true,
    kind, count: n,
    events: [
      { toPlace: o.id, msg: { t: 'fx', ownerId: o.id, kind: 'gather', idx: Number(idx), x, y, mat: kind, count: n, by: p.nick } },
      { toPlace: o.id, msg: { t: 'nodes', ownerId: o.id, nodes: o.map.nodes } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${MAT_INFO[kind].icon} ${MAT_INFO[kind].name} +${n}`, kind: 'good' } },
      ...repEvents(p, repRes)
    ]
  };
}

/** 나무(사과나무·참나무) 흔들기 수확 — 목재·코인(+사과나무는 꽃씨), 30초 쿨다운 */
export function harvestTree(p, r, idx, pos, owner) {
  const o = owner || p;
  idx = Number(idx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAP_TILES) return { ok: false, error: '나무를 찾을 수 없어요.' };
  const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
  if (!o.map.decs.some(d => d.x === x && d.y === y && d.type === 'tree')) return { ok: false, error: '여기에는 나무가 없어요.' };
  const now = Date.now();
  o.treeCd = o.treeCd || {};
  if ((o.treeCd[idx] || 0) > now) {
    const left = Math.ceil((o.treeCd[idx] - now) / 1000);
    return { ok: false, code: 'cooldown', left, error: `이미 수확했어요 · ${left}초 뒤 다시 열려요` };
  }
  const chk = checkWalkHarvestOn(o.map, pos, [[x, y]], standNeighbors(x, y));
  if (!chk.ok) return chk;

  const fruit = hash2(x, y, 91) > 0.5; // 클라이언트의 사과나무/참나무 판정과 같은 식
  const wood = 2 + crypto.randomInt(0, 3) + jobBuffs.treeWoodBonus(p);
  const coins = jobBuffs.coinGain(p, fruit ? 6 + crypto.randomInt(0, 5) : 4 + crypto.randomInt(0, 4));
  const seed = fruit ? 1 + crypto.randomInt(0, 2) : 0;
  addMats(p, 'wood', wood);
  p.coins += coins;
  if (seed) addMats(p, 'seed', seed);
  bumpMission(p, 'tree');
  const repRes = addRep(p, REP_POINTS.tree, 'tree');
  o.treeCd[idx] = now + CONFIG.treeCooldownMs;
  saveSoon();
  const gain = `${fruit ? '🍎' : '🌳'} ${fruit ? '사과나무' : '나무'} 수확! 🪵+${wood} 🪙+${coins}${seed ? ` 🌸+${seed}` : ''}`;
  return {
    ok: true, fruit, wood, coins, seed,
    events: [
      { toPlace: o.id, msg: { t: 'fx', ownerId: o.id, kind: 'tree', idx, x, y, fruit, wood, coins, seed, by: p.nick, until: o.treeCd[idx] } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: gain, kind: 'good' } },
      ...repEvents(p, repRes)
    ]
  };
}

export function harvest(p, r, pos) {
  const now = Date.now();
  if (p.harvestAt && now < p.harvestAt) {
    const left = Math.ceil((p.harvestAt - now) / 1000);
    return { ok: false, error: `온실이 쉬는 중이에요. ${left}초 뒤에 수확할 수 있어요.` };
  }
  p.harvestAt = now + CONFIG.harvestCooldownMs;
  const coins = jobBuffs.coinGain(p, 40);
  p.coins += coins;
  const give = { wood: 9, seed: 8, stone: 8 };
  Object.entries(give).forEach(([k, v]) => addMats(p, k, v));
  bumpMission(p, 'harvest');
  bumpMission(p, 'gather');
  const repRes = addRep(p, REP_POINTS.greenhouse, 'greenhouse');
  saveSoon();
  return {
    ok: true,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🌾 온실 수확! 🪙${coins} · 🪵9 🌸8 🪨8`, kind: 'good' } },
      { toPlace: p.id, msg: { t: 'fx', ownerId: p.id, kind: 'harvest', by: p.nick } },
      ...repEvents(p, repRes)
    ]
  };
}

/* ---------- 테라포밍 ---------- */
export function terraform(p, r, opKey, bx, by) {
  const op = OPS[opKey];
  if (!op) return { ok: false, error: '알 수 없는 공사예요.' };
  bx = Number(bx); by = Number(by);
  if (!Number.isInteger(bx) || !Number.isInteger(by) || bx < 0 || by < 0 || bx >= blockCount || by >= blockCount) {
    return { ok: false, error: '공사할 블록을 먼저 골라 주세요.' };
  }
  const tiles = blockTiles(bx, by);
  // 건물(집·상점·마을회관)이나 그 앞마당이 걸린 블록은 공사할 수 없다
  const hasBuilding = tiles.some(([x, y]) => (p.map.buildings || []).some(b => (b.x === x && b.y === y) || (b.door && b.door.x === x && b.door.y === y)));
  if (hasBuilding) return { ok: false, error: '건물(집·상점·마을회관)이 있는 블록은 공사할 수 없어요.' };

  if (p.coins < op.coins) return { ok: false, error: `온실 코인이 부족해요. (필요 🪙${op.coins})` };
  if ((p.mats[op.mat] || 0) < op.matN) return { ok: false, error: `${MAT_INFO[op.mat].name}이(가) 부족해요. (필요 ${op.matN})` };

  // 변경 대상 확인 — 길(path)은 물 위에도 놓아 '나무 다리'로 건널 수 있다
  // (물 비율 제한 없음: 물·땅을 마음대로 공사할 수 있다. 유리 온실 자리만 보호)
  const changes = [];
  for (const [x, y] of tiles) {
    if (GH.some(([gx, gy]) => gx === x && gy === y)) continue;  // 온실 발자국은 덮어쓰지 않는다
    // 랜드마크·벽화·찻집·우체국·플리마켓 시설 구역(court · 간판 · 가판대 자리)은 공사로 덮지 않는다
    if ((x === LANDMARK_SITE.x && y === LANDMARK_SITE.y) || (x === MURAL_SITE.x && y === MURAL_SITE.y)
      || isV3CourtTile(x, y)) continue;   // 찻집·우체국·플리마켓 구역(Phase 11)
    const i = idxOf(x, y);
    const cur = p.map.tiles[i];
    let next = op.tile;
    if (opKey === 'land') next = cur === 'w' ? 'g' : cur;
    if (opKey === 'path' && !(cur === 'g' || cur === 's' || cur === 'w')) continue;
    if (opKey === 'flower' && !(cur === 'g' || cur === 's' || cur === 'p')) continue;
    if (opKey === 'water' && cur === 'w') continue;
    if (opKey === 'farm' && cur !== 'g') continue;                 // 밭은 풀밭에만 (물·길·기존 밭은 그대로)
    if (opKey !== 'farm' && cur === 'd') continue;                // 기존 밭 흙은 다른 공사로 덮지 않는다
    if (cur === next) continue;
    changes.push({ i, from: cur, to: next, z: p.map.heights[i] });
  }
  if (!changes.length) return { ok: false, error: '이미 그 상태예요. 다른 블록을 골라 보세요.' };

  const undo = {
    bx, by, op: opKey,
    tiles: changes.map(c => ({ i: c.i, to: c.from, z: c.z })),
    decs: p.map.decs.filter(d => tiles.some(([x, y]) => x === d.x && y === d.y)),
    nodes: Object.entries(p.map.nodes).filter(([i]) => tiles.some(([x, y]) => idxOf(x, y) === Number(i))).map(([i, v]) => ({ i: Number(i), v })),
    farm: Object.entries(p.map.farm || {}).filter(([i]) => tiles.some(([x, y]) => idxOf(x, y) === Number(i))).map(([i, v]) => ({ i: Number(i), v }))
  };

  p.coins -= op.coins;
  p.mats[op.mat] -= op.matN;
  for (const c of changes) {
    p.map.tiles[c.i] = c.to;
    if (c.to === 'w') p.map.heights[c.i] = 0;
    if (c.to === 'p' || c.to === 'f') p.map.heights[c.i] = Math.min(p.map.heights[c.i], 1);
  }
  const blockIdxs = new Set(tiles.map(([x, y]) => idxOf(x, y)));
  p.map.decs = p.map.decs.filter(d => !blockIdxs.has(idxOf(d.x, d.y)));
  Object.keys(p.map.nodes).forEach(k => { if (blockIdxs.has(Number(k))) delete p.map.nodes[k]; });
  if (!p.map.farm) p.map.farm = {};
  // 밭 작물은 실제로 타일이 바뀐 칸만 정리한다 (기존 밭 흙 'd' 는 다른 공사가 건드리지 않으므로 유지)
  const changedIdxs = new Set(changes.map(c => c.i));
  Object.keys(p.map.farm).forEach(k => { if (changedIdxs.has(Number(k)) || p.map.tiles[Number(k)] !== 'd') delete p.map.farm[k]; });
  // 공사로 풀밭이 아니게 된 자리의 꾸미기 소품은 정리한다
  const removedDecor = dropDecorOnTiles(p, blockIdxs);
  p.terra.undo = undo;
  bumpMission(p, 'terra');
  const repRes = addRep(p, REP_POINTS.terraform, 'terraform');
  saveSoon();

  return {
    ok: true,
    events: [
      { toPlace: p.id, msg: { t: 'terra', ownerId: p.id, bx, by, op: opKey, tiles: changes.map(c => ({ i: c.i, t: c.to })), heights: p.map.heights, water: Number(waterRatio(p.map.tiles).toFixed(3)), by: p.nick } },
      { toPlace: p.id, msg: { t: 'mapmeta', ownerId: p.id, nodes: p.map.nodes, decs: p.map.decs, farm: p.map.farm } },
      ...(removedDecor.length ? [{ toPlace: p.id, msg: { t: 'decor', ownerId: p.id, decor: decorView(p) } }] : []),
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${op.icon} ${op.name} 완료! (-🪙${op.coins} -${MAT_INFO[op.mat].icon}${op.matN})`, kind: 'good' } },
      ...repEvents(p, repRes)
    ]
  };
}

export function undo(p, r) {
  const u = p.terra.undo;
  if (!u) return { ok: false, error: '되돌릴 공사가 없어요.' };
  const op = OPS[u.op];
  for (const t of u.tiles) {
    p.map.tiles[t.i] = t.to;
    p.map.heights[t.i] = t.z;
  }
  u.decs.forEach(d => { if (!p.map.decs.some(x => x.x === d.x && x.y === d.y)) p.map.decs.push(d); });
  u.nodes.forEach(n => { p.map.nodes[n.i] = n.v; });
  if (!p.map.farm) p.map.farm = {};
  (u.farm || []).forEach(f => { p.map.farm[f.i] = f.v; });
  p.coins += Math.floor(op.coins * 0.5);
  p.mats[op.mat] += Math.floor(op.matN * 0.5);
  p.terra.undo = null;
  saveSoon();
  return {
    ok: true,
    events: [
      { toPlace: p.id, msg: { t: 'village', village: villageView(r, p.id) } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: '↩ 공사를 되돌렸어요. (재화 50% 환급)', kind: 'good' } }
    ]
  };
}

/* ---------- 데일리·위클리 미션 · 20일 출석 · 온실 화단 ---------- */
export const ATTEND_DAYS = 20;

const DAILY_MISSIONS = [
  { id: 'harvest', icon: '🌾', label: '온실 작물 수확 1회', goal: 1, counts: ['harvest'], reward: { coins: 40, mats: { wood: 5 } } },
  { id: 'gather', icon: '🪓', label: '나무·자재 채집 3회', goal: 3, counts: ['gather', 'tree'], reward: { coins: 50, mats: { seed: 5 } } },
  { id: 'terra', icon: '🛠️', label: '3×3 지형 공사 1회', goal: 1, counts: ['terra'], reward: { coins: 60, mats: { stone: 5 } } },
  { id: 'social', icon: '💬', label: '감정 표현 또는 채팅 1회', goal: 1, counts: ['social'], reward: { coins: 30, mats: {} } }
];

const WEEKLY_MISSIONS = [
  { id: 'harvest15', icon: '🧺', label: '총 수확·채집 15회', goal: 15, counts: ['harvest', 'gather', 'tree'], reward: { coins: 200, mats: { wood: 20 } } },
  { id: 'terra5', icon: '🚧', label: '지형 공사 5회', goal: 5, counts: ['terra'], reward: { coins: 250, mats: { stone: 20 } } },
  { id: 'dispatch3', icon: '🕊️', label: '소식꾼 파견 3회', goal: 3, counts: ['dispatch'], reward: { coins: 200, gems: 5 } },
  { id: 'visit2', icon: '🏡', label: '다른 이웃 마을 방문 2회', goal: 2, counts: ['visit'], reward: { coins: 150, mats: { seed: 15 } } },
  { id: 'plant3', icon: '🌱', label: '온실 화단에 씨앗 심기 3회', goal: 3, counts: ['plant'], reward: { coins: 150, mats: { seed: 10 } } }
];

const ATTEND_BASE = { coins: 40, mats: { seed: 4 } };
const ATTEND_SPECIAL = {
  5: { coins: 150, gems: 3 },
  10: { coins: 250, gems: 5, mats: { seed: 20 } },
  15: { coins: 350, gems: 8 },
  20: { coins: 600, gems: 15, mats: { wood: 30, stone: 30 } }
};

/* CROPS · GARDEN_PLOTS · 희귀 교배 · 선물 제작 정의는 greenhouse.js 에 있다 */

function clamp01(v) { return Math.max(0, Math.min(1, v)); }

function rewardText(r) {
  const parts = [];
  if (r.coins) parts.push(`🪙${r.coins}`);
  if (r.gems) parts.push(`✦${r.gems}`);
  for (const [k, v] of Object.entries(r.mats || {})) parts.push(`${MAT_INFO[k].icon}${v}`);
  return parts.join(' ');
}

function grantReward(p, r) {
  if (!r) return;
  if (r.coins) p.coins += jobBuffs.coinGain(p, r.coins);
  if (r.gems) p.gems = (p.gems || 0) + r.gems;
  for (const [k, v] of Object.entries(r.mats || {})) addMats(p, k, v);
}

/** 날짜가 바뀌면 데일리(매일)·위클리(월요일) 진행도를 새로 연다 */
export function rollMissions(p, now = new Date()) {
  const today = kstDate(now), week = kstWeekKey(now);
  if (!p.missions) p.missions = {};
  const d = p.missions.daily;
  if (!d || d.date !== today) p.missions.daily = { date: today, prog: {}, claimed: {} };
  const w = p.missions.weekly;
  if (!w || w.week !== week) p.missions.weekly = { week, prog: {}, claimed: {} };
  return p.missions;
}

/** 미션 진행도 +1 (해당 키를 세는 데일리·위클리 미션 모두) */
export function bumpMission(p, key, n = 1) {
  const m = rollMissions(p);
  for (const [kind, defs] of [['daily', DAILY_MISSIONS], ['weekly', WEEKLY_MISSIONS]]) {
    const bucket = m[kind];
    for (const def of defs) {
      if (!def.counts.includes(key)) continue;
      bucket.prog[def.id] = Math.min(def.goal, (bucket.prog[def.id] || 0) + n);
    }
  }
  saveSoon();
}

function packMissions(defs, bucket) {
  return defs.map(d => {
    const progress = Math.min(d.goal, bucket.prog[d.id] || 0);
    const claimed = !!bucket.claimed[d.id];
    return {
      id: d.id, icon: d.icon, label: d.label, goal: d.goal, progress,
      claimed, claimable: !claimed && progress >= d.goal,
      reward: d.reward, rewardText: rewardText(d.reward)
    };
  });
}

function rollAttend(p, now = new Date()) {
  const month = kstDate(now).slice(0, 7);
  if (!p.attend || p.attend.month !== month) p.attend = { month, count: 0, last: null };
  return p.attend;
}

export function attendReward(day) {
  const base = { coins: ATTEND_BASE.coins, gems: 0, mats: { ...ATTEND_BASE.mats } };
  const sp = ATTEND_SPECIAL[day];
  if (!sp) return base;
  base.coins += sp.coins || 0;
  base.gems += sp.gems || 0;
  for (const [k, v] of Object.entries(sp.mats || {})) base.mats[k] = (base.mats[k] || 0) + v;
  return base;
}

export function missionsView(p, now = new Date()) {
  const m = rollMissions(p, now);
  const att = rollAttend(p, now);
  const today = kstDate(now);
  const days = [];
  for (let day = 1; day <= ATTEND_DAYS; day++) {
    const r = attendReward(day);
    days.push({
      day,
      stamped: day <= att.count,
      special: !!ATTEND_SPECIAL[day],
      reward: r,
      rewardText: rewardText(r)
    });
  }
  return {
    daily: { date: m.daily.date, items: packMissions(DAILY_MISSIONS, m.daily) },
    weekly: { week: m.weekly.week, items: packMissions(WEEKLY_MISSIONS, m.weekly) },
    attend: {
      month: att.month,
      count: att.count,
      total: ATTEND_DAYS,
      last: att.last,
      checkedToday: att.last === today,
      claimable: att.last !== today && att.count < ATTEND_DAYS,
      complete: att.count >= ATTEND_DAYS,
      days,
      specialDays: Object.keys(ATTEND_SPECIAL).map(Number)
    }
  };
}

/** 데일리/위클리 보상 받기 */
export function claimMission(p, kind, id) {
  const weekly = kind === 'weekly';
  const defs = weekly ? WEEKLY_MISSIONS : DAILY_MISSIONS;
  const def = defs.find(d => d.id === id);
  if (!def) return { ok: false, error: '그런 미션을 찾을 수 없어요.' };
  const m = rollMissions(p);
  const bucket = weekly ? m.weekly : m.daily;
  if (bucket.claimed[def.id]) return { ok: false, error: '이미 보상을 받은 미션이에요.' };
  if ((bucket.prog[def.id] || 0) < def.goal) return { ok: false, error: '아직 목표를 다 채우지 못했어요.' };
  bucket.claimed[def.id] = true;
  const reward = jobBuffs.scaleMissionReward(p, def.reward);
  grantReward(p, reward);
  const repRes = addRep(p, REP_POINTS.mission_claim, 'mission_claim');
  saveSoon();
  return {
    ok: true,
    reward,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'missions', missions: missionsView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `📋 ${def.label} 완료! ${rewardText(reward)}`, kind: 'good' } },
      ...repEvents(p, repRes)
    ]
  };
}

/** 20일 출석판 — 하루 1회 도장 */
export function checkIn(p) {
  const att = rollAttend(p);
  const today = kstDate();
  if (att.count >= ATTEND_DAYS) return { ok: false, code: 'attend-complete', error: `이번 달 ${ATTEND_DAYS}일 출석을 모두 채웠어요!` };
  if (att.last === today) return { ok: false, code: 'attend-done', error: '오늘은 이미 출석 도장을 찍었어요.' };
  att.count += 1;
  att.last = today;
  const reward = jobBuffs.scaleMissionReward(p, attendReward(att.count));
  grantReward(p, reward);
  const repRes = addRep(p, REP_POINTS.checkin, 'checkin');
  saveSoon();
  return {
    ok: true,
    day: att.count,
    reward,
    special: !!ATTEND_SPECIAL[att.count],
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'missions', missions: missionsView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `📋 ${att.count}일차 출석 도장! ${rewardText(reward)}`, kind: 'good' } },
      ...repEvents(p, repRes)
    ]
  };
}

/* 온실 화단 (안쪽 6개 화분) · gardenView 는 greenhouse.js 를 재수출한다 */

/** 온실 경험치 적립 뒤 — 단계가 오르면 축하 이벤트(진화 배너 + 반짝 fx + 토스트)를 함께 만든다 */
function ghXpEvents(p, xpRes, auto = true) {
  if (!xpRes || !xpRes.gain) return [];
  if (!xpRes.leveledUp) return [];
  const nl = GH_LEVELS[xpRes.level];
  return [
    { toPlayer: p.id, msg: { t: 'gh-levelup', level: xpRes.level, name: nl.name, badge: nl.badge, slots: nl.slots, desc: nl.desc, xp: xpRes.xp, xpNext: xpRes.xpNext, auto: !!auto, by: p.nick, levels: xpRes.levels || [xpRes.level] } },
    { toPlace: p.id, msg: { t: 'fx', ownerId: p.id, kind: 'ghupgrade', level: xpRes.level, by: p.nick } },
    { toPlayer: p.id, msg: { t: 'toast', text: `🌈 온실 경험치가 가득 차 ${nl.badge} Lv.${xpRes.level} ${nl.name}로 진화했어요! 화분이 ${nl.slots}칸으로 넓어졌어요!`, kind: 'good' } }
  ];
}

export function plantCrop(p, r, plotIdx, cropKey, pos) {
  const idx = Number(plotIdx);
  const c = plantInfoOf(cropKey);
  if (!c) return { ok: false, error: '심을 작물을 골라 주세요.' };
  const g = greenhouseOf(p);
  if (!Number.isInteger(idx) || idx < 0 || idx >= g.plots.length) return { ok: false, error: '화분 자리를 찾을 수 없어요.' };
  if (g.plots[idx]) return { ok: false, error: '이미 작물이 자라고 있어요.' };
  if (c.rare) {
    /* 온실 전용 · 계절 초월 희귀 작물: 발견한 희귀 품종만 · 🌰 희귀 씨앗 1개 + 코인 */
    if (!g.discovered.includes(c.key)) return { ok: false, code: 'undiscovered', error: `${c.name}은(는) 아직 도감에 없어요. 🧬 교배로 먼저 발견해 주세요!` };
    if ((p.rareSeeds || 0) < (c.needRareSeed || 1)) return { ok: false, code: 'no-seed', error: `희귀 씨앗이 부족해요. (필요 🌰${c.needRareSeed || 1}) — 📋 의뢰판 보상으로 얻을 수 있어요.` };
    if (p.coins < c.coins) return { ok: false, code: 'no-coin', error: `온실 코인이 부족해요. (필요 🪙${c.coins})` };
    p.rareSeeds -= (c.needRareSeed || 1);
    p.coins -= c.coins;
  } else {
    if ((p.mats.seed || 0) < c.seed) return { ok: false, error: `꽃씨가 부족해요. (필요 🌸${c.seed})` };
    if (p.coins < c.coins) return { ok: false, error: `온실 코인이 부족해요. (필요 🪙${c.coins})` };
    p.mats.seed -= c.seed;
    p.coins -= c.coins;
  }
  const now = Date.now();
  const growMs = Math.max(1200, Math.round(c.growMs * CROP_GROW_SCALE));
  g.plots[idx] = { crop: c.key, at: now, growMs, endAt: now + growMs, waters: 0, rare: !!c.rare };
  bumpMission(p, 'plant');
  const xpRes = addGreenhouseXp(p, 'plant');
  saveSoon();
  const costText = c.rare ? `-🌰${c.needRareSeed || 1} -🪙${c.coins}` : `-🌸${c.seed} -🪙${c.coins}`;
  const pr = GH_PRESETS[c.preferred];
  const bonusNote = pr && g.preset === c.preferred ? ` · ${pr.emoji} ${pr.name} 보너스!` : '';
  return {
    ok: true,
    xp: xpRes,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${c.emoji} ${c.name} 씨앗을 심었어요! (${costText})${bonusNote} · 온실 XP +${xpRes.gain}`, kind: 'good' } },
      { toPlace: p.id, msg: { t: 'fx', ownerId: p.id, kind: 'plant', plot: idx, crop: c.key, by: p.nick } },
      ...ghXpEvents(p, xpRes)
    ]
  };
}

export function tendCrop(p, r, plotIdx, pos) {
  const idx = Number(plotIdx);
  const g = greenhouseOf(p);
  const pl = g.plots[idx];
  if (!pl) return { ok: false, error: '그 화분에는 작물이 없어요.' };
  if (pl.endAt <= Date.now()) return { ok: false, error: '이미 다 자랐어요! 수확해 보세요.' };
  if ((pl.waters || 0) >= MAX_WATERS) return { ok: false, error: '물은 두 번까지 줄 수 있어요.' };
  pl.waters = (pl.waters || 0) + 1;
  const cut = pl.growMs * 0.25;
  pl.endAt = Math.max(Date.now() + 1000, pl.endAt - cut);
  const xpRes = addGreenhouseXp(p, 'tend');
  saveSoon();
  const c = plantInfoOf(pl.crop) || CROPS.basil;
  return {
    ok: true,
    xp: xpRes,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `💧 ${c.name}에 물을 줬어요! (${pl.waters}/${MAX_WATERS}) · 온실 XP +${xpRes.gain}`, kind: 'good' } },
      ...ghXpEvents(p, xpRes)
    ]
  };
}

/** ⚡ 화단 작물 시간 단축 — 남은 시간에 비례한 코인을 내고 즉시 수확 준비 완료 */
export function speedUpCrop(p, r, plotIdx, pos) {
  const idx = Number(plotIdx);
  const g = greenhouseOf(p);
  const pl = g.plots[idx];
  if (!pl) return { ok: false, error: '그 화분에는 작물이 없어요.' };
  const now = Date.now();
  const remain = Math.max(0, pl.endAt - now);
  if (remain <= 0) return { ok: false, error: '이미 다 자랐어요! 수확해 보세요.' };
  const cost = speedUpCostMs(remain);
  if ((p.coins || 0) < cost) return { ok: false, code: 'no-coin', error: `코인이 부족해요. (필요 🪙${cost})` };
  p.coins -= cost;
  pl.endAt = now;
  saveSoon();
  const c = plantInfoOf(pl.crop) || CROPS.basil;
  return {
    ok: true, cost, events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `⚡ ${c.name} 시간 단축 완료! (-🪙${cost}) 즉시 수확 준비 완료!`, kind: 'good' } }
    ]
  };
}

/* 다 자란 화분 하나를 실제로 수확한다 (개별 수확·일괄 수확 공용 핵심 로직).
   호출 전에 위치·성장 완료 검증이 끝나 있어야 하며, 보상·도감·미션·명성·온실 XP·풍년 버프까지 개별 수확과 똑같이 반영한다. */
function harvestOnePlot(p, g, idx, now = Date.now()) {
  const pl = g.plots[idx];
  const c = plantInfoOf(pl.crop) || CROPS.basil;
  /* 수확 보너스: 물 2회 → +1 · 어울리는 온실 프리셋 → +1 · 친구의 품앗이 물주기 → +1 (작물이 죽지는 않는다 — 보너스만 달라진다)
     + 직업 패시브: 온실 관리인 +1 · 히든 레어 달빛 요정 수확량 +25% */
  const waterBonus = (pl.waters || 0) >= MAX_WATERS ? 1 : 0;
  const presetBonus = !!(c.preferred && g.preset === c.preferred);
  const coopBonus = pl.helped ? 1 : 0;
  const keeperBonus = jobBuffs.greenhouseHarvestBonus(p);
  const harvestGain = jobBuffs.harvestGainFor(p, 1 + waterBonus + (presetBonus ? 1 : 0) + coopBonus + keeperBonus);
  const cropCount = harvestGain.count;
  const moonBonus = harvestGain.bonus;
  g.plots[idx] = null;
  let rewardTextStr = '';
  const coinsGained = {};
  const matsGained = {};
  if (c.rare) {
    const rareCoins = jobBuffs.coinGain(p, c.rewardCoins || 0);
    p.coins += rareCoins;
    coinsGained.coins = rareCoins;
    rewardTextStr = `🪙${rareCoins}`;
  } else {
    grantReward(p, c.reward);
    const coinsOut = jobBuffs.coinGain(p, c.reward.coins || 0);
    rewardTextStr = rewardText({ ...c.reward, coins: coinsOut });
    if (coinsOut) coinsGained.coins = (coinsGained.coins || 0) + coinsOut;
    if (c.reward.gems) coinsGained.gems = (coinsGained.gems || 0) + c.reward.gems;
    for (const [k, v] of Object.entries(c.reward.mats || {})) matsGained[k] = (matsGained[k] || 0) + v;
  }
  addCrop(p, c.key, cropCount);
  /* Phase 11: 🍳 '풍년' 버프 게이지 — 차면 +1 보너스 수확 */
  const hbCrop = harvestBuffTick(p);
  if (hbCrop.bonus) addCrop(p, c.key, 1);
  const totalCrop = cropCount + (hbCrop.bonus ? 1 : 0);
  /* 온실 수확 희귀 씨앗: 기본 + 온실 관리인 +10%p → 달빛 요정 ×1.25 */
  const seedChance = jobBuffs.greenhouseRareSeedChance(p);
  const rareSeedDrop = (seedChance > 0 && crypto.randomInt(0, 10000) < seedChance * 100) ? 1 : 0;
  if (rareSeedDrop) p.rareSeeds = (p.rareSeeds || 0) + rareSeedDrop;
  bumpMission(p, 'harvest');
  bumpMission(p, 'gather');
  const repRes = addRep(p, REP_POINTS.harvest_crop, 'harvest_crop');
  const xpRes = addGreenhouseXp(p, 'harvest');
  return { crop: c.key, info: c, count: totalCrop, waterBonus: !!waterBonus, presetBonus, coopBonus: !!coopBonus, buffBonus: !!hbCrop.bonus, keeperBonus, moonBonus, rareSeedDrop, rewardTextStr, coinsGained, matsGained, repRes, xpRes, now };
}

export function harvestCrop(p, r, plotIdx, pos) {
  const idx = Number(plotIdx);
  const g = greenhouseOf(p);
  const pl = g.plots[idx];
  if (!pl) return { ok: false, error: '그 화분에는 작물이 없어요.' };
  if (pl.endAt > Date.now()) {
    const left = Math.ceil((pl.endAt - Date.now()) / 1000);
    return { ok: false, code: 'growing', error: `아직 자라는 중이에요 · ${left}초 뒤 수확할 수 있어요` };
  }
  const h = harvestOnePlot(p, g, idx, Date.now());
  const c = h.info;
  const waterBonus = h.waterBonus, presetBonus = h.presetBonus, coopBonus = h.coopBonus, hbCrop = { bonus: h.buffBonus };
  const keeperBonus = h.keeperBonus || 0, moonBonus = h.moonBonus || 0, rareSeedDrop = h.rareSeedDrop || 0;
  const totalCrop = h.count;
  const xpRes = h.xpRes, repRes = h.repRes;
  saveSoon();
  const pr = GH_PRESETS[c.preferred];
  const bonusTxt = `${waterBonus ? ' · 물 2회 보너스 💧' : ''}${presetBonus ? ` · ${pr ? pr.emoji + ' ' + pr.name : '온실 환경'} 보너스 ✨` : ''}${coopBonus ? ' · 품앗이 물 보너스 🤝' : ''}${keeperBonus ? ' · 🪴 온실 관리인 +1' : ''}${moonBonus ? ` · 🌙 달빛 요정 +${moonBonus}` : ''}${hbCrop.bonus ? ' · 🍲 풍년 버프 보너스 +1' : ''}${rareSeedDrop ? ' · 🌰 희귀 씨앗 +1' : ''}`;
  return {
    ok: true,
    crop: c.key,
    count: totalCrop,
    waterBonus: !!waterBonus,
    presetBonus,
    xp: xpRes,
    buffBonus: !!hbCrop.bonus,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${c.emoji} ${c.name} ×${totalCrop} 수확!${bonusTxt ? ' (' + bonusTxt.slice(3) + ')' : ''} ${h.rewardTextStr} · 온실 XP +${xpRes.gain}`, kind: 'good' } },
      { toPlace: p.id, msg: { t: 'fx', ownerId: p.id, kind: 'crop', plot: idx, crop: c.key, by: p.nick } },
      ...ghXpEvents(p, xpRes),
      ...repEvents(p, repRes)
    ]
  };
}

/** 🌾 온실 일괄 수확 — 수확 준비가 끝난 모든 화분을 한 번에 거둔다.
    개별 수확(harvestCrop)과 똑같은 핵심 로직을 화분마다 적용하므로 보상·보너스·도감·미션·명성·온실 XP·풍년 게이지가 빠짐없이 반영된다.
    · 수확 가능한 화분이 없으면 안전하게 거부(none-ready) · 이미 수확된 화분은 다시 건드리지 않는다
    · 개별 수확과 같이 온실 앞(걸어가서 수확) 거리·도달 검증을 한 번 거친다 */
export function harvestAllCrops(p, r, pos) {
  const g = greenhouseOf(p);
  const now = Date.now();
  const readyIdx = [];
  for (let i = 0; i < g.plots.length; i++) {
    const pl = g.plots[i];
    if (pl && pl.crop && pl.endAt <= now) readyIdx.push(i);
  }
  if (!readyIdx.length) return { ok: false, code: 'none-ready', error: '지금 수확할 수 있는 작물이 없어요. 다 자란 작물을 기다려 주세요!' };
  const harvested = [];
  const repResults = [];
  const xpEvents = [];
  const fxEvents = [];
  let totalCrops = 0, totalXp = 0;
  const rewardSum = { coins: 0, gems: 0, mats: {} };
  let lastXp = null;
  for (const idx of readyIdx) {
    const h = harvestOnePlot(p, g, idx, now);
    totalCrops += h.count;
    totalXp += h.xpRes.gain || 0;
    rewardSum.coins += h.coinsGained.coins || 0;
    rewardSum.gems += h.coinsGained.gems || 0;
    for (const [k, v] of Object.entries(h.matsGained || {})) rewardSum.mats[k] = (rewardSum.mats[k] || 0) + v;
    harvested.push({ plot: idx, crop: h.crop, name: h.info.name, emoji: h.info.emoji, count: h.count, waterBonus: h.waterBonus, presetBonus: h.presetBonus, coopBonus: h.coopBonus, buffBonus: h.buffBonus, keeperBonus: h.keeperBonus, moonBonus: h.moonBonus, rareSeedDrop: h.rareSeedDrop, rewardText: h.rewardTextStr });
    repResults.push(h.repRes);
    lastXp = h.xpRes;
    if (h.xpRes.leveledUp) xpEvents.push(...ghXpEvents(p, h.xpRes));
    fxEvents.push({ toPlace: p.id, msg: { t: 'fx', ownerId: p.id, kind: 'crop', plot: idx, crop: h.crop, by: p.nick } });
  }
  saveSoon();
  const names = harvested.map(h => `${h.emoji} ${h.name} ×${h.count}`).join(' · ');
  const rewardParts = [];
  if (rewardSum.coins) rewardParts.push(`🪙+${rewardSum.coins}`);
  if (rewardSum.gems) rewardParts.push(`✦+${rewardSum.gems}`);
  for (const [k, v] of Object.entries(rewardSum.mats)) rewardParts.push(`${(MAT_INFO[k] || { icon: k }).icon}+${v}`);
  const toastText = `🌾 일괄 수확! ${names}${rewardParts.length ? ' — ' + rewardParts.join(' ') : ''} · 온실 XP +${totalXp}`;
  return {
    ok: true,
    count: harvested.length,
    totalCrops,
    harvested,
    coins: rewardSum.coins,
    gems: rewardSum.gems,
    mats: rewardSum.mats,
    xp: lastXp,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
      { toPlayer: p.id, msg: { t: 'harvest-all-result', count: harvested.length, totalCrops, harvested } },
      { toPlayer: p.id, msg: { t: 'toast', text: toastText, kind: 'good' } },
      ...fxEvents,
      ...xpEvents,
      ...repResults.flatMap(res => repEvents(p, res))
    ]
  };
}

/* ---------- 희귀 교배 연구소 ----------
   보유 작물 2개(Slot A + Slot B)를 조합해 희귀 품종을 얻는다.
   - 생애 첫 교배는 반드시 성공(100%) — 초보자도 첫 경험을 맛볼 수 있게
   - 실패하면 재료 B 1개를 돌려준다 (너무 가혹하지 않게)
   - rollFn 은 테스트용 난수 주입(기본 crypto.randomInt) */
export function breedCrops(p, r, aKey, bKey, pos, rollFn, opt = {}) {
  const a = String(aKey || ''), b = String(bKey || '');
  if (!a || !b) return { ok: false, code: 'empty', error: '교배할 두 작물을 골라 주세요.' };
  const infoA = ITEM_INFO[a], infoB = ITEM_INFO[b];
  if (!infoA || !infoB) return { ok: false, error: '알 수 없는 작물이에요.' };
  const g = greenhouseOf(p);
  const needA = a === b ? 2 : 1;
  if ((g.crops[a] || 0) < needA) return { ok: false, code: 'no-crop', error: `${infoA.name}이(가) 부족해요. (필요 ${needA}개)` };
  if (a !== b && (g.crops[b] || 0) < 1) return { ok: false, code: 'no-crop', error: `${infoB.name}이(가) 부족해요. (필요 1개)` };
  const breed = findBreed(a, b);
  if (!breed) return { ok: false, code: 'no-recipe', error: '이 두 작물은 교배해도 새로운 품종이 나오지 않아요. 다른 조합을 찾아 보세요!' };

  /* 어울리는 온실 프리셋(+10%) + 날씨·시간대 분위기(+10%) 보너스 — 프리셋이 안 맞아도 실패 페널티는 없다 */
  const presetBonus = !!(breed.preferred && g.preset === breed.preferred) ? PRESET_BONUS_PCT : 0;
  const auraBonus = auraMatches(breed, opt) ? AURA_BONUS_PCT : 0;
  const chance = breedChance(p, breed, opt);
  g.crops[a] = (g.crops[a] || 0) - needA;
  if (a !== b) g.crops[b] = (g.crops[b] || 0) - 1;
  g.breedCount = (g.breedCount || 0) + 1;
  const roll = typeof rollFn === 'function' ? Number(rollFn()) : crypto.randomInt(0, 100);
  const success = roll < chance;
  let isNew = false;
  if (success) {
    g.crops[breed.key] = (g.crops[breed.key] || 0) + 1;
    if (!g.discovered.includes(breed.key)) { g.discovered.push(breed.key); isNew = true; }
    // 교배 성공 = 새로운 품종의 씨앗도 함께 얻는다 — 바로 희귀 씨앗으로 심을 수 있게 🌰 +1
    p.rareSeeds = (p.rareSeeds || 0) + 1;
  } else {
    g.crops[b] = (g.crops[b] || 0) + 1; // 실패 보정: 재료 B 1개 반환
  }
  const xpRes = addGreenhouseXp(p, 'breed');
  saveSoon();
  const breedV = gardenView(p).breeds.find(x => x.key === breed.key);
  const rarity = RARITIES[breed.rarity];
  const bonusTxt = [presetBonus ? `온실 환경 +${presetBonus}%` : '', auraBonus ? `날씨·시간대 +${auraBonus}%` : ''].filter(Boolean).join(' · ');
  const events = [
    { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
    { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
    {
      toPlayer: p.id,
      msg: {
        t: 'breed-result', success, isNew, chance, a, b, presetBonus, auraBonus, bonusText: bonusTxt,
        rareSeedsAwarded: success ? 1 : 0, rareSeeds: p.rareSeeds || 0,
        breed: { ...breedV, rarityLabel: rarity.label, rarityEmoji: rarity.emoji },
        refunded: success ? null : b
      }
    },
    { toPlayer: p.id, msg: { t: 'toast', text: success
      ? `✨ ${breed.name} 교배 성공! 🌰 희귀 씨앗 +1${isNew ? ' · 🆕 도감에 등록됐어요!' : ` · 보유 ×${g.crops[breed.key]}`}${bonusTxt ? ` (${bonusTxt})` : ''}`
      : `🍃 교배 실패… ${infoB.name} 1개는 돌려받았어요. 다시 도전해 보세요!`, kind: success ? 'good' : 'bad' } },
    ...ghXpEvents(p, xpRes),
    ...repEvents(p, addRep(p, REP_POINTS.breed, 'breed'))
  ];
  return { ok: true, success, isNew, chance, presetBonus, auraBonus, rareSeedsAwarded: success ? 1 : 0, rareSeeds: p.rareSeeds || 0, breed: breedV, xp: xpRes, events };
}

/* ---------- NPC 최애 선물 제작 ----------
   희귀 작물을 재료로 NPC 최애 선물(CRAFT_GIFT_ITEMS)을 만든다 → p.gifts 에 들어가 주민에게 선물할 수 있다. */
export function craftGift(p, r, id, pos) {
  const recipe = CRAFT_RECIPES.find(x => x.id === String(id || ''));
  if (!recipe) return { ok: false, code: 'no-recipe', error: '그런 선물 레시피가 없어요.' };
  const g = greenhouseOf(p);
  for (const [k, need] of Object.entries(recipe.recipe)) {
    if ((g.crops[k] || 0) < need) {
      return { ok: false, code: 'no-crop', error: `${ITEM_INFO[k].name}이(가) 부족해요. (필요 ${need}개)` };
    }
  }
  for (const [k, need] of Object.entries(recipe.recipe)) g.crops[k] = (g.crops[k] || 0) - need;
  const item = CRAFT_GIFT_ITEMS[recipe.id];
  const craftBonus = jobBuffs.craftBonusQty(p);
  p.gifts = p.gifts || {};
  p.gifts[item.id] = (p.gifts[item.id] || 0) + 1 + craftBonus;
  bumpMission(p, 'craft');
  const xpRes = addGreenhouseXp(p, 'craft');
  saveSoon();
  const view = gardenView(p).recipes.find(x => x.id === recipe.id);
  const lovers = (view.lovers || []).map(n => n.name);
  const msg = item.id === 'rainbow_wreath'
    ? `🌈 ${item.name} 완성! 모든 주민이 최애로 여겨요!${craftBonus ? ' · ⚗️ 연금술사 제작 +1' : ''}`
    : `🎁 ${item.name} 완성! ${lovers.length ? lovers.join('·') + ' 님이 좋아해요!' : '주민에게 선물해 보세요!'}${craftBonus ? ' · ⚗️ 연금술사 제작 +1' : ''}`;
  const events = [
    { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
    { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
    { toPlayer: p.id, msg: { t: 'craft-result', gift: view } },
    { toPlayer: p.id, msg: { t: 'toast', text: msg, kind: 'good' } },
    ...ghXpEvents(p, xpRes),
    ...repEvents(p, addRep(p, REP_POINTS.craft, 'craft'))
  ];
  return { ok: true, gift: view, xp: xpRes, events };
}

/* ---------- 온실 환경 프리셋 (☀️ 따뜻한 햇살 / 💧 촉촉한 안개 / 🌙 별빛 보온) ----------
   한 번 고르면 계속 유지된다. 작물이 죽지 않으며, 어울리는 조건이면 수확 +1 · 교배 확률 +10% */
export function setGreenhousePreset(p, r, preset) {
  const key = String(preset || '');
  if (!GH_PRESETS[key]) return { ok: false, code: 'bad-preset', error: '알 수 없는 온실 환경이에요.' };
  const g = greenhouseOf(p);
  if (g.preset === key) return { ok: true, preset: key, unchanged: true, events: [] };
  g.preset = key;
  saveSoon();
  const pr = GH_PRESETS[key];
  return {
    ok: true, preset: key,
    events: [
      { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${pr.emoji} 온실 환경을 '${pr.name}'(으)로 바꿨어요 · 어울리는 작물은 수확 +1, 교배 확률 +${PRESET_BONUS_PCT}%!`, kind: 'good' } }
    ]
  };
}

/* ---------- 온실 증축 (1 → 2 → 3 → 4 → 5단계: 화분 6 → 9 → 12 → 16 → 20칸 · 외형/배지 진화) ---------- */
export function upgradeGreenhouse(p, r, pos) {
  const g = greenhouseOf(p);
  const top = GH_LEVELS[GREENHOUSE_MAX_LEVEL];
  if (g.level >= GREENHOUSE_MAX_LEVEL) return { ok: false, code: 'max', error: `온실은 이미 최고 단계(${GREENHOUSE_MAX_LEVEL}단계 · ${top.badge} ${top.name})예요!` };
  const nx = GH_LEVELS[g.level].next;
  if (p.coins < nx.coins) return { ok: false, code: 'no-coin', error: `온실 코인이 부족해요. (증축 필요 🪙${nx.coins})` };
  const lacks = [];
  if ((p.mats.wood || 0) < nx.wood) lacks.push(`🪵 목재 ${nx.wood}개`);
  if ((p.mats.stone || 0) < nx.stone) lacks.push(`🪨 돌 ${nx.stone}개`);
  if (lacks.length) return { ok: false, code: 'no-mat', error: `자재가 부족해요. (증축 필요 ${lacks.join(' · ')})` };
  p.coins -= nx.coins;
  p.mats.wood -= nx.wood;
  p.mats.stone -= nx.stone;
  g.level += 1;
  const slots = slotsForLevel(g.level);
  if (!Array.isArray(g.plots)) g.plots = new Array(slots).fill(null);
  while (g.plots.length < slots) g.plots.push(null);
  saveSoon();
  const nl = GH_LEVELS[g.level];
  return {
    ok: true, level: g.level, slots, name: nl.name, badge: nl.badge, xp: g.xp || 0, xpNext: nl.xpNext,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
      { toPlayer: p.id, msg: { t: 'gh-levelup', level: g.level, name: nl.name, badge: nl.badge, slots, desc: nl.desc, xp: g.xp || 0, xpNext: nl.xpNext, auto: false, by: p.nick, levels: [g.level] } },
      { toPlace: p.id, msg: { t: 'fx', ownerId: p.id, kind: 'ghupgrade', level: g.level, by: p.nick } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🏡 온실 증축 완료! ${nl.badge} Lv.${g.level} ${nl.name} — 화분이 ${slots}칸으로 넓어졌어요! (-🪙${nx.coins} -🪵${nx.wood} -🪨${nx.stone})`, kind: 'good' } }
    ]
  };
}

/* ---------- 📋 오늘의 마을 의뢰판 ---------- */
export function requestDeliver(p, r, id) {
  const out = deliverRequest(p, r, id, Date.now(), meView);
  if (out.ok) {
    out.events = fixNpcEvents(out.events, r, p.id);
    saveSoon();
  }
  return out;
}
export function requestClaim(p, r, id) {
  const out = claimRequest(p, r, id, Date.now(), meView);
  if (out.ok) {
    out.events = fixNpcEvents(out.events, r, p.id);
    out.events.push(...repEvents(p, addRep(p, REP_POINTS.request_claim, 'request_claim')));
    saveSoon();
  }
  return out;
}

/* ---------- 야외 밭 (밭 흙 타일 'd' 위에서 자라는 작물) ----------
   - 처음부터 몇 칸에 다 자란 작물이 있어 바로 수확할 수 있다
   - 수확하면 재료 작물(+1)·코인(+15)·꽃씨(+1)를 주고, 그 자리는 스스로 다시 자란다(regrow)
   - 빈 밭에는 씨앗을 심을 수 있고, 공사의 '밭'으로 새 흙밭을 만들 수 있다 */
function farmOf(p) {
  if (!p.map.farm || typeof p.map.farm !== 'object') p.map.farm = {};
  for (const k of Object.keys(p.map.farm)) {
    if (p.map.tiles[Number(k)] !== 'd') delete p.map.farm[k];   // 밭 타일이 아닌 자리는 정리
  }
  return p.map.farm;
}

export function farmPlant(p, r, idx, cropKey, pos) {
  idx = Number(idx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAP_TILES) return { ok: false, error: '밭을 찾을 수 없어요.' };
  if (p.map.tiles[idx] !== 'd') return { ok: false, error: '여기는 밭이 아니에요. 🛠 공사의 밭으로 흙을 만들어 보세요.' };
  const c = CROPS[cropKey];
  if (!c) return { ok: false, error: '심을 씨앗을 골라 주세요.' };
  const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
  const chk = checkWalkHarvest(p, pos, [[x, y]], standNeighbors(x, y), FAR_FARM_MSG);
  if (!chk.ok) return chk;
  const farm = farmOf(p);
  if (farm[idx]) return { ok: false, error: '이미 작물이 자라고 있어요.' };
  if ((p.mats.seed || 0) < c.seed) return { ok: false, error: `꽃씨가 부족해요. (필요 🌸${c.seed})` };
  if (p.coins < c.coins) return { ok: false, error: `온실 코인이 부족해요. (필요 🪙${c.coins})` };
  p.mats.seed -= c.seed; p.coins -= c.coins;
  const now = Date.now();
  const growMs = jobBuffs.farmGrowMsFor(p, farmGrowMs(c.key));
  farm[idx] = { crop: c.key, at: now, growMs, readyAt: now + growMs, planted: true, regrow: false };
  bumpMission(p, 'plant');
  saveSoon();
  return {
    ok: true,
    events: [
      { toPlace: p.id, msg: { t: 'fx', ownerId: p.id, kind: 'farmplant', idx, x, y, crop: c.key, by: p.nick } },
      { toPlace: p.id, msg: { t: 'farm', ownerId: p.id, farm } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${c.emoji} 밭에 ${c.name} 씨앗을 심었어요! (-🌸${c.seed} -🪙${c.coins})`, kind: 'good' } }
    ]
  };
}

export function farmHarvest(p, r, idx, pos, weather, owner) {
  const o = owner || p;
  idx = Number(idx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAP_TILES) return { ok: false, error: '밭을 찾을 수 없어요.' };
  const farm = farmOf(o);
  const f = farm[idx];
  if (!f || !f.crop) return { ok: false, code: 'empty', error: o.map.tiles[idx] === 'd' ? '빈 밭이에요. 씨앗을 심어 보세요!' : '여기에는 밭 작물이 없어요.' };
  const c = CROPS[f.crop] || CROPS.basil;
  const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
  const chk = checkWalkHarvestOn(o.map, pos, [[x, y]], standNeighbors(x, y), FAR_FARM_MSG);
  if (!chk.ok) return chk;
  const now = Date.now();
  if (f.readyAt > now) {
    const left = Math.ceil((f.readyAt - now) / 1000);
    return { ok: false, code: 'growing', error: `아직 자라는 중이에요 · ${left}초 뒤 수확할 수 있어요` };
  }
  /* 야외 밭은 날씨 영향을 받는다 — 비 오는 날엔 물 보너스로 작물 +1 · 코인 +5 (가벼운 효과) · 친구의 품앗이 물주기 → +1 */
  const rainBonus = weather === 'rain';
  const coopBonus = f.helped ? 1 : 0;
  const baseCount = (rainBonus ? 2 : 1) + coopBonus;
  /* 직업 패시브: 히든 레어 달빛 요정 수확량 +25% (분수 누적) */
  const harvestGain = jobBuffs.harvestGainFor(p, baseCount);
  const count = harvestGain.count, moonBonus = harvestGain.bonus;
  const coins = jobBuffs.coinGain(p, rainBonus ? 20 : 15), seed = 1;
  addCrop(p, c.key, count);
  /* Phase 11: 🍳 '풍년' 버프 게이지 */
  const hbFarm = harvestBuffTick(p);
  if (hbFarm.bonus) addCrop(p, c.key, 1);
  const totalFarmCount = count + (hbFarm.bonus ? 1 : 0);
  p.coins += coins;
  addMats(p, 'seed', seed);
  bumpMission(p, 'harvest');
  const repRes = addRep(p, REP_POINTS.farm_harvest, 'farm_harvest');
  const regrowMs = jobBuffs.farmGrowMsFor(o, farmRegrowMs(c.key));
  farm[idx] = { crop: c.key, at: now, growMs: regrowMs, readyAt: now + regrowMs, planted: false, regrow: true };
  saveSoon();
  return {
    ok: true, crop: c.key, count: totalFarmCount, coins, seed, rainBonus, coopBonus: !!coopBonus, byOwner: o.id !== p.id, buffBonus: !!hbFarm.bonus, moonBonus,
    events: [
      { toPlace: o.id, msg: { t: 'fx', ownerId: o.id, kind: 'farm', idx, x, y, crop: c.key, count: totalFarmCount, coins, seed, rainBonus, by: p.nick } },
      { toPlace: o.id, msg: { t: 'farm', ownerId: o.id, farm } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${c.emoji} 밭 ${c.name} 수확! ${c.emoji}+${totalFarmCount} 🪙+${coins} 🌸+${seed}${rainBonus ? ' · 🌧️ 비 오는 날 물 보너스!' : ''}${coopBonus ? ' · 🤝 품앗이 물 보너스 +1!' : ''}${moonBonus ? ` · 🌙 달빛 요정 +${moonBonus}` : ''}${hbFarm.bonus ? ' · 🍲 풍년 버프 보너스 +1!' : ''}${o.id !== p.id ? ` · 🤝 ${o.nick}님 마을 도와주기` : ''} · 다시 자라요`, kind: 'good' } },
      ...repEvents(p, repRes)
    ]
  };
}

/* ---------- ⚡ 야외 밭 시간 단축 (남은 시간 비례 코인) ---------- */
export function speedUpFarm(p, r, idx, pos) {
  idx = Number(idx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= MAP_TILES) return { ok: false, error: '밭을 찾을 수 없어요.' };
  const farm = farmOf(p);
  const f = farm[idx];
  if (!f || !f.crop) return { ok: false, error: '빈 밭이에요.' };
  const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
  const chk = checkWalkHarvestOn(p.map, pos, [[x, y]], standNeighbors(x, y), FAR_FARM_MSG);
  if (!chk.ok) return chk;
  const now = Date.now();
  const remain = Math.max(0, (f.readyAt || 0) - now);
  if (remain <= 0) return { ok: false, error: '이미 다 자랐어요! 수확해 보세요.' };
  const cost = speedUpCostMs(remain);
  if ((p.coins || 0) < cost) return { ok: false, code: 'no-coin', error: `코인이 부족해요. (필요 🪙${cost})` };
  p.coins -= cost;
  f.readyAt = now;
  saveSoon();
  const c = CROPS[f.crop] || CROPS.basil;
  return {
    ok: true, cost, events: [
      { toPlace: p.id, msg: { t: 'farm', ownerId: p.id, farm } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `⚡ 밭 ${c.name} 시간 단축 완료! (-🪙${cost}) 즉시 수확 준비 완료!`, kind: 'good' } }
    ]
  };
}

/* ---------- 상점(모의 결제) ---------- */
const GEM_PACKS = [
  { id: 'g100', gems: 100, price: 1200 },
  { id: 'g300', gems: 330, price: 3300 },
  { id: 'g1000', gems: 1150, price: 9900 }
];

/* ---------- 🛒 맵 내 상점 — 매일 1종류 랜덤 매입 (난이도별 기본가 + 명성 Lv 보너스) ---------- */
const SHOP_BUYBACK_BASE = {
  basil: 35, strawberry: 60, lavender: 100, goldapple: 180,
  dewberry: 260, moonlav: 320, sunsetbloom: 380, starmint: 340,
  goldberry: 480, glasslav: 520, rubyberry: 600, rainbowcrown: 820,
  forestbasil: 280, violetlav: 300, silverapple: 340, moonberry: 320,
  forestberry: 580, silverlav: 600, dewmint: 560, sunsetberry: 640,
  glassberry: 660, rubylav: 680, goldbasil: 620, moonorchid: 720,
  moonlightlily: 1100, auroraberry: 1260, galaxycrown: 1320, phoenixbloom: 1180
};
function buybackHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
export function shopBuybackItem(seed = 0, now = Date.now()) {
  const pool = [...CROP_ORDER, ...RARE_PLANT_ORDER];
  const idx = buybackHash(`${kstDate(new Date(now))}|${seed || 0}|porong-shop-buyback-v1`) % pool.length;
  const key = pool[idx];
  const info = CROPS[key] || RARE_PLANTS[key] || CROPS.basil;
  return { kind: 'crop', key, name: info.name, emoji: info.emoji, rare: !!RARE_PLANTS[key], basePrice: SHOP_BUYBACK_BASE[key] || 50 };
}
export function shopBuybackView(p, now = Date.now()) {
  const item = shopBuybackItem(p.seed || 0, now);
  const level = Math.max(1, Number(p.rep?.level) || 1);
  const bonusPct = Math.max(0, (level - 1) * 10);
  const bonusCoins = Math.round(item.basePrice * bonusPct / 100);
  const preJobPrice = item.basePrice + bonusCoins;
  /* 씨앗 상인(+10%) · 황금 드래곤(+30%) 판매가·코인 획득 버프 */
  const price = jobBuffs.saleCoins(p, preJobPrice);
  const sb = p.shopBuyback || {};
  const soldToday = sb.date === kstDate(new Date(now)) ? (sb.sold || 0) : 0;
  return {
    date: kstDate(new Date(now)), ...item,
    level, bonusPct, bonusCoins, preJobPrice, price, jobBonusPct: Math.round((jobBuffs.saleMul(p) * jobBuffs.coinGainMul(p) - 1) * 100),
    owned: (p.garden?.crops?.[item.key]) || 0,
    soldToday,
    resetsAt: (() => { const ds = kstDate(new Date(now)); const [y, m, d] = ds.split('-').map(Number); return Date.UTC(y, m - 1, d + 1, 0, 0, 0) - 9 * 3600 * 1000; })()
  };
}

export function shop(p, r, action, arg) {
  resetDaily(p);
  if (action === 'gem') {
    const pack = GEM_PACKS.find(x => x.id === arg) || GEM_PACKS[0];
    p.gems += pack.gems;
    p.firstPurchase = true;
    saveSoon();
    return {
      ok: true, events: [
        { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
        { toPlayer: p.id, msg: { t: 'toast', text: `✦ 별빛 ${pack.gems}개 충전(테스트 결제) — 실제 청구 없음`, kind: 'good' } }
      ]
    };
  }
  if (action === 'coin') {
    const want = Math.min(5000, Math.max(0, Number(arg) || 0));
    if (want <= 0) return { ok: false, error: '교환할 코인 수를 골라 주세요.' };
    const coins = want; // 일일 교환 한도 없음 — 별빛 보석이 충분하면 자유롭게 교환
    const gemCost = Math.ceil(coins / CONFIG.gemPerCoin);
    if (p.gems < gemCost) return { ok: false, error: `별빛 보석이 부족해요. (필요 ✦${gemCost})` };
    p.gems -= gemCost; p.coins += coins; p.exchange.spent += coins;
    saveSoon();
    return {
      ok: true, events: [
        { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
        { toPlayer: p.id, msg: { t: 'toast', text: `✦${gemCost} → 🪙${coins} 교환 완료`, kind: 'good' } }
      ]
    };
  }
  if (action === 'rare_seed') {
    const discovered = p.garden?.discovered || [];
    if (!discovered.length) return { ok: false, code: 'locked', error: '🔒 교배소에서 희귀 작물을 먼저 오픈해 주세요.' };
    const cost = 120;
    if ((p.coins || 0) < cost) return { ok: false, error: `코인이 부족해요. (필요 🪙${cost})` };
    p.coins -= cost;
    p.rareSeeds = (p.rareSeeds || 0) + 1;
    saveSoon();
    return {
      ok: true, events: [
        { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
        { toPlayer: p.id, msg: { t: 'toast', text: `🌰 희귀 씨앗 +1 (-🪙${cost}) — 오픈한 희귀 품종에 심어 보세요!`, kind: 'good' } }
      ]
    };
  }
  if (action === 'buyback_sell') {
    const view = shopBuybackView(p);
    if ((p.garden?.crops?.[view.key] || 0) < 1) return { ok: false, code: 'no-item', error: `오늘의 매입 상품(${view.emoji} ${view.name})이 없어요.` };
    p.garden.crops[view.key] -= 1;
    p.coins = (p.coins || 0) + view.price;
    const today = kstDate();
    const sb = p.shopBuyback && p.shopBuyback.date === today ? p.shopBuyback : (p.shopBuyback = { date: today, sold: 0 });
    sb.sold = (sb.sold || 0) + 1;
    saveSoon();
    return {
      ok: true, sold: { key: view.key, name: view.name, basePrice: view.basePrice, bonusPct: view.bonusPct, price: view.price }, events: [
        { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
        { toPlayer: p.id, msg: { t: 'garden', garden: gardenView(p) } },
        { toPlayer: p.id, msg: { t: 'toast', text: `🛒 ${view.emoji} ${view.name} 1개 매입! 🪙+${view.price} (기본 ${view.basePrice} + 🏅Lv.${view.level} 보너스 +${view.bonusPct}%${view.jobBonusPct ? ` + 버프 +${view.jobBonusPct}%` : ''})`, kind: 'good' } }
      ]
    };
  }
  if (action === 'mat') {
    const kind = ['wood', 'seed', 'stone'].includes(arg) ? arg : 'wood';
    if (p.coins < CONFIG.matPriceCoins) return { ok: false, error: `온실 코인이 부족해요. (필요 🪙${CONFIG.matPriceCoins})` };
    p.coins -= CONFIG.matPriceCoins;
    addMats(p, kind, CONFIG.matPerPurchase);
    saveSoon();
    return {
      ok: true, events: [
        { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
        { toPlayer: p.id, msg: { t: 'toast', text: `${MAT_INFO[kind].icon} ${MAT_INFO[kind].name} +${CONFIG.matPerPurchase}`, kind: 'good' } }
      ]
    };
  }
  if (action === 'gift') {
    const item = GIFT_ITEMS[arg];
    if (!item) return { ok: false, error: '알 수 없는 선물이에요.' };
    if (p.coins < item.price) return { ok: false, error: `온실 코인이 부족해요. (필요 🪙${item.price})` };
    p.coins -= item.price;
    p.gifts = p.gifts || {};
    p.gifts[item.id] = (p.gifts[item.id] || 0) + 1;
    saveSoon();
    return {
      ok: true, events: [
        { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
        { toPlayer: p.id, msg: { t: 'toast', text: `🎁 ${item.emoji} ${item.name} 구매! (-🪙${item.price}) 주민에게 선물해 보세요.`, kind: 'good' } }
      ]
    };
  }
  if (action === 'coupon') {
    const code = String(arg || '').trim().toUpperCase();
    p.coupons = p.coupons || {};
    if (code === 'PORONG') {
      if (p.coupons.PORONG) return { ok: false, error: '이미 사용한 쿠폰이에요.' };
      p.coupons.PORONG = true; p.gems += 50;
      saveSoon();
      return { ok: true, events: [{ toPlayer: p.id, msg: { t: 'you', me: meView(p) } }, { toPlayer: p.id, msg: { t: 'toast', text: '🎟 쿠폰 사용! ✦50', kind: 'good' } }] };
    }
    if (code === 'PORONGHOME') {
      if (p.coupons.PORONGHOME) return { ok: false, error: '이미 사용한 쿠폰이에요.' };
      p.coupons.PORONGHOME = true; p.coins += 200;
      saveSoon();
      return { ok: true, events: [{ toPlayer: p.id, msg: { t: 'you', me: meView(p) } }, { toPlayer: p.id, msg: { t: 'toast', text: '🎟 쿠폰 사용! 🪙200', kind: 'good' } }] };
    }
    return { ok: false, error: '쿠폰 코드를 확인해 주세요. (테스트: PORONG / PORONGHOME)' };
  }
  return { ok: false, error: '알 수 없는 상점 요청이에요.' };
}

/* ---------- 소식꾼 파견 ---------- */
const RUMORS = [
  '온실 화분에서 새 잎이 돋았대요.',
  '연못가에 물비가 낚싯대를 드리웠대요.',
  '모카가 갓 구운 식빵 냄새를 풍긴대요.',
  '톡톡이 편지 더미를 안고 뛰어다닌대요.',
  '언덕 위에 무지개가 걸렸대요.',
  '뭉게가 새 의자를 만들고 있대요.',
  '이슬이 이끼 정원을 닦고 있대요.',
  '광장에 별빛이 내려앉았대요.'
];

export function dispatch(p, r, toId) {
  if (p.scout.run) return { ok: false, error: '이미 소식꾼이 다녀오는 중이에요. 돌아오면 다시 보낼 수 있어요.' };
  const target = r.players[toId];
  if (!target) return { ok: false, error: '파견할 상대를 골라 주세요.' };
  if (target.id === p.id) return { ok: false, error: '내 마을로는 보낼 수 없어요.' };
  if (p.coins < CONFIG.dispatchCost) return { ok: false, error: `온실 코인이 부족해요. (필요 🪙${CONFIG.dispatchCost})` };

  const now = Date.now();
  p.coins -= CONFIG.dispatchCost;
  p.scout.run = {
    toId: target.id,
    toNick: target.nick,
    sentAt: now,
    arriveAt: now + CONFIG.dispatchArriveMs,
    endAt: now + CONFIG.dispatchArriveMs + CONFIG.dispatchDurationMs,
    arrived: false,
    greets: 0,
    greetedBy: []
  };
  bumpMission(p, 'dispatch');
  saveSoon();
  return {
    ok: true,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `✉️ ${target.nick} 마을로 소식꾼을 보냈어요. (🪙${CONFIG.dispatchCost})`, kind: 'good' } },
      { toPlayer: p.id, msg: { t: 'scout-sent', run: p.scout.run } },
      { toPlayer: target.id, msg: { t: 'toast', text: `✉️ 곧 ${p.nick}의 소식꾼이 도착해요!`, kind: 'good' } }
    ]
  };
}

export function greet(p, r, fromId) {
  const sender = r.players[fromId];
  if (!sender || !sender.scout.run) return { ok: false, error: '소식꾼을 찾을 수 없어요.' };
  const run = sender.scout.run;
  if (run.toId !== p.id) return { ok: false, error: '이 소식꾼은 내 마을에 없어요.' };
  if (!run.arrived) return { ok: false, error: '아직 도착하지 않았어요.' };
  if (run.greetedBy.includes(p.id)) return { ok: false, error: '이미 인사했어요.' };

  resetDaily(sender);
  const matKind = ['wood', 'seed', 'stone'][crypto.randomInt(0, 3)];
  const matN = 3 + crypto.randomInt(0, 6);
  const coinForHost = 5;
  const coinForSender = 8;

  run.greets += 1;
  run.greetedBy.push(p.id);
  addMats(p, matKind, matN);
  const hostCoins = jobBuffs.coinGain(p, coinForHost);
  p.coins += hostCoins;
  if (sender.scout.daily.coin < CONFIG.dailyDispatchCoin) {
    const give = Math.min(coinForSender, CONFIG.dailyDispatchCoin - sender.scout.daily.coin);
    sender.scout.daily.coin += give;
    sender.coins += jobBuffs.coinGain(sender, give);
  }
  saveSoon();
  return {
    ok: true,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `👋 ${sender.nick}의 소식꾼과 인사! ${MAT_INFO[matKind].icon}+${matN} 🪙+${hostCoins}`, kind: 'good' } },
      { toPlayer: p.id, msg: { t: 'village', village: villageView(r, p.id) } },
      { toPlayer: sender.id, msg: { t: 'you', me: meView(sender) } },
      { toPlayer: sender.id, msg: { t: 'scout-greeted', fromNick: p.nick, greets: run.greets, coin: coinForSender } },
      { toPlayer: sender.id, msg: { t: 'toast', text: `💌 ${p.nick} 님이 소식꾼에게 인사했어요. 🪙+${coinForSender}`, kind: 'good' } }
    ]
  };
}

/* ---------- 주민 NPC: 대화 · 선물 · 파티 · 이사 ---------- */
function fixNpcEvent(ev, r, ownerId) {
  const msg = ev && ev.msg;
  if (msg && (msg.t === 'villageRef' || (msg.t === 'village' && !msg.village))) {
    const oid = ownerId || ev.toPlace || msg.ownerId || ev.toPlayer;
    return { ...ev, toPlace: oid, msg: { t: 'village', village: villageView(r, oid) } };
  }
  return ev;
}
function fixNpcEvents(events, r, ownerId) {
  return (events || []).map(ev => fixNpcEvent(ev, r, ownerId));
}

export function talkNpc(p, r, npcId, pos, npcPos = null) {
  const out = talkToNpc(p, r, npcId, pos, meView, CONFIG, Date.now(), npcPos);
  if (out.ok) {
    bumpMission(p, 'social');
    out.events = fixNpcEvents(out.events, r, p.id);
    out.events.push(...repEvents(p, addRep(p, (out.delta || 0) > 0 ? REP_POINTS.npc_talk : 0, 'npc_talk')));
    saveSoon();
  }
  return out;
}

/** 놀러 간 마을의 주민과 대화 (같은 방이면 그 주민과, 다른 방이면 방문 대화로) */
export function talkNpcAt(p, r, place, npcId, pos, npcPos = null) {
  const res = resolvePlace(r, place);
  if (!res) return { ok: false, code: 'no-village', error: '그 마을은 지금 없어요.' };
  if (res.owner.id === p.id) return talkNpc(p, r, npcId, pos, npcPos);
  const out = visitTalkToNpc(res.owner, p, npcId, pos, Date.now(), npcPos);
  if (out.ok) { bumpMission(p, 'social'); out.events = fixNpcEvents(out.events, r, res.owner.id); out.events.push(...repEvents(p, addRep(p, (out.delta || 0) > 0 ? REP_POINTS.npc_talk : 0, 'npc_talk'))); saveSoon(); }
  return out;
}

export function chooseNpc(p, r, npcId, choiceKey) {
  const out = chooseNpcReply(p, r, npcId, choiceKey, meView, CONFIG);
  if (out.ok) {
    bumpMission(p, 'social');
    out.events = fixNpcEvents(out.events, r, p.id);
    out.events.push(...repEvents(p, addRep(p, (out.delta || 0) > 0 ? REP_POINTS.npc_talk : 0, 'npc_talk')));
    saveSoon();
  }
  return out;
}

export function chooseNpcAt(p, r, place, npcId, choiceKey) {
  const res = resolvePlace(r, place);
  if (!res) return { ok: false, code: 'no-village', error: '그 마을은 지금 없어요.' };
  if (res.owner.id === p.id) return chooseNpc(p, r, npcId, choiceKey);
  const out = visitChooseNpcReply(res.owner, p, npcId, choiceKey);
  if (out.ok) { bumpMission(p, 'social'); saveSoon(); }
  return out;
}

export function giftNpc(p, r, npcId, itemId, pos, npcPos = null) {
  const out = giveNpcGift(p, r, npcId, itemId, pos, meView, CONFIG, Date.now(), npcPos);
  if (out.ok) {
    out.events = fixNpcEvents(out.events, r, p.id);
    out.events.push(...repEvents(p, addRep(p, REP_POINTS.npc_gift, 'npc_gift')));
    saveSoon();
  }
  return out;
}

export function claimGift(p, r, giftId) {
  const out = claimNpcGift(p, r, giftId, meView);
  if (out.ok) {
    out.events = fixNpcEvents(out.events, r, p.id);
    saveSoon();
  }
  return out;
}

export function party(p, r) {
  const out = hostParty(p, r, meView, CONFIG);
  if (out.ok) {
    out.events = fixNpcEvents(out.events, r, p.id);
    saveSoon();
  }
  return out;
}

export function advanceNpcDay(p, r, days = 1) {
  const events = advanceNpcDays(p, r, days, meView, Date.now());
  saveSoon();
  return { ok: true, events: fixNpcEvents(events, r, p.id) };
}

export function npcMeta() {
  return {
    giftItems: GIFT_ORDER.map(id => GIFT_ITEMS[id]),
    craftGiftItems: CRAFT_GIFT_ORDER.map(id => CRAFT_GIFT_ITEMS[id]),
    partyCost: PARTY_COST, partyBoost: PARTY_BOOST, templateCount: NPC_TEMPLATES.length,
    tiers: TIERS, affinityMin: AFFINITY_MIN, affinityMax: AFFINITY_MAX,
    friendAt: FRIEND_AT, moveOutAt: MOVE_OUT_AT,
    dailyTalkCap: DAILY_TALK_CAP, dailyCapMsg: DAILY_CAP_MSG, letterRewardAt: LETTER_REWARD_AT,
    lettersTotal: NPC_TEMPLATES.length, requestsPerDay: REQUESTS_PER_DAY
  };
}

export { townhallView };

/* ---------- 시간 경과 처리(도착·귀환·노드 리스폰) ---------- */
export function tick() {
  const now = Date.now();
  const events = [];
  for (const r of Object.values(STATE.rooms)) {
    for (const p of Object.values(r.players)) {
      const run = p.scout.run;
      if (run && !run.arrived && now >= run.arriveAt) {
        run.arrived = true;
        const target = r.players[run.toId];
        if (target) {
          events.push({ room: r.code, toPlayer: target.id, msg: { t: 'scout-arrived', fromId: p.id, fromNick: p.nick, avatar: p.avatar, endAt: run.endAt } });
          events.push({ room: r.code, toPlayer: target.id, msg: { t: 'toast', text: `✉️ ${p.nick}의 소식꾼이 도착했어요! 캐릭터를 눌러 인사해 보세요.`, kind: 'good' } });
          events.push({ room: r.code, toPlayer: target.id, msg: { t: 'village', village: villageView(r, target.id) } });
        }
        events.push({ room: r.code, toPlayer: p.id, msg: { t: 'toast', text: `✉️ 소식꾼이 ${run.toNick} 마을에 도착했어요.`, kind: 'good' } });
        saveSoon();
      }
      if (run && now >= run.endAt) {
        resetDaily(p);
        const coinsWanted = 20 + crypto.randomInt(0, 21);
        const matsWanted = 12 + crypto.randomInt(0, 17);
        const coinGive = Math.min(coinsWanted, Math.max(0, CONFIG.dailyDispatchCoin - p.scout.daily.coin));
        p.scout.daily.coin += coinGive;
        const coinGiveOut = jobBuffs.coinGain(p, coinGive);
        p.coins += coinGiveOut;

        const matBudget = Math.max(0, CONFIG.dailyDispatchMat - p.scout.daily.mat);
        const matGive = Math.min(matsWanted, matBudget);
        p.scout.daily.mat += matGive;
        const kinds = ['wood', 'seed', 'stone'];
        const split = { wood: 0, seed: 0, stone: 0 };
        for (let i = 0; i < matGive; i++) split[kinds[crypto.randomInt(0, 3)]] += 1;
        Object.entries(split).forEach(([k, v]) => addMats(p, k, v));

        let rare = 0;
        if (crypto.randomInt(0, 100) < 15) { rare = 1; p.rare += 1; }

        const news = {
          id: crypto.randomUUID().slice(0, 8),
          at: now,
          toId: run.toId,
          toNick: run.toNick,
          greets: run.greets,
          rumor: RUMORS[crypto.randomInt(0, RUMORS.length)],
          preset: r.players[run.toId]?.preset || 'river',
          reward: { coins: coinGiveOut, mats: split, rare }
        };
        p.scout.news = [...(p.scout.news || []), news].slice(-8);
        p.scout.run = null;
        saveSoon();

        events.push({ room: r.code, toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
        events.push({ room: r.code, toPlayer: p.id, msg: { t: 'scout-returned', news } });
        events.push({
          room: r.code, toPlayer: p.id,
          msg: { t: 'toast', text: `🏠 소식꾼 귀환! ${run.toNick} 마을 소식과 🪙${coinGiveOut} · 자재 ${matGive}${rare ? ' · 💠희귀' : ''}`, kind: 'good' }
        });
        const target = r.players[run.toId];
        if (target) events.push({ room: r.code, toPlayer: target.id, msg: { t: 'village', village: villageView(r, target.id) } });
      }
    }

    // 노드 리스폰
    if (r.respawns.length) {
      const remain = [];
      const changed = new Set();
      for (const rs of r.respawns) {
        if (now >= rs.at) {
          const owner = r.players[rs.ownerId];
          if (owner) {
            const kind = ['wood', 'seed', 'stone'][crypto.randomInt(0, 3)];
            owner.map.nodes[rs.idx] = kind;
            changed.add(owner.id);
          }
        } else remain.push(rs);
      }
      r.respawns = remain;
      for (const ownerId of changed) {
        const owner = r.players[ownerId];
        events.push({ room: r.code, toPlace: ownerId, msg: { t: 'nodes', ownerId, nodes: owner.map.nodes } });
      }
    }

    // 주민 NPC: 호감도 +50 선 proactive 대화·선물, 다음 날 빈집 이사 오기
    const npcEvents = tickNpcs(r, now, meView, CONFIG);
    for (const ev of npcEvents) events.push(fixNpcEvent(ev, r, null));
  }
  return events;
}

export { pushSysChat };

/* =========================================================
   Phase 9 — 신규 6종 기능(싱글 3 · 협동 3) + 명성/꾸미기 서버 규칙·이벤트
   ========================================================= */
function repEvents(p, res) {
  const out = [];
  if (res && res.leveled) {
    out.push({ toPlayer: p.id, msg: { t: 'rep-up', rep: repView(p), levelsUp: res.levelsUp, unlocks: res.unlocks, title: res.title, rewards: res.rewards || null, rewardList: res.rewardList || [] } });
    out.push({ toPlayer: p.id, msg: { t: 'toast', text: levelUpText(res), kind: 'good' } });
  }
  return out;
}
/** 다른 시스템(협동·방문 등)에서 명성 점수를 더한다 — 이벤트 배열을 돌려준다 */
export function noteRep(p, n, reason = '') {
  if (!n) return [];
  return repEvents(p, addRep(p, n, reason));
}

/* ---------- 🎣 S1. 포롱 낚시 일지 ---------- */
export function rodAction(p, r, action) {
  const out = rodBuy(p, action);
  if (!out.ok) return out;
  saveSoon();
  const lv = out.level;
  const text = out.action === 'buy'
    ? `🎣 ${lv.emoji} ${lv.name} 구매! 이제 물가에서 찌를 던질 수 있어요. (물 타일을 탭!)`
    : `✨ 낚싯대 강화! Lv.${lv.level} ${lv.name} — 타이밍 바 구간이 넓어지고 희귀 물고기 확률 UP!`;
  return {
    ok: true, action: out.action, rod: out.rod, level: lv,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'fishing', fishing: fishingView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text, kind: 'good' } }
    ]
  };
}

export function fishCast(p, r, pos, env = {}) {
  const out = fishCastStart(p, pos, env);
  if (!out.ok) return out;
  /* Phase 11: 🍳 '행운의 낚시' 버프 + 물길지기(낚시 성공률 +15%) — 성공 구간 확대 */
  const zMul = fishZoneMul(p) * jobBuffs.fishingSuccessMul(p);
  if (zMul > 1) {
    out.cast.zoneHalf = Math.min(0.34, Math.round(out.cast.zoneHalf * zMul * 1000) / 1000);
    if (p.fishing && p.fishing.cast) p.fishing.cast.zoneHalf = out.cast.zoneHalf;
  }
  saveSoon();
  return {
    ok: true, cast: out.cast,
    events: [
      { toPlayer: p.id, msg: { t: 'fish-cast', cast: out.cast } },
      { toPlayer: p.id, msg: { t: 'fishing', fishing: fishingView(p) } }
    ]
  };
}

export function fishReel(p, r, castId, posMsg) {
  const out = fishReelResolve(p, castId, posMsg);
  if (!out.ok) return out;
  const events = [];
  if (!out.success) {
    events.push({ toPlayer: p.id, msg: { t: 'fish-result', success: false, castId: out.castId, dist: out.dist, zoneHalf: out.zoneHalf } });
    events.push({ toPlayer: p.id, msg: { t: 'toast', text: '💦 앗! 물고기가 미끼만 물고 도망갔어요!', kind: 'bad' } });
    return { ok: true, success: false, events };
  }
  const f = out.fish;
  const repRes = addRep(p, REP_POINTS.fish_catch + (out.isNew ? REP_POINTS.fish_new : 0), out.isNew ? 'fish_new' : 'fish_catch');
  saveSoon();
  const bonusParts = [];
  if (out.isNew) bonusParts.push(`🆕 도감 등록!`);
  if (out.trophy) bonusParts.push('🏆 대물!');
  if (out.bonusCoins) bonusParts.push(`🪙+${out.bonusCoins}`);
  if (out.newRecord && !out.isNew) bonusParts.push(`📏 최고 크기 ${out.size}cm!`);
  const toastTxt = `${out.trophy ? '🏆' : '🎣'} ${f.emoji} ${f.name} ${out.size}cm 낚았다! (${f.rarityEmoji} ${f.rarityLabel})${bonusParts.length ? ' · ' + bonusParts.join(' · ') : ''}`;
  events.push({ toPlayer: p.id, msg: { t: 'fish-result', success: true, castId: out.castId, fish: f, size: out.size, isNew: out.isNew, newRecord: out.newRecord, record: out.record, prevBest: out.prevBest, trophy: out.trophy, bonusCoins: out.bonusCoins, habitat: out.habitat } });
  events.push({ toPlayer: p.id, msg: { t: 'fishing', fishing: fishingView(p) } });
  events.push({ toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
  events.push({ toPlayer: p.id, msg: { t: 'toast', text: toastTxt, kind: 'good' } });
  events.push(...repEvents(p, repRes));
  return { ok: true, success: true, fish: f, size: out.size, isNew: out.isNew, trophy: out.trophy, bonusCoins: out.bonusCoins, events };
}

export function fishSellMsg(p, r, fishId, n) {
  const out = fishSell(p, fishId, n);
  if (!out.ok) return out;
  saveSoon();
  return {
    ok: true, coins: out.coins, unit: out.unit, count: out.count,
    events: [
      { toPlayer: p.id, msg: { t: 'fishing', fishing: fishingView(p) } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🐟 ${out.emoji} ${out.name} ×${out.count} 판매! 🪙+${out.coins}`, kind: 'good' } }
    ]
  };
}

export function fishGiftNpc(p, r, npcId, fishId, pos, npcPos = null) {
  const sp = FISH_BY_ID[String(fishId || '')];
  if (!sp) return { ok: false, error: '알 수 없는 생선이에요.' };
  const fish = { id: sp.id, name: sp.name, emoji: sp.emoji, lovers: sp.lovers };
  const out = giveNpcFishGift(p, r, npcId, fish, pos, meView, CONFIG, Date.now(), npcPos);
  if (!out.ok) return out;
  out.events = out.events || [];
  out.events.push(...repEvents(p, addRep(p, REP_POINTS.npc_gift + (out.favorite ? 1 : 0), 'npc_fish')));
  out.events.push({ toPlayer: p.id, msg: { t: 'fishing', fishing: fishingView(p) } });
  saveSoon();
  return out;
}

/* ---------- 🦋 S3. 계절 생물 도감 ---------- */
export function creatureObserveMsg(p, r, payload, pos) {
  const out = creatureObserve(p, p.map, payload || {}, pos);
  if (!out.ok) return out;
  const repRes = addRep(p, REP_POINTS.creature_observe + (out.isNew ? REP_POINTS.creature_new : 0), out.isNew ? 'creature_new' : 'creature_observe');
  saveSoon();
  const events = [
    { toPlayer: p.id, msg: { t: 'creature-result', ok: true, species: out.species, first: out.first, isNew: out.isNew, seeds: out.seeds, rareSeeds: out.rareSeeds, repeatCapped: out.repeatCapped, rewardText: out.rewardText, x: Number(payload.x), y: Number(payload.y), speciesCount: out.speciesCount, total: out.total } },
    { toPlayer: p.id, msg: { t: 'creatures', creatures: creatureView(p) } },
    { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
    { toPlayer: p.id, msg: { t: 'toast', text: out.first
      ? `🦋 ${out.species.emoji} ${out.species.name} 관찰! 🆕 도감 등록${out.rewardText ? ' · ' + out.rewardText : ''}`
      : (out.repeatCapped ? `🦋 ${out.species.name} 관찰! (오늘 반복 보상은 다 받았어요)` : `🦋 ${out.species.name} 관찰! ${out.rewardText}`), kind: 'good' } },
    ...repEvents(p, repRes)
  ];
  return { ok: true, ...out, events };
}

/* ---------- 🏡 S2. 명성 · 꾸미기 소품 ---------- */
export function decorPlaceMsg(p, r, item, x, y, rot = 0) {
  const out = decorPlace(p, item, x, y, Date.now(), rot);
  if (!out.ok) return out;
  saveSoon();
  const it = out.item;
  return {
    ok: true, decor: out.decor,
    events: [
      { toPlace: p.id, msg: { t: 'decor', ownerId: p.id, decor: decorView(p), placedBy: p.nick } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🎀 ${it.emoji} ${it.name} 배치! (풀밭 타일 위)`, kind: 'good' } }
    ]
  };
}
export function decorMoveMsg(p, r, id, x, y, rot = null) {
  const out = decorMove(p, id, x, y, rot);
  if (!out.ok) return out;
  if (out.unchanged) return { ok: true, unchanged: true, decor: out.decor, events: [] };
  saveSoon();
  return {
    ok: true, decor: out.decor,
    events: [
      { toPlace: p.id, msg: { t: 'decor', ownerId: p.id, decor: decorView(p), placedBy: p.nick } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🎀 ${out.item ? out.item.emoji + ' ' + out.item.name : '소품'} 옮겼어요!`, kind: 'good' } }
    ]
  };
}
export function decorRotateMsg(p, r, id, rot = null) {
  const out = decorRotate(p, id, rot);
  if (!out.ok) return out;
  saveSoon();
  return {
    ok: true, decor: out.decor,
    events: [
      { toPlace: p.id, msg: { t: 'decor', ownerId: p.id, decor: decorView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🔄 ${out.item ? out.item.emoji + ' ' + out.item.name : '소품'} 방향 회전!`, kind: '' } }
    ]
  };
}
export function decorToggleMsg(p, r, id) {
  const out = decorToggleActive(p, id);
  if (!out.ok) return out;
  saveSoon();
  const def = out.item, on = out.decor.active;
  return {
    ok: true, decor: out.decor,
    events: [
      { toPlace: p.id, msg: { t: 'decor', ownerId: p.id, decor: decorView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${def ? def.emoji + ' ' + def.name : '소품'} ${on ? '켜짐 ✨' : '꺼짐 🌙'}`, kind: on ? 'good' : '' } }
    ]
  };
}
export function decorRemoveMsg(p, r, id) {
  const out = decorRemove(p, id);
  if (!out.ok) return out;
  saveSoon();
  return {
    ok: true, decor: out.decor,
    events: [
      { toPlace: p.id, msg: { t: 'decor', ownerId: p.id, decor: decorView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🎀 ${out.item ? out.item.emoji + ' ' + out.item.name : '소품'} 회수!`, kind: '' } }
    ]
  };
}

/* ---------- 🏗️ C1. 함께 짓는 마을 랜드마크 ---------- */
export function landmarkStartMsg(p, r, type) {
  const out = landmarkStart(p, type);
  if (!out.ok) return out;
  saveSoon();
  const def = out.def;
  return {
    ok: true, def, view: out.view,
    events: [
      { toPlace: p.id, msg: { t: 'landmark', ownerId: p.id, landmark: out.view, started: true } },
      { toPlace: p.id, msg: { t: 'toast', text: `🏗️ ${def.emoji} ${def.name} 공사 시작! 광장 한쪽에 기초를 닦아요 — 다 함께 재료를 보태 주세요!`, kind: 'good' } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } }
    ]
  };
}

export function landmarkContributeMsg(actor, owner, kind) {
  const out = landmarkContribute(owner, actor, kind);
  if (!out.ok) return out;
  const events = [];
  const def = out.def;
  events.push({ toPlace: owner.id, msg: { t: 'landmark', ownerId: owner.id, landmark: out.view, contributed: { byId: actor.id, byNick: actor.nick, kind: out.bundle.kind, pts: out.pts, capped: out.capped }, completed: out.completed } });
  events.push({ toPlayer: actor.id, msg: { t: 'you', me: meView(actor) } });
  if (out.completed) {
    events.push({ toPlace: owner.id, msg: { t: 'landmark-confetti', ownerId: owner.id, type: def.id, x: LANDMARK_SITE.x, y: LANDMARK_SITE.y, byNick: actor.nick } });
    events.push({ toPlace: owner.id, msg: { t: 'toast', text: `🎉 ${def.emoji} ${def.name} 완성! 함께 지어 주셔서 고마워요 — 참여자 모두에게 칭호 '${def.title}'와 ${def.souvenir.emoji} ${def.souvenir.name}을(를) 드려요!`, kind: 'good' } });
  } else if (out.capped) {
    events.push({ toPlayer: actor.id, msg: { t: 'toast', text: `🤝 90% 달성! 마지막 10%는 2명 이상이 함께해야 완성할 수 있어요. 친구를 불러 주세요!`, kind: '' } });
  } else {
    events.push({ toPlayer: actor.id, msg: { t: 'toast', text: `🏗️ ${def.name} 공사에 ${out.bundle.icon} ${out.bundle.label} 보탬! (진행 ${out.progress}%)`, kind: 'good' } });
  }
  events.push(...repEvents(actor, addRep(actor, REP_POINTS.coop_landmark + (out.completed ? REP_POINTS.coop_landmark_done : 0), out.completed ? 'coop_landmark_done' : 'coop_landmark')));
  if (out.completed) {
    addNews(owner, 'landmark', def.emoji, `함께 지은 ${def.name} 완성! ${actor.nick} 님이 마지막 망치를 들었어요. 칭호 '${def.title}' · ${def.souvenir.name} 증정!`);
  }
  saveSoon();
  return { ok: true, ...out, events };
}

/** 완성 랜드마크의 칭호·기념품을 참여자에게 지급 (1인 1회) */
export function grantLandmarkReward(owner, player) {
  const l = ensureLandmark(owner);
  if (l.status !== 'done' || !l.type) return null;
  if (l.rewarded.includes(player.id)) return null;
  l.rewarded.push(player.id);
  const def = LANDMARKS[l.type];
  player.souvenirs = Array.isArray(player.souvenirs) ? player.souvenirs : [];
  if (!player.souvenirs.some(s => s.id === def.souvenir.id)) {
    player.souvenirs.push({ ...def.souvenir, landmark: def.name, at: Date.now() });
  }
  player.title = def.title;
  const repRes = addRep(player, REP_POINTS.coop_landmark_done, 'coop_landmark_done');
  return { title: def.title, souvenir: { ...def.souvenir }, landmark: { id: def.id, name: def.name, emoji: def.emoji }, repRes };
}

/* ---------- 🎨 C2. 광장 벽화 ---------- */
function addMuralGuestbook(owner, actor, entry, kind) {
  ensureCoopState(owner);
  const title = entry.theme?.title || '오늘의 벽화';
  const msg = kind === 'complete'
    ? `🎨 광장 벽화 '${title}' 완성! (${entry.painters.map(x => x.nick).join(' · ')})`
    : `🎨 광장 벽화 '${title}' 저장 (${actor.nick})`;
  owner.coop.guestbook.push({ id: 'gb_' + crypto.randomUUID().slice(0, 8), at: Date.now(), date: entry.date, nick: actor.nick, playerId: actor.id, stamp: '🎨', msg });
  if (owner.coop.guestbook.length > 60) owner.coop.guestbook.splice(0, owner.coop.guestbook.length - 60);
  addNews(owner, 'mural', '🎨', kind === 'complete'
    ? `광장 벽화 '${title}'를 모두 함께 완성했어요! (${entry.painters.map(x => x.nick).join(' · ')})`
    : `${actor.nick} 님이 광장 벽화 '${title}'를 앨범에 저장했어요.`);
}

export function muralPaintMsg(owner, actor, cells) {
  const out = muralApplyPaint(owner, actor, cells);
  if (!out.ok) return out;
  const events = [
    { toPlace: owner.id, msg: { t: 'mural', ownerId: owner.id, mural: out.view, byNick: actor.nick, changed: out.changed, completedNow: out.completedNow } }
  ];
  if (out.completedNow && out.entry) {
    addMuralGuestbook(owner, actor, out.entry, 'complete');
    events.push({ toPlace: owner.id, msg: { t: 'coop-guestbook', villageKey: null, guestbook: guestbookView(owner) } });
    events.push({ toPlace: owner.id, msg: { t: 'toast', text: `🎉 광장 벽화 '${out.entry.theme?.title || ''}' 완성! 방명록과 벽화 앨범에 기록했어요!`, kind: 'good' } });
    events.push(...repEvents(actor, addRep(actor, 5, 'coop_mural_complete')));
  }
  events.push({ toPlayer: actor.id, msg: { t: 'you', me: meView(actor) } });
  saveSoon();
  return { ok: true, ...out, events };
}

export function muralSaveMsg(owner, actor) {
  const out = muralSaveSnapshot(owner, actor);
  if (!out.ok) return out;
  addMuralGuestbook(owner, actor, out.entry, 'save');
  const m = ensureMural(owner);
  const today = kstDate();
  let repRes = { gain: 0, leveled: false };
  if (m.rewardDate !== today) { m.rewardDate = today; repRes = addRep(actor, 2, 'coop_mural_save'); }
  const events = [
    { toPlace: owner.id, msg: { t: 'mural', ownerId: owner.id, mural: out.view, byNick: actor.nick, savedEntry: out.entry } },
    { toPlace: owner.id, msg: { t: 'coop-guestbook', villageKey: null, guestbook: guestbookView(owner) } },
    { toPlace: owner.id, msg: { t: 'toast', text: `💾 광장 벽화 '${out.entry.theme?.title || ''}'를 벽화 앨범과 방명록에 저장했어요!`, kind: 'good' } },
    { toPlayer: actor.id, msg: { t: 'you', me: meView(actor) } },
    ...repEvents(actor, repRes)
  ];
  saveSoon();
  return { ok: true, ...out, events };
}

/* ---------- 🎵 C3. 포롱 가든 비트 ---------- */
export function beatStartMsg(owner, occupants) {
  const out = beatStart(owner, occupants);
  if (!out.ok) return out;
  saveSoon();
  return { ok: true, game: out.game, view: out.view };
}
export function beatHitMsg(owner, actor, gameId, lane) {
  const out = beatHit(owner, actor, gameId, lane);
  if (!out.ok) return out;
  return { ok: true, ...out };
}
export function beatFinishTick(owner, occupants, now = Date.now()) {
  const out = beatTick(owner, occupants, now);
  if (!out.ended) return out;
  saveSoon();
  return out;
}

/* =========================================================
   Phase 9 추가 — 🧺 오늘의 시세·친구 가판대 · 🎆 주말 축제 · 🐾 따라다니는 펫
   ========================================================= */
/* ---------- 🧺 시세 직접 판매 ---------- */
export function marketSellMsg(p, r, kind, key, qty) {
  const out = marketSell(p, kind, key, qty);
  if (!out.ok) return out;
  /* Phase 11: 🍳 '시세 호황' 버프 — 판매 코인 추가 */
  const buffCoins = Math.round(out.coins * (marketBuffMul(p) - 1));
  if (buffCoins > 0) { p.coins = (p.coins || 0) + buffCoins; out.coins += buffCoins; out.buffCoins = buffCoins; }
  saveSoon();
  const boostTxt = out.boosted ? ` (오늘의 시세 ×${out.mult})` : '';
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'market', market: marketView(), daily: marketDailyView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🧺 ${out.item.emoji} ${out.item.name} ×${out.count} 시세 판매! 🪙+${out.coins}${boostTxt}${buffCoins ? ` · 🪙 시세 호황 +${buffCoins}` : ''} (오늘 ${out.sellUsed}/${out.sellLimit})`, kind: 'good' } }
    ]
  };
}

/* ---------- 🧺 친구 가판대: 주인 진열 · 회수 ---------- */
export function stallListMsg(p, r, kind, key, qty) {
  const out = stallList(p, kind, key, qty);
  if (!out.ok) return out;
  saveSoon();
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlace: p.id, msg: { t: 'stall', ownerId: p.id, stall: stallView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🧺 가판대에 ${out.item.emoji} ${out.item.name} ×${out.qty} 올렸어요! 친구가 사 가면 오늘 시세로 코인이 들어와요. (오늘 등록 ${out.listUsed}/${out.listLimit})`, kind: 'good' } }
    ]
  };
}
export function stallUnlistMsg(p, r, id) {
  const out = stallUnlist(p, id);
  if (!out.ok) return out;
  saveSoon();
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlace: p.id, msg: { t: 'stall', ownerId: p.id, stall: stallView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🧺 가판대에서 ${out.item.emoji} ${out.item.name} ×${out.qty}을(를) 내렸어요.`, kind: '' } }
    ]
  };
}

/* ---------- 🧺 친구 가판대: 방문객 구매 (가격은 항상 오늘 시세 · 서버 계산) ---------- */
export function stallBuyMsg(owner, buyer, listingId, qty, ownerRoomCode) {
  const out = stallBuy(owner, buyer, listingId, qty);
  if (!out.ok) return out;
  /* Phase 11: 🍳 '시세 호황' 버프 — 판매자(가판대 주인) 코인 추가 (씨앗 상인·황금 드래곤 보정은 stallBuy 안에서 반영) */
  const paid = out.paid ?? out.total;
  const sellerBase = out.sellerTotal ?? out.total;
  const buffCoins = Math.round(sellerBase * (marketBuffMul(owner) - 1));
  if (buffCoins > 0) { owner.coins = (owner.coins || 0) + buffCoins; out.buffCoins = buffCoins; out.sellerCoins = owner.coins; }
  out.total = sellerBase + buffCoins;
  saveSoon();
  const boostTxt = out.boosted ? ` ×${out.mult}` : '';
  const events = [
    { toPlayer: buyer.id, msg: { t: 'you', me: meView(buyer) } },
    { toPlayer: buyer.id, msg: { t: 'market', market: marketView(), daily: marketDailyView(buyer) } },
    { toPlayer: buyer.id, msg: { t: 'toast', text: `🧺 ${owner.nick}님 가판대에서 ${out.item.emoji} ${out.item.name} ×${out.count} 구매! 🪙-${paid}${boostTxt}`, kind: 'good' } },
    { toPlayer: owner.id, room: ownerRoomCode, msg: { t: 'you', me: meView(owner) } },
    { toPlayer: owner.id, room: ownerRoomCode, msg: { t: 'toast', text: `🧺 가판대 판매! ${out.buyerNick} 님이 ${out.item.emoji} ${out.item.name} ×${out.count}을(를) 샀어요 · 🪙+${out.total}${buffCoins ? ` (시세 호황 +${buffCoins})` : ''}`, kind: 'good' } }
  ];
  return { ok: true, ...out, events };
}

/* ---------- 🎆 마을회관 주말 축제 (수동 시작) ---------- */
export function festivalStartMsg(owner, actor) {
  const out = festivalStart(owner, actor);
  if (!out.ok) return out;
  addNews(owner, 'festival', '🎆', `${actor.nick} 님이 주말 축제 불꽃놀이를 시작했어요! 28초 47발 불꽃놀이가 밤하늘을 밝혀요.`);
  const repRes = addRep(actor, 5, 'festival_host');
  saveSoon();
  return {
    ok: true, ...out,
    events: [
      { toPlace: owner.id, msg: { t: 'festival', ownerId: owner.id, festival: festivalStatus(owner), started: true, by: actor.nick } },
      { toPlace: owner.id, msg: { t: 'toast', text: `🎆 주말 축제가 시작됐어요! ${actor.nick} 님이 불꽃놀이를 열었어요 — 왼쪽 위 🎆 버튼으로 28초 불꽃놀이를 즐겨 보세요!`, kind: 'good' } },
      ...repEvents(actor, repRes)
    ]
  };
}

/* ---------- 🐾 따라다니는 펫 3종 ---------- */
export function petBuyMsg(p, r, petId) {
  const out = buyPet(p, petId);
  if (!out.ok) return out;
  saveSoon();
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'pets', pets: petView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${out.pet.emoji} ${out.pet.name} 입양! (-🪙${out.pet.price}) ${out.autoEquipped ? '바로 뒤따라와요!' : '⚙️ 설정에서 바꿔 낄 수 있어요.'}`, kind: 'good' } }
    ]
  };
}
export function petEquipMsg(p, r, petId) {
  const out = equipPet(p, petId);
  if (!out.ok) return out;
  saveSoon();
  const eq = out.equipped ? PETS[out.equipped] : null;
  const txt = eq ? `${eq.emoji} ${eq.name}와(과) 함께 걸어요!` : '🐾 펫을 잠시 쉬게 했어요.';
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'pets', pets: petView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: txt, kind: 'good' } }
    ]
  };
}


/* =========================================================
   Phase 11 — 🍳 포롱 마을 요리·찻집 / 🛍️ 포롱 주간 플리마켓 / ✉️ 마을 우체국·타임캡슐
   (독립 모듈 cooking.js · flea.js · postoffice.js 를 기존 규칙·이벤트에 연결하는 최소 래퍼)
   ========================================================= */
export const TEAHOUSE_SITE = { ...V3_LOTS.teahouse };          // 🍳 찻집 — 북동 구역 (31,19)
export const POST_SITE = { x: V3_LOTS.post.x, y: V3_LOTS.post.y };   // ✉️ 우체국 — 북서 구역 (15,19)
export const FLEA_SITE = V3_LOTS.flea;                          // 🛍️ 플리마켓 광장 — 남서 구역
export const V3_SITES = {
  teahouse: { x: V3_LOTS.teahouse.x, y: V3_LOTS.teahouse.y },
  post: { x: V3_LOTS.post.x, y: V3_LOTS.post.y },
  capsule: { x: 13, y: 20 },
  flea: { owner: { ...V3_LOTS.flea.owner }, sign: { ...V3_LOTS.flea.sign }, guests: V3_LOTS.flea.guests.map(s => ({ ...s })) }
};
export {
  COOK_CONFIG, COOK_RECIPES, COOK_BY_ID, COOK_CATEGORIES, COOK_CATEGORY_ORDER, COOK_TIERS, BUFF_TYPES, BUFF_ORDER, SPOT_KINDS, SPOT_RULES,
  cookingMeta, cookingView, FLEA, BARTER_ITEMS, fleaMeta, fleaStatus, fleaPublicView, fleaView, fleaTick, fleaCheer, fleaDailyView,
  POST, postMeta, postView, postSummary, postDailyView, capsuleList, capsuleReadyCount, capsuleLeftText
};

function v3FindPlayer(id) {
  const pid = String(id || '');
  if (!pid) return null;
  for (const r of Object.values(STATE.rooms || {})) {
    for (const p of Object.values(r.players || {})) {
      if (p.id === pid) return { player: p, roomCode: r.code, room: r };
    }
  }
  return null;
}
export { v3FindPlayer };

/* ---------- 🍳 요리 · 찻집 ---------- */
export function cookDishMsg(p, r, id, now = Date.now()) {
  const out = cookDish(p, id, now);
  if (!out.ok) return out;
  const repRes = addRep(p, out.first ? 3 : 1, out.first ? 'cook_new' : 'cook');
  saveSoon();
  const rc = out.recipe, bt = BUFF_TYPES[rc.buff.type];
  const secTxt = Math.max(1, Math.round(rc.buff.ms / 60));
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'cooking', cooking: cookingView(p, now) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🍳 ${rc.emoji} ${rc.name} 완성!${out.first ? ' 🆕 도감 등록!' : ''} (보관 ${out.count}개 · ${bt.emoji} ${bt.name} +${rc.buff.pct}% ${secTxt}분)`, kind: 'good' } },
      ...repEvents(p, repRes)
    ]
  };
}

/** 🍳 먹기 — 꾸미기 소품 곁이면 소품 버프, 찻집 부지 근처면 '찻집 자리' 버프 */
export function eatDishMsg(p, r, id, pos, decor, now = Date.now()) {
  let spot = findNearbySpot(decor || [], pos);
  const px = pos && Number.isFinite(Number(pos.x)) ? Number(pos.x) : null;
  const py = pos && Number.isFinite(Number(pos.y)) ? Number(pos.y) : null;
  if (px !== null && py !== null) {
    const d = Math.hypot((TEAHOUSE_SITE.x + 0.5) - px, (TEAHOUSE_SITE.y + 0.5) - py);
    const th = { ...SPOT_KINDS.table, site: 'teahouse' };
    if (d <= COOK_CONFIG.spotRangeTiles && (!spot || (th.pctAdd || 0) >= (spot.pctAdd || 0))) spot = th;
  }
  const out = eatDish(p, id, spot, now);
  if (!out.ok) return out;
  saveSoon();
  const b = out.buff, bt = BUFF_TYPES[b.type];
  const secTxt = Math.max(1, Math.round((b.totalMs || 0) / 60000));
  const parts = [`${bt.emoji} ${bt.name} +${b.pct}% ${secTxt}분`];
  if (b.type2) parts.push(`${BUFF_TYPES[b.type2].emoji} ${BUFF_TYPES[b.type2].name} +${b.pct2}%`);
  const spotTxt = out.spot ? ` · ${out.spot.tag} (효과 +${out.spot.pctAdd}% · 지속 ×${out.spot.durMul})` : '';
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'cooking', cooking: cookingView(p, now) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `😋 ${out.recipe.emoji} ${out.recipe.name} 냠냠! ${parts.join(' · ')}${spotTxt}`, kind: 'good' } },
      { toPlace: p.id, msg: { t: 'v3-fx', kind: 'taste', byId: p.id, emoji: out.recipe.emoji, x: px, y: py } }
    ]
  };
}

/** 🍳 요리 판매 — 보관함의 요리를 코인으로 (허브 요리사 +15% · 황금 드래곤 +30%) */
export function sellDishMsg(p, r, id, now = Date.now()) {
  const out = sellDish(p, id, now);
  if (!out.ok) return out;
  saveSoon();
  const rc = out.recipe;
  const buffPct = Math.round((jobBuffs.dishSellMul(p) - 1) * 100);
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'cooking', cooking: cookingView(p, now) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🪙 ${rc.emoji} ${rc.name} 판매! 🪙+${out.coins}${buffPct ? ` (판매가 +${buffPct}%)` : ''}`, kind: 'good' } }
    ]
  };
}

/** 🍳 주민 NPC에게 요리 대접 */
export function serveNpcDishMsg(p, r, npcId, id, pos, now = Date.now()) {
  const recipe = COOK_BY_ID[String(id || '')];
  if (!recipe) return { ok: false, code: 'no-dish', error: '알 수 없는 요리예요.' };
  const npc = (p.npcs || []).find(n => n.id === String(npcId || ''));
  if (!npc) return { ok: false, code: 'no-npc', error: '그 주민은 지금 마을에 없어요.' };
  const tpl = templateOf(npc);
  const info = dishNpcServeInfo(tpl.id, recipe.id);
  if (!info) return { ok: false, code: 'no-dish', error: '알 수 없는 요리예요.' };
  const out = giveNpcDishGift(p, r, npcId, { id: recipe.id, name: recipe.name, emoji: recipe.emoji, delta: info.delta, favorite: info.favorite, line: info.line }, pos, meView, CONFIG, now);
  if (!out.ok) return out;
  const repRes = addRep(p, 3, 'serve_npc');
  saveSoon();
  out.events.push({ toPlayer: p.id, msg: { t: 'cooking', cooking: cookingView(p, now) } });
  out.events.push(...repEvents(p, repRes));
  return out;
}

/** 🍳 같은 마을 친구에게 요리 대접 */
export function serveFriendDishMsg(p, target, id, owner, ownerRoomCode, targetRoomCode, now = Date.now()) {
  const out = serveDishFriend(p, target, id, now);
  if (!out.ok) return out;
  addRep(p, COOK_CONFIG.serveFriendRep, 'serve_friend');
  addRep(target, COOK_CONFIG.serveFriendRep, 'serve_friend');
  saveSoon();
  const rc = out.recipe;
  const ownerPlace = owner ? owner.id : p.id;
  const tRoom = targetRoomCode ? { room: targetRoomCode } : {};
  const events = [
    { toPlayer: p.id, msg: { t: 'cooking', cooking: cookingView(p, now) } },
    { toPlayer: p.id, msg: { t: 'toast', text: `🍵 ${out.targetNick} 님에게 ${rc.emoji} ${rc.name} 대접! (오늘 ${out.used}/${out.limit})`, kind: 'good' } },
    { toPlayer: target.id, ...tRoom, msg: { t: 'treat-in', fromId: p.id, fromNick: p.nick, recipeId: rc.id, name: rc.name, emoji: rc.emoji, treat: out.treat } },
    { toPlayer: target.id, ...tRoom, msg: { t: 'cooking', cooking: cookingView(target, now) } },
    { toPlayer: target.id, ...tRoom, msg: { t: 'toast', text: `🍽️ ${p.nick} 님이 ${rc.emoji} ${rc.name}을(를) 대접했어요! 보관함에서 먹어 보세요 😋`, kind: 'good' } },
    { toPlayer: target.id, ...tRoom, msg: { t: 'you', me: meView(target) } },
    { toPlace: ownerPlace, room: ownerRoomCode, msg: { t: 'v3-fx', kind: 'serve', byId: p.id, toId: target.id, emoji: rc.emoji } }
  ];
  return { ok: true, ...out, events };
}

export function treatReadMsg(p, now = Date.now()) {
  const n = markTreatRead(p, now);
  if (!n) return { ok: true, n: 0, events: [] };
  return { ok: true, n, events: [{ toPlayer: p.id, msg: { t: 'cooking', cooking: cookingView(p, now) } }] };
}

/* ---------- 🛍️ 주간 플리마켓 ---------- */
export function fleaListMsg(p, r, kind, key, qty, wantKind, wantKey, wantQty, now = Date.now()) {
  const out = fleaList(p, kind, key, qty, wantKind, wantKey, wantQty, now);
  if (!out.ok) return out;
  saveSoon();
  const l = out.listing;
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🧺 물물교환 등록! ${l.emoji} ${l.name} ×${l.qty} ↔ ${l.want.emoji} ${l.want.name} ×${l.want.qty} (오늘 ${out.listUsed}/${out.listLimit})`, kind: 'good' } }
    ]
  };
}

export function fleaUnlistMsg(p, r, id) {
  const out = fleaUnlist(p, id);
  if (!out.ok) return out;
  saveSoon();
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🧺 물물교환에서 ${out.item ? out.item.emoji + ' ' + out.item.name : '물건'}을(를) 내렸어요.`, kind: '' } }
    ]
  };
}

export function fleaExchangeMsg(seller, buyer, id, owner, sellerRoomCode, buyerRoomCode, ownerRoomCode, now = Date.now()) {
  const out = fleaExchange(seller, buyer, id, now);
  if (!out.ok) return out;
  const repB = addRep(buyer, FLEA.offerRep, 'flea_exchange');
  const repS = addRep(seller, FLEA.offerRep, 'flea_exchange');
  saveSoon();
  const ownerPlace = owner ? owner.id : seller.id;
  const sRoom = sellerRoomCode ? { room: sellerRoomCode } : {};
  const events = [
    { toPlayer: buyer.id, msg: { t: 'you', me: meView(buyer) } },
    { toPlayer: buyer.id, msg: { t: 'toast', text: `🧺 물물교환 성사! ${out.gave.emoji} ${out.gave.name} ×${out.gave.qty} ↔ ${out.got.emoji} ${out.got.name} ×${out.got.qty} (${out.ownerNick}님과)`, kind: 'good' } },
    { toPlayer: seller.id, ...sRoom, msg: { t: 'you', me: meView(seller) } },
    { toPlayer: seller.id, ...sRoom, msg: { t: 'toast', text: `🧺 물물교환 성사! ${out.buyerNick} 님이 ${out.gave.emoji} ${out.gave.name} ×${out.gave.qty}을(를) 주고 ${out.got.emoji} ${out.got.name} ×${out.got.qty}을(를) 가져갔어요!`, kind: 'good' } },
    { toPlace: ownerPlace, room: ownerRoomCode, msg: { t: 'flea-fx', kind: 'barter', byNick: buyer.nick, emoji: out.got.emoji, x: FLEA.ownerSlot.x, y: FLEA.ownerSlot.y } },
    ...repEvents(buyer, repB),
    ...repEvents(seller, repS).map(ev => (seller.id !== buyer.id && sellerRoomCode ? { ...ev, room: sellerRoomCode } : ev))
  ];
  return { ok: true, ...out, events };
}

/** 🛍️ 플리마켓 가판대(주인 또는 같은 마을 방문객)에서 코인으로 사기 — Phase 9 stallBuy 규칙 재사용 + 시세 호황 버프 */
export function fleaBuyMsg(seller, buyer, owner, id, qty, sellerRoomCode, buyerRoomCode, ownerRoomCode, now = Date.now()) {
  const out = stallBuy(seller, buyer, id, qty);
  if (!out.ok) return out;
  const paid = out.paid ?? out.total;
  const sellerBase = out.sellerTotal ?? out.total;
  const buffCoins = Math.round(sellerBase * (marketBuffMul(seller, now) - 1));
  if (buffCoins > 0) { seller.coins = (seller.coins || 0) + buffCoins; out.buffCoins = buffCoins; out.sellerCoins = seller.coins; }
  out.total = sellerBase + buffCoins;
  const repS = addRep(seller, FLEA.offerRep, 'flea_sale');
  saveSoon();
  const ownerPlace = owner ? owner.id : seller.id;
  const sRoom = sellerRoomCode ? { room: sellerRoomCode } : {};
  const events = [
    { toPlayer: buyer.id, msg: { t: 'you', me: meView(buyer) } },
    { toPlayer: buyer.id, msg: { t: 'market', market: marketView(), daily: marketDailyView(buyer) } },
    { toPlayer: buyer.id, msg: { t: 'toast', text: `🧺 ${seller.nick}님 가판대에서 ${out.item.emoji} ${out.item.name} ×${out.count} 구매! 🪙-${paid}`, kind: 'good' } },
    { toPlayer: seller.id, ...sRoom, msg: { t: 'you', me: meView(seller) } },
    { toPlayer: seller.id, ...sRoom, msg: { t: 'toast', text: `🧺 가판대 판매! ${out.buyerNick} 님이 ${out.item.emoji} ${out.item.name} ×${out.count}을(를) 샀어요 · 🪙+${out.total}${buffCoins ? ` (시세 호황 +${buffCoins})` : ''}`, kind: 'good' } },
    { toPlace: ownerPlace, room: ownerRoomCode, msg: { t: 'flea-fx', kind: 'sold', byNick: buyer.nick, emoji: out.item.emoji, x: FLEA.ownerSlot.x, y: FLEA.ownerSlot.y } },
    ...repEvents(seller, repS).map(ev => (seller.id !== buyer.id && sellerRoomCode ? { ...ev, room: sellerRoomCode } : ev))
  ];
  return { ok: true, ...out, events };
}

export function fleaManualStartMsg(owner, actor, now = Date.now()) {
  const out = fleaManualStart(owner, actor, now);
  if (!out.ok) return out;
  addNews(owner, 'flea', '🎪', `${actor.nick} 님이 주간 플리마켓을 열었어요! ${Math.round(FLEA.manualMs / 60000)}분 동안 광장 가판대에서 물물교환·이웃 장터를 즐겨요.`);
  const repRes = addRep(actor, 3, 'flea_host');
  saveSoon();
  return { ok: true, ...out, events: [{ toPlayer: actor.id, msg: { t: 'you', me: meView(actor) } }, ...repEvents(actor, repRes)] };
}

/* ---------- ✉️ 마을 우체국 · 타임캡슐 ---------- */
export function postSendMsg(sender, r, recipient, recipientRoomCode, payload, now = Date.now()) {
  const out = sendLetter(sender, recipient, payload, now);
  if (!out.ok) return out;
  saveSoon();
  const rRoom = recipientRoomCode ? { room: recipientRoomCode } : {};
  const events = [
    { toPlayer: sender.id, msg: { t: 'post', post: postView(sender, now), refresh: true } },
    { toPlayer: sender.id, msg: { t: 'you', me: meView(sender) } },
    { toPlayer: sender.id, msg: { t: 'toast', text: `📮 ${recipient.nick} 님에게 편지를 보냈어요!${out.hasGift ? ` (${out.entry.gift.emoji} ${out.entry.gift.name} ×${out.entry.gift.qty} 동봉)` : ''}`, kind: 'good' } }
  ];
  if (recipient && recipient.id !== sender.id) {
    events.push({ toPlayer: recipient.id, ...rRoom, msg: { t: 'post-in', entry: out.entry, summary: postSummary(recipient, now), fromNick: sender.nick, hasGift: out.hasGift } });
    events.push({ toPlayer: recipient.id, ...rRoom, msg: { t: 'you', me: meView(recipient) } });
    events.push({ toPlayer: recipient.id, ...rRoom, msg: { t: 'toast', text: `💌 ${sender.nick} 님이 편지를 보냈어요!${out.hasGift ? ` ${out.entry.gift.emoji} ${out.entry.gift.name} 선물이 들어 있어요.` : ''}`, kind: 'good' } });
  }
  return { ok: true, ...out, events };
}

export function postReadMsg(p, id, now = Date.now()) {
  const out = readLetter(p, id, now, (pid) => { const f = v3FindPlayer(pid); return f ? f.player : null; });
  if (!out.ok) return out;
  saveSoon();
  const events = [{ toPlayer: p.id, msg: { t: 'post', post: postView(p, now), refresh: true } }];
  const f = v3FindPlayer(out.entry.fromId);
  if (f && f.player.id !== p.id) events.push({ toPlayer: f.player.id, room: f.roomCode, msg: { t: 'post-sent-read', id: out.entry.id, byNick: p.nick } });
  return { ok: true, ...out, events };
}

export function postClaimMsg(p, id, now = Date.now()) {
  const out = postClaimGift(p, id, now);
  if (!out.ok) return out;
  const repRes = addRep(p, POST.repGiftClaim, 'post_gift');
  saveSoon();
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'post', post: postView(p, now), refresh: true } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🎁 편지에 담긴 ${out.gift.emoji} ${out.gift.name} ×${out.gift.qty}을(를) 받았어요!`, kind: 'good' } },
      ...repEvents(p, repRes)
    ]
  };
}

export function postDeleteMsg(p, id) {
  const out = deleteLetter(p, id);
  if (!out.ok) return out;
  saveSoon();
  return {
    ok: true, ...out,
    events: [
      { toPlayer: p.id, msg: { t: 'post', post: postView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: '🗑 편지를 정리했어요.', kind: '' } }
    ]
  };
}

export function capsuleBuryMsg(owner, actor, payload, ownerRoomCode, now = Date.now()) {
  const out = buryCapsule(owner, actor, payload, now);
  if (!out.ok) return out;
  const repRes = addRep(actor, POST.repBury, 'capsule_bury');
  addNews(owner, 'post', '⏳', `${actor.nick} 님이 타임캡슐 '${out.capsule.title}'을(를) 묻었어요! ${capsuleLeftText(out.capsule.remainingMs)} 뒤에 함께 열어 봐요.`);
  saveSoon();
  return {
    ok: true, ...out,
    events: [
      { toPlace: owner.id, room: ownerRoomCode, msg: { t: 'toast', text: `⏳ 타임캡슐 '${out.capsule.title}'을(를) 묻었어요! ${capsuleLeftText(out.capsule.remainingMs)} 뒤에 열려요. 함께 있는 친구는 한 줄 쪽지를 더할 수 있어요!`, kind: 'good' } },
      { toPlayer: actor.id, msg: { t: 'you', me: meView(actor) } },
      ...repEvents(actor, repRes)
    ]
  };
}

export function capsuleNoteMsg(owner, actor, id, text, ownerRoomCode, now = Date.now()) {
  const out = addCapsuleNote(owner, actor, id, text, now);
  if (!out.ok) return out;
  saveSoon();
  return {
    ok: true, ...out,
    events: [
      { toPlace: owner.id, room: ownerRoomCode, msg: { t: 'toast', text: `✍️ ${actor.nick} 님이 타임캡슐 '${out.capsule.title}'에 한 줄을 더했어요!`, kind: 'good' } },
      { toPlayer: actor.id, msg: { t: 'you', me: meView(actor) } }
    ]
  };
}

export function capsuleOpenMsg(owner, actor, id, ownerRoomCode, now = Date.now()) {
  const out = openCapsule(owner, actor, id, (pid) => { const f = v3FindPlayer(pid); return f ? f.player : null; }, now);
  if (!out.ok) return out;
  if (out.already) return { ok: true, ...out, events: [] };
  const events = [];
  for (const pt of out.participants) {
    const f = v3FindPlayer(pt.id);
    if (!f) continue;
    const repRes = addRep(f.player, POST.repOpen, 'capsule_open');
    const isActor = f.player.id === actor.id;
    if (!isActor) {
      events.push({ toPlayer: f.player.id, room: f.roomCode, msg: { t: 'post-in', entry: { id: 'cp_' + out.capsule.id, kind: 'capsule', fromNick: actor.nick, text: out.line, capsuleId: out.capsule.id }, summary: postSummary(f.player, now), fromNick: actor.nick, silent: true, capsule: true } });
      events.push({ toPlayer: f.player.id, room: f.roomCode, msg: { t: 'you', me: meView(f.player) } });
      events.push({ toPlayer: f.player.id, room: f.roomCode, msg: { t: 'toast', text: `⏳ 타임캡슐 '${out.capsule.title}'이(가) 열렸어요! 우편함에서 함께 확인해 보세요 💌`, kind: 'good' } });
    }
    const reps = repEvents(f.player, repRes);
    events.push(...reps.map(ev => (isActor ? ev : { ...ev, room: f.roomCode })));
  }
  ensureCoopState(owner);
  owner.coop.guestbook.push({
    id: 'gb_' + crypto.randomUUID().slice(0, 8), at: now, date: kstDate(), nick: actor.nick, playerId: actor.id, stamp: '⏳',
    msg: `⏳ 타임캡슐 '${out.capsule.title}' 열림! (${out.participants.map(x => x.nick).join(' · ')})`
  });
  if (owner.coop.guestbook.length > 60) owner.coop.guestbook.splice(0, owner.coop.guestbook.length - 60);
  addNews(owner, 'post', '⏳', `타임캡슐 '${out.capsule.title}'이(가) 열렸어요! ${actor.nick} 님이 봉인을 풀었어요. "${out.capsule.text}"`);
  saveSoon();
  events.push({ toPlace: owner.id, room: ownerRoomCode, msg: { t: 'coop-guestbook', villageKey: null, guestbook: guestbookView(owner) } });
  events.push({ toPlace: owner.id, room: ownerRoomCode, msg: { t: 'toast', text: `⏳ 타임캡슐 '${out.capsule.title}'이(가) 열렸어요! "${out.capsule.text}"`, kind: 'good' } });
  events.push({ toPlayer: actor.id, msg: { t: 'you', me: meView(actor) } });
  return { ok: true, ...out, events };
}

/* ---------- 계정 로그인 (개인 로그인 · 플레이어별 서버 분리 저장) ----------
   계정은 기존 플레이어(마을·재화·주민 신뢰)를 가리키고, 비밀번호는 scrypt 해시로만 저장한다.
   다른 기기에서 로그인하면 같은 플레이어 토큰으로 이어서 입장한다. */
export const VISIT_POLICIES = {
  look: { key: 'look', label: '구경만', emoji: '👀', desc: '방문자는 걷고 채팅만 할 수 있어요' },
  play: { key: 'play', label: '함께 놀기', emoji: '🤝', desc: '품앗이·채집·협동 미션을 함께해요' },
  decorate: { key: 'decorate', label: '꾸미기 돕기', emoji: '🎀', desc: '함께 놀기에 더해 꾸미기까지 도와요' }
};
function cleanAccountId(id) { return String(id || '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '').slice(0, 24); }
function hashPw(password, salt) { return crypto.scryptSync(String(password), salt, 64).toString('hex'); }
export function registerAccount({ accountId, password, token, room }) {
  const id = cleanAccountId(accountId);
  if (id.length < 3) return { ok: false, code: 'bad-id', error: '아이디는 영문·숫자 3자 이상으로 정해 주세요.' };
  if (String(password || '').length < 6) return { ok: false, code: 'bad-pw', error: '비밀번호는 6자 이상으로 정해 주세요.' };
  if (!STATE.accounts) STATE.accounts = {};
  if (STATE.accounts[id]) return { ok: false, code: 'exists', error: '이미 있는 아이디예요. 로그인해 주세요.' };
  const found = findPlayer(room, token);
  if (!found.player) return { ok: false, code: 'no-player', error: '먼저 마을에 입장한 뒤 계정을 만들어 주세요.' };
  if (found.player.accountId) return { ok: false, code: 'linked', error: '이미 계정이 연결된 마을이에요.' };
  const salt = crypto.randomBytes(16).toString('hex');
  STATE.accounts[id] = { id, salt, hash: hashPw(password, salt), playerId: found.player.id, roomCode: found.room.code, createdAt: new Date().toISOString() };
  found.player.accountId = id;
  saveNow();
  return { ok: true, accountId: id, nick: found.player.nick };
}
export function loginAccount({ accountId, password }) {
  const id = cleanAccountId(accountId);
  const acc = STATE.accounts && STATE.accounts[id];
  if (!acc) return { ok: false, code: 'no-account', error: '그런 아이디가 없어요.' };
  const hash = hashPw(password || '', acc.salt);
  const a = Buffer.from(hash), b = Buffer.from(acc.hash);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, code: 'bad-pw', error: '비밀번호가 맞지 않아요.' };
  const room = getRoom(acc.roomCode);
  const player = room && room.players[acc.playerId];
  if (!player) return { ok: false, code: 'gone', error: '연결된 마을을 찾을 수 없어요.' };
  return { ok: true, accountId: id, token: player.token, room: room.code, nick: player.nick };
}
/* 방문 정책 변경 (내 마을) */
export function setVisitPolicy(p, policy) {
  if (!VISIT_POLICIES[policy]) return { ok: false, error: '방문 정책을 골라 주세요.' };
  p.visitPolicy = policy; saveSoon();
  return { ok: true, visitPolicy: policy, me: meView(p) };
}
/* 채팅 신고·차단 */
export function reportChat(p, r, msgId) {
  const m = (r.chats || []).find(x => x.id === msgId);
  if (!m || m.kind === 'sys') return { ok: false, error: '신고할 메시지를 찾을 수 없어요.' };
  if (m.from === p.id) return { ok: false, error: '내 메시지는 신고할 수 없어요.' };
  if (!Array.isArray(STATE.reports)) STATE.reports = [];
  if (STATE.reports.some(x => x.msgId === msgId && x.by === p.id)) return { ok: false, error: '이미 신고했어요.' };
  STATE.reports.push({ msgId, by: p.id, target: m.from, text: String(m.text || '').slice(0, 120), at: Date.now() });
  if (STATE.reports.length > 500) STATE.reports.splice(0, STATE.reports.length - 500);
  const count = STATE.reports.filter(x => x.target === m.from && Date.now() - x.at < 86400000).length;
  saveSoon();
  return { ok: true, count };
}
export function setChatBlock(p, targetId, block) {
  if (!targetId || targetId === p.id) return { ok: false, error: '차단할 상대를 골라 주세요.' };
  if (!Array.isArray(p.blockedIds)) p.blockedIds = [];
  p.blockedIds = block ? [...new Set([...p.blockedIds, targetId])] : p.blockedIds.filter(x => x !== targetId);
  saveSoon();
  return { ok: true, blockedIds: [...p.blockedIds], me: meView(p) };
}
