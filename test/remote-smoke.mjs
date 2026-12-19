/* 포롱 온실 마을 — 배포된 원격 서버 스모크 테스트 (Node)
   HTTPS /api/health · /api/meta · 자유 닉네임·외형·관계(선택) · 48×48 · 만료 토큰 · 나가기 정리
   사용법: node test/remote-smoke.mjs https://porong-village.onrender.com */
import { WebSocket } from 'ws';

const BASE = process.argv[2] || 'https://porong-village.onrender.com';
const WS_BASE = BASE.replace(/^http/, 'ws');
const ROOM = 'PORONG-HOME';

let pass = 0, fail = 0;
const out = [];
const check = (name, ok, detail) => {
  if (ok) { pass++; out.push(`  ✓ ${name}`); }
  else { fail++; out.push(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function join(body) {
  const r = await fetch(`${BASE}/api/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ room: ROOM, ...body })
  });
  let j = {};
  try { j = await r.json(); } catch { /* ignore */ }
  return { status: r.status, body: j };
}

async function leave(token) {
  try {
    await fetch(`${BASE}/api/leave`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room: ROOM, token })
    });
  } catch { /* ignore */ }
}

class Client {
  constructor(name, token) {
    this.name = name; this.token = token; this.msgs = []; this.waiters = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`${WS_BASE}/ws?token=${this.token}&room=${ROOM}`);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', raw => {
        let m; try { m = JSON.parse(raw.toString()); } catch { return; }
        this.msgs.push(m);
        for (const w of [...this.waiters]) {
          if (w.pred(m)) { this.waiters.splice(this.waiters.indexOf(w), 1); clearTimeout(w.timer); w.resolve(m); }
        }
      });
    });
  }
  mark() { return this.msgs.length; }
  send(o) { this.ws.send(JSON.stringify(o)); }
  waitFor(type, timeout = 8000, pred, from = this.msgs.length) {
    const p = m => m.t === type && (!pred || pred(m));
    for (let i = from; i < this.msgs.length; i++) if (p(this.msgs[i])) return Promise.resolve(this.msgs[i]);
    return new Promise((resolve, reject) => {
      const w = { pred: p, resolve };
      w.timer = setTimeout(() => { this.waiters.splice(this.waiters.indexOf(w), 1); reject(new Error(`${this.name}: timeout ${type}`)); }, timeout);
      this.waiters.push(w);
    });
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

const run = async () => {
  let aToken = null, bToken = null;
  try {
    const t0 = Date.now();
    const hres = await fetch(`${BASE}/api/health`);
    const health = await hres.json();
    check('/api/health 200 OK', hres.status === 200 && health.ok === true, JSON.stringify(health));
    out.push(`    (health 응답 ${Date.now() - t0}ms, online=${health.online}, rooms=${health.rooms})`);
    check('48×48 = 2,304타일 · 8×8 블록', health.map?.n === 48 && health.map?.tiles === 2304 && health.map?.blocks === 16, JSON.stringify(health.map));

    const meta = await (await fetch(`${BASE}/api/meta`)).json();
    check('지형 프리셋 5종', meta.presets?.length === 5, JSON.stringify(meta.presets?.map(p => p.name)));
    check('테라포밍 4종', !!meta.ops?.path && !!meta.ops?.water && !!meta.ops?.flower && !!meta.ops?.land);
    const styles = (meta.styles || []).map(s => s.key);
    check('캐릭터 외형 14종(사람 4 + 생물 10)', styles.length === 14 && ['slime', 'mushroom', 'fox', 'rabbit', 'cat', 'squirrel', 'bear', 'cactus', 'duck', 'frog'].every(k => styles.includes(k)), JSON.stringify(styles));
    check('관계 태그 선택사항 프리셋', Array.isArray(meta.relationshipPresets) && meta.relationshipPresets.length >= 4);
    check('역할(role) 목록 없음 · 정원 8명', !('roles' in meta) && meta.maxPlayers === 8);

    const before = await (await fetch(`${BASE}/api/room/${ROOM}`)).json();
    const nBefore = (before.players || []).length;
    const stale = await join({ nick: '아무개', style: 'gardener', token: 'stale-token-remote-smoke' });
    const after = await (await fetch(`${BASE}/api/room/${ROOM}`)).json();
    check('만료 토큰 404 token-expired', stale.status === 404 && stale.body.code === 'token-expired', JSON.stringify(stale.body).slice(0, 160));
    check('만료 토큰으로 인원 증가 없음', (after.players || []).length === nBefore);

    const a = await join({ nick: '스모크지우', style: 'slime', relationship: '친구', avatar: { skin: 0, outfit: 0, hat: 0 } });
    const b = await join({ nick: '스모크민수', style: 'fox' });
    aToken = a.body.token; bToken = b.body.token;
    check('슬라임+관계 태그 입장', a.body.ok === true && !!aToken, JSON.stringify(a.body).slice(0, 160));
    check('여우+관계 없음 입장', b.body.ok === true && !!bToken);
    const meA = a.body.snapshot?.me || {}, meB = b.body.snapshot?.me || {};
    check('닉네임·외형·관계 저장', meA.nick === '스모크지우' && meA.style === 'slime' && meA.relationship === '친구' && meB.relationship === '');
    check('플레이어 ID 고유', a.body.playerId !== b.body.playerId && String(a.body.playerId).startsWith('p_'));
    check('스냅샷에 role/child/curfew 없음', allAbsent(meA, ['role', 'child', 'curfew']));
    const tiles = a.body.snapshot?.village?.map?.tiles || [];
    const nodes = a.body.snapshot?.village?.map?.nodes || {};
    const water = a.body.snapshot?.village?.water || 0;
    check('마을 2,304타일 · 물 20~60% · 노드 64개', tiles.length === 2304 && water >= 0.2 && water <= 0.6 && Object.keys(nodes).length === 64,
      `tiles=${tiles.length} water=${water} nodes=${Object.keys(nodes).length}`);

    const c1 = new Client('스모크지우', aToken);
    const c2 = new Client('스모크민수', bToken);
    const m1 = c1.mark(), m2 = c2.mark();
    await c1.connect(); await c2.connect();
    const w1 = await c1.waitFor('welcome', 10000, null, m1);
    const w2 = await c2.waitFor('welcome', 10000, null, m2);
    check('WSS welcome(1)', !!w1.welcome?.me?.id, JSON.stringify(w1.welcome?.me?.id));
    check('WSS welcome(2)', !!w2.welcome?.me?.id);
    check('welcome에 curfew 없음', !('curfew' in w1) && !('role' in w1.welcome.me));

    await sleep(400);
    const h2 = await (await fetch(`${BASE}/api/health`)).json();
    check('동시 접속 2명 이상(online>=2)', h2.online >= 2, String(h2.online));

    const m3 = c2.mark();
    c1.send({ t: 'chat', text: '스모크 테스트 인사', lang: 'ko' });
    const chat = await c2.waitFor('chat', 8000, null, m3);
    check('채팅 실시간 동기화', (chat.msg?.text || '').includes('스모크'), chat.msg?.text);
    check('채팅에 style·relationship', chat.msg?.style === 'slime' && chat.msg?.relationship === '친구');

    const m4 = c2.mark();
    c2.send({ t: 'goto', place: a.body.playerId });
    const pl = await c2.waitFor('place', 8000, null, m4);
    check('마을 방문(goto)', pl.village?.ownerId === a.body.playerId);
    await sleep(200);
    const m5 = c2.mark();
    c1.send({ t: 'move', x: 10.5, y: 12.5, dir: 'right', moving: true });
    const mv = await c2.waitFor('move', 8000, m => m.id === a.body.playerId, m5);
    check('이동 동기화(48×48 좌표)', Math.abs(mv.x - 22.5) < 0.05, JSON.stringify(mv));

    const m6 = c1.mark();
    c1.send({ t: 'profile', patch: { relationship: '', style: 'mushroom' } });
    const prof = await c1.waitFor('you', 8000, m => m.me?.style === 'mushroom', m6);
    check('프로필에서 관계·외형 변경', prof.me.relationship === '' && prof.me.style === 'mushroom');

    c1.close(); c2.close();
  } catch (e) {
    fail++;
    out.push(`  ✗ 예외: ${e.message}`);
  } finally {
    if (aToken) await leave(aToken);
    if (bToken) await leave(bToken);
    try {
      const room = await (await fetch(`${BASE}/api/room/${ROOM}`)).json();
      const names = (room.players || []).map(p => p.nick);
      check('테스트 참가자 정리(PORONG-HOME 깨끗)', !names.some(n => n === '스모크지우' || n === '스모크민수'), JSON.stringify(names));
    } catch (e) { /* ignore */ }
    console.log(`=== ${BASE} 원격 스모크 테스트 ===`);
    console.log(out.join('\n'));
    console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
    process.exit(fail === 0 ? 0 : 1);
  }
};

function allAbsent(obj, keys) { return keys.every(k => !(k in (obj || {}))); }

run();
