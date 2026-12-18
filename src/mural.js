/* 포롱 온실 마을 — 🎨 광장 벽화 (협동 C2)
   - 마을회관/광장에 16×10 격자 벽화판 — 같은 마을에 있는 사람들이 팔레트 12색으로 실시간 공동 색칠(mural_paint)
   - 오늘의 주제 제안(매일 KST 날짜로 바뀜) · 완성/저장 시 방명록·벽화 앨범에 기록 */
import crypto from 'node:crypto';
import { kstDate } from './dates.js';

export const MURAL_W = 16;
export const MURAL_H = 10;
export const MURAL_CELLS = MURAL_W * MURAL_H;   // 160
export const MURAL_SITE = { x: 27, y: 20 };      // 광장 북동쪽 모서리 (마을회관·광장 곁)

/* 팔레트 12색 — char 는 격자 문자열에 저장되는 한 글자 코드 */
export const MURAL_PALETTE = [
  { i: 0, c: '0', hex: '#ffffff', name: '크림' },
  { i: 1, c: '1', hex: '#f3d36b', name: '노랑' },
  { i: 2, c: '2', hex: '#f2a65a', name: '주황' },
  { i: 3, c: '3', hex: '#e8655a', name: '빨강' },
  { i: 4, c: '4', hex: '#f08fb4', name: '분홍' },
  { i: 5, c: '5', hex: '#b07cd8', name: '보라' },
  { i: 6, c: '6', hex: '#6b8fe0', name: '파랑' },
  { i: 7, c: '7', hex: '#5fc4d8', name: '하늘' },
  { i: 8, c: '8', hex: '#7fc86a', name: '연두' },
  { i: 9, c: '9', hex: '#3f9a6a', name: '초록' },
  { i: 10, c: 'a', hex: '#8a5a36', name: '나무' },
  { i: 11, c: 'b', hex: '#3a2a1e', name: '먹갈색' }
];
export const MURAL_COLOR_CHARS = MURAL_PALETTE.map(p => p.c);
export const MURAL_EMPTY = '.';

/* 오늘의 주제 제안 — 날짜로 매일 하나씩 돌아가며 바뀐다 */
export const MURAL_THEMES = [
  { id: 'spring_garden', title: '봄꽃 정원', emoji: '🌸', hint: '분홍·연두로 꽃과 새싹을 그려 보세요' },
  { id: 'summer_sea', title: '여름 바다', emoji: '🌊', hint: '하늘·파랑으로 파도와 물고기를 그려요' },
  { id: 'night_stars', title: '별빛 밤하늘', emoji: '🌙', hint: '먹갈색 밤하늘에 노란 별을 찍어 보세요' },
  { id: 'autumn_forest', title: '가을 숲', emoji: '🍁', hint: '주황·나무색으로 단풍잎을 그려요' },
  { id: 'winter_snow', title: '겨울 눈마을', emoji: '❄️', hint: '크림·하늘색으로 눈사람과 집을 그려요' },
  { id: 'our_village', title: '우리 마을', emoji: '🏡', hint: '온실·집·종탑을 자유롭게 그려 보세요' },
  { id: 'picnic', title: '소풍 가는 날', emoji: '🧺', hint: '초록 풀밭 위 피크닉을 그려요' },
  { id: 'sunflower', title: '해바라기 밭', emoji: '🌻', hint: '노랑·초록으로 해바라기를 가득!' },
  { id: 'rainbow', title: '무지개 언덕', emoji: '🌈', hint: '일곱 색을 골고루 써서 무지개를 그려요' },
  { id: 'fishing', title: '개울의 물고기', emoji: '🐟', hint: '하늘색 물결에 알록달록 물고기를!' },
  { id: 'butterfly', title: '나비와 꿀벌', emoji: '🦋', hint: '분홍·보라 나비와 노란 꿀벌을 그려요' },
  { id: 'friends', title: '함께 노는 친구들', emoji: '🤝', hint: '마을 친구들의 얼굴을 그려 보세요' }
];

function dateHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
  return h;
}
export function themeForDate(d = new Date()) {
  const ds = kstDate(d);
  const [y, m, day] = ds.split('-').map(Number);
  const dayNum = Math.floor(Date.UTC(y, m - 1, day) / 86400000);
  const idx = ((dayNum % MURAL_THEMES.length) + MURAL_THEMES.length) % MURAL_THEMES.length;
  return { ...MURAL_THEMES[idx], date: ds };
}
function kstDateTime(d = new Date()) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${date} ${time}`;
}
export function muralEmptyCells() { return MURAL_EMPTY.repeat(MURAL_CELLS); }

export function freshMuralState(now = Date.now()) {
  const th = themeForDate(new Date(now));
  return {
    w: MURAL_W, h: MURAL_H, cells: muralEmptyCells(), theme: th, date: th.date,
    painters: {}, updatedAt: 0, completedAt: 0, savedAt: 0, album: []
  };
}
export function ensureMural(p, now = Date.now()) {
  if (!p.mural || typeof p.mural !== 'object') p.mural = freshMuralState(now);
  const m = p.mural;
  if (typeof m.cells !== 'string' || m.cells.length !== MURAL_CELLS) m.cells = muralEmptyCells();
  const valid = new Set([...MURAL_COLOR_CHARS, MURAL_EMPTY]);
  m.cells = m.cells.split('').map(ch => (valid.has(ch) ? ch : MURAL_EMPTY)).join('');
  if (!m.theme || !m.theme.title) m.theme = themeForDate(new Date(now));
  if (!m.painters || typeof m.painters !== 'object' || Array.isArray(m.painters)) m.painters = {};
  if (!Array.isArray(m.album)) m.album = [];
  m.w = MURAL_W; m.h = MURAL_H;
  if (!Number.isFinite(m.updatedAt)) m.updatedAt = 0;
  if (!Number.isFinite(m.completedAt)) m.completedAt = 0;
  if (!Number.isFinite(m.savedAt)) m.savedAt = 0;
  return m;
}
function filledCount(cells) {
  let n = 0;
  for (let i = 0; i < cells.length; i++) if (cells[i] !== MURAL_EMPTY) n++;
  return n;
}
export function muralView(p, now = Date.now()) {
  const m = ensureMural(p, now);
  const today = themeForDate(new Date(now));
  const painters = Object.entries(m.painters || {}).map(([id, v]) => ({ id, nick: v.nick, count: v.count || 0 })).sort((a, b) => b.count - a.count);
  return {
    w: m.w, h: m.h, cells: m.cells, theme: m.theme, todayTheme: today, date: m.date,
    painters, painterCount: painters.length,
    filled: filledCount(m.cells), total: MURAL_CELLS,
    completed: !!m.completedAt, completedAt: m.completedAt || 0, updatedAt: m.updatedAt || 0, savedAt: m.savedAt || 0,
    album: (m.album || []).slice().reverse(),
    site: MURAL_SITE
  };
}
export function muralMeta() {
  return { w: MURAL_W, h: MURAL_H, total: MURAL_CELLS, palette: MURAL_PALETTE, themes: MURAL_THEMES, todayTheme: themeForDate(), site: MURAL_SITE };
}

function albumEntry(m, actor, now, flags) {
  const date = kstDateTime(new Date(now));
  const painters = Object.entries(m.painters || {}).map(([, v]) => ({ nick: v.nick, count: v.count || 0 })).sort((a, b) => b.count - a.count);
  return {
    id: 'mv_' + crypto.randomUUID().slice(0, 8), at: now, date,
    theme: m.theme, cells: m.cells, filled: filledCount(m.cells), total: MURAL_CELLS,
    painters, byNick: actor?.nick || '', completed: !!flags.completed, saved: !!flags.saved
  };
}

/** 공동 색칠 — cells: [{ i, c }] (c: 색 index 0..11 또는 -1/'.' 지우개). 한 번에 최대 48칸 */
export function muralApplyPaint(owner, actor, cells, now = Date.now()) {
  const m = ensureMural(owner, now);
  if (!Array.isArray(cells) || !cells.length) return { ok: false, code: 'empty', error: '색칠할 칸을 골라 주세요.' };
  if (cells.length > 48) return { ok: false, code: 'too-many', error: '한 번에 너무 많은 칸을 칠했어요.' };
  const arr = m.cells.split('');
  let changed = 0;
  for (const it of cells) {
    const i = Number(it.i);
    if (!Number.isInteger(i) || i < 0 || i >= MURAL_CELLS) continue;
    let ch = MURAL_EMPTY;
    if (it.c !== null && it.c !== undefined && it.c !== -1 && it.c !== '.' && it.c !== 'erase') {
      const ci = Number(it.c);
      if (!Number.isInteger(ci) || ci < 0 || ci >= MURAL_PALETTE.length) continue;
      ch = MURAL_COLOR_CHARS[ci];
    }
    if (arr[i] !== ch) { arr[i] = ch; changed += 1; }
  }
  m.cells = arr.join('');
  m.updatedAt = now;
  if (changed > 0) {
    const pr = m.painters[actor.id] || (m.painters[actor.id] = { nick: actor.nick, count: 0 });
    pr.nick = actor.nick;
    pr.count += changed;
  }
  const filled = filledCount(m.cells);
  let completedNow = false;
  let entry = null;
  if (filled >= MURAL_CELLS && !m.completedAt) {
    m.completedAt = now;
    completedNow = true;
    entry = albumEntry(m, actor, now, { completed: true, saved: false });
    m.album.push(entry);
    if (m.album.length > 16) m.album.splice(0, m.album.length - 16);
  }
  return { ok: true, changed, filled, total: MURAL_CELLS, completedNow, completed: !!m.completedAt, entry, view: muralView(owner, now) };
}

/** 벽화 저장 — 지금 그림을 벽화 앨범에 남긴다 (방명록 기록은 호출부에서) */
export function muralSaveSnapshot(owner, actor, now = Date.now()) {
  const m = ensureMural(owner, now);
  const filled = filledCount(m.cells);
  if (!filled) return { ok: false, code: 'empty', error: '아직 아무것도 그리지 않았어요. 색을 칠한 뒤 저장해 주세요!' };
  m.savedAt = now;
  const entry = albumEntry(m, actor, now, { completed: !!m.completedAt, saved: true });
  m.album.push(entry);
  if (m.album.length > 16) m.album.splice(0, m.album.length - 16);
  return { ok: true, entry, filled, completed: !!m.completedAt, view: muralView(owner, now) };
}
