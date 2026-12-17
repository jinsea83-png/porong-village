/* 포롱 온실 마을 — 로컬 통합 테스트
   HTTP /api/health · 2클라이언트(아빠·엄마) WebSocket 동시 접속
   채팅(필터·번역) · 이동 동기화 · 테라포밍 · 채집/수확 · 소식꾼 파견·도착·인사·귀환 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { terraform } from '../src/world.js';
import { generateVillage } from '../src/terrain.js';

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

async function join(role, nick, avatar) {
  const r = await fetch(`${BASE}/api/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ room: 'PORONG-HOME', role, nick, avatar })
  });
  const j = await r.json();
  if (!r.ok || !j.ok) throw new Error('join failed: ' + JSON.stringify(j));
  return j;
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
  since(ts, type) { return this.msgs.filter(m => m.__at >= ts && (!type || m.t === type)); }
  close() { try { this.ws.close(); } catch (e) {} }
}

const run = async () => {
  const server = startServer();
  try {
    const health = await waitHealth();
    check('/api/health 200 OK', health.ok === true, JSON.stringify(health));
    check('health 응답에 rooms 포함', typeof health.rooms === 'number');

    const meta = await (await fetch(`${BASE}/api/meta`)).json();
    check('지형 프리셋 5종 제공', meta.presets?.length === 5, JSON.stringify(meta.presets?.map(p => p.name)));
    check('테라포밍 4종 비용표 제공', !!meta.ops?.path && !!meta.ops?.water);

    // ---- 입장 ----
    const dadJoin = await join('dad', '아빠', { skin: 0, outfit: 0, hat: 0 });
    const momJoin = await join('mom', '엄마', { skin: 1, outfit: 2, hat: 2 });
    check('아빠 입장 token/playerId', !!dadJoin.token && dadJoin.playerId === 'p_dad');
    check('엄마 입장 (다른 마을 시드)', momJoin.snapshot.me.seed !== dadJoin.snapshot.me.seed,
      `${dadJoin.snapshot.me.seed} vs ${momJoin.snapshot.me.seed}`);

    // 역할 중복 거부
    const dup = await fetch(`${BASE}/api/join`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room: 'PORONG-HOME', role: 'dad', nick: '아빠2' })
    });
    const dupJ = await dup.json();
    check('이미 입장한 역할은 거부(409)', dup.status === 409 && dupJ.code === 'role-taken', JSON.stringify(dupJ));

    const dad = new Client('아빠', dadJoin.token);
    const mom = new Client('엄마', momJoin.token);
    const mDad0 = dad.mark(), mMom0 = mom.mark();
    await dad.connect();
    await mom.connect();

    const wDad = await dad.waitFor('welcome', 6000, null, mDad0);
    const wMom = await mom.waitFor('welcome', 6000, null, mMom0);
    check('아빠 welcome 수신', !!wDad.welcome?.me?.id, JSON.stringify(wDad.welcome?.me?.id));
    check('엄마 welcome 수신', !!wMom.welcome?.me?.id);
    check('마을 지형 144타일', wDad.welcome.village.map.tiles.length === 144);
    check('물 비율 20~60% 가드', wDad.welcome.village.water >= 0.2 && wDad.welcome.village.water <= 0.6,
      String(wDad.welcome.village.water));
    check('채집 노드 8개', Object.keys(wDad.welcome.village.map.nodes).length === 8,
      String(Object.keys(wDad.welcome.village.map.nodes).length));

    // ---- 채팅 ----
    const mChat = mom.mark();
    dad.send({ t: 'chat', text: '안녕 엄마! 같이 놀자', lang: 'ko' });
    const chatMom = await mom.waitFor('chat', 5000, null, mChat);
    check('채팅 실시간 수신(엄마)', chatMom.msg.text.includes('안녕'), chatMom.msg.text);
    check('번역 사전 en 제공', !!chatMom.msg.tr?.en, JSON.stringify(chatMom.msg.tr));

    // 필터 3등급
    const mBlock = dad.mark();
    dad.send({ t: 'chat', text: 'ㅅㅂ', lang: 'ko' });
    const blocked = await dad.waitFor('chat-error', 3000, null, mBlock);
    check('욕설 차단(등급1)', blocked.code === 'blocked', JSON.stringify(blocked));

    const mPriv = dad.mark();
    dad.send({ t: 'chat', text: '010-1234-5678 로 연락줘', lang: 'ko' });
    const priv = await dad.waitFor('chat-error', 3000, null, mPriv);
    check('개인정보 경고(등급3)', priv.code === 'private', JSON.stringify(priv));

    const mMask = mom.mark();
    dad.send({ t: 'chat', text: '너 바보야', lang: 'ko' });
    const masked = await mom.waitFor('chat', 3000, null, mMask);
    check('경미 비속어 마스킹(등급2)', masked.msg.text.includes('**') && masked.msg.masked === true, masked.msg.text);

    // ---- 방문 + 이동 동기화 ----
    const mGoto = dad.mark();
    dad.send({ t: 'goto', place: 'p_mom' });
    const placeMsg = await dad.waitFor('place', 4000, null, mGoto);
    check('엄마 마을 방문', placeMsg.village.ownerId === 'p_mom');
    await sleep(300);

    const mMove = mom.mark();
    dad.send({ t: 'move', x: 4.5, y: 6.5, dir: 'left', moving: true });
    const mv = await mom.waitFor('move', 4000, m => m.id === 'p_dad', mMove);
    check('같은 마을 이동 동기화', Math.abs(mv.x - 4.5) < 0.05 && mv.place === 'p_mom', JSON.stringify(mv));

    // ---- 테라포밍 ----
    const mHome = dad.mark();
    dad.send({ t: 'goto', place: 'p_dad' });
    await dad.waitFor('place', 3000, m => m.village.ownerId === 'p_dad', mHome);
    await sleep(200);

    const beforeWater = wDad.welcome.village.water;
    const mTerra = dad.mark();
    dad.send({ t: 'terra', op: 'water', bx: 0, by: 0 });
    const youTerra = await dad.waitFor('you', 4000, m => m.me.coins !== dadJoin.snapshot.me.coins, mTerra);
    check('연못 공사 → 코인 차감', youTerra.me.coins === dadJoin.snapshot.me.coins - 150,
      `${dadJoin.snapshot.me.coins} → ${youTerra.me.coins}`);
    check('연못 공사 → 물 비율 증가', youTerra.me.water > beforeWater, `${beforeWater} → ${youTerra.me.water}`);

    // 물 비율 60% 가드 — 단위 테스트(자원 무제한 가짜 플레이어)
    const fake = {
      id: 'p_test', nick: '테스트', role: 'dad',
      map: generateVillage('pond', 1234567),
      coins: 999999, mats: { wood: 9999, seed: 9999, stone: 9999 }, rare: 0,
      terra: { undo: null }, exchange: { date: '2026-12-17', spent: 0 },
      scout: { run: null, daily: { date: '2026-12-17', mat: 0, coin: 0 }, news: [] },
      harvestAt: 0, gems: 0, lang: 'ko', autoTranslate: true, child: false,
      curfew: { hour: 22, minute: 0 }, preset: 'pond', seed: 1234567, avatar: { skin: 0, outfit: 0, hat: 0 }
    };
    const fakeRoom = { code: 'TEST', players: { p_test: fake }, chats: [], respawns: [] };
    let guardMsg = null;
    for (let by = 0; by < 4 && !guardMsg; by++) {
      for (let bx = 0; bx < 4 && !guardMsg; bx++) {
        const r = terraform(fake, fakeRoom, 'water', bx, by);
        if (!r.ok && r.error.includes('물 비율')) guardMsg = r.error;
      }
    }
    check('물 60% 상한 가드', !!guardMsg, guardMsg || '가드 미발동');

    // 매립 반복으로 20% 하한 가드
    let lowGuard = null;
    for (let by = 0; by < 4 && !lowGuard; by++) {
      for (let bx = 0; bx < 4 && !lowGuard; bx++) {
        const r = terraform(fake, fakeRoom, 'land', bx, by);
        if (!r.ok && r.error.includes('물 비율')) lowGuard = r.error;
      }
    }
    check('물 20% 하한 가드', !!lowGuard, lowGuard || '하한 가드 미발동');

    // ---- 채집 / 수확 ----
    const mSync = dad.mark();
    dad.send({ t: 'sync' });
    const wSync = await dad.waitFor('welcome', 3000, null, mSync);
    const nodesNow = Object.keys(wSync.welcome.village.map.nodes);
    check('동기화 후 남은 채집 노드', nodesNow.length > 0, String(nodesNow.length));
    const nodeIdx = nodesNow[0];
    const mGather = dad.mark();
    dad.send({ t: 'gather', idx: Number(nodeIdx) });
    const gatherYou = await dad.waitFor('you', 3000, null, mGather);
    check('자재 채집 반영', !!gatherYou.me.mats, JSON.stringify(gatherYou.me.mats));

    const mHarv = dad.mark();
    dad.send({ t: 'harvest' });
    const harv = await dad.waitFor('you', 3000, m => m.me.harvestAt > 0, mHarv);
    check('온실 수확 쿨다운 설정', harv.me.harvestAt > Date.now());

    // ---- 소식꾼 파견 ----
    const mDisp = dad.mark();
    dad.send({ t: 'dispatch', toId: 'p_mom' });
    const sent = await dad.waitFor('scout-sent', 4000, null, mDisp);
    check('소식꾼 파견 시작', sent.run.toId === 'p_mom' && sent.run.arrived === false);

    const mArr = mom.mark();
    const arrived = await mom.waitFor('scout-arrived', 8000, null, mArr);
    check('상대 화면에 소식꾼 도착', arrived.fromId === 'p_dad', JSON.stringify(arrived.fromNick));

    // 엄마 마을에 소식꾼이 보인다 (village broadcast)
    const momVillage = await mom.waitFor('village', 4000, m => (m.village?.scouts || []).length > 0, mArr);
    check('엄마 마을 scouts 배열에 소식꾼', momVillage.village.scouts[0].fromId === 'p_dad');

    const mGreet = dad.mark();
    mom.send({ t: 'greet', fromId: 'p_dad' });
    const greetMsg = await dad.waitFor('scout-greeted', 5000, null, mGreet);
    check('인사 → 보낸 사람에게 실시간 알림', greetMsg.greets === 1, JSON.stringify(greetMsg));

    const mRet = dad.mark();
    const returned = await dad.waitFor('scout-returned', 14000, null, mRet);
    check('소식꾼 귀환 + 소식 카드', !!returned.news?.rumor, returned.news?.rumor);
    check('귀환 보상 코인/자재', returned.news.reward.coins >= 0 && Object.values(returned.news.reward.mats).reduce((a, b) => a + b, 0) >= 0);

    // ---- 언어 설정 (번역 대상) ----
    const mProf = mom.mark();
    mom.send({ t: 'profile', patch: { lang: 'en', autoTranslate: true } });
    const momYou = await mom.waitFor('you', 3000, m => m.me.lang === 'en', mProf);
    check('언어 설정 변경 반영', momYou.me.lang === 'en', momYou.me.lang);

    // ---- 저장 확인 ----
    await sleep(900);
    const stateFile = path.join(DATA_DIR, 'state.json');
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const room = saved.rooms['PORONG-HOME'];
    check('파일 영속화(state.json)', !!room?.players?.p_dad, Object.keys(saved.rooms || {}).join(','));
    check('채팅 로그 저장', room.chats.length > 0, String(room.chats.length));

    // 동시 접속 2명
    const health2 = await (await fetch(`${BASE}/api/health`)).json();
    check('동시 접속 2클라이언트', health2.online === 2, String(health2.online));

    dad.close();
    mom.close();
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
