/* 포롱 온실 마을 — Phase 9 추가 기능 E2E 검증
   🧺 오늘의 시세 & 친구 가판대 · 🎆 마을회관 주말 축제 & 28초 불꽃놀이 · 🐾 따라다니는 펫 3종
   ① 순수 모듈(시세 결정성·KST 경계·주말 저녁 판정·가판대 규칙·펫 구매/장착) 단위 검증
   ② 실제 서버를 띄워 WebSocket 으로 마을 주인 + 친구 코드로 놀러 온 손님이 함께 플레이 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import {
  MARKET, MARKET_ITEMS, MARKET_BY_ID, dailyTrend, marketPrice, marketView, marketMeta, nextKstMidnight,
  ensureMarket, marketDailyView, marketSell, stallList, stallUnlist, stallBuy, stallView, inventoryOf
} from '../src/market.js';
import {
  FESTIVAL, festivalStatus, festivalStart, festivalMeta, freshFestivalState, isWeekendEvening, isWeekendDay, kstClock
} from '../src/festival.js';
import { PETS, PET_ORDER, petView, petsMeta, freshPetState, buyPet, equipPet, equippedPetOf } from '../src/pets.js';

const PORT = 4316;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'porong-p9x-'));
const TZ = (s) => new Date(s).getTime();

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail) {
  if (ok) { pass++; results.push(`  ✓ ${name}`); }
  else { fail++; results.push(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

/* ---------- ① 순수 모듈 단위 검증 ---------- */
function unitTests() {
  /* 🧺 오늘의 시세 */
  const t1 = TZ('2026-12-18T12:00:00+09:00');
  const tr1 = dailyTrend(t1);
  const tr1b = dailyTrend(t1 + 3600 * 1000);
  const tr2 = dailyTrend(TZ('2026-12-19T12:00:00+09:00'));
  check('시세: KST 날짜 시드 — 같은 날 결정적 · 날짜 바뀌면 새 시세', tr1.date === '2026-12-18' && JSON.stringify(tr1.boosted) === JSON.stringify(tr1b.boosted) && tr2.date === '2026-12-19' && JSON.stringify(tr1.boosted) !== JSON.stringify(tr2.boosted), JSON.stringify([tr1.boosted.map(b => b.id), tr2.boosted.map(b => b.id)]));
  check('시세: 오늘 오른 품목 2~3개', tr1.count >= 2 && tr1.count <= 3 && tr1.boosted.length === tr1.count, String(tr1.count));
  check('시세: 상승 배율 ×1.5~×2.0 (0.05 단위) · 가격=반올림(기본×배율)', tr1.boosted.every(b => b.mult >= 1.5 && b.mult <= 2.0 && Math.abs(b.mult * 20 - Math.round(b.mult * 20)) < 1e-6 && b.price === Math.round(b.base * b.mult)), JSON.stringify(tr1.boosted));
  check('시세: 오늘의 대박 품목 최소 하나 ×1.75 이상 · 카테고리(작물·물고기·선물) 중복 없음', tr1.boosted.some(b => b.mult >= 1.75) && new Set(tr1.boosted.map(b => b.kind)).size === tr1.boosted.length, JSON.stringify(tr1.boosted));
  check('시세: KST 자정 리셋 시각 = 다음 날 00:00 KST', nextKstMidnight(t1) === TZ('2026-12-19T00:00:00+09:00') && dailyTrend(TZ('2026-12-18T23:59:59+09:00')).date === '2026-12-18' && dailyTrend(TZ('2026-12-19T00:00:00+09:00')).date === '2026-12-19', String(nextKstMidnight(t1)));
  const mv = marketView(t1);
  check('시세: 카탈로그 40종+ (작물 28 · 물고기 28 · 선물 10) · 오늘 가격 일관', MARKET_ITEMS.length === 66 && mv.items.length === 66 && mv.items.every(i => i.price === Math.round(i.base * i.mult)), String(MARKET_ITEMS.length));
  const b0 = tr1.boosted[0];
  const pr = marketPrice(b0.kind, b0.key, t1);
  const normal = mv.items.find(i => !i.boosted);
  const prN = marketPrice(normal.kind, normal.key, t1);
  check('시세: 상승 품목 가격 ×배율 · 비상승 품목 기본가 · 없는 품목 null', pr.price === Math.round(pr.base * pr.mult) && pr.boosted === true && prN.mult === 1 && prN.price === prN.base && prN.boosted === false && marketPrice('crop', 'nope', t1) === null, JSON.stringify({ pr, prN }));
  const meta = marketMeta();
  check('시세 메타: 카탈로그·한도·가판대 좌표', meta.site.x === 32 && meta.site.y === 32 && meta.catalog.length === 66 && meta.config.stallDailyBuyLimit === 10 && meta.config.boostMin === 1.5 && meta.config.boostMax === 2.0, JSON.stringify(meta.config));

  /* 🎆 주말 축제 */
  check('축제: 금요일 21시 KST = 주말 저녁 진행', isWeekendEvening(TZ('2026-12-18T21:00:00+09:00')) === true && isWeekendDay(TZ('2026-12-18T21:00:00+09:00')) === true, '');
  check('축제: 금 17:59 · 토 12:00 · 일 00:30 · 월 21:00 은 아님 · 토 18:00 · 일 23:59 는 맞음',
    !isWeekendEvening(TZ('2026-12-18T17:59:00+09:00')) && !isWeekendEvening(TZ('2026-12-19T12:00:00+09:00'))
    && !isWeekendEvening(TZ('2026-12-20T00:30:00+09:00')) && !isWeekendEvening(TZ('2026-12-21T21:00:00+09:00'))
    && isWeekendEvening(TZ('2026-12-19T18:00:00+09:00')) && isWeekendEvening(TZ('2026-12-20T23:59:00+09:00')), '');
  const clk = kstClock(TZ('2026-12-20T23:59:00+09:00'));
  check('축제: KST 요일·날짜 계산 (일요일 23:59)', clk.date === '2026-12-20' && clk.dow === 0 && clk.dayName === '일' && clk.mins === 1439, JSON.stringify(clk));
  const pFest = { id: 'p_f', nick: '축제', festival: freshFestivalState() };
  const monNight = TZ('2026-12-21T21:00:00+09:00');
  const fs0 = festivalStatus(pFest, monNight);
  check('축제: 평일 밤 자동 비활성 · 28초 47발 메타', fs0.active === false && fs0.auto === false && fs0.loopSec === 28 && fs0.shots === 47 && fs0.windowText.includes('18:00'), JSON.stringify(fs0));
  const fsAuto = festivalStatus({ id: 'p_f2', festival: freshFestivalState() }, TZ('2026-12-18T21:00:00+09:00'));
  check('축제: 금요일 밤 자동 활성 (manual=false · active=true)', fsAuto.active === true && fsAuto.auto === true && fsAuto.manual === false, JSON.stringify(fsAuto));
  const stStart = festivalStart(pFest, { id: 'p_f', nick: '축제' }, monNight);
  check('축제: 평일 밤 수동 시작 → manual 활성 · 지속 시간', stStart.ok === true && stStart.status.active === true && stStart.status.manual === true && stStart.status.remainingMs === FESTIVAL.manualMs && pFest.festival.shows === 1 && pFest.festival.startedByNick === '축제', JSON.stringify(stStart.status || stStart));
  const stCool = festivalStart(pFest, { id: 'p_f', nick: '축제' }, monNight + 1000);
  check('축제: 연속 수동 시작 → 거절(쿨다운/진행 중)', stCool.ok === false && (stCool.code === 'already' || stCool.code === 'cooldown'), JSON.stringify(stCool));
  const stAfter = festivalStatus(pFest, monNight + FESTIVAL.manualMs + 1000);
  check('축제: 수동 기간이 지나면 평일엔 비활성', stAfter.active === false && stAfter.manual === false && stAfter.manualUntil === 0, JSON.stringify(stAfter));
  const fm = festivalMeta();
  check('축제 메타: loopSec 28 · shots 47 · manualMs/cooldownMs', fm.loopSec === 28 && fm.shots === 47 && fm.manualMs === FESTIVAL.manualMs && fm.cooldownMs === FESTIVAL.cooldownMs && fm.lanternSprite === 'festival_lantern', JSON.stringify(fm));

  /* 🐾 펫 */
  const pPet = { id: 'p_pet', nick: '펫', coins: 480, pets: freshPetState() };
  const pv0 = petView(pPet);
  check('펫: 3종(꽃 요정·아기 오리·아기 시바견) — 스프라이트·가격·미보유', pv0.pets.length === 3 && pv0.pets.map(p => p.id).join(',') === 'fairy,duck,shiba' && pv0.pets.every(p => p.sprite.startsWith('pet_') && p.price > 0 && !p.owned) && pv0.equipped === null && PET_ORDER.length === 3, JSON.stringify(pv0.pets.map(p => [p.id, p.sprite, p.price])));
  const b1 = buyPet(pPet, 'fairy');
  check('펫: 꽃 요정 입양 — 코인 차감 · 자동 장착', b1.ok === true && pPet.coins === 480 - PETS.fairy.price && b1.autoEquipped === true && pPet.pets.owned.includes('fairy') && pPet.pets.equipped === 'fairy' && equippedPetOf(pPet) === 'fairy', JSON.stringify(pPet.pets));
  check('펫: 중복 입양 거절', buyPet(pPet, 'fairy').code === 'owned', '');
  check('펫: 미보유 펫 장착 거절', equipPet(pPet, 'duck').code === 'not-owned', '');
  const eq0 = equipPet(pPet, null);
  check('펫: 해제(equip null) → equipped null', eq0.ok === true && eq0.equipped === null && pPet.pets.equipped === null && equippedPetOf(pPet) === null, JSON.stringify(eq0));
  const eq1 = equipPet(pPet, 'fairy');
  check('펫: 보유 펫 다시 장착', eq1.ok === true && eq1.equipped === 'fairy' && equippedPetOf(pPet) === 'fairy', '');
  const pPoor = { id: 'p_poor', nick: '가난', coins: 100, pets: freshPetState() };
  check('펫: 코인 부족 거절', buyPet(pPoor, 'fairy').code === 'no-coins' && pPoor.coins === 100 && pPoor.pets.owned.length === 0, '');
  check('펫: 알 수 없는 펫 거절 · 메타 3종', buyPet(pPet, 'dragon').code === 'bad-pet' && petsMeta().pets.length === 3 && petsMeta().order.join(',') === 'fairy,duck,shiba', '');

  /* 🧺 가판대 단위 규칙 — 오늘 오른 품목(시세 ×배율)으로 거래되는지 */
  const now = TZ('2026-12-18T12:00:00+09:00');
  const trend = dailyTrend(now);
  const boost = trend.boosted.find(b => b.kind === 'crop') || trend.boosted[0];
  const mkOwner = () => ({
    id: 'p_own', nick: '가판주인', coins: 100, market: null,
    garden: { level: 1, preset: 'sun', plots: new Array(6).fill(null), crops: {}, discovered: [], breedCount: 0 },
    fishing: { rod: 0, cast: null, bag: {}, caught: {} }, gifts: {}
  });
  const mkBuyer = (coins) => ({
    id: 'p_buy', nick: '손님', coins, market: null,
    garden: { level: 1, preset: 'sun', plots: new Array(6).fill(null), crops: {}, discovered: [], breedCount: 0 },
    fishing: { rod: 0, cast: null, bag: {}, caught: {} }, gifts: {}
  });
  const give = (p, kind, key, n) => {
    if (kind === 'crop') p.garden.crops[key] = (p.garden.crops[key] || 0) + n;
    else if (kind === 'fish') { p.fishing.bag[key] = p.fishing.bag[key] || { count: 0, bestSize: 0 }; p.fishing.bag[key].count += n; }
    else if (kind === 'gift') { p.gifts[key] = (p.gifts[key] || 0) + n; }
  };

  const own = mkOwner();
  give(own, boost.kind, boost.key, 12);
  check('가판대: 수량 0/초과 거절 · 없는 품목 거절', stallList(own, boost.kind, boost.key, 0, now).code === 'bad-qty' && stallList(own, boost.kind, boost.key, 11, now).code === 'bad-qty' && stallList(own, 'crop', 'nope', 1, now).code === 'bad-item', '');
  const l1 = stallList(own, boost.kind, boost.key, 2, now);
  check('가판대: 진열 = 인벤토리에서 맡김(에스크로 · 보유 10) · 오늘 시세 단가', l1.ok === true && inventoryOf(own, boost.kind, boost.key) === 10 && stallView(own, now).listings.length === 1 && stallView(own, now).listings[0].unit === Math.round(boost.base * boost.mult) && stallView(own, now).listings[0].boosted === true, JSON.stringify(stallView(own, now).listings));
  check('가판대: 보유보다 많이 올리기 거절', stallList(own, boost.kind, boost.key, 5, now).ok === true && inventoryOf(own, boost.kind, boost.key) === 5 && stallList(own, boost.kind, boost.key, 6, now).code === 'no-item', '');
  const buyer = mkBuyer(1000);
  check('가판대: 주인 자가 구매 거절', stallBuy(own, own, l1.id, 1, now).code === 'own-stall', '');
  check('가판대: 없는 진열/과다 수량 거절', stallBuy(own, buyer, 'sl_nope', 1, now).code === 'no-listing' && stallBuy(own, buyer, l1.id, 3, now).code === 'short', '');
  const poorBuyer = mkBuyer(1);
  check('가판대: 손님 코인 부족 거절', stallBuy(own, poorBuyer, l1.id, 1, now).code === 'no-coins' && poorBuyer.coins === 1, '');
  const coinsO0 = own.coins, coinsB0 = buyer.coins;
  const buy1 = stallBuy(own, buyer, l1.id, 1, now);
  const unit = Math.round(boost.base * boost.mult);
  check('가판대: 손님이 오늘 시세(×배율)로 구매 — 손님 코인 차감 · 물건 획득 · 주인 입금 · 수량/판매기록', buy1.ok === true && buy1.total === unit && buyer.coins === coinsB0 - unit && own.coins === coinsO0 + unit && inventoryOf(buyer, boost.kind, boost.key) === 1 && stallView(own, now).listings[0].qty === 1 && stallView(own, now).incomeTotal === unit && stallView(own, now).soldLog[0].buyerNick === '손님' && stallView(own, now).soldLog[0].total === unit, JSON.stringify(buy1));
  const un = stallUnlist(own, l1.id, now);
  check('가판대: 내리기 → 남은 수량 인벤토리 반환 · 나머지 진열 유지', un.ok === true && inventoryOf(own, boost.kind, boost.key) === 6 && stallView(own, now).listings.length === 1 && stallView(own, now).listings[0].qty === 5, JSON.stringify({ un, listings: stallView(own, now).listings }));

  /* 시세 직접 판매 · 하루 한도 (기본 20개) */
  const seller = mkBuyer(0);
  give(seller, 'crop', 'basil', 30);
  const s1 = marketSell(seller, 'crop', 'basil', 1, now);
  const bPrice = marketPrice('crop', 'basil', now).price;
  check('시세 판매: 바질 1개 → 시세 코인 · 일일 사용 1', s1.ok === true && s1.coins === bPrice && seller.coins === bPrice && marketDailyView(seller, now).sellUsed === 1, JSON.stringify(s1));
  const sOver = marketSell(seller, 'crop', 'basil', 20, now);
  check('시세 판매: 남은 한도(19개) 초과 거절', sOver.code === 'sell-limit' && marketDailyView(seller, now).sellUsed === 1, JSON.stringify(sOver));
  const sAll = marketSell(seller, 'crop', 'basil', 19, now);
  check('시세 판매: 남은 한도 모두 판매 → 20/20', sAll.ok === true && marketDailyView(seller, now).sellUsed === 20 && inventoryOf(seller, 'crop', 'basil') === 10, JSON.stringify(marketDailyView(seller, now)));
  check('시세 판매: 한도 소진 뒤 거절', marketSell(seller, 'crop', 'basil', 1, now).code === 'sell-limit', '');
  check('시세 판매: 다음 날(KST 자정) 한도 초기화', marketDailyView(seller, TZ('2026-12-19T00:00:01+09:00')).sellUsed === 0 && marketSell(seller, 'crop', 'basil', 1, TZ('2026-12-19T00:00:01+09:00')).ok === true, '');

  /* 가판대 한도: 활성 5 · 하루 등록 5 · 손님 하루 구매 10 */
  const own2 = mkOwner();
  give(own2, 'crop', 'basil', 30);
  const listed = [];
  for (let i = 0; i < 5; i++) listed.push(stallList(own2, 'crop', 'basil', 1, now));
  const l6 = stallList(own2, 'crop', 'basil', 1, now);
  check('가판대: 한 번에 최대 5개 진열 · 6번째 거절(active-limit/list-limit)', listed.every(x => x.ok) && ['active-limit', 'list-limit'].includes(l6.code) && stallView(own2, now).listings.length === 5, JSON.stringify(l6));
  stallUnlist(own2, listed[0].id, now);
  const lAfter = stallList(own2, 'crop', 'basil', 1, now);
  check('가판대: 하루 등록 5회 소진 뒤 거절(list-limit)', lAfter.code === 'list-limit', JSON.stringify(lAfter));
  const own3 = mkOwner();
  give(own3, 'crop', 'basil', 20);
  const bigList = stallList(own3, 'crop', 'basil', 10, now);
  const buyer3 = mkBuyer(5000);
  const b10 = stallBuy(own3, buyer3, bigList.id, 10, now);
  const b11 = stallList(own3, 'crop', 'basil', 1, now);
  const b11res = b11.ok ? stallBuy(own3, buyer3, b11.id, 1, now) : b11;
  check('가판대: 손님 하루 구매 10개 소진 뒤 거절(buy-limit)', b10.ok === true && b11res.code === 'buy-limit' && buyer3.market.buy.count === 10, JSON.stringify(b11res));
  check('가판대: 다음 날 구매 한도 초기화', stallBuy(own3, buyer3, b11.id, 1, now + 86400 * 1000).ok === true, '');
}

/* ---------- 서버 실행 + WS 클라이언트 ---------- */
function startServer() {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env, PORT: String(PORT), DATA_DIR, JOB_BUFFS: '0',
      NPC_TEST_HOOKS: '1', NPC_PROACTIVE_SEC: '99999', NPC_APPROACH_SEC: '99999', NPC_FIRST_APPROACH_SEC: '99999',
      FESTIVAL_MANUAL_SEC: '2', FESTIVAL_COOLDOWN_SEC: '3',
      MARKET_SELL_DAILY_LIMIT: '4', STALL_LIST_DAILY_LIMIT: '6', STALL_MAX_ACTIVE: '5', STALL_BUY_DAILY_LIMIT: '3', STALL_MAX_QTY: '5'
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
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return await r.json(); } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error('health timeout');
}
class Client {
  constructor(token, room) { this.token = token; this.room = room; this.msgs = []; this.waiters = []; }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${this.token}&room=${this.room}`);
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
  waitFor(type, timeout = 5000, pred, from = 0) {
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

const runServerTests = async (server) => {
  let owner = null, visitor = null;
  try {
    await waitHealth();
    const meta = await (await fetch(`${BASE}/api/meta`)).json();
    check('API: /api/meta — market(66종·한도 env 반영) · festival(28초·47발) · pets(3종)',
      meta.market && meta.market.catalog.length === 66 && meta.market.config.sellDailyLimit === 4 && meta.market.config.stallDailyListLimit === 6 && meta.market.config.stallDailyBuyLimit === 3 && meta.market.config.stallMaxQty === 5
      && meta.festival && meta.festival.loopSec === 28 && meta.festival.shots === 47
      && meta.pets && meta.pets.pets.length === 3 && meta.pets.pets.every(p => p.sprite && p.price > 0),
      JSON.stringify({ m: meta.market?.config, f: meta.festival, p: meta.pets?.order }));

    /* ---------- 마을 주인 입장 ---------- */
    const jO = await (await fetch(`${BASE}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: 'P9X-A', nick: '가판주인', style: 'gardener' }) })).json();
    owner = new Client(jO.token, 'P9X-A'); await owner.connect();
    await owner.waitFor('welcome', 3000, null, 0);
    const snap = jO.snapshot;
    check('입장 스냅샷: 오늘의 시세 2~3종 · 전체 50종 가격 · 가판대/축제 · 펫/일일한도',
      snap.market && snap.market.boosted.length >= 2 && snap.market.items.length === 66
      && snap.village.stall && snap.village.stall.site.x === 32 && snap.village.stall.site.y === 32 && snap.village.stall.listings.length === 0
      && snap.village.festival && snap.village.festival.loopSec === 28 && snap.village.festival.shots === 47
      && snap.me.pets.pets.length === 3 && snap.me.pets.owned.length === 0
      && snap.me.marketDaily.sellLimit === 4 && snap.me.marketDaily.listLimit === 6 && snap.me.marketDaily.buyLimit === 3,
      JSON.stringify({ boosted: snap.market?.boosted?.length, stall: !!snap.village?.stall, fest: !!snap.village?.festival, md: snap.me?.marketDaily }));

    /* ---------- 🐾 펫: 입양 · 장착 · presence 동기화 ---------- */
    let mk = owner.mark();
    owner.send({ t: 'pet_buy', pet: 'fairy' });
    const youPet = await owner.waitFor('you', 3000, m => m.me.pets.owned.includes('fairy'), mk);
    const petsEv = await owner.waitFor('pets', 2000, m => m.pets && m.pets.equipped === 'fairy', mk);
    check('펫 입양(WS): 꽃 요정 — 코인 480→240 · 자동 장착 · pets 이벤트', youPet.me.coins === 480 - PETS.fairy.price && youPet.me.pets.equipped === 'fairy' && petsEv.pets.equipped === 'fairy' && petsEv.pets.owned.includes('fairy'), JSON.stringify({ coins: youPet.me.coins, pets: petsEv.pets.equipped }));
    mk = owner.mark();
    owner.send({ t: 'pet_buy', pet: 'fairy' });
    check('펫 입양 중복 → 거절 토스트', !!(await owner.waitFor('toast', 2000, m => m.code === 'owned', mk)));
    mk = owner.mark();
    owner.send({ t: 'pet_buy', pet: 'shiba' });
    const poorToast = await owner.waitFor('toast', 2000, m => m.code === 'no-coins', mk);
    check('펫 입양(WS): 코인 부족(240 < 420) → 거절 · 보유 유지', !!poorToast && owner.msgs.filter(m => m.t === 'you').pop().me.coins === 240, JSON.stringify(poorToast));
    mk = owner.mark();
    owner.send({ t: 'shop', action: 'coupon', arg: 'PORONGHOME' });
    const youCoupon = await owner.waitFor('you', 2500, m => m.me.coins === 440, mk);
    mk = owner.mark();
    owner.send({ t: 'pet_buy', pet: 'shiba' });
    const youPet2 = await owner.waitFor('you', 3000, m => m.me.pets.owned.includes('shiba'), mk);
    check('펫 입양(WS): 아기 시바견 — 코인 440→20 · 보유 2종 · 장착은 꽃 요정 유지', youCoupon.me.coins === 440 && youPet2.me.coins === 440 - PETS.shiba.price && youPet2.me.pets.owned.length === 2 && youPet2.me.pets.equipped === 'fairy', JSON.stringify(youPet2.me.pets));
    mk = owner.mark();
    owner.send({ t: 'pet_equip', pet: 'duck' });
    check('펫 미보유 장착 거절(not-owned)', !!(await owner.waitFor('toast', 2000, m => m.code === 'not-owned', mk)));
    mk = owner.mark();
    owner.send({ t: 'pet_equip', pet: 'fairy' });
    await owner.waitFor('you', 2000, m => m.me.pets.equipped === 'fairy', mk);
    mk = owner.mark();
    owner.send({ t: 'sync' });
    const syncW = await owner.waitFor('welcome', 2500, null, mk);
    check('펫 상태 저장·재동기화: sync welcome 에 장착 펫 유지', syncW.welcome.me.pets.equipped === 'fairy' && syncW.welcome.me.pets.owned.includes('fairy'), JSON.stringify(syncW.welcome.me.pets));

    /* ---------- 🎆 주말 축제: 수동 시작 · 쿨다운 · 만료 · 마을회관 소식 ---------- */
    mk = owner.mark();
    owner.send({ t: 'festival_state' });
    const f0 = await owner.waitFor('festival', 2000, null, mk);
    check('축제 상태 조회: 28초 47발 · 금·토·일 18:00~24:00 창 안내', f0.festival.loopSec === 28 && f0.festival.shots === 47 && f0.festival.windowText.includes('18:00') && f0.festival.weekend !== undefined, JSON.stringify(f0.festival));
    mk = owner.mark();
    owner.send({ t: 'festival_start' });
    const fStart = await owner.waitFor('festival', 3000, m => m.started === true, mk);
    check('축제 수동 시작(WS): manual 활성 · 시작한 사람 · 지속 2초(테스트 env)', fStart.festival.active === true && fStart.festival.manual === true && fStart.festival.startedBy === '가판주인' && fStart.festival.remainingMs > 0 && fStart.festival.remainingMs <= 2000, JSON.stringify(fStart.festival));
    const thMsg = await owner.waitFor('townhall', 2500, m => (m.townhall?.news || []).some(n => n.type === 'festival'), 0);
    check('축제 시작 → 마을회관 소식에 🎆 축제 기록', thMsg.townhall.news.some(n => n.type === 'festival' && n.text.includes('가판주인')), '');
    mk = owner.mark();
    owner.send({ t: 'festival_start' });
    const fDup = await owner.waitFor('toast', 2000, m => m.code === 'cooldown' || m.code === 'already', mk);
    check('축제 연속 시작 거절(진행 중/쿨다운)', !!fDup && ['cooldown', 'already'].includes(fDup.code), JSON.stringify(fDup));

    /* ---------- 🧺 시세 직접 판매 ---------- */
    const basilPrice = snap.market.items.find(i => i.kind === 'crop' && i.key === 'basil').price;
    const coins0 = owner.msgs.filter(m => m.t === 'you').pop().me.coins;   // 240 (or less if shiba bought)
    mk = owner.mark();
    owner.send({ t: 'market_sell', kind: 'crop', key: 'basil', qty: 1 });
    const youSell = await owner.waitFor('you', 3000, m => m.me.marketDaily.sellUsed === 1, mk);
    const mkMsg = await owner.waitFor('market', 2500, null, mk);
    check('시세 직접 판매(WS): 바질 1개 → 오늘 시세 코인 · marketDaily 1/4 · market 뷰 갱신',
      youSell.me.coins === coins0 + basilPrice && youSell.me.marketDaily.sellUsed === 1 && mkMsg.daily.sellUsed === 1 && mkMsg.market.items.length === 66,
      JSON.stringify({ coins: youSell.me.coins, before: coins0, price: basilPrice, daily: youSell.me.marketDaily }));
    mk = owner.mark();
    owner.send({ t: 'market_sell', kind: 'crop', key: 'basil', qty: 4 });
    const sLim = await owner.waitFor('toast', 2000, m => m.code === 'sell-limit', mk);
    check('시세 직접 판매: 하루 한도 초과 거절(남은 3개인데 4개)', !!sLim && sLim.text.includes('3개'), JSON.stringify(sLim));
    mk = owner.mark();
    owner.send({ t: 'market_sell', kind: 'crop', key: 'rainbowcrown', qty: 1 });
    const sNo = await owner.waitFor('toast', 2000, m => m.code === 'no-item', mk);
    check('시세 직접 판매: 미보유 품목 거절(no-item)', !!sNo, JSON.stringify(sNo));

    /* ---------- 🧺 친구 가판대: 진열 ---------- */
    mk = owner.mark();
    owner.send({ t: 'stall_list', kind: 'crop', key: 'strawberry', qty: 1 });
    const st1 = await owner.waitFor('stall', 3000, m => m.stall.listings.length === 1, mk);
    const youList = await owner.waitFor('you', 2000, m => (m.me.garden.crops.strawberry || 0) === 1, mk);
    check('가판대 진열(WS): 딸기 1개 에스크로(보유 2→1) · 오늘 시세 단가 · 등록 1/3', st1.stall.listings.length === 1 && st1.stall.listings[0].qty === 1 && youList.me.garden.crops.strawberry === 1 && st1.stall.listings[0].unit === snap.market.items.find(i => i.kind === 'crop' && i.key === 'strawberry').price && youList.me.marketDaily.listUsed === 1, JSON.stringify(st1.stall.listings));
    const lid1 = st1.stall.listings[0].id;
    mk = owner.mark();
    owner.send({ t: 'stall_buy', id: lid1, qty: 1 });
    const ownBuy = await owner.waitFor('toast', 2000, m => m.code === 'own-stall', mk);
    check('가판대: 주인 자가 구매 거절(own-stall)', !!ownBuy, JSON.stringify(ownBuy));
    mk = owner.mark();
    owner.send({ t: 'stall_list', kind: 'crop', key: 'basil', qty: 6 });
    const stMaxQty = await owner.waitFor('toast', 2000, m => m.code === 'bad-qty', mk);
    check('가판대: 한 번에 최대 수량(env 5) 초과(6개) 거절', !!stMaxQty, JSON.stringify(stMaxQty));

    /* ---------- 친구 코드로 놀러 온 손님 ---------- */
    const jV = await (await fetch(`${BASE}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: 'P9X-B', nick: '손님', style: 'traveler' }) })).json();
    visitor = new Client(jV.token, 'P9X-B'); await visitor.connect();
    await visitor.waitFor('welcome', 3000, null, 0);
    mk = visitor.mark();
    visitor.send({ t: 'visit_code', code: snap.me.friendCode });
    const place = await visitor.waitFor('place', 3000, null, mk);
    check('친구 코드 놀러가기: 그 마을 가판대·축제 뷰 수신', place.village?.stall?.listings?.length === 1 && place.village.stall.ownerNick === '가판주인' && !!place.village.festival, JSON.stringify(place.village?.stall));
    const presV = visitor.msgs.filter(m => m.t === 'presence').pop();
    const prO = presV && presV.presence.find(p => p.id === jO.playerId);
    check('🐾 presence: 손님이 본 주인 펫 = fairy (방문객에게도 동기화)', prO && prO.pet === 'fairy', JSON.stringify(prO));
    mk = visitor.mark();
    visitor.send({ t: 'stall_list', kind: 'crop', key: 'basil', qty: 1 });
    const vNotHome = await visitor.waitFor('toast', 2000, m => m.code === 'not-home', mk);
    check('놀러간 마을에서는 가판대 진열 거절(not-home)', !!vNotHome, '');
    mk = visitor.mark(); const mkO = owner.mark();
    visitor.send({ t: 'stall_buy', id: lid1, qty: 1 });
    const vYou = await visitor.waitFor('you', 3000, m => (m.me.garden.crops.strawberry || 0) === 3, mk);
    const vMk = await visitor.waitFor('market', 2500, null, mk);
    const vStall = await visitor.waitFor('stall', 2500, m => m.stall.listings.length === 0, mk);
    const oYou = await owner.waitFor('you', 3000, m => m.me.coins === coins0 + basilPrice + st1.stall.listings[0].unit, mkO);
    const oStall = await owner.waitFor('stall', 2500, m => m.stall.listings.length === 0, mkO);
    check('가판대 구매(WS): 손님 딸기 획득 · 오늘 시세 코인 차감 · 구매 1/3', vYou.me.garden.crops.strawberry === 3 && vYou.me.coins === 480 - st1.stall.listings[0].unit && vMk.daily.buyUsed === 1, JSON.stringify({ coins: vYou.me.coins, daily: vMk.daily }));
    check('가판대 판매(WS): 진열 소진 · 주인 코인 입금 · 판매 로그/누적 · 양쪽 가판대 갱신', vStall.stall.listings.length === 0 && oYou.me.coins === coins0 + basilPrice + st1.stall.listings[0].unit && oStall.stall.soldLog.length === 1 && oStall.stall.incomeTotal === st1.stall.listings[0].unit, JSON.stringify({ ownerCoins: oYou.me.coins, expected: coins0 + basilPrice + st1.stall.listings[0].unit, sold: oStall.stall.soldLog }));
    check('가판대: 주인에게 판매 알림 토스트 전달', owner.msgs.some(m => m.t === 'toast' && m.text.includes('가판대 판매')), '');

    /* 손님 구매 한도 (env 3개) — 주인이 딸기 1개만 남음 → 1개 더 사고(2/3) 나머지는 한도/수량 테스트 */
    mk = owner.mark();
    owner.send({ t: 'stall_list', kind: 'crop', key: 'strawberry', qty: 1 });
    const st2 = await owner.waitFor('stall', 3000, m => m.stall.listings.length === 1, mk);
    const lid2 = st2.stall.listings[0].id;
    mk = visitor.mark();
    visitor.send({ t: 'stall_buy', id: lid2, qty: 1 });
    const vYou2 = await visitor.waitFor('you', 3000, m => m.me.marketDaily.buyUsed === 2, mk);
    check('가판대 구매 2번째: 구매 2/3 · 손님 딸기 4개', vYou2.me.marketDaily.buyUsed === 2 && vYou2.me.garden.crops.strawberry === 4, JSON.stringify(vYou2.me.marketDaily));
    // 주인이 5개 한도만큼 딸기가 없으니 바질 2개(보유 1? 바질 2-1=1개 남았음 → 1개만) — 대신 시세 판매로 바질을 정리했으니 보유 바질 1개
    mk = owner.mark();
    owner.send({ t: 'stall_list', kind: 'crop', key: 'basil', qty: 1 });
    const st3 = await owner.waitFor('stall', 3000, m => m.stall.listings.length === 1, mk);
    const lid3 = st3.stall.listings[0].id;
    mk = visitor.mark();
    visitor.send({ t: 'stall_buy', id: lid3, qty: 1 });
    const vYou3 = await visitor.waitFor('you', 3000, m => m.me.marketDaily.buyUsed === 3, mk);
    check('가판대 구매 3번째: 구매 한도 3/3 도달', vYou3.me.marketDaily.buyUsed === 3 && vYou3.me.marketDaily.buyLimit === 3, JSON.stringify(vYou3.me.marketDaily));
    // 주인은 다시 바질? 보유 0 → 다른 품목: 온실 크롭 초기값? basil 소진; strawberry 소진; lavender 1개 보유
    mk = owner.mark();
    owner.send({ t: 'stall_list', kind: 'crop', key: 'lavender', qty: 1 });
    const st4 = await owner.waitFor('stall', 3000, m => m.stall.listings.length === 1, mk);
    const lid4 = st4.stall.listings[0].id;
    mk = visitor.mark();
    visitor.send({ t: 'stall_buy', id: lid4, qty: 1 });
    const vLim = await visitor.waitFor('toast', 2000, m => m.code === 'buy-limit', mk);
    check('가판대: 손님 하루 구매 한도 소진 뒤 거절(buy-limit)', !!vLim && vLim.text.includes('다 썼'), JSON.stringify(vLim));

    /* ---------- 주인 가판대 내리기 ---------- */
    mk = owner.mark();
    owner.send({ t: 'stall_unlist', id: lid4 });
    const un = await owner.waitFor('stall', 2500, m => m.stall.listings.length === 0, mk);
    const youUn = await owner.waitFor('you', 2500, m => (m.me.garden.crops.lavender || 0) === 1, mk);
    check('가판대 내리기(WS): 진열 0 · 라벤더 1개 반환', un.stall.listings.length === 0 && youUn.me.garden.crops.lavender === 1, JSON.stringify(youUn.me.garden.crops));

    /* ---------- 손님이 축제 시작 시도 → 주인만 가능 ---------- */
    mk = visitor.mark();
    visitor.send({ t: 'festival_start' });
    const vFestDeny = await visitor.waitFor('toast', 2000, m => m.code === 'not-owner', mk);
    check('축제 시작은 마을 주인만 가능(놀러온 손님 not-owner)', !!vFestDeny, JSON.stringify(vFestDeny));

    /* ---------- 수동 축제 만료(2초) + 쿨다운(3초) 뒤 재시작 ---------- */
    await sleep(2300);
    mk = owner.mark();
    owner.send({ t: 'festival_state' });
    const fExp = await owner.waitFor('festival', 2000, null, mk);
    check('축제 수동 2초 지나면 manual=false 로 만료(자동 주말 여부는 별도)', fExp.festival.manual === false && fExp.festival.manualUntil === 0, JSON.stringify(fExp.festival));
    await sleep(1000);
    mk = owner.mark();
    owner.send({ t: 'festival_start' });
    const fRe = await owner.waitFor('festival', 3000, m => m.started === true, mk);
    check('축제 쿨다운(3초)이 지나면 다시 시작 가능 · shows 2회', fRe.festival.manual === true && fRe.festival.shows === 2, JSON.stringify(fRe.festival));
    const vfRe = await visitor.waitFor('festival', 2500, m => m.started === true && m.ownerId === jO.playerId, 0);
    check('놀러온 손님에게도 다시 시작 브로드캐스트', !!vfRe, '');

    /* ---------- 방 정리 ---------- */
    await fetch(`${BASE}/api/leave`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: 'P9X-A', token: jO.token }) });
    await fetch(`${BASE}/api/leave`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: 'P9X-B', token: jV.token }) });
    await sleep(300);
    const rA = await (await fetch(`${BASE}/api/room/P9X-A`)).json();
    const rB = await (await fetch(`${BASE}/api/room/P9X-B`)).json();
    check('테스트 방 정리: P9X-A · P9X-B players []', Array.isArray(rA.players) && rA.players.length === 0 && Array.isArray(rB.players) && rB.players.length === 0, JSON.stringify({ a: rA.players?.length, b: rB.players?.length }));
    /* 손님 구매 한도 소진을 위해 세 번째 구매(바질)를 마친 뒤의 잔여 상태 확인 */
  } finally {
    if (owner) owner.close();
    if (visitor) visitor.close();
  }
};

const main = async () => {
  console.log('=== 포롱 온실 마을 Phase 9 추가 기능 E2E (시세·가판대 · 주말 축제 · 펫) ===');
  unitTests();
  const server = startServer();
  try {
    await runServerTests(server);
  } catch (e) {
    console.error('[e2e_phase9_extra] ERROR', e);
    fail++;
    results.push('  ✗ 예외: ' + (e && e.message));
  } finally {
    server.kill('SIGTERM');
    await sleep(400);
  }
  for (const line of results) console.log(line);
  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  process.exit(fail ? 1 : 0);
};
main();
