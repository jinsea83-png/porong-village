/* 포롱 온실 마을 — 게임 상태/규칙 (서버 권위)
   방(가족 코드) · 플레이어 · 마을 지형 · 재화 · 테라포밍 · 소식꾼 파견 · 채팅 · 이용시간 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  MAP_N, MAP_TILES, BLOCK, blockCount, blockTiles, blockProtected,
  PRESETS, PRESET_ORDER, OPS, MAT_INFO, generateVillage, waterRatio, countWater, idxOf, inMap
} from './terrain.js';
import { checkChat, translate, translationFor, LANGS } from './filter.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DATA_FILE = process.env.DATA_FILE || path.join(DATA_DIR, 'state.json');

export const CONFIG = {
  defaultRoom: 'HAJUN-HOME',
  maxPlayers: 8,
  harvestCooldownMs: Number(process.env.HARVEST_COOLDOWN_SEC || 90) * 1000,
  nodeRespawnMs: Number(process.env.NODE_RESPAWN_SEC || 30) * 1000,
  dispatchArriveMs: Number(process.env.DISPATCH_ARRIVE_SEC || 6) * 1000,
  dispatchDurationMs: Number(process.env.DISPATCH_DURATION_SEC || 180) * 1000,
  dispatchCost: 30,
  dailyCoinExchange: 200,
  dailyDispatchMat: 60,
  dailyDispatchCoin: 75,
  gemPerCoin: 100,
  matPriceCoins: 60,
  matPerPurchase: 30
};

const ROLE_INFO = {
  dad: { label: '아빠', emoji: '👨', nick: '아빠', child: false },
  mom: { label: '엄마', emoji: '👩', nick: '엄마', child: false },
  hajun: { label: '하준이', emoji: '🧒', nick: '하준이', child: true },
  guest: { label: '게스트', emoji: '🙂', nick: '손님', child: false }
};

export { ROLE_INFO, PRESETS, PRESET_ORDER, OPS, MAT_INFO, LANGS };

/* ---------- 날짜(한국 시간) ---------- */
export function kstDate(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
export function kstMinutes(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const h = Number(parts.find(p => p.type === 'hour').value);
  const m = Number(parts.find(p => p.type === 'minute').value);
  return h * 60 + m;
}

/* ---------- 상태 저장 ---------- */
let STATE = null;
let saveTimer = null;

function emptyState() {
  return { v: 1, createdAt: new Date().toISOString(), rooms: {} };
}

export function loadState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (fs.existsSync(DATA_FILE)) {
      STATE = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      if (!STATE.rooms) STATE = emptyState();
    } else {
      STATE = emptyState();
    }
  } catch (e) {
    console.error('[porong] state load failed:', e.message);
    STATE = emptyState();
  }
  ensureRoom(CONFIG.defaultRoom, '하준이네 온실 마을');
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
      name: name || (c === CONFIG.defaultRoom ? '하준이네 온실 마을' : `${c} 마을`),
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

/* ---------- 플레이어 ---------- */
function newSeed() {
  return crypto.randomInt(1, 2 ** 31 - 1);
}

function freshPlayer(role, nick, avatar) {
  const info = ROLE_INFO[role] || ROLE_INFO.guest;
  const seed = newSeed();
  const preset = PRESET_ORDER[crypto.randomInt(0, PRESET_ORDER.length)];
  const map = generateVillage(preset, seed);
  return {
    id: role === 'guest' ? 'p_' + crypto.randomUUID().slice(0, 8) : 'p_' + role,
    token: crypto.randomUUID(),
    role,
    nick: (nick || info.nick).slice(0, 12),
    avatar: { skin: 0, outfit: 0, hat: 0, ...(avatar || {}) },
    lang: 'ko',
    autoTranslate: true,
    child: info.child,
    curfew: { hour: info.child ? 21 : 22, minute: 0, country: 'KR' },
    preset,
    seed,
    map,
    gems: 30,
    coins: 480,
    mats: { wood: 120, seed: 80, stone: 60 },
    rare: 0,
    exchange: { date: kstDate(), spent: 0 },
    harvestAt: 0,
    terra: { undo: null },
    scout: { run: null, daily: { date: kstDate(), mat: 0, coin: 0 }, news: [] },
    visited: {},
    createdAt: new Date().toISOString(),
    lastSeen: Date.now()
  };
}

export function joinRoom({ room, role, nick, avatar, token }) {
  const r = ensureRoom(room);
  const players = Object.values(r.players);

  // 토큰 재접속
  if (token) {
    const found = players.find(p => p.token === token);
    if (found) {
      found.lastSeen = Date.now();
      if (nick) found.nick = String(nick).slice(0, 12);
      if (avatar) found.avatar = { ...found.avatar, ...avatar };
      saveSoon();
      return { ok: true, player: found, room: r, resumed: true };
    }
  }

  const rl = ['dad', 'mom', 'hajun'].includes(role) ? role : 'guest';
  if (Object.keys(r.players).length >= CONFIG.maxPlayers) {
    return { ok: false, error: '이 방은 정원(8명)이 가득 찼어요.' };
  }
  if (rl !== 'guest') {
    const slot = r.players['p_' + rl];
    if (slot) {
      return {
        ok: false,
        code: 'role-taken',
        error: `${ROLE_INFO[rl].label} 자리는 이미 입장했어요. 다른 캐릭터를 골라 주세요.`
      };
    }
  }

  let finalNick = (nick || '').trim().slice(0, 12) || ROLE_INFO[rl].nick;
  if (rl === 'guest') {
    let i = 2;
    const base = finalNick;
    while (Object.values(r.players).some(p => p.nick === finalNick)) finalNick = `${base}${i++}`;
  }

  const p = freshPlayer(rl, finalNick, avatar);
  r.players[p.id] = p;
  saveSoon();

  pushSysChat(r, `${p.nick} 님이 마을에 들어왔어요.`);
  return { ok: true, player: p, room: r, resumed: false };
}

export function findPlayer(roomCode, playerIdOrToken) {
  const r = getRoom(roomCode);
  if (!r) return { room: null, player: null };
  const p = r.players[playerIdOrToken] || Object.values(r.players).find(x => x.token === playerIdOrToken) || null;
  return { room: r, player: p };
}

/* ---------- 뷰 ---------- */
export function meView(p) {
  return {
    id: p.id, nick: p.nick, role: p.role, avatar: p.avatar, lang: p.lang,
    autoTranslate: p.autoTranslate, child: p.child, curfew: p.curfew,
    gems: p.gems, coins: p.coins, mats: p.mats, rare: p.rare,
    preset: p.preset, presetName: PRESETS[p.preset]?.name || p.preset, seed: p.seed,
    water: Number(waterRatio(p.map.tiles).toFixed(3)),
    harvestAt: p.harvestAt,
    exchange: p.exchange,
    scout: {
      run: p.scout.run,
      daily: p.scout.daily,
      news: (p.scout.news || []).slice(-5)
    },
    canUndo: !!p.terra.undo,
    harvestCooldownMs: CONFIG.harvestCooldownMs
  };
}

export function publicPlayers(r) {
  return Object.values(r.players).map(p => ({
    id: p.id, nick: p.nick, role: p.role, avatar: p.avatar, child: p.child,
    preset: p.preset, presetName: PRESETS[p.preset]?.name || p.preset,
    villageName: `${p.nick}의 온실 마을`,
    scout: p.scout.run ? { toId: p.scout.run.toId, arriveAt: p.scout.run.arriveAt, endAt: p.scout.run.endAt, arrived: !!p.scout.run.arrived } : null
  }));
}

export function villageView(r, ownerId) {
  const p = r.players[ownerId];
  if (!p) return null;
  const scouts = Object.values(r.players)
    .filter(x => x.scout.run && x.scout.run.toId === ownerId && x.scout.run.arrived)
    .map(x => ({
      fromId: x.id, fromNick: x.nick, avatar: x.avatar,
      endAt: x.scout.run.endAt, greets: x.scout.run.greets || 0,
      greetedByMe: false
    }));
  return {
    ownerId: p.id,
    ownerNick: p.nick,
    villageName: `${p.nick}의 온실 마을`,
    preset: p.preset,
    presetName: PRESETS[p.preset]?.name || p.preset,
    presetEmoji: PRESETS[p.preset]?.emoji || '🌿',
    seed: p.seed,
    water: Number(waterRatio(p.map.tiles).toFixed(3)),
    map: p.map,
    scouts,
    blocks: blockCount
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
    room: { code: r.code, name: r.name },
    players: publicPlayers(r),
    place: place || p.id,
    village: villageView(r, place || p.id),
    chats: chatView(r),
    serverTime: Date.now(),
    config: {
      dispatchCost: CONFIG.dispatchCost,
      dispatchArriveMs: CONFIG.dispatchArriveMs,
      dispatchDurationMs: CONFIG.dispatchDurationMs,
      harvestCooldownMs: CONFIG.harvestCooldownMs,
      dailyCoinExchange: CONFIG.dailyCoinExchange,
      gemPerCoin: CONFIG.gemPerCoin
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
    role: p.role,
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

export function profile(p, patch) {
  if (patch.nick) p.nick = String(patch.nick).slice(0, 12);
  if (patch.avatar) p.avatar = { skin: 0, outfit: 0, hat: 0, ...p.avatar, ...patch.avatar };
  if (patch.lang && LANGS.includes(patch.lang)) p.lang = patch.lang;
  if (typeof patch.autoTranslate === 'boolean') p.autoTranslate = patch.autoTranslate;
  if (typeof patch.child === 'boolean') {
    p.child = patch.child;
    if (!p.child) p.curfew = { ...p.curfew, hour: 23, minute: 0 };
    else if (p.curfew.hour >= 23) p.curfew = { ...p.curfew, hour: 21, minute: 0 };
  }
  if (patch.curfew && Number.isFinite(patch.curfew.hour)) {
    p.curfew = { ...p.curfew, hour: Math.max(18, Math.min(23, Math.round(patch.curfew.hour))), minute: Number.isFinite(patch.curfew.minute) ? Math.max(0, Math.min(59, Math.round(patch.curfew.minute))) : 0 };
  }
  saveSoon();
  return meView(p);
}

/* ---------- 채집/수확 ---------- */
export function gather(p, r, idx) {
  const key = String(idx);
  if (!(key in p.map.nodes)) return { ok: false, error: '이미 채집했어요. 잠시 뒤 다시 자라요.' };
  const kind = p.map.nodes[key];
  const n = 1 + crypto.randomInt(0, 3);
  addMats(p, kind, n);
  delete p.map.nodes[key];
  r.respawns.push({ ownerId: p.id, idx: Number(idx), at: Date.now() + CONFIG.nodeRespawnMs });
  saveSoon();
  return {
    ok: true,
    kind, count: n,
    events: [
      { toPlace: p.id, msg: { t: 'nodes', ownerId: p.id, nodes: p.map.nodes } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${MAT_INFO[kind].icon} ${MAT_INFO[kind].name} +${n}`, kind: 'good' } }
    ]
  };
}

export function harvest(p, r) {
  const now = Date.now();
  if (p.harvestAt && now < p.harvestAt) {
    const left = Math.ceil((p.harvestAt - now) / 1000);
    return { ok: false, error: `온실이 쉬는 중이에요. ${left}초 뒤에 수확할 수 있어요.` };
  }
  p.harvestAt = now + CONFIG.harvestCooldownMs;
  const coins = 40;
  p.coins += coins;
  const give = { wood: 9, seed: 8, stone: 8 };
  Object.entries(give).forEach(([k, v]) => addMats(p, k, v));
  saveSoon();
  return {
    ok: true,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `🌾 온실 수확! 🪙40 · 🪵9 🌸8 🪨8`, kind: 'good' } },
      { toPlace: p.id, msg: { t: 'fx', ownerId: p.id, kind: 'harvest', by: p.nick } }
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
  if (blockProtected(bx, by)) return { ok: false, error: '유리 온실·광장 블록은 공사할 수 없어요. (보호 구역)' };

  const tiles = blockTiles(bx, by);
  const hasHouse = tiles.some(([x, y]) => p.map.decs.some(d => d.x === x && d.y === y && (d.type === 'house1' || d.type === 'house2')));
  if (hasHouse) return { ok: false, error: '주민 집이 있는 블록은 공사할 수 없어요.' };

  if (p.coins < op.coins) return { ok: false, error: `온실 코인이 부족해요. (필요 🪙${op.coins})` };
  if ((p.mats[op.mat] || 0) < op.matN) return { ok: false, error: `${MAT_INFO[op.mat].name}이(가) 부족해요. (필요 ${op.matN})` };

  // 물 비율 가드
  const before = countWater(p.map.tiles);
  const after = tiles.reduce((acc, [x, y]) => {
    const cur = p.map.tiles[idxOf(x, y)];
    const next = opKey === 'water' ? 'w' : opKey === 'land' ? (cur === 'w' ? 'g' : cur) : op.tile;
    return acc + (next === 'w' ? 1 : 0) - (cur === 'w' ? 1 : 0);
  }, before);

  const ratio = after / MAP_TILES;
  if (opKey === 'water' && ratio > 0.6) return { ok: false, error: '물 비율이 60%를 넘을 수 없어요. (지형 가드)' };
  if (opKey === 'land' && ratio < 0.2) return { ok: false, error: '물 비율이 20% 아래로 내려갈 수 없어요. (지형 가드)' };
  if (ratio > 0.6 || ratio < 0.2) return { ok: false, error: '물 비율 20~60%를 벗어나는 공사는 할 수 없어요.' };

  // 변경 대상 확인
  const changes = [];
  for (const [x, y] of tiles) {
    const i = idxOf(x, y);
    const cur = p.map.tiles[i];
    let next = op.tile;
    if (opKey === 'land') next = cur === 'w' ? 'g' : cur;
    if (opKey === 'path' && !(cur === 'g' || cur === 's')) continue;
    if (opKey === 'flower' && !(cur === 'g' || cur === 's' || cur === 'p')) continue;
    if (opKey === 'water' && cur === 'w') continue;
    if (cur === next) continue;
    changes.push({ i, from: cur, to: next, z: p.map.heights[i] });
  }
  if (!changes.length) return { ok: false, error: '이미 그 상태예요. 다른 블록을 골라 보세요.' };

  const undo = {
    bx, by, op: opKey,
    tiles: changes.map(c => ({ i: c.i, to: c.from, z: c.z })),
    decs: p.map.decs.filter(d => tiles.some(([x, y]) => x === d.x && y === d.y)),
    nodes: Object.entries(p.map.nodes).filter(([i]) => tiles.some(([x, y]) => idxOf(x, y) === Number(i))).map(([i, v]) => ({ i: Number(i), v }))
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
  p.terra.undo = undo;
  saveSoon();

  return {
    ok: true,
    events: [
      { toPlace: p.id, msg: { t: 'terra', ownerId: p.id, bx, by, op: opKey, tiles: changes.map(c => ({ i: c.i, t: c.to })), heights: p.map.heights, water: Number(waterRatio(p.map.tiles).toFixed(3)), by: p.nick } },
      { toPlace: p.id, msg: { t: 'mapmeta', ownerId: p.id, nodes: p.map.nodes, decs: p.map.decs } },
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `${op.icon} ${op.name} 완료! (-🪙${op.coins} -${MAT_INFO[op.mat].icon}${op.matN})`, kind: 'good' } }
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

/* ---------- 상점(모의 결제) ---------- */
const GEM_PACKS = [
  { id: 'g100', gems: 100, price: 1200 },
  { id: 'g300', gems: 330, price: 3300 },
  { id: 'g1000', gems: 1150, price: 9900 }
];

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
    const want = Math.min(200, Math.max(0, Number(arg) || 0));
    if (want <= 0) return { ok: false, error: '교환할 코인 수를 골라 주세요.' };
    const left = CONFIG.dailyCoinExchange - p.exchange.spent;
    if (left <= 0) return { ok: false, error: '오늘 코인 교환 한도(200🪙)를 다 썼어요. 내일 다시 오세요.' };
    const coins = Math.min(want, left);
    const gemCost = Math.ceil(coins / CONFIG.gemPerCoin);
    if (p.gems < gemCost) return { ok: false, error: `별빛 보석이 부족해요. (필요 ✦${gemCost})` };
    p.gems -= gemCost; p.coins += coins; p.exchange.spent += coins;
    saveSoon();
    return {
      ok: true, events: [
        { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
        { toPlayer: p.id, msg: { t: 'toast', text: `✦${gemCost} → 🪙${coins} 교환 완료 (오늘 ${p.exchange.spent}/200)`, kind: 'good' } }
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
  if (action === 'coupon') {
    const code = String(arg || '').trim().toUpperCase();
    p.coupons = p.coupons || {};
    if (code === 'PORONG') {
      if (p.coupons.PORONG) return { ok: false, error: '이미 사용한 쿠폰이에요.' };
      p.coupons.PORONG = true; p.gems += 50;
      saveSoon();
      return { ok: true, events: [{ toPlayer: p.id, msg: { t: 'you', me: meView(p) } }, { toPlayer: p.id, msg: { t: 'toast', text: '🎟 쿠폰 사용! ✦50', kind: 'good' } }] };
    }
    if (code === 'HAJUNHOME') {
      if (p.coupons.HAJUNHOME) return { ok: false, error: '이미 사용한 쿠폰이에요.' };
      p.coupons.HAJUNHOME = true; p.coins += 200;
      saveSoon();
      return { ok: true, events: [{ toPlayer: p.id, msg: { t: 'you', me: meView(p) } }, { toPlayer: p.id, msg: { t: 'toast', text: '🎟 쿠폰 사용! 🪙200', kind: 'good' } }] };
    }
    return { ok: false, error: '쿠폰 코드를 확인해 주세요. (테스트: PORONG / HAJUNHOME)' };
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
  if (!target) return { ok: false, error: '파견할 가족을 골라 주세요.' };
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
  p.coins += coinForHost;
  if (sender.scout.daily.coin < CONFIG.dailyDispatchCoin) {
    const give = Math.min(coinForSender, CONFIG.dailyDispatchCoin - sender.scout.daily.coin);
    sender.scout.daily.coin += give;
    sender.coins += give;
  }
  saveSoon();
  return {
    ok: true,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meView(p) } },
      { toPlayer: p.id, msg: { t: 'toast', text: `👋 ${sender.nick}의 소식꾼과 인사! ${MAT_INFO[matKind].icon}+${matN} 🪙+${coinForHost}`, kind: 'good' } },
      { toPlayer: p.id, msg: { t: 'village', village: villageView(r, p.id) } },
      { toPlayer: sender.id, msg: { t: 'you', me: meView(sender) } },
      { toPlayer: sender.id, msg: { t: 'scout-greeted', fromNick: p.nick, greets: run.greets, coin: coinForSender } },
      { toPlayer: sender.id, msg: { t: 'toast', text: `💌 ${p.nick} 님이 소식꾼에게 인사했어요. 🪙+${coinForSender}`, kind: 'good' } }
    ]
  };
}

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
        p.coins += coinGive;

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
          reward: { coins: coinGive, mats: split, rare }
        };
        p.scout.news = [...(p.scout.news || []), news].slice(-8);
        p.scout.run = null;
        saveSoon();

        events.push({ room: r.code, toPlayer: p.id, msg: { t: 'you', me: meView(p) } });
        events.push({ room: r.code, toPlayer: p.id, msg: { t: 'scout-returned', news } });
        events.push({
          room: r.code, toPlayer: p.id,
          msg: { t: 'toast', text: `🏠 소식꾼 귀환! ${run.toNick} 마을 소식과 🪙${coinGive} · 자재 ${matGive}${rare ? ' · 💠희귀' : ''}`, kind: 'good' }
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
  }
  return events;
}

/* ---------- 이용시간(어린이 모드) ---------- */
export function curfewInfo(p) {
  if (!p.child) return { limited: false };
  const now = new Date();
  const mins = kstMinutes(now);
  const curfewMins = p.curfew.hour * 60 + p.curfew.minute;
  const remain = curfewMins - mins;
  return {
    limited: true,
    curfew: `${String(p.curfew.hour).padStart(2, '0')}:${String(p.curfew.minute).padStart(2, '0')}`,
    remainMin: remain,
    minutesToWarn: 10
  };
}

export { pushSysChat };
