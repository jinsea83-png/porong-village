/* 포롱 온실 마을 — 실시간 서버
   Express(정적 서빙 + REST) + ws(실시간 동기화) 단일 프로세스 */

import express from 'express';
import { WebSocketServer } from 'ws';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadState, saveNow, getState, getRoom, joinRoom, leaveRoom, findPlayer, snapshotFor, villageView,
  meView, say, gather, harvestTree, harvest, terraform, undo, shop, dispatch, greet, tick,
  profile, publicPlayers, CONFIG, PRESETS, PRESET_ORDER, OPS, MAT_INFO,
  STYLE_INFO, STYLE_ORDER, NICK_SUGGESTIONS, JOB_POOL,
  claimMission, checkIn, missionsView, gardenView, plantCrop, tendCrop, harvestCrop,
  breedCrops, craftGift, greenhouseMeta, farmPlant, farmHarvest,
  setGreenhousePreset, upgradeGreenhouse, requestDeliver, requestClaim, requestsView, requestsMeta, lettersView,
  GH_LEVELS, GH_PRESETS, GH_PRESET_ORDER,
  bumpMission, CROPS, ATTEND_DAYS, GARDEN_PLOTS, RARE_BREEDS, CRAFT_RECIPES,
  talkNpc, chooseNpc, talkNpcAt, chooseNpcAt, giftNpc, claimGift, party, advanceNpcDay, npcMeta, townhallView,
  visitByCode, findPlayerByFriendCode, normalizeFriendCode, resolvePlace
} from './src/world.js';
import { START_POS, MAP_N, MAP_TILES, blockCount } from './src/terrain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const PORT = Number(process.env.PORT || 4173);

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
    crops: Object.values(CROPS),
    gardenPlots: GARDEN_PLOTS,
    greenhouse: greenhouseMeta(),
    ghLevels: Object.values(GH_LEVELS),
    ghPresets: GH_PRESET_ORDER.map(k => ({ key: k, ...GH_PRESETS[k] })),
    requests: requestsMeta(),
    attendDays: ATTEND_DAYS,
    nickSuggestions: NICK_SUGGESTIONS,
    npcs: npcMeta(),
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
  const out = joinRoom({ room: room || CONFIG.defaultRoom, nick, style, avatar, job, token });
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
    room: { code: r.code, name: r.name },
    resumed: out.resumed,
    snapshot: snapshotFor(r, out.player, out.player.id)
  });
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
    broadcastRoom(r.code, { t: 'presence', presence: roomPresences(r.code), players: publicPlayers(r) });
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
  res.send(INDEX_HTML.replace('<!--OG_META-->', meta));
}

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
app.get(['/', '/index.html'], renderIndex);
app.get('*', renderIndex);

/* ---------- 실시간 ---------- */
/** playerId -> { place, x, y, dir, emote, moving, sockets:Set<ws> } */
const presence = new Map();
const roomOf = new Map(); // playerId -> roomCode

function presenceView(pid) {
  const pr = presence.get(pid);
  if (!pr) return null;
  return { id: pid, place: pr.place, x: +pr.x.toFixed(2), y: +pr.y.toFixed(2), dir: pr.dir, emote: pr.emote || null, moving: !!pr.moving };
}

function roomPresences(code) {
  const out = [];
  for (const [pid, pr] of presence) {
    if (roomOf.get(pid) === code && pr.sockets.size > 0) out.push(presenceView(pid));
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

function broadcastPlace(roomCode, placeId, obj, exceptWs) {
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue;
    if (ws.roomCode !== roomCode) continue;
    if (exceptWs && ws === exceptWs) continue;
    const pr = presence.get(ws.playerId);
    if (!pr) continue;
    if (pr.place !== placeId) continue;
    send(ws, obj);
  }
}

function dispatchEvents(events, roomCode) {
  for (const ev of events || []) {
    const code = ev.room || roomCode;
    if (ev.toPlayer) sendToPlayer(code, ev.toPlayer, ev.msg);
    else if (ev.toPlace) broadcastPlace(code, ev.toPlace, ev.msg);
    else if (ev.room || ev.toAll) broadcastRoom(code, ev.msg);
  }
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
    pr = { place: player.id, x: START_POS.x, y: START_POS.y, dir: 'down', emote: null, moving: false, sockets: new Set() };
    presence.set(player.id, pr);
  }
  pr.sockets.add(ws);
  roomOf.set(player.id, room.code);
  player.lastSeen = Date.now();

  send(ws, {
    t: 'welcome',
    welcome: snapshotFor(room, player, pr.place),
    presence: roomPresences(room.code),
    serverTime: Date.now()
  });

  broadcastRoom(room.code, { t: 'presence', presence: roomPresences(room.code), players: publicPlayers(room) }, ws);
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
          const target = r.players[String(msg.place || '')];
          const place = target ? target.id : p.id;
          if (target && place !== p.id) bumpMission(p, 'visit');
          if (prs) { prs.place = place; prs.x = START_POS.x; prs.y = START_POS.y; prs.moving = false; }
          send(ws, { t: 'place', place, village: villageView(r, place), presence: roomPresences(r.code) });
          return broadcastRoom(r.code, { t: 'presence', presence: roomPresences(r.code), players: publicPlayers(r) });
        }

        case 'visit_code': {
          // 친구 코드로 놀러가기 (같은 방이면 그대로, 다른 방이면 "방코드:playerId" 자리로)
          const out = visitByCode(msg.code);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          const key = out.room.code === r.code ? out.player.id : `${out.room.code}:${out.player.id}`;
          if (out.player.id !== p.id) bumpMission(p, 'visit');
          if (prs) { prs.place = key; prs.x = START_POS.x; prs.y = START_POS.y; prs.moving = false; }
          send(ws, { t: 'place', place: key, village: villageView(r, key), presence: roomPresences(r.code), visit: true });
          broadcastRoom(r.code, { t: 'presence', presence: roomPresences(r.code), players: publicPlayers(r) });
          return;
        }

        case 'chat': {
          const out = say(p, r, msg.text, msg.lang || p.lang);
          if (!out.ok) return send(ws, { t: 'chat-error', code: out.code, error: out.error });
          bumpMission(p, 'social');
          broadcastRoom(r.code, { t: 'chat', msg: out.msg });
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
          const out = gather(p, r, Number(msg.idx), prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'tree': {
          const out = harvestTree(p, r, Number(msg.idx), prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code, left: out.left });
          return dispatchEvents(out.events, r.code);
        }

        case 'harvest': {
          const out = harvest(p, r, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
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
          return dispatchEvents(out.events, r.code);
        }

        case 'tend': {
          const out = tendCrop(p, r, msg.plot, prs ? { x: prs.x, y: prs.y } : null);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'crop': {
          const out = harvestCrop(p, r, msg.plot, prs ? { x: prs.x, y: prs.y } : null);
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
          return dispatchEvents(out.events, r.code);
        }

        case 'farm_harvest': {
          const out = farmHarvest(p, r, Number(msg.idx), prs ? { x: prs.x, y: prs.y } : null, msg.weather);
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad', code: out.code });
          return dispatchEvents(out.events, r.code);
        }

        case 'npc_talk': {
          const place = prs ? prs.place : p.id;
          const pos = prs ? { x: prs.x, y: prs.y } : null;
          const npcId = String(msg.npcId || '');
          const visiting = !!(place && place !== p.id);
          const out = visiting ? talkNpcAt(p, r, place, npcId, pos) : talkNpc(p, r, npcId, pos);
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
          const out = giftNpc(p, r, String(msg.npcId || ''), String(msg.item || ''), prs ? { x: prs.x, y: prs.y } : null);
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

        case 'missions': {
          return send(ws, { t: 'missions', missions: missionsView(p) });
        }

        case 'profile': {
          const out = profile(p, r, msg.patch || {});
          if (!out.ok) return send(ws, { t: 'toast', text: out.error, kind: 'bad' });
          send(ws, { t: 'you', me: out.me });
          broadcastRoom(r.code, { t: 'presence', presence: roomPresences(r.code), players: publicPlayers(r) });
          return;
        }

        case 'sync': {
          if (prs) prs.place = prs.place || p.id;
          send(ws, {
            t: 'welcome',
            welcome: snapshotFor(r, p, prs ? prs.place : p.id),
            presence: roomPresences(r.code),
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
        broadcastRoom(room.code, { t: 'presence', presence: roomPresences(room.code), players: publicPlayers(room) });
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

/* 게임 틱 (소식꾼 도착·귀환, 자재 리스폰) */
const ticker = setInterval(() => {
  try {
    const events = tick();
    for (const ev of events) dispatchEvents([ev], ev.room);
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
