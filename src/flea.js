/* 포롱 온실 마을 — 🛍️ 포롱 주간 플리마켓 · 이웃 가판대 확장 (Phase 11 · 신규 3종 중 2)
   - 기존 Phase 9 친구 가판대(src/market.js) '위에' 주말 플리마켓 시간대를 연다
   - 플리마켓 시간: 기본 토·일 10:00~22:00 (KST) + 마을 주인이 여는 수동 플리마켓(하루 1회 · 2시간)
     테스트 env: FLEA_FORCE_OPEN=1 (항상 열림), FLEA_NPC_REACT_SEC (NPC 반응 주기 초)
   - 확장 1) 🧺 물물교환 가판대 — 아이템 ↔ 아이템 교환 (작물·물고기·선물·희귀 씨앗, 에스크로 · 하루 한도)
   - 확장 2) 🏪 이웃 가판대 — 플리마켓 중에는 같은 마을에 있는 방문객도 자기 가판대(진열·물물교환)를 연다
   - 확장 3) 🎪 NPC 구경 · 흥정 이모지 반응 — 플리마켓 중 주민이 가판대 앞에서 이모지/흥정 대사를 띄운다
   서버 권위 순수 모듈. 이벤트 조립은 world.js, WS 연결은 server.js 가 맡는다. */
import crypto from 'node:crypto';
import { kstDate } from './dates.js';
import { MARKET_ITEMS, MARKET_BY_ID, stallView } from './market.js';
import { NPC_TEMPLATES } from './npc.js';
import { invCount, invAdd, invTake, itemMetaOf } from './cooking.js';
import { V3_LOTS } from './terrain.js';
import { barterGainQty } from './job_buffs.js';

const numEnv = (key, def, min, max) => {
  const n = Number(process.env[key]);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
};
const uid = (p = 'fl') => p + '_' + crypto.randomUUID().slice(0, 8);

/* ---------- 설정 ---------- */
export const FLEA = {
  days: [6, 0],                 // 토(6) · 일(0)
  startMin: 10 * 60,            // 10:00
  endMin: 22 * 60,              // 22:00
  windowText: '토·일 10:00~22:00 (KST)',
  manualMs: Math.round(numEnv('FLEA_MANUAL_MINUTES', 120, 1, 720) * 60000),
  forceOpen: process.env.FLEA_FORCE_OPEN === '1',
  ownerSlot: { ...V3_LOTS.flea.owner },  // 🛍️ 플리마켓 광장(남서)의 주인 가판대 자리 (market.js MARKET.stallSite 와 동일)
  guestSlots: V3_LOTS.flea.guests.map(s => ({ ...s })),
  maxGuestStalls: 3,
  site: { ...V3_LOTS.flea.sign },       // 플리마켓 현수막/간판 기준 좌표(연출용)
  barterListDaily: Math.round(numEnv('FLEA_BARTER_LIST_DAILY', 5, 1, 99)),
  barterExchangeDaily: Math.round(numEnv('FLEA_BARTER_DAILY', 5, 1, 99)),
  barterMaxActive: Math.round(numEnv('FLEA_BARTER_MAX_ACTIVE', 6, 1, 20)),
  barterMaxQty: Math.round(numEnv('FLEA_BARTER_MAX_QTY', 10, 1, 99)),
  npcReactMs: Math.round(numEnv('FLEA_NPC_REACT_SEC', 12, 0.2, 3600) * 1000),
  offerRep: 1
};
const BARTER_KINDS = ['crop', 'fish', 'gift', 'seed'];
export const BARTER_KIND_KO = { crop: '작물', fish: '물고기', gift: '선물', seed: '희귀 씨앗' };

/* ---------- 물물교환 품목 (기존 시세 카탈로그 + 희귀 씨앗) ---------- */
const EXTRA_ITEMS = [
  { kind: 'seed', key: 'rare', id: 'seed:rare', name: '희귀 씨앗', emoji: '🌰', base: 220, rarity: null }
];
export const BARTER_ITEMS = [
  ...MARKET_ITEMS.filter(it => BARTER_KINDS.includes(it.kind)).map(it => ({ kind: it.kind, key: it.key, id: it.id, name: it.name, emoji: it.emoji, base: it.base, rarity: it.rarity || null })),
  ...EXTRA_ITEMS
];
export const BARTER_BY_ID = Object.fromEntries(BARTER_ITEMS.map(i => [i.id, i]));
export function barterItemOf(kind, key) {
  return BARTER_BY_ID[`${kind}:${key}`] || null;
}
export function barterItemValue(kind, key) {
  const it = BARTER_BY_ID[`${kind}:${key}`];
  if (!it) return 0;
  if (kind === 'gift') {
    const m = MARKET_BY_ID[`${kind}:${key}`];
    return m ? m.base : it.base;
  }
  return it.base;
}

/* ---------- KST 시계 · 열림 판정 ---------- */
const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];
export function fleaClock(now = Date.now()) {
  const d = new Date(now);
  const ds = kstDate(d);
  const [y, m, dd] = ds.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const h = Number(parts.find(p => p.type === 'hour').value);
  const mi = Number(parts.find(p => p.type === 'minute').value);
  return { date: ds, dow, dayName: DAY_KO[dow], mins: h * 60 + mi, y, m, dd };
}
/** KST 날짜 오프셋(일)의 00:00 epoch ms */
function kstDayStartMs(y, m, dd, addDays = 0) {
  return Date.UTC(y, m - 1, dd + addDays, 0, 0, 0) - 9 * 3600 * 1000;
}
export function nextFleaOpenAt(now = Date.now()) {
  const c = fleaClock(now);
  for (let i = 0; i < 8; i++) {
    const d = new Date(Date.UTC(c.y, c.m - 1, c.dd + i));
    const dow = d.getUTCDay();
    if (!FLEA.days.includes(dow)) continue;
    const start = kstDayStartMs(c.y, c.m, c.dd, i) + FLEA.startMin * 60000;
    if (start > now) return start;
  }
  return 0;
}
/** 플리마켓 열림 상태 — { open, reason, manual, until, nextOpenAt, clock, windowText } */
export function fleaStatus(owner, now = Date.now()) {
  const c = fleaClock(now);
  const f = owner && owner.flea ? owner.flea : null;
  const manual = !!(f && f.manualUntil > now);
  const weekend = FLEA.days.includes(c.dow) && c.mins >= FLEA.startMin && c.mins < FLEA.endMin;
  let open = false, reason = 'closed', until = 0;
  if (FLEA.forceOpen) { open = true; reason = 'forced'; until = now + 60 * 60000; }
  else if (manual) { open = true; reason = 'manual'; until = f.manualUntil; }
  else if (weekend) {
    open = true; reason = 'weekend';
    const endToday = kstDayStartMs(c.y, c.m, c.dd, 0) + FLEA.endMin * 60000;
    until = endToday;
  }
  return { open, reason, manual, until, nextOpenAt: open ? 0 : nextFleaOpenAt(now), clock: c, windowText: FLEA.windowText };
}

/* ---------- 상태 ---------- */
export function freshFleaState() {
  return {
    manualDate: '', manualUntil: 0, manualBy: null,
    barters: [],                          // [{ id, kind, key, qty, want: { kind, key, qty }, at }]
    listDaily: { date: '', count: 0 },
    exchangeDaily: { date: '', count: 0 },
    stats: { barters: 0, sold: 0, npcCheers: 0, manualOpened: 0 },
    reactAt: 0, reactSeq: 0
  };
}
export function ensureFlea(p) {
  if (!p.flea || typeof p.flea !== 'object' || Array.isArray(p.flea)) p.flea = freshFleaState();
  const f = p.flea;
  if (typeof f.manualDate !== 'string') f.manualDate = '';
  if (!Number.isFinite(f.manualUntil) || f.manualUntil < 0) f.manualUntil = 0;
  if (!Array.isArray(f.barters)) f.barters = [];
  f.barters = f.barters.filter(b => b && typeof b.id === 'string' && barterItemOf(b.kind, b.key) && barterItemOf(b.want?.kind, b.want?.key)
    && Number.isFinite(b.qty) && b.qty > 0 && Number.isFinite(b.want?.qty) && b.want.qty > 0);
  for (const l of f.barters) {
    l.qty = Math.min(FLEA.barterMaxQty * 10, Math.max(1, Math.floor(l.qty)));
    l.want.qty = Math.min(FLEA.barterMaxQty * 10, Math.max(1, Math.floor(l.want.qty)));
    if (!Number.isFinite(l.at)) l.at = 0;
  }
  for (const k of ['listDaily', 'exchangeDaily']) {
    if (!f[k] || typeof f[k] !== 'object') f[k] = { date: '', count: 0 };
    if (typeof f[k].date !== 'string') f[k].date = '';
    if (!Number.isFinite(f[k].count) || f[k].count < 0) f[k].count = 0;
  }
  if (!f.stats || typeof f.stats !== 'object') f.stats = { barters: 0, sold: 0, npcCheers: 0, manualOpened: 0 };
  for (const k of ['barters', 'sold', 'npcCheers', 'manualOpened']) if (!Number.isFinite(f.stats[k]) || f.stats[k] < 0) f.stats[k] = 0;
  if (!Number.isFinite(f.reactAt) || f.reactAt < 0) f.reactAt = 0;
  if (!Number.isFinite(f.reactSeq) || f.reactSeq < 0) f.reactSeq = 0;
  return f;
}

function dailyUsed(p, key, now) {
  const f = ensureFlea(p);
  const ds = kstDate(new Date(now));
  if (f[key].date !== ds) f[key] = { date: ds, count: 0 };
  return f[key];
}
export function fleaDailyView(p, now = Date.now()) {
  const f = ensureFlea(p);
  const ds = kstDate(new Date(now));
  const used = k => (f[k].date === ds ? f[k].count : 0);
  return {
    date: ds,
    listUsed: used('listDaily'), listLimit: FLEA.barterListDaily,
    exchangeUsed: used('exchangeDaily'), exchangeLimit: FLEA.barterExchangeDaily,
    activeBarters: f.barters.length, maxActiveBarters: FLEA.barterMaxActive, maxQty: FLEA.barterMaxQty,
    manualDate: f.manualDate, manualUntil: f.manualUntil, manualUsedToday: f.manualDate === ds
  };
}

/* ---------- 🧺 물물교환 가판대 ---------- */
function parseQty(q) {
  if (q === undefined || q === null || q === '') return 1;
  const n = Number(q);
  return Number.isFinite(n) ? Math.floor(n) : NaN;
}
export function barterList(p, kind, key, qty, wantKind, wantKey, wantQty, now = Date.now()) {
  const f = ensureFlea(p);
  const item = barterItemOf(kind, key);
  const want = barterItemOf(wantKind, wantKey);
  if (!item) return { ok: false, code: 'bad-item', error: '물물교환에 올릴 수 없는 물건이에요.' };
  if (!want) return { ok: false, code: 'bad-want', error: '받고 싶은 물건을 골라 주세요.' };
  if (item.kind === want.kind && item.key === want.key) return { ok: false, code: 'same-item', error: '같은 물건끼리는 바꿀 수 없어요.' };
  const n = parseQty(qty), wn = parseQty(wantQty);
  if (!Number.isInteger(n) || n < 1 || n > FLEA.barterMaxQty) return { ok: false, code: 'bad-qty', error: `내놓을 수량은 1~${FLEA.barterMaxQty}개까지예요.` };
  if (!Number.isInteger(wn) || wn < 1 || wn > FLEA.barterMaxQty) return { ok: false, code: 'bad-want-qty', error: `받을 수량은 1~${FLEA.barterMaxQty}개까지예요.` };
  /* 교환 비율 안전장치 — 한쪽이 너무 불리하지 않게 가치 비율 6배 이내만 허용 (코인 세탁·장난 방지) */
  const vHave = barterItemValue(kind, key) * n, vWant = barterItemValue(wantKind, wantKey) * wn;
  const ratio = Math.max(vHave, vWant) / Math.max(1, Math.min(vHave, vWant));
  if (ratio > 6) return { ok: false, code: 'unfair', error: '물건 값 차이가 너무 커요! 비슷한 값어치로 바꿔 주세요 (최대 6배).' };
  const day = dailyUsed(p, 'listDaily', now);
  if (day.count >= FLEA.barterListDaily) return { ok: false, code: 'list-limit', error: `오늘 물물교환 등록은 ${FLEA.barterListDaily}번까지예요. 내일 다시 올려 주세요!` };
  if (f.barters.length >= FLEA.barterMaxActive) return { ok: false, code: 'active-limit', error: `물물교환은 한 번에 ${FLEA.barterMaxActive}개까지 올릴 수 있어요. 먼저 하나를 내려 주세요.` };
  const have = invCount(p, kind, key);
  if (have < n) return { ok: false, code: 'no-item', error: `${item.emoji} ${item.name}이(가) 부족해요. (보유 ${have}개)` };
  if (!invTake(p, kind, key, n)) return { ok: false, code: 'no-item', error: `${item.emoji} ${item.name}이(가) 부족해요.` };
  const listing = { id: uid(), kind: item.kind, key: item.key, qty: n, want: { kind: want.kind, key: want.key, qty: wn }, at: now };
  f.barters.push(listing);
  day.count += 1;
  return {
    ok: true, listing: barterPublic(listing), listUsed: day.count, listLimit: FLEA.barterListDaily, activeCount: f.barters.length
  };
}
export function barterUnlist(p, listingId, now = Date.now()) {
  const f = ensureFlea(p);
  const at = f.barters.findIndex(x => x.id === String(listingId || ''));
  if (at < 0) return { ok: false, code: 'no-listing', error: '이미 바뀌었거나 내려간 물건이에요.' };
  const l = f.barters.splice(at, 1)[0];
  invAdd(p, l.kind, l.key, l.qty);
  return { ok: true, listing: { ...l }, item: barterItemOf(l.kind, l.key), activeCount: f.barters.length };
}
/** 물물교환 성사 — owner(진열한 사람)의 물건과 buyer(바꿔 가는 사람)의 물건을 맞바꾼다 */
export function barterExchange(owner, buyer, listingId, now = Date.now()) {
  const of = ensureFlea(owner), bf = ensureFlea(buyer);
  if (owner.id === buyer.id) return { ok: false, code: 'own-stall', error: '내 물물교환은 직접 바꿀 수 없어요. 친구가 놀러 와서 바꿔 가요!' };
  const at = of.barters.findIndex(x => x.id === String(listingId || ''));
  if (at < 0) return { ok: false, code: 'no-listing', error: '이미 바뀌었거나 내려간 물건이에요.' };
  const l = of.barters[at];
  const item = barterItemOf(l.kind, l.key), want = barterItemOf(l.want.kind, l.want.key);
  if (!item || !want) return { ok: false, code: 'bad-item', error: '알 수 없는 물건이에요.' };
  const day = dailyUsed(buyer, 'exchangeDaily', now);
  if (day.count >= FLEA.barterExchangeDaily) return { ok: false, code: 'exchange-limit', error: `오늘 물물교환은 ${FLEA.barterExchangeDaily}번까지 할 수 있어요. 내일 또 와요!` };
  const have = invCount(buyer, want.kind, want.key);
  if (have < l.want.qty) return { ok: false, code: 'no-item', error: `${want.emoji} ${want.name}이(가) ${l.want.qty}개 필요해요. (보유 ${have}개)` };
  if (!invTake(buyer, want.kind, want.key, l.want.qty)) return { ok: false, code: 'no-item', error: `${want.name}이(가) 부족해요.` };
  /* 연금술사: 물물교환으로 받는 수량 +20%(올림) */
  const ownerGotQty = barterGainQty(owner, l.want.qty);
  const buyerGotQty = barterGainQty(buyer, l.qty);
  invAdd(owner, want.kind, want.key, ownerGotQty);
  invAdd(buyer, l.kind, l.key, buyerGotQty);
  of.barters.splice(at, 1);
  day.count += 1;
  of.stats.barters += 1; bf.stats.barters += 1;
  return {
    ok: true,
    gave: { kind: want.kind, key: want.key, name: want.name, emoji: want.emoji, qty: l.want.qty },
    got: { kind: l.kind, key: l.key, name: item.name, emoji: item.emoji, qty: buyerGotQty },
    ownerGotQty, ownerBonusQty: ownerGotQty - l.want.qty, buyerBonusQty: buyerGotQty - l.qty,
    ownerNick: owner.nick, buyerNick: buyer.nick, listingId: l.id,
    exchangeUsed: day.count, exchangeLimit: FLEA.barterExchangeDaily
  };
}
export function barterPublic(l) {
  const item = barterItemOf(l.kind, l.key), want = barterItemOf(l.want.kind, l.want.key);
  return {
    id: l.id, kind: l.kind, key: l.key, qty: l.qty, at: l.at || 0,
    name: item?.name || l.key, emoji: item?.emoji || '📦',
    want: { kind: l.want.kind, key: l.want.key, qty: l.want.qty, name: want?.name || l.want.key, emoji: want?.emoji || '📦' }
  };
}
export function barterView(p, now = Date.now()) {
  const f = ensureFlea(p);
  return {
    listings: f.barters.map(barterPublic),
    daily: fleaDailyView(p, now),
    stats: { ...f.stats }
  };
}

/* ---------- 🎪 이웃 가판대 (플리마켓 중 같은 마을 방문객 가판대) ---------- */
/**
 * @param owner 마을 주인 플레이어
 * @param occupants 같은 마을(vkey)에 접속 중인 사람들 [{ id, nick, player }] — owner 포함
 * @returns { status, ownerStall, ownerBarters, guests:[{ ownerId, ownerNick, mine?, slot, stall, barters }], daily }
 */
export function fleaView(owner, occupants, viewerId, now = Date.now()) {
  ensureFlea(owner);
  const st = fleaStatus(owner, now);
  const ownerStall = stallView(owner, now);
  const ownerBarters = barterView(owner, now);
  const others = (occupants || []).filter(o => o && o.player && o.id !== owner.id && o.id !== owner.playerId);
  const guests = st.open ? others.slice(0, FLEA.maxGuestStalls).map((o, i) => {
    ensureFlea(o.player);
    const stall = stallView(o.player, now);
    const barters = barterView(o.player, now);
    return {
      ownerId: o.id, ownerNick: o.nick || o.player.nick, slot: FLEA.guestSlots[i] || FLEA.guestSlots[FLEA.guestSlots.length - 1],
      stall: {
        ...stall,
        listings: stall.listings.map(l => ({
          ...l, unit: Math.round(l.unit * fleaPriceMul(owner, l.kind, l.key, now)),
          total: Math.round(l.unit * fleaPriceMul(owner, l.kind, l.key, now)) * l.qty
        }))
      },
      barters: barters.listings, mine: o.id === viewerId,
      daily: barters.daily
    };
  }) : [];
  return {
    open: st.open, reason: st.reason, manual: st.manual, until: st.until, nextOpenAt: st.nextOpenAt,
    windowText: FLEA.windowText, ownerSlot: FLEA.ownerSlot, guestSlots: FLEA.guestSlots, maxGuestStalls: FLEA.maxGuestStalls,
    ownerStall, ownerBarters: ownerBarters.listings, ownerDaily: ownerBarters.daily,
    guests, viewerId: viewerId || null,
    stats: { ...ensureFlea(owner).stats }, npcReactMs: FLEA.npcReactMs
  };
}
/** 플리마켓 한정 시세 보정(소폭) — 열려 있으면 오늘 시세 그대로, 닫혀 있으면 1 */
export function fleaPriceMul(owner, kind, key, now = Date.now()) {
  return 1;
}

/* ---------- 🎉 NPC 구경 · 흥정 반응 ---------- */
export const FLEA_NPC_LINES = [
  { emoji: '🛒', text: '이 가판대 물건 좀 볼까?' },
  { emoji: '🤔', text: '흥정 한번 해 볼까… 조금만 깎아 주세요!' },
  { emoji: '😍', text: '우와, 오늘 특가다!' },
  { emoji: '💰', text: '이거 내가 찜! 얼마예요?' },
  { emoji: '🎉', text: '플리마켓 대박 나세요!' },
  { emoji: '😋', text: '맛있는 냄새가 솔솔 나네~' },
  { emoji: '🥳', text: '주말 플리마켓 최고!' },
  { emoji: '🍓', text: '신선한 작물이 한가득이네!' }
];
export const FLEA_CHEER_LINES = [
  { emoji: '👏', text: '우와, 거래 성사됐다!' },
  { emoji: '🤩', text: '나도 저거 살래!' },
  { emoji: '🎊', text: '플리마켓 흥행 중~' }
];
function fnv1a(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
function residentNpcs(owner) {
  return (owner && Array.isArray(owner.npcs) ? owner.npcs : []).filter(n => n && n.templateId);
}
function npcNameOf(npc) {
  const t = NPC_TEMPLATES.find(x => x.id === npc.templateId);
  return t ? t.name : '주민';
}
/** 마을 가판대 자리들 — 0번 주인 가판대, 1.. 방문객 가판대(그 자리에 손님이 있을 때만) */
function stallSlotsNow(owner, occupants) {
  const slots = [{ x: FLEA.ownerSlot.x, y: FLEA.ownerSlot.y, ownerId: owner.id }];
  if (occupants && FLEA.maxGuestStalls > 0) {
    const others = occupants.filter(o => o && o.id !== owner.id && o.id !== owner.playerId).slice(0, FLEA.maxGuestStalls);
    others.forEach((o, i) => { const s = FLEA.guestSlots[i]; if (s) slots.push({ x: s.x, y: s.y, ownerId: o.id }); });
  }
  return slots;
}
/** coopTick 등에서 주기적으로 호출 — { npcId, npcName, templateId, emoji, text, slot, at } 또는 null */
export function fleaTick(owner, occupants, now = Date.now()) {
  const st = fleaStatus(owner, now);
  if (!st.open) return null;
  const f = ensureFlea(owner);
  if (now - f.reactAt < FLEA.npcReactMs) return null;
  if (!occupants || !occupants.length) return null;
  const npcs = residentNpcs(owner);
  if (!npcs.length) return null;
  f.reactAt = now;
  const seq = f.reactSeq++;
  const h = fnv1a(`${fleaClock(now).date}|${owner.id || owner.seed || 'v'}|${seq}`);
  const npc = npcs[h % npcs.length];
  const line = FLEA_NPC_LINES[(h >>> 5) % FLEA_NPC_LINES.length];
  const slots = stallSlotsNow(owner, occupants);
  const slot = slots[(h >>> 9) % slots.length];
  f.stats.npcCheers += 1;
  return {
    npcId: npc.id, npcName: npcNameOf(npc), templateId: npc.templateId,
    emoji: line.emoji, text: line.text, slot, at: now, kind: 'browse', seq
  };
}
/** 거래 성사 순간의 즉석 반응 (주기 제한 없음) */
export function fleaCheer(owner, actor, event, slot, now = Date.now()) {
  const npcs = residentNpcs(owner);
  if (!npcs.length) return null;
  const f = ensureFlea(owner);
  const h = fnv1a(`${fleaClock(now).date}|${actor?.id || 'x'}|cheer|${f.stats.sold + f.stats.barters}`);
  const npc = npcs[h % npcs.length];
  const line = FLEA_CHEER_LINES[(h >>> 4) % FLEA_CHEER_LINES.length];
  f.stats.npcCheers += 1;
  return {
    npcId: npc.id, npcName: npcNameOf(npc), templateId: npc.templateId,
    emoji: line.emoji, text: line.text, slot: slot || FLEA.ownerSlot, at: now, kind: event || 'cheer'
  };
}

/* ---------- 마을 주인 수동 플리마켓 시작 (하루 1회) ---------- */
export function fleaManualStart(owner, actor, now = Date.now()) {
  const f = ensureFlea(owner);
  const ds = kstDate(new Date(now));
  if (f.manualDate === ds) {
    if (f.manualUntil > now) return { ok: false, code: 'already-open', error: '지금 플리마켓이 열려 있어요!', until: f.manualUntil };
    return { ok: false, code: 'manual-used', error: '오늘은 이미 플리마켓을 열었어요. 내일 다시 열 수 있어요!' };
  }
  f.manualDate = ds;
  f.manualUntil = now + FLEA.manualMs;
  f.manualBy = actor ? actor.nick : null;
  f.stats.manualOpened += 1;
  return { ok: true, until: f.manualUntil, byNick: f.manualBy, manualMs: FLEA.manualMs };
}

/* ---------- 뷰 · 메타 ---------- */
export function fleaMeta() {
  return {
    days: FLEA.days, startMin: FLEA.startMin, endMin: FLEA.endMin, windowText: FLEA.windowText,
    ownerSlot: FLEA.ownerSlot, guestSlots: FLEA.guestSlots, site: FLEA.site, maxGuestStalls: FLEA.maxGuestStalls,
    kinds: BARTER_KIND_KO, npcLines: FLEA_NPC_LINES, cheerLines: FLEA_CHEER_LINES,
    config: {
      manualMs: FLEA.manualMs, barterListDaily: FLEA.barterListDaily, barterExchangeDaily: FLEA.barterExchangeDaily,
      barterMaxActive: FLEA.barterMaxActive, barterMaxQty: FLEA.barterMaxQty, npcReactMs: FLEA.npcReactMs, offerRep: FLEA.offerRep
    },
    barterCatalog: BARTER_ITEMS.map(it => ({ kind: it.kind, key: it.key, name: it.name, emoji: it.emoji, base: it.base, rarity: it.rarity || null }))
  };
}
export function fleaPublicView(owner, now = Date.now()) {
  const st = fleaStatus(owner, now);
  return {
    open: st.open, reason: st.reason, manual: st.manual, until: st.until, nextOpenAt: st.nextOpenAt, windowText: st.windowText,
    ownerSlot: FLEA.ownerSlot, guestSlots: FLEA.guestSlots
  };
}
