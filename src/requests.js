/* 포롱 온실 마을 — 📋 오늘의 마을 의뢰판
   - 매일(KST) 3건: 마을 주민 NPC 1 · 🛒 포롱 상점 1 · 🏛 마을회관 1
   - 작물·꽃·희귀 작물·NPC 최애 선물을 납품하면 코인·자재·별빛 보석·희귀 씨앗을 받는다
   - 하루가 바뀌면(또는 테스트 훅 npc_day) 새 의뢰 3건이 걸린다 */
import crypto from 'node:crypto';
import { CROPS, CROP_ORDER, RARE_BREEDS, RARE_BY_KEY, ITEM_INFO, greenhouseOf } from './greenhouse.js';
import { CRAFT_GIFT_ITEMS, templateOf } from './npc.js';
import { kstDate } from './dates.js';
import { coinGain, gemGainMul } from './job_buffs.js';

export const REQUESTS_PER_DAY = 3;

function rngFrom(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => {
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), h | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickOne = (arr, rnd) => arr[Math.floor(rnd() * arr.length) % arr.length];

const BASE_POOL = CROP_ORDER.slice();
const RARE_POOL = RARE_BREEDS.map(b => b.key);
const GIFT_POOL = Object.keys(CRAFT_GIFT_ITEMS);
function pickRare(rnd, used) {
  const pool = RARE_POOL.filter(k => !used.has(k));
  const src = pool.length ? pool : RARE_POOL;
  /* 희귀도 가중: R 50% · SR 35% · UR 15% */
  const roll = rnd();
  const want = roll < 0.5 ? 'R' : roll < 0.85 ? 'SR' : 'UR';
  const tier = src.filter(k => RARE_BY_KEY[k].rarity === want);
  const pick = pickOne(tier.length ? tier : src, rnd);
  used.add(pick);
  return pick;
}
function pickFresh(pool, rnd, used) {
  const left = pool.filter(k => !used.has(k));
  const pick = pickOne(left.length ? left : pool, rnd);
  used.add(pick);
  return pick;
}

function itemMeta(key) {
  if (CROPS[key]) return { key, name: CROPS[key].name, emoji: CROPS[key].emoji, sprite: null, kind: 'crop' };
  if (RARE_BY_KEY[key]) {
    const b = RARE_BY_KEY[key];
    return { key, name: b.name, emoji: b.emoji, sprite: b.sprite, kind: 'rare', rarity: b.rarity };
  }
  if (CRAFT_GIFT_ITEMS[key]) {
    const g = CRAFT_GIFT_ITEMS[key];
    return { key, name: g.name, emoji: g.emoji, sprite: null, kind: 'gift' };
  }
  return null;
}

function buildRequest(p, rnd, slot, kind, itemKey, now) {
  const meta = itemMeta(itemKey);
  if (!meta) return null;
  let need, rewards;
  if (meta.kind === 'crop') {
    need = 2 + Math.floor(rnd() * 3);                 // 2~4개
    const matKind = pickOne(['wood', 'seed', 'stone'], rnd);
    const matN = 6 + Math.floor(rnd() * 7);           // 6~12개
    rewards = { coins: 70 + need * 25, gems: rnd() < 0.3 ? 1 : 0, rareSeed: 0, mats: { [matKind]: matN } };
  } else if (meta.kind === 'rare') {
    need = 1;
    const rar = meta.rarity || 'R';
    rewards = {
      coins: rar === 'UR' ? 260 : rar === 'SR' ? 190 : 140,
      gems: rar === 'R' ? 1 : 2, rareSeed: 1,
      mats: { [pickOne(['wood', 'stone'], rnd)]: rar === 'UR' ? 12 : 8 }
    };
  } else {
    need = 1;
    rewards = { coins: 240 + Math.floor(rnd() * 81), gems: 2, rareSeed: 1 + Math.floor(rnd() * 2), mats: { wood: 6, stone: 6 } };
  }
  let requester;
  if (kind === 'npc') {
    const npcs = (p.npcs || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const npc = npcs.length ? npcs[Math.floor(rnd() * npcs.length) % npcs.length] : null;
    const t = npc ? templateOf(npc) : { name: '마을 이웃', emoji: '🏡', role: '주민', sprite: 'npc_rabbit' };
    requester = { kind: 'npc', npcId: npc ? npc.id : null, name: t.name, role: t.role, emoji: '🏡', sprite: t.sprite };
  } else if (kind === 'shop') {
    requester = { kind: 'shop', npcId: null, name: '포롱 상점', role: '상점', emoji: '🛒', sprite: 'shop' };
  } else {
    requester = { kind: 'townhall', npcId: null, name: '마을회관', role: '마을회관', emoji: '🏛', sprite: 'townhall' };
  }
  const id = `rq_${slot}_${meta.key}`;
  return {
    id, slot, kind, requester,
    itemKey: meta.key, itemName: meta.name, itemEmoji: meta.emoji, itemSprite: meta.sprite || null, itemKind: meta.kind,
    need, delivered: false, claimed: false, rewards, generatedAt: now
  };
}

function generate(p, date, now) {
  const rnd = rngFrom(`${p.seed || 0}|${date}|porong-requests`);
  const used = new Set();
  const list = [];
  // 1) 주민 NPC — 기본 작물 (누구나 바로 납품할 수 있는 쉬운 의뢰)
  list.push(buildRequest(p, rnd, 0, 'npc', pickFresh(BASE_POOL, rnd, used), now));
  // 2) 상점 — 기본 작물 또는 희귀 작물
  list.push(buildRequest(p, rnd, 1, 'shop', rnd() < 0.5 ? pickFresh(BASE_POOL, rnd, used) : pickRare(rnd, used), now));
  // 3) 마을회관 — 희귀 작물 또는 NPC 최애 선물
  list.push(buildRequest(p, rnd, 2, 'townhall', rnd() < 0.55 ? pickRare(rnd, used) : pickFresh(GIFT_POOL, rnd, used), now));
  return list.filter(Boolean);
}

function effectiveDate(p, now = Date.now()) {
  const shift = Math.max(0, Math.floor(Number(p.npcDayShift) || 0));
  return kstDate(new Date(now + shift * 86400000));
}

/** 오늘의 의뢰 3건을 보장한다 (날짜가 바뀌면 새로 생성) */
export function requestsOf(p, now = Date.now()) {
  const today = effectiveDate(p, now);
  if (!p.requests || typeof p.requests !== 'object' || p.requests.date !== today || !Array.isArray(p.requests.list) || p.requests.list.length !== REQUESTS_PER_DAY) {
    p.requests = { date: today, list: generate(p, today, now) };
  }
  return p.requests;
}

function haveOf(p, it) {
  if (it.itemKind === 'gift') return (p.gifts && p.gifts[it.itemKey]) || 0;
  const g = greenhouseOf(p);
  return (g.crops && g.crops[it.itemKey]) || 0;
}

function rewardText(rw) {
  const parts = [];
  if (rw.coins) parts.push(`🪙${rw.coins}`);
  if (rw.gems) parts.push(`✦${rw.gems}`);
  if (rw.rareSeed) parts.push(`🌰${rw.rareSeed}`);
  for (const [k, v] of Object.entries(rw.mats || {})) parts.push(`${k === 'wood' ? '🪵' : k === 'seed' ? '🌸' : '🪨'}${v}`);
  return parts.join(' ');
}

/** 화면용 오늘의 의뢰판 뷰 */
export function requestsView(p, now = Date.now()) {
  const rq = requestsOf(p, now);
  const items = rq.list.map(it => {
    const have = haveOf(p, it);
    return {
      ...it,
      have,
      canDeliver: !it.delivered && !it.claimed && have >= it.need,
      canClaim: it.delivered && !it.claimed,
      rewardText: rewardText(it.rewards)
    };
  });
  return {
    date: rq.date,
    total: items.length,
    completed: items.filter(i => i.delivered || i.claimed).length,
    claimed: items.filter(i => i.claimed).length,
    items
  };
}

export function deliverRequest(p, r, id, now = Date.now(), meViewFn = null) {
  const rq = requestsOf(p, now);
  const it = rq.list.find(x => x.id === String(id || ''));
  if (!it) return { ok: false, code: 'no-request', error: '그 의뢰는 오늘 접수되지 않았어요.' };
  if (it.claimed) return { ok: false, code: 'already-done', error: '이미 납품하고 보상까지 받은 의뢰예요.' };
  if (it.delivered) return { ok: false, code: 'already-delivered', error: '이미 납품했어요. 보상을 받아 주세요!' };
  const have = haveOf(p, it);
  if (have < it.need) {
    return { ok: false, code: 'lack', error: `${it.itemEmoji} ${it.itemName}이(가) 부족해요. (필요 ${it.need}개 · 보유 ${have}개)` };
  }
  const g = greenhouseOf(p);
  if (it.itemKind === 'gift') {
    p.gifts[it.itemKey] -= it.need;
    if (p.gifts[it.itemKey] <= 0) delete p.gifts[it.itemKey];
  } else {
    g.crops[it.itemKey] = (g.crops[it.itemKey] || 0) - it.need;
    if (g.crops[it.itemKey] <= 0) delete g.crops[it.itemKey];
  }
  it.delivered = true;
  const view = requestsView(p, now);
  return {
    ok: true,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meViewFn ? meViewFn(p) : null } },
      { toPlayer: p.id, msg: { t: 'requests', requests: view } },
      { toPlayer: p.id, msg: { t: 'toast', text: `📦 ${it.requester.name}에게 ${it.itemEmoji} ${it.itemName} ×${it.need} 납품 완료! 보상을 받아 주세요`, kind: 'good' } }
    ]
  };
}

export function claimRequest(p, r, id, now = Date.now(), meViewFn = null) {
  const rq = requestsOf(p, now);
  const it = rq.list.find(x => x.id === String(id || ''));
  if (!it) return { ok: false, code: 'no-request', error: '그 의뢰는 오늘 접수되지 않았어요.' };
  if (!it.delivered) return { ok: false, code: 'not-delivered', error: '먼저 납품을 완료해 주세요.' };
  if (it.claimed) return { ok: false, code: 'already-done', error: '이미 보상을 받은 의뢰예요.' };
  const rw = it.rewards;
  /* 황금 드래곤 코인 획득 +30% · 별빛 채집가/별빛 기사 별빛(보석) +15%/+25% */
  if (rw.coins) p.coins += coinGain(p, rw.coins);
  if (rw.gems) p.gems = (p.gems || 0) + Math.round(rw.gems * gemGainMul(p));
  if (rw.rareSeed) p.rareSeeds = (p.rareSeeds || 0) + rw.rareSeed;
  for (const [k, v] of Object.entries(rw.mats || {})) {
    if (!p.mats[k]) p.mats[k] = 0;
    p.mats[k] += v;
  }
  it.claimed = true;
  const view = requestsView(p, now);
  return {
    ok: true,
    reward: rw,
    events: [
      { toPlayer: p.id, msg: { t: 'you', me: meViewFn ? meViewFn(p) : null } },
      { toPlayer: p.id, msg: { t: 'requests', requests: view } },
      { toPlayer: p.id, msg: { t: 'toast', text: `📋 ${it.requester.name} 의뢰 완료! ${rewardText(rw)}`, kind: 'good' } }
    ]
  };
}

export function requestsMeta() {
  return { perDay: REQUESTS_PER_DAY, items: Object.keys(ITEM_INFO).concat(Object.keys(CRAFT_GIFT_ITEMS)) };
}
