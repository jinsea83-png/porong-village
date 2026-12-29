/* 포롱 온실 마을 — 실시간 서버
   Express(정적 서빙 + REST) + ws(실시간 동기화) 단일 프로세스 */

import express from 'express';
import { WebSocketServer } from 'ws';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadState, saveNow, saveSoon, getState, getRoom, joinRoom, leaveRoom, findPlayer, snapshotFor, villageView,
  meView, say, gather, harvestTree, harvest, terraform, undo, shop, dispatch, greet, tick,
  profile, publicPlayers, CONFIG, PRESETS, PRESET_ORDER, OPS, MAT_INFO,
  STYLE_INFO, STYLE_ORDER, NICK_SUGGESTIONS, JOB_POOL,
  claimMission, checkIn, missionsView, gardenView, plantCrop, tendCrop, harvestCrop, harvestAllCrops,
  breedCrops, craftGift, greenhouseMeta, farmPlant, farmHarvest, speedUpCrop, speedUpFarm,
  setGreenhousePreset, upgradeGreenhouse, requestDeliver, requestClaim, requestsView, requestsMeta, lettersView,
  GH_LEVELS, GH_PRESETS, GH_PRESET_ORDER,
  bumpMission, CROPS, ATTEND_DAYS, GARDEN_PLOTS, RARE_BREEDS, CRAFT_RECIPES,
  talkNpc, chooseNpc, talkNpcAt, chooseNpcAt, giftNpc, claimGift, party, advanceNpcDay, npcMeta, townhallView,
  visitByCode, findPlayerByFriendCode, normalizeFriendCode, resolvePlace,
  registerAccount, loginAccount, setVisitPolicy, reportChat, setChatBlock, VISIT_POLICIES,
  rodAction, fishCast, fishReel, fishSellMsg, fishGiftNpc, creatureObserveMsg,
  decorPlaceMsg, decorMoveMsg, decorRemoveMsg, decorRotateMsg, decorToggleMsg, landmarkStartMsg, landmarkContributeMsg, grantLandmarkReward,
  muralPaintMsg, muralSaveMsg, beatStartMsg, beatHitMsg, beatFinishTick, noteRep,
  fishingMeta, creatureMeta, reputationMeta, landmarkMeta, muralMeta, beatMeta, beatView, muralView,
  FISH_TOTAL, CREATURE_TOTAL, BEAT, REP_POINTS, repView,
  marketMeta, festivalMeta, petsMeta, stallView, festivalStatus, marketView, marketDailyView, petView, equippedPetOf,
  marketSellMsg, stallListMsg, stallUnlistMsg, stallBuyMsg, festivalStartMsg, petBuyMsg, petEquipMsg,
  /* Phase 11 — 🍳 요리·찻집 · 🛍️ 주간 플리마켓 · ✉️ 우체국·타임캡슐 */
  TEAHOUSE_SITE, POST_SITE, V3_SITES, cookingMeta, fleaMeta, postMeta, fleaStatus, fleaView, fleaTick, fleaCheer, postView, postSummary, capsuleList, postDailyView,
  cookDishMsg, eatDishMsg, serveNpcDishMsg, serveFriendDishMsg, treatReadMsg, sellDishMsg,
  fleaListMsg, fleaUnlistMsg, fleaExchangeMsg, fleaBuyMsg, fleaManualStartMsg,
  postSendMsg, postReadMsg, postClaimMsg, postDeleteMsg, capsuleBuryMsg, capsuleNoteMsg, capsuleOpenMsg
} from './src/world.js';
import * as jobBuffs from './src/job_buffs.js';
import { FLEA } from './src/flea.js';
import { START_POS, MAP_N, MAP_TILES, blockCount } from './src/terrain.js';
import {
  COOP, coopMeta, coopView, missionNote, missionStart, missionTick, missionView, treasureOpen, treasureStart, treasureTick,
  waterApply, giftApply, guestbookView, photoStamp, npcAskCreate, npcAskAnswer,
  tutorialSetStep, tutorialComplete, tutorialSkip, tutorialView, TUTORIAL_REWARD_TEXT
} from './src/coop.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const PORT = Number(process.env.PORT || 4173);
/* Phase 11 기능 3종(🍳 요리·찻집 · 🛍️ 플리마켓·장터 · ✉️ 우체국·타임캡슐) — 기본 숨김.
   코드는 그대로 두고 이 플래그로만 켜고 끈다. 켜기: PHASE11_ENABLED=1 node server.js */
const PHASE11_ENABLED = /^(1|true|on|yes)$/i.test(String(process.env.PHASE11_ENABLED || '').trim());
const PHASE11_MSG_TYPES = new Set([
  'cook', 'cook_sell', 'eat_dish', 'serve_npc', 'serve_friend', 'treat_read',
  'flea', 'flea_list', 'flea_unlist', 'flea_exchange', 'flea_buy', 'flea_manual_start',
  'post', 'post_lookup', 'post_send', 'post_read', 'post_claim', 'post_delete',
  'capsule_bury', 'capsule_note', 'capsule_open'
]);

loadState();

app.use(express.json({ limit: '32kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

/* ---------- REST ---------- */
app.get('/api/health', (req, res) => {
  const state = getState();
  res.status(200).json({
    ok: true,
    status: 'healthy',
    app: 'porong-village',
    version: '1.0.0',
    time: new Date().toISOString(),
    uptimeSec: Math.round(process.uptime()),
    online: wss.clients.size,
    rooms: state ? Object.keys(state.rooms).length : 0,
    map: { n: MAP_N, tiles: MAP_TILES, blocks: blockCount }
  });
});

app.get('/api/meta', (req, res) => {
  res.json({
    ok: true,
    defaultRoom: CONFIG.defaultRoom,
    maxPlayers: CONFIG.maxPlayers,
    map: { n: MAP_N, tiles: MAP_TILES, blocks: blockCount },
    presets: PRESET_ORDER.map(k => ({ key: k, ...PRESETS[k] })),
    ops: Object.fromEntries(Object.entries(OPS).map(([k, v]) => [k, { ...v, matName: MAT_INFO[v.mat].name }])),
    styles: STYLE_ORDER.map(k => ({ key: k, ...STYLE_INFO[k] })),
    jobs: JOB_POOL,
    jobBuffs: jobBuffs.jobBuffsMeta(),
    crops: Object.values(CROPS),
    gardenPlots: GARDEN_PLOTS,
    greenhouse: greenhouseMeta(),
    ghLevels: Object.values(GH_LEVELS),
    ghPresets: GH_PRESET_ORDER.map(k => ({ key: k, ...GH_PRESETS[k] })),
    requests: requestsMeta(),
    attendDays: ATTEND_DAYS,
    nickSuggestions: NICK_SUGGESTIONS,
    npcs: npcMeta(),
    coop: coopMeta(),
    /* Phase 9 — 신규 6종 기능 메타 */
    fishing: fishingMeta(),
    nature: creatureMeta(),
    reputation: reputationMeta(),
    landmark: landmarkMeta(),
    mural: muralMeta(),
    beat: beatMeta(),
    /* Phase 9 추가 — 🧺 오늘의 시세·가판대 · 🎆 주말 축제 · 🐾 펫 */
    market: marketMeta(),
    festival: festivalMeta(),
    pets: petsMeta(),
    /* Phase 11 — 신규 3종 메타 (PHASE11_ENABLED=false 기본값이면 숨김) */
    features: { phase11: PHASE11_ENABLED },
    cooking: PHASE11_ENABLED ? cookingMeta() : null,
    flea: PHASE11_ENABLED ? fleaMeta() : null,
    post: PHASE11_ENABLED ? postMeta() : null,
    v3sites: PHASE11_ENABLED ? { teahouse: TEAHOUSE_SITE, post: POST_SITE, capsule: V3_SITES.capsule, flea: V3_SITES.flea } : null,
    config: {
      dispatchCost: CONFIG.dispatchCost,
      dispatchDurationMs: CONFIG.dispatchDurationMs,
      harvestCooldownMs: CONFIG.harvestCooldownMs,
      treeCooldownMs: CONFIG.treeCooldownMs,
      dailyCoinExchange: CONFIG.dailyCoinExchange
    }
  });
});

app.get('/api/room/:code', (req, res) => {
  const r = getRoom(req.params.code);
  if (!r) return res.status(404).json({ ok: false, error: '그런 방이 없어요.' });
  res.json({
    ok: true,
    code: r.code,
    name: r.name,
    maxPlayers: CONFIG.maxPlayers,
    players: Object.values(r.players).map(p => ({
      id: p.id, nick: p.nick, style: p.style,
      presetName: PRESETS[p.preset]?.name
    }))
  });
});

app.post('/api/join', (req, res) => {
  const { room, nick, style, avatar, job, token } = req.body || {};
  // 방 코드를 주지 않으면 이 유저만의 고유 마을이 자동으로 만들어진다. 방 코드를 직접 주면(테스트 호환·?room=CODE) 그 방으로.
  const out = joinRoom({ room, nick, style, avatar, job, token });
  if (!out.ok) {
    const status = out.code === 'token-expired' ? 404 : out.code === 'room-full' ? 409 : 400;
    return res.status(status).json(out);
  }
  const r = out.room;
  // 접속자에게 접속 정보 전달
  res.json({
    ok: true,
    token: out.player.token,
    playerId: out.player.id,
    room: { code: r.code, name: r.name, personal: !!r.personal },
    personal: !!out.personal,
    resumed: out.resumed,
    snapshot: snapshotFor(r, out.player, out.player.id)
  });
});

/* 계정 로그인 — 다른 기기에서도 내 마을 이어하기 */
app.post('/api/account/register', (req, res) => {
  const out = registerAccount(req.body || {});
  res.status(out.ok ? 200 : 400).json(out);
});
app.post('/api/account/login', (req, res) => {
  const out = loginAccount(req.body || {});
  res.status(out.ok ? 200 : 401).json(out);
});

app.post('/api/leave', (req, res) => {
  const { room, token } = req.body || {};
  const code = String(room || CONFIG.defaultRoom).toUpperCase();
  const out = leaveRoom(code, token);
  if (!out.ok) return res.status(out.code === 'token-expired' ? 404 : 400).json(out);

  // 접속 중인 소켓 정리 + 방에 알림
  const prs = presence.get(out.playerId);
  if (prs) {
    for (const sock of prs.sockets) {
      send(sock, { t: 'error', code: 'left', error: '마을에서 나왔어요.' });
      try { sock.close(); } catch (e) { /* ignore */ }
    }
    presence.delete(out.playerId);
    roomOf.delete(out.playerId);
  }
  const r = getRoom(code);
  if (r) {
    pushPresence();
    broadcastRoom(r.code, { t: 'toast', text: `${out.nick} 님이 마을을 나갔어요.` });
  }
  saveNow();
  res.json({ ok: true, playerId: out.playerId });
});

app.get('/api/friend/:code', (req, res) => {
  const code = normalizeFriendCode(req.params.code);
  const found = code ? findPlayerByFriendCode(code) : null;
  if (!found) return res.status(404).json({ ok: false, code: 'no-friend', error: '그 친구 코드를 찾을 수 없어요.' });
  const p = found.player;
  res.json({
    ok: true, code,
    room: found.room.code,
    nick: p.nick,
    presetName: PRESETS[p.preset]?.name || p.preset,
    villageName: `${p.nick}의 온실 마을`
  });
});

/* ---------- 동적 OG 메타가 들어간 첫 화면 ---------- */
const INDEX_HTML = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
function escAttr(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function publicBase(req) {
  if (process.env.PUBLIC_URL) return String(process.env.PUBLIC_URL).replace(/\/+$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  return `${proto}://${req.get('host')}`;
}
function renderIndex(req, res) {
  const code = normalizeFriendCode(req.query.visit || '');
  const base = publicBase(req);
  const ogImage = `${base}/assets/og-share.png`;
  let title = '포롱 온실 마을 — 함께 가꾸는 실시간 마을';
  let desc = '누구나 이름을 짓고 친구와 함께 가꾸는 초록빛 온실 정원. 친구 코드로 놀러 가고 주민과 인사해요!';
  let url = `${base}/`;
  const found = code ? findPlayerByFriendCode(code) : null;
  if (code) {
    url = `${base}/?visit=${encodeURIComponent(code)}`;
    if (found) {
      const nick = found.player.nick;
      const presetName = PRESETS[found.player.preset]?.name || '온실 마을';
      title = `🌿 ${nick}님의 포롱 온실 마을에 초대해요! (친구 코드 ${code})`;
      desc = `친구 코드 ${code} · ${nick}님의 '${presetName}' 마을에 놀러 가서 길을 걷고 주민과 인사해 보세요!`;
    } else {
      title = `포롱 온실 마을 — 친구 코드 ${code} 초대장`;
      desc = `친구 코드 ${code} 로 놀러 가요! 코드를 확인하고 초록빛 온실 마을에서 만나요.`;
    }
  }
  const meta = `
<meta property="og:type" content="website">
<meta property="og:site_name" content="포롱 온실 마을">
<meta property="og:title" content="${escAttr(title)}">
<meta property="og:description" content="${escAttr(desc)}">
<meta property="og:image" content="${escAttr(ogImage)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="${escAttr(url)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escAttr(title)}">
<meta name="twitter:description" content="${escAttr(desc)}">
<meta name="twitter:image" content="${escAttr(ogImage)}">
<meta name="description" content="${escAttr(desc)}">
`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  const flags = `<script>window.__PORONG_PHASE11__ = ${PHASE11_ENABLED ? 'true' : 'false'};</script>`;
  res.send(INDEX_HTML.replace('<!--OG_META-->', meta).replace('<!--FEATURE_FLAGS-->', flags));
}

/* 첫 화면(/)·index.html 은 항상 renderIndex 로 보내 기능 플래그 스크립트를 주입한다 */
app.get(['/', '/index.html'], renderIndex);
/* 정적 파일 */
app.use(express.static(path.join(__dirname, 'public'), {
  index: false,
  etag: true,
  maxAge: 0,
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
    // BGM 4종(정적 오디오)은 자주 바뀌지 않으므로 하루 동안 캐시해도 좋다
    else if (filePath.endsWith('.mp3')) res.setHeader('Cache-Control', 'public, max-age=86400');
  }
}));
app.get('*', renderIndex);

/* ---------- 실시간 ---------- */
/** playerId -> { place, x, y, dir, emote, moving, sockets:Set<ws> } */
const presence = new Map();
const roomOf = new Map(); // playerId -> roomCode

function presenceView(pid) {
  const pr = presence.get(pid);
  if (!pr) return null;
  const rc = roomOf.get(pid) || null;
  const rm = rc ? getRoom(rc) : null;
  const pl = rm && rm.players ? rm.players[pid] : null;
  return {
    id: pid, place: pr.place, room: rc,
    nick: pl ? pl.nick : '', style: pl ? pl.style : 'traveler', avatar: pl ? pl.avatar : null, job: pl ? (pl.job || '') : '',
    pet: pl ? equippedPetOf(pl) : null,
    x: +pr.x.toFixed(2), y: +pr.y.toFixed(2), dir: pr.dir, emote: pr.emote || null, moving: !!pr.moving
  };
}

/** 지금 접속 중인 모든 사람의 위치(마을 단위로 클라이언트가 걸러 쓴다 — 개인 마을 간 방문 협동용) */
function roomPresences() {
  const out = [];
  for (const [pid, pr] of presence) {
    if (pr.sockets.size > 0) out.push(presenceView(pid));
  }
  return out;
}

function send(ws, obj) {
  if (ws.readyState === 1) {
    try { ws.send(JSON.stringify(obj)); } catch (e) { /* ignore */ }
  }
}

function sendToPlayer(roomCode, pid, obj) {
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue;
    if (ws.playerId === pid && ws.roomCode === roomCode) send(ws, obj);
  }
}

function broadcastRoom(roomCode, obj, exceptWs) {
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue;
    if (ws.roomCode !== roomCode) continue;
    if (exceptWs && ws === exceptWs) continue;
    send(ws, obj);
  }
}

/* 마을(village) = "방코드:주인 playerId". 같은 방이면 place 가 그냥 playerId, 다른 방에서 놀러 왔으면 "방코드:playerId" */
function placeVkey(roomCode, placeId) {
  const s = String(placeId == null ? '' : placeId);
  const i = s.indexOf(':');
  if (i > 0) return `${s.slice(0, i).toUpperCase()}:${s.slice(i + 1)}`;
  return `${String(roomCode || '').toUpperCase()}:${s}`;
}
function canonicalPlaceOf(pid) {
  const pr = presence.get(pid);
  if (!pr) return null;
  const rc = roomOf.get(pid);
  if (!rc) return null;
  return placeVkey(rc, pr.place || pid);
}

/** 같은 마을에 있는 모든 접속 소켓에 보낸다 (같은 방 + 다른 방에서 놀러 온 사람 모두) */
function broadcastPlace(roomCode, placeId, obj, exceptWs) {
  const vkey = placeVkey(roomCode, placeId);
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue;
    if (exceptWs && ws === exceptWs) continue;
    if (canonicalPlaceOf(ws.playerId) === vkey) send(ws, obj);
  }
}

function sendToVillage(vkey, obj) {
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue;
    if (canonicalPlaceOf(ws.playerId) === vkey) send(ws, obj);
  }
}

/** 접속 중인 모두에게 각자의 홈 방 기준 players 와 함께 presence 를 보낸다 */
function pushPresence() {
  const pres = roomPresences();
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue;
    const r = getRoom(ws.roomCode);
    if (!r) continue;
    send(ws, { t: 'presence', presence: pres, players: publicPlayers(r) });
  }
}

/** 그 소켓이 지금 서 있는 마을 해석 — { homeRoom, room, owner, key, vkey, prs } */
function resolveSocketVillage(ws) {
  const pid = ws.playerId;
  const prs = presence.get(pid);
  const rc = roomOf.get(pid);
  const homeRoom = rc ? getRoom(rc) : null;
  if (!prs || !homeRoom) return null;
  const res = resolvePlace(homeRoom, prs.place || pid);
  if (!res || !res.owner) return null;
  return { homeRoom, homeRoomCode: homeRoom.code, prs, room: res.room, owner: res.owner, key: res.key, vkey: `${res.room.code}:${res.owner.id}` };
}

/** 한 마을(vkey)에 지금 접속해 있는 사람들 */
function occupantsOfVkey(vkey) {
  const out = [];
  for (const [pid, pr] of presence) {
    if (!pr || pr.sockets.size === 0) continue;
    if (canonicalPlaceOf(pid) !== vkey) continue;
    const rc = roomOf.get(pid);
    const hr = rc ? getRoom(rc) : null;
    const player = hr && hr.players ? hr.players[pid] : null;
    if (!player) continue;
    out.push({ id: pid, nick: player.nick, player, homeRoom: hr, homeRoomCode: hr.code, prs: pr, place: pr.place });
  }
  return out;
}

/** 마을 점유자 모두에게 각자의 화면 기준으로 village 뷰를 보낸다 */
function pushVillageToOccupants(vkey) {
  for (const o of occupantsOfVkey(vkey)) {
    const res = resolvePlace(o.homeRoom, o.place);
    if (!res) continue;
    sendToPlayer(o.homeRoomCode, o.id, { t: 'village', village: villageView(o.homeRoom, o.place) });
  }
}

/** 가벼운 협동 뷰(coop)만 다시 보내기 — 품앗이 물주기 대상·방명록·미션/보물 상태를 기존 점유자 화면에 맞춘다 */
function pushCoopToOccupants(vkey) {
  if (!vkey) return;
  for (const o of occupantsOfVkey(vkey)) {
    const res = resolvePlace(o.homeRoom, o.place);
    if (!res || !res.owner) continue;
    sendToPlayer(o.homeRoomCode, o.id, { t: 'coop', coop: coopView(res.owner) });
  }
}
function pushCoopForSocket(ws) {
  const v = resolveSocketVillage(ws);
  if (v) pushCoopToOccupants(v.vkey);
}

/* 🧺 가판대 뷰를 마을 점유자(같은 방·다른 방 놀러 온 손님 모두)에게 보낸다 */
function pushStallToVillage(vkey, owner) {
  const st = stallView(owner);
  for (const o of occupantsOfVkey(vkey)) sendToPlayer(o.homeRoomCode, o.id, { t: 'stall', ownerId: owner.id, stall: st });
}
/* 🛍️ Phase 11 — 주간 플리마켓 뷰(점유자별 mine 구분) 푸시 · 반응 시그니처 캐시 */
function fleaOccupantsMapped(vkey) {
  return occupantsOfVkey(vkey).map(o => ({ id: o.id, nick: o.nick, player: o.player }));
}
function fleaPayload(v, viewerId) {
  return fleaView(v.owner, fleaOccupantsMapped(v.vkey), viewerId, Date.now());
}
function pushFleaToVillage(vkey, owner) {
  const occ = occupantsOfVkey(vkey);
  if (!occ.length) return;
  const mapped = fleaOccupantsMapped(vkey);
  for (const o of occ) sendToPlayer(o.homeRoomCode, o.id, { t: 'flea', ownerId: owner.id, flea: fleaView(owner, mapped, o.id, Date.now()) });
}
function fleaSigOf(vkey, owner) {
  const fv = fleaView(owner, fleaOccupantsMapped(vkey), null, Date.now());
  const g = fv.guests.map(x => `${x.ownerId}:${x.stall.listings.length}:${x.barters.length}`).join(',');
  return `${fv.open ? 1 : 0}|${fv.reason}|${fv.reason === 'forced' ? '' : fv.until}|${fv.ownerStall.listings.length}|${fv.ownerBarters.length}|${g}|${fv.ownerDaily.listUsed}|${fv.ownerDaily.exchangeUsed}`;
}
const fleaCache = new Map();
/* 🎆 축제 상태 서명 — 바뀌었을 때만 마을에 알린다 */
const festivalCache = new Map();
function festSig(f) { return `${f.active ? 1 : 0}|${f.auto ? 1 : 0}|${f.manual ? 1 : 0}`; }

function dispatchEvents(events, roomCode) {
  for (const ev of events || []) {
    const code = ev.room || roomCode;
    if (ev.toPlayer) sendToPlayer(code, ev.toPlayer, ev.msg);
    else if (ev.toPlace) broadcastPlace(code, ev.toPlace, ev.msg);
    else if (ev.room || ev.toAll) broadcastRoom(code, ev.msg);
  }
}

/** 채팅은 같은 방 전체 + 다른 방에서 같은 마을에 놀러 온 사람에게도 전달 */
function broadcastRoomAndVillage(roomCode, senderPid, obj, exceptWs) {
  const vkey = canonicalPlaceOf(senderPid);
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue;
    if (exceptWs && ws === exceptWs) continue;
    if (ws.roomCode === roomCode || (vkey && canonicalPlaceOf(ws.playerId) === vkey)) send(ws, obj);
  }
}

/** 성공한 행동이 지금 있는 마을의 반짝 협동 미션에 기여한다 *//* 다른 방 친구 마을에 놀러 가 있을 때 — 그 마을 주인의 밭·나무·자재를 함께 거둔다 */
function visitOwnerOf(ws) {
  const v = resolveSocketVillage(ws);
  if (!v || !v.owner || v.owner.id === ws.playerId) return null;
  return { owner: v.owner, ownerRoomCode: v.room.code, vkey: v.vkey };
}
function fixVisitEventRooms(events, w) {
  if (!w) return events;
  for (const ev of events || []) {
    if (!ev.toPlayer && ev.toPlace && ev.room === undefined) ev.room = w.ownerRoomCode;
  }
  return events;
}

/** 성공한 행동이 지금 있는 마을의 반짝 협동 미션에 기여한다 */
function noteVillageAction(ws, actor, type, amount = 1) {
  try {
    const v = resolveSocketVillage(ws);
    if (!v) return;
    const res = missionNote(v.owner, actor, type, amount);
    if (!res.changed) return;
    if (res.completed) {
      const def = res.def;
      const occ = occupantsOfVkey(v.vkey);
      for (const o of occ) {
        /* 별빛 채집가/별빛 기사(미션 보상 +%) + 황금 드래곤(코인 +30%) 중첩 */
        const mrew = jobBuffs.scaleMissionReward(o.player, def.reward) || def.reward;
        o.player.coins = (o.player.coins || 0) + jobBuffs.coinGain(o.player, mrew.coins || 0);
        o.player.rareSeeds = (o.player.rareSeeds || 0) + (mrew.rareSeeds || 0);
        sendToPlayer(o.homeRoomCode, o.id, { t: 'you', me: meView(o.player) });
        sendToPlayer(o.homeRoomCode, o.id, { t: 'toast', text: `🎯 반짝 협동 미션 완료! 전원 보상 ${res.view.rewardText}`, kind: 'good' });
      }
      sendToVillage(v.vkey, { t: 'coop-mission', mission: res.view, villageKey: v.vkey, completed: true });
      saveSoon();
    } else {
      sendToVillage(v.vkey, { t: 'coop-mission', mission: res.view, villageKey: v.vkey, completed: false });
    }
  } catch (e) {
    console.error('[porong] coop note error:', e);
  }
}

/* 1초마다: 협동 미션 자동 시작/종료 · 보물찾기 종료 · 주민 NPC 먼저 다가오기 */
function coopTick() {
  const now = Date.now();
  const groups = new Map();
  for (const [pid, pr] of presence) {
    if (!pr || pr.sockets.size === 0) continue;
    const vkey = canonicalPlaceOf(pid);
    if (!vkey) continue;
    if (!groups.has(vkey)) groups.set(vkey, []);
    groups.get(vkey).push(pid);
  }
  for (const [vkey, pids] of groups) {
    const i = vkey.indexOf(':');
    const ownerRoom = getRoom(vkey.slice(0, i));
    const owner = ownerRoom && ownerRoom.players ? ownerRoom.players[vkey.slice(i + 1)] : null;
    if (!owner) continue;
    const occupants = [];
    for (const pid of pids) {
      const rc = roomOf.get(pid);
      const hr = rc ? getRoom(rc) : null;
      const player = hr && hr.players ? hr.players[pid] : null;
      if (player) occupants.push({ id: pid, nick: player.nick, player, homeRoom: hr, homeRoomCode: hr.code });
    }
    // 🎆 주말 축제 — 주말 저녁 시작/종료 · 수동 축제 만료 시 마을 전체에 알린다
    try {
      const fst = festivalStatus(owner, now);
      const sig = festSig(fst);
      const prevSig = festivalCache.get(vkey);
      if (prevSig !== undefined && prevSig !== sig) {
        sendToVillage(vkey, { t: 'festival', ownerId: owner.id, festival: fst, changed: true });
        pushVillageToOccupants(vkey);
      }
      festivalCache.set(vkey, sig);
    } catch (e) { /* ignore */ }
    // 🛍️ Phase 11 — 주간 플리마켓: 열림 상태 변화·거래 변화 시 마을에 flea 뷰 푸시 + NPC 구경·흥정 반응 (플래그 켰을 때만)
    if (PHASE11_ENABLED) try {
      const fsig = fleaSigOf(vkey, owner);
      const prevFsig = fleaCache.get(vkey);
      if (prevFsig !== undefined && prevFsig !== fsig) pushFleaToVillage(vkey, owner);
      fleaCache.set(vkey, fsig);
      const react = fleaTick(owner, occupants, now);
      if (react) {
        sendToVillage(vkey, { t: 'flea-npc', ownerId: owner.id, reaction: react });
        saveSoon();
      }
    } catch (e) { /* ignore */ }
    // 🎯 반짝 협동 미션
    const mres = missionTick(owner, occupants, now);
    if (mres.expired) {
      sendToVillage(vkey, { t: 'coop-mission', mission: mres.view, villageKey: vkey, expired: true });
      sendToVillage(vkey, { t: 'toast', text: '⌛ 반짝 협동 미션 시간이 끝났어요. 잠시 뒤 새 미션이 열려요!', kind: '' });
      saveSoon();
    } else if (mres.started) {
      sendToVillage(vkey, { t: 'coop-mission', mission: mres.view, villageKey: vkey, started: true });
      sendToVillage(vkey, { t: 'toast', text: `🎯 반짝 협동 미션 시작! ${mres.def.title} — 함께 힘을 모아요!`, kind: 'good' });
      saveSoon();
    }
    // 💎 보물찾기 시간 종료
    const tres = treasureTick(owner, now);
    if (tres.expired) {
      sendToVillage(vkey, { t: 'coop-treasure', treasure: tres.view, villageKey: vkey, expired: true });
      sendToVillage(vkey, { t: 'toast', text: '⌛ 보물찾기 시간이 끝났어요! 남은 상자는 사라졌어요.', kind: '' });
      saveSoon();
    }
    // 🎵 포롱 가든 비트 종료 → 합산 등급·보상·주간 최고 콤보 기록
    const bres = beatFinishTick(owner, occupants, now);
    if (bres.ended) {
      sendToVillage(vkey, { t: 'beat', ownerId: owner.id, beat: bres.view, ended: true, results: bres.results });
      sendToVillage(vkey, { t: 'toast', text: `🎵 포롱 가든 비트 종료! 합산 등급 ${bres.results.grade} ${bres.results.gradeEmoji} (정확도 ${bres.results.accuracy}%) · 전원 보상 ${bres.results.rewardText}`, kind: 'good' });
      for (const o of occupants) {
        const row = bres.results.players.find(pl => pl.id === o.id);
        if (!row) continue;
        const repEv = noteRep(o.player, REP_POINTS.coop_beat, 'coop_beat');
        sendToPlayer(o.homeRoomCode, o.id, { t: 'you', me: meView(o.player) });
        for (const ev of repEv) sendToPlayer(o.homeRoomCode, o.id, ev.msg);
        if (row.newBestCombo) sendToPlayer(o.homeRoomCode, o.id, { t: 'toast', text: `🏅 주간 최고 콤보 갱신! ${row.maxCombo}콤보 · 최고 점수 ${row.record?.bestScore ?? row.score}`, kind: 'good' });
      }
      saveNow();
    }
    // 🗣 주민 NPC 선제 접근 — 다가올 사람에게 하나씩
    for (const o of occupants) {
      const tp = o.player;
      if (tp.npcAsk && now > (tp.npcAsk.expiresAt || 0)) {
        tp.npcAsk = null;
        sendToPlayer(o.homeRoomCode, o.id, { t: 'npc-ask-expire' });
      }
      if (tp.npcAsk) continue;
      if (tp.tutorial && !tp.tutorial.done) continue;      // 첫 시작 튜토리얼 중에는 토토 할머니가 먼저 안내
      if (!owner.npcs || !owner.npcs.length) continue;
      const ppr = presence.get(o.id);
      if (!ppr) continue;
      const lastAsk = (tp.coop && tp.coop.lastNpcAskAt) || 0;
      const ref = lastAsk || ppr.since || now;
      const waitMs = lastAsk ? COOP.npcApproachMs : COOP.npcFirstApproachMs;
      if (now - ref < waitMs) continue;
      let best = null, bd = 1e9;
      for (const npc of owner.npcs) {
        const d = Math.hypot((npc.x + 0.5) - ppr.x, (npc.y + 0.5) - ppr.y);
        if (d < bd) { bd = d; best = npc; }
      }
      if (!best) continue;
      forceNpcApproach(o, tp, owner, best, vkey, now);
      saveSoon();
    }
  }
}

function forceNpcApproach(o, tp, owner, npc, vkey, now) {
  const ask = npcAskCreate(tp, owner, npc, now);
  const { correct, ...pub } = ask;
  sendToPlayer(o.homeRoomCode, o.id, { t: 'npc-approach', ask: pub, villageKey: vkey });
  return ask;
}

/** 테스트 훅: 지금 바로 가장 가까운 주민이 다가와 말 걸게 한다 (NPC_TEST_HOOKS=1) */
function npcApproachNow(ws) {
  const v = resolveSocketVillage(ws);
  if (!v) return;
  const ppr = presence.get(ws.playerId);
  if (!ppr || !v.owner.npcs || !v.owner.npcs.length) return;
  let best = null, bd = 1e9;
  for (const npc of v.owner.npcs) {
    const d = Math.hypot((npc.x + 0.5) - ppr.x, (npc.y + 0.5) - ppr.y);
    if (d < bd) { bd = d; best = npc; }
  }
  if (!best) return;
  const tp = v.homeRoom.players[ws.playerId];
  forceNpcApproach({ id: ws.playerId, homeRoomCode: v.homeRoomCode }, tp, v.owner, best, v.vkey, Date.now());
  saveSoon();
}


/** 방문 중 주민 호감도가 바뀌면 방문객·호스트 화면의 마을 정보를 새로 보낸다 */
function refreshVisitedVillage(r, ws, place) {
  const res = resolvePlace(r, place);
  if (!res) return;
  send(ws, { t: 'village', village: villageView(r, place) });
  if (res.room.code !== r.code) {
    sendToPlayer(res.room.code, res.owner.id, { t: 'village', village: villageView(res.room, res.owner.id) });
  } else {
    broadcastPlace(r.code, res.owner.id, { t: 'village', village: villageView(r, res.owner.id) });
  }
}

/* 소켓 접속 */
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const token = url.searchParams.get('token') || '';
  const roomCode = (url.searchParams.get('room') || CONFIG.defaultRoom).toUpperCase();
  const { room, player } = findPlayer(roomCode, token);

  if (!player) {
    send(ws, { t: 'error', error: '입장 정보가 만료됐어요. 다시 입장해 주세요.', code: 'auth' });
    ws.close();
    return;
  }

  ws.playerId = player.id;
  ws.roomCode = room.code;
  ws.isAlive = true;
  ws.msgCount = 0;
  ws.msgWindow = Date.now();

  let pr = presence.get(player.id);
  if (!pr) {
    pr = { place: player.id, x: START_POS.x, y: START_POS.y, dir: 'down', emote: null, moving: false, sockets: new Set(), since: Date.now() };
    presence.set(player.id, pr);
  }
  pr.sockets.add(ws);
  roomOf.set(player.id, room.code);
  player.lastSeen = Date.now();

  send(ws, {
    t: 'welcome',
    welcome: snapshotFor(room, player, pr.place),
    presence: roomPresences(),
    serverTime: Date.now()
  });

  pushPresence();
  broadcastRoom(room.code, { t: 'toast', text: `${player.nick} 님이 접속했어요.`, kind: 'good' }, ws);
  saveNow();

  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    // 초당 메시지 제한
    const now = Date.now();
    if (now - ws.msgWindow > 1000) { ws.msgWindow = now; ws.msgCount = 0; }
    if (++ws.msgCount > 40) return;

    let msg;
    try { msg = JSON.parse(String(raw)); } catch (e) { return send(ws, { t: 'error', error: '잘못된 요청 형식이에요.' }); }

    const r = getRoom(ws.roomCode);
    const p = r && r.players[ws.playerId];
    if (!r || !p) return send(ws, { t: 'error', error: '플레이어를 찾을 수 없어요.' });

    const prs = presence.get(p.id);

    try {
      /* Phase 11 히든 처리 — 플래그가 꺼져 있으면 요리·플리마켓·우체국 관련 요청을 모두 막는다 */
      if (!PHASE11_ENABLED && PHASE11_MSG_TYPES.has(msg.t)) {
        return send(ws, { t: 'error', error: '지금은 사용할 수 없는 기능이에요.', code: 'phase11-off' });
      }
      /* 방문 정책 3단계 서버 강제 — 구경만이면 채집·협동 불가, 꾸미기는 decorate 마을에서만 */
      const POLICY_RANK = { look: 0, play: 1, decorate: 2 };
      const PLAY_TYPES = new Set(['gather','tree','coop_water','coop_gift','coop_photo','coop_treasure_start','coop_treasure_open','coop_mission_start']);
      const DECOR_TYPES = new Set(['decor_place','decor_move','decor_rotate','decor_toggle','decor_remove','terra','undo']);
      if (PLAY_TYPES.has(msg.t) || DECOR_TYPES.has(msg.t)) {
        const w = visitOwnerOf(ws);
        if (w) {
          const need = DECOR_TYPES.has(msg.t) ? 2 : 1;
          const have = POLICY_RANK[w.owner.visitPolicy || 'play'] ?? 1;
          if (have < need) {
            const pol = VISIT_POLICIES[w.owner.visitPolicy || 'play'];
            return send(ws, { t: 'toast', kind: 'bad', code: 'visit-policy',
              text: `${pol.emoji} 이 마을은 '${pol.label}' 정책이에요. ${need === 2 ? '꾸미기는 마을 주인이 허용할 때만 도와요.' : '구경과 채팅만 할 수 있어요.'}` });
          }
        }
      }
      switch (msg.t) {
        case 'ping':
          return send(ws, { t: 'pong', serverTime: Date.now() });

        case 'move': {
          if (!prs) return;
          const MAXP = MAP_N - 0.001;
          const x = Math.max(0, Math.min(MAXP, Number(msg.x)));
          const y = Math.max(0, Math.min(MAXP, Number(msg.y)));
          if (!Number.isFinite(x) || !Number.isFinite(y)) return;
          prs.x = x; prs.y = y;
          prs.dir = ['up', 'down', 'left', 'right'].includes(msg.dir) ? msg.dir : prs.dir;
          prs.moving = !!msg.moving;
          return broadcastPlace(r.code, prs.place, {
            t: 'move', id: p.id, place: prs.place, x: +x.toFixed(2), y: +y.toFixed(2), dir: prs.dir, moving: prs.moving
          }, ws);
        }

        case 'goto': {
          const rawKey = String(msg.place || '');
          let place;
          if (rawKey.includes(':')) {
            // "방코드:playerId" — 다른 방 친구 마을로도 갈 수 있다
            const res = resolvePlace(r, rawKey);
            place = res ? (res.room.code === r.code ? res.owner.id : `${res.room.code}:${res.owner.id}`) : p.id;
          } else {
            const target = r.players[rawKey];
            place = target ? target.id : p.id;
          }
          if (place !== p.id) bumpMission(p, 'visit');
          if (prs) { prs.place = place; prs.x = START_POS.x; prs.y = START_POS.y; prs.moving = false; }
          const vv = villageView(r, place);
          send(ws, { t: 'place', place, village: vv, presence: roomPresences(), visit: place !== p.id });
          if (place !== p.id) dispatchEvents(noteRep(p, jobBuffs.exploreReward(p, REP_POINTS.visit), 'visit'), r.code);
          pushPresence();
          return;
        }

        case 'visit_code': {
          // 친구 코드로 놀러가기 (같은 방이면 그대로, 다른 방이면 "방코드:playerId" 자리로)
          const out = visitByCode(msg.code);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          const key = out.room.code === r.code ? out.player.id : `${out.room.code}:${out.player.id}`;
          if (out.player.id !== p.id) bumpMission(p, 'visit');
          if (prs) { prs.place = key; prs.x = START_POS.x; prs.y = START_POS.y; prs.moving = false; }
          send(ws, { t: 'place', place: key, village: villageView(r, key), presence: roomPresences(), visit: true });
          if (out.player.id !== p.id) dispatchEvents(noteRep(p, jobBuffs.exploreReward(p, REP_POINTS.visit), 'visit'), r.code);
          pushPresence();
          return;
        }

        case 'chat': {
          const out = say(p, r, msg.text, msg.lang || p.lang);
          if (!out.ok) return send(ws, { t: 'chat-error', code: out.code, error: out.error });
          bumpMission(p, 'social');
          broadcastRoomAndVillage(r.code, p.id, { t: 'chat', msg: out.msg });
          if (out.masked) return send(ws, { t: 'toast', text: '비속어는 **로 가려서 보내요. (마스킹)', kind: 'bad' });
          return;
        }

        case 'emote': {
          if (!prs) return;
          bumpMission(p, 'social');
          prs.emote = { emoji: String(msg.emoji || '😊').slice(0, 4), at: Date.now() };
          broadcastPlace(r.code, prs.place, { t: 'emote', id: p.id, emoji: prs.emote.emoji }, ws);
          return;
        }

        case 'gather': {
          const w = visitOwnerOf(ws);
          const out = gather(p, r, Number(msg.idx), prs ? { x: prs.x, y: prs.y } : null, w ? w.owner : undefined);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(fixVisitEventRooms(out.events, w), r.code);
          noteVillageAction(ws, p, 'gather', 1);
          pushCoopForSocket(ws);
          return;
        }

        case 'tree': {
          const w = visitOwnerOf(ws);
          const out = harvestTree(p, r, Number(msg.idx), prs ? { x: prs.x, y: prs.y } : null, w ? w.owner : undefined);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code, left: out.left });
          dispatchEvents(fixVisitEventRooms(out.events, w), r.code);
          noteVillageAction(ws, p, 'tree', 1);
          pushCoopForSocket(ws);
          return;
        }

        case 'harvest': {
          const out = harvest(p, r, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          noteVillageAction(ws, p, 'harvest', 1);
          pushCoopForSocket(ws);
          return;
        }

        case 'terra': {
          const out = terraform(p, r, msg.op, msg.bx, msg.by);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad' });
          return dispatchEvents(out.events, r.code);
        }

        case 'undo': {
          const out = undo(p, r);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad' });
          return dispatchEvents(out.events, r.code);
        }

        case 'shop': {
          const out = shop(p, r, msg.action, msg.arg);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad' });
          return dispatchEvents(out.events, r.code);
        }

        case 'dispatch': {
          const out = dispatch(p, r, String(msg.toId || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad' });
          return dispatchEvents(out.events, r.code);
        }

        case 'greet': {
          const out = greet(p, r, String(msg.fromId || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad' });
          return dispatchEvents(out.events, r.code);
        }

        case 'claim': {
          const out = claimMission(p, String(msg.kind || 'daily'), String(msg.id || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'checkin': {
          const out = checkIn(p);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'plant': {
          const out = plantCrop(p, r, msg.plot, msg.crop, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushCoopForSocket(ws);
          return;
        }

        case 'tend': {
          const out = tendCrop(p, r, msg.plot, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushCoopForSocket(ws);
          return;
        }

        case 'crop': {
          const out = harvestCrop(p, r, msg.plot, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          noteVillageAction(ws, p, 'crop', 1);
          pushCoopForSocket(ws);
          return;
        }

        case 'crop_all': {
          /* 🌾 온실 일괄 수확 — 다 자란 화분을 한 번에 거둔다 (개별 crop 과 같은 검증·보상) */
          const out = harvestAllCrops(p, r, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          noteVillageAction(ws, p, 'crop', out.count || 1);
          pushCoopForSocket(ws);
          return;
        }

        case 'speedup_crop': {
          const out = speedUpCrop(p, r, msg.plot, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'speedup_farm': {
          const out = speedUpFarm(p, r, Number(msg.idx), prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'garden': {
          return send(ws, { t: 'garden', garden: gardenView(p) });
        }

        case 'breed': {
          const out = breedCrops(p, r, msg.a, msg.b, prs ? { x: prs.x, y: prs.y } : null, undefined, { weather: msg.weather, phase: msg.phase });
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'gh_preset': {
          const out = setGreenhousePreset(p, r, msg.preset);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'gh_upgrade': {
          const out = upgradeGreenhouse(p, r, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'requests': {
          return send(ws, { t: 'requests', requests: requestsView(p) });
        }

        case 'request_deliver': {
          const out = requestDeliver(p, r, String(msg.id || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'request_claim': {
          const out = requestClaim(p, r, String(msg.id || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'letters': {
          return send(ws, { t: 'letters', letters: lettersView(p) });
        }

        case 'craft': {
          const out = craftGift(p, r, msg.id, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'farm_plant': {
          const out = farmPlant(p, r, Number(msg.idx), msg.crop, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushCoopForSocket(ws);
          return;
        }

        case 'farm_harvest': {
          const w = visitOwnerOf(ws);
          const out = farmHarvest(p, r, Number(msg.idx), prs ? { x: prs.x, y: prs.y } : null, msg.weather, w ? w.owner : undefined);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(fixVisitEventRooms(out.events, w), r.code);
          noteVillageAction(ws, p, 'farm', 1);
          pushCoopForSocket(ws);
          return;
        }

        case 'npc_talk': {
          const place = prs ? prs.place : p.id;
          const pos = prs ? { x: prs.x, y: prs.y } : null;
          const npcId = String(msg.npcId || '');
          const npcPos = (typeof msg.nx === 'number' && typeof msg.ny === 'number' && Number.isFinite(msg.nx) && Number.isFinite(msg.ny)) ? { x: msg.nx, y: msg.ny } : null;
          const visiting = !!(place && place !== p.id);
          const out = visiting ? talkNpcAt(p, r, place, npcId, pos, npcPos) : talkNpc(p, r, npcId, pos, npcPos);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          if (visiting) return refreshVisitedVillage(r, ws, place);
          return;
        }

        case 'npc_choice': {
          const place = prs ? prs.place : p.id;
          const npcId = String(msg.npcId || '');
          const choice = String(msg.choice || '');
          const visiting = !!(place && place !== p.id);
          const out = visiting ? chooseNpcAt(p, r, place, npcId, choice) : chooseNpc(p, r, npcId, choice);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          if (visiting) return refreshVisitedVillage(r, ws, place);
          return;
        }

        case 'npc_gift': {
          const npcPos = (typeof msg.nx === 'number' && typeof msg.ny === 'number' && Number.isFinite(msg.nx) && Number.isFinite(msg.ny)) ? { x: msg.nx, y: msg.ny } : null;
          const out = giftNpc(p, r, String(msg.npcId || ''), String(msg.item || ''), prs ? { x: prs.x, y: prs.y } : null, npcPos);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'npc_claim': {
          const out = claimGift(p, r, String(msg.id || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'party': {
          const out = party(p, r);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'townhall': {
          return send(ws, { t: 'townhall', townhall: townhallView(p) });
        }

        case 'npc_day': {
          // 테스트 훅: NPC_TEST_HOOKS=1 일 때만 날짜를 넘겨 다음 날 이사를 바로 확인한다
          if (!CONFIG.npcTestHooks) return send(ws, { t: 'error', error: '알 수 없는 요청이에요.' });
          const out = advanceNpcDay(p, r, Number(msg.days) || 1);
          return dispatchEvents(out.events, r.code);
        }

        case 'npc_approach_now': {
          // 테스트 훅: NPC_TEST_HOOKS=1 일 때만 — 지금 바로 주민이 다가와 말 걸게 한다
          if (!CONFIG.npcTestHooks) return send(ws, { t: 'error', error: '알 수 없는 요청이에요.' });
          npcApproachNow(ws);
          return;
        }

        case 'missions': {
          return send(ws, { t: 'missions', missions: missionsView(p) });
        }

        /* ---------- Phase 8: 개인 마을 협동 5종 · 튜토리얼 · NPC 선제 상호작용 ---------- */
        case 'coop_water': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const pos = prs ? { x: prs.x, y: prs.y } : null;
          const out = waterApply(p, v.owner, String(msg.plotKind || msg.kind || ''), Number(msg.idx), pos);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          const fxX = out.kind === 'farm' ? out.idx % MAP_N : 23;
          const fxY = out.kind === 'farm' ? Math.floor(out.idx / MAP_N) : 23;
          sendToVillage(v.vkey, { t: 'coop-fx', kind: 'coopwater', ownerId: v.owner.id, byNick: p.nick, fromId: p.id, plotKind: out.kind, idx: out.idx, x: fxX, y: fxY, label: out.label });
          pushVillageToOccupants(v.vkey);
          const waterRepEv = noteRep(p, REP_POINTS.coop_water, 'coop_water');
          sendToPlayer(v.homeRoomCode, p.id, { t: 'you', me: meView(p) });
          for (const ev of waterRepEv) sendToPlayer(v.homeRoomCode, p.id, ev.msg);
          sendToPlayer(v.homeRoomCode, p.id, { t: 'toast', text: out.rewarded
            ? `🌿 품앗이 물주기! ${out.label} 성장 25% 단축 · 수확 +1 보너스 · 보상 ${out.rewardText} (오늘 ${out.waterGiven}/${out.dailyLimit})`
            : `🌿 품앗이 물주기! ${out.label} 성장 25% 단축 · 수확 +1 보너스 (오늘 품앗이 보상은 다 받았어요)`, kind: 'good' });
          if (v.owner.id !== p.id) sendToPlayer(v.room.code, v.owner.id, { t: 'toast', text: `🤝 ${p.nick} 님이 ${out.label}에 품앗이 물을 줬어요! 성장 25% 단축 · 수확 +1 보너스`, kind: 'good' });
          saveSoon();
          return;
        }

        case 'coop_gift': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const toId = String(msg.toId || '');
          if (!toId || toId === p.id) return send(ws, { t: 'toast', text: '나 자신에게는 선물할 수 없어요.', kind: 'bad' });
          const tl = occupantsOfVkey(v.vkey).find(o => o.id === toId);
          if (!tl) return send(ws, { t: 'toast', text: '같은 마을에 있는 친구에게만 선물을 보낼 수 있어요.', kind: 'bad', code: 'not-here' });
          const out = giftApply(p, tl.player, msg);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code, remaining: out.remaining ?? null, targetRemaining: out.targetRemaining ?? null });
          const label = `${out.emoji} ${out.label} ×${out.amount}`;
          sendToPlayer(v.homeRoomCode, p.id, { t: 'you', me: meView(p) });
          sendToPlayer(v.homeRoomCode, p.id, { t: 'toast', text: `🎁 ${tl.nick} 님에게 ${label} 선물을 보냈어요! (오늘 선물 ${out.giftGiven}/${out.giftLimit} · 이 친구에게 ${out.targetGiven}/${out.targetLimit})`, kind: 'good' });
          sendToPlayer(tl.homeRoomCode, tl.id, {
            t: 'coop-gift-in', fromId: p.id, fromNick: p.nick, kind: out.kind, key: out.key,
            label: out.label, emoji: out.emoji, amount: out.amount
          });
          sendToPlayer(tl.homeRoomCode, tl.id, { t: 'you', me: meView(tl.player) });
          sendToPlayer(tl.homeRoomCode, tl.id, { t: 'toast', text: `🎁 ${p.nick} 님이 ${label} 선물을 보냈어요!`, kind: 'good' });
          for (const o of occupantsOfVkey(v.vkey)) {
            if (o.id === p.id || o.id === tl.id) continue;
            sendToPlayer(o.homeRoomCode, o.id, { t: 'toast', text: `🎁 ${p.nick} 님이 ${tl.nick} 님에게 ${label} 선물!`, kind: 'good' });
          }
          saveSoon();
          return;
        }

        case 'coop_mission_start': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const res = missionStart(v.owner, occupantsOfVkey(v.vkey), Date.now(), { force: false });
          if (!res.ok) return send(ws, { t: 'toast', text: res.error, kind: 'bad', code: res.code });
          sendToVillage(v.vkey, { t: 'coop-mission', mission: res.view, villageKey: v.vkey, started: true });
          sendToVillage(v.vkey, { t: 'toast', text: `🎯 반짝 협동 미션 시작! ${res.def.title} — 함께 힘을 모아요!`, kind: 'good' });
          saveSoon();
          return;
        }

        case 'coop_treasure_start': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const res = treasureStart(v.owner, occupantsOfVkey(v.vkey), Date.now());
          if (!res.ok) return send(ws, { t: 'toast', text: res.error, kind: 'bad', code: res.code, remainingMs: res.remainingMs ?? null, nextAt: res.nextAt ?? null });
          sendToVillage(v.vkey, { t: 'coop-treasure', treasure: res.view, villageKey: v.vkey, started: true });
          sendToVillage(v.vkey, { t: 'toast', text: `💎 광장 보물찾기 시작! 반짝이는 보물상자 ${res.view.chests.length}개를 찾아 열어 보세요!`, kind: 'good' });
          saveSoon();
          return;
        }

        case 'coop_treasure_open': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const pos = prs ? { x: prs.x, y: prs.y } : null;
          const res = treasureOpen(v.owner, p, msg.chestId, pos);
          if (!res.ok) return send(ws, { t: 'toast', text: res.error, kind: 'bad', code: res.code });
          const occ = occupantsOfVkey(v.vkey);
          const FINDER_COINS = 30, EACH_COINS = 15;
          const finderCoins = jobBuffs.coinGain(p, FINDER_COINS);
          const finderRepEv = noteRep(p, REP_POINTS.coop_treasure, 'coop_treasure');
          for (const o of occ) {
            if (o.id === p.id) {
              o.player.coins = (o.player.coins || 0) + finderCoins;
              o.player.rareSeeds = (o.player.rareSeeds || 0) + 1;
            } else {
              o.player.coins = (o.player.coins || 0) + jobBuffs.coinGain(o.player, EACH_COINS);
            }
            sendToPlayer(o.homeRoomCode, o.id, { t: 'you', me: meView(o.player) });
          }
          for (const ev of finderRepEv) sendToPlayer(v.homeRoomCode, p.id, ev.msg);
          sendToPlayer(v.homeRoomCode, p.id, { t: 'toast', text: `💎 보물상자를 열었어요! 🪙+${finderCoins} 🌰+1${res.allOpened ? ' — 모두 찾았어요!' : ` (남은 상자 ${res.remaining}개)`}`, kind: 'good' });
          for (const o of occ) {
            if (o.id === p.id) continue;
            sendToPlayer(o.homeRoomCode, o.id, { t: 'toast', text: `💎 ${p.nick} 님이 보물상자를 찾았어요! 모두 🪙+${jobBuffs.coinGain(o.player, EACH_COINS)}`, kind: 'good' });
          }
          sendToVillage(v.vkey, { t: 'coop-treasure', treasure: res.view, villageKey: v.vkey, opened: { chestId: res.chest.id, byNick: p.nick } });
          sendToVillage(v.vkey, { t: 'coop-fx', kind: 'coopchest', ownerId: v.owner.id, chestId: res.chest.id, x: res.chest.x, y: res.chest.y, byNick: p.nick });
          if (res.allOpened) sendToVillage(v.vkey, { t: 'toast', text: '🎉 보물상자를 모두 찾았어요! 멋진 팀워크였어요!', kind: 'good' });
          saveSoon();
          return;
        }

        case 'coop_photo': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const occ = occupantsOfVkey(v.vkey);
          const res = photoStamp(v.owner, occ.map(o => ({ id: o.id, nick: o.nick, player: o.player })), p);
          for (const o of occ) {
            const repEv = noteRep(o.player, REP_POINTS.photo, 'photo');
            sendToPlayer(o.homeRoomCode, o.id, { t: 'you', me: meView(o.player) });
            for (const ev of repEv) sendToPlayer(o.homeRoomCode, o.id, ev.msg);
          }
          sendToVillage(v.vkey, { t: 'coop-guestbook', villageKey: v.vkey, guestbook: guestbookView(v.owner), entries: res.entries, date: res.date, names: res.names });
          sendToVillage(v.vkey, { t: 'toast', text: `📸 나란히 기념사진! ${res.names.join(' · ')} — 방명록에 스탬프를 찍었어요!`, kind: 'good' });
          saveSoon();
          return;
        }

        case 'tutorial_step': {
          tutorialSetStep(p, msg.step);
          send(ws, { t: 'tutorial', tutorial: tutorialView(p) });
          return;
        }

        case 'tutorial_complete': {
          const res = tutorialComplete(p);
          send(ws, { t: 'you', me: meView(p) });
          send(ws, { t: 'tutorial', tutorial: res.tutorial, completed: true, rewarded: !res.already, reward: res.reward, rewardText: TUTORIAL_REWARD_TEXT });
          if (!res.already) send(ws, { t: 'toast', text: `🎉 튜토리얼 완료! 환영 보상 ${TUTORIAL_REWARD_TEXT}`, kind: 'good' });
          saveSoon();
          return;
        }

        case 'tutorial_skip': {
          const res = tutorialSkip(p);
          send(ws, { t: 'you', me: meView(p) });
          send(ws, { t: 'tutorial', tutorial: res.tutorial, skipped: true });
          saveSoon();
          return;
        }

        case 'npc_ask_respond': {
          const res = npcAskAnswer(p, msg.id, msg.choice);
          if (!res.ok) return send(ws, { t: 'toast', text: res.error, kind: 'bad', code: res.code });
          send(ws, { t: 'you', me: meView(p) });
          send(ws, { t: 'npc-ask-result', ...res });
          send(ws, { t: 'toast', text: res.granted ? `🎁 ${res.reply} ${res.rewardText}` : `💬 ${res.reply}`, kind: res.granted ? 'good' : '' });
          const v = resolveSocketVillage(ws);
          if (v) sendToVillage(v.vkey, { t: 'npc-bubble', npcId: res.npcId, text: res.reply, ms: 5000 });
          saveSoon();
          return;
        }

        /* ---------- Phase 9: 🎣 낚시 · 🦋 생물 · 🏡 명성/꾸미기 · 🏗️ 랜드마크 · 🎨 벽화 · 🎵 가든 비트 ---------- */
        case 'rod': {
          const out = rodAction(p, r, msg.action);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'fish_cast': {
          const env = { phase: msg.phase, weather: msg.weather, season: msg.season };
          const out = fishCast(p, r, prs ? { x: prs.x, y: prs.y } : null, env);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'fish_reel': {
          const out = fishReel(p, r, msg.castId, msg.pos);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'fish_sell': {
          const out = fishSellMsg(p, r, msg.fishId, msg.n);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'npc_fish': {
          const npcPos = (typeof msg.nx === 'number' && typeof msg.ny === 'number' && Number.isFinite(msg.nx) && Number.isFinite(msg.ny)) ? { x: msg.nx, y: msg.ny } : null;
          const out = fishGiftNpc(p, r, String(msg.npcId || ''), String(msg.fishId || ''), prs ? { x: prs.x, y: prs.y } : null, npcPos);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'creature_observe': {
          const out = creatureObserveMsg(p, r, msg, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'decor_place': {
          const v = resolveSocketVillage(ws);
          if (!v || v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🎀 꾸미기 배치는 내 마을에서만 할 수 있어요.', kind: 'bad', code: 'not-home' });
          const out = decorPlaceMsg(p, r, msg.item, msg.x, msg.y, msg.rot || 0);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'decor_move': {
          const v = resolveSocketVillage(ws);
          if (!v || v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🎀 꾸미기는 내 마을에서만 할 수 있어요.', kind: 'bad', code: 'not-home' });
          const out = decorMoveMsg(p, r, msg.id, msg.x, msg.y, msg.rot === undefined ? null : msg.rot);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'decor_rotate': {
          const v = resolveSocketVillage(ws);
          if (!v || v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🎀 꾸미기는 내 마을에서만 할 수 있어요.', kind: 'bad', code: 'not-home' });
          const out = decorRotateMsg(p, r, msg.id, msg.rot === undefined ? null : msg.rot);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'decor_toggle': {
          const v = resolveSocketVillage(ws);
          if (!v || v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🎀 꾸미기는 내 마을에서만 할 수 있어요.', kind: 'bad', code: 'not-home' });
          const out = decorToggleMsg(p, r, msg.id);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'decor_remove': {
          const v = resolveSocketVillage(ws);
          if (!v || v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🎀 꾸미기는 내 마을에서만 할 수 있어요.', kind: 'bad', code: 'not-home' });
          const out = decorRemoveMsg(p, r, msg.id);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'landmark_start': {
          const v = resolveSocketVillage(ws);
          if (!v || v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🏗️ 랜드마크 공사는 마을 주인만 시작할 수 있어요.', kind: 'bad', code: 'not-owner' });
          const out = landmarkStartMsg(p, r, msg.type);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'landmark_contribute': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const out = landmarkContributeMsg(p, v.owner, msg.kind);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          if (out.completed) {
            const occ = occupantsOfVkey(v.vkey);
            for (const o of occ) {
              const contributed = !!(v.owner.landmark.contributors || {})[o.id];
              if (!contributed && o.id !== v.owner.id) continue;
              const rw = grantLandmarkReward(v.owner, o.player);
              if (!rw) continue;
              sendToPlayer(o.homeRoomCode, o.id, { t: 'you', me: meView(o.player) });
              sendToPlayer(o.homeRoomCode, o.id, { t: 'landmark-reward', title: rw.title, souvenir: rw.souvenir, landmark: rw.landmark });
              sendToPlayer(o.homeRoomCode, o.id, { t: 'toast', text: `🏅 칭호 '${rw.title}' 획득 · ${rw.souvenir.emoji} ${rw.souvenir.name} 기념품!`, kind: 'good' });
              if (rw.repRes?.leveled) sendToPlayer(o.homeRoomCode, o.id, { t: 'rep-up', rep: repView(o.player), levelsUp: rw.repRes.levelsUp, unlocks: rw.repRes.unlocks, title: rw.repRes.title });
            }
            pushVillageToOccupants(v.vkey);
          }
          saveSoon();
          return;
        }

        case 'mural': {
          const v = resolveSocketVillage(ws);
          if (v) send(ws, { t: 'mural', ownerId: v.owner.id, mural: muralView(v.owner) });
          return;
        }

        case 'mural_paint': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const out = muralPaintMsg(v.owner, p, msg.cells);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          if (out.completedNow) pushVillageToOccupants(v.vkey);
          saveSoon();
          return;
        }

        case 'mural_save': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const out = muralSaveMsg(v.owner, p);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushVillageToOccupants(v.vkey);
          saveSoon();
          return;
        }

        case 'beat_start': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const occ = occupantsOfVkey(v.vkey).map(o => ({ id: o.id, nick: o.nick }));
          const out = beatStartMsg(v.owner, occ);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          sendToVillage(v.vkey, { t: 'beat', ownerId: v.owner.id, beat: beatView(v.owner, Date.now()), started: true });
          sendToVillage(v.vkey, { t: 'toast', text: `🎵 포롱 가든 비트 시작! ${Math.round(BEAT.durationMs / 1000)}초 · 꽃밭 레인 노트를 박자에 맞춰 탭!`, kind: 'good' });
          return;
        }

        case 'beat_state': {
          const v = resolveSocketVillage(ws);
          if (v) send(ws, { t: 'beat', ownerId: v.owner.id, beat: beatView(v.owner, Date.now()) });
          return;
        }

        case 'beat_hit': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const out = beatHitMsg(v.owner, p, msg.id, msg.lane);
          if (!out.ok) {
            if (out.code === 'no-note') return;
            return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          }
          send(ws, { t: 'beat-hit', ownerId: v.owner.id, ...out });
          sendToVillage(v.vkey, { t: 'beat-progress', ownerId: v.owner.id, id: msg.id, playerId: p.id, nick: p.nick, score: out.score, combo: out.combo, maxCombo: out.maxCombo, judge: out.judge });
          return;
        }

        /* ---------- Phase 9 추가: 🧺 시세·가판대 · 🎆 주말 축제 · 🐾 따라다니는 펫 ---------- */
        case 'market_sell': {
          const out = marketSellMsg(p, r, String(msg.kind || ''), String(msg.key || ''), msg.qty);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'stall_list': {
          const v = resolveSocketVillage(ws);
          if (!v || v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🧺 가판대 진열은 내 마을에서만 할 수 있어요.', kind: 'bad', code: 'not-home' });
          const out = stallListMsg(p, r, String(msg.kind || ''), String(msg.key || ''), msg.qty);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushStallToVillage(v.vkey, v.owner);
          return;
        }

        case 'stall_unlist': {
          const v = resolveSocketVillage(ws);
          if (!v || v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🧺 가판대 관리는 내 마을에서만 할 수 있어요.', kind: 'bad', code: 'not-home' });
          const out = stallUnlistMsg(p, r, msg.id);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushStallToVillage(v.vkey, v.owner);
          return;
        }

        case 'stall_buy': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const out = stallBuyMsg(v.owner, p, msg.id, msg.qty, v.room.code);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushStallToVillage(v.vkey, v.owner);
          return;
        }

        case 'stall': {
          const v = resolveSocketVillage(ws);
          if (v) send(ws, { t: 'stall', ownerId: v.owner.id, stall: stallView(v.owner) });
          return;
        }

        case 'festival_state': {
          const v = resolveSocketVillage(ws);
          if (v) send(ws, { t: 'festival', ownerId: v.owner.id, festival: festivalStatus(v.owner) });
          return;
        }

        case 'festival_start': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          if (v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🎆 축제 시작은 마을 주인만 할 수 있어요. 불꽃놀이는 마을회관에서 언제든 미리 볼 수 있어요!', kind: 'bad', code: 'not-owner' });
          const out = festivalStartMsg(v.owner, p);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          festivalCache.set(v.vkey, festSig(festivalStatus(v.owner)));
          pushVillageToOccupants(v.vkey);
          sendToVillage(v.vkey, { t: 'townhall', townhall: townhallView(v.owner) });
          return;
        }

        case 'pet_buy': {
          const out = petBuyMsg(p, r, String(msg.pet || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushPresence();
          return;
        }

        case 'pet_equip': {
          const out = petEquipMsg(p, r, msg.pet === null || msg.pet === undefined ? null : String(msg.pet));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushPresence();
          return;
        }

        /* ---------- Phase 11: 🍳 요리·찻집 · 🛍️ 주간 플리마켓 · ✉️ 우체국·타임캡슐 ---------- */
        case 'cook': {
          const out = cookDishMsg(p, r, String(msg.id || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'cook_sell': {
          /* 🍳 요리 판매 — 허브 요리사 +15% · 황금 드래곤 +30% */
          const out = sellDishMsg(p, r, String(msg.id || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'eat_dish': {
          const v = resolveSocketVillage(ws);
          const out = eatDishMsg(p, r, String(msg.id || ''), prs ? { x: prs.x, y: prs.y } : null, v ? v.owner.decor : []);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'serve_npc': {
          const out = serveNpcDishMsg(p, r, String(msg.npcId || ''), String(msg.id || ''), prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'serve_friend': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const toId = String(msg.toId || '');
          const tl = occupantsOfVkey(v.vkey).find(o => o.id === toId);
          if (!tl) return send(ws, { t: 'toast', text: '같은 마을에 있는 친구에게만 대접할 수 있어요.', kind: 'bad', code: 'not-here' });
          const out = serveFriendDishMsg(p, tl.player, String(msg.id || ''), v.owner, v.room.code, tl.homeRoomCode);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'treat_read': {
          const out = treatReadMsg(p);
          if (out.ok) dispatchEvents(out.events, r.code);
          return;
        }

        case 'flea': {
          const v = resolveSocketVillage(ws);
          if (v) send(ws, { t: 'flea', ownerId: v.owner.id, flea: fleaPayload(v, p.id) });
          return;
        }

        case 'flea_list': {
          const v = resolveSocketVillage(ws);
          const out = fleaListMsg(p, r, String(msg.kind || ''), String(msg.key || ''), msg.qty, String(msg.wantKind || ''), String(msg.wantKey || ''), msg.wantQty);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          if (v) pushFleaToVillage(v.vkey, v.owner);
          return;
        }

        case 'flea_unlist': {
          const v = resolveSocketVillage(ws);
          const out = fleaUnlistMsg(p, r, msg.id);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          if (v) pushFleaToVillage(v.vkey, v.owner);
          return;
        }

        case 'flea_exchange': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const sellerId = String(msg.sellerId || '');
          const occ = occupantsOfVkey(v.vkey);
          const isOwner = !sellerId || sellerId === v.owner.id;
          const guest = isOwner ? null : occ.find(o => o.id === sellerId);
          const seller = isOwner ? v.owner : (guest ? guest.player : null);
          if (!seller) return send(ws, { t: 'toast', text: '그 가판대를 찾을 수 없어요.', kind: 'bad', code: 'no-seller' });
          const sellerRoom = isOwner ? v.room.code : guest.homeRoomCode;
          const out = fleaExchangeMsg(seller, p, String(msg.id || ''), v.owner, sellerRoom, r.code, v.room.code);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushFleaToVillage(v.vkey, v.owner);
          pushVillageToOccupants(v.vkey);
          const cheer = fleaCheer(v.owner, p, 'barter', FLEA.ownerSlot);
          if (cheer) sendToVillage(v.vkey, { t: 'flea-npc', ownerId: v.owner.id, reaction: cheer });
          saveSoon();
          return;
        }

        case 'flea_buy': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const sellerId = String(msg.sellerId || '');
          const occ = occupantsOfVkey(v.vkey);
          const isOwner = !sellerId || sellerId === v.owner.id;
          const guest = isOwner ? null : occ.find(o => o.id === sellerId);
          const seller = isOwner ? v.owner : (guest ? guest.player : null);
          if (!seller) return send(ws, { t: 'toast', text: '그 가판대를 찾을 수 없어요.', kind: 'bad', code: 'no-seller' });
          const sellerRoom = isOwner ? v.room.code : guest.homeRoomCode;
          const out = fleaBuyMsg(seller, p, v.owner, msg.id, msg.qty, sellerRoom, r.code, v.room.code);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushFleaToVillage(v.vkey, v.owner);
          const st = stallView(v.owner);
          for (const o of occ) sendToPlayer(o.homeRoomCode, o.id, { t: 'stall', ownerId: v.owner.id, stall: st });
          const cheer = fleaCheer(v.owner, p, 'sale', FLEA.ownerSlot);
          if (cheer) sendToVillage(v.vkey, { t: 'flea-npc', ownerId: v.owner.id, reaction: cheer });
          saveSoon();
          return;
        }

        case 'flea_manual_start': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          if (v.owner.id !== p.id) return send(ws, { t: 'toast', text: '🎪 플리마켓 열기는 마을 주인만 할 수 있어요.', kind: 'bad', code: 'not-owner' });
          const out = fleaManualStartMsg(v.owner, p);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          fleaCache.set(v.vkey, fleaSigOf(v.vkey, v.owner));
          pushFleaToVillage(v.vkey, v.owner);
          pushVillageToOccupants(v.vkey);
          sendToVillage(v.vkey, { t: 'toast', text: `🎪 오늘의 주간 플리마켓이 열렸어요! ${Math.round(FLEA.manualMs / 60000)}분 동안 광장 가판대에서 물물교환·이웃 장터를 즐겨요!`, kind: 'good' });
          return;
        }

        case 'post': {
          const v = resolveSocketVillage(ws);
          const owner = v ? v.owner : p;
          send(ws, { t: 'post', ownerId: owner.id, post: postView(p), capsules: capsuleList(owner), villageOwnerId: owner.id, villageOwnerNick: owner.nick, daily: postDailyView(p) });
          return;
        }

        case 'post_lookup': {
          const norm = normalizeFriendCode(msg.code);
          const found = norm ? findPlayerByFriendCode(norm) : null;
          if (!found) return send(ws, { t: 'post-lookup', ok: false, code: norm, error: '그 친구 코드를 찾을 수 없어요.' });
          send(ws, { t: 'post-lookup', ok: true, code: norm, nick: found.player.nick, villageName: `${found.player.nick}의 온실 마을` });
          return;
        }

        case 'post_send': {
          const norm = normalizeFriendCode(msg.toCode);
          const found = norm ? findPlayerByFriendCode(norm) : null;
          const out = postSendMsg(p, r, found ? found.player : null, found ? found.room.code : r.code, { text: msg.text, gift: msg.gift, replyTo: msg.replyTo });
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          const v = resolveSocketVillage(ws);
          if (v) sendToVillage(v.vkey, { t: 'v3-fx', kind: 'letter', byId: p.id, x: prs ? prs.x : null, y: prs ? prs.y : null });
          return;
        }

        case 'post_read': {
          const out = postReadMsg(p, String(msg.id || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'post_claim': {
          const out = postClaimMsg(p, String(msg.id || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'post_delete': {
          const out = postDeleteMsg(p, String(msg.id || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'capsule_bury': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const out = capsuleBuryMsg(v.owner, p, { title: msg.title, text: msg.text }, v.room.code);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushVillageToOccupants(v.vkey);
          sendToVillage(v.vkey, { t: 'townhall', townhall: townhallView(v.owner) });
          saveSoon();
          return;
        }

        case 'capsule_note': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const out = capsuleNoteMsg(v.owner, p, String(msg.id || ''), msg.text, v.room.code);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          dispatchEvents(out.events, r.code);
          pushVillageToOccupants(v.vkey);
          saveSoon();
          return;
        }

        case 'capsule_open': {
          const v = resolveSocketVillage(ws);
          if (!v) return send(ws, { t: 'toast', text: '지금 마을을 확인할 수 없어요.', kind: 'bad' });
          const out = capsuleOpenMsg(v.owner, p, String(msg.id || ''), v.room.code);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          if (out.already) return send(ws, { t: 'toast', text: '이미 열린 타임캡슐이에요.', kind: '' });
          dispatchEvents(out.events, r.code);
          pushVillageToOccupants(v.vkey);
          sendToVillage(v.vkey, { t: 'capsule-opened', ownerId: v.owner.id, capsule: out.capsule, memory: out.memory, participants: out.participants, byNick: p.nick });
          sendToVillage(v.vkey, { t: 'townhall', townhall: townhallView(v.owner) });
          saveSoon();
          return;
        }

        case 'visit_policy': {
          const out = setVisitPolicy(p, String(msg.policy || ''));
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad' });
          send(ws, { t: 'you', me: out.me });
          send(ws, { t: 'toast', kind: 'good', text: `${VISIT_POLICIES[out.visitPolicy].emoji} 방문 정책을 '${VISIT_POLICIES[out.visitPolicy].label}'로 바꿨어요.` });
          return;
        }
        case 'chat_report': {
          const out = reportChat(p, r, String(msg.msgId || ''));
          return send(ws, { t: 'toast', kind: out.ok ? 'good' : 'bad', text: out.ok ? '신고가 접수됐어요. 고마워요.' : out.error });
        }
        case 'chat_block': {
          const out = setChatBlock(p, String(msg.targetId || ''), msg.block !== false);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad' });
          send(ws, { t: 'you', me: out.me });
          return send(ws, { t: 'toast', kind: 'good', text: msg.block !== false ? '그 이웃의 채팅을 숨겼어요.' : '차단을 풀었어요.' });
        }
        case 'profile': {
          const out = profile(p, r, msg.patch || {});
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad' });
          send(ws, { t: 'you', me: out.me });
          pushPresence();
          return;
        }

        case 'sync': {
          if (prs) prs.place = prs.place || p.id;
          send(ws, {
            t: 'welcome',
            welcome: snapshotFor(r, p, prs ? prs.place : p.id),
            presence: roomPresences(),
            serverTime: Date.now()
          });
          return;
        }

        default:
          return send(ws, { t: 'error', error: '알 수 없는 요청이에요.' });
      }
    } catch (e) {
      console.error('[porong] handler error:', e);
      send(ws, { t: 'error', error: '처리 중 문제가 생겼어요.' });
    }
  });

  ws.on('close', () => {
    const prs = presence.get(player.id);
    if (prs) {
      prs.sockets.delete(ws);
      if (prs.sockets.size === 0) {
        presence.delete(player.id);
        roomOf.delete(player.id);
        pushPresence();
        broadcastRoom(room.code, { t: 'toast', text: `${player.nick} 님이 잠시 자리를 비웠어요.` });
      }
    }
    saveNow();
  });

  ws.on('error', () => {});
});

/* heartbeat */
const hb = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) { /* ignore */ }
  }
}, 30000);

/* 게임 틱 (소식꾼 도착·귀환, 자재 리스폰) + 협동 틱 (미션 자동 시작/종료·보물찾기 종료·NPC 선제 접근) */
const ticker = setInterval(() => {
  try {
    const events = tick();
    for (const ev of events) dispatchEvents([ev], ev.room);
    coopTick();
  } catch (e) {
    console.error('[porong] tick error:', e);
  }
}, 1000);

function shutdown() {
  clearInterval(hb);
  clearInterval(ticker);
  saveNow();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[porong] 포롱 온실 마을 서버 시작: http://0.0.0.0:${PORT} (health: /api/health)`);
});
