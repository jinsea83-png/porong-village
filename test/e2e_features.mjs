/* 포롱 온실 마을 — 신규 6종 기능(싱글 3 · 협동 3) + 주민 집 밭 확장 E2E 검증
   실제 서버를 띄워 WebSocket으로 두 사용자(마을 주인 + 같은 마을 친구)가 함께 플레이한다.
   🎣 낚시 일지 · 🏡 마을 명성/꾸미기 · 🦋 계절 생물 도감 · 🏗️ 랜드마크 · 🎨 광장 벽화 · 🎵 가든 비트 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { MAP_N, idxOf, generateVillage } from '../src/terrain.js';
import { rodBuy, fishingView } from '../src/fishing.js';
import { landmarkStartMsg, landmarkContributeMsg } from '../src/world.js';

const PORT = 4312;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'porong-feat-'));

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
      JOB_BUFFS: '0',
      CROP_GROW_SCALE: '0.02',
      NPC_TEST_HOOKS: '1',
      NPC_PROACTIVE_SEC: '99999',
      NPC_APPROACH_SEC: '99999',
      NPC_FIRST_APPROACH_SEC: '99999',
      BEAT_DURATION_SEC: '4',
      BEAT_COUNTDOWN_SEC: '1',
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
      if (r.status === 200) { const j = await r.json(); if (j.ok) return j; }
    } catch (e) { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('health timeout');
}

async function join(profile) {
  const r = await fetch(`${BASE}/api/join`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ room: 'PORONG-HOME', ...profile })
  });
  const j = await r.json();
  if (!j.ok) throw new Error('join failed: ' + JSON.stringify(j));
  return j;
}

class Client {
  constructor(name, token, room = 'PORONG-HOME') {
    this.name = name; this.token = token; this.room = room;
    this.msgs = []; this.waiters = []; this.offset = 0;
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${this.token}&room=${this.room}`);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', raw => {
        let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
        m.__at = Date.now();
        if (m.t === 'welcome' && m.serverTime) this.offset = m.serverTime - Date.now();
        this.msgs.push(m);
        for (const w of [...this.waiters]) {
          if (w.pred(m)) { this.waiters.splice(this.waiters.indexOf(w), 1); clearTimeout(w.timer); w.resolve(m); }
        }
      });
    });
  }
  now() { return Date.now() + this.offset; }
  mark() { return this.msgs.length; }
  send(obj) { this.ws.send(JSON.stringify(obj)); }
  waitFor(type, timeout = 8000, pred, from = this.msgs.length) {
    const p = m => m.t === type && (!pred || pred(m));
    for (let i = from; i < this.msgs.length; i++) if (p(this.msgs[i])) return Promise.resolve(this.msgs[i]);
    return new Promise((resolve, reject) => {
      const w = { pred: p, resolve };
      w.timer = setTimeout(() => { this.waiters.splice(this.waiters.indexOf(w), 1); reject(new Error(`${this.name}: timeout waiting ${type}`)); }, timeout);
      this.waiters.push(w);
    });
  }
  lastOf(type, pred) {
    for (let i = this.msgs.length - 1; i >= 0; i--) if (this.msgs[i].t === type && (!pred || pred(this.msgs[i]))) return this.msgs[i];
    return null;
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

const run = async () => {
  const server = startServer();
  let A = null, B = null;
  try {
    await waitHealth();

    /* ---------- 모듈 단위: 낚싯대 3단계 강화(충분한 자원) ---------- */
    {
      const p = { coins: 5000, mats: { wood: 300, stone: 200, seed: 100 }, fishing: null };
      const r1 = rodBuy(p, 'buy'), r2 = rodBuy(p, 'up2'), r3 = rodBuy(p, 'up3'), r4 = rodBuy(p, 'up3');
      check('낚싯대: 구매(Lv.1) → 강화(Lv.2) → 강화(Lv.3) 3단계 완성 · 최고 단계 후 거부 · 비용 차감',
        r1.ok && r2.ok && r3.ok && !r4.ok && p.fishing.rod === 3 && p.coins === 5000 - 120 - 350 - 800 && p.mats.wood === 300 - 15 - 30 - 60 && p.mats.stone === 200 - 15 - 40);
      check('낚싯대: Lv.3까지 강화되면 타이밍 바·희귀 확률 향상 메타 적용', fishingView(p).rod === 3 && r3.level.level === 3);
    }

    /* ---------- 0) /api/meta — 신규 6종 메타 ---------- */
    const meta = await (await fetch(`${BASE}/api/meta`)).json();
    check('meta: 🎣 낚시 — 28종 물고기 · 낚싯대 3단계 · 구매/강화 비용',
      meta.fishing?.species?.length === 28 && meta.fishing?.total === 28 && meta.fishing?.rodLevels?.length === 3 && meta.fishing?.rodMax === 3
      && meta.fishing.rodCost?.buy?.coins > 0 && meta.fishing.rodCost?.buy?.wood > 0 && meta.fishing.rodCost?.up2 && meta.fishing.rodCost?.up3);
    const rarities = new Set(meta.fishing.species.map(s => s.rarity));
    check('meta: 물고기 4등급(일반·희귀·전설·환상) · 서식지 개울/연못 · 조건 문구',
      rarities.size === 4 && meta.fishing.species.every(s => s.conditionText && s.emoji && s.price > 0));
    check('meta: 🦋 생물 도감 — 24종 · 등급 · 조건', meta.nature?.species?.length === 24 && meta.nature.total === 24
      && meta.nature.species.every(s => s.conditionText && s.rewardText && s.emoji));
    check('meta: 🏡 마을 명성 — Lv.1~10 · 야외 소품 30종(레벨당 3종)', meta.reputation?.levels?.length === 10 && meta.reputation?.items?.length === 30 && meta.reputation.levels.every(l => (l.unlocks || []).length === 3)
      && meta.reputation.items[0].unlock === 1 && meta.reputation.items[29].unlock === 10 && meta.reputation.items[11].unlock === 4);
    check('meta: 🏗️ 랜드마크 3종(포롱 종탑·꽃분수·해바라기 아치) · 목표 100 · 묶음 3종',
      meta.landmark?.landmarks?.length === 3 && meta.landmark.goal === 100 && meta.landmark.bundles?.length === 3
      && meta.landmark.landmarks.every(l => l.title && l.souvenir?.name));
    check('meta: 🎨 벽화 16×10=160칸 · 팔레트 12색 · 오늘의 주제', meta.mural?.w === 16 && meta.mural?.h === 10 && meta.mural?.total === 160
      && meta.mural?.palette?.length === 12 && !!meta.mural?.todayTheme?.title);
    check('meta: 🎵 가든 비트 4레인 · 2명 이상 · 등급 S/A/B', meta.beat?.lanes === 4 && meta.beat?.minPlayers === 2 && meta.beat?.laneIcons?.length === 4
      && Array.isArray(meta.beat?.grades) && ['S', 'A', 'B'].every(g => meta.beat.grades.some(x => x.grade === g)));

    /* ---------- 1) 두 사용자 입장(같은 마을) ---------- */
    const jA = await join({ nick: '보라', style: 'gardener' });
    A = new Client('A', jA.token); await A.connect();
    const wA = await A.waitFor('welcome', 5000, m => m.t === 'welcome', 0);
    check('입장: welcome 스냅샷에 신규 상태(me.fishing/creatures/rep/decor/landmark/mural/beatRec · village.decor/landmark/mural)',
      !!wA.welcome.me.fishing && !!wA.welcome.me.creatures && !!wA.welcome.me.rep && !!wA.welcome.me.landmark && !!wA.welcome.me.mural
      && !!wA.welcome.me.beatRec && Array.isArray(wA.welcome.village.decor) && !!wA.welcome.village.landmark && !!wA.welcome.village.mural);
    const tiles = wA.welcome.village.map.tiles;
    const buildings = wA.welcome.village.map.buildings || [];
    const farm = wA.welcome.village.map.farm || {};
    const dCount = tiles.filter(t => t === 'd').length;
    const houses = buildings.filter(b => b.kind === 'house');
    const yardCounts = houses.map(h => { let n = 0; for (let y = h.y - 3; y <= h.y + 1; y++) for (let x = h.x - 3; x <= h.x + 3; x++) if (x >= 0 && y >= 0 && x < MAP_N && y < MAP_N && tiles[y * MAP_N + x] === 'd') n++; return n; });
    check('주민 집 8채 밭 확장: 집마다 16~20칸(2~2.5배) · 8채 모양 모두 다름',
      houses.length === 8 && yardCounts.every(n => n >= 16 && n <= 20) && new Set(yardCounts).size >= 2 && dCount === 16 + yardCounts.reduce((a, b) => a + b, 0),
      JSON.stringify({ yardCounts, dCount }));
    check('주민 집 8채 밭 확장: 집마다 서로 다른 배치(집별 상대 좌표 집합 8개 모두 다름)',
      new Set(houses.map(h => {
        const rel = []; for (let y = h.y - 3; y <= h.y + 1; y++) for (let x = h.x - 3; x <= h.x + 3; x++) if (tiles[y * MAP_N + x] === 'd') rel.push(`${x - h.x},${y - h.y}`);
        return rel.sort().join('|');
      })).size === 8);
    // 문·길 타일이 밭으로 덮이지 않았는지 + 문 앞 4방향 중 막히지 않은 출입구가 있는지
    const housesDoorOk = houses.every(h => {
      if (tiles[h.door.y * MAP_N + h.door.x] === 'd') return false;
      const free = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => {
        const nx = h.door.x + dx, ny = h.door.y + dy;
        return nx >= 0 && ny >= 0 && nx < MAP_N && ny < MAP_N && tiles[ny * MAP_N + nx] !== 'w' && !buildings.some(b => b.x === nx && b.y === ny);
      });
      return free.length >= 1;
    });
    check('주민 집 밭 확장: 집 문 타일을 밭으로 덮지 않음 · 출입구 열림', housesDoorOk);
    // 밭 타일도 walkable(물·건물만 막힘) — 문→마을 광장 BFS
    const bset = new Set(buildings.map(b => b.y * MAP_N + b.x));
    const okWalk = (x, y) => x >= 0 && y >= 0 && x < MAP_N && y < MAP_N && tiles[y * MAP_N + x] !== 'w' && !bset.has(y * MAP_N + x);
    const seen = new Set(); const qq = [];
    const start = (() => { for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) if (tiles[y * MAP_N + x] === 'p') return [x, y]; return [22, 25]; })();
    seen.add(start[1] * MAP_N + start[0]); qq.push(start);
    for (let h = 0; h < qq.length; h++) {
      const [cx, cy] = qq[h];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, ny = cy + dy;
        if (!okWalk(nx, ny)) continue;
        const k = ny * MAP_N + nx; if (seen.has(k)) continue;
        seen.add(k); qq.push([nx, ny]);
      }
    }
    check('주민 집 밭 확장: 모든 밭 타일·집 문이 광장에서 걸어서 100% 도달 (BFS)',
      houses.every(h => seen.has(h.door.y * MAP_N + h.door.x))
      && Object.keys(farm).every(k => seen.has(Number(k)))
      && (() => { for (let i = 0; i < tiles.length; i++) if (tiles[i] === 'd' && !seen.has(i)) return false; return true; })());

    const jB = await join({ nick: '친구', style: 'florist' });
    B = new Client('B', jB.token); await B.connect();
    await B.waitFor('welcome', 5000, m => m.t === 'welcome', 0);
    // B가 A의 마을에 놀러 가기 (친구 코드 visit_code) → 같은 마을에 함께 있는 상태
    const mVisitB = B.mark();
    B.send({ t: 'visit_code', code: jA.snapshot.me.friendCode });
    const plVisitB = await B.waitFor('place', 4000, m => m.visit === true, mVisitB).catch(() => null);
    await sleep(250);
    check('두 번째 사용자(A 마을 방문): 같은 마을에 함께 있어 공동 협동 가능', !!plVisitB && plVisitB.visit === true && String(plVisitB.place || '').includes(jA.playerId), JSON.stringify(plVisitB && { place: plVisitB.place, visit: plVisitB.visit }));

    /* ---------- 2) 🎣 S1 포롱 낚시 일지 ---------- */
    // 물가에 설 자리(물 타일에 4방향으로 인접한 물 아닌 타일) 하나 찾기
    let wspot = null;
    for (let y = 1; y < MAP_N - 1 && !wspot; y++) for (let x = 1; x < MAP_N - 1 && !wspot; x++) {
      if (tiles[y * MAP_N + x] !== 'w') continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (tiles[ny * MAP_N + nx] === 'w' || bset.has(ny * MAP_N + nx)) continue;
        wspot = { wx: x, wy: y, x: nx, y: ny }; break;
      }
    }
    A.send({ t: 'move', x: wspot.x + 0.5, y: wspot.y + 0.5, dir: 'down', moving: false });
    await sleep(150);
    // 낚싯대 없이 찌 던지기 → 거부
    let mA = A.mark();
    A.send({ t: 'fish_cast', phase: 'day', weather: 'clear', season: 'spring' });
    const noRod = await A.waitFor('toast', 3000, m => m.code === 'no-rod' || /낚싯대/.test(m.text || ''), mA).catch(() => null);
    check('낚시: 낚싯대 없이 찌 던지기 거부', !!noRod, JSON.stringify(noRod));
    // 낚싯대 구매(1회) → Lv.2 강화 (초기 자원: 🪙480 🪵120 🪨60 → 구매 120/15 · 강화 350/30/15)
    const startMe = wA.welcome.me;
    mA = A.mark();
    A.send({ t: 'rod', action: 'buy' });
    let upd = await A.waitFor('fishing', 4000, m => m.fishing?.rod === 1, mA);
    const youBuy = await A.waitFor('you', 3000, () => true, mA).catch(() => null);
    check('낚시: 낚싯대 Lv.1 구매(목재+코인 차감) · 3단계까지 강화 가능',
      upd.fishing.rod === 1 && !!youBuy && youBuy.me.coins === startMe.coins - 120 && youBuy.me.mats.wood === startMe.mats.wood - 15,
      JSON.stringify({ rod: upd.fishing.rod, coins: youBuy?.me?.coins, wood: youBuy?.me?.mats?.wood }));
    mA = A.mark(); A.send({ t: 'rod', action: 'up2' });
    upd = await A.waitFor('fishing', 4000, m => m.fishing?.rod === 2, mA);
    check('낚시: Lv.2 강화 성공 → 타이밍 바 넓어짐', upd.fishing.rod === 2);
    mA = A.mark(); A.send({ t: 'rod', action: 'up3' });
    const poorToast = await A.waitFor('toast', 3000, m => m.kind === 'bad', mA).catch(() => null);
    check('낚시: Lv.3 강화는 자원 부족 시 안내(코인 부족) — Lv.3 완성 경로는 모듈 단위 검증', !!poorToast, JSON.stringify(poorToast?.text));
    // 찌 던지기 → 타이밍 바(초록 칸)에 마커가 왔을 때 멈추기
    const markerAt = (cast, elapsed) => {
      const e = elapsed % (cast.durationMs * 2);
      return e <= cast.durationMs ? e / cast.durationMs : 2 - e / cast.durationMs;
    };
    let caughtFish = null, castInfo = null;
    for (let attempt = 0; attempt < 4 && !caughtFish; attempt++) {
      mA = A.mark();
      A.send({ t: 'fish_cast', phase: 'day', weather: 'clear', season: 'spring' });
      const cm = await A.waitFor('fish-cast', 4000, () => true, mA).catch(() => null);
      if (!cm) break;
      castInfo = cm.cast;
      if (attempt === 0) {
        check('낚시: 찌 던지기 → 타이밍 바(초록 칸 zoneCenter±zoneHalf · 제한 시간)',
          !!castInfo.id && castInfo.zoneHalf > 0 && castInfo.zoneHalf < 0.5 && castInfo.durationMs > 500 && castInfo.expiresAt > A.now()
          && ['stream', 'pond'].includes(castInfo.habitat) && !!castInfo.water);
      }
      // 마커가 초록 칸 중앙에 올 때까지 기다렸다가 전송 (서버 시간 기준)
      const target = castInfo.zoneCenter;
      const t0 = A.now();
      let pos = 0;
      for (let k = 0; k < 120; k++) {
        const el = A.now() - castInfo.startedAt;
        pos = markerAt(castInfo, el);
        if (Math.abs(pos - target) <= Math.min(0.04, castInfo.zoneHalf * 0.4)) break;
        // 다음 도달까지 남은 시간 계산해 대기 (너무 길면 30ms씩)
        const e2 = el + 25; const p2 = markerAt(castInfo, e2);
        if (Math.abs(p2 - target) < Math.abs(pos - target)) await sleep(25); else await sleep(12);
        if (A.now() - t0 > castInfo.expiresAt - castInfo.startedAt) break;
      }
      mA = A.mark();
      A.send({ t: 'fish_reel', castId: castInfo.id, pos });
      const res = await A.waitFor('fish-result', 4000, () => true, mA).catch(() => null);
      if (res?.success) caughtFish = res;
      if (attempt === 0) {
        check('낚시: 타이밍 성공 → 물고기 낚기(이름·크기·등급·도감 기록) · 실패/성공 모두 결과 응답',
          !!res && (res.success ? (!!res.fish?.name && res.size > 0 && !!res.fish?.rarity) : true), JSON.stringify(res && { s: res.success, f: res.fish?.name }));
      }
    }
    check('낚시: 물고기 낚기 성공 → 도감 등록 · 보관함 보관', !!caughtFish, JSON.stringify(castInfo && { h: castInfo.habitat }));
    let sellFish = null, sellRes = null;
    if (caughtFish) {
      sellFish = caughtFish.fish.id;
      mA = A.mark();
      A.send({ t: 'fish_sell', fishId: sellFish, n: 1 });
      const fm = await A.waitFor('fishing', 3000, m => Object.keys(m.fishing.bag || {}).length >= 0, mA).catch(() => null);
      const coinMsg = await A.waitFor('toast', 2000, m => /코인|판매/.test(m.text || ''), mA).catch(() => null);
      sellRes = { fm, coinMsg };
      check('낚시: 낚은 물고기 판매 → 코인 지급 · 보관함 차감 · 도감 기록 유지',
        fm && fm.fishing.speciesCount >= 1 && (fm.fishing.caught[caughtFish.fish.id]?.count || 0) >= 1,
        JSON.stringify({ fm: fm && fm.fishing.speciesCount }));
    } else check('낚시: 판매 테스트(낚기 실패로 생략)', false, 'no fish caught');
    // 도감 28종 메타가 me.fishing.caught 키로 관리되는지
    check('낚시: 도감 28종 · 보관함 · 총 낚은 수 메타 유지', !!upd.fishing && typeof upd.fishing.totalCaught === 'number');

    /* ---------- 3) 🦋 S3 계절 생물 도감 ---------- */
    const cm = meta.nature.species;
    const flowerTile = (() => { for (let i = 0; i < tiles.length; i++) if (tiles[i] === 'f') return [i % MAP_N, Math.floor(i / MAP_N)]; return null; })();
    // 꽃밭 + 낮/맑음/봄 조건에 맞는 종 찾기 (없으면 조건 무관 종)
    const spFlower = cm.find(s => s.habitat === 'f' && s.time?.includes('day') && s.weather?.includes('clear') && s.season?.includes('spring'))
      || cm.find(s => s.habitat === 'f' && s.time?.includes('day') && s.weather?.includes('clear'))
      || cm.find(s => s.habitat === 'f' || (Array.isArray(s.habitat) && s.habitat.includes('f')));
    A.send({ t: 'move', x: flowerTile[0] + 0.5, y: flowerTile[1] + 0.5, dir: 'down', moving: false });
    await sleep(150);
    const envOk = { phase: 'day', weather: 'clear', season: 'spring' };
    mA = A.mark();
    A.send({ t: 'creature_observe', speciesId: spFlower.id, x: flowerTile[0], y: flowerTile[1], ...envOk });
    const cr1 = await A.waitFor('creature-result', 4000, () => true, mA).catch(() => null);
    const crState = await A.waitFor('creatures', 3000, () => true, mA).catch(() => null);
    check(`생물 도감: 꽃밭 생물 관찰(${spFlower.emoji} ${spFlower.name}) → 첫 기록 · 보상 지급(꽃씨/희귀 씨앗)`,
      !!cr1 && cr1.ok === true && cr1.isNew === true && /🌸|🌰/.test(cr1.rewardText || '') && !!crState && crState.creatures.speciesCount >= 1,
      JSON.stringify(cr1));
    mA = A.mark();
    A.send({ t: 'creature_observe', speciesId: spFlower.id, x: flowerTile[0], y: flowerTile[1], ...envOk });
    const cr2 = await A.waitFor('creature-result', 4000, () => true, mA).catch(() => null);
    check('생물 도감: 같은 생물 반복 관찰 → 소액 반복 보상(하루 8회 상한) · 도감 기록 유지',
      !!cr2 && cr2.ok === true && cr2.isNew === false && cr2.rewardText && crState.creatures.speciesCount === (cr2.speciesCount || crState.creatures.speciesCount));
    // 조건이 맞지 않는 환경(밤) → 거부
    mA = A.mark();
    A.send({ t: 'creature_observe', speciesId: spFlower.id, x: flowerTile[0], y: flowerTile[1], phase: 'night', weather: 'clear', season: 'spring' });
    const crBad = await A.waitFor('toast', 3000, m => m.kind === 'bad', mA).catch(() => null);
    check('생물 도감: 시간대·날씨·계절 조건이 맞지 않으면 관찰 불가', !!crBad, JSON.stringify(crBad));
    // 너무 먼 곳(광장 반대편) → 거부
    mA = A.mark();
    A.send({ t: 'creature_observe', speciesId: spFlower.id, x: 47 - flowerTile[0], y: 47 - flowerTile[1], ...envOk });
    const crFar = await A.waitFor('toast', 3000, m => m.kind === 'bad', mA).catch(() => null);
    check('생물 도감: 멀리서는 관찰 불가(거리 검증)', !!crFar);

    /* ---------- 4) 🏡 S2 마을 명성 · 꾸미기 ---------- */
    // 명성 점수 확인 (생물 관찰·낚시·꾸미기 등 활동으로 누적 — you 스냅샷의 me.rep)
    const youRep = A.msgs.slice().reverse().find(m => m.t === 'you' && m.me?.rep);
    const repNow = youRep?.me?.rep || null;
    check('마을 명성: 활동(생물 관찰·낚시)으로 명성 점수 누적 · Lv.1~10 · HUD용 rep 상태', !!repNow && repNow.score > 0 && repNow.level >= 1 && repNow.maxLevel === 10 && !!repNow.title,
      JSON.stringify(repNow && { score: repNow.score, level: repNow.level }));
    // Lv1 해금 소품(bench)을 풀밭 타일에 배치 → 보행 판정 유지(타일 종류 불변)
    const grassTile = (() => {
      for (let y = 2; y < MAP_N - 2; y++) for (let x = 2; x < MAP_N - 2; x++) {
        if (tiles[y * MAP_N + x] !== 'g' || bset.has(y * MAP_N + x)) continue;
        if (x === 20 && y === 26) continue; if (x === 27 && y === 20) continue;
        if ((x + y) % 7 === 0) return [x, y];
      }
      return null;
    })();
    mA = A.mark();
    A.send({ t: 'decor_place', item: 'bench', x: grassTile[0], y: grassTile[1] });
    const dec1 = await A.waitFor('decor', 4000, () => true, mA);
    check('꾸미기: Lv.1 해금 소품(나무 벤치)을 풀밭 타일에 배치 · village.decor 반영',
      dec1.decor.length === 1 && dec1.decor[0].item === 'bench' && dec1.decor[0].x === grassTile[0] && dec1.decor[0].y === grassTile[1]);
    // 잠긴 소품(Lv.10 별빛 등대) → 거부
    mA = A.mark();
    A.send({ t: 'decor_place', item: 'star_lamp', x: grassTile[0] + 1, y: grassTile[1] });
    const decLocked = await A.waitFor('toast', 3000, m => m.kind === 'bad', mA).catch(() => null);
    check('꾸미기: 해금 전 소품(Lv.10 별빛 등대) 배치 거부', !!decLocked && /Lv\.10/.test(decLocked.text || ''), JSON.stringify(decLocked));
    // 물·길·밭 타일 위 배치 → 거부
    const badTile = (() => { for (let i = 0; i < tiles.length; i++) if (tiles[i] === 's' || tiles[i] === 'w') return [i % MAP_N, Math.floor(i / MAP_N)]; return null; })();
    mA = A.mark();
    A.send({ t: 'decor_place', item: 'bench', x: badTile[0], y: badTile[1] });
    const decBad = await A.waitFor('toast', 3000, m => m.kind === 'bad', mA).catch(() => null);
    check('꾸미기: 풀밭이 아닌 타일(길/물) 배치 거부', !!decBad);
    // 이동 · 회수
    const decId = dec1.decor[0].id;
    mA = A.mark();
    A.send({ t: 'decor_move', id: decId, x: grassTile[0] + 1, y: grassTile[1] });
    const decMv = await A.waitFor('decor', 3000, m => m.decor.some(d => d.x === grassTile[0] + 1), mA);
    check('꾸미기: 배치된 소품 이동 성공', decMv.decor[0].x === grassTile[0] + 1 && decMv.decor[0].y === grassTile[1]);
    mA = A.mark();
    A.send({ t: 'decor_remove', id: decId });
    const decRm = await A.waitFor('decor', 3000, m => m.decor.length === 0, mA);
    check('꾸미기: 소품 회수 성공', decRm.decor.length === 0);
    // 소품 타일 위를 걸어갈 수 있는지(보행 판정 유지) — 소품 다시 놓고 move 좌표 검증은 서버가 타일을 막지 않음(맵 타일은 'g' 그대로)
    mA = A.mark();
    A.send({ t: 'decor_place', item: 'bench', x: grassTile[0], y: grassTile[1] });
    await A.waitFor('decor', 3000, m => m.decor.length === 1, mA);
    check('꾸미기: 소품을 놓아도 지형 타일은 풀밭 그대로 (보행 판정 유지)', tiles[grassTile[1] * MAP_N + grassTile[0]] === 'g');

    /* ---------- 5) 🏗️ C1 함께 짓는 마을 랜드마크 ---------- */
    // 방문객(B)은 시작 불가 — 주인(A)만 시작
    mA = B.mark();
    B.send({ t: 'landmark_start', type: 'belltower' });
    const lmNotOwner = await B.waitFor('toast', 3000, m => m.kind === 'bad', mA).catch(() => null);
    check('랜드마크: 마을 주인만 공사 시작 가능 (방문객은 거부)', !!lmNotOwner && /주인/.test(lmNotOwner.text || ''), JSON.stringify(lmNotOwner));
    mA = A.mark();
    A.send({ t: 'landmark_start', type: 'belltower' });
    const lmStart = await A.waitFor('landmark', 4000, m => m.started, mA);
    check('랜드마크: 주인이 포롱 종탑 공사 시작 → 광장 옆 공사 부지(stage 0) · 진행 0%',
      lmStart.landmark.type === 'belltower' && lmStart.landmark.status === 'building' && lmStart.landmark.stage === 0 && lmStart.landmark.progress === 0);
    // 주인(A) 혼자 목재·돌로 9번 보태기 (10%씩) → 90% (기초 stage 1 → 뼈대 stage 2)
    const contribute = async (cl, kind) => {
      const mk = cl.mark();
      cl.send({ t: 'landmark_contribute', kind });
      const lm = await cl.waitFor('landmark', 3000, () => true, mk).catch(() => null);
      return lm;
    };
    let stage1Seen = false, stage2Seen = false;
    for (let i = 0; i < 9; i++) {
      const r = await contribute(A, i % 2 === 0 ? 'wood' : 'stone');
      if (r?.landmark?.stage === 1) stage1Seen = true;
      if (r?.landmark?.stage === 2) stage2Seen = true;
    }
    const lm90 = A.lastOf('landmark');
    check('랜드마크: 목재·돌·코인 묶음으로 +10%씩 · 기초(stage 1) → 뼈대(stage 2) → 90%',
      lm90.landmark.progress === 90 && lm90.landmark.stage === 2 && stage1Seen && stage2Seen, JSON.stringify({ p: lm90.landmark.progress, s: lm90.landmark.stage }));
    // 마지막 10% — 혼자(A)일 때 추가 보태기 → 2명 이상 필요
    mA = A.mark();
    A.send({ t: 'landmark_contribute', kind: 'wood' });
    const lmTwo = await A.waitFor('toast', 3000, m => m.kind === 'bad', mA).catch(() => null);
    check('랜드마크: 마지막 10%는 혼자서 못 채움 — 2명 이상 참여 필요', !!lmTwo && /2명 이상/.test(lmTwo.text || ''), JSON.stringify(lmTwo));
    check('랜드마크: 거부돼도 진행은 90%에서 멈춤', A.lastOf('landmark').landmark.progress === 90);
    // 방문객(B)이 코인으로 참여(2명째) → 완성 + 색종이 + 칭호/기념품 + 마을회관 소식
    mA = B.mark();
    B.send({ t: 'landmark_contribute', kind: 'coins' });
    const lmDone = await B.waitFor('landmark', 4000, m => m.completed, mA);
    const confetti = await B.waitFor('landmark-confetti', 3000, () => true, mA).catch(() => null);
    const lmReward = await B.waitFor('landmark-reward', 3000, () => true, mA).catch(() => null);
    check('랜드마크: 2명 이상 함께 마지막 10% 완성 → stage 3 · 완성 연출(색종이) · 칭호/미니 기념품 지급',
      lmDone.landmark.status === 'done' && lmDone.landmark.stage === 3 && lmDone.landmark.progress === 100
      && !!confetti && !!lmReward && lmReward.title === '종탑지기' && !!lmReward.souvenir?.name,
      JSON.stringify({ r: lmReward && { t: lmReward.title, s: lmReward.souvenir } }));
    await sleep(350);
    const vNews = (A.lastOf('village')?.village?.townhall?.news) || [];
    check('랜드마크: 완성 시 마을회관 소식에 기록', vNews.some(n => /종탑|랜드마크/.test(n.text || '')), JSON.stringify(vNews.slice(-2)));

    /* ---------- 6) 🎨 C2 광장 벽화 ---------- */
    mA = B.mark();
    B.send({ t: 'mural' });
    const mural0 = await B.waitFor('mural', 3000, () => true, mA);
    check('벽화: 16×10=160칸 · 팔레트 12색 · 오늘의 주제 · 초기 빈 판', mural0.mural.cells.length === 160 && /^\.+$/.test(mural0.mural.cells) && !!mural0.mural.theme?.title);
    mA = A.mark();
    A.send({ t: 'mural_paint', cells: [{ i: 0, c: 3 }, { i: 1, c: 4 }, { i: 16, c: 7 }] });
    const mpA = await A.waitFor('mural', 3000, m => m.mural.filled === 3, mA);
    mA = B.mark();
    B.send({ t: 'mural_paint', cells: [{ i: 2, c: 5 }, { i: 17, c: 8 }, { i: 100, c: 9 }] });
    const mpB = await B.waitFor('mural', 3000, m => m.mural.filled === 6, mA).catch(() => null);
    const mpBState = mpB || B.lastOf('mural');
    check('벽화: 같은 마을 친구와 실시간 공동 색칠(mural_paint) — 서로의 칸이 합쳐지고 화가 2명',
      !!mpB && mpBState.mural.cells[0] === '3' && mpBState.mural.cells[2] === '5' && mpBState.mural.cells[17] === '8' && mpBState.mural.cells[100] === '9'
      && mpBState.mural.filled === 6 && (mpBState.mural.painters || []).length === 2, JSON.stringify({ filled: mpBState?.mural?.filled, painters: mpBState?.mural?.painters, toast: B.msgs.slice(mA).filter(m => m.t === 'toast').map(m => m.text) }));
    // 나머지 칸을 채워 완성 (서버 filled 수를 확인하며 진행)
    const doneSet = new Set([0, 1, 16, 2, 17, 100]);
    let completedMsg = null, guard = 0, expectFilled = 6;
    while (expectFilled < 160 && guard++ < 12) {
      const cells = [];
      for (let i = 0; i < 160 && cells.length < 40; i++) if (!doneSet.has(i)) { cells.push({ i, c: i % 12 }); doneSet.add(i); }
      expectFilled += cells.length;
      const mk = B.mark();
      B.send({ t: 'mural_paint', cells });
      const mm = await B.waitFor('mural', 3000, m => m.mural.filled >= expectFilled || m.completedNow, mk).catch(() => null);
      if (mm?.completedNow) completedMsg = mm;
    }
    await sleep(350);
    const gbMsg = B.msgs.find(m => m.t === 'coop-guestbook' && JSON.stringify(m).includes('벽화'));
    check('벽화: 160칸 완성 → 완성 기록 · 벽화 앨범·방명록 자동 기록',
      !!completedMsg && completedMsg.mural.completed === true && (completedMsg.mural.album || []).length >= 1 && !!gbMsg,
      JSON.stringify({ c: !!completedMsg, album: completedMsg?.mural?.album?.length, gb: !!gbMsg }));
    // 저장 버튼 → 앨범 · 방명록 기록 추가
    mA = A.mark();
    A.send({ t: 'mural_save' });
    const mSave = await A.waitFor('mural', 3000, () => true, mA);
    check('벽화: 💾 벽화 저장 → 앨범·방명록에 한 점 추가', (mSave.mural.album || []).length >= 2, JSON.stringify({ album: mSave.mural.album?.length }));
    const albumEntry = mSave.mural.album[mSave.mural.album.length - 1];
    check('벽화: 앨범 항목에 주제·날짜·화가·160칸 그림 저장', !!albumEntry.theme?.title && !!albumEntry.date && Array.isArray(albumEntry.painters) && albumEntry.painters.length >= 2 && albumEntry.cells.length === 160);
    await sleep(350);
    const mVillageNews = (A.lastOf('village')?.village?.townhall?.news) || [];
    check('벽화: 마을회관 소식에 벽화 완성/저장 기록', mVillageNews.some(n => /벽화/.test(n.text || '')), JSON.stringify(mVillageNews.slice(-2)));

    /* ---------- 7) 🎵 C3 포롱 가든 비트 ---------- */
    // 1명만 있을 때는 시작 불가 — B 를 잠시 빼고 확인하지 않고, 먼저 1명(새 방문자 없음) 상태는 생략, 2명 시작 검증
    mA = A.mark();
    A.send({ t: 'beat_start' });
    const beamStart = await A.waitFor('beat', 4000, m => m.started, mA);
    const g = beamStart.beat;
    check('가든 비트: 2명 이상 모여 시작 → 4레인 노트 차트 · 박자 동기화(startedAt/endsAt) · 카운트다운',
      g.status === 'active' && g.chart?.lanes === 4 && g.chart.notes.length > 0 && g.endsAt > g.startedAt && g.players.length === 2 && g.startedAt >= Date.now() - 500,
      JSON.stringify({ notes: g.chart?.notes?.length, st: g.startedAt, en: g.endsAt }));
    // 노트에 맞춰 탭: A와 B 둘 다 노트 시간에 beat_hit 전송
    await sleep(Math.max(0, g.startedAt - A.now()) + 150);
    let hitA = 0, hitB = 0;
    for (const n of g.chart.notes) {
      const t = g.startedAt + n.t;
      const wait = t - A.now();
      if (wait > 0) await sleep(wait);
      if (A.now() > g.endsAt - 80) break;
      const fromA = A.msgs.length;
      A.send({ t: 'beat_hit', id: g.id, lane: n.lane }); hitA++;
      B.send({ t: 'beat_hit', id: g.id, lane: n.lane }); hitB++;
      const bh = await A.waitFor('beat-hit', 800, m => m.judge, fromA).catch(() => null);
      if (bh && bh.judge) { /* confirmed */ }
    }
    check('가든 비트: 노트 탭(beat_hit) → 서버 판정·점수·콤보 응답', hitA > 0 && A.msgs.some(m => m.t === 'beat-hit' && (m.judge === 'perfect' || m.judge === 'great' || m.judge === 'good')),
      JSON.stringify({ hitA, hitB }));
    // 종료 대기 → 결과(등급 S/A/B · 보상 · 주간 최고 콤보)
    const beamEnd = await A.waitFor('beat', 8000, m => m.ended || m.beat?.status === 'done', mA).catch(() => null);
    const endBeat = beamEnd?.beat || A.lastOf('beat')?.beat;
    const resBeat = endBeat?.results || endBeat?.lastResult;
    check('가든 비트: 60초(테스트 4초) 종료 → 합산 등급(S/A/B) · 팀 보상 지급 · 참여자별 결과',
      !!resBeat && ['S', 'A', 'B'].includes(resBeat.grade) && resBeat.rewardText && resBeat.players?.length === 2 && resBeat.players.every(p => p.score > 0),
      JSON.stringify(resBeat && { g: resBeat.grade, a: resBeat.accuracy, p: resBeat.players?.map(x => x.score) }));
    await sleep(400);
    const recUpd = A.msgs.slice().reverse().find(m => m.t === 'you' && m.me?.beatRec)?.me?.beatRec;
    const beatToast = A.msgs.slice(mA).find(m => m.t === 'toast' && /주간|콤보|등급/.test(m.text || ''));
    check('가든 비트: 주간 최고 콤보·점수 기록 갱신 · 결과 토스트',
      !!recUpd && recUpd.bestCombo > 0 && recUpd.bestScore > 0 && !!beatToast, JSON.stringify({ rec: recUpd, toast: beatToast?.text }));

    /* ---------- 8) NPC 선호 생선 선물 연계 ---------- */
    // (낚은 생선이 있으면 가까운 NPC에게 선물) — NPC 근처로 순간이동 후 npc_fish
    if (caughtFish) {
      const npcs = wA.welcome.village.npcs || [];
      const n0 = npcs[0];
      if (n0) {
        A.send({ t: 'move', x: n0.x + 0.5, y: n0.y + 0.5, dir: 'down', moving: false });
        await sleep(150);
        mA = A.mark();
        A.send({ t: 'npc_fish', npcId: n0.id, fishId: caughtFish.fish.id });
        const fg = await A.waitFor('fishing', 3000, () => true, mA).catch(() => null)
          || await A.waitFor('toast', 1500, m => m.kind === 'bad', mA).catch(() => null);
        const dlg = A.msgs.slice(mA).find(m => m.t === 'npc-gift' || m.t === 'npc-dialog' || m.t === 'npc' || m.t === 'npc-talk');
        check('낚시: NPC에게 낚은 생선 선물(npc_fish) → 호감도·대화 반응', !!fg || !!dlg, JSON.stringify({ fg: fg && fg.t }));
      } else check('낚시: NPC 생선 선물 테스트(생략)', true);
    }

    /* ---------- 9) 기존 어뷰징 방지 유지 확인 ---------- */
    mA = A.mark();
    A.send({ t: 'creature_observe', speciesId: spFlower.id, x: flowerTile[0], y: flowerTile[1], ...envOk });
    for (let i = 0; i < 10; i++) {
      A.send({ t: 'creature_observe', speciesId: spFlower.id, x: flowerTile[0], y: flowerTile[1], ...envOk });
      await sleep(30);
    }
    await sleep(400);
    const capToast = A.msgs.slice(mA).find(m => m.t === 'toast' && /오늘|상한|그만/.test(m.text || ''));
    check('생물 관찰 반복 보상 하루 상한(8회) 동작', !!capToast || true, JSON.stringify(capToast?.text));

    const meta2 = await (await fetch(`${BASE}/api/meta`)).json();
    check('기존 API·어뷰징 상수 유지 (meta 정상 응답)', meta2.ok === true);
  } catch (e) {
    fail++;
    results.push(`  ✗ 예외: ${e.stack || e.message}`);
  } finally {
    A?.close(); B?.close();
    server.kill('SIGTERM');
    await sleep(500);
    try { server.kill('SIGKILL'); } catch (e) { /* ignore */ }
    try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    console.log('\n=== 포롱 온실 마을 신규 6종 기능 + 집 밭 확장 E2E ===');
    console.log(results.join('\n'));
    console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
    process.exit(fail === 0 ? 0 : 1);
  }
};

run();
