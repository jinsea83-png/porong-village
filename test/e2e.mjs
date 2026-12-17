/* 포롱 온실 마을 — 로컬 통합 테스트
   자유 닉네임·캐릭터 외형·선택 관계 태그 · 토큰 재접속/만료 · 24×24(576타일) 지형
   채팅(필터·번역) · 이동 동기화 · 테라포밍 · 채집/수확 · 소식꾼 파견·도착·인사·귀환 · 나가기 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { terraform, gather, harvestTree, harvest, BLOCKED_BY_WATER } from '../src/world.js';
import { generateVillage, blockProtected, BLOCK, MAP_N, blockCount, MAP_TILES, PLAZA, GH } from '../src/terrain.js';

const PORT = 4311;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'porong-e2e-'));

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail) {
  if (ok) { pass++; results.push(`  ✓ ${name}`); }
  else { fail++; results.push(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

function startServer() {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR,
      DISPATCH_ARRIVE_SEC: '2',
      DISPATCH_DURATION_SEC: '5',
      NODE_RESPAWN_SEC: '3',
      HARVEST_COOLDOWN_SEC: '10'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', d => process.stdout.write('[server] ' + d));
  child.stderr.on('data', d => process.stderr.write('[server!] ' + d));
  return child;
}

async function waitHealth(maxMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.status === 200) {
        const j = await r.json();
        if (j.ok) return j;
      }
    } catch (e) { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('health timeout');
}

async function joinRaw(body) {
  const r = await fetch(`${BASE}/api/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ room: 'PORONG-HOME', ...body })
  });
  const j = await r.json();
  return { status: r.status, body: j };
}

async function join(profile) {
  const { status, body } = await joinRaw(profile);
  if (status !== 200 || !body.ok) throw new Error('join failed: ' + JSON.stringify(body));
  return body;
}

class Client {
  constructor(name, token) {
    this.name = name;
    this.token = token;
    this.msgs = [];
    this.waiters = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${this.token}&room=PORONG-HOME`);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', raw => {
        let m;
        try { m = JSON.parse(raw.toString()); } catch (e) { return; }
        m.__at = Date.now();
        this.msgs.push(m);
        for (const w of [...this.waiters]) {
          if (w.pred(m)) {
            this.waiters.splice(this.waiters.indexOf(w), 1);
            clearTimeout(w.timer);
            w.resolve(m);
          }
        }
      });
    });
  }
  mark() { return this.msgs.length; }
  send(obj) { this.ws.send(JSON.stringify(obj)); }
  waitFor(type, timeout = 6000, pred, from = this.msgs.length) {
    const p = m => m.t === type && (!pred || pred(m));
    for (let i = from; i < this.msgs.length; i++) {
      if (p(this.msgs[i])) return Promise.resolve(this.msgs[i]);
    }
    return new Promise((resolve, reject) => {
      const w = { pred: p, resolve };
      w.timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        reject(new Error(`${this.name}: timeout waiting ${type}`));
      }, timeout);
      this.waiters.push(w);
    });
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

/** 3×3 블록 중 땅이 섞여 있어 물 공사를 해 볼 수 있는 보호되지 않은 블록을 고른다 */
function pickTerraformBlock(tiles) {
  for (let by = 0; by < blockCount; by++) {
    for (let bx = 0; bx < blockCount; bx++) {
      if (blockProtected(bx, by)) continue;
      let land = 0, water = 0;
      for (let y = by * BLOCK; y < by * BLOCK + BLOCK; y++) for (let x = bx * BLOCK; x < bx * BLOCK + BLOCK; x++) {
        const t = tiles[y * MAP_N + x];
        if (t === 'w') water++; else land++;
      }
      if (land >= 4 && water <= 4) return { bx, by };
    }
  }
  return { bx: 0, by: 0 };
}

const run = async () => {
  const server = startServer();
  try {
    const health = await waitHealth();
    check('/api/health 200 OK', health.ok === true, JSON.stringify(health));
    check('health 응답에 rooms 포함', typeof health.rooms === 'number');
    check('map 24×24 = 576타일 · 8×8 블록', health.map?.n === 24 && health.map?.tiles === 576 && health.map?.blocks === 8, JSON.stringify(health.map));

    const meta = await (await fetch(`${BASE}/api/meta`)).json();
    check('지형 프리셋 5종 제공', meta.presets?.length === 5, JSON.stringify(meta.presets?.map(p => p.name)));
    check('테라포밍 4종 비용표 제공', !!meta.ops?.path && !!meta.ops?.water);
    check('캐릭터 외형 7종(사람 4 + 귀여운 생물 3)', meta.styles?.length === 7, JSON.stringify(meta.styles?.map(s => s.key)));
    check('귀여운 생물 외형 포함(slime·mushroom·fox)',
      ['slime', 'mushroom', 'fox'].every(k => meta.styles.some(s => s.key === k)));
    check('관계 프리셋 없음(관계 설정 제거)', !('relationshipPresets' in meta), JSON.stringify(Object.keys(meta)));
    check('나무 쿨다운 설정 노출(30초)', meta.config?.treeCooldownMs === 30000, String(meta.config?.treeCooldownMs));
    check('정원 8명 · 기본 방 PORONG-HOME', meta.maxPlayers === 8 && meta.defaultRoom === 'PORONG-HOME');
    check('역할(role) 고정 목록 없음', !('roles' in meta));

    // ---- 자유 입장: 방 코드·닉네임·캐릭터 외형 (관계 태그 없음) ----
    const jA = await join({ nick: '지우', style: 'florist', avatar: { skin: 0, outfit: 0, hat: 0 } });
    const jB = await join({ nick: '민수', style: 'gardener', avatar: { skin: 1, outfit: 2, hat: 2 } });
    check('커스텀 닉네임 입장 token/playerId', !!jA.token && typeof jA.playerId === 'string' && jA.playerId.startsWith('p_'), jA.playerId);
    check('외형(style) 저장', jA.snapshot.me.style === 'florist' && jA.snapshot.me.nick === '지우');
    check('관계 태그 항목이 응답에 없음', !('relationship' in jA.snapshot.me) && !('relationship' in jA.snapshot.players[0]), JSON.stringify(Object.keys(jA.snapshot.me)));
    check('플레이어 ID 고유', jA.playerId !== jB.playerId);
    check('다른 마을 시드', jA.snapshot.me.seed !== jB.snapshot.me.seed, `${jA.snapshot.me.seed} vs ${jB.snapshot.me.seed}`);

    // 같은 외형 여러 명 입장 허용 (가족 자리 잠금 없음)
    const jC = await join({ nick: '지우', style: 'florist' });
    check('같은 외형 중복 입장 허용', jC.snapshot.me.style === 'florist' && jC.playerId !== jA.playerId);
    check('같은 닉네임은 번호를 붙여 구분', jC.snapshot.me.nick === '지우2', jC.snapshot.me.nick);
    // 생물 외형 입장
    const jFox = await join({ nick: '여우', style: 'fox' });
    check('생물 외형(fox) 입장', jFox.snapshot.me.style === 'fox');

    // 닉네임 필터 검증 (관계 태그 입력은 무시된다)
    const badNick = await joinRaw({ nick: 'ㅅㅂ', style: 'gardener' });
    check('욕설 닉네임 거부(400)', badNick.status === 400 && badNick.body.code === 'blocked', JSON.stringify(badNick.body));
    const relIgnored = await joinRaw({ nick: '정상', style: 'gardener', relationship: '010-1234-5678' });
    check('관계 태그 입력은 받지 않고 무시', relIgnored.status === 200 && !('relationship' in relIgnored.body.snapshot.me), JSON.stringify(relIgnored.body.code || Object.keys(relIgnored.body.snapshot?.me || {})));
    const anon = await joinRaw({ nick: '', style: 'slime' });
    check('빈 닉네임은 기본 이름 자동 지음', anon.status === 200 && anon.body.snapshot.me.nick === '포롱이', anon.body.snapshot?.me?.nick);

    // 토큰 재접속: 저장프로필 반영
    const rejoin = await joinRaw({ token: jB.token, nick: '민수바뀜', style: 'mushroom' });
    check('토큰 재접속(resumed) + 프로필 반영',
      rejoin.status === 200 && rejoin.body.resumed === true && rejoin.body.snapshot.me.style === 'mushroom',
      JSON.stringify(rejoin.body.snapshot?.me && { s: rejoin.body.snapshot.me.style, n: rejoin.body.snapshot.me.nick }));
    // unknown token → 404 token-expired, 새 손님을 만들지 않는다
    const roomBefore = await (await fetch(`${BASE}/api/room/PORONG-HOME`)).json();
    const stale = await joinRaw({ token: 'stale-token-from-old-sleep', nick: '아무개', style: 'gardener' });
    const roomAfter = await (await fetch(`${BASE}/api/room/PORONG-HOME`)).json();
    check('만료된 토큰은 404 token-expired', stale.status === 404 && stale.body.code === 'token-expired', JSON.stringify(stale.body));
    check('만료된 토큰으로 새 손님을 만들지 않음', roomBefore.players.length === roomAfter.players.length, `${roomBefore.players.length} → ${roomAfter.players.length}`);

    // ---- 24×24 지형 기본 ----
    const w0 = jA.snapshot;
    check('마을 지형 576타일', w0.village.map.tiles.length === 576, String(w0.village.map.tiles.length));
    check('물 비율 20~60% 가드', w0.village.water >= 0.2 && w0.village.water <= 0.6, String(w0.village.water));
    check('채집 노드 16개', Object.keys(w0.village.map.nodes).length === 16, String(Object.keys(w0.village.map.nodes).length));
    check('스냅샷 config.maxPlayers=8', w0.config.maxPlayers === 8);

    // ---- 접속 ----
    const a = new Client('지우', jA.token);
    const b = new Client('민수', jB.token);
    const m0 = a.mark(), n0 = b.mark();
    await a.connect();
    await b.connect();
    const wA = await a.waitFor('welcome', 6000, null, m0);
    const wB = await b.waitFor('welcome', 6000, null, m0 * 0 + n0);
    check('welcome 수신(지우)', !!wA.welcome?.me?.id);
    check('welcome 수신(민수)', !!wB.welcome?.me?.id);
    check('welcome에 role/curfew 없음', !('role' in wA.welcome.me) && !('curfew' in wA.welcome) && !('child' in wA.welcome.me));

    // ---- 채팅 ----
    const mChat = b.mark();
    a.send({ t: 'chat', text: '안녕 민수! 같이 놀자', lang: 'ko' });
    const chatB = await b.waitFor('chat', 5000, null, mChat);
    check('채팅 실시간 수신', chatB.msg.text.includes('안녕'), chatB.msg.text);
    check('채팅에 style 포함·관계 없음', chatB.msg.style === 'florist' && !('relationship' in chatB.msg));
    check('번역 사전 en 제공', !!chatB.msg.tr?.en, JSON.stringify(chatB.msg.tr));

    // 필터 3등급
    const mBlock = a.mark();
    a.send({ t: 'chat', text: 'ㅅㅂ', lang: 'ko' });
    const blocked = await a.waitFor('chat-error', 3000, null, mBlock);
    check('욕설 차단(등급1)', blocked.code === 'blocked', JSON.stringify(blocked));

    const mPriv = a.mark();
    a.send({ t: 'chat', text: '010-1234-5678 로 연락줘', lang: 'ko' });
    const priv = await a.waitFor('chat-error', 3000, null, mPriv);
    check('개인정보 경고(등급3)', priv.code === 'private', JSON.stringify(priv));

    const mMask = b.mark();
    a.send({ t: 'chat', text: '너 바보야', lang: 'ko' });
    const masked = await b.waitFor('chat', 3000, null, mMask);
    check('경미 비속어 마스킹(등급2)', masked.msg.text.includes('**') && masked.msg.masked === true, masked.msg.text);

    // ---- 방문 + 이동 동기화 ----
    const mGoto = a.mark();
    a.send({ t: 'goto', place: jB.playerId });
    const placeMsg = await a.waitFor('place', 4000, null, mGoto);
    check('민수 마을 방문', placeMsg.village.ownerId === jB.playerId);
    await sleep(300);

    const mMove = b.mark();
    a.send({ t: 'move', x: 10.5, y: 12.5, dir: 'left', moving: true });
    const mv = await b.waitFor('move', 4000, m => m.id === jA.playerId, mMove);
    check('같은 마을 이동 동기화', Math.abs(mv.x - 10.5) < 0.05 && mv.place === jB.playerId, JSON.stringify(mv));

    // ---- 테라포밍 (24×24) ----
    const mHome = a.mark();
    a.send({ t: 'goto', place: jA.playerId });
    await a.waitFor('place', 3000, m => m.village.ownerId === jA.playerId, mHome);
    await sleep(200);

    const beforeWater = wA.welcome.village.water;
    const blk = pickTerraformBlock(wA.welcome.village.map.tiles);
    const mTerra = a.mark();
    a.send({ t: 'terra', op: 'water', bx: blk.bx, by: blk.by });
    const youTerra = await a.waitFor('you', 4000, m => m.me.coins !== wA.welcome.me.coins, mTerra);
    check('연못 공사 → 코인 차감(150)', youTerra.me.coins === wA.welcome.me.coins - 150, `${wA.welcome.me.coins} → ${youTerra.me.coins}`);
    check('연못 공사 → 물 비율 증가', youTerra.me.water > beforeWater, `${beforeWater} → ${youTerra.me.water}`);
    check('공사 후 되돌리기 가능', youTerra.me.canUndo === true);
    const mUndo = a.mark();
    a.send({ t: 'undo' });
    const youUndo = await a.waitFor('you', 3000, m => m.me.canUndo === false, mUndo);
    check('되돌리기 50% 환급', youUndo.me.coins === wA.welcome.me.coins - 75, String(youUndo.me.coins));

    // 보호 구역(온실·광장 블록) 공사 거부
    const prot = blockProtected(3, 3) || blockProtected(4, 4);
    check('온실·광장 블록은 보호 구역', prot === true);
    let protErr = null;
    {
      const mP = a.mark();
      a.send({ t: 'terra', op: 'path', bx: 3, by: 3 });
      const err = await a.waitFor('toast', 3000, null, mP).catch(() => null);
      protErr = err?.text || null;
    }
    check('보호 구역 공사 거부 안내', !!protErr && protErr.includes('보호'), String(protErr));

    // 물 비율 60% / 20% 가드 — 단위 테스트(자원 무제한 가짜 플레이어)
    const fake = {
      id: 'p_test', nick: '테스트', style: 'gardener',
      map: generateVillage('pond', 1234567),
      coins: 999999, mats: { wood: 9999, seed: 9999, stone: 9999 }, rare: 0,
      terra: { undo: null }, exchange: { date: '2026-12-17', spent: 0 },
      scout: { run: null, daily: { date: '2026-12-17', mat: 0, coin: 0 }, news: [] },
      harvestAt: 0, gems: 0, lang: 'ko', autoTranslate: true, relationship: '',
      preset: 'pond', seed: 1234567, avatar: { skin: 0, outfit: 0, hat: 0 }
    };
    const fakeRoom = { code: 'TEST', players: { p_test: fake }, chats: [], respawns: [] };
    let guardMsg = null;
    for (let by = 0; by < blockCount && !guardMsg; by++) {
      for (let bx = 0; bx < blockCount && !guardMsg; bx++) {
        const r = terraform(fake, fakeRoom, 'water', bx, by);
        if (!r.ok && r.error.includes('물 비율')) guardMsg = r.error;
      }
    }
    check('물 60% 상한 가드 (576타일 기준)', !!guardMsg, guardMsg || '가드 미발동');

    let lowGuard = null;
    for (let by = 0; by < blockCount && !lowGuard; by++) {
      for (let bx = 0; bx < blockCount && !lowGuard; bx++) {
        const r = terraform(fake, fakeRoom, 'land', bx, by);
        if (!r.ok && r.error.includes('물 비율')) lowGuard = r.error;
      }
    }
    check('물 20% 하한 가드 (576타일 기준)', !!lowGuard, lowGuard || '하한 미발동');

    // ---- 채집 / 수확 (걸어가서만 수확 · 물 건너 원격 수확 금지) ----
    const mSync = a.mark();
    a.send({ t: 'sync' });
    const wSync = await a.waitFor('welcome', 3000, null, mSync);
    const mapA = wSync.welcome.village.map;
    const nodesNow = Object.keys(mapA.nodes);
    check('동기화 후 남은 채집 노드', nodesNow.length > 0, String(nodesNow.length));

    // 시작 위치(10.5, 13.5)에서 걸어갈 수 있으면서 가깝지 않은 노드·나무를 고른다
    const walkableOf = (map, x, y) => {
      if (x < 0 || y < 0 || x >= MAP_N || y >= MAP_N) return false;
      if (map.tiles[y * MAP_N + x] === 'w') return false;
      if (GH.some(([gx, gy]) => gx === x && gy === y)) return false;
      return true;
    };
    const reachSet = (map, sx, sy) => {
      const seen = new Set();
      if (!walkableOf(map, sx, sy)) return seen;
      const q = [[sx, sy]]; seen.add(sy * MAP_N + sx);
      for (let h = 0; h < q.length; h++) {
        const [x, y] = q[h];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (!walkableOf(map, nx, ny)) continue;
          const k = ny * MAP_N + nx;
          if (seen.has(k)) continue;
          seen.add(k); q.push([nx, ny]);
        }
      }
      return seen;
    };
    const nearStart = (tx, ty) => Math.abs(10.5 - (tx + 0.5)) <= 1.6 && Math.abs(13.5 - (ty + 0.5)) <= 1.6;
    const reach = reachSet(mapA, 10, 13);
    let nodeIdx = -1, stand = null;
    for (const k of nodesNow) {
      const i = Number(k), nx = i % MAP_N, ny = Math.floor(i / MAP_N);
      if (nearStart(nx, ny) || !reach.has(i)) continue;
      const cand = [[nx + 1, ny], [nx - 1, ny], [nx, ny + 1], [nx, ny - 1]].find(([x, y]) => walkableOf(mapA, x, y) && reach.has(y * MAP_N + x));
      if (cand) { nodeIdx = i; stand = cand; break; }
    }
    check('걸어갈 수 있는 자재 노드 찾음', nodeIdx >= 0, `nodes=${nodesNow.length}`);

    // 1) 이동 없이(멀리서) 채집 요청 → 거부되어야 한다
    const matsBeforeFar = JSON.stringify(wSync.welcome.me.mats);
    const mFar = a.mark();
    a.send({ t: 'gather', idx: nodeIdx });
    const farToast = await a.waitFor('toast', 3000, m => m.kind === 'bad', mFar);
    check('멀리서 원격 채집 거부(too-far)', farToast.code === 'too-far' || /가까이/.test(farToast.text || ''), JSON.stringify(farToast));
    const mSync2 = a.mark(); a.send({ t: 'sync' }); const wSync2 = await a.waitFor('welcome', 3000, null, mSync2);
    check('거부 시 자재 변화 없음', JSON.stringify(wSync2.welcome.me.mats) === matsBeforeFar);

    // 2) 노드 옆 타일로 이동한 뒤 채집 → 성공
    a.send({ t: 'move', x: stand[0] + 0.5, y: stand[1] + 0.5, dir: 'down', moving: false });
    await sleep(150);
    const mGather = a.mark();
    a.send({ t: 'gather', idx: nodeIdx });
    const gatherYou = await a.waitFor('you', 3000, null, mGather);
    const gatherFx = await a.waitFor('fx', 3000, m => m.kind === 'gather', mGather);
    const nodesMsg = await a.waitFor('nodes', 3000, null, mGather);
    check('걸어가서 가까이서 채집 성공 + 자재 증가 + fx', !!gatherYou.me.mats && !!gatherFx.mat && gatherFx.count >= 1, JSON.stringify(gatherFx));
    check('채집한 노드는 맵에서 사라짐', !(String(nodeIdx) in nodesMsg.nodes), String(nodeIdx));

    // 3) 나무(사과나무·참나무) 흔들기 수확 + 30초 쿨다운
    const treeList = mapA.decs.filter(d => d.type === 'tree');
    let treeIdx = -1, treeStand = null;
    for (const d of treeList) {
      const i = d.y * MAP_N + d.x;
      if (nearStart(d.x, d.y) || !reach.has(i)) continue;
      const cand = [[d.x + 1, d.y], [d.x - 1, d.y], [d.x, d.y + 1], [d.x, d.y - 1]].find(([x, y]) => walkableOf(mapA, x, y) && reach.has(y * MAP_N + x));
      if (cand) { treeIdx = i; treeStand = cand; break; }
    }
    check('걸어갈 수 있는 나무 찾음', treeIdx >= 0, `trees=${treeList.length}`);
    // 시작 지점(온실 앞)으로 돌아간 뒤 멀리서 나무 수확 시도 → 거부
    a.send({ t: 'move', x: 10.5, y: 13.5, dir: 'down', moving: false });
    await sleep(150);
    const mTreeFar = a.mark(); a.send({ t: 'tree', idx: treeIdx });
    const treeFar = await a.waitFor('toast', 3000, m => m.kind === 'bad', mTreeFar);
    check('멀리서 나무 수확 거부(too-far)', treeFar.code === 'too-far' || /가까이/.test(treeFar.text || ''), JSON.stringify(treeFar));
    a.send({ t: 'move', x: treeStand[0] + 0.5, y: treeStand[1] + 0.5, dir: 'down', moving: false });
    await sleep(150);
    const coinsBeforeTree = wSync2.welcome.me.coins;
    const mTree = a.mark();
    a.send({ t: 'tree', idx: treeIdx });
    const treeYou = await a.waitFor('you', 3000, m => m.me.treeCd && Object.keys(m.me.treeCd).length > 0, mTree);
    const treeFx = await a.waitFor('fx', 3000, m => m.kind === 'tree', mTree);
    check('나무 수확 보상(목재·코인) + fx', treeFx.wood >= 2 && treeFx.coins >= 4 && treeYou.me.coins > coinsBeforeTree, JSON.stringify({ wood: treeFx.wood, coins: treeFx.coins, fruit: treeFx.fruit }));
    check('나무 쿨다운 기록(treeCd 30초)', treeYou.me.treeCd[String(treeIdx)] > Date.now(), JSON.stringify(treeYou.me.treeCd));
    const mTreeCd = a.mark(); a.send({ t: 'tree', idx: treeIdx });
    const cdToast = await a.waitFor('toast', 3000, m => m.kind === 'bad', mTreeCd);
    check('나무 쿨다운 중 재수확 거부 안내', cdToast.code === 'cooldown' && /초 뒤/.test(cdToast.text || ''), JSON.stringify(cdToast));

    // 4) 온실 수확 — 시작 위치(온실 앞)로 돌아가서 수확
    a.send({ t: 'move', x: 10.5, y: 13.5, dir: 'down', moving: false });
    await sleep(150);
    const mHarv = a.mark();
    a.send({ t: 'harvest' });
    const harv = await a.waitFor('you', 3000, m => m.me.harvestAt > 0, mHarv);
    check('온실 수확 쿨다운 설정', harv.me.harvestAt > Date.now());

    // 5) 물 건너 노드·나무는 다리(길)를 놓기 전엔 수확 불가 — 고정 지형 단위 검증
    {
      const tiles = new Array(MAP_TILES).fill('g');
      const heights = new Array(MAP_TILES).fill(0);
      for (let y = 0; y < MAP_N; y++) tiles[y * MAP_N + 11] = 'w'; // x=11 세로 개울 (완전한 물 장벽)
      const nodeFar = 5 * MAP_N + 12;   // 개울 건너 (12,5)
      const nodeFar2 = 5 * MAP_N + 15;  // 같은 건너편 강둑 (15,5)
      const treeFar = 6 * MAP_N + 13;   // 개울 건너 (13,6)
      const fake = {
        id: 'p_craft', nick: '공사', style: 'gardener',
        map: { tiles, heights, decs: [{ x: 13, y: 6, type: 'tree' }], nodes: { [nodeFar]: 'stone', [nodeFar2]: 'wood' } },
        coins: 1000, mats: { wood: 999, seed: 999, stone: 999 }, rare: 0,
        terra: { undo: null }, exchange: { date: '2026-12-18', spent: 0 },
        scout: { run: null, daily: { date: '2026-12-18', mat: 0, coin: 0 }, news: [] },
        harvestAt: 0, treeCd: {}, gems: 0, lang: 'ko', autoTranslate: true,
        preset: 'river', seed: 1, avatar: { skin: 0, outfit: 0, hat: 0 }
      };
      const fakeRoom = { code: 'CRAFT', players: { p_craft: fake }, chats: [], respawns: [] };

      const gFar = gather(fake, fakeRoom, nodeFar, { x: 10.5, y: 5.5 });
      check('물 건너 노드 원격 채집 차단', !gFar.ok && gFar.code === 'blocked' && gFar.error === BLOCKED_BY_WATER, JSON.stringify(gFar));
      const tFar = harvestTree(fake, fakeRoom, treeFar, { x: 10.5, y: 6.5 });
      check('물 건너 나무 원격 수확 차단', !tFar.ok && tFar.code === 'blocked' && tFar.error === BLOCKED_BY_WATER, JSON.stringify(tFar));
      const gWater = gather(fake, fakeRoom, nodeFar, { x: 11.5, y: 5.5 });
      check('물 위에서 건너편 노드 채집 차단', !gWater.ok && gWater.code === 'blocked', JSON.stringify(gWater));
      check('차단 시 자재·노드·쿨다운 그대로', fake.mats.stone === 999 && fake.coins === 1000 && (String(nodeFar) in fake.map.nodes) && Object.keys(fake.treeCd).length === 0);

      // 길(path) 공사: 물 타일 위에 놓으면 판자길(p) = 나무 다리가 되어 건널 수 있다
      const bridge = terraform(fake, fakeRoom, 'path', 3, 1); // x 9..11, y 3..5 → (11,3~5) 물이 다리로
      check('물 위 길 공사 = 나무 다리 생성', bridge.ok === true && fake.map.tiles[5 * MAP_N + 11] === 'p', JSON.stringify(bridge.error || ''));
      const gOk = gather(fake, fakeRoom, nodeFar, { x: 11.5, y: 5.5 });
      check('다리를 놓으면 건너편 노드 채집 가능', gOk.ok === true && fake.mats.stone > 999, JSON.stringify(gOk.error || gOk.kind));
      const tOk = harvestTree(fake, fakeRoom, treeFar, { x: 12.5, y: 6.5 });
      check('건너편 나무 수확(가까이) 성공', tOk.ok === true && tOk.wood >= 2, JSON.stringify(tOk.error || tOk.wood));
      const gTooFar = gather(fake, fakeRoom, nodeFar2, { x: 12.5, y: 5.5 });
      check('같은 땅이라도 멀면 수확 거부(가까이 걸어가기)', !gTooFar.ok && gTooFar.code === 'too-far', JSON.stringify(gTooFar));
      const woodBefore = fake.mats.wood;
      const gNear = gather(fake, fakeRoom, nodeFar2, { x: 14.5, y: 5.5 });
      check('걸어가 가까이서야 건너편 노드 채집 성공', gNear.ok === true && fake.mats.wood > woodBefore, JSON.stringify(gNear.error || gNear.kind));
    }

    // ---- 소식꾼 파견 ----
    const mDisp = a.mark();
    a.send({ t: 'dispatch', toId: jB.playerId });
    const sent = await a.waitFor('scout-sent', 4000, null, mDisp);
    check('소식꾼 파견 시작', sent.run.toId === jB.playerId && sent.run.arrived === false);

    const mArr = b.mark();
    const arrived = await b.waitFor('scout-arrived', 8000, null, mArr);
    check('상대 화면에 소식꾼 도착', arrived.fromId === jA.playerId, JSON.stringify(arrived.fromNick));

    const momVillage = await b.waitFor('village', 4000, m => (m.village?.scouts || []).length > 0, mArr);
    check('민수 마을 scouts 배열에 소식꾼', momVillage.village.scouts[0].fromId === jA.playerId);

    const mGreet = a.mark();
    b.send({ t: 'greet', fromId: jA.playerId });
    const greetMsg = await a.waitFor('scout-greeted', 5000, null, mGreet);
    check('인사 → 보낸 사람에게 실시간 알림', greetMsg.greets === 1, JSON.stringify(greetMsg));

    const mRet = a.mark();
    const returned = await a.waitFor('scout-returned', 14000, null, mRet);
    check('소식꾼 귀환 + 소식 카드', !!returned.news?.rumor, returned.news?.rumor);
    check('귀환 보상 코인/자재', returned.news.reward.coins >= 0 && Object.values(returned.news.reward.mats).reduce((a, b) => a + b, 0) >= 0);

    // ---- 프로필 설정 (외형·관계·언어) ----
    const mProf = b.mark();
    b.send({ t: 'profile', patch: { lang: 'en', autoTranslate: true, style: 'slime' } });
    const bYou = await b.waitFor('you', 3000, m => m.me.lang === 'en', mProf);
    check('언어·외형 변경 반영(관계 필드 없음)', bYou.me.lang === 'en' && bYou.me.style === 'slime' && !('relationship' in bYou.me));
    // 잘못된 프로필 패치는 거부
    const mBad = b.mark();
    b.send({ t: 'profile', patch: { nick: 'ㅅㅂ' } });
    const badToast = await b.waitFor('toast', 3000, null, mBad);
    check('욕설 닉네임 변경 거부 안내', badToast.kind === 'bad' && badToast.text.includes('차단'), JSON.stringify(badToast));

    // ---- 저장 확인 ----
    await sleep(900);
    const stateFile = path.join(DATA_DIR, 'state.json');
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const room = saved.rooms['PORONG-HOME'];
    check('파일 영속화(state.json)', !!(room?.players?.[jA.playerId]), Object.keys(room?.players || {}).join(','));
    check('채팅 로그 저장', room.chats.length > 0, String(room.chats.length));
    check('저장 파일에 role/child 없음', Object.values(room.players).every(p => !('role' in p) && !('child' in p) && !('curfew' in p)));

    const health2 = await (await fetch(`${BASE}/api/health`)).json();
    check('동시 접속 2클라이언트', health2.online === 2, String(health2.online));

    // ---- 나가기(정리) ----
    const lv = await fetch(`${BASE}/api/leave`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room: 'PORONG-HOME', token: jA.token })
    });
    const lvJ = await lv.json();
    check('마을 나가기 API', lv.status === 200 && lvJ.ok === true && lvJ.playerId === jA.playerId, JSON.stringify(lvJ));
    await sleep(200);
    const roomAfterLeave = await (await fetch(`${BASE}/api/room/PORONG-HOME`)).json();
    check('나간 플레이어는 방에서 제거', !roomAfterLeave.players.some(p => p.id === jA.playerId));

    // ---- 정원 8명 제한 ----
    const roomNow = (await (await fetch(`${BASE}/api/room/PORONG-HOME`)).json()).players.length;
    for (let i = roomNow; i < 8; i++) await join({ nick: `손님${i}`, style: 'leaf' });
    const ninth = await joinRaw({ nick: '아홉번째', style: 'leaf' });
    check('정원(8명) 초과 입장 거부(409)', ninth.status === 409 && ninth.body.code === 'room-full', JSON.stringify(ninth.body));

    // ---- 소스에 개인 실명·가족 역할·셧다운 기능 없음 ----
    const root = path.resolve(import.meta.dirname, '..');
    // (filter.js의 번역 사전 단어 '아빠/엄마'는 채팅 번역용 일반 단어라 제외)
    const files = ['server.js', 'public/index.html', 'public/app.js', 'public/style.css', 'src/world.js', 'src/terrain.js'];
    const all = files.map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    const forbidden = ['하준', '석진', '보라', '아빠', '엄마', '어린이 모드', 'curfew', 'childMode', 'ROLE_INFO', 'role-taken'];
    const hits = forbidden.filter(w => all.includes(w));
    check('개인 실명·가족 역할·셧다운 기능 없음', hits.length === 0, hits.join(','));
    const filterSrc = fs.readFileSync(path.join(root, 'src/filter.js'), 'utf8');
    check('필터에도 개인 실명 없음', !['하준', '석진', '보라'].some(w => filterSrc.includes(w)));
    const srcAll = ['public/index.html', 'public/app.js', 'src/world.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    check('24×24 상수 일치(MAP_N=24)', /MAP_N\s*=\s*24/.test(srcAll) && MAP_N === 24 && MAP_TILES === 576);
    const uiAll = ['public/index.html', 'public/app.js', 'public/style.css'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    check('관계 태그 UI·라벨 없음', !['관계 태그', 'relChips', 'relChip', 'rel-badge', 'relationship'].some(w => uiAll.includes(w)), 'found relationship UI');
    check('세로 회전 안내 배너 제거(강제 가로 회전)', !uiAll.includes('rotateHint') && !uiAll.includes('rotate-hint') && uiAll.includes('forced-landscape'), 'rotate-hint should be gone');
    check('캐릭터 스프라이트 파일 존재', ['char_gardener', 'char_florist', 'char_traveler', 'char_leaf', 'char_slime', 'char_mushroom', 'char_fox']
      .every(n => fs.existsSync(path.join(root, 'public', 'assets', n + '.png'))));

    a.close();
    b.close();
  } catch (e) {
    fail++;
    results.push(`  ✗ 예외: ${e.message}`);
    console.error(e);
  } finally {
    server.kill('SIGTERM');
    await sleep(600);
    try { server.kill('SIGKILL'); } catch (e) {}
    try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (e) {}
    console.log('\n=== 포롱 온실 마을 로컬 통합 테스트 ===');
    console.log(results.join('\n'));
    console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
    process.exit(fail === 0 ? 0 : 1);
  }
};

run();
