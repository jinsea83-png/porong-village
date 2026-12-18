/* 포롱 온실 마을 — ✉️ 마을 우체국 · 타임캡슐 편지 (Phase 11 · 신규 3종 중 3)
   - 우체통 소품 · 광장 '포롱 우체국' · 마을회관 우체국 탭과 연동
   - 같은 시간에 접속하지 못한 친구·가족에게 비동기 편지 + 작은 선물(에스크로)을 남긴다 (sendLetter)
     → 받는 사람의 우편함(inbox)에 저장되고, 접속 중이면 바로 post-in, 오프라인이면 다음 접속 때 보인다
   - 7일 뒤 열리는 타임캡슐 편지 (buryCapsule → capsuleNote → openCapsule)
     · 마을(주인)에 묻고, 함께 있는 사람들이 한 줄씩 쪽지를 더한다. 열리는 시간이 지나면 함께 열어
       추억 기록(memories) · 방명록 · 참여자 모두에게 열림 편지를 남긴다
     · 테스트용 env: CAPSULE_OPEN_SEC (정한 초 뒤 열림) · CAPSULE_DAYS (기본 7)
     · env: POST_LETTERS_DAILY(10) · POST_PER_TARGET_DAILY(5) · POST_GIFTS_DAILY(5) · POST_GIFT_SAME_DAILY(3)
   서버 권위 순수 모듈. 이벤트 조립은 world.js, WS 연결은 server.js 가 맡는다. */
import crypto from 'node:crypto';
import { kstDate } from './dates.js';
import { checkChat } from './filter.js';
import { invCount, invAdd, invTake, itemMetaOf } from './cooking.js';

const numEnv = (key, def, min, max) => {
  const n = Number(process.env[key]);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
};
const uid = (p = 'pt') => p + '_' + crypto.randomUUID().slice(0, 8);
const cleanText = (raw, max) => String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export const POST = {
  letterTextMax: 140,
  capsuleTextMax: 120,
  capsuleTitleMax: 24,
  capsuleNotesMax: 6,
  inboxMax: 60,
  sentMax: 40,
  memoriesMax: 30,
  lettersDaily: Math.round(numEnv('POST_LETTERS_DAILY', 10, 1, 99)),
  perTargetDaily: Math.round(numEnv('POST_PER_TARGET_DAILY', 5, 1, 99)),
  giftDaily: Math.round(numEnv('POST_GIFTS_DAILY', 5, 1, 99)),
  giftSameTargetDaily: Math.round(numEnv('POST_GIFT_SAME_DAILY', 3, 1, 99)),
  giftQtyMax: 10,
  capsPerVillageMax: 12,
  giftKinds: ['crop', 'fish', 'gift', 'dish', 'seed'],
  giftKindKo: { crop: '작물', fish: '물고기', gift: '선물', dish: '요리', seed: '희귀 씨앗' },
  capsuleDays: Math.round(numEnv('CAPSULE_DAYS', 7, 0.001, 365)),
  repBury: 5,
  repOpen: 10,
  repGiftClaim: 1
};
/** 타임캡슐이 열리기까지의 시간(ms) — CAPSULE_OPEN_SEC 가 있으면 그 초를 우선한다(테스트) */
export function capsuleOpenMs() {
  const sec = Number(process.env.CAPSULE_OPEN_SEC);
  if (Number.isFinite(sec) && sec > 0) return Math.round(sec * 1000);
  return Math.round(POST.capsuleDays * 86400 * 1000);
}
export const POST_STAMPS = [
  { id: 'flower', name: '꽃씨 우표', emoji: '🌸' },
  { id: 'envelope', name: '봉투 우표', emoji: '✉️' },
  { id: 'capsule', name: '타임캡슐 우표', emoji: '⏳' },
  { id: 'sprout', name: '새싹 우표', emoji: '🌱' }
];

/* ---------- 상태 ---------- */
export function freshPostState() {
  return {
    inbox: [], sent: [], capsules: [], memories: [],
    counters: { lettersDate: '', letters: 0, byTarget: {}, giftDate: '', gifts: 0, giftByTarget: {} },
    stats: { lettersSent: 0, giftsSent: 0, capsulesBuried: 0, capsulesOpened: 0 }
  };
}
export function ensurePost(p) {
  if (!p.post || typeof p.post !== 'object' || Array.isArray(p.post)) p.post = freshPostState();
  const s = p.post;
  if (!Array.isArray(s.inbox)) s.inbox = [];
  if (!Array.isArray(s.sent)) s.sent = [];
  if (!Array.isArray(s.capsules)) s.capsules = [];
  if (!Array.isArray(s.memories)) s.memories = [];
  s.inbox = s.inbox.filter(e => e && typeof e.id === 'string' && typeof e.text === 'string');
  s.sent = s.sent.filter(e => e && typeof e.id === 'string');
  s.capsules = s.capsules.filter(c => c && typeof c.id === 'string' && Number.isFinite(c.openAt));
  for (const c of s.capsules) {
    if (!Array.isArray(c.buriedBy)) c.buriedBy = [];
    if (!Array.isArray(c.openedBy)) c.openedBy = [];
    if (!Array.isArray(c.notes)) c.notes = [];
    if (!Array.isArray(c.rewarded)) c.rewarded = [];
    if (typeof c.title !== 'string') c.title = '타임캡슐';
  }
  if (s.inbox.length > POST.inboxMax) s.inbox = s.inbox.slice(-POST.inboxMax);
  if (s.sent.length > POST.sentMax) s.sent = s.sent.slice(-POST.sentMax);
  if (s.memories.length > POST.memoriesMax) s.memories = s.memories.slice(-POST.memoriesMax);
  if (!s.counters || typeof s.counters !== 'object') s.counters = { lettersDate: '', letters: 0, byTarget: {}, giftDate: '', gifts: 0, giftByTarget: {} };
  const k = s.counters;
  if (typeof k.lettersDate !== 'string') k.lettersDate = '';
  if (!Number.isFinite(k.letters) || k.letters < 0) k.letters = 0;
  if (!k.byTarget || typeof k.byTarget !== 'object') k.byTarget = {};
  if (typeof k.giftDate !== 'string') k.giftDate = '';
  if (!Number.isFinite(k.gifts) || k.gifts < 0) k.gifts = 0;
  if (!k.giftByTarget || typeof k.giftByTarget !== 'object') k.giftByTarget = {};
  if (!s.stats || typeof s.stats !== 'object') s.stats = { lettersSent: 0, giftsSent: 0, capsulesBuried: 0, capsulesOpened: 0 };
  for (const key of ['lettersSent', 'giftsSent', 'capsulesBuried', 'capsulesOpened']) if (!Number.isFinite(s.stats[key]) || s.stats[key] < 0) s.stats[key] = 0;
  return s;
}

/* ---------- 일일 한도 ---------- */
function dailyCounters(p, now) {
  const s = ensurePost(p);
  const ds = kstDate(new Date(now));
  const k = s.counters;
  if (k.lettersDate !== ds) { k.lettersDate = ds; k.letters = 0; k.byTarget = {}; }
  if (k.giftDate !== ds) { k.giftDate = ds; k.gifts = 0; k.giftByTarget = {}; }
  return k;
}
export function postDailyView(p, now = Date.now()) {
  const k = dailyCounters(p, now);
  return {
    date: k.lettersDate,
    lettersUsed: k.letters, lettersLimit: POST.lettersDaily,
    perTargetLimit: POST.perTargetDaily,
    giftsUsed: k.gifts, giftsLimit: POST.giftDaily,
    giftSameTargetLimit: POST.giftSameTargetDaily,
    giftQtyMax: POST.giftQtyMax
  };
}

/* ---------- 선물 검증 ---------- */
function normalizeGift(p, gift) {
  if (!gift || typeof gift !== 'object') return { ok: true, gift: null };
  const kind = String(gift.kind || '');
  const key = String(gift.key || '');
  if (!POST.giftKinds.includes(kind)) return { ok: false, code: 'bad-gift', error: '선물로 보낼 수 없는 물건이에요.' };
  const qty = Math.floor(Number(gift.qty == null ? 1 : gift.qty));
  if (!Number.isInteger(qty) || qty < 1 || qty > POST.giftQtyMax) return { ok: false, code: 'bad-qty', error: `선물은 한 번에 1~${POST.giftQtyMax}개까지 보낼 수 있어요.` };
  const meta = itemMetaOf(kind, key);
  if (!meta) return { ok: false, code: 'bad-gift', error: '알 수 없는 선물이에요.' };
  const have = invCount(p, kind, key);
  if (have < qty) return { ok: false, code: 'no-item', error: `${meta.emoji} ${meta.name}이(가) 부족해요. (보유 ${have}개)` };
  return { ok: true, gift: { kind, key, qty, name: meta.name, emoji: meta.emoji } };
}

/* ---------- ✉️ 편지 보내기 ---------- */
/**
 * @param sender 보내는 플레이어
 * @param recipient 받는 플레이어 (오프라인 가능 · 같은 서버 상태면 누구나) — null 이면 실패
 * @param payload { text, gift?: {kind,key,qty}, replyTo?: {id, text} }
 */
export function sendLetter(sender, recipient, payload, now = Date.now()) {
  if (!recipient || !recipient.id) return { ok: false, code: 'no-friend', error: '받는 친구를 찾을 수 없어요. 친구 코드를 확인해 주세요.' };
  if (recipient.id === sender.id) return { ok: false, code: 'self', error: '나 자신에게는 편지를 보낼 수 없어요.' };
  const rawText = String(payload && payload.text != null ? payload.text : '');
  const cleaned = cleanText(rawText, POST.letterTextMax);
  const g = normalizeGift(sender, payload && payload.gift);
  if (!g.ok) return g;
  if (!cleaned && !g.gift) return { ok: false, code: 'empty', error: '편지 내용이나 선물 중 하나는 있어야 해요.' };
  let text = '';
  if (cleaned) {
    const chk = checkChat(cleaned);
    if (!chk.ok) return { ok: false, code: 'bad-text', error: chk.reason || '편지 내용을 확인해 주세요.' };
    text = cleanText(chk.text, POST.letterTextMax);
  }
  const re = ensurePost(recipient);
  if (re.inbox.length >= POST.inboxMax) {
    /* 가득 찬 우편함: 가장 오래된 '읽고 선물도 받은' 편지를 정리한다. 없으면 거절 */
    const idx = re.inbox.findIndex(e => e.readAt && (!e.gift || e.claimedAt));
    if (idx < 0) return { ok: false, code: 'inbox-full', error: `${recipient.nick} 님의 우편함이 가득 찼어요. 조금 뒤 다시 보내 주세요.` };
    re.inbox.splice(idx, 1);
  }
  const k = dailyCounters(sender, now);
  if (k.letters >= POST.lettersDaily) return { ok: false, code: 'letter-limit', error: `오늘 보낼 수 있는 편지는 ${POST.lettersDaily}통까지예요. 내일 다시 써요!` };
  const toCnt = k.byTarget[recipient.id] || 0;
  if (toCnt >= POST.perTargetDaily) return { ok: false, code: 'target-limit', error: `${recipient.nick} 님에게는 오늘 ${POST.perTargetDaily}통까지 보낼 수 있어요.` };
  if (g.gift) {
    if (k.gifts >= POST.giftDaily) return { ok: false, code: 'gift-limit', error: `오늘 보낼 수 있는 선물은 ${POST.giftDaily}개까지예요. 내일 다시 보내요!` };
    const gc = k.giftByTarget[recipient.id] || 0;
    if (gc >= POST.giftSameTargetDaily) return { ok: false, code: 'gift-target-limit', error: `${recipient.nick} 님에게는 오늘 선물을 ${POST.giftSameTargetDaily}번까지 보낼 수 있어요.` };
    if (!invTake(sender, g.gift.kind, g.gift.key, g.gift.qty)) return { ok: false, code: 'no-item', error: `${g.gift.emoji} ${g.gift.name}이(가) 부족해요.` };
    k.gifts += 1;
    k.giftByTarget[recipient.id] = gc + 1;
  }
  k.letters += 1;
  k.byTarget[recipient.id] = toCnt + 1;
  const id = uid('lt');
  const reply = payload && payload.replyTo && typeof payload.replyTo === 'object'
    ? { id: String(payload.replyTo.id || '').slice(0, 16), text: cleanText(payload.replyTo.text, 40) } : null;
  const entry = {
    id, kind: g.gift ? 'gift' : 'letter',
    fromId: sender.id, fromNick: sender.nick, fromCode: sender.friendCode || '',
    text, gift: g.gift || null, at: now, readAt: null, claimedAt: null,
    replyTo: reply && reply.text ? reply : null
  };
  re.inbox.push(entry);
  const s = ensurePost(sender);
  s.sent.push({ id, toId: recipient.id, toNick: recipient.nick, toCode: recipient.friendCode || '', text, gift: g.gift || null, at: now, readAt: null, kind: entry.kind });
  if (s.sent.length > POST.sentMax) s.sent.splice(0, s.sent.length - POST.sentMax);
  s.stats.lettersSent += 1;
  if (g.gift) s.stats.giftsSent += 1;
  return {
    ok: true, id, entry: { ...entry }, toNick: recipient.nick, toId: recipient.id, hasGift: !!g.gift,
    lettersUsed: k.letters, lettersLimit: POST.lettersDaily, toUsed: toCnt + 1, toLimit: POST.perTargetDaily,
    giftsUsed: k.gifts, giftsLimit: POST.giftDaily
  };
}

/* ---------- 받은 편지 읽기 · 선물 받기 · 정리 ---------- */
/** 읽음 처리 — resolvePlayer 를 넘기면 보낸 사람의 '보낸 편지'에도 읽음 표시가 남는다 */
export function readLetter(p, id, now = Date.now(), resolvePlayer = null) {
  const s = ensurePost(p);
  const e = s.inbox.find(x => x.id === String(id || ''));
  if (!e) return { ok: false, code: 'no-letter', error: '그 편지를 찾을 수 없어요.' };
  if (!e.readAt) {
    e.readAt = now;
    if (typeof resolvePlayer === 'function') {
      let sender = null;
      try { sender = resolvePlayer(e.fromId); } catch (err) { sender = null; }
      if (sender && sender.post) {
        const sent = ensurePost(sender).sent.find(x => x.id === e.id);
        if (sent && !sent.readAt) sent.readAt = now;
      }
    }
  }
  return { ok: true, entry: { ...e } };
}
export function claimGift(p, id, now = Date.now()) {
  const s = ensurePost(p);
  const e = s.inbox.find(x => x.id === String(id || ''));
  if (!e) return { ok: false, code: 'no-letter', error: '그 편지를 찾을 수 없어요.' };
  if (!e.gift) return { ok: false, code: 'no-gift', error: '이 편지에는 선물이 없어요.' };
  if (e.claimedAt) return { ok: false, code: 'already', error: '이미 받은 선물이에요.' };
  invAdd(p, e.gift.kind, e.gift.key, e.gift.qty);
  e.claimedAt = now;
  if (!e.readAt) e.readAt = now;
  return { ok: true, gift: { ...e.gift }, id: e.id, entry: { ...e } };
}
export function deleteLetter(p, id) {
  const s = ensurePost(p);
  const at = s.inbox.findIndex(x => x.id === String(id || ''));
  if (at < 0) return { ok: false, code: 'no-letter', error: '그 편지를 찾을 수 없어요.' };
  const e = s.inbox[at];
  if (e.gift && !e.claimedAt) return { ok: false, code: 'gift-unclaimed', error: '받지 않은 선물이 있어요. 선물을 먼저 받아 주세요!' };
  s.inbox.splice(at, 1);
  return { ok: true, id: e.id };
}

/* ---------- ⏳ 타임캡슐 편지 ---------- */
export function capsulePublic(c, now = Date.now()) {
  return {
    id: c.id, title: c.title, buriedBy: c.buriedBy.map(x => ({ ...x })), buriedAt: c.buriedAt, openAt: c.openAt,
    ready: now >= c.openAt, opened: !!c.openedAt, openedAt: c.openedAt || null,
    openedBy: (c.openedBy || []).map(x => ({ ...x })), notesCount: (c.notes || []).length,
    notes: c.openedAt ? (c.notes || []).map(n => ({ ...n })) : [],
    text: c.openedAt ? c.text : '',
    remainingMs: Math.max(0, c.openAt - now), remainingDays: Math.max(0, Math.ceil((c.openAt - now) / 86400000)),
    days: POST.capsuleDays
  };
}
export function capsuleList(owner, now = Date.now()) {
  const s = ensurePost(owner);
  return s.capsules.map(c => capsulePublic(c, now)).sort((a, b) => b.buriedAt - a.buriedAt);
}
export function capsuleReadyCount(owner, now = Date.now()) {
  if (!owner || !owner.post) return 0;
  return (owner.post.capsules || []).filter(c => !c.openedAt && now >= c.openAt).length;
}
/** 이 마을에 타임캡슐을 묻는다 — 마을 주인(owner)의 기록에 보관 */
export function buryCapsule(owner, actor, payload, now = Date.now()) {
  const s = ensurePost(owner);
  if (s.capsules.length >= POST.capsPerVillageMax && s.capsules.every(c => c.openedAt)) {
    /* 다 연 캡슐이 가득 차면 가장 오래된 '다 연' 캡슐부터 정리 */
    const idx = s.capsules.findIndex(c => c.openedAt);
    if (idx >= 0) s.capsules.splice(idx, 1);
  }
  if (s.capsules.length >= POST.capsPerVillageMax) return { ok: false, code: 'limit', error: `타임캡슐은 마을에 ${POST.capsPerVillageMax}개까지 묻을 수 있어요. 먼저 열어 봐요!` };
  const title = cleanText(payload && payload.title, POST.capsuleTitleMax) || `${actor.nick}의 타임캡슐`;
  const text = cleanText(payload && payload.text, POST.capsuleTextMax);
  if (!text) return { ok: false, code: 'empty', error: '타임캡슐에 넣을 편지를 써 주세요!' };
  const chk = checkChat(text);
  if (!chk.ok) return { ok: false, code: 'bad-text', error: chk.reason || '내용을 확인해 주세요.' };
  const chkTitle = checkChat(title);
  if (!chkTitle.ok) return { ok: false, code: 'bad-text', error: chkTitle.reason || '제목을 확인해 주세요.' };
  const openAt = now + capsuleOpenMs();
  const c = {
    id: uid('cp'), title: cleanText(chkTitle.text, POST.capsuleTitleMax), text: cleanText(chk.text, POST.capsuleTextMax),
    buriedBy: [{ id: actor.id, nick: actor.nick, at: now }], buriedAt: now, openAt,
    openedAt: null, openedBy: [], notes: [], rewarded: []
  };
  s.capsules.push(c);
  s.stats.capsulesBuried += 1;
  return { ok: true, capsule: capsulePublic(c, now), openMs: capsuleOpenMs(), days: POST.capsuleDays };
}
/** 함께 있는 사람이 봉인된 캡슐에 한 줄 쪽지 더하기 (1인 1줄 · 최대 6줄 · 열리기 전까지) */
export function addCapsuleNote(owner, actor, capsuleId, text, now = Date.now()) {
  const s = ensurePost(owner);
  const c = s.capsules.find(x => x.id === String(capsuleId || ''));
  if (!c) return { ok: false, code: 'no-capsule', error: '그 타임캡슐을 찾을 수 없어요.' };
  if (c.openedAt) return { ok: false, code: 'opened', error: '이미 열린 타임캡슐이에요.' };
  if (now >= c.openAt) return { ok: false, code: 'ready', error: '이미 열 수 있는 타임캡슐이에요! 바로 열어 보세요.' };
  if (c.notes.some(n => n.id === actor.id)) return { ok: false, code: 'already', error: '이미 이 캡슐에 한 줄을 남겼어요.' };
  if (c.notes.length >= POST.capsuleNotesMax) return { ok: false, code: 'full', error: `쪽지는 ${POST.capsuleNotesMax}줄까지 넣을 수 있어요.` };
  const t = cleanText(text, POST.capsuleTextMax);
  if (!t) return { ok: false, code: 'empty', error: '쪽지 내용을 써 주세요.' };
  const chk = checkChat(t);
  if (!chk.ok) return { ok: false, code: 'bad-text', error: chk.reason || '내용을 확인해 주세요.' };
  c.notes.push({ id: actor.id, nick: actor.nick, text: cleanText(chk.text, POST.capsuleTextMax), at: now });
  return { ok: true, capsule: capsulePublic(c, now), note: c.notes[c.notes.length - 1] };
}
/**
 * 타임캡슐 열기 — openAt 이 지났을 때만. 참여자(묻은 사람 + 쪽지 쓴 사람) 모두에게 열림 편지가 우편함으로 간다.
 * @param resolvePlayer id → 플레이어 객체(오프라인 포함 · 상태 저장소에서 찾음) 또는 null
 */
export function openCapsule(owner, actor, capsuleId, resolvePlayer, now = Date.now()) {
  const s = ensurePost(owner);
  const c = s.capsules.find(x => x.id === String(capsuleId || ''));
  if (!c) return { ok: false, code: 'no-capsule', error: '그 타임캡슐을 찾을 수 없어요.' };
  if (now < c.openAt) {
    const left = Math.max(0, c.openAt - now);
    return { ok: false, code: 'not-ready', error: `아직 봉인 중이에요! ${capsuleLeftText(left)} 남았어요.`, remainingMs: left };
  }
  if (c.openedAt) return { ok: true, already: true, capsule: capsulePublic(c, now), entry: null, granted: [] };
  c.openedAt = now;
  c.openedBy = [{ id: actor.id, nick: actor.nick, at: now }];
  const participants = [];
  const seen = new Set();
  for (const p of [...c.buriedBy, ...c.notes.map(n => ({ id: n.id, nick: n.nick }))]) {
    if (!p || seen.has(p.id)) continue;
    seen.add(p.id); participants.push({ id: p.id, nick: p.nick });
  }
  const granted = [];
  const line = `⏳ ${POST.capsuleDays}일 전 묻어 둔 타임캡슐 '${c.title}'이(가) 열렸어요! "${c.text}"`;
  for (const pt of participants) {
    let pl = null;
    try { pl = typeof resolvePlayer === 'function' ? resolvePlayer(pt.id) : null; } catch (e) { pl = null; }
    if (!pl) continue;
    if (!pl.post) continue;
    if (pl.post.capsules !== s.capsules) {
      /* 다른 사람의 우편함에 열림 알림 편지 도착 */
      const ps = ensurePost(pl);
      if (ps.inbox.length >= POST.inboxMax) {
        const idx = ps.inbox.findIndex(e => e.readAt && (!e.gift || e.claimedAt));
        if (idx >= 0) ps.inbox.splice(idx, 1);
      }
      ps.inbox.push({
        id: uid('lt'), kind: 'capsule', fromId: actor.id, fromNick: actor.nick, fromCode: actor.friendCode || '',
        text: line, gift: null, at: now, readAt: null, claimedAt: null, replyTo: null, capsuleId: c.id, capsuleTitle: c.title
      });
    }
    granted.push({ id: pl.id, nick: pl.nick });
  }
  const mem = {
    id: uid('mm'), capsuleId: c.id, title: c.title, at: now,
    buriedBy: c.buriedBy.map(x => ({ ...x })), openedBy: { id: actor.id, nick: actor.nick },
    participants, notesCount: c.notes.length, text: c.text
  };
  s.memories.push(mem);
  if (s.memories.length > POST.memoriesMax) s.memories.splice(0, s.memories.length - POST.memoriesMax);
  s.stats.capsulesOpened += 1;
  return {
    ok: true, already: false, capsule: capsulePublic(c, now), memory: { ...mem }, participants, granted,
    line, openedBy: { id: actor.id, nick: actor.nick }
  };
}
export function capsuleLeftText(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  if (totalSec <= 0) return '지금!';
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}일 ${h}시간`;
  if (h > 0) return `${h}시간 ${m}분`;
  if (m > 0) return `${m}분 ${s}초`;
  return `${s}초`;
}

/* ---------- 뷰 · 메타 ---------- */
export function postSummary(p, now = Date.now()) {
  const s = ensurePost(p);
  return {
    unread: s.inbox.filter(e => !e.readAt).length,
    unclaimedGifts: s.inbox.filter(e => e.gift && !e.claimedAt).length,
    inboxCount: s.inbox.length,
    capsuleReady: capsuleReadyCount(p, now),
    capsuleCount: s.capsules.length
  };
}
/** 내 우편함 전체 뷰 (post 요청에 응답) — 내가 산 타임캡슐의 공개 정보 포함 */
export function postView(p, now = Date.now()) {
  const s = ensurePost(p);
  return {
    inbox: s.inbox.slice().reverse().map(e => ({ ...e })),
    sent: s.sent.slice().reverse().map(e => ({ ...e, read: !!e.readAt })),
    capsules: capsuleList(p, now),
    memories: s.memories.slice(-12).reverse().map(m => ({ ...m })),
    daily: postDailyView(p, now),
    summary: postSummary(p, now),
    capsuleDays: POST.capsuleDays,
    capsuleOpenMs: capsuleOpenMs()
  };
}
export function postMeta() {
  return {
    limits: {
      letterTextMax: POST.letterTextMax, capsuleTextMax: POST.capsuleTextMax, capsuleTitleMax: POST.capsuleTitleMax,
      capsuleNotesMax: POST.capsuleNotesMax, inboxMax: POST.inboxMax, capsPerVillageMax: POST.capsPerVillageMax,
      lettersDaily: POST.lettersDaily, perTargetDaily: POST.perTargetDaily, giftDaily: POST.giftDaily,
      giftSameTargetDaily: POST.giftSameTargetDaily, giftQtyMax: POST.giftQtyMax, capsuleDays: POST.capsuleDays
    },
    giftKinds: POST.giftKinds, giftKindKo: POST.giftKindKo,
    stamps: POST_STAMPS
  };
}
