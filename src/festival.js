/* 포롱 온실 마을 — 🎆 마을회관 주말 축제 & 28초 연속 불꽃놀이 (Phase 9)
   - 주말 저녁(금·토·일 18:00~24:00 KST)이 되면 마을 광장에 축제 등불이 켜지고 불꽃놀이를 즐길 수 있다 (자동)
   - 마을회관에서 마을 주인이 '지금 축제 시작' 을 누르면 언제든 수동 축제 시작(일정 시간 · 쿨다운)
   - 28초 · 47발 불꽃놀이 루프는 클라이언트의 PorongFireworks(public/fireworks.js) 가 그린다
   서버 권위(주말 저녁 판정 · 수동 축제 기간/쿨다운 · 마을 단위 브로드캐스트) */
import { kstDate, kstMinutes } from './dates.js';

const numEnv = (key, def, min, max) => {
  const n = Number(process.env[key]);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
};

export const FESTIVAL = {
  manualMs: Math.round(numEnv('FESTIVAL_MANUAL_SEC', 180, 1, 3600) * 1000),
  cooldownMs: Math.round(numEnv('FESTIVAL_COOLDOWN_SEC', 30, 0, 3600) * 1000),
  startMin: 18 * 60,          // 18:00
  endMin: 24 * 60,            // 24:00
  weekendDays: [5, 6, 0],     // 금(5) · 토(6) · 일(0)
  loopSec: 28,
  shots: 47,
  windowText: '금·토·일 18:00~24:00 (KST)',
  lanternSprite: 'festival_lantern'
};
const DAY_KO = ['일', '월', '화', '수', '목', '금', '토'];

/** KST 기준 날짜·요일·분 — now(ms) 를 받아 결정적으로 계산한다 */
export function kstClock(now = Date.now()) {
  const d = new Date(now);
  const ds = kstDate(d);
  const [y, m, dd] = ds.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
  return { date: ds, dow, dayName: DAY_KO[dow], mins: kstMinutes(d) };
}

export function isWeekendDay(now = Date.now()) {
  return FESTIVAL.weekendDays.includes(kstClock(now).dow);
}

/** 주말 저녁(금·토·일 18:00~24:00 KST) 인가 */
export function isWeekendEvening(now = Date.now()) {
  const c = kstClock(now);
  return FESTIVAL.weekendDays.includes(c.dow) && c.mins >= FESTIVAL.startMin && c.mins < FESTIVAL.endMin;
}

export function freshFestivalState() {
  return { manualUntil: 0, lastStartAt: 0, startedBy: null, startedByNick: null, shows: 0 };
}

export function ensureFestival(p) {
  if (!p.festival || typeof p.festival !== 'object' || Array.isArray(p.festival)) p.festival = freshFestivalState();
  const f = p.festival;
  if (!Number.isFinite(f.manualUntil) || f.manualUntil < 0) f.manualUntil = 0;
  if (!Number.isFinite(f.lastStartAt) || f.lastStartAt < 0) f.lastStartAt = 0;
  if (typeof f.startedBy !== 'string') f.startedBy = null;
  if (typeof f.startedByNick !== 'string') f.startedByNick = null;
  if (!Number.isFinite(f.shows) || f.shows < 0) f.shows = 0;
  return f;
}

export function festivalStatus(p, now = Date.now()) {
  ensureFestival(p);
  const c = kstClock(now);
  const auto = FESTIVAL.weekendDays.includes(c.dow) && c.mins >= FESTIVAL.startMin && c.mins < FESTIVAL.endMin;
  const manual = p.festival.manualUntil > now;
  const cooldownLeftMs = Math.max(0, (p.festival.lastStartAt || 0) + FESTIVAL.cooldownMs - now);
  return {
    active: auto || manual,
    auto,
    manual,
    weekend: FESTIVAL.weekendDays.includes(c.dow),
    dayName: c.dayName,
    date: c.date,
    manualUntil: manual ? p.festival.manualUntil : 0,
    remainingMs: manual ? Math.max(0, p.festival.manualUntil - now) : 0,
    cooldownLeftMs,
    startedBy: manual ? (p.festival.startedByNick || null) : null,
    shows: p.festival.shows || 0,
    windowText: FESTIVAL.windowText,
    loopSec: FESTIVAL.loopSec,
    shots: FESTIVAL.shots,
    lanternSprite: FESTIVAL.lanternSprite
  };
}

/** 마을 주인이 수동 축제를 시작한다 — 기간(manualMs) 동안 진행 · 마지막 시작 뒤 cooldownMs 쿨다운 */
export function festivalStart(owner, actor, now = Date.now()) {
  ensureFestival(owner);
  const st = festivalStatus(owner, now);
  if (st.cooldownLeftMs > 0) {
    const sec = Math.ceil(st.cooldownLeftMs / 1000);
    return { ok: false, code: 'cooldown', error: `🎆 축제는 ${sec}초 뒤에 다시 시작할 수 있어요.`, cooldownLeftMs: st.cooldownLeftMs };
  }
  if (st.manual) {
    const sec = Math.ceil(st.remainingMs / 1000);
    return { ok: false, code: 'already', error: `🎆 이미 축제가 진행 중이에요! (${sec}초 남음) 왼쪽 위 🎆 버튼으로 불꽃놀이를 즐겨 보세요.`, remainingMs: st.remainingMs };
  }
  owner.festival.manualUntil = now + FESTIVAL.manualMs;
  owner.festival.lastStartAt = now;
  owner.festival.startedBy = actor.id;
  owner.festival.startedByNick = actor.nick;
  owner.festival.shows = (owner.festival.shows || 0) + 1;
  return { ok: true, status: festivalStatus(owner, now), durationMs: FESTIVAL.manualMs };
}

export function festivalMeta() {
  return {
    windowText: FESTIVAL.windowText,
    weekendDays: FESTIVAL.weekendDays.slice(),
    startMin: FESTIVAL.startMin,
    endMin: FESTIVAL.endMin,
    loopSec: FESTIVAL.loopSec,
    shots: FESTIVAL.shots,
    manualMs: FESTIVAL.manualMs,
    cooldownMs: FESTIVAL.cooldownMs,
    lanternSprite: FESTIVAL.lanternSprite
  };
}
