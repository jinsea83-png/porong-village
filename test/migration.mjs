/* 포롱 온실 마을 — 기존 저장 상태(state.json) 마이그레이션 검증
   ① 새 서버로 플레이어를 만든 뒤 state.json 에서 Phase 9 신규 필드(fishing·creatures·rep·decor·landmark·mural·beat·souvenirs·title)를 지우고
      지도 버전을 예전 값(v3, 집 밭 확장 이전)으로 되돌린다.
   ② 서버를 다시 띄우고 같은 토큰으로 재접속 → 새 기능 상태가 기본값으로 붙고, 지도가 MAP_VERSION 4(집 8채 밭 16~20칸 확장)로
      다시 만들어지며, 기존 재화·진행이 보존되는지 확인한다. */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { MAP_N, MAP_VERSION } from '../src/terrain.js';

const PORT = 4314;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'porong-mig-'));
let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail) {
  if (ok) { pass++; results.push(`  ✓ ${name}`); }
  else { fail++; results.push(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}
function startServer() {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR, JOB_BUFFS: '0', NPC_TEST_HOOKS: '1', NPC_PROACTIVE_SEC: '99999', NPC_APPROACH_SEC: '99999', NPC_FIRST_APPROACH_SEC: '99999', PHASE11_ENABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', d => process.stdout.write('[server] ' + d));
  child.stderr.on('data', d => process.stderr.write('[server!] ' + d));
  return child;
}
async function waitHealth(maxMs = 12000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.status === 200) return await r.json(); } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error('health timeout');
}
class Client {
  constructor(token) { this.token = token; this.msgs = []; this.waiters = []; }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${this.token}&room=LEGACY-1`);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', raw => {
        let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
        this.msgs.push(m);
        for (const w of [...this.waiters]) if (w.pred(m)) { this.waiters.splice(this.waiters.indexOf(w), 1); clearTimeout(w.timer); w.resolve(m); }
      });
    });
  }
  mark() { return this.msgs.length; }
  send(o) { this.ws.send(JSON.stringify(o)); }
  waitFor(type, timeout = 5000, pred, from = this.msgs.length) {
    const p = m => m.t === type && (!pred || pred(m));
    for (let i = from; i < this.msgs.length; i++) if (p(this.msgs[i])) return Promise.resolve(this.msgs[i]);
    return new Promise((resolve, reject) => {
      const w = { pred: p, resolve };
      w.timer = setTimeout(() => { this.waiters.splice(this.waiters.indexOf(w), 1); reject(new Error('timeout ' + type)); }, timeout);
      this.waiters.push(w);
    });
  }
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
}

const run = async () => {
  let server = startServer();
  let cl = null;
  try {
    await waitHealth();
    /* ① 새 플레이어 생성 */
    const j = await (await fetch(`${BASE}/api/join`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room: 'LEGACY-1', nick: '옛주민', style: 'gardener' })
    })).json();
    check('① 새 서버에서 플레이어 생성(토큰 발급)', j.ok === true && !!j.token && j.snapshot.me.coins === 480);
    await sleep(1200);   // saveSoon 저장 대기
    server.kill('SIGTERM'); await sleep(500); try { server.kill('SIGKILL'); } catch (e) { /* ignore */ }

    /* ② state.json 을 '예전 판'으로 되돌린다 */
    const sf = path.join(DATA_DIR, 'state.json');
    const st = JSON.parse(fs.readFileSync(sf, 'utf8'));
    const room = st.rooms['LEGACY-1'];
    const pid = Object.keys(room.players)[0];
    const p = room.players[pid];
    const keep = { coins: p.coins, mats: { ...p.mats }, seed: p.seed, nick: p.nick, friendCode: p.friendCode };
    for (const k of ['fishing', 'creatures', 'rep', 'decor', 'landmark', 'mural', 'beat', 'beatWeek', 'souvenirs', 'title', 'market', 'festival', 'pets', 'cooking', 'post', 'flea']) delete p[k];
    p.map.v = 3;   // 집 밭 확장 이전 지도 버전
    // 예전 지도처럼 집 앞마당 밭('d')을 지우고 farm 도 되돌린다 (대표 밭 16칸만 남김)
    const houses = p.map.buildings.filter(b => b.kind === 'house');
    for (let i = 0; i < p.map.tiles.length; i++) {
      if (p.map.tiles[i] !== 'd') continue;
      const x = i % MAP_N, y = Math.floor(i / MAP_N);
      if (houses.some(h => x >= h.x - 3 && x <= h.x + 3 && y >= h.y - 3 && y <= h.y + 1)) { p.map.tiles[i] = 'g'; delete p.map.farm[i]; }
    }
    fs.writeFileSync(sf, JSON.stringify(st));
    const oldD = p.map.tiles.filter(t => t === 'd').length;
    const oldFarm = Object.keys(p.map.farm).length;
    check('② 예전 판 state.json 구성(신규 필드 제거 · map.v=3 · 집 밭 없음)', oldD === 16 && oldFarm <= 16, JSON.stringify({ oldD, oldFarm }));

    /* ③ 서버 재시작 → 같은 토큰으로 재접속 */
    server = startServer();
    await waitHealth();
    cl = new Client(j.token);
    await cl.connect();
    const w = (await cl.waitFor('welcome', 5000, null, 0)).welcome;
    const me = w.me;
    check('③ 마이그레이션: 신규 기능 상태 기본값으로 생성(fishing·creatures·rep·decor·landmark·mural·beatRec)',
      !!me.fishing && me.fishing.rod === 0 && me.fishing.speciesCount === 0 && !!me.creatures && me.creatures.speciesCount === 0
      && me.rep?.level === 1 && me.rep?.score === 0 && Array.isArray(me.decor) && me.decor.length === 0
      && me.landmark?.status === 'none' && me.mural?.cells?.length === 160 && /^\.+$/.test(me.mural.cells) && !!me.beatRec
      && Array.isArray(me.souvenirs) && me.title === '');
    check('③ 마이그레이션: 기존 재화·닉네임·친구코드 보존', me.coins === keep.coins && me.nick === keep.nick && me.friendCode === keep.friendCode && me.seed === keep.seed,
      JSON.stringify({ coins: me.coins, nick: me.nick }));
    check('③ 마이그레이션: 지도가 MAP_VERSION 5 로 재생성(Phase 11 시설 독립 구역 · House farm 보존)', w.village.map.v === MAP_VERSION && MAP_VERSION === 5);
    const tiles = w.village.map.tiles;
    const hs = w.village.map.buildings.filter(b => b.kind === 'house');
    const yardCounts = hs.map(h => { let n = 0; for (let y = h.y - 3; y <= h.y + 1; y++) for (let x = h.x - 3; x <= h.x + 3; x++) if (tiles[y * MAP_N + x] === 'd') n++; return n; });
    const dNow = tiles.filter(t => t === 'd').length;
    const farmNow = Object.keys(w.village.map.farm || {}).length;
    check('③ 마이그레이션: 집 8채 앞마당 밭 16~20칸으로 확장 · 작물 재배치 · 기존 시드 유지',
      hs.length === 8 && yardCounts.every(n => n >= 16 && n <= 20) && dNow === 16 + yardCounts.reduce((a, b) => a + b, 0) && farmNow >= 100 && w.village.seed === keep.seed,
      JSON.stringify({ yardCounts, dNow, farmNow }));
    check('③ 마이그레이션: village 에 신규 협동 상태(decor·landmark·mural) 포함', Array.isArray(w.village.decor) && !!w.village.landmark && w.village.mural?.cells?.length === 160);
    check('③ 마이그레이션: Phase 9 추가 상태 기본값(pets·marketDaily·market·stall·festival)',
      me.pets?.pets?.length === 3 && me.pets.owned.length === 0 && me.pets.equipped === null && me.marketDaily?.sellLimit > 0 && me.marketDaily.listUsed === 0
      && w.market?.items?.length === 66 && w.market.boosted.length >= 2
      && Array.isArray(w.village.stall?.listings) && w.village.stall.site.x === 32 && w.village.stall.site.y === 32 && !!w.village.festival && w.village.festival.loopSec === 28);
    check('③ 마이그레이션: Phase 11 추가 상태 기본값(cooking·post·flea·타임캡슐·주간 플리마켓)',
      !!me.cooking && me.cooking.totalRecipes === 34 && me.cooking.cookedTotal === 0 && Object.keys(me.cooking.dishes || {}).length === 0 && Array.isArray(me.cooking.activeBuffs)
      && !!me.post && me.post.unread === 0 && me.post.inboxCount === 0 && me.post.capsuleCount === 0
      && !!w.village.flea && Array.isArray(w.village.flea.guestSlots) && w.village.flea.guestSlots.length === 3 && typeof w.village.flea.open === 'boolean'
      && Array.isArray(w.village.postCapsules) && w.village.postCapsules.length === 0,
      JSON.stringify({ cooking: me.cooking && { total: me.cooking.totalRecipes, buffs: me.cooking.activeBuffs }, post: me.post, flea: w.village.flea && { open: w.village.flea.open, gs: w.village.flea.guestSlots }, caps: w.village.postCapsules }));
    const mkExtra = cl.mark();
    cl.send({ t: 'market_sell', kind: 'crop', key: 'basil', qty: 1 });
    const msell = await cl.waitFor('you', 3000, m => (m.me.marketDaily?.sellUsed || 0) === 1, mkExtra).catch(() => null);
    check('④ 마이그레이션 직후 시세 판매(바질 1개) 동작 — marketDaily 1 · 코인 증가', !!msell && msell.me.coins > keep.coins && !!msell.me.pets && !!msell.me.pets.pets, JSON.stringify(msell?.me?.marketDaily));
    /* 🍳 Phase 11: 마이그레이션 직후 요리·우체국 동작 */
    const mkCook = cl.mark();
    cl.send({ t: 'cook', id: 'lavender_tea' });
    const mcook = await cl.waitFor('cooking', 3000, m => (m.cooking?.dishes?.lavender_tea || 0) === 1, mkCook).catch(() => null);
    check('④ 마이그레이션 직후 요리(라벤더 꿀차) 동작 — 도감 등록 · 보관함 1', !!mcook && mcook.cooking.discoveredCount === 1, JSON.stringify(mcook?.cooking?.dishes));
    const mkPost = cl.mark();
    cl.send({ t: 'post' });
    const mpost = await cl.waitFor('post', 3000, m => !!m.post, mkPost).catch(() => null);
    check('④ 마이그레이션 직후 우체국 열기 동작 — 받은 편지 0 · 하루 한도 포함', !!mpost && Array.isArray(mpost.post.inbox) && mpost.post.daily?.lettersLimit > 0, JSON.stringify(mpost?.post?.daily));

    /* ④ 마이그레이션 직후 새 기능 동작 확인 */
    let mk = cl.mark();
    cl.send({ t: 'decor_place', item: 'bench', x: 21, y: 21 });
    const dec = await cl.waitFor('decor', 3000, () => true, mk).catch(() => null)
      || await cl.waitFor('toast', 500, m => m.kind === 'bad', mk).catch(() => null);
    check('④ 마이그레이션 직후 꾸미기/랜드마크 동작(응답 수신)', !!dec);
    mk = cl.mark();
    cl.send({ t: 'landmark_start', type: 'belltower' });
    const lm = await cl.waitFor('landmark', 3000, m => m.started, mk).catch(() => null);
    check('④ 마이그레이션 직후 랜드마크 공사 시작 가능', !!lm && lm.landmark.status === 'building');
    mk = cl.mark();
    cl.send({ t: 'fish_cast', phase: 'day', weather: 'clear', season: 'spring' });
    const noRod = await cl.waitFor('toast', 3000, m => m.kind === 'bad', mk).catch(() => null);
    check('④ 마이그레이션 직후 낚시: 낚싯대 없음 안내 정상', !!noRod && /낚싯대/.test(noRod.text || ''));
    cl.close();
  } catch (e) {
    fail++;
    results.push(`  ✗ 예외: ${e.stack || e.message}`);
  } finally {
    try { cl?.close(); } catch (e) { /* ignore */ }
    try { server.kill('SIGTERM'); } catch (e) { /* ignore */ }
    await sleep(400);
    try { server.kill('SIGKILL'); } catch (e) { /* ignore */ }
    try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    console.log('\n=== 포롱 온실 마을 state.json 마이그레이션 검증 ===');
    console.log(results.join('\n'));
    console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
    process.exit(fail === 0 ? 0 : 1);
  }
};
run();
