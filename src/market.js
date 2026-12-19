/* 포롱 온실 마을 — 🧺 오늘의 시세 & 친구 가판대 (Phase 9)
   - 오늘의 시세: KST 날짜를 시드로 매일 2~3개 품목(작물·물고기·선물)이 ×1.5~×2.0 상승 (KST 자정에 새로 뽑힘)
   - 상점 대신 시세로 바로 팔기(market_sell) — 하루 판매 한도 있음
   - 친구 가판대(stall.png · 광장 남동쪽 모서리): 주인이 물건을 맡겨 진열(에스크로) → 친구 코드로 놀러 온 손님이 오늘 시세로 구매
   - 서버 권위 검증: 오늘 시세로만 거래 · 코인/보유량 확인 · 하루 등록/구매/판매 한도 · 내 가판대는 자가 구매 불가(코인 세탁 방지) */
import crypto from 'node:crypto';
import { kstDate } from './dates.js';
import { FISH_SPECIES, FISH_BY_ID, ensureFishing } from './fishing.js';
import { ITEM_ORDER, ITEM_INFO, greenhouseOf, addCrop } from './greenhouse.js';
import { ALL_GIFT_ITEMS } from './npc.js';
import { V3_LOTS } from './terrain.js';
import { saleCoins } from './job_buffs.js';

const numEnv = (key, def, min, max) => {
  const n = Number(process.env[key]);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
};

export const MARKET = {
  boostMin: 1.5,
  boostMax: 2.0,
  boostStep: 0.05,
  boostCountMin: 2,
  boostCountMax: 3,
  sellDailyLimit: Math.round(numEnv('MARKET_SELL_DAILY_LIMIT', 20, 1, 999)),
  stallDailyListLimit: Math.round(numEnv('STALL_LIST_DAILY_LIMIT', 5, 1, 99)),
  stallMaxActive: Math.round(numEnv('STALL_MAX_ACTIVE', 5, 1, 20)),
  stallDailyBuyLimit: Math.round(numEnv('STALL_BUY_DAILY_LIMIT', 10, 1, 999)),
  stallMaxQty: Math.round(numEnv('STALL_MAX_QTY', 10, 1, 99)),
  stallSite: { ...V3_LOTS.flea.owner }   // 🛍️ 플리마켓 광장(남서 구역) 안의 가판대 자리
};

export const MARKET_KIND_KO = { crop: '작물', fish: '물고기', gift: '선물' };

/* ---------- 기본 시세표 ---------- */
const CROP_BASE = {
  basil: 36, strawberry: 56, lavender: 92, goldapple: 160,
  dewberry: 150, moonlav: 150, sunsetbloom: 150, starmint: 150,
  goldberry: 280, glasslav: 300, rubyberry: 320, rainbowcrown: 520,
  /* 확장 16종 — 희귀도별 판매가 (R 170~200 · SR 330~420 · UR 680~800) */
  forestbasil: 170, violetlav: 180, silverapple: 200, moonberry: 190,
  forestberry: 340, silverlav: 360, dewmint: 330, sunsetberry: 380,
  glassberry: 390, rubylav: 400, goldbasil: 370, moonorchid: 420,
  moonlightlily: 680, auroraberry: 760, galaxycrown: 800, phoenixbloom: 720
};
const GIFT_BASE = {
  // 상점 선물 6종은 상점 가격과 같게 둔다 (사고팔기 차익으로 코인을 찍어낼 수 없게)
  carrot_cake: 40, honey_jar: 35, flower_bouquet: 45, starry_tea: 50, berry_basket: 30, shiny_pebble: 60,
  dewberry_jam: 220, moontea: 320, goldberry_tart: 520, rainbow_wreath: 880
};

function buildCatalog() {
  const out = [];
  for (const k of ITEM_ORDER) {
    const info = ITEM_INFO[k];
    if (!info) continue;
    out.push({
      kind: 'crop', key: k, id: `crop:${k}`, name: info.name, emoji: info.emoji,
      base: CROP_BASE[k] || 40, rarity: info.rarity || null
    });
  }
  for (const sp of FISH_SPECIES) {
    out.push({
      kind: 'fish', key: sp.id, id: `fish:${sp.id}`, name: sp.name, emoji: sp.emoji,
      base: sp.price, rarity: sp.rarity
    });
  }
  for (const [id, g] of Object.entries(ALL_GIFT_ITEMS)) {
    out.push({
      kind: 'gift', key: id, id: `gift:${id}`, name: g.name, emoji: g.emoji,
      base: GIFT_BASE[id] || Math.max(20, g.price || 30), rarity: null
    });
  }
  return out;
}

export const MARKET_ITEMS = buildCatalog();
export const MARKET_BY_ID = Object.fromEntries(MARKET_ITEMS.map(i => [i.id, i]));
const BY_KIND = { crop: [], fish: [], gift: [] };
for (const it of MARKET_ITEMS) BY_KIND[it.kind].push(it.id);
export const MARKET_KEYS = MARKET_ITEMS.map(i => i.id);

/* ---------- 유틸 ---------- */
function fnv1a(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function mulberry32(a) {
  let x = a >>> 0;
  return function () {
    x = (x + 0x6d2b79f5) >>> 0;
    let t = x;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** KST 다음 자정의 epoch ms */
export function nextKstMidnight(now = Date.now()) {
  const ds = kstDate(new Date(now));
  const [y, m, d] = ds.split('-').map(Number);
  return Date.UTC(y, m - 1, d + 1, 0, 0, 0) - 9 * 3600 * 1000;
}

/* ---------- 오늘의 시세 (KST 날짜 시드 · 결정적) ---------- */
let _trendCache = { date: null, view: null };
export function dailyTrend(now = Date.now()) {
  const ds = kstDate(new Date(now));
  if (_trendCache.date === ds && _trendCache.view) return _trendCache.view;
  const rnd = mulberry32(fnv1a(`${ds}|porong-market-v1`));
  const cats = ['crop', 'fish', 'gift'];
  for (let i = cats.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [cats[i], cats[j]] = [cats[j], cats[i]];
  }
  const count = MARKET.boostCountMin + Math.floor(rnd() * (MARKET.boostCountMax - MARKET.boostCountMin + 1));
  const stepN = Math.round((MARKET.boostMax - MARKET.boostMin) / MARKET.boostStep);   // 0..10
  const boosted = [];
  for (let i = 0; i < count && i < cats.length; i++) {
    const pool = BY_KIND[cats[i]];
    const id = pool[Math.floor(rnd() * pool.length)];
    const item = MARKET_BY_ID[id];
    if (!item) continue;
    const step = Math.floor(rnd() * (stepN + 1));
    const mult = Number((MARKET.boostMin + step * MARKET.boostStep).toFixed(2));
    boosted.push({
      kind: item.kind, key: item.key, id: item.id, name: item.name, emoji: item.emoji,
      base: item.base, mult, price: Math.round(item.base * mult), boosted: true
    });
  }
  // 오늘의 대박 품목이 최소 하나는 ×1.75 이상이 되게 한다
  if (boosted.length && !boosted.some(b => b.mult >= 1.75)) {
    const last = boosted[boosted.length - 1];
    const extra = 1.75 + Math.floor(rnd() * 6) * MARKET.boostStep;   // 1.75..2.00
    last.mult = Number(Math.min(MARKET.boostMax, extra).toFixed(2));
    last.price = Math.round(last.base * last.mult);
  }
  const view = { date: ds, resetsAt: nextKstMidnight(now), boosted, count: boosted.length };
  _trendCache = { date: ds, view };
  return view;
}

/** 시세 조회 — { ...item, mult, boosted, price } 또는 null */
export function marketPrice(kind, key, now = Date.now()) {
  const item = MARKET_BY_ID[`${kind}:${key}`];
  if (!item) return null;
  const trend = dailyTrend(now);
  const b = trend.boosted.find(x => x.kind === kind && x.key === key);
  const mult = b ? b.mult : 1;
  return { ...item, mult, boosted: !!b, price: Math.round(item.base * mult) };
}

/** 스냅샷용 오늘의 시세 판 — 오늘 오른 품목 + 전체 카탈로그 가격 */
export function marketView(now = Date.now()) {
  const trend = dailyTrend(now);
  const map = new Map(trend.boosted.map(b => [b.kind + ':' + b.key, b]));
  return {
    date: trend.date, resetsAt: trend.resetsAt, count: trend.count,
    boosted: trend.boosted.map(b => ({ ...b })),
    items: MARKET_ITEMS.map(it => {
      const b = map.get(it.kind + ':' + it.key);
      const mult = b ? b.mult : 1;
      return { kind: it.kind, key: it.key, name: it.name, emoji: it.emoji, base: it.base, mult, price: Math.round(it.base * mult), boosted: !!b };
    })
  };
}

export function marketMeta() {
  return {
    site: MARKET.stallSite,
    kinds: MARKET_KIND_KO,
    config: {
      boostMin: MARKET.boostMin, boostMax: MARKET.boostMax, boostCountMin: MARKET.boostCountMin, boostCountMax: MARKET.boostCountMax,
      sellDailyLimit: MARKET.sellDailyLimit, stallDailyListLimit: MARKET.stallDailyListLimit, stallMaxActive: MARKET.stallMaxActive,
      stallDailyBuyLimit: MARKET.stallDailyBuyLimit, stallMaxQty: MARKET.stallMaxQty
    },
    catalog: MARKET_ITEMS.map(it => ({ kind: it.kind, key: it.key, name: it.name, emoji: it.emoji, base: it.base, rarity: it.rarity || null }))
  };
}

/* ---------- 플레이어 지갑·가판대 상태 ---------- */
export function freshMarketState() {
  return {
    listings: [],
    sell: { date: '', count: 0 },
    list: { date: '', count: 0 },
    buy: { date: '', count: 0 },
    incomeTotal: 0,
    soldLog: []
  };
}

export function ensureMarket(p) {
  if (!p.market || typeof p.market !== 'object' || Array.isArray(p.market)) p.market = freshMarketState();
  const m = p.market;
  if (!Array.isArray(m.listings)) m.listings = [];
  m.listings = m.listings.filter(l => l && MARKET_BY_ID[`${l.kind}:${l.key}`] && Number.isFinite(l.qty) && l.qty > 0 && typeof l.id === 'string');
  for (const l of m.listings) {
    l.qty = Math.max(1, Math.floor(l.qty));
    l.qty = Math.min(l.qty, MARKET.stallMaxQty * 10);
    if (!Number.isFinite(l.at)) l.at = 0;
  }
  for (const k of ['sell', 'list', 'buy']) {
    if (!m[k] || typeof m[k] !== 'object') m[k] = { date: '', count: 0 };
    if (typeof m[k].date !== 'string') m[k].date = '';
    if (!Number.isFinite(m[k].count) || m[k].count < 0) m[k].count = 0;
  }
  if (!Number.isFinite(m.incomeTotal) || m.incomeTotal < 0) m.incomeTotal = 0;
  if (!Array.isArray(m.soldLog)) m.soldLog = [];
  return m;
}

/** 오늘( KST ) 기준 일일 사용량 — 날짜가 바뀌면 0 으로 보인다 */
export function marketDailyView(p, now = Date.now()) {
  const m = ensureMarket(p);
  const ds = kstDate(new Date(now));
  const used = (k) => (m[k].date === ds ? m[k].count : 0);
  return {
    date: ds,
    sellUsed: used('sell'), sellLimit: MARKET.sellDailyLimit,
    listUsed: used('list'), listLimit: MARKET.stallDailyListLimit,
    buyUsed: used('buy'), buyLimit: MARKET.stallDailyBuyLimit,
    activeListings: m.listings.length, maxActive: MARKET.stallMaxActive, maxQty: MARKET.stallMaxQty,
    incomeTotal: m.incomeTotal
  };
}

/* ---------- 인벤토리(작물 · 낚시 보관함 · 선물) ---------- */
export function inventoryOf(p, kind, key) {
  if (!p) return 0;
  if (kind === 'crop') return greenhouseOf(p).crops[key] || 0;
  if (kind === 'fish') {
    const bag = p.fishing && p.fishing.bag ? p.fishing.bag[key] : null;
    return bag ? (Number(bag.count) || 0) : 0;
  }
  if (kind === 'gift') return (p.gifts && Number(p.gifts[key])) || 0;
  return 0;
}

export function addItemToInventory(p, kind, key, n) {
  const qty = Math.floor(Number(n) || 0);
  if (qty <= 0) return;
  if (kind === 'crop') {
    if (ITEM_INFO[key]) addCrop(p, key, qty);
  } else if (kind === 'fish') {
    const sp = FISH_BY_ID[key];
    if (!sp) return;
    const f = ensureFishing(p);
    const bag = f.bag[key] || (f.bag[key] = { count: 0, bestSize: 0 });
    bag.count = (Number(bag.count) || 0) + qty;
    if (!(bag.bestSize > 0)) bag.bestSize = sp.size[0];
  } else if (kind === 'gift') {
    if (!ALL_GIFT_ITEMS[key]) return;
    p.gifts = p.gifts || {};
    p.gifts[key] = (Number(p.gifts[key]) || 0) + qty;
  }
}

export function takeItemFromInventory(p, kind, key, n) {
  const qty = Math.floor(Number(n) || 0);
  if (qty <= 0) return false;
  if (inventoryOf(p, kind, key) < qty) return false;
  if (kind === 'crop') {
    const g = greenhouseOf(p);
    g.crops[key] = (g.crops[key] || 0) - qty;
    if (g.crops[key] <= 0) delete g.crops[key];
  } else if (kind === 'fish') {
    const f = ensureFishing(p);
    const bag = f.bag[key];
    bag.count -= qty;
    if (bag.count <= 0) delete f.bag[key];
  } else if (kind === 'gift') {
    p.gifts = p.gifts || {};
    p.gifts[key] = (p.gifts[key] || 0) - qty;
    if (p.gifts[key] <= 0) delete p.gifts[key];
  }
  return true;
}

/* 수량 파싱 — 아예 안 보내면 1, 0·소수·음수·비숫자는 거절(NaN) */
function parseQty(q) {
  if (q === undefined || q === null || q === '') return 1;
  const n = Number(q);
  return Number.isFinite(n) ? Math.floor(n) : NaN;
}

/* ---------- 시세 직접 판매 (하루 한도) ---------- */
export function marketSell(p, kind, key, qty, now = Date.now()) {
  const m = ensureMarket(p);
  const item = MARKET_BY_ID[`${kind}:${key}`];
  if (!item) return { ok: false, code: 'bad-item', error: '오늘의 시세에 없는 물건이에요.' };
  const n = parseQty(qty);
  if (!Number.isInteger(n) || n < 1 || n > 99) return { ok: false, code: 'bad-qty', error: '판매 수량을 1~99개로 정해 주세요.' };
  const ds = kstDate(new Date(now));
  if (m.sell.date !== ds) { m.sell = { date: ds, count: 0 }; }
  const left = MARKET.sellDailyLimit - m.sell.count;
  if (left <= 0) return { ok: false, code: 'sell-limit', error: `오늘 시세 판매 한도(${MARKET.sellDailyLimit}개)를 다 썼어요. 내일 다시 와요!` };
  if (n > left) return { ok: false, code: 'sell-limit', error: `오늘은 ${left}개만 더 팔 수 있어요. (하루 ${MARKET.sellDailyLimit}개)` };
  const have = inventoryOf(p, kind, key);
  if (have < n) return { ok: false, code: 'no-item', error: `${item.emoji} ${item.name}이(가) 부족해요. (보유 ${have}개)` };
  if (!takeItemFromInventory(p, kind, key, n)) return { ok: false, code: 'no-item', error: `${item.emoji} ${item.name}이(가) 부족해요.` };
  const pr = marketPrice(kind, key, now);
  /* 씨앗 상인(+10%) · 황금 드래곤 코인 획득(+30%) 판매가 보정 */
  const coins = saleCoins(p, pr.price * n);
  p.coins = (p.coins || 0) + coins;
  m.sell.count += n;
  return {
    ok: true, count: n, coins, unit: pr.price, mult: pr.mult, boosted: pr.boosted,
    item: { kind: item.kind, key: item.key, name: item.name, emoji: item.emoji },
    coinsAfter: p.coins, date: ds, sellUsed: m.sell.count, sellLimit: MARKET.sellDailyLimit
  };
}

/* ---------- 친구 가판대 (진열 · 회수 · 구매) ---------- */
export function stallList(owner, kind, key, qty, now = Date.now()) {
  const m = ensureMarket(owner);
  const item = MARKET_BY_ID[`${kind}:${key}`];
  if (!item) return { ok: false, code: 'bad-item', error: '가판대에 올릴 수 없는 물건이에요.' };
  const n = parseQty(qty);
  if (!Number.isInteger(n) || n < 1 || n > MARKET.stallMaxQty) {
    return { ok: false, code: 'bad-qty', error: `가판대에는 한 번에 1~${MARKET.stallMaxQty}개까지 올릴 수 있어요.` };
  }
  const ds = kstDate(new Date(now));
  if (m.list.date !== ds) { m.list = { date: ds, count: 0 }; }
  if (m.list.count >= MARKET.stallDailyListLimit) {
    return { ok: false, code: 'list-limit', error: `오늘 가판대 등록은 ${MARKET.stallDailyListLimit}번까지 할 수 있어요. 내일 다시 올려 주세요!` };
  }
  if (m.listings.length >= MARKET.stallMaxActive) {
    return { ok: false, code: 'active-limit', error: `가판대에는 한 번에 ${MARKET.stallMaxActive}개 진열까지 가능해요. 먼저 하나를 내려 주세요.` };
  }
  const have = inventoryOf(owner, kind, key);
  if (have < n) return { ok: false, code: 'no-item', error: `${item.emoji} ${item.name}이(가) 부족해요. (보유 ${have}개)` };
  if (!takeItemFromInventory(owner, kind, key, n)) return { ok: false, code: 'no-item', error: `${item.emoji} ${item.name}이(가) 부족해요.` };
  const id = 'sl_' + crypto.randomUUID().slice(0, 8);
  m.listings.push({ id, kind, key, qty: n, at: now });
  m.list.count += 1;
  return {
    ok: true, id, qty: n, listingId: id,
    item: { kind: item.kind, key: item.key, name: item.name, emoji: item.emoji },
    listUsed: m.list.count, listLimit: MARKET.stallDailyListLimit, activeCount: m.listings.length
  };
}

export function stallUnlist(owner, listingId, now = Date.now()) {
  const m = ensureMarket(owner);
  const id = String(listingId || '');
  const at = m.listings.findIndex(l => l.id === id);
  if (at < 0) return { ok: false, code: 'no-listing', error: '이미 팔렸거나 내려간 물건이에요.' };
  const l = m.listings[at];
  m.listings.splice(at, 1);
  addItemToInventory(owner, l.kind, l.key, l.qty);
  const item = MARKET_BY_ID[`${l.kind}:${l.key}`];
  return {
    ok: true, id, qty: l.qty,
    item: item ? { kind: item.kind, key: item.key, name: item.name, emoji: item.emoji } : { kind: l.kind, key: l.key, name: l.key, emoji: '📦' },
    activeCount: m.listings.length
  };
}

export function stallBuy(owner, buyer, listingId, qty, now = Date.now()) {
  const om = ensureMarket(owner);
  const bm = ensureMarket(buyer);
  if (owner.id === buyer.id) {
    return { ok: false, code: 'own-stall', error: '내 가판대에서는 직접 살 수 없어요. 친구가 놀러 와서 사 가요!' };
  }
  const l = om.listings.find(x => x.id === String(listingId || ''));
  if (!l) return { ok: false, code: 'no-listing', error: '이미 팔렸거나 내려간 물건이에요.' };
  const item = MARKET_BY_ID[`${l.kind}:${l.key}`];
  if (!item) return { ok: false, code: 'bad-item', error: '알 수 없는 물건이에요.' };
  const n = parseQty(qty);
  if (!Number.isInteger(n) || n < 1) return { ok: false, code: 'bad-qty', error: '구매 수량을 확인해 주세요.' };
  if (n > l.qty) return { ok: false, code: 'short', error: `남은 수량은 ${l.qty}개예요.` };
  const ds = kstDate(new Date(now));
  if (bm.buy.date !== ds) { bm.buy = { date: ds, count: 0 }; }
  const left = MARKET.stallDailyBuyLimit - bm.buy.count;
  if (left <= 0) return { ok: false, code: 'buy-limit', error: `오늘 가판대 구매 한도(${MARKET.stallDailyBuyLimit}개)를 다 썼어요. 내일 다시 와요!` };
  if (n > left) return { ok: false, code: 'buy-limit', error: `오늘 가판대에서 ${left}개만 더 살 수 있어요. (하루 ${MARKET.stallDailyBuyLimit}개)` };
  const pr = marketPrice(l.kind, l.key, now);
  const total = pr.price * n;
  if ((buyer.coins || 0) < total) return { ok: false, code: 'no-coins', error: `온실 코인이 부족해요. (필요 🪙${total})` };

  buyer.coins = (buyer.coins || 0) - total;
  /* 판매자 버프: 씨앗 상인(+10%) · 황금 드래곤(+30%) — 실수령 코인이 늘어난다 */
  const sellerTotal = saleCoins(owner, total);
  owner.coins = (owner.coins || 0) + sellerTotal;
  addItemToInventory(buyer, l.kind, l.key, n);
  l.qty -= n;
  if (l.qty <= 0) om.listings = om.listings.filter(x => x.id !== l.id);
  om.incomeTotal = (om.incomeTotal || 0) + sellerTotal;
  bm.buy.count += n;
  om.soldLog.unshift({
    at: now, buyerId: buyer.id, buyerNick: buyer.nick, kind: l.kind, key: l.key,
    name: item.name, emoji: item.emoji, qty: n, unit: pr.price, total
  });
  if (om.soldLog.length > 20) om.soldLog.length = 20;
  return {
    ok: true, total, paid: total, sellerTotal, count: n, unit: pr.price, mult: pr.mult, boosted: pr.boosted,
    item: { kind: item.kind, key: item.key, name: item.name, emoji: item.emoji },
    buyerCoins: buyer.coins, sellerCoins: owner.coins, sellerNick: owner.nick, buyerNick: buyer.nick,
    listingId: l.id, remaining: l.qty <= 0 ? 0 : l.qty, buyUsed: bm.buy.count, buyLimit: MARKET.stallDailyBuyLimit
  };
}

/** 마을 가판대 뷰 — 진열 목록의 가격은 항상 오늘 시세로 계산한다 */
export function stallView(owner, now = Date.now()) {
  const m = ensureMarket(owner);
  const trend = dailyTrend(now);
  const map = new Map(trend.boosted.map(b => [b.kind + ':' + b.key, b]));
  const listings = m.listings.map(l => {
    const item = MARKET_BY_ID[`${l.kind}:${l.key}`];
    if (!item) return null;
    const b = map.get(`${l.kind}:${l.key}`);
    const mult = b ? b.mult : 1;
    const unit = Math.round(item.base * mult);
    return {
      id: l.id, kind: l.kind, key: l.key, name: item.name, emoji: item.emoji,
      qty: l.qty, base: item.base, mult, boosted: !!b, unit, total: unit * l.qty, at: l.at || 0
    };
  }).filter(Boolean);
  return {
    site: MARKET.stallSite,
    ownerId: owner.id,
    ownerNick: owner.nick,
    listings,
    activeCount: listings.length,
    limit: {
      active: MARKET.stallMaxActive, listDaily: MARKET.stallDailyListLimit,
      buyDaily: MARKET.stallDailyBuyLimit, maxQty: MARKET.stallMaxQty
    },
    incomeTotal: m.incomeTotal || 0,
    soldLog: (m.soldLog || []).slice(0, 4).map(s => ({ ...s })),
    date: trend.date
  };
}
