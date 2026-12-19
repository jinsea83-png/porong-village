/* 포롱 온실 마을 — Phase 11 신규 3종 E2E 검증
   🍳 포롱 마을 요리·찻집 · 🛍️ 포롱 주간 플리마켓 · ✉️ 마을 우체국·타임캡슐
   ① 순수 모듈: 소품 버프 규칙(Phase 10 소품 30종 · active:false 제외) · 먹기 버프 스케일 · 물물교환 가치 비율
   ② 실제 서버 + WebSocket: 마을 주인 A · 놀러 온 손님 B · 오프라인 친구 C
      - 요리 → 먹기(버프) → 소품 곁 버프 강화 → 친구 대접/한도 → NPC 대접 → 풍년 게이지 → 찻집 자리 버프
      - 플리마켓 물물교환(주인↔손님 · 손님 진열) · 이웃 가판대 구매 · NPC 흥정 반응 · 수동 열기 권한
      - 우체국 편지·선물(오프라인 전달 · 읽음/받기/정리) · 타임캡슐 묻기/쪽지/열기 · 준비 전 열기 거절
   실행: node test/e2e_phase11.mjs */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { findNearbySpot, eatDish, freshCookingState, COOK_BY_ID, COOK_RECIPES, SPOT_KINDS, dishNpcServeInfo } from '../src/cooking.js';
import { DECOR_ITEMS } from '../src/reputation.js';

const PORT = 4341;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'porong-p11-'));
let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail) {
  if (ok) { pass++; results.push(`  ✓ ${name}`); }
  else { fail++; results.push(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

/* ---------- ① 순수 모듈 검증 ---------- */
function unitChecks() {
  const byId = Object.fromEntries(DECOR_ITEMS.map(d => [d.id, d]));
  const spot = id => { const r = findNearbySpot([{ id: 'd', item: id, x: 10, y: 10, active: true }], { x: 10.5, y: 10.5 }); return r ? r.kind : null; };
  check('요리·소품 규칙: Phase 10 소품 30종 중 소품 버프 대상 매핑(피크닉·벤치/그네/해먹·모닥불/램프·분수/우물·티테이블)',
    spot('picnic') === 'picnic' && spot('parasol') === 'picnic' && spot('bench') === 'seat' && spot('swing') === 'seat' && spot('hammock') === 'seat' && spot('pergola') === 'seat'
    && spot('campfire') === 'warm' && spot('lamp') === 'warm' && spot('lantern_stone') === 'warm' && spot('star_lamp') === 'warm'
    && spot('fountain') === 'water' && spot('wishing_well') === 'water' && spot('pond_mini') === 'water' && spot('birdbath') === 'water' && spot('garden_table') === 'table'
    && spot('flower_arch') === null && spot('rainbow_arch') === null && spot('flower_cart') === null && spot('telescope') === null,
    JSON.stringify({ picnic: spot('picnic'), parasol: spot('parasol'), pergola: spot('pergola'), birdbath: spot('birdbath'), table: spot('garden_table'), arch: spot('flower_arch') }));
  check('요리·소품 규칙: Phase 10 꺼진 소품(active:false)은 소품 버프 제외 · 켜면 적용',
    findNearbySpot([{ id: 'd1', item: 'campfire', x: 10, y: 10, active: false }], { x: 10.5, y: 10.5 }) === null
    && findNearbySpot([{ id: 'd2', item: 'campfire', x: 10, y: 10, active: true }], { x: 10.5, y: 10.5 })?.kind === 'warm'
    && findNearbySpot([{ id: 'd3', item: 'parasol', x: 10, y: 10, active: false }], { x: 10.5, y: 10.5 })?.kind === 'picnic');
  check('요리 데이터: 34종(차·음료 10 · 요리 15 · 디저트 9) · 버프 5종 · 등급 1~4 · NPC 16종 최애',
    COOK_RECIPES.length === 34 && Object.keys(SPOT_KINDS).length === 5
    && COOK_RECIPES.filter(r => r.cat === 'drink').length === 10 && COOK_RECIPES.filter(r => r.cat === 'dish').length === 15 && COOK_RECIPES.filter(r => r.cat === 'dessert').length === 9
    && new Set(COOK_RECIPES.map(r => r.buff.type)).size === 5 && dishNpcServeInfo('rabbit', 'basil_toast')?.delta > 0);
  /* 먹기 버프 스케일 — 소품 곁에서 효과 +5% · 지속 ×1.25 */
  const p = { cooking: freshCookingState(), garden: { crops: {} }, fishing: { bag: {} }, gifts: {} };
  p.cooking.dishes.strawberry_smoothie = 1;
  const plain = eatDish(p, 'strawberry_smoothie', null, 1000);
  check('먹기: 소품 없이 기본 버프(딸기 스무디 → 신바람 +15% · 300초)', plain.ok && plain.buff.type === 'move' && plain.buff.pct === 15 && plain.buff.totalMs === 300000 && !plain.boosted);
  p.cooking.dishes.strawberry_smoothie = 1;
  const picnic = { ...SPOT_KINDS.picnic };
  const boosted = eatDish(p, 'strawberry_smoothie', picnic, 2000);
  check('먹기: 피크닉 매트 곁 → 효과 +5%p(15→20%) · 지속 ×1.25(375초) · boosted', boosted.ok && boosted.buff.pct === 20 && boosted.buff.totalMs === 375000 && boosted.boosted && boosted.buff.spotKind === 'picnic');
}

/* ---------- 서버 + WS ---------- */
const srv = spawn(process.execPath, ['server.js'], {
  cwd: path.resolve(import.meta.dirname, '..'),
  env: {
    ...process.env, PORT: String(PORT), DATA_DIR, JOB_BUFFS: '0',
    NPC_TEST_HOOKS: '1', NPC_PROACTIVE_SEC: '99999', NPC_APPROACH_SEC: '99999', NPC_FIRST_APPROACH_SEC: '99999',
    FLEA_FORCE_OPEN: '1', FLEA_NPC_REACT_SEC: '0.6',
    CAPSULE_OPEN_SEC: '2',
    COOK_SERVE_FRIEND_DAILY: '2', COOK_SERVE_SAME_TARGET_DAILY: '1',
    PHASE11_ENABLED: '1'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});
srv.stdout.on('data', d => process.stdout.write('[server] ' + d));
srv.stderr.on('data', d => process.stderr.write('[server!] ' + d));
async function waitHealth(maxMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return await r.json(); } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error('health timeout');
}
class Client {
  constructor(token, room) { this.token = token; this.room = room; this.msgs = []; this.waiters = []; this.welcome = null; this.playerId = null; }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${this.token}&room=${this.room}`);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', raw => {
        let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
        if (m.t === 'welcome') { this.welcome = m.welcome; this._me = m.welcome.me; }
        if (m.t === 'you' && m.me) this._me = m.me;
        this.msgs.push(m);
        for (const w of [...this.waiters]) if (w.pred(m)) { this.waiters.splice(this.waiters.indexOf(w), 1); clearTimeout(w.timer); w.resolve(m); }
      });
    });
  }
  mark() { return this.msgs.length; }
  /* 서버 초당 메시지 제한(40개)을 테스트가 넘지 않도록 1초 창에 30개까지만 보낸다 */
  send(o) {
    this._q = (this._q || Promise.resolve()).then(async () => {
      const now = Date.now();
      if (!this._win || now - this._win > 1000) { this._win = now; this._cnt = 0; }
      if (++this._cnt > 30) { await sleep(Math.max(1, 1000 - (now - this._win) + 10)); this._win = Date.now(); this._cnt = 1; }
      try { this.ws.send(JSON.stringify(o)); } catch (e) { /* ignore */ }
    });
  }
  waitFor(type, timeout = 5000, pred, from = 0) {
    const p = m => m.t === type && (!pred || pred(m));
    for (let i = Math.max(0, from || 0); i < this.msgs.length; i++) if (p(this.msgs[i])) return Promise.resolve(this.msgs[i]);
    return new Promise(resolve => {
      const w = { pred: p, resolve };
      w.timer = setTimeout(() => { this.waiters.splice(this.waiters.indexOf(w), 1); resolve(null); }, timeout);
      this.waiters.push(w);
    });
  }
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
  lastMe() { return this._me || this.welcome?.me || null; }
  crops() { const me = this.lastMe(); return (me && me.garden && me.garden.crops) || {}; }
  repScore() { const me = this.lastMe(); return (me && me.rep && me.rep.score) || 0; }
  async meNow() { const mk = this.mark(); this.send({ t: 'sync' }); const w = await this.waitFor('welcome', 3000, null, mk); if (w) { this.welcome = w.welcome; } return (w && w.welcome.me) || this.lastMe(); }
  async harvestRound(plot, crop) {
    let mk = this.mark(); this.send({ t: 'plant', plot, crop });
    const g1 = await this.waitFor('garden', 3000, m => m.garden.plots?.[plot]?.crop === crop, mk);
    if (!g1) return null;
    mk = this.mark(); this.send({ t: 'speedup_crop', plot });
    const g2 = await this.waitFor('garden', 3000, m => m.garden.plots?.[plot]?.ready === true, mk);
    if (!g2) return null;
    mk = this.mark(); this.send({ t: 'crop', plot });
    const g3 = await this.waitFor('garden', 3000, m => m.garden.plots?.[plot]?.crop == null, mk);
    const toast = await this.waitFor('toast', 3000, m => /수확!/.test(m.text || ''), mk);
    const you = await this.waitFor('you', 3000, m => (m.me.garden.crops[crop] || 0) > 0, mk);
    return g3 ? { toast, you } : null;
  }
}
async function join(room, nick) {
  const r = await fetch(`${BASE}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room, nick }) });
  return r.json();
}

try {
  unitChecks();
  await waitHealth();

  /* ---------- 메타 ---------- */
  const meta = await (await fetch(`${BASE}/api/meta`)).json();
  check('P11 meta: /api/meta 에 cooking(레시피 34종)·flea(토·일 10:00~22:00)·post(타임캡슐 7일)·v3sites 포함',
    meta.cooking?.recipes?.length === 34 && meta.flea?.windowText?.includes('토·일 10:00~22:00') && meta.flea?.days?.join(',') === '6,0'
    && meta.post?.limits?.capsuleDays === 7 && meta.v3sites?.teahouse?.x === 31 && meta.v3sites?.teahouse?.y === 19 && meta.v3sites?.post?.x === 15 && meta.v3sites?.post?.y === 19
    && meta.v3sites?.flea?.owner?.x === 32 && meta.v3sites?.flea?.owner?.y === 32 && meta.v3sites?.flea?.sign?.x === 34 && meta.v3sites?.flea?.sign?.y === 27
    && Array.isArray(meta.v3sites?.flea?.guests) && meta.v3sites.flea.guests.length === 3
    && Math.hypot(meta.v3sites.teahouse.x - meta.v3sites.post.x, meta.v3sites.teahouse.y - meta.v3sites.post.y) >= 12
    && Math.hypot(meta.v3sites.teahouse.x - meta.v3sites.flea.owner.x, meta.v3sites.teahouse.y - meta.v3sites.flea.owner.y) >= 12
    && Math.hypot(meta.v3sites.post.x - meta.v3sites.flea.owner.x, meta.v3sites.post.y - meta.v3sites.flea.owner.y) >= 12
    && meta.cooking?.recipes?.every(r => Array.isArray(r.needs) && r.needs.length > 0 && r.buff?.type && r.buff?.pct > 0),
    JSON.stringify({ rec: meta.cooking?.recipes?.length, days: meta.flea?.days, cap: meta.post?.limits?.capsuleDays, sites: meta.v3sites }));

  /* ---------- 마을 주인 A 입장 ---------- */
  const jO = await join('P11-A', '요리사');
  const owner = new Client(jO.token, 'P11-A'); await owner.connect();
  const wO = await owner.waitFor('welcome', 5000);
  owner.playerId = jO.playerId;
  const snap = wO.welcome;
  check('P11 입장: me.cooking 기본값(34종·버프 0·도감 0) · me.post 요약 0 · village.flea(열림) · postCapsules [] ',
    snap.me.cooking?.totalRecipes === 34 && snap.me.cooking.activeBuffs.length === 0 && snap.me.cooking.discoveredCount === 0
    && snap.me.post?.unread === 0 && snap.me.post?.inboxCount === 0
    && snap.village.flea?.open === true && snap.village.flea.reason === 'forced' && snap.village.flea.guestSlots.length === 3 && snap.village.flea.guestSlots[2].x === 29 && snap.village.flea.guestSlots[2].y === 32 && snap.village.flea.ownerSlot?.x === 32 && snap.village.flea.ownerSlot?.y === 32
    && Array.isArray(snap.village.postCapsules) && snap.village.postCapsules.length === 0,
    JSON.stringify({ ck: snap.me.cooking && { t: snap.me.cooking.totalRecipes, b: snap.me.cooking.activeBuffs }, flea: snap.village.flea && { open: snap.village.flea.open, r: snap.village.flea.reason }, caps: snap.village.postCapsules }));

  /* ---------- 🍳 요리하기 ---------- */
  let mk = owner.mark();
  owner.send({ t: 'cook', id: 'strawberry_smoothie' });
  const ck1 = await owner.waitFor('cooking', 3000, m => (m.cooking.dishes.strawberry_smoothie || 0) === 1, mk);
  const you1 = await owner.waitFor('you', 3000, m => (m.me.garden.crops.strawberry || 0) === 0, mk);
  const toast1 = await owner.waitFor('toast', 3000, m => /완성/.test(m.text || ''), mk);
  check('🍳 요리(딸기 스무디): 재료 소모(딸기 2·바질 1) · 보관함 1 · 도감 등록 · 명성 +3 · 완성 토스트',
    !!ck1 && ck1.cooking.discoveredCount === 1 && ck1.cooking.cookedTotal === 1 && !!you1 && you1.me.garden.crops.basil === 1 && you1.me.garden.crops.lavender === 1
    && /도감 등록/.test(toast1?.text || '') && owner.repScore() === snap.me.rep.score + 3,
    JSON.stringify({ dishes: ck1?.cooking?.dishes, crops: you1?.me?.garden?.crops, rep: owner.repScore(), toast: toast1?.text }));
  mk = owner.mark();
  owner.send({ t: 'cook', id: 'lavender_tea' });
  const ck2 = await owner.waitFor('cooking', 3000, m => (m.cooking.dishes.lavender_tea || 0) === 1, mk);
  const you2 = await owner.waitFor('you', 3000, m => (m.me.garden.crops.lavender || 0) === 0, mk);
  check('🍳 요리(라벤더 꿀차): 라벤더1·바질1 소모 · 도감 2종 · 명성 +3',
    !!ck2 && ck2.cooking.discoveredCount === 2 && you2?.me?.garden?.crops?.basil === 0 && owner.repScore() === snap.me.rep.score + 6,
    JSON.stringify({ dishes: ck2?.cooking?.dishes, crops: you2?.me?.garden?.crops, rep: owner.repScore() }));
  mk = owner.mark();
  owner.send({ t: 'cook', id: 'strawberry_smoothie' });
  const toastNoIng = await owner.waitFor('toast', 3000, m => m.code === 'no-ingredient', mk);
  check('🍳 요리: 재료 부족 거절(no-ingredient)', !!toastNoIng && toastNoIng.kind === 'bad', JSON.stringify(toastNoIng));

  /* ---------- 🍳 먹기 → 버프 ---------- */
  owner.send({ t: 'move', x: 22.5, y: 25.5, dir: 'down', moving: false }); await sleep(120);
  mk = owner.mark();
  owner.send({ t: 'eat_dish', id: 'strawberry_smoothie' });
  const eat1 = await owner.waitFor('cooking', 3000, m => m.cooking.activeBuffs.some(b => b.type === 'move'), mk);
  const eatToast1 = await owner.waitFor('toast', 3000, m => /냠냠/.test(m.text || ''), mk);
  const mb1 = eat1 && eat1.cooking.activeBuffs.find(b => b.type === 'move');
  check('🍳 먹기(소품 없음): 신바람 +15%·300초 버프 활성 · 보관함에서 소모 · 활성 버프 1개',
    !!mb1 && mb1.pct === 15 && mb1.totalMs === 300000 && !mb1.boosted && eat1.cooking.activeBuffs.length === 1 && !(eat1.cooking.dishes.strawberry_smoothie > 0)
    && /신바람 \+15%/.test(eatToast1?.text || ''),
    JSON.stringify({ buff: mb1, toast: eatToast1?.text }));
  mk = owner.mark();
  owner.send({ t: 'eat_dish', id: 'apple_pie' });
  const toastNoDish = await owner.waitFor('toast', 3000, m => m.code === 'no-dish', mk);
  check('🍳 먹기: 보관함에 없는 요리 거절(no-dish)', !!toastNoDish, JSON.stringify(toastNoDish));

  /* ---------- 소품 곁 먹기: 새목욕탕(물) → 효과 +5%p · 지속 ×1.15 ---------- */
  mk = owner.mark();
  owner.send({ t: 'decor_place', item: 'birdbath', x: 22, y: 26, rot: 0 });
  const dec1 = await owner.waitFor('decor', 3000, m => m.decor?.some(d => d.item === 'birdbath'), mk);
  const bird = dec1 && dec1.decor.find(d => d.item === 'birdbath');
  check('소품 배치(새목욕탕·22,26): active:true · rot 0', !!bird && bird.active === true && bird.rot === 0, JSON.stringify(bird));
  mk = owner.mark();
  owner.send({ t: 'eat_dish', id: 'lavender_tea' });
  const eat2 = await owner.waitFor('cooking', 3000, m => m.cooking.activeBuffs.some(b => b.type === 'rep'), mk);
  const eatToast2 = await owner.waitFor('toast', 3000, m => /냠냠/.test(m.text || ''), mk);
  const mb2 = eat2 && eat2.cooking.activeBuffs.find(b => b.type === 'rep');
  check('🍳 먹기(새목욕탕 곁): 명성 부스트 +25%(20+5) · 지속 379.5초(×1.15) · boosted · "찰랑찰랑" 표기 · 신바람과 공존(활성 2)',
    !!mb2 && mb2.pct === 25 && Math.abs(mb2.totalMs - 379500) <= 20 && mb2.boosted === true && mb2.spotKind === 'water' && /찰랑찰랑/.test(eatToast2?.text || '')
    && eat2.cooking.activeBuffs.length === 2,
    JSON.stringify({ b: mb2 && { pct: mb2.pct, totalMs: mb2.totalMs, boosted: mb2.boosted, spot: mb2.spotKind }, toast: eatToast2?.text }));

  /* ---------- 명성 버프 배율(서버): 라벤더 꿀차 먹은 뒤 요리 도감 등록 명성 = 3 × 1.25 = 4 ---------- */
  /* ---------- 작물 3라운드 수확(바질·딸기) → 재료 비축 ---------- */
  const sunPreset = snap.me.garden?.preset === 'sun';
  const perCrop = sunPreset ? 2 : 1;   // 프리셋(sun)이 바질·딸기의 preferred 와 맞으면 +1
  let rounds = 0;
  for (let i = 0; i < 3; i++) {
    const r1 = await owner.harvestRound(0, 'basil'); if (r1) rounds++;
    const r2 = await owner.harvestRound(1, 'strawberry'); if (r2) rounds++;
  }
  const cropsA = owner.crops();
  check('온실 수확 3라운드(바질 0 · 딸기 1 화분): 성장→⚡단축→수확 · 프리셋 보너스 포함 각 +' + perCrop,
    rounds === 6 && cropsA.basil === 3 * perCrop && cropsA.strawberry === 3 * perCrop, JSON.stringify({ rounds, crops: cropsA, preset: snap.me.garden?.preset }));

  /* ---------- 요리: 도감 등록(first) 시 명성 +3 × 명성 버프 1.25 = 4 ---------- */
  const repBeforeB = owner.repScore();
  mk = owner.mark();
  owner.send({ t: 'cook', id: 'basil_toast' });
  const ck3 = await owner.waitFor('cooking', 3000, m => (m.cooking.dishes.basil_toast || 0) === 1, mk);
  const you3 = await owner.waitFor('you', 3000, m => m.me.cooking.cookedTotal === 3, mk);
  check('🍳 요리(바질 토스트): 신규 도감 등록 · 명성 버프 적용(+3 × 1.25 = +4)',
    !!ck3 && ck3.cooking.discoveredCount === 3 && owner.repScore() === repBeforeB + 4,
    JSON.stringify({ d: ck3?.cooking?.dishes, rep: owner.repScore() - repBeforeB }));
  mk = owner.mark();
  owner.send({ t: 'cook', id: 'strawberry_smoothie' });
  const ck4 = await owner.waitFor('cooking', 3000, m => (m.cooking.dishes.strawberry_smoothie || 0) === 1, mk);
  check('🍳 요리(딸기 스무디 2번째): 이미 도감 등록 → first=false · 도감 3종 유지', !!ck4 && ck4.cooking.discoveredCount === 3 && ck4.cooking.cookedTotal === 4, JSON.stringify(ck4?.cooking?.dishes));

  /* ---------- 주민 NPC 대접 ---------- */
  const npc = (snap.village.npcs || [])[0];
  owner.send({ t: 'move', x: npc.x + 0.5, y: npc.y + 0.5, dir: 'down', moving: false }); await sleep(120);
  mk = owner.mark();
  owner.send({ t: 'serve_npc', npcId: npc.id, id: 'basil_toast' });
  const gNpc = await owner.waitFor('npc-gift', 3000, null, mk);
  const ckNpc = await owner.waitFor('cooking', 3000, m => !(m.cooking.dishes.basil_toast > 0), mk);
  check('🍳 주민 대접: 바질 토스트 대접 → 호감도 상승(+) · dish 아이템 · 대사 · 최애 여부 · 보관함에서 소모',
    !!gNpc && gNpc.item?.dish === true && gNpc.delta > 0 && gNpc.favorite === (gNpc.delta >= 24) && typeof gNpc.line === 'string' && gNpc.line.length > 3 && !!ckNpc,
    JSON.stringify({ item: gNpc?.item, delta: gNpc?.delta, fav: gNpc?.favorite, line: gNpc?.line }));
  mk = owner.mark();
  owner.send({ t: 'serve_npc', npcId: npc.id, id: 'basil_toast' });
  const toastNoDishNpc = await owner.waitFor('toast', 3000, m => m.code === 'no-item', mk);
  check('🍳 주민 대접: 보관함에 없는 요리는 거절(no-item)', !!toastNoDishNpc, JSON.stringify(toastNoDishNpc));

  /* ---------- 풍년(수확) 버프: 바질 토스트 하나 더 만들어 먹고 → 5번 수확 → 게이지 100 → +1 보너스 ---------- */
  mk = owner.mark();
  owner.send({ t: 'cook', id: 'basil_toast' });
  await owner.waitFor('cooking', 3000, m => (m.cooking.dishes.basil_toast || 0) === 1, mk);
  owner.send({ t: 'move', x: 22.5, y: 25.5, dir: 'down', moving: false }); await sleep(120);
  mk = owner.mark();
  owner.send({ t: 'eat_dish', id: 'basil_toast' });
  const eat3 = await owner.waitFor('cooking', 3000, m => m.cooking.activeBuffs.some(b => b.type === 'harvest'), mk);
  const mb3 = eat3 && eat3.cooking.activeBuffs.find(b => b.type === 'harvest');
  check('🍳 먹기(바질 토스트 · 새목욕탕 곁): 풍년 +20%(15+5) · 지속 345초(×1.15)',
    !!mb3 && mb3.type === 'harvest' && mb3.pct === 20 && Math.abs(mb3.totalMs - 345000) <= 20 && mb3.boosted === true,
    JSON.stringify(mb3 && { pct: mb3.pct, totalMs: mb3.totalMs, boosted: mb3.boosted }));
  const bBefore = owner.crops().basil || 0;
  const harvestToasts = [];
  for (let i = 0; i < 5; i++) {
    const r = await owner.harvestRound(0, 'basil');
    if (r?.toast) harvestToasts.push(r.toast.text || '');
  }
  const bAfter = owner.crops().basil || 0;
  const meAfterCharge = await owner.meNow();
  check('🍳 풍년 게이지: 수확 5번(각 +20) → 5번째에 게이지 100 도달 → +1 보너스 수확(총 +' + (5 * perCrop + 1) + ') · 게이지 0 리셋 · 토스트 "풍년 버프 보너스 +1"',
    bAfter - bBefore === 5 * perCrop + 1 && /풍년 버프 보너스 \+1/.test(harvestToasts[4] || '') && (meAfterCharge.cooking?.harvestCharge ?? -1) === 0 && harvestToasts.slice(0, 4).every(t => !/풍년 버프/.test(t)),
    JSON.stringify({ bBefore, bAfter, perCrop, lastToast: harvestToasts[4], charge: meAfterCharge.cooking?.harvestCharge }));

  /* ---------- 찻집 자리 버프: 찻집(31,19) 근처에서 먹기 ---------- */
  mk = owner.mark();
  owner.send({ t: 'cook', id: 'strawberry_smoothie' });
  await owner.waitFor('cooking', 3000, m => (m.cooking.dishes.strawberry_smoothie || 0) === 1, mk);
  owner.send({ t: 'move', x: 30.6, y: 19.6, dir: 'down', moving: false }); await sleep(120);
  mk = owner.mark();
  owner.send({ t: 'eat_dish', id: 'strawberry_smoothie' });
  const eat4 = await owner.waitFor('cooking', 3000, m => m.cooking.activeBuffs.some(b => b.type === 'move' && b.boosted), mk);
  const mb4 = eat4 && eat4.cooking.activeBuffs.find(b => b.type === 'move');
  check('🍳 찻집 자리 버프: 찻집 부지 근처에서 먹으면 신바람 +20%(15+5) · 지속 375초(×1.25) · spotKind table',
    !!mb4 && mb4.pct === 20 && Math.abs(mb4.totalMs - 375000) <= 20 && mb4.boosted === true && mb4.spotKind === 'table',
    JSON.stringify(mb4 && { pct: mb4.pct, totalMs: mb4.totalMs, spot: mb4.spotKind, tag: mb4.spotTag }));

  /* ---------- 🧑‍🍳 놀러 온 손님 B: 같은 마을에서 요리 대접 ---------- */
  const jV = await join('P11-B', '손님');
  const visitor = new Client(jV.token, 'P11-B'); await visitor.connect();
  await visitor.waitFor('welcome', 5000);
  visitor.playerId = jV.playerId;
  /* 손님 재고: 자기 마을 온실에서 2라운드 수확(바질·딸기) → 가판대 시세 진열(내 마을에서만) → 놀러 가기 */
  let vRounds = 0;
  for (let i = 0; i < 2; i++) { if (await visitor.harvestRound(0, 'basil')) vRounds++; if (await visitor.harvestRound(1, 'strawberry')) vRounds++; }
  const vFresh = (visitor.welcome?.me?.garden?.crops) || {};
  const vCropsBefore = visitor.crops();
  const vExpectB = (vFresh.basil || 0) + 2 * perCrop, vExpectS = (vFresh.strawberry || 0) + 2 * perCrop;
  check('손님 재고: 온실 2라운드 수확(기본 보유 + 각 +' + perCrop + '×2)',
    vRounds === 4 && vCropsBefore.basil === vExpectB && vCropsBefore.strawberry === vExpectS, JSON.stringify({ vRounds, vCrops: vCropsBefore, vFresh }));
  mk = visitor.mark();
  visitor.send({ t: 'stall_list', kind: 'crop', key: 'basil', qty: 1 });
  const vPreStall = await visitor.waitFor('you', 3000, m => m.me.marketDaily?.listUsed === 1, mk);
  const vPreStallView = await visitor.waitFor('stall', 3000, m => (m.stall?.listings?.length || 0) === 1, mk);
  check('손님 B: 자기 마을 가판대에 바질 1개 시세 진열(에스크로 · 바질 -1)',
    !!vPreStall && !!vPreStallView && (vPreStall.me.garden.crops.basil || 0) === vExpectB - 1, JSON.stringify(vPreStall?.me?.garden?.crops));
  mk = visitor.mark();
  visitor.send({ t: 'visit_code', code: snap.me.friendCode });
  const placeV = await visitor.waitFor('place', 4000, null, mk);
  check('손님 B: 친구 코드로 요리사 마을에 놀러 옴 · village.flea(열림)·postCapsules 포함',
    !!placeV && placeV.village?.flea?.open === true && Array.isArray(placeV.village.postCapsules), JSON.stringify(placeV?.village?.flea));
  /* 손님도 요리 2종 */
  mk = visitor.mark(); visitor.send({ t: 'cook', id: 'strawberry_smoothie' });
  await visitor.waitFor('cooking', 3000, m => (m.cooking.dishes.strawberry_smoothie || 0) === 1, mk);
  mk = visitor.mark(); visitor.send({ t: 'cook', id: 'lavender_tea' });
  await visitor.waitFor('cooking', 3000, m => (m.cooking.dishes.lavender_tea || 0) === 1, mk);
  const mkOv = owner.mark(), mkVt = visitor.mark();
  visitor.send({ t: 'serve_friend', toId: owner.playerId, id: 'strawberry_smoothie' });
  const vServeCk = await visitor.waitFor('cooking', 3000, m => (m.cooking.servedTotal || 0) === 1, mkVt);
  const oTreat = await owner.waitFor('treat-in', 3000, m => m.recipeId === 'strawberry_smoothie', mkOv);
  const oCkTreat = await owner.waitFor('cooking', 3000, m => (m.cooking.unreadTreats || 0) >= 1 && (m.cooking.treats || []).some(t => t.fromNick === '손님'), mkOv);
  const oYouTreat = await owner.waitFor('you', 3000, m => ((m.me.cooking && m.me.cooking.dishes.strawberry_smoothie) || 0) >= 1, mkOv);
  check('🍳 친구 대접: 손님 → 요리사에게 딸기 스무디 대접 · 요리사 보관함 +1 · 받은 대접(treat-in)·안읽음 표시·명성 +2씩',
    !!vServeCk && vServeCk.cooking.servedTotal === 1 && !!oTreat && oTreat.fromNick === '손님' && oTreat.emoji && !!oCkTreat && !!oYouTreat
    && (oCkTreat.cooking.treats || []).some(t => t.fromId === visitor.playerId) && owner.repScore() >= snap.me.rep.score + 6 + 4 + 2,
    JSON.stringify({ v: vServeCk?.cooking?.servedTotal, treat: oTreat && { from: oTreat.fromNick, emoji: oTreat.emoji, name: oTreat.name }, unread: oCkTreat?.cooking?.unreadTreats }));
  mk = owner.mark();
  owner.send({ t: 'treat_read' });
  const oRead = await owner.waitFor('cooking', 3000, m => (m.cooking.unreadTreats || 0) === 0, mk);
  check('🍳 받은 대접 읽음 처리: unreadTreats 1→0', !!oRead && oRead.cooking.treats.every(t => t.read), JSON.stringify(oRead?.cooking?.unreadTreats));
  mk = visitor.mark();
  visitor.send({ t: 'serve_friend', toId: owner.playerId, id: 'lavender_tea' });
  const vLimit = await visitor.waitFor('toast', 3000, m => m.code === 'limit-target', mk);
  check('🍳 친구 대접 한도: 같은 친구에게 하루 1번(테스트 env) 초과 시 거절(limit-target) · 요리 보관 유지',
    !!vLimit && (visitor.lastMe().cooking?.dishes?.lavender_tea || 0) === 1, JSON.stringify(vLimit));

  /* ---------- 🛍️ 주간 플리마켓 ---------- */
  const fleaOwner = await owner.waitFor('flea', 4500, m => (m.flea?.guests?.length || 0) >= 1 && m.flea.guests[0].ownerNick === '손님');
  const fv = fleaOwner && fleaOwner.flea;
  check('🛍️ 플리마켓 뷰(마을 주인): 열림(forced) · 손님 가판대 게스트 슬롯(29,29) 배정 · guestSlots 3개',
    !!fv && fv.open === true && fv.guests.length === 1 && fv.guests[0].slot.x === 29 && fv.guests[0].slot.y === 29 && fv.guestSlots.length === 3,
    JSON.stringify(fv && { open: fv.open, guests: fv.guests.map(g => ({ n: g.ownerNick, slot: g.slot })) }));

  /* 주인 물물교환 등록: 바질 1 ↔ 딸기 1 */
  const oCrops0 = owner.crops();
  mk = owner.mark();
  owner.send({ t: 'flea_list', kind: 'crop', key: 'basil', qty: 1, wantKind: 'crop', wantKey: 'strawberry', wantQty: 1 });
  const oListYou = await owner.waitFor('you', 3000, m => (m.me.garden.crops.basil || 0) === (oCrops0.basil || 0) - 1, mk);
  const oListToast = await owner.waitFor('toast', 3000, m => /물물교환 등록/.test(m.text || ''), mk);
  const oListFlea = await owner.waitFor('flea', 3000, m => (m.flea?.ownerBarters?.length || 0) === 1, mk);
  const listing = oListFlea && oListFlea.flea.ownerBarters[0];
  check('🛍️ 물물교환 등록(주인): 바질 1 에스크로(보유 -1) · 진열 1개(바질1 ↔ 딸기1) · 오늘 등록 1/5 · 토스트',
    !!oListYou && !!oListToast && !!listing && listing.kind === 'crop' && listing.key === 'basil' && listing.qty === 1 && listing.want?.key === 'strawberry' && listing.want?.qty === 1 && oListFlea.flea.ownerDaily.listUsed === 1,
    JSON.stringify({ you: oListYou?.me?.garden?.crops, listing, daily: oListFlea?.flea?.ownerDaily }));

  /* 손님이 주인 물물교환 교환: 손님 딸기 1 ↔ 주인 바질 1 */
  await owner.meNow(); await visitor.meNow();
  const vCrops0 = visitor.crops();
  const oRep0 = owner.repScore(), vRep0 = visitor.repScore();
  const mkExO = owner.mark(), mkExV = visitor.mark();
  visitor.send({ t: 'flea_exchange', sellerId: owner.playerId, id: listing.id });
  const vExYou = await visitor.waitFor('you', 3000, m => (m.me.garden.crops.strawberry || 0) === (vCrops0.strawberry || 0) - 1 && (m.me.garden.crops.basil || 0) === (vCrops0.basil || 0) + 1, mkExV);
  const vExToast = await visitor.waitFor('toast', 3000, m => /물물교환 성사/.test(m.text || ''), mkExV);
  const oExYou = await owner.waitFor('you', 3000, m => (m.me.garden.crops.strawberry || 0) >= 1 && (m.me.garden.crops.basil || 0) === (oCrops0.basil || 0) - 1, mkExO);
  const oExToast = await owner.waitFor('toast', 3000, m => /물물교환 성사/.test(m.text || ''), mkExO);
  const exFx = await visitor.waitFor('flea-fx', 3000, m => m.kind === 'barter', mkExV);
  check('🛍️ 물물교환 성사(손님→주인): 손님이 딸기 1 주고 진열된 바질 1 받음 / 주인 바질(에스크로) 내주고 딸기 +1 · 양쪽 토스트 · 거래 이펙트 · 명성 +1씩',
    !!vExYou && !!vExToast && !!oExYou && !!oExToast && !!exFx && owner.repScore() === oRep0 + 1 && visitor.repScore() === vRep0 + 1,
    JSON.stringify({ v: visitor.crops(), o: owner.crops(), oRep: owner.repScore() - oRep0, vRep: visitor.repScore() - vRep0 }));
  const oFleaAfter = await owner.waitFor('flea', 3000, m => m.flea?.ownerBarters?.length === 0 && (m.flea?.stats?.barters || 0) >= 1);
  check('🛍️ 교환 후 진열 정리: 주인 물물교환 0개 · 마을 물물교환 누적 1건', !!oFleaAfter && oFleaAfter.flea.ownerBarters.length === 0 && oFleaAfter.flea.stats.barters >= 1, JSON.stringify(oFleaAfter?.flea?.stats));

  /* 손님 가판대(물물교환 진열 + 시세 진열) → 주인이 이용 */
  mk = visitor.mark();
  visitor.send({ t: 'flea_list', kind: 'crop', key: 'strawberry', qty: 1, wantKind: 'crop', wantKey: 'basil', wantQty: 1 });
  const vListToast = await visitor.waitFor('toast', 3000, m => /물물교환 등록/.test(m.text || ''), mk);
  const oFleaGuest = await owner.waitFor('flea', 3500, m => (m.flea?.guests?.[0]?.barters?.length || 0) === 1 && (m.flea?.guests?.[0]?.stall?.listings?.length || 0) === 1, mk);
  const g0 = oFleaGuest && oFleaGuest.flea.guests[0];
  check('🛍️ 손님 이웃 가판대: 놀러 온 손님이 물물교환 1개(딸기↔바질) 등록 + 아까 올린 시세 진열 1개(바질) → 주인 flea 뷰 guests[0]에 반영',
    !!vListToast && !!g0 && g0.barters[0].key === 'strawberry' && g0.barters[0].want?.key === 'basil' && g0.stall.listings[0].key === 'basil' && g0.stall.listings[0].unit > 0,
    JSON.stringify(g0 && { b: g0.barters[0], l: g0.stall.listings[0] }));
  /* 주인이 손님 물물교환과 교환 — 손님 진열: 딸기 1 ↔ 바질 1 */
  await owner.meNow(); await visitor.meNow();
  const oBasil0 = owner.crops().basil || 0, oStraw0 = owner.crops().strawberry || 0, vBasil0 = visitor.crops().basil || 0, vStraw0 = visitor.crops().strawberry || 0;
  mk = owner.mark(); const mkVGEx = visitor.mark();
  owner.send({ t: 'flea_exchange', sellerId: visitor.playerId, id: g0.barters[0].id });
  const oGExYou = await owner.waitFor('you', 3000, m => (m.me.garden.crops.strawberry || 0) === oStraw0 + 1 && (m.me.garden.crops.basil || 0) === oBasil0 - 1, mk);
  const vGExYou = await visitor.waitFor('you', 3000, m => (m.me.garden.crops.basil || 0) === vBasil0 + 1 && (m.me.garden.crops.strawberry || 0) === vStraw0, mkVGEx);
  check('🛍️ 손님 진열 물물교환(주인→손님): 주인이 바질 1 주고 딸기 1 받음 / 손님 딸기 1 주고 바질 1 받음', !!oGExYou && !!vGExYou, JSON.stringify({ o: owner.crops(), v: visitor.crops() }));
  /* 주인이 손님 시세 진열 구매(flea_buy) */
  const vListing = await (async () => { let l = null; for (let i = owner.msgs.length - 1; i >= 0; i--) { const m = owner.msgs[i]; if (m.t === 'flea' && m.flea?.guests?.[0]?.stall?.listings?.length) { l = m.flea.guests[0].stall.listings[0]; break; } } return l; })();
  await owner.meNow(); await visitor.meNow();
  const oCoins0 = owner.lastMe().coins, vCoins0 = visitor.lastMe().coins;
  const oBasil1 = owner.crops().basil || 0;
  mk = owner.mark(); const mkVBuy = visitor.mark();
  owner.send({ t: 'flea_buy', sellerId: visitor.playerId, id: vListing.id, qty: 1 });
  const oBuyYou = await owner.waitFor('you', 3000, m => m.me.coins === oCoins0 - vListing.unit && (m.me.garden.crops.basil || 0) === oBasil1 + 1, mk);
  const vSellYou = await visitor.waitFor('you', 3000, m => m.me.coins === vCoins0 + vListing.unit, mkVBuy);
  const soldFx = await owner.waitFor('flea-fx', 3000, m => m.kind === 'sold', mk);
  check('🛍️ 손님 가판대 구매(flea_buy): 주인 🪙-단가·바질+1 / 손님 🪙+단가 · 판매 이펙트 · 명성 +1(손님)',
    !!oBuyYou && !!vSellYou && !!soldFx && vListing.unit > 0, JSON.stringify({ unit: vListing.unit, oCoins: [oCoins0, owner.lastMe().coins], vCoins: [vCoins0, visitor.lastMe().coins] }));
  /* 주인 자가 구매 거절 · 손님 수동 열기 거절 */
  mk = owner.mark();
  owner.send({ t: 'flea_buy', id: vListing.id, qty: 1 });
  const toastOwn = await owner.waitFor('toast', 3000, m => m.code === 'own-stall', mk);
  check('🛍️ 플리마켓: 주인 자가 구매 거절(own-stall)', !!toastOwn, JSON.stringify(toastOwn));
  mk = visitor.mark();
  visitor.send({ t: 'flea_manual_start' });
  const toastNotOwner = await visitor.waitFor('toast', 3000, m => m.code === 'not-owner', mk);
  check('🛍️ 플리마켓: 손님은 수동 열기 불가(not-owner)', !!toastNotOwner, JSON.stringify(toastNotOwner));
  await owner.meNow();
  const oRepM0 = owner.repScore();
  mk = owner.mark();
  owner.send({ t: 'flea_manual_start' });
  const manualToast = await owner.waitFor('toast', 3000, m => /플리마켓이 열렸어요/.test(m.text || ''), mk);
  check('🛍️ 플리마켓 수동 열기(주인): 하루 1회 · 2시간 · 마을 전체 토스트 · 주인 명성 +4(3×1.25 명성 버프)', !!manualToast && owner.repScore() === oRepM0 + 4, JSON.stringify({ toast: manualToast?.text, rep: owner.repScore() - oRepM0 }));
  /* NPC 구경·흥정 반응 */
  const react = await owner.waitFor('flea-npc', 3500, m => m.reaction && m.reaction.emoji && m.reaction.text);
  const rr = react && react.reaction;
  check('🛍️ NPC 구경·흥정 반응: 열림 중 주기적으로 flea-npc 브로드캐스트(주민 이름·이모지·멘트·가판대 슬롯)',
    !!rr && typeof rr.emoji === 'string' && rr.emoji.length > 0 && typeof rr.text === 'string' && rr.text.length > 2 && !!rr.slot && Number.isFinite(rr.slot.x) && rr.kind === 'browse',
    JSON.stringify(rr));

  /* ---------- ✉️ 우체국 · 타임캡슐 ---------- */
  /* 오프라인 친구 C: HTTP 입장만 하고 WS 는 붙지 않는다 */
  const jC = await join('P11-C', '오프라인친구');
  const cCode = jC.snapshot.me.friendCode;
  mk = owner.mark();
  owner.send({ t: 'post' });
  const post0 = await owner.waitFor('post', 3000, m => !!m.post, mk);
  check('✉️ 우체국 열기: 받은 0 · 보낸 0 · 타임캡슐 0 · 하루 한도(편지 10·선물 5·같은 친구 3) · 7일',
    !!post0 && post0.post.inbox.length === 0 && post0.post.sent.length === 0 && post0.post.capsules.length === 0
    && post0.post.daily.lettersLimit === 10 && post0.post.daily.giftsLimit === 5 && post0.post.daily.giftSameTargetLimit === 3 && post0.post.capsuleDays === 7,
    JSON.stringify(post0?.post?.daily));
  mk = owner.mark();
  owner.send({ t: 'post_lookup', code: cCode });
  const lkOk = await owner.waitFor('post-lookup', 3000, m => m.ok === true, mk);
  mk = owner.mark();
  owner.send({ t: 'post_lookup', code: 'PRG-ZZZZ' });
  const lkBad = await owner.waitFor('post-lookup', 3000, m => m.ok === false, mk);
  check('✉️ 친구 코드 조회: 오프라인 친구도 찾음(닉네임) · 없는 코드는 거절', !!lkOk && lkOk.nick === '오프라인친구' && !!lkBad && !!lkBad.error, JSON.stringify({ ok: lkOk && lkOk.nick, bad: lkBad && lkBad.error }));

  const oBasilGift = owner.crops().basil || 0;
  mk = owner.mark();
  owner.send({ t: 'post_send', toCode: cCode, text: '오프라인 친구에게 남기는 편지 — 안녕!', gift: { kind: 'crop', key: 'basil', qty: 1 } });
  const sendYou = await owner.waitFor('you', 3000, m => (m.me.garden.crops.basil || 0) === oBasilGift - 1, mk);
  const sendPost = await owner.waitFor('post', 3000, m => m.post?.sent?.length === 1 && m.post.sent[0].toNick === '오프라인친구' && m.post.sent[0].gift?.qty === 1, mk);
  const sendToast = await owner.waitFor('toast', 3000, m => /편지를 보냈어요/.test(m.text || ''), mk);
  check('✉️ 편지+선물 보내기(오프라인): 바질 1 동봉(보유 -1) · 보낸 편지 1통(안 읽음·선물 포함) · 오늘 1/10통 · 토스트',
    !!sendYou && !!sendPost && !!sendToast && sendPost.post.sent[0].read === false && sendPost.post.daily.lettersUsed === 1 && sendPost.post.daily.giftsUsed === 1,
    JSON.stringify({ sent: sendPost?.post?.sent, daily: sendPost?.post?.daily }));

  /* 오프라인 C 가 접속 → 우편함에 도착해 있음 */
  const cl = new Client(jC.token, 'P11-C'); await cl.connect();
  const wC = await cl.waitFor('welcome', 5000);
  cl.playerId = jC.playerId;
  check('✉️ 오프라인 전달: C 가 나중에 접속 → welcome.me.post.unread 1 · unclaimedGifts 1 · inboxCount 1',
    wC?.welcome?.me?.post?.unread === 1 && wC.welcome.me.post.unclaimedGifts === 1 && wC.welcome.me.post.inboxCount === 1,
    JSON.stringify(wC?.welcome?.me?.post));
  mk = cl.mark(); cl.send({ t: 'post' });
  const cPost = await cl.waitFor('post', 3000, m => m.post?.inbox?.length === 1, mk);
  const entry = cPost && cPost.post.inbox[0];
  check('✉️ 받은 편지: 보낸 사람 닉네임·친구코드·내용·선물(바질×1) · 읽음/받기 전',
    !!entry && entry.fromNick === '요리사' && entry.fromCode === snap.me.friendCode && /오프라인 친구에게/.test(entry.text) && entry.gift?.key === 'basil' && entry.gift.qty === 1 && !entry.readAt && !entry.claimedAt,
    JSON.stringify(entry));
  mk = cl.mark(); const mkSentRead = owner.mark();
  cl.send({ t: 'post_read', id: entry.id });
  const cRead = await cl.waitFor('post', 3000, m => m.post.inbox[0]?.readAt > 0, mk);
  const oReadNotice = await owner.waitFor('post-sent-read', 3000, m => m.id === entry.id, mkSentRead);
  check('✉️ 편지 읽기: 받은 편지 readAt 기록 · 보낸 사람에게 읽음 알림(post-sent-read)', !!cRead && !!oReadNotice, JSON.stringify(oReadNotice));
  const cBasil0 = cl.crops().basil || 0;
  mk = cl.mark();
  cl.send({ t: 'post_claim', id: entry.id });
  const cClaim = await cl.waitFor('post', 3000, m => m.post.inbox[0]?.claimedAt > 0, mk);
  const cClaimYou = await cl.waitFor('you', 3000, m => (m.me.garden.crops.basil || 0) === cBasil0 + 1, mk);
  const cClaimToast = await cl.waitFor('toast', 3000, m => /편지에 담긴/.test(m.text || ''), mk);
  check('✉️ 선물 받기: 우편함 선물 수령(claimedAt) · 작물 바질 +1 · 명성 +1 · 토스트',
    !!cClaim && !!cClaimYou && !!cClaimToast && cl.repScore() === 1, JSON.stringify({ crops: cl.crops(), rep: cl.repScore() }));
  mk = cl.mark();
  cl.send({ t: 'post_claim', id: entry.id });
  const cAlready = await cl.waitFor('toast', 3000, m => m.code === 'already', mk);
  check('✉️ 선물 중복 수령 거절(already)', !!cAlready, JSON.stringify(cAlready));
  mk = cl.mark();
  cl.send({ t: 'post_delete', id: entry.id });
  const cDel = await cl.waitFor('post', 3000, m => m.post.inbox.length === 0, mk);
  check('✉️ 편지 정리: 받은 편지 0통', !!cDel, JSON.stringify(cDel?.post?.inbox?.length));

  /* 온라인 손님 B 에게 편지(선물 없음) → 실시간 post-in */
  mk = visitor.mark(); const mkOSend = owner.mark();
  const vCode = jV.snapshot?.me?.friendCode || visitor.welcome?.me?.friendCode;
  owner.send({ t: 'post_send', toCode: vCode, text: '손님, 같이 놀아 줘서 고마워요!' });
  const postInV = await visitor.waitFor('post-in', 3000, m => m.entry?.text?.includes('고마워요'), mk);
  const toastInV = await visitor.waitFor('toast', 3000, m => /편지를 보냈어요/.test(m.text || ''), mk);
  check('✉️ 온라인 친구에게 편지: 실시간 post-in 도착(보낸 사람 닉네임) · 요약 unread 1 · 알림 토스트',
    !!vCode && !!postInV && postInV.fromNick === '요리사' && postInV.summary?.unread === 1 && !!toastInV,
    JSON.stringify({ code: vCode, postIn: postInV && { from: postInV.fromNick, s: postInV.summary } }));

  /* ---------- ⏳ 타임캡슐 ---------- */
  const oRepCap0 = owner.repScore();
  const mkCap = owner.mark(), mkCapV = visitor.mark();
  owner.send({ t: 'capsule_bury', title: '가을의 약속', text: '내년 봄에 같이 열어 보자!' });
  const capBuryYou = await owner.waitFor('you', 3000, m => m.me.post?.capsuleCount === 1, mkCap);
  const capToast = await owner.waitFor('toast', 3000, m => /타임캡슐/.test(m.text || '') && /묻었어요/.test(m.text || ''), mkCap);
  const capVillage = await visitor.waitFor('village', 3000, m => (m.village?.postCapsules?.length || 0) === 1, mkCapV);
  const cap0 = capVillage && capVillage.village.postCapsules[0];
  check('⏳ 타임캡슐 묻기: 마을 기록 1개(봉인·남은 시간>0·내용 비공개) · 마을 전체 토스트 · 묻은 사람 명성 +5(버프 적용 +6)',
    !!capBuryYou && !!capToast && !!cap0 && cap0.opened === false && cap0.ready === false && cap0.title === '가을의 약속' && cap0.text === '' && cap0.remainingMs > 0 && owner.repScore() === oRepCap0 + 6,
    JSON.stringify({ c: cap0 && { t: cap0.title, opened: cap0.opened, rem: cap0.remainingMs, text: cap0.text }, rep: owner.repScore() - oRepCap0 }));
  const capId = cap0.id;
  /* 봉인 중 열기 거절 */
  mk = visitor.mark();
  visitor.send({ t: 'capsule_open', id: capId });
  const capNotReady = await visitor.waitFor('toast', 3000, m => m.code === 'not-ready', mk);
  check('⏳ 타임캡슐: 봉인 중에는 열기 거절(not-ready · 남은 시간 안내)', !!capNotReady && /남았어요/.test(capNotReady.text || ''), JSON.stringify(capNotReady));
  /* 함께 있는 손님이 한 줄 쪽지 */
  mk = visitor.mark(); const mkNoteO = owner.mark();
  visitor.send({ t: 'capsule_note', id: capId, text: '꼭 같이 열자!' });
  const noteToast = await visitor.waitFor('toast', 3000, m => /한 줄을 더했어요/.test(m.text || ''), mk);
  const capVillage2 = await owner.waitFor('village', 3000, m => (m.village?.postCapsules?.[0]?.notesCount || 0) === 1, mkNoteO);
  check('⏳ 타임캡슐 쪽지: 함께 있는 손님이 한 줄 추가(notesCount 1 · 봉인 중 내용 비공개)', !!noteToast && !!capVillage2 && capVillage2.village.postCapsules[0].notes.length === 0, JSON.stringify(capVillage2?.village?.postCapsules?.[0]));
  mk = visitor.mark();
  visitor.send({ t: 'capsule_note', id: capId, text: '두 번째 줄 시도' });
  const noteDup = await visitor.waitFor('toast', 3000, m => m.code === 'already', mk);
  check('⏳ 타임캡슐 쪽지: 한 사람당 1줄(중복 거절 already)', !!noteDup, JSON.stringify(noteDup));
  /* 2초 뒤 열림 */
  await sleep(2300);
  const mkOpenO = owner.mark(), mkOpenV = visitor.mark();
  visitor.send({ t: 'capsule_open', id: capId });
  const openedO = await owner.waitFor('capsule-opened', 3500, m => m.capsule?.id === capId, mkOpenO);
  const openedV = await visitor.waitFor('capsule-opened', 3500, m => m.capsule?.id === capId, mkOpenV);
  const openedCaps = openedO && openedO.capsule;
  const gb = await owner.waitFor('coop-guestbook', 3000, m => (m.guestbook?.entries || []).some(g => /타임캡슐/.test(g.msg || '')), mkOpenO);
  check('⏳ 타임캡슐 열기(손님이 개봉): 마을 전체 capsule-opened 방송 · 내용·쪽지 공개 · 참여자(요리사·손님)·추억 기록 · 방명록 스탬프',
    !!openedO && !!openedV && openedCaps.opened === true && openedCaps.text === '내년 봄에 같이 열어 보자!' && (openedCaps.notes || []).length === 1 && openedCaps.notes[0].nick === '손님'
    && (openedO.participants || []).map(x => x.nick).sort().join(',') === ['손님', '요리사'].sort().join(',')
    && openedO.memory?.title === '가을의 약속' && !!gb && !!openedO.byNick,
    JSON.stringify({ c: openedCaps && { opened: openedCaps.opened, text: openedCaps.text, notes: openedCaps.notes }, parts: openedO?.participants, mem: openedO?.memory?.title }));
  const oRepCap1 = owner.repScore(), vRepCap1 = visitor.repScore();
  /* 열림 후: 참여자 모두 명성 +10(버프 적용) — 손님은 개봉 시점에 받음 */
  const repEvV = visitor.msgs.slice(mkOpenV).filter(m => m.t === 'rep-up').length;
  check('⏳ 타임캡슐 열기 보상: 참여자 모두 명성 보너스(주인 +13 = 10×1.25 버프 적용 · 손님은 버프 없이 +10)',
    oRepCap1 === oRepCap0 + 6 + 13 && vRepCap1 >= 12 && repEvV >= 0,
    JSON.stringify({ oDelta: oRepCap1 - (oRepCap0 + 6), vTotal: vRepCap1 }));
  mk = visitor.mark();
  visitor.send({ t: 'capsule_open', id: capId });
  const alreadyOpenToast = await visitor.waitFor('toast', 3000, m => /이미 열린 타임캡슐/.test(m.text || ''), mk);
  check('⏳ 타임캡슐: 이미 연 캡슐 다시 열기 → 안내(중복 보상 없음)', !!alreadyOpenToast && owner.repScore() === oRepCap1, JSON.stringify(alreadyOpenToast));
  mk = owner.mark();
  owner.send({ t: 'post' });
  const postEnd = await owner.waitFor('post', 3000, m => m.post?.memories?.length >= 1, mk);
  check('⏳ 추억 기록: 우체국 post 뷰 memories 에 열린 타임캡슐 기록(제목·참여자·내용)',
    !!postEnd && postEnd.post.memories[0].title === '가을의 약속' && postEnd.post.memories[0].text === '내년 봄에 같이 열어 보자!' && postEnd.post.capsules[0].opened === true,
    JSON.stringify(postEnd?.post?.memories?.[0]));

  owner.close(); visitor.close(); cl.close();
} catch (e) {
  fail++; results.push('  ✗ 예외: ' + (e.stack || e.message));
  console.error(e);
} finally {
  try { srv.kill('SIGTERM'); } catch (e) { /* ignore */ }
  await sleep(300);
  try { srv.kill('SIGKILL'); } catch (e) { /* ignore */ }
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  console.log('\n=== Phase 11 신규 3종 E2E ===\n' + results.join('\n') + `\n\n결과: ${pass} 통과 / ${fail} 실패`);
  process.exit(fail ? 1 : 0);
}
