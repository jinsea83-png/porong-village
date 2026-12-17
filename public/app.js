/* =========================================================
   포롱 온실 마을 — 클라이언트
   Canvas 2D 아이소메트릭 도트 마을 · WebSocket 실시간 · 3테마
   ========================================================= */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- 강제 가로모드 (세로 화면에서도 90° 돌려 가로 무대) ----------
   세로 화면(폰·좁은 창)에서는 #app 을 90° 회전해 가로 무대(100dvh × 100dvw)로 보여 준다.
   화면(clientX/clientY) 좌표와 무대(스테이지) 로컬 좌표를 서로 바꿔 주는 함수들. */
const FORCE_LANDSCAPE_MAX_W = 768;
function isCoarsePointer() {
  return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
}
function shouldForceLandscape() {
  return window.innerHeight > window.innerWidth && (window.innerWidth <= FORCE_LANDSCAPE_MAX_W || isCoarsePointer());
}
function isForcedLandscape() {
  return document.documentElement.classList.contains('forced-landscape');
}
function syncOrientationMode() {
  const want = shouldForceLandscape();
  if (want !== isForcedLandscape()) document.documentElement.classList.toggle('forced-landscape', want);
  return want;
}
/** 화면 좌표 → 무대 로컬 좌표 (회전 중에는 rotate(90deg) 의 역변환) */
function viewportToLocal(vx, vy) {
  if (!isForcedLandscape()) return { x: vx, y: vy };
  const app = document.getElementById('app');
  if (!app) return { x: vx, y: vy };
  const r = app.getBoundingClientRect();
  // 로컬 (lx, ly) → 화면 (r.left + r.width - ly, r.top + lx)
  return { x: vy - r.top, y: r.left + r.width - vx };
}
/** 무대 로컬 좌표 → 화면 좌표 */
function localToViewport(lx, ly) {
  if (!isForcedLandscape()) return { x: lx, y: ly };
  const app = document.getElementById('app');
  if (!app) return { x: lx, y: ly };
  const r = app.getBoundingClientRect();
  return { x: r.left + r.width - ly, y: r.top + lx };
}
/** 캔버스의 레이아웃 상자 — CSS 변환(회전)과 무관한 로컬 크기 */
function stageBox() {
  return { left: 0, top: 0, width: Math.max(1, canvas.clientWidth || window.innerWidth), height: Math.max(1, canvas.clientHeight || window.innerHeight) };
}

/* 24×24 타일 (576타일) — 한 화면에 다 담는 캔버스 논리 크기 820×520 */
const MAP_N = 24, MAP_TILES = MAP_N * MAP_N, BLOCK = 3, TW = 32, TH = 16, ZS = 7, CLIFF = 18;
const CW = 820, CH = 520, OX = 410, OY = 62;
const GH_TILES = [[11, 11], [12, 11], [11, 12], [12, 12]];
const GH_CX = 11.5, GH_CY = 11.5;
const START = { x: 10.5, y: 13.5 };
const ZOOM = { min: 0.45, max: 2.5, defMobile: 1.7 };
const STORAGE = { token: 'porong_token', theme: 'porong_theme', room: 'porong_room', profile: 'porong_profile' };
const STYLE_GLYPH = { gardener: '🌿', florist: '🌸', traveler: '🧢', leaf: '🍃', slime: '💚', mushroom: '🍄', fox: '🦊' };
const STYLE_LABEL = { gardener: '정원사', florist: '꽃지기', traveler: '나그네', leaf: '잎새', slime: '새싹 슬라임', mushroom: '버섯 요정', fox: '아기 여우' };
const NICK_SUGGESTIONS = ['포롱이', '민들레', '해바라기', '구름', '이슬', '단풍', '별빛', '바람'];

/* ---------- 상태 ---------- */
const S = {
  token: null, me: null, room: null, players: [], place: null, village: null,
  chats: [], presence: [], tool: null, blockSel: null, pending: null,
  theme: 'default', auto: true, lang: 'ko',
  pos: { x: START.x, y: START.y }, dir: 'down', path: [], moving: false, lastMove: 0,
  remotes: new Map(), emotes: new Map(), scoutPos: new Map(),
  serverOffset: 0,
  ws: null, connected: false, joinBusy: false, unread: 0,
  zoom: 1, cam: { x: CW / 2, y: CH / 2 }, maxPlayers: 8, panel: null,
  treeCd: {}, floats: [],
  lastTs: 0, raf: 0
};
const MAT_ICON = { wood: { icon: '🪵', name: '목재' }, seed: { icon: '🌸', name: '꽃씨' }, stone: { icon: '🪨', name: '돌' } };

/* ---------- 테마 팔레트 ----------
   기본 팔레트는 시안(downloads/porong-landscape-mockup-1-clean.png)에서 직접 뽑은 색:
   풀밭 #a2ae4e·#7e964e·#667c44, 물 #5aa8b4·#4e94a6·#356f83,
   흙·나무 #a27242·#8a5a36·#66422a·#5a361e, 크림 HUD #f8e7c7, 윤곽 #362a1e */
const SOIL_WARM = { lip: '#7e964e', lip2: '#aebc58', soil1: '#a27242', soil2: '#7e5a36', soil3: '#5a361e', soilEdge: '#3a2415', pebble: '#cbad6f' };
const PALETTES = {
  default: {
    edge: 'rgba(54,42,30,.34)',
    outline: '#362a1e',
    patternAlpha: 0.5,
    kinds: {
      g: Object.assign({
        top: '#a2ae4e', top2: '#b4c058', bot: '#8fa448', dark: '#7e964e', deep: '#667c44',
        blade: '#b9c65c', flower: '#f48fb1', flower2: '#fff1c9', flowerDark: '#c95f86', clover: '#5f8f3a'
      }, SOIL_WARM),
      s: Object.assign({
        top: '#d9c083', top2: '#ead49b', bot: '#c9ae6f', dark: '#b89a5c', deep: '#a3854c', pebble: '#c6a973'
      }, SOIL_WARM, { lip: '#a9b657', lip2: '#c8d26b', soil1: '#b27a45', soil2: '#8a5a36', soil3: '#66422a', soilEdge: '#44291a' }),
      p: Object.assign({
        top: '#cbad6f', top2: '#dcc086', bot: '#b49763', seam: '#8c6a43', nail: '#5a361e', dark: '#a27242', deep: '#7e5a36'
      }, SOIL_WARM, { lip: '#93a34c', lip2: '#b6c25c', soil1: '#966642', soil2: '#754c2c', soil3: '#54351d', soilEdge: '#36200f' }),
      f: Object.assign({
        top: '#a27242', top2: '#b8844e', bot: '#8a5a36', furrow: '#66422a', leaf: '#6fae3f',
        flower: '#ff6f9c', flower2: '#ffd166', flower3: '#fff7e0', dark: '#7e5a36', deep: '#5a361e'
      }, SOIL_WARM, { lip: '#93a34c', lip2: '#b6c25c', soil1: '#966642', soil2: '#754c2c', soil3: '#54351d', soilEdge: '#36200f' }),
      w: Object.assign({
        top: '#5aa8b4', top2: '#79c2cd', bot: '#4e94a6', dark: '#428394', deep: '#356f83', foam: '#e9f8fb'
      }, SOIL_WARM, { lip: '#8ecfd8', lip2: '#c4ecf2', soil1: '#8a6240', soil2: '#6e4a2e', soil3: '#51341f', soilEdge: '#33200f', pebble: '#b49763' })
    }
  },
  cba: {
    edge: 'rgba(18,58,77,.40)',
    outline: '#123a4d',
    patternAlpha: 0.85,
    kinds: {
      g: Object.assign({
        top: '#93e2f4', top2: '#c8f4fc', bot: '#7dd3ea', dark: '#61c0da', deep: '#4ba9c6',
        blade: '#7fd8ec', flower: '#ffd35c', flower2: '#fff8e2', flowerDark: '#e0a72f', clover: '#5fbdd4'
      }, SOIL_WARM, { lip: '#8ecfe0', lip2: '#c3eef8', soil1: '#9a8a72', soil2: '#7d6d59', soil3: '#655744', soilEdge: '#4a3f31', pebble: '#c0b49c' }),
      s: Object.assign({
        top: '#fffaf0', top2: '#fffef9', bot: '#f6ecd6', dark: '#e6d6b4', deep: '#d3c09a', pebble: '#cdb992'
      }, SOIL_WARM, { lip: '#e8e2c6', lip2: '#fbf7e8', soil1: '#d9c9a2', soil2: '#c2ae87', soil3: '#a8946f', soilEdge: '#82704f', pebble: '#efe6cd' }),
      p: Object.assign({
        top: '#f7e8bd', top2: '#fff7dc', bot: '#ecd8a8', seam: '#bfa066', nail: '#8f713f', dark: '#d8bd8a', deep: '#bda069'
      }, SOIL_WARM, { lip: '#dcd6a8', lip2: '#f6f2d2', soil1: '#cbb489', soil2: '#b0996f', soil3: '#937e58', soilEdge: '#6f5d3d', pebble: '#e3d7b8' }),
      f: Object.assign({
        top: '#b98a5a', top2: '#c99a6a', bot: '#a3764a', furrow: '#7d5330', leaf: '#6fc3d4',
        flower: '#ffd35c', flower2: '#ff9f43', flower3: '#fff8e6', dark: '#96683f', deep: '#7a5230'
      }, SOIL_WARM, { lip: '#9fb7bd', lip2: '#d3e6ea', soil1: '#bd9d76', soil2: '#a0805c', soil3: '#826745', soilEdge: '#5f4a30' }),
      w: Object.assign({
        top: '#4a97cc', top2: '#79badf', bot: '#3a82b6', dark: '#28699a', deep: '#1a527d', foam: '#dff1ff'
      }, SOIL_WARM, { lip: '#64a8d6', lip2: '#b6dcf3', soil1: '#6f6a5d', soil2: '#585448', soil3: '#454236', soilEdge: '#33302a', pebble: '#9a978a' })
    }
  },
  cbb: {
    edge: 'rgba(43,29,20,.55)',
    outline: '#2b1d14',
    patternAlpha: 0.95,
    kinds: {
      g: Object.assign({
        top: '#39a79b', top2: '#55c1b4', bot: '#2f9287', dark: '#247c72', deep: '#1b655d',
        blade: '#46b4a5', flower: '#ffd166', flower2: '#ffeec2', flowerDark: '#d9a02f', clover: '#2c9488'
      }, SOIL_WARM, { lip: '#2f9587', lip2: '#57c4b6', soil1: '#8a6a4e', soil2: '#6f5339', soil3: '#57402b', soilEdge: '#3d2d1e', pebble: '#b79571' }),
      s: Object.assign({
        top: '#fffaf0', top2: '#fffef9', bot: '#f4ebd6', dark: '#e2d3b2', deep: '#cdbc96', pebble: '#c6b189'
      }, SOIL_WARM, { lip: '#e6dbbd', lip2: '#fbf5e4', soil1: '#d6c39c', soil2: '#bfa881', soil3: '#a48e69', soilEdge: '#7d6a4a', pebble: '#eee0c4' }),
      p: Object.assign({
        top: '#f5e3bd', top2: '#fff4d8', bot: '#e9d3a2', seam: '#b08a5c', nail: '#7f5f3b', dark: '#d0b183', deep: '#b2915f'
      }, SOIL_WARM, { lip: '#c9b784', lip2: '#efe3bc', soil1: '#bf9d74', soil2: '#a17f5a', soil3: '#836543', soilEdge: '#5d472e', pebble: '#d9c7a6' }),
      f: Object.assign({
        top: '#b4805a', top2: '#c49068', bot: '#9d6b47', furrow: '#734829', leaf: '#2f9e94',
        flower: '#ffb03a', flower2: '#ff7a59', flower3: '#fff3d8', dark: '#8f6040', deep: '#714a30'
      }, SOIL_WARM, { lip: '#2f9587', lip2: '#57c4b6', soil1: '#b58358', soil2: '#98693f', soil3: '#7b512f', soilEdge: '#553821' }),
      w: Object.assign({
        top: '#ff8a66', top2: '#ffb094', bot: '#ef7551', dark: '#d05a38', deep: '#ad4527', foam: '#fff1e9'
      }, SOIL_WARM, { lip: '#ffad8f', lip2: '#ffe0d2', soil1: '#7a5a48', soil2: '#614537', soil3: '#4c352a', soilEdge: '#38241c', pebble: '#a48573' })
    }
  }
};
let PAL = PALETTES.default;

/* ---------- 유틸 ---------- */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2654435761) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const idxOf = (x, y) => y * MAP_N + x;
const styleGlyph = s => STYLE_GLYPH[s] || '🙂';

/* ---------- 스프라이트 도구 ----------
   월드는 오프스크린 캔버스(CW×CH)에 그리고, 카메라(줌·팬) 영역을 화면 캔버스에 잘라 그린다. */
const canvas = $('#world');
const screenCtx = canvas.getContext('2d');
screenCtx.imageSmoothingEnabled = false;
const worldCanvas = document.createElement('canvas');
worldCanvas.width = CW; worldCanvas.height = CH;
const ctx = worldCanvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

function mk(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  draw(x, w, h);
  return c;
}
function diamondRows(x, cx, topY, w, h, cTop, cBot) {
  for (let i = 0; i < h; i++) {
    const t = 1 - Math.abs(((i + 0.5) / h) * 2 - 1);
    const ww = clamp(Math.round(w * t * 1.07), 2, w);
    x.fillStyle = i < h / 2 ? cTop : cBot;
    x.fillRect(cx - Math.floor(ww / 2), topY + i, ww, 1);
  }
}
function polyPix(x, pts, color, alpha) {
  const ys = pts.map(p => p[1]);
  const y0 = Math.floor(Math.min.apply(null, ys)), y1 = Math.ceil(Math.max.apply(null, ys));
  const old = x.globalAlpha;
  if (alpha != null) x.globalAlpha = alpha;
  x.fillStyle = color;
  for (let y = y0; y < y1; y++) {
    const yc = y + 0.5, xs = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a[1] <= yc && b[1] > yc) || (b[1] <= yc && a[1] > yc)) {
        xs.push(a[0] + ((yc - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    if (xs.length >= 2) {
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const xa = Math.round(xs[i]), xb = Math.round(xs[i + 1]);
        if (xb > xa) x.fillRect(xa, y, xb - xa, 1);
      }
    }
  }
  x.globalAlpha = old;
}
function diamondPath(x) {
  x.beginPath();
  x.moveTo(16, 0); x.lineTo(32, 8); x.lineTo(16, 16); x.lineTo(0, 8);
  x.closePath();
}
/** 1px 짙은 윤곽선을 덧씌운 스프라이트 (테두리 진하게) */
function outlineSprite(src, color) {
  const w = src?.width || 1, h = src?.height || 1;
  const c = document.createElement('canvas');
  c.width = w + 2; c.height = h + 2;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  if (src) {
    const sil = document.createElement('canvas');
    sil.width = w; sil.height = h;
    const sg = sil.getContext('2d');
    sg.imageSmoothingEnabled = false;
    sg.drawImage(src, 0, 0);
    sg.globalCompositeOperation = 'source-in';
    sg.fillStyle = color || PAL.outline;
    sg.fillRect(0, 0, w, h);
    for (const [dx, dy] of [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]]) {
      g.drawImage(sil, dx, dy);
    }
    g.drawImage(src, 1, 1);
  }
  return c;
}

/* ---------- 타일 스프라이트 (따뜻한 파스텔 32×16 아이소메트릭) ---------- */
let TOP = {};
const TILE_VARIANTS = 5;

function diamondInside(px, py) {
  return Math.abs(px + 0.5 - 16) / 15.6 + Math.abs(py + 0.5 - 8) / 7.6 <= 1;
}

let PAD_SPR = null, DUCK_SPR = null;
function buildWaterProps() {
  PAD_SPR = mk(16, 10, (x) => {
    x.fillStyle = 'rgba(40,80,60,.18)'; x.fillRect(3, 6, 10, 2);
    x.fillStyle = '#7cbf5f';
    for (let i = 0; i < 5; i++) {
      const w = 12 - Math.abs(i - 2) * 2;
      x.fillRect(2 + Math.abs(i - 2) + 1, 2 + i, w, 1);
    }
    x.fillStyle = '#9ad97a'; x.fillRect(4, 3, 4, 1); x.fillRect(6, 5, 3, 1);
    x.fillStyle = '#f7a8c4'; x.fillRect(10, 3, 2, 2);
    x.fillStyle = '#fff3d6'; x.fillRect(11, 3, 1, 1);
  });
  DUCK_SPR = mk(14, 11, (x) => {
    x.fillStyle = 'rgba(40,80,60,.18)'; x.fillRect(2, 8, 10, 2);
    x.fillStyle = '#fdfaf0'; x.fillRect(3, 4, 7, 4); x.fillRect(9, 2, 3, 3);
    x.fillStyle = '#efe6d2'; x.fillRect(3, 7, 7, 1);
    x.fillStyle = '#f4b942'; x.fillRect(12, 3, 2, 1);
    x.fillStyle = '#2b1d14'; x.fillRect(10, 3, 1, 1);
    x.fillStyle = '#e8dcc4'; x.fillRect(4, 3, 5, 1);
  });
}

function buildTiles() {
  buildWaterProps();
  TOP = {};
  ['g', 's', 'p', 'f', 'w'].forEach(kind => {
    const p = PAL.kinds[kind];
    for (let v = 0; v < TILE_VARIANTS; v++) {
      TOP[kind + v] = mk(TW, TH, x => paintTop(x, kind, p, v));
    }
  });
}

function paintTop(x, kind, p, v) {
  const rnd = mulberry32(kind.charCodeAt(0) * 733 + v * 977 + 17);
  for (let i = 0; i < TH; i++) {
    const t = 1 - Math.abs(((i + 0.5) / TH) * 2 - 1);
    const ww = clamp(Math.round(TW * t * 1.07), 2, TW);
    x.fillStyle = p.top;
    x.fillRect(TW / 2 - Math.floor(ww / 2), i, ww, 1);
  }
  x.save();
  diamondPath(x);
  x.clip();
  const dot = (px, py, c, w = 1, h = 1) => { x.fillStyle = c; x.fillRect(px, py, w, h); };

  if (kind === 'g' && v === 4) {
    // 흙 패치가 드러난 잔디
    const cx = 8 + Math.floor(rnd() * 12), cy = 4 + Math.floor(rnd() * 7);
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -5; dx <= 5; dx++) {
        if ((dx * dx) / 30 + (dy * dy) / 9 > 1) continue;
        if (!diamondInside(cx + dx, cy + dy)) continue;
        dot(cx + dx, cy + dy, (dx + dy) % 3 === 0 ? p.soil1 : p.soil2, 1, 1);
      }
    }
    dot(cx - 2, cy, p.pebble, 1, 1); dot(cx + 2, cy + 1, p.pebble, 1, 1);
    dot(cx, cy - 2, p.lip, 1, 1); dot(cx + 3, cy - 1, p.blade, 1, 1);
  } else if (kind === 'g') {
    // 잔디 얼룩
    for (let i = 0; i < 4; i++) {
      const px = 3 + Math.floor(rnd() * 24), py = 2 + Math.floor(rnd() * 11);
      const c = rnd() > 0.5 ? p.dark : p.top2;
      for (let k = 0; k < 3; k++) if (diamondInside(px + k, py + (k % 2 === 0 ? 0 : 1))) dot(px + k, py + (k % 2 === 0 ? 0 : 1), c, 1, 1);
    }
    // 풀잎 도트
    for (let i = 0; i < 15; i++) {
      const px = 3 + Math.floor(rnd() * 26), py = 2 + Math.floor(rnd() * 12);
      if (!diamondInside(px, py)) continue;
      const c = rnd() > 0.45 ? p.blade : p.deep;
      dot(px, py, c, 1, 2);
      if (rnd() > 0.55 && diamondInside(px + 1, py + 1)) dot(px + 1, py + 1, c, 1, 1);
    }
    // 들꽃 · 토끼풀
    if (v === 1 || v === 3) {
      const fx = 7 + Math.floor(rnd() * 15), fy = 3 + Math.floor(rnd() * 8);
      if (diamondInside(fx + 1, fy + 1)) {
        dot(fx, fy + 1, p.flowerDark, 3, 1);
        dot(fx, fy, p.flower, 1, 1);
        dot(fx + 2, fy, p.flower, 1, 1);
        dot(fx + 1, fy + 1, p.flower2, 1, 1);
      }
    }
    if (v === 2) {
      const cx = 8 + Math.floor(rnd() * 14), cy = 4 + Math.floor(rnd() * 8);
      if (diamondInside(cx + 1, cy + 1)) {
        dot(cx, cy + 1, p.clover, 1, 1);
        dot(cx - 1, cy, p.clover, 1, 1);
        dot(cx + 1, cy, p.clover, 1, 1);
        dot(cx, cy - 1, p.clover, 1, 1);
        dot(cx, cy, p.clover, 1, 1);
      }
    }
  } else if (kind === 's') {
    for (let i = 0; i < 9; i++) {
      const px = 3 + Math.floor(rnd() * 26), py = 2 + Math.floor(rnd() * 12);
      if (!diamondInside(px, py)) continue;
      dot(px, py, rnd() > 0.5 ? p.dark : p.top2, rnd() > 0.7 ? 2 : 1, 1);
    }
    for (let i = 0; i < 3; i++) {
      const px = 5 + Math.floor(rnd() * 20), py = 4 + Math.floor(rnd() * 8);
      if (!diamondInside(px + 1, py)) continue;
      dot(px, py, p.pebble, 2, 1);
      dot(px, py + 1, p.deep, 2, 1);
    }
    for (let k = 0; k < 2; k++) {
      const yy = 4 + k * 5 + (v % 2);
      for (let px = 8; px < 24; px++) {
        if (!diamondInside(px, yy)) continue;
        x.fillStyle = p.top2;
        x.fillRect(px, yy + Math.round(Math.sin(px / 3 + v) * 0.6), 1, 1);
      }
    }
  } else if (kind === 'p') {
    // 나무 판자길
    const off = v * 1.7;
    for (let px = 0; px < TW; px++) {
      for (let py = 0; py < TH; py++) {
        if (!diamondInside(px, py)) continue;
        const t = (py - (px - 16) * 0.5 - off) / 4;
        const band = Math.floor(t);
        const frac = t - band;
        let c;
        if (frac < 0.14) c = p.seam;
        else if (frac < 0.30) c = (band % 2 === 0) ? p.top2 : p.top;
        else c = (band % 2 === 0) ? p.top : p.bot;
        x.fillStyle = c;
        x.fillRect(px, py, 1, 1);
      }
    }
    for (let i = 0; i < 3; i++) {
      const px = 4 + Math.floor(rnd() * 22), py = 2 + Math.floor(rnd() * 11);
      if (!diamondInside(px, py)) continue;
      dot(px, py, p.seam, 1, 2);
      dot(px, py - 1, p.nail, 1, 1);
    }
  } else if (kind === 'f') {
    // 흙 두둑
    for (let px = 0; px < TW; px++) {
      for (let py = 0; py < TH; py++) {
        if (!diamondInside(px, py)) continue;
        const t = (py - (px - 16) * 0.5 + v * 1.4) / 3.4;
        const band = Math.floor(t);
        const frac = t - band;
        let c;
        if (frac < 0.2) c = p.furrow;
        else if (frac < 0.5) c = (band % 2 === 0) ? p.top : p.top2;
        else c = (band % 2 === 0) ? p.bot : p.top;
        x.fillStyle = c;
        x.fillRect(px, py, 1, 1);
      }
    }
    const flowerCols = [p.flower, p.flower2, p.flower3, p.flower, p.leaf, p.flower2, p.flower3];
    for (let i = 0; i < 8; i++) {
      const px = 3 + Math.floor(rnd() * 23), py = 3 + Math.floor(rnd() * 9);
      if (!diamondInside(px + 1, py + 2)) continue;
      const c = flowerCols[(i + v) % flowerCols.length];
      dot(px, py + 1, p.leaf, 1, 2);
      dot(px, py, c, 3, 2);
      dot(px + 1, py, p.flower3, 1, 1);
      if (rnd() > 0.55) dot(px + 1, py + 2, p.leaf, 2, 1);
    }
  } else if (kind === 'w') {
    for (let row = 0; row < 4; row++) {
      const yy = 2 + row * 3 + (v % 2);
      for (let k = 0; k < 3; k++) {
        const xx = 3 + k * 9 + ((row + v) % 2) * 3;
        for (let dx = 0; dx < 5; dx++) {
          if (!diamondInside(xx + dx, yy)) continue;
          x.fillStyle = dx === 4 || dx === 0 ? p.dark : p.top2;
          x.fillRect(xx + dx, yy, 1, 1);
        }
        if (diamondInside(xx + 1, yy + 1)) dot(xx + 1, yy + 1, p.dark, 3, 1);
      }
    }
    for (let i = 0; i < 4; i++) {
      const px = 4 + Math.floor(rnd() * 24), py = 3 + Math.floor(rnd() * 10);
      if (!diamondInside(px, py)) continue;
      dot(px, py, p.foam, 1, 1);
    }
  }

  x.restore();
}

/* ---------- 이미지 스프라이트 에셋 ---------- */
const ART = {};
const ART_DEF = {
  greenhouse: 'greenhouse.png',
  house_warm: 'house_warm.png',
  house_blue: 'house_blue.png',
  tree_oak: 'tree_oak.png',
  tree_fruit: 'tree_fruit.png',
  bush_flower: 'bush_flower.png',
  rock: 'rock.png',
  log: 'log.png',
  seedbag: 'seedbag.png',
  char_gardener: 'char_gardener.png',
  char_florist: 'char_florist.png',
  char_traveler: 'char_traveler.png',
  char_leaf: 'char_leaf.png',
  char_slime: 'char_slime.png',
  char_mushroom: 'char_mushroom.png',
  char_fox: 'char_fox.png'
};
function loadArt() {
  for (const [key, file] of Object.entries(ART_DEF)) {
    const img = new Image();
    img.decoding = 'async';
    ART[key] = { img, ready: false };
    img.onload = () => {
      ART[key].ready = true;
      if (key === 'greenhouse') buildGreenhouseHit();
      if (key.startsWith('char_')) { primeCharSprite(key); refreshCharPreviews(); }
    };
    img.src = '/assets/' + file;
  }
}
function artReady(key) { return !!(ART[key] && ART[key].ready); }
/** 에셋을 바닥 기준점(sx, sy)에 그린다. lift = 바닥에서 띄울 픽셀 */
function drawArt(key, sx, sy, lift = 0, scale = 1) {
  const a = ART[key];
  if (!a || !a.ready) return false;
  const w = a.img.width * scale, h = a.img.height * scale;
  ctx.drawImage(a.img, Math.round(sx - w / 2), Math.round(sy - h + lift), Math.round(w), Math.round(h));
  return true;
}
function artHeight(key, scale = 1) {
  const a = ART[key];
  return a && a.ready ? a.img.height * scale : 34;
}

/* 온실 히트박스 (이미지 알파 판정) */
let GH_HIT = null, GH_HIT_W = 0, GH_HIT_H = 0;
function buildGreenhouseHit() {
  const a = ART.greenhouse;
  if (!a || !a.ready) return;
  const c = document.createElement('canvas');
  c.width = a.img.width; c.height = a.img.height;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(a.img, 0, 0);
  GH_HIT_W = c.width; GH_HIT_H = c.height;
  GH_HIT = g.getImageData(0, 0, c.width, c.height).data;
}
function ghContains(px, py) {
  if (!GH_HIT) return false;
  const { sx, sy } = tileScreen(GH_CX, GH_CY, 0);
  const left = sx - GH_HIT_W / 2;
  const top = sy + 17 - GH_HIT_H;
  const gx = Math.round(px - left);
  const gy = Math.round(py - top);
  if (gx < 0 || gy < 0 || gx >= GH_HIT_W || gy >= GH_HIT_H) return false;
  return GH_HIT[(gy * GH_HIT_W + gx) * 4 + 3] > 24;
}

/* ---------- 도트 캐릭터 (외형 스프라이트 + 색 커스터마이즈) ---------- */
let PREVIEW_HOOKS = [];
function refreshCharPreviews() {
  PREVIEW_HOOKS.forEach(fn => { try { fn(); } catch (e) { /* 미리보기 없음 */ } });
}
const SKINS = [{ a: '#f7e3c8' }, { a: '#ecc9a4' }, { a: '#cfe6c0' }, { a: '#f3cbc0' }];
const OUTFITS = [{ b: '#8fbf7a' }, { b: '#f2b96b' }, { b: '#8fb6df' }, { b: '#e79bb4' }, { b: '#c3a8e6' }];
const HATS = ['없음', '🌿', '🍄', '👒'];
const CHAR_STYLE = {
  gardener: 'char_gardener', florist: 'char_florist', traveler: 'char_traveler', leaf: 'char_leaf',
  slime: 'char_slime', mushroom: 'char_mushroom', fox: 'char_fox'
};
/* 사람이 아닌 귀여운 생물 스프라이트 — 몸 전체 색을 바꿔도 윤곽 밖으로 번지지 않는다 */
const CREATURE_SPRITES = new Set(['char_slime', 'char_mushroom', 'char_fox']);
const CHAR_CACHE = new Map();
const CHAR_PRIME = {};

function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (mx + mn) / 2;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h * 360, s, l];
}
function hsl2rgb(h, s, l) {
  h = (((h % 360) + 360) % 360) / 360;
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = t => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [Math.round(hue(h + 1 / 3) * 255), Math.round(hue(h) * 255), Math.round(hue(h - 1 / 3) * 255)];
}
function hexRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function hueDist(a, b) {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function primeCharSprite(name) {
  const a = ART[name];
  if (!a || !a.ready || CHAR_PRIME[name]) return;
  const c = document.createElement('canvas');
  c.width = a.img.width; c.height = a.img.height;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(a.img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  // 윤곽·그림자를 뺀 ‘몸 색’ 대표 색조 찾기 (불투명 픽셀만)
  const bins = new Array(24).fill(0);
  const creature = CREATURE_SPRITES.has(name);
  const y0 = creature ? 0 : Math.floor(c.height * 0.55);
  for (let y = y0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (data.data[i + 3] !== 255) continue;
      const [h, s, l] = rgb2hsl(data.data[i], data.data[i + 1], data.data[i + 2]);
      if (s < 0.22 || l < 0.16 || l > 0.86) continue;
      bins[Math.min(23, Math.floor(h / 15))]++;
    }
  }
  let best = 0, bestN = -1;
  bins.forEach((n, i) => { if (n > bestN) { bestN = n; best = i; } });
  CHAR_PRIME[name] = { canvas: c, data, bodyHue: best * 15 + 7 };
}

function charSprite(style, cfg) {
  const name = CHAR_STYLE[style] || 'char_traveler';
  const prime = CHAR_PRIME[name];
  if (!prime) return null;
  const skin = Math.abs((cfg && cfg.skin) | 0) % SKINS.length;
  const outfit = Math.abs((cfg && cfg.outfit) | 0) % OUTFITS.length;
  const creature = CREATURE_SPRITES.has(name);
  const key = `${name}:${skin}:${outfit}`;
  if (CHAR_CACHE.has(key)) return CHAR_CACHE.get(key);
  // 생물 스프라이트는 옷 색만, 사람 스프라이트는 피부+옷 색을 바꾼다
  if (outfit === 0 && (creature || skin === 0)) { CHAR_CACHE.set(key, prime.canvas); return prime.canvas; }
  const w = prime.canvas.width, h = prime.canvas.height;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const og = out.getContext('2d');
  og.imageSmoothingEnabled = false;
  const id = og.createImageData(w, h);
  const src = prime.data.data, dst = id.data;
  const outCol = rgb2hsl(...hexRgb(OUTFITS[outfit].b));
  const skinCol = rgb2hsl(...hexRgb(SKINS[skin].a));
  const bodyHue = prime.bodyHue;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      dst[i] = src[i]; dst[i + 1] = src[i + 1]; dst[i + 2] = src[i + 2]; dst[i + 3] = src[i + 3];
      // 불투명 픽셀만 색을 바꾼다 — 반투명·투명 가장자리는 손대지 않아 색이 번지지 않는다
      if (src[i + 3] !== 255) continue;
      const [hue, s, l] = rgb2hsl(src[i], src[i + 1], src[i + 2]);
      // 짙은 윤곽선·무채색 하이라이트는 그대로 보존
      if (l < 0.2 || s < 0.16) continue;
      const dh = hueDist(hue, bodyHue);
      if (creature) {
        if (dh < 26 && l < 0.84) {
          const [r, g, b] = hsl2rgb(outCol[0], Math.max(0.3, Math.min(0.9, s)), Math.max(0.16, Math.min(0.86, l)));
          dst[i] = r; dst[i + 1] = g; dst[i + 2] = b;
        }
      } else {
        const inHead = y < h * 0.5;
        if (!inHead && dh < 30) {
          const [r, g, b] = hsl2rgb(outCol[0], Math.max(0.3, Math.min(0.92, s * 0.95 + 0.05)), Math.max(0.16, Math.min(0.86, l)));
          dst[i] = r; dst[i + 1] = g; dst[i + 2] = b;
        } else if (inHead && y > h * 0.1 && s > 0.12 && s < 0.5 && hue > 8 && hue < 48 && l > 0.42) {
          const [r, g, b] = hsl2rgb(skinCol[0] + (hue - skinCol[0]) * 0.2, Math.max(0.2, s), l * 0.55 + skinCol[2] * 0.45);
          dst[i] = r; dst[i + 1] = g; dst[i + 2] = b;
        }
      }
    }
  }
  og.putImageData(id, 0, 0);
  CHAR_CACHE.set(key, out);
  return out;
}

/** 캐릭터를 바닥 기준점에 그린다 (그림자 포함) */
function drawCharAt(style, cfg, sx, sy, opt = {}) {
  const spr = charSprite(style, cfg);
  const w = spr ? spr.width : 24, h = spr ? spr.height : 34;
  ctx.globalAlpha = opt.alpha == null ? 0.3 : opt.alpha;
  ctx.fillStyle = '#362a1e';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 1, Math.max(7, w * 0.36), Math.max(3, w * 0.16), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  if (!spr) return h;
  const bob = opt.bob || 0;
  const drawY = Math.round(sy - h + 2 + bob);
  if (opt.flip) {
    ctx.save();
    ctx.translate(Math.round(sx), 0);
    ctx.scale(-1, 1);
    ctx.drawImage(spr, -Math.round(w / 2), drawY);
    ctx.restore();
  } else {
    ctx.drawImage(spr, Math.round(sx - w / 2), drawY);
  }
  return h;
}

/** 설정/입장 미리보기 캔버스에 캐릭터 그리기 (캔버스 밖으로 넘치지 않게 잘라 그린다) */
function drawCharInto(canvasEl, style, cfg) {
  const c = canvasEl.getContext('2d');
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, canvasEl.width, canvasEl.height);
  const spr = charSprite(style, cfg);
  if (!spr) return;
  const scale = Math.max(1, Math.min(Math.floor(canvasEl.width / spr.width), Math.floor(canvasEl.height / spr.height)));
  const w = spr.width * scale, h = spr.height * scale;
  c.save();
  c.beginPath(); c.rect(0, 0, canvasEl.width, canvasEl.height); c.clip();
  c.drawImage(spr, Math.floor((canvasEl.width - w) / 2), Math.floor((canvasEl.height - h) / 2), w, h);
  c.restore();
}

/* ---------- 지도 ---------- */
let T = { tiles: new Array(MAP_TILES).fill('g'), heights: new Array(MAP_TILES).fill(0), decs: [], nodes: {} };
function applyVillage(v) {
  if (!v) return;
  S.village = v;
  T = {
    tiles: v.map.tiles.slice(),
    heights: (v.map.heights || []).slice(),
    decs: (v.map.decs || []).map(d => Array.isArray(d) ? { x: d[0], y: d[1], type: d[2] } : d),
    nodes: Object.assign({}, v.map.nodes || {})
  };
  updateMapInfo();
}

const tileScreen = (x, y, z) => ({ sx: OX + (x - y) * 16, sy: OY + (x + y) * 8 - (z || 0) * ZS });

function pointInDiamond(px, py, sx, sy, pad = 3) {
  // 판정 여유(+3px): 보이는 마름모 경계보다 살짝 넓게 잡아 손가락 터치를 받아준다
  const dx = Math.max(0, Math.abs(px - sx) - pad) / 16;
  const dy = Math.max(0, Math.abs(py - (sy + 8)) - pad) / 8;
  return dx + dy <= 1;
}

function pickTile(px, py) {
  let best = null;
  for (let y = 0; y < MAP_N; y++) {
    for (let x = 0; x < MAP_N; x++) {
      const z = T.heights[idxOf(x, y)] || 0;
      const { sx, sy } = tileScreen(x, y, z);
      if (pointInDiamond(px, py, sx, sy, 3)) {
        const d = x + y;
        const dist = Math.hypot(px - sx, py - (sy + 8));
        if (!best
          || d > best.d
          || (d === best.d && dist < best.dist)
          || (d === best.d - 1 && dist + 8 < best.dist)) {
          best = { x, y, z, d, sx, sy, dist };
        }
      }
    }
  }
  if (best) return best;
  // 경계 바깥으로 살짝 벗어난 터치는 가장 가까운 타일로 스냅
  let near = null, nd = 1e9;
  for (let y = 0; y < MAP_N; y++) {
    for (let x = 0; x < MAP_N; x++) {
      const z = T.heights[idxOf(x, y)] || 0;
      const { sx, sy } = tileScreen(x, y, z);
      const dd = Math.hypot(px - sx, py - (sy + 8));
      if (dd < nd) { nd = dd; near = { x, y, z, d: x + y, sx, sy, dist: dd }; }
    }
  }
  return nd < 30 ? near : null;
}

function nodeScreen(idx) {
  const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
  const z = T.heights[idx] || 0;
  const { sx, sy } = tileScreen(x, y, z);
  return { sx, sy: sy + 4 };
}

function walkable(x, y) {
  if (x < 0 || y < 0 || x >= MAP_N || y >= MAP_N) return false;
  if (T.tiles[idxOf(x, y)] === 'w') return false;
  if (GH_TILES.some(([gx, gy]) => gx === x && gy === y)) return false;
  return true;
}

function findPath(fromX, fromY, toX, toY) {
  const start = { x: Math.floor(fromX), y: Math.floor(fromY) };
  const goal = { x: toX, y: toY };
  if (!walkable(goal.x, goal.y)) {
    let best = null, bd = 1e9;
    for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
      if (!walkable(x, y)) continue;
      const d = Math.abs(x - goal.x) + Math.abs(y - goal.y);
      if (d < bd) { bd = d; best = { x, y }; }
    }
    if (!best) return [];
    goal.x = best.x; goal.y = best.y;
  }
  const key = (x, y) => y * MAP_N + x;
  const prev = new Map();
  const q = [start];
  const seen = new Set([key(start.x, start.y)]);
  while (q.length) {
    const cur = q.shift();
    if (cur.x === goal.x && cur.y === goal.y) break;
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const nx = cur.x + dx, ny = cur.y + dy;
      if (!walkable(nx, ny)) continue;
      const k = key(nx, ny);
      if (seen.has(k)) continue;
      seen.add(k);
      prev.set(k, cur);
      q.push({ x: nx, y: ny });
    }
  }
  const gk = key(goal.x, goal.y);
  if (!seen.has(gk)) return [];
  const path = [];
  let cur = { x: goal.x, y: goal.y };
  while (cur && !(cur.x === start.x && cur.y === start.y)) {
    path.unshift({ x: cur.x, y: cur.y });
    cur = prev.get(key(cur.x, cur.y));
  }
  return path;
}

/* ---------- 렌더 ---------- */
const labelsEl = $('#labels');
const labelEls = new Map();

/** 섬 아래 부드러운 그림자 */
function drawIslandShadow() {
  const half = 16 * MAP_N;
  const top = OY, mid = OY + half / 2, bot = OY + half;
  for (const [off, alpha] of [[14, 0.10], [8, 0.13], [3, 0.16]]) {
    ctx.fillStyle = `rgba(48,36,22,${alpha})`;
    ctx.beginPath();
    ctx.moveTo(OX, top + off);
    ctx.lineTo(OX + half, mid + off);
    ctx.lineTo(OX, bot + off);
    ctx.lineTo(OX - half, mid + off);
    ctx.closePath();
    ctx.fill();
  }
}

/** 세로 옆면(지층) — 기울어진 지층선을 따라 컬럼 단위로 채운다 */
function drawTileSide(g, dir, sx, sy, D, p, seed) {
  if (D <= 0) return;
  for (let i = 0; i <= 16; i++) {
    const x = dir === 'se' ? sx + i : sx - i;
    const surface = sy + 16 - Math.round(i * 0.5);
    for (let d = 0; d < D; d++) {
      const y = surface + d;
      const jag = hash2(i * 3, seed + 7, 5) > 0.62 ? 1 : 0;
      const lip = 4 + jag;
      let c;
      if (d === 0) c = p.lip2;
      else if (d < lip) c = p.lip;
      else if (d < lip + 4) c = p.soil1;
      else if (d < D - 5) c = (Math.floor((d - lip) / 5) % 2 === 0) ? p.soil2 : p.soil3;
      else if (d < D - 2) c = p.soil3;
      else c = p.soilEdge;
      g.fillStyle = c;
      g.fillRect(x, y, 1, 1);
      if (d > lip + 2 && d < D - 3 && hash2(x, y, seed + 11) > 0.9) {
        g.fillStyle = p.pebble;
        g.fillRect(x, y, 1, 1);
      }
    }
  }
}

/** 지형 경계(종류가 바뀌는 곳) 1px 선 */
function drawTileSeams() {
  const line = (x1, y1, x2, y2) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1 + 0.5);
    ctx.lineTo(x2, y2 + 0.5);
    ctx.stroke();
  };
  ctx.save();
  ctx.lineWidth = 1;
  for (let y = 0; y < MAP_N; y++) {
    for (let x = 0; x < MAP_N; x++) {
      const i = idxOf(x, y);
      const kind = T.tiles[i] || 'g';
      const z = T.heights[i] || 0;
      const { sx, sy } = tileScreen(x, y, z);
      const nb = [[x, y - 1, [sx, sy, sx + 16, sy + 8]], [x + 1, y, [sx + 16, sy + 8, sx, sy + 16]],
        [x, y + 1, [sx, sy + 16, sx - 16, sy + 8]], [x - 1, y, [sx - 16, sy + 8, sx, sy]]];
      for (const [nx, ny, seg] of nb) {
        const off = nx < 0 || ny < 0 || nx >= MAP_N || ny >= MAP_N;
        if (off) {
          // 뒤쪽(북동·북서) 테두리만 외곽선 — 앞쪽은 절벽 단면이 이어진다
          const backEdge = ny < 0 || nx < 0;
          const frontEdge = nx >= MAP_N || ny >= MAP_N;
          if (backEdge && !frontEdge) {
            ctx.strokeStyle = 'rgba(74,51,40,.38)';
            line(seg[0], seg[1], seg[2], seg[3]);
          }
          continue;
        }
        const j = idxOf(nx, ny);
        if ((T.tiles[j] || 'g') === kind) continue;
        if ((T.heights[j] || 0) !== z) continue;
        const nk = T.tiles[j] || 'g';
        const nearWater = kind === 'w' || nk === 'w';
        if (kind === 'w') {
          ctx.strokeStyle = 'rgba(236,253,255,.85)';
          line(seg[0], seg[1], seg[2], seg[3]);
          ctx.strokeStyle = 'rgba(80,160,190,.35)';
          line(seg[0], seg[1] + 1, seg[2], seg[3] + 1);
        } else if (nk === 'w') {
          ctx.strokeStyle = 'rgba(80,160,190,.30)';
          line(seg[0], seg[1], seg[2], seg[3]);
        } else {
          ctx.strokeStyle = 'rgba(74,51,40,.22)';
          line(seg[0], seg[1], seg[2], seg[3]);
        }
      }
    }
  }
  ctx.restore();
}

/** 3×3 블록 선택 하이라이트 (청록→황금 글로우) */
function drawBlockGlow(bx, by, ts) {
  ctx.save();
  const pulse = 0.72 + Math.sin(ts / 420) * 0.12;
  for (let y = by * BLOCK; y < Math.min(MAP_N, by * BLOCK + BLOCK); y++) {
    for (let x = bx * BLOCK; x < Math.min(MAP_N, bx * BLOCK + BLOCK); x++) {
      const z = T.heights[idxOf(x, y)] || 0;
      const { sx, sy } = tileScreen(x, y, z);
      const t = (x - bx * BLOCK) + (y - by * BLOCK);
      const g = ctx.createLinearGradient(sx - 16, sy, sx + 16, sy + 16);
      g.addColorStop(0, `rgba(110,240,225,${0.42 * pulse})`);
      g.addColorStop(1, `rgba(255,205,96,${0.46 * pulse})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(sx, sy); ctx.lineTo(sx + 16, sy + 8); ctx.lineTo(sx, sy + 16); ctx.lineTo(sx - 16, sy + 8);
      ctx.closePath();
      ctx.fill();
      ctx.shadowColor = t % 2 === 0 ? 'rgba(110,235,225,.9)' : 'rgba(255,205,96,.9)';
      ctx.shadowBlur = 8;
      ctx.strokeStyle = t % 2 === 0 ? 'rgba(150,250,240,.95)' : 'rgba(255,220,130,.95)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(sx, sy + 0.5); ctx.lineTo(sx + 16, sy + 8.5); ctx.lineTo(sx, sy + 16.5); ctx.lineTo(sx - 16, sy + 8.5);
      ctx.closePath();
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
  }
  // 솟는 빛기둥
  const top = tileScreen(bx * BLOCK, by * BLOCK, 0);
  const left = tileScreen(bx * BLOCK, by * BLOCK + BLOCK, 0);
  const right = tileScreen(bx * BLOCK + BLOCK, by * BLOCK, 0);
  const upGrad = ctx.createLinearGradient(0, top.sy - 26, 0, top.sy + 8);
  upGrad.addColorStop(0, 'rgba(180,245,235,0)');
  upGrad.addColorStop(1, 'rgba(190,245,235,.28)');
  ctx.fillStyle = upGrad;
  ctx.beginPath();
  ctx.moveTo(top.sx, top.sy - 20);
  ctx.lineTo(right.sx, right.sy - 12);
  ctx.lineTo(top.sx, top.sy + 8);
  ctx.lineTo(left.sx, left.sy - 12);
  ctx.closePath();
  ctx.fill();
  // 반짝임
  for (let k = 0; k < 7; k++) {
    const px = bx * BLOCK + ((k * 7) % BLOCK), py = by * BLOCK + ((k * 5) % BLOCK);
    const { sx, sy } = tileScreen(px, py, T.heights[idxOf(px, py)] || 0);
    const ph = ((ts / 900) + k * 0.13) % 1;
    const a = Math.sin(ph * Math.PI);
    ctx.fillStyle = `rgba(255,255,235,${0.85 * a})`;
    const ox = sx + ((k * 13) % 12) - 6, oy = sy + 4 + ((k * 7) % 8);
    ctx.fillRect(ox, oy, 1, 1);
    ctx.fillRect(ox - 1 + (k % 2), oy, 3, 1);
    ctx.fillRect(ox, oy - 1 + (k % 2), 1, 3);
  }
  ctx.restore();
}

function drawScene(ts) {
  const dt = Math.min(80, ts - (S.lastTs || ts));
  S.lastTs = ts;
  updateWalk(dt);
  updateRemotes(dt);

  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, CW, CH);

  drawIslandShadow();

  // 타일 (뒤 → 앞)
  for (let d = 0; d <= 2 * (MAP_N - 1); d++) {
    for (let x = 0; x < MAP_N; x++) {
      const y = d - x;
      if (y < 0 || y >= MAP_N) continue;
      const i = idxOf(x, y);
      const kind = T.tiles[i] || 'g';
      const z = T.heights[i] || 0;
      const { sx, sy } = tileScreen(x, y, z);
      const p = PAL.kinds[kind] || PAL.kinds.g;
      const zSW = y + 1 >= MAP_N ? -(CLIFF / ZS) : (T.heights[idxOf(x, y + 1)] || 0);
      const zSE = x + 1 >= MAP_N ? -(CLIFF / ZS) : (T.heights[idxOf(x + 1, y)] || 0);
      const dSW = Math.round((z - zSW) * ZS);
      const dSE = Math.round((z - zSE) * ZS);
      if (dSW > 0) drawTileSide(ctx, 'sw', sx, sy, Math.min(dSW, 64), p, x * 31 + y * 17);
      if (dSE > 0) drawTileSide(ctx, 'se', sx, sy, Math.min(dSE, 64), p, x * 13 + y * 29);
      const hsh = hash2(x, y, 3);
      const v = hsh > 0.93 ? 4 : hsh > 0.72 ? 3 : hsh > 0.5 ? 2 : hsh > 0.28 ? 1 : 0;
      const top = TOP[kind + v];
      if (top) ctx.drawImage(top, sx - 16, sy);
      if (kind === 'w') {
        const hp = hash2(x, y, 71);
        if (hp > 0.9) ctx.drawImage(PAD_SPR, sx - 8, sy + 3);
        else if (hp > 0.875) ctx.drawImage(DUCK_SPR, sx - 7, sy + 3 + Math.round(Math.sin(ts / 700 + x) * 0.8));
        else if (hp > 0.855) ctx.drawImage(PAD_SPR, sx - 10, sy + 6, 12, 8);
      }
    }
  }
  drawTileSeams();

  // 오브젝트 (깊이 정렬)
  const objs = [];
  for (const d of T.decs) {
    const z = T.heights[idxOf(d.x, d.y)] || 0;
    const { sx, sy } = tileScreen(d.x, d.y, z);
    objs.push({ kind: 'dec', type: d.type, x: d.x, y: d.y, sx, sy, d: d.x + d.y, z });
  }
  for (const k of Object.keys(T.nodes)) {
    const idx = Number(k);
    const { sx, sy } = nodeScreen(idx);
    const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
    objs.push({ kind: 'node', mat: T.nodes[k], idx, sx, sy, d: x + y, z: T.heights[idx] || 0 });
  }
  objs.push({ kind: 'gh', x: 12, y: 12, d: 23, z: 0 });
  for (const sc of (S.village?.scouts || [])) {
    const p = scoutPosition(sc.fromId);
    objs.push({ kind: 'scout', scout: sc, px: p.x, py: p.y, d: p.x + p.y, z: 0 });
  }
  const people = [];
  if (S.me) people.push({ id: S.me.id, nick: S.me.nick, style: S.me.style, avatar: S.me.avatar, x: S.pos.x, y: S.pos.y, mine: true, dir: S.dir, moving: S.moving });
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id) continue;
    if (pr.place !== S.place) continue;
    const pl = S.players.find(p => p.id === pr.id);
    if (!pl) continue;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    people.push({ id: pr.id, nick: pl.nick, style: pl.style, avatar: pl.avatar, x: rm.x, y: rm.y, dir: pr.dir, moving: pr.moving });
  }
  for (const p of people) {
    objs.push({ kind: 'avatar', person: p, d: p.x + p.y, z: 0 });
  }
  objs.sort((a, b) => (a.d - b.d) || (a.z - b.z));

  for (const o of objs) {
    if (o.kind === 'dec') {
      const gy = o.sy + 13;
      if (o.type === 'house1') drawArt('house_warm', o.sx, gy);
      else if (o.type === 'house2') drawArt('house_blue', o.sx, gy);
      else if (o.type === 'tree') {
        const tidx = idxOf(o.x, o.y);
        const fruit = hash2(o.x, o.y, 91) > 0.5;
        const tkey = fruit ? 'tree_fruit' : 'tree_oak';
        const until = (S.treeCd && S.treeCd[tidx]) || 0;
        const left = until - serverNow();
        const cooling = left > 0;
        ctx.save();
        if (cooling) ctx.globalAlpha = 0.7;
        drawArt(tkey, o.sx, gy, -1);
        ctx.restore();
        if (cooling) {
          const sec = Math.ceil(left / 1000);
          const lx = Math.round(o.sx), ly = Math.round(gy - artHeight(tkey) - 8);
          const label = `⏳ ${sec}s`;
          ctx.save();
          ctx.font = '900 9px system-ui, sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const tw = ctx.measureText(label).width + 9;
          ctx.fillStyle = 'rgba(43,29,20,.85)';
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(lx - tw / 2, ly - 7, tw, 14, 5); else ctx.rect(lx - tw / 2, ly - 7, tw, 14);
          ctx.fill();
          ctx.fillStyle = '#ffe9a8';
          ctx.fillText(label, lx, ly + 0.5);
          ctx.restore();
        } else if (fruit) {
          // 사과나무 반짝임 — 톡 누르면 걸어가서 수확할 수 있다
          const ph = ((ts / 1300) + (o.x * 3 + o.y) * 0.37) % 1;
          const a = Math.sin(ph * Math.PI);
          if (a > 0.15) {
            ctx.fillStyle = `rgba(255,250,220,${0.95 * a})`;
            const gx2 = o.sx + 8, gy2 = gy - 27 - ph * 6;
            ctx.fillRect(gx2, gy2 - 2, 1.5, 5);
            ctx.fillRect(gx2 - 2, gy2, 5, 1.5);
          }
        }
      }
      else if (o.type === 'rock') drawArt('rock', o.sx, gy + 1, 0, 0.8);
      else if (o.type === 'bush') drawArt('bush_flower', o.sx, gy);
      else if (o.type === 'flowers') drawArt('bush_flower', o.sx, gy + 2, 0, 0.72);
      else drawArt('bush_flower', o.sx, gy);
    } else if (o.kind === 'node') {
      const bob = Math.sin(ts / 420 + o.idx) * 1.4;
      const key = o.mat === 'wood' ? 'log' : o.mat === 'stone' ? 'rock' : 'seedbag';
      drawArt(key, o.sx, o.sy + 11, bob, o.mat === 'wood' ? 0.9 : o.mat === 'stone' ? 0.8 : 0.9);
      // 반짝임
      const ph = ((ts / 1100) + o.idx * 0.7) % 1;
      const a = Math.sin(ph * Math.PI);
      if (a > 0.05) {
        ctx.fillStyle = `rgba(255,250,220,${0.9 * a})`;
        const gx = o.sx + 6, gy2 = o.sy + 2 - ph * 6;
        ctx.fillRect(gx, gy2 - 1, 1, 3);
        ctx.fillRect(gx - 1, gy2, 3, 1);
      }
    } else if (o.kind === 'gh') {
      const { sx, sy } = tileScreen(GH_CX, GH_CY, 0);
      drawArt('greenhouse', sx, sy + 17);
    } else if (o.kind === 'scout') {
      const { sx, sy } = tileScreen(o.px, o.py, 0);
      const st = (S.players.find(p => p.id === o.scout.fromId) || {}).style || 'traveler';
      drawCharAt(st, o.scout.avatar, sx, sy + 12);
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✉️', sx + 9, sy - artHeight('char_traveler') + 2);
    } else if (o.kind === 'avatar') {
      const p = o.person;
      const { sx, sy } = tileScreen(p.x, p.y, 0);
      const bob = p.moving ? -Math.round(Math.abs(Math.sin(ts / 130)) * 1.5) : 0;
      const h = drawCharAt(p.style, p.avatar, sx, sy + 12, {
        bob, flip: p.dir === 'left'
      });
      const em = S.emotes.get(p.id);
      if (em && ts - em.at < 2600) {
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'center';
        const rise = Math.min(14, (ts - em.at) / 120);
        ctx.fillText(em.emoji, sx, sy + 12 - h - 4 - rise);
      }
    }
  }

  if (S.blockSel) drawBlockGlow(S.blockSel.bx, S.blockSel.by, ts);
  drawFloats(ts);

  // 목적지 표시
  if (S.path.length) {
    const t = S.path[S.path.length - 1];
    const { sx, sy } = tileScreen(t.x, t.y, T.heights[idxOf(t.x, t.y)] || 0);
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(sx, sy + 8, 7, 3.5, 0, 0, Math.PI * 2); ctx.stroke();
  }

  updateLabels(ts);
  present();
  S.raf = requestAnimationFrame(drawScene);
}

/** 카메라 영역만 화면 캔버스에 잘라 그린다 — 픽셀아트는 imageSmoothingEnabled=false로 선명하게 */
function present() {
  const rect = stageBox();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bw = Math.max(1, Math.round(rect.width * dpr));
  const bh = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  screenCtx.imageSmoothingEnabled = false;
  screenCtx.setTransform(1, 0, 0, 1, 0, 0);
  screenCtx.clearRect(0, 0, bw, bh);
  const vw = rect.width / S.zoom, vh = rect.height / S.zoom;
  screenCtx.drawImage(worldCanvas, S.cam.x - vw / 2, S.cam.y - vh / 2, vw, vh, 0, 0, bw, bh);
}

function updateWalk(dt) {
  if (!S.path.length) { S.moving = false; return; }
  const target = S.path[0];
  const tx = target.x + 0.5, ty = target.y + 0.5;
  let dx = tx - S.pos.x, dy = ty - S.pos.y;
  const dist = Math.hypot(dx, dy);
  const speed = 3.4 * (dt / 1000);
  if (dist <= speed || dist < 0.001) {
    S.pos.x = tx; S.pos.y = ty;
    S.path.shift();
    if (!S.path.length) {
      S.moving = false;
      sendMove(true); // 도착 위치를 서버에 먼저 알리고 나서 수확 요청을 보낸다 (서버 거리 검증)
      runPending();
      return;
    }
  } else {
    S.pos.x += (dx / dist) * speed;
    S.pos.y += (dy / dist) * speed;
    S.moving = true;
  }
  if (Math.abs(dx) > Math.abs(dy)) S.dir = dx > 0 ? 'right' : 'left';
  else S.dir = dy > 0 ? 'down' : 'up';
  sendMove(false);
}

function updateRemotes(dt) {
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id) continue;
    let rm = S.remotes.get(pr.id);
    if (!rm) { rm = { x: pr.x, y: pr.y }; S.remotes.set(pr.id, rm); }
    const dx = pr.x - rm.x, dy = pr.y - rm.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.02) {
      const step = Math.min(d, 6 * (dt / 1000));
      rm.x += (dx / d) * step;
      rm.y += (dy / d) * step;
    } else { rm.x = pr.x; rm.y = pr.y; }
  }
}

function updateLabels(ts) {
  const rect = stageBox();
  if (!rect.width) return;
  const vw = rect.width / S.zoom, vh = rect.height / S.zoom;
  const left = S.cam.x - vw / 2;
  const top = S.cam.y - vh / 2;
  const sc = S.zoom;
  const offX = rect.left;
  const offY = rect.top;

  const people = [];
  if (S.me) people.push({ id: S.me.id, nick: S.me.nick + ' (나)', avatar: S.me.avatar, x: S.pos.x, y: S.pos.y, mine: true });
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id) continue;
    if (pr.place !== S.place) continue;
    const pl = S.players.find(p => p.id === pr.id);
    if (!pl) continue;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    people.push({ id: pr.id, nick: pl.nick, x: rm.x, y: rm.y });
  }
  for (const sc2 of (S.village?.scouts || [])) {
    const p = scoutPosition(sc2.fromId);
    people.push({ id: 'scout_' + sc2.fromId, nick: `✉️ ${sc2.fromNick}의 소식꾼`, x: p.x, y: p.y, isScout: true });
  }

  const seen = new Set();
  for (const p of people) {
    seen.add(p.id);
    let el = labelEls.get(p.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'lbl' + (p.mine ? ' me' : '') + (p.isScout ? ' scout' : '');
      labelsEl.appendChild(el);
      labelEls.set(p.id, el);
    }
    el.textContent = p.nick;
    const { sx, sy } = tileScreen(p.x, p.y, 0);
    const sprH = 46;
    el.style.left = (offX + (sx - left) * sc) + 'px';
    el.style.top = (offY + (sy + 12 - sprH - top) * sc) + 'px';
    el.style.fontSize = Math.max(10, Math.round(11 * sc)) + 'px';
  }
  for (const [id, el] of labelEls) {
    if (!seen.has(id)) { el.remove(); labelEls.delete(id); }
  }
}

function scoutPosition(fromId) {
  const scouts = S.village?.scouts || [];
  const i = Math.max(0, scouts.findIndex(s => s.fromId === fromId));
  const spots = [{ x: 13.5, y: 9.6 }, { x: 9.4, y: 11.4 }, { x: 14.4, y: 13.4 }, { x: 10.4, y: 9.4 }];
  return spots[i % spots.length];
}

/* ---------- 네트워크 ---------- */
async function api(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {})
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.ok === false) {
    const err = new Error(json.error || '요청에 실패했어요.');
    err.code = json.code || '';
    err.status = res.status;
    throw err;
  }
  return json;
}

function saveProfile(p) {
  if (!p) return;
  try {
    localStorage.setItem(STORAGE.profile, JSON.stringify({
      nick: p.nick, style: p.style,
      avatar: p.avatar, room: S.room?.code || p.room || 'PORONG-HOME'
    }));
  } catch (e) { /* 저장 불가 환경 */ }
}

function loadProfile() {
  try { return JSON.parse(localStorage.getItem(STORAGE.profile) || 'null') || null; } catch (e) { return null; }
}

function showJoinScreen() {
  hideSplash(true);
  document.body.classList.remove('in-game');
  $('#game').classList.add('hidden');
  $('#joinScreen').classList.remove('hidden');
  closeAllPanels();
}

/* ---------- 스플래시 / 타이틀 화면 ---------- */
let splashStarted = false;
function hideSplash(instant) {
  const sp = $('#splash');
  if (!sp || sp.classList.contains('hidden')) return;
  if (instant) { sp.classList.add('hidden'); sp.classList.remove('leaving'); return; }
  sp.classList.add('leaving');
  setTimeout(() => { sp.classList.add('hidden'); sp.classList.remove('leaving'); }, 280);
}
function showSplash() {
  const sp = $('#splash');
  if (!sp) return;
  sp.classList.remove('hidden', 'leaving');
  $('#joinScreen').classList.add('hidden');
  $('#game').classList.add('hidden');
  document.body.classList.remove('in-game');
}
function isSplashOpen() {
  const sp = $('#splash');
  return !!sp && !sp.classList.contains('hidden') && !sp.classList.contains('leaving');
}
function startFromSplash() {
  if (splashStarted || !isSplashOpen()) return;
  splashStarted = true;
  enterFullscreenLandscape(); // 사용자 동작(터치) 안에서 전체화면 + 가로 방향 잠금 시도
  hideSplash(false);
  document.body.classList.add('started');
  $('#game').classList.add('hidden');
  $('#joinScreen').classList.remove('hidden');
  closeAllPanels();
  window.scrollTo(0, 0);
}
function initSplash() {
  const sp = $('#splash');
  const btn = $('#splashStart');
  if (!sp) return;
  sp.addEventListener('click', () => startFromSplash());
  if (btn) btn.addEventListener('click', e => { e.preventDefault(); startFromSplash(); });
  document.addEventListener('keydown', e => {
    if (isSplashOpen() && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); startFromSplash(); }
  });
}

/* 로비 입력값 → 입장 payload */
function lobbyPayload() {
  const room = ($('#roomCode').value || 'PORONG-HOME').trim().toUpperCase() || 'PORONG-HOME';
  const nick = ($('#nickInput').value || '').trim();
  return { room, nick, style: lobbyStyle, avatar: { ...lobbyAvatar } };
}

async function join(payload, opts = {}) {
  S.joinBusy = true;
  $('#joinBtn').disabled = true;
  $('#joinErr').classList.remove('on');
  $('#joinErr').classList.remove('info');
  try {
    const out = await api('/api/join', payload);
    S.token = out.token;
    localStorage.setItem(STORAGE.token, out.token);
    localStorage.setItem(STORAGE.room, out.room.code);
    enterGame(out);
  } catch (e) {
    if (opts.silent) throw e;
    $('#joinErr').textContent = e.message;
    $('#joinErr').classList.add('on');
  } finally {
    S.joinBusy = false;
    $('#joinBtn').disabled = false;
  }
}

function enterGame(out) {
  hideSplash(true);
  applyWelcome(out.snapshot, [], null);
  $('#joinScreen').classList.add('hidden');
  $('#game').classList.remove('hidden');
  document.body.classList.add('in-game');
  syncOrientationMode();
  resizeCanvas();
  setTimeout(resizeCanvas, 150);
  saveProfile({ ...S.me, room: S.room?.code });
  connect();
  startUiLoop();
}

let wsRetry = 0;
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${proto}://${location.host}/ws?token=${encodeURIComponent(S.token)}&room=${encodeURIComponent(S.room?.code || 'PORONG-HOME')}`;
  let ws;
  try { ws = new WebSocket(url); } catch (e) { retry(); return; }
  S.ws = ws;

  ws.onopen = () => {
    wsRetry = 0;
    S.connected = true;
    setConn(true);
  };
  ws.onclose = () => {
    if (S.ws !== ws) return;
    S.connected = false;
    setConn(false);
    retry();
  };
  ws.onerror = () => { setConn(false); };
  ws.onmessage = ev => {
    let m;
    try { m = JSON.parse(ev.data); } catch (e) { return; }
    handle(m);
  };

  function retry() {
    if (!S.token) return;
    wsRetry = Math.min(wsRetry + 1, 8);
    setTimeout(() => { if (!S.connected && S.token) connect(); }, 800 * wsRetry);
  }
}

function send(obj) {
  if (S.ws && S.ws.readyState === 1) {
    S.ws.send(JSON.stringify(obj));
    return true;
  }
  return false;
}

function sendMove(force) {
  const now = performance.now();
  if (!force && now - S.lastMove < 110) return;
  S.lastMove = now;
  send({ t: 'move', x: S.pos.x, y: S.pos.y, dir: S.dir, moving: S.moving });
}

function applyWelcome(w, presence) {
  S.room = w.room;
  S.serverOffset = (w.serverTime || Date.now()) - Date.now();
  if (w.config?.maxPlayers) S.maxPlayers = w.config.maxPlayers;
  updateMe(w.me);
  S.players = w.players || [];
  S.place = w.place || w.me.id;
  S.chats = w.chats || [];
  if (presence) S.presence = presence;
  applyVillage(w.village);
  S.pos = { x: START.x, y: START.y };
  S.path = [];
  S.blockSel = null;
  resetCamera();
  renderAll();
}

function updateMe(me) {
  if (!me) return;
  S.me = me;
  S.treeCd = Object.assign({}, me.treeCd || {});
  S.lang = me.lang;
  S.auto = me.autoTranslate;
  $('#curGem').textContent = me.gems;
  $('#curCoin').textContent = me.coins;
  const m = me.mats || {};
  $('#curMat').textContent = `🪵${m.wood || 0} 🌸${m.seed || 0} 🪨${m.stone || 0}`;
  if ($('#myMats')) $('#myMats').textContent = `🪵${m.wood || 0} · 🌸${m.seed || 0} · 🪨${m.stone || 0}` + (me.rare ? ` · 💠${me.rare}` : '');
  $('#chatLang').value = me.lang;
  $('#chatAuto').checked = !!me.autoTranslate;
  renderQuick();
  updateHarvest();
  updateScoutPanel();
  updateUndoState();
  updatePeopleCount();
}

function handle(m) {
  switch (m.t) {
    case 'welcome':
      applyWelcome(m.welcome, m.presence);
      setConn(true);
      break;
    case 'presence':
      S.presence = m.presence || [];
      if (m.players) S.players = m.players;
      renderPlayers();
      renderPlaces();
      updatePeopleCount();
      break;
    case 'move': {
      if (!S.me || m.id === S.me.id) break;
      S.remotes.set(m.id, Object.assign(S.remotes.get(m.id) || {}, { x: m.x, y: m.y }));
      const pr = S.presence.find(p => p.id === m.id);
      if (pr) { pr.x = m.x; pr.y = m.y; pr.dir = m.dir; pr.moving = m.moving; }
      break;
    }
    case 'place':
      S.place = m.place;
      applyVillage(m.village);
      if (m.presence) S.presence = m.presence;
      S.pos = { x: START.x, y: START.y };
      S.path = [];
      S.blockSel = null;
      resetCamera();
      renderPlaces();
      renderPlayers();
      updateMapInfo();
      break;
    case 'village':
      if (m.village && m.village.ownerId === S.place) applyVillage(m.village);
      break;
    case 'terra': {
      if (m.ownerId !== S.place) break;
      for (const t of m.tiles) T.tiles[t.i] = t.t;
      if (m.heights) T.heights = m.heights.slice();
      if (S.village) S.village.water = m.water;
      updateMapInfo();
      toast(`${m.by} 님이 ${opName(m.op)} 공사!`, 'good');
      break;
    }
    case 'mapmeta':
      if (m.ownerId !== S.place) break;
      if (m.nodes) T.nodes = Object.assign({}, m.nodes);
      if (m.decs) T.decs = m.decs.map(d => Array.isArray(d) ? { x: d[0], y: d[1], type: d[2] } : d);
      break;
    case 'nodes':
      if (m.ownerId !== S.place) break;
      T.nodes = Object.assign({}, m.nodes);
      break;
    case 'you':
      updateMe(m.me);
      saveProfile({ ...m.me, room: S.room?.code });
      break;
    case 'chat':
      S.chats.push(m.msg);
      if (S.chats.length > 80) S.chats.shift();
      renderChat(true);
      break;
    case 'chat-error':
      showChatErr(m.error);
      break;
    case 'emote': {
      S.emotes.set(m.id, { emoji: m.emoji, at: performance.now() });
      break;
    }
    case 'fx':
      if (m.ownerId !== S.place) break;
      if (m.kind === 'harvest') { toast(`🌾 ${m.by} 님이 온실을 수확했어요`, 'good'); break; }
      if (m.kind === 'gather') {
        const z = T.heights[idxOf(m.x, m.y)] || 0;
        const { sx, sy } = tileScreen(m.x, m.y, z);
        const info = MAT_ICON[m.mat] || { icon: '🌿' };
        addFloat(sx, sy - 4, `${info.icon} +${m.count}`, '#fff7d6');
        break;
      }
      if (m.kind === 'tree') {
        const z = T.heights[idxOf(m.x, m.y)] || 0;
        const { sx, sy } = tileScreen(m.x, m.y, z);
        const txt = `${m.fruit ? '🍎' : '🌳'} 🪵+${m.wood} 🪙+${m.coins}${m.seed ? ` 🌸+${m.seed}` : ''}`;
        addFloat(sx, sy - 30, txt, '#fff7d6');
        if (S.me) { S.treeCd = S.treeCd || {}; S.treeCd[m.idx] = m.until; }
        break;
      }
      break;
    case 'scout-sent':
      updateScoutPanel();
      break;
    case 'scout-arrived':
      if (S.village) applyVillage(Object.assign({}, S.village));
      toast(`✉️ ${m.fromNick}의 소식꾼이 도착했어요!`, 'good');
      break;
    case 'scout-greeted':
      toast(`💌 ${m.fromNick} 님이 인사했어요 (${m.greets}번째)`, 'good');
      break;
    case 'scout-returned':
      renderNews();
      break;
    case 'toast':
      toast(m.text, m.kind || '');
      break;
    case 'error':
      if (m.code === 'auth' || m.code === 'left') { handleSessionEnd(m.code === 'left'); break; }
      toast(m.error, 'bad');
      break;
    default:
      break;
  }
}

/* 세션 만료(서버 휴면·재배포) 또는 나가기 → 로비로 깔끔하게 복귀 (손님으로 몰래 들어가지 않는다) */
function handleSessionEnd(left) {
  S.token = null;
  localStorage.removeItem(STORAGE.token);
  try { if (S.ws) S.ws.close(); } catch (e) { /* ignore */ }
  S.ws = null;
  S.connected = false;
  S.me = null;
  closeAllPanels();
  prefillLobbyFromProfile();
  showJoinScreen();
  if (!left) {
    const err = $('#joinErr');
    err.textContent = '이전 입장 정보가 만료됐어요. 이름을 확인하고 다시 입장해 주세요.';
    err.classList.add('on');
    err.classList.add('info');
  }
}

/* ---------- UI ---------- */
function setConn(on) {
  S.connected = on;
  const dot = $('#connDot');
  dot.classList.toggle('on', on);
  dot.classList.toggle('off', !on);
  updatePeopleCount();
}

function updatePeopleCount() {
  const online = new Set(S.presence.map(p => p.id));
  const n = S.players.length || (S.me ? 1 : 0);
  if ($('#peopleCount')) $('#peopleCount').textContent = n || 1;
  if ($('#peopleCount2')) $('#peopleCount2').textContent = `${n || 1}/${S.maxPlayers || 8}`;
  const onlineN = online.size || (S.connected && S.me ? 1 : 0);
  $('#onlineText').textContent = S.connected
    ? `${S.room?.code || ''} · 접속 ${onlineN}명 / 참여자 ${n || 1}명`
    : '연결이 끊겼어요. 다시 연결 중…';
}

function renderAll() {
  renderPlaces();
  renderPlayers();
  renderChat(false);
  renderNews();
  updateMapInfo();
  updateHarvest();
  updateScoutPanel();
  updatePeopleCount();
  $('#villageMeta').textContent = `${S.room?.code || ''} · ${S.me?.nick || ''} · ${(S.village?.villageName || '')}`;
  updateZoomUi();
}

function renderPlaces() {
  const bar = $('#placeBar');
  if (!S.me) return;
  const parts = [];
  parts.push({ id: S.me.id, label: '내 마을', emoji: '🏡' });
  for (const p of S.players) {
    if (p.id === S.me.id) continue;
    parts.push({ id: p.id, label: `${p.nick} 마을`, emoji: styleGlyph(p.style) });
  }
  bar.innerHTML = '';
  if (parts.length < 2) return;
  for (const part of parts) {
    const b = document.createElement('button');
    b.className = 'place-btn' + (S.place === part.id ? ' on' : '');
    const who = S.presence.filter(pr => pr.place === part.id).length;
    b.innerHTML = `${part.emoji} ${escapeHtml(part.label)}${who > 1 ? '<span class="on-dot"></span>' : ''}`;
    b.dataset.place = part.id;
    b.addEventListener('click', () => {
      if (S.place === part.id) return;
      send({ t: 'goto', place: part.id });
    });
    bar.appendChild(b);
  }
}

function renderPlayers() {
  const list = $('#peopleList');
  if (!list) return;
  list.innerHTML = '';
  const onlineIds = new Set(S.presence.map(p => p.id));
  for (const p of S.players) {
    const on = onlineIds.has(p.id);
    const row = document.createElement('div');
    row.className = 'fam-row' + (on ? '' : ' off') + (S.place === p.id ? ' here' : '');
    row.innerHTML = `
      <span class="fi">${styleGlyph(p.style)}</span>
      <div>
        <div class="fn">${escapeHtml(p.nick)}${p.id === S.me?.id ? ' (나)' : ''}</div>
        <div class="fv">${on ? '접속 중' : '오프라인'} · ${escapeHtml(p.presetName || '')}</div>
      </div>
      <span class="go"></span>`;
    if (p.id !== S.me?.id) {
      const btn = document.createElement('button');
      btn.textContent = S.place === p.id ? '여기' : '방문';
      btn.addEventListener('click', () => send({ t: 'goto', place: p.id }));
      row.querySelector('.go').appendChild(btn);
    }
    list.appendChild(row);
  }
  updatePeopleCount();
}

function updateMapInfo() {
  const v = S.village;
  if (!v) return;
  $('#mapEmoji').textContent = v.presetEmoji || '🌿';
  $('#mapPreset').textContent = v.presetName || '';
  $('#mapSeed').textContent = v.seed;
  const water = Math.round((v.water || 0) * 100);
  $('#mapWaterTxt').textContent = water + '%';
  const fill = $('#waterFill');
  fill.style.width = clamp(water, 0, 100) + '%';
  fill.classList.toggle('bad', water < 20 || water > 60);
  $('#mapWaterNum').textContent = `${Math.round((v.water || 0) * MAP_TILES)}/${MAP_TILES}`;
  $('#placeOwner').textContent = v.ownerId === S.me?.id ? '내 마을' : `${v.ownerNick} 마을`;
  $('#villageMeta').textContent = `${S.room?.code || ''} · ${S.me?.nick || ''} · ${v.villageName}`;
  updateUndoState();
}

function updateUndoState() {
  const can = !!(S.me && S.me.canUndo && S.village && S.village.ownerId === S.me.id);
  $('#btnUndo').disabled = !can;
}

function updateHarvest() {
  const me = S.me;
  if (!me) return;
  const cd = me.harvestCooldownMs || 90000;
  const left = Math.max(0, (me.harvestAt || 0) - (Date.now() + S.serverOffset));
  const ratio = cd ? clamp(1 - left / cd, 0, 1) : 1;
  if ($('#harvestBar')) $('#harvestBar').style.width = (ratio * 100) + '%';
  const btn = $('#btnHarvest');
  const lab = $('#harvestTxt');
  if (left > 0) {
    btn.disabled = true;
    if (lab) lab.textContent = `${Math.ceil(left / 1000)}초`;
    btn.title = `${Math.ceil(left / 1000)}초 뒤 수확`;
  } else {
    btn.disabled = S.place !== me.id;
    if (lab) lab.textContent = '수확';
    btn.title = '온실 수확 +🪙40 · 자재 25';
  }
}

function updateScoutPanel() {
  const me = S.me;
  if (!me) return;
  const run = me.scout?.run;
  const st = $('#scoutStatus');
  const slot = $('#scoutSlot');
  if (run) {
    const left = Math.max(0, run.endAt - (Date.now() + S.serverOffset));
    slot.textContent = run.arrived ? '마을에 도착' : '이동 중';
    st.innerHTML = `✉️ <b>${escapeHtml(run.toNick)}</b> 마을로 파견 중<br>
      ${run.arrived ? '도착 완료' : '도착까지 ' + Math.ceil((run.arriveAt - (Date.now() + S.serverOffset)) / 1000) + '초'} ·
      귀환까지 ${fmtLeft(left)}`;
  } else {
    slot.textContent = '대기 중';
    st.textContent = '아직 보낸 소식꾼이 없어요.';
  }
  const d = me.scout?.daily || { mat: 0, coin: 0 };
  $('#capMat').textContent = `${d.mat} / 60`;
  $('#capMatBar').style.width = clamp(d.mat / 60 * 100, 0, 100) + '%';
  $('#capCoin').textContent = `${d.coin} / 75`;
  $('#capCoinBar').style.width = clamp(d.coin / 75 * 100, 0, 100) + '%';
  renderNews();
}

function renderNews() {
  const list = $('#newsList');
  if (!list) return;
  const news = S.me?.scout?.news || [];
  list.innerHTML = '';
  for (const n of news.slice().reverse().slice(0, 3)) {
    const div = document.createElement('div');
    div.className = 'news';
    div.innerHTML = `<b>📮 ${escapeHtml(n.toNick)} 마을 소식</b><br>${escapeHtml(n.rumor)}<br>
      <span class="muted">인사 ${n.greets}번 · 🪙${n.reward.coins} · 자재 ${Object.values(n.reward.mats).reduce((a, b) => a + b, 0)}${n.reward.rare ? ' · 💠1' : ''}</span>`;
    list.appendChild(div);
  }
}

function fmtLeft(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s}초`;
}

/* ---------- 채팅 ---------- */
function myLang() { return S.lang || 'ko'; }

const QUICK = {
  ko: ['안녕!', '같이 놀자!', '고마워!', '예뻐!', '소식꾼 보냈어!'],
  en: ['Hello!', "Let's play!", 'Thanks!', 'Pretty!', 'I sent my messenger!'],
  ja: ['こんにちは！', '一緒に遊ぼう！', 'ありがとう！', 'きれい！', '使いを送ったよ']
};
function renderQuick() {
  const list = QUICK[myLang()] || QUICK.ko;
  $$('#quickPhrases button').forEach((b, i) => {
    if (list[i]) { b.textContent = list[i]; b.dataset.phrase = list[i]; }
  });
}

function messageText(m) {
  const lang = myLang();
  if (m.kind === 'sys') return { text: m.text, tag: '' };
  if (m.lang !== lang && S.auto && m.tr && m.tr[lang] && m.tr[lang] !== m.text) {
    return { text: m.tr[lang], tag: 'T' };
  }
  if (m.lang !== lang) return { text: m.text, tag: 'O' };
  return { text: m.text, tag: '' };
}

function renderChat(scroll) {
  const log = $('#chatLog');
  if (!log) return;
  log.innerHTML = '';
  for (const m of S.chats) {
    const div = document.createElement('div');
    if (m.kind === 'sys') {
      div.className = 'msg sys';
      div.innerHTML = `<span class="bub">${escapeHtml(m.text)}</span>`;
    } else {
      const mine = m.from === S.me?.id;
      div.className = 'msg' + (mine ? ' me' : '');
      const { text, tag } = messageText(m);
      div.innerHTML = `<div class="who">${styleGlyph(m.style)} ${escapeHtml(m.nick)}</div>
        <span class="bub">${escapeHtml(text)}${tag === 'T' ? '<span class="tagT">번역</span>' : tag === 'O' ? '<span class="tagO">원문</span>' : ''}</span>`;
    }
    log.appendChild(div);
  }
  if (scroll) log.scrollTop = log.scrollHeight;
  if (S.panel !== 'chat' && scroll) {
    S.unread += 1;
    const badge = $('#chatBadge');
    badge.textContent = S.unread;
    badge.classList.remove('hidden');
  }
}

function isChatOpen() { return $('#chatDock').classList.contains('open'); }

function showChatErr(text) {
  const el = $('#chatErr');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(showChatErr._t);
  showChatErr._t = setTimeout(() => el.classList.remove('on'), 4000);
}

function sendChat() {
  const input = $('#chatInput');
  const text = input.value.trim();
  if (!text) return;
  if (send({ t: 'chat', text, lang: myLang() })) input.value = '';
}

/* ---------- 토스트 ---------- */
let toastTimer = null;
function toast(text, kind) {
  const el = $('#toast');
  el.querySelector('.t').textContent = text;
  el.className = 'on ' + (kind || '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = kind || ''; }, 2600);
}

/* ---------- 캔버스 위 떠오르는 득표 텍스트 (+🪵 +3 등) ---------- */
function addFloat(wx, wy, text, color) {
  S.floats.push({ x: wx, y: wy, text, color: color || '#fff7d6', at: performance.now(), dur: 1500 });
  if (S.floats.length > 24) S.floats.shift();
}
function drawFloats(ts) {
  if (!S.floats.length) return;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = S.floats.length - 1; i >= 0; i--) {
    const f = S.floats[i];
    const age = ts - f.at;
    if (age < 0 || age > f.dur) { S.floats.splice(i, 1); continue; }
    const p = age / f.dur;
    const y = f.y - p * 26;
    const alpha = p < 0.7 ? 1 : Math.max(0, 1 - (p - 0.7) / 0.3);
    const size = 12 + Math.round((1 - p) * 3);
    ctx.font = `900 ${size}px system-ui, sans-serif`;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(43,29,20,.92)';
    ctx.strokeText(f.text, f.x, y);
    ctx.fillStyle = f.color || '#fff7d6';
    ctx.fillText(f.text, f.x, y);
  }
  ctx.restore();
}

/* ---------- 카메라 (줌 0.45~2.5x · 팬) ---------- */
function isMobileLike() {
  const touch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || (navigator.maxTouchPoints || 0) > 0;
  return window.innerWidth <= 960 || touch;
}
function fitZoomForView() {
  const r = stageBox();
  const w = Math.max(1, r.width), h = Math.max(1, r.height);
  return Math.min(w / CW, h / CH);
}
function clampZoom(z) { return clamp(z, ZOOM.min, ZOOM.max); }
function clampCamera() {
  const r = stageBox();
  const vw = Math.max(1, r.width) / S.zoom, vh = Math.max(1, r.height) / S.zoom;
  S.cam.x = vw >= CW ? CW / 2 : clamp(S.cam.x, vw / 2, CW - vw / 2);
  S.cam.y = vh >= CH ? CH / 2 : clamp(S.cam.y, vh / 2, CH - vh / 2);
}
function defaultZoom() {
  if (isMobileLike()) return ZOOM.defMobile; // 폰·태블릿은 크게(1.7×) 시작
  return clamp(fitZoomForView(), 0.6, 1.0);
}
function resetCamera() {
  S.zoom = defaultZoom();
  const gh = tileScreen(GH_CX, GH_CY, 0);
  const pl = tileScreen(S.pos.x, S.pos.y, 0);
  S.cam.x = (gh.sx + pl.sx) / 2;
  S.cam.y = (gh.sy + pl.sy + 8) / 2;
  clampCamera();
  updateZoomUi();
}
function fitAll() {
  S.zoom = clampZoom(fitZoomForView());
  S.cam.x = CW / 2;
  S.cam.y = CH / 2;
  clampCamera();
  updateZoomUi();
}
function updateZoomUi() {
  const el = $('#zoomPct');
  if (el) el.textContent = `${Math.round(S.zoom * 100)}%`;
}
function worldToClient(wx, wy) {
  const rect = stageBox();
  const vw = rect.width / S.zoom, vh = rect.height / S.zoom;
  return {
    x: rect.left + (wx - (S.cam.x - vw / 2)) * S.zoom,
    y: rect.top + (wy - (S.cam.y - vh / 2)) * S.zoom,
    scale: S.zoom
  };
}
function clientToWorld(cx, cy) {
  const rect = stageBox();
  const vw = rect.width / S.zoom, vh = rect.height / S.zoom;
  return {
    x: S.cam.x - vw / 2 + ((cx - rect.left) / Math.max(1, rect.width)) * vw,
    y: S.cam.y - vh / 2 + ((cy - rect.top) / Math.max(1, rect.height)) * vh,
    rect
  };
}
function zoomAt(clientX, clientY, nextZoom) {
  const rect = stageBox();
  const z0 = S.zoom;
  const w0 = rect.width / z0, h0 = rect.height / z0;
  const fx = (clientX - rect.left) / Math.max(1, rect.width);
  const fy = (clientY - rect.top) / Math.max(1, rect.height);
  const wx = S.cam.x - w0 / 2 + fx * w0;
  const wy = S.cam.y - h0 / 2 + fy * h0;
  const z1 = clampZoom(nextZoom);
  S.zoom = z1;
  const w1 = rect.width / z1, h1 = rect.height / z1;
  S.cam.x = wx + (0.5 - fx) * w1;
  S.cam.y = wy + (0.5 - fy) * h1;
  clampCamera();
  updateZoomUi();
}
function zoomCenter(mult) {
  const rect = stageBox();
  zoomAt(rect.left + rect.width / 2, rect.top + rect.height / 2, S.zoom * mult);
}

/* ---------- 입력 (탭 · 한 손가락 팬 · 두 손가락 핀치 줌 · 휠 줌) ---------- */
const pointers = new Map();
let gesture = null;

function canvasPoint(ev) {
  const lp = viewportToLocal(ev.clientX, ev.clientY);
  const w = clientToWorld(lp.x, lp.y);
  return { x: w.x, y: w.y };
}

function onPointerDown(ev) {
  if (!S.me) return;
  ev.preventDefault();
  try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
  const lp = viewportToLocal(ev.clientX, ev.clientY);
  pointers.set(ev.pointerId, { x: lp.x, y: lp.y });
  if (pointers.size === 1) {
    gesture = {
      mode: 'tap', id: ev.pointerId,
      startX: lp.x, startY: lp.y,
      startCam: { x: S.cam.x, y: S.cam.y }, moved: false
    };
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const rect = stageBox();
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const vw = rect.width / S.zoom, vh = rect.height / S.zoom;
    gesture = {
      mode: 'pinch',
      dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
      zoom: S.zoom,
      worldMid: {
        x: S.cam.x - vw / 2 + ((mid.x - rect.left) / Math.max(1, rect.width)) * vw,
        y: S.cam.y - vh / 2 + ((mid.y - rect.top) / Math.max(1, rect.height)) * vh
      }
    };
  }
}

function onPointerMove(ev) {
  const p = pointers.get(ev.pointerId);
  if (!p || !S.me) return;
  const lp = viewportToLocal(ev.clientX, ev.clientY);
  p.x = lp.x; p.y = lp.y;
  if (pointers.size === 2 && gesture && gesture.mode === 'pinch') {
    ev.preventDefault();
    const [a, b] = [...pointers.values()];
    const rect = stageBox();
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const nz = clampZoom(gesture.zoom * (dist / gesture.dist));
    S.zoom = nz;
    const vw = rect.width / nz, vh = rect.height / nz;
    const fx = (mid.x - rect.left) / Math.max(1, rect.width);
    const fy = (mid.y - rect.top) / Math.max(1, rect.height);
    S.cam.x = gesture.worldMid.x + (0.5 - fx) * vw;
    S.cam.y = gesture.worldMid.y + (0.5 - fy) * vh;
    clampCamera();
    updateZoomUi();
    return;
  }
  if (pointers.size === 1 && gesture && gesture.mode !== 'pinch') {
    const dx = lp.x - gesture.startX, dy = lp.y - gesture.startY;
    if (!gesture.moved && Math.hypot(dx, dy) > 8) gesture.moved = true;
    if (gesture.moved) {
      ev.preventDefault();
      gesture.mode = 'pan';
      S.cam.x = gesture.startCam.x - dx / S.zoom;
      S.cam.y = gesture.startCam.y - dy / S.zoom;
      clampCamera();
    }
  }
}

function onPointerUp(ev) {
  const p = pointers.get(ev.pointerId);
  if (!p) return;
  pointers.delete(ev.pointerId);
  if (gesture && gesture.mode === 'pinch') {
    if (pointers.size === 1) {
      const q = [...pointers.values()][0];
      gesture = { mode: 'pan', id: ev.pointerId, startX: q.x, startY: q.y, startCam: { x: S.cam.x, y: S.cam.y }, moved: true };
    } else gesture = null;
    return;
  }
  if (gesture && gesture.mode === 'tap' && pointers.size === 0) {
    if (!gesture.moved) handleTap(gesture.startX, gesture.startY);
    gesture = null;
  } else if (pointers.size === 0) {
    gesture = null;
  }
}

function onWheel(ev) {
  if (!S.me) return;
  ev.preventDefault();
  const lp = viewportToLocal(ev.clientX, ev.clientY);
  zoomAt(lp.x, lp.y, S.zoom * Math.exp(-ev.deltaY * 0.0015));
}

/* ---------- 걸어가서 수확 (물 건너 원격 수확·순간이동 금지) ---------- */
const BLOCKED_BY_WATER_MSG = '물이 가로막고 있어 갈 수 없어요! 🛠 공사로 길·매립을 놓아 건너가 보세요.';
function serverNow() { return Date.now() + S.serverOffset; }
function isNearTile(tx, ty, r = 1.5) {
  return Math.abs(S.pos.x - (tx + 0.5)) <= r && Math.abs(S.pos.y - (ty + 0.5)) <= r;
}
function blockedToast() { toast(BLOCKED_BY_WATER_MSG, 'bad'); }
function standTilesAround(x, y) { return [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1], [x, y]]; }
let GH_STANDS = null;
function greenhouseStands() {
  if (GH_STANDS) return GH_STANDS;
  const out = [];
  for (const [gx, gy] of GH_TILES) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = gx + dx, ny = gy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_N || ny >= MAP_N) continue;
      if (GH_TILES.some(([a, b]) => a === nx && b === ny)) continue;
      if (!out.some(([a, b]) => a === nx && b === ny)) out.push([nx, ny]);
    }
  }
  GH_STANDS = out;
  return out;
}

/** 목표 타일(들)까지 BFS 경로로 걸어가 도착하면 cb 실행.
 *  이미 가까우면(<=1.5타일) 바로 실행. 물에 막혀 길이 없으면 수확하지 않고 안내만 띄운다. */
function walkToTarget(targetTiles, standTiles, cb) {
  if (!S.me) return false;
  if (targetTiles.some(([x, y]) => isNearTile(x, y))) { cb(); return true; }
  const startX = Math.floor(S.pos.x), startY = Math.floor(S.pos.y);
  let bestPath = null;
  for (const [x, y] of standTiles) {
    if (!walkable(x, y)) continue;
    if (x === startX && y === startY) continue;
    const path = findPath(S.pos.x, S.pos.y, x, y);
    if (path.length && (!bestPath || path.length < bestPath.length)) bestPath = path;
  }
  if (!bestPath) { blockedToast(); return false; }
  S.pending = cb;
  S.path = bestPath;
  return true;
}

function harvestGreenhouse() {
  if (!S.me) return;
  if (S.place !== S.me.id) { toast('내 마을에서만 수확할 수 있어요.', 'bad'); return; }
  walkToTarget(GH_TILES, greenhouseStands(), () => send({ t: 'harvest' }));
}

function tapNode(idx) {
  if (S.place !== S.me.id) { toast('남의 마을 자재는 채집할 수 없어요. 내 마을에서 채집해 보세요.', 'bad'); return; }
  const nx = idx % MAP_N, ny = Math.floor(idx / MAP_N);
  walkToTarget([[nx, ny]], standTilesAround(nx, ny), () => send({ t: 'gather', idx }));
}

function tapTree(idx) {
  if (S.place !== S.me.id) { toast('남의 마을 나무는 수확할 수 없어요. 내 마을에서 해 보세요.', 'bad'); return; }
  const tx = idx % MAP_N, ty = Math.floor(idx / MAP_N);
  const until = (S.treeCd && S.treeCd[idx]) || 0;
  const left = until - serverNow();
  if (left > 0) {
    const sec = Math.ceil(left / 1000);
    toast(`이미 수확했어요 · ${sec}초 뒤 다시 열려요`, 'bad');
    const z = T.heights[idx] || 0;
    const { sx, sy } = tileScreen(tx, ty, z);
    addFloat(sx, sy - 34, `⏳ ${sec}초`, '#ffe9a8');
    return;
  }
  walkToTarget([[tx, ty]], standTilesAround(tx, ty), () => send({ t: 'tree', idx }));
}

function nodeHitAt(px, py, radius) {
  let best = null;
  for (const k of Object.keys(T.nodes)) {
    const idx = Number(k);
    const { sx, sy } = nodeScreen(idx);
    const d = Math.hypot(px - sx, py - sy);
    if (d < radius && (!best || d < best.dist)) best = { idx, dist: d };
  }
  return best;
}

/** 나무 판정 — 몸통(바닥)부터 잎(캐노피)까지 넉넉한 사각형 (42×51 스프라이트). 겹치면 앞쪽 나무 우선 */
function treeHitAt(px, py) {
  let best = null;
  for (const d of T.decs) {
    if (d.type !== 'tree') continue;
    const idx = idxOf(d.x, d.y);
    const z = T.heights[idx] || 0;
    const { sx, sy } = tileScreen(d.x, d.y, z);
    if (px < sx - 24 || px > sx + 24 || py < sy - 42 || py > sy + 14) continue;
    const depth = d.x + d.y;
    const dist = Math.hypot(px - sx, py - (sy - 12));
    if (!best || depth > best.depth || (depth === best.depth && dist < best.dist)) best = { x: d.x, y: d.y, idx, depth, dist };
  }
  return best;
}

function selectBlockAt(t) {
  const bx = Math.floor(t.x / BLOCK), by = Math.floor(t.y / BLOCK);
  S.blockSel = { bx, by };
  $('#mapBlock').textContent = `(${bx}, ${by})`;
  const cost = OPS_LOCAL[S.tool];
  if (!cost) return;
  $('#btnApply').hidden = false;
  $('#btnApply').textContent = `${cost.icon} ${cost.name} 실행`;
  $('#tbHint').textContent = `블록 (${bx}, ${by}) 선택 · ${cost.name} 🪙${cost.coins} + ${cost.matName} ${cost.matN}`;
  if (S.place !== S.me.id) { toast('남의 마을은 공사할 수 없어요. 내 마을에서 해 보세요.', 'bad'); }
}

function handleTap(clientX, clientY) {
  if (!S.me) return;
  const { x, y } = clientToWorld(clientX, clientY);

  // 0) 공사 도구를 든 동안에는 탭 = 지형 블록 선택 (나무·노드·온실을 가로채지 않는다)
  if (S.tool) {
    const t0 = pickTile(x, y);
    if (t0) selectBlockAt(t0);
    return;
  }

  // 1) 소식꾼 인사
  for (const sc of (S.village?.scouts || [])) {
    const p = scoutPosition(sc.fromId);
    const { sx, sy } = tileScreen(p.x, p.y, 0);
    if (Math.hypot(x - sx, y - (sy - 10)) < 26) {
      if (S.place !== S.me.id) { toast('소식꾼은 내 마을에서 만날 수 있어요.', 'bad'); return; }
      walkNear(p.x, p.y, () => { send({ t: 'greet', fromId: sc.fromId }); });
      return;
    }
  }

  // 2) 자재 노드 (정확한 원) → 나무(넉넉한 사각형) → 자재 노드 (넓은 원)
  const preciseNode = nodeHitAt(x, y, 22);
  if (preciseNode) { tapNode(preciseNode.idx); return; }
  const tree = treeHitAt(x, y);
  if (tree) { tapTree(tree.idx); return; }
  const looseNode = nodeHitAt(x, y, 30);
  if (looseNode) { tapNode(looseNode.idx); return; }

  // 3) 온실 수확 (픽셀 알파 판정 — 지붕/몸통을 탭해도 인식) → 온실 앞까지 걸어간 뒤 수확
  const tapTile = pickTile(x, y);
  const onGhTile = !!(tapTile && GH_TILES.some(([gx, gy]) => tapTile.x === gx && tapTile.y === gy));
  const inFrontOfGh = !!(tapTile && (tapTile.x + tapTile.y) >= 23);
  const onGreenhouse = onGhTile || (inFrontOfGh && ghContains(x, y));
  if (onGreenhouse) {
    harvestGreenhouse();
    return;
  }

  // 4) 타일로 걸어가기
  const t = tapTile;
  if (!t) return;
  S.pending = null;
  const path = findPath(S.pos.x, S.pos.y, t.x, t.y);
  if (path.length) S.path = path; else { S.path = []; blockedToast(); }
}

function walkNear(tx, ty, cb) {
  if (!S.me) return;
  const opts = [[tx + 1, ty], [tx - 1, ty], [tx, ty + 1], [tx, ty - 1], [tx, ty]];
  let chosen = null;
  for (const [x, y] of opts) {
    if (!walkable(x, y)) continue;
    const path = findPath(S.pos.x, S.pos.y, x, y);
    if (path.length) { chosen = path; break; }
  }
  if (!chosen) { cb(); return; }
  S.pending = cb;
  S.path = chosen;
}

function runPending() {
  const fn = S.pending;
  S.pending = null;
  if (typeof fn === 'function') fn();
}

/* ---------- 테마 ---------- */
function setTheme(name, announce) {
  S.theme = PALETTES[name] ? name : 'default';
  PAL = PALETTES[S.theme];
  document.body.dataset.theme = S.theme;
  localStorage.setItem(STORAGE.theme, S.theme);
  buildTiles();
  $$('#themeGrid .theme-card').forEach(b => b.classList.toggle('on', b.dataset.theme === S.theme));
  if (announce) toast(S.theme === 'default' ? '기본 테마' : S.theme === 'cba' ? '색각 배려 A · 적록' : '색각 배경 B · 청황', 'good');
}

/* ---------- 지형 공사 툴 ---------- */
const OPS_LOCAL = {
  path: { name: '길', icon: '🛤️', coins: 60, matName: '목재', matN: 15 },
  flower: { name: '꽃밭', icon: '🌸', coins: 120, matName: '꽃씨', matN: 30 },
  water: { name: '연못', icon: '💧', coins: 150, matName: '돌', matN: 40 },
  land: { name: '매립', icon: '🪨', coins: 180, matName: '돌', matN: 50 }
};
const opName = k => (OPS_LOCAL[k] || {}).name || k;

function buildToolbar() {
  const wrap = $('#toolWrap');
  wrap.innerHTML = '';
  for (const [key, op] of Object.entries(OPS_LOCAL)) {
    const b = document.createElement('button');
    b.className = 'tool';
    b.dataset.op = key;
    b.innerHTML = `<span class="t-ico">${op.icon}</span><span class="t-name">${op.name}</span><span class="t-cost">🪙${op.coins}·${op.matName}${op.matN}</span>`;
    b.addEventListener('click', () => {
      if (S.tool === key) {
        S.tool = null;
        S.blockSel = null;
        $('#btnApply').hidden = true;
        $('#tbHint').textContent = '지형을 탭해 블록을 고르세요.';
      } else {
        S.tool = key;
        $('#tbHint').textContent = `${op.name}: 지형을 탭해 블록 선택`;
      }
      $$('#toolWrap .tool').forEach(el => el.classList.toggle('on', el.dataset.op === S.tool));
    });
    wrap.appendChild(b);
  }
}

function applyTerra() {
  if (!S.tool || !S.blockSel) { toast('공사할 블록과 종류를 먼저 골라 주세요.', 'bad'); return; }
  if (S.place !== S.me.id) { toast('내 마을에서만 공사할 수 있어요.', 'bad'); return; }
  send({ t: 'terra', op: S.tool, bx: S.blockSel.bx, by: S.blockSel.by });
}

/* ---------- 모달 공통 ---------- */
function openModal(id) { $(id).classList.add('open'); }
function closeModal(id) { $(id).classList.remove('open'); }
$$('.modal').forEach(m => {
  m.addEventListener('click', e => {
    if (e.target === m || e.target.hasAttribute('data-close')) m.classList.remove('open');
  });
});

/* ---------- 상점 ---------- */
function renderShop(tab) {
  const body = $('#shopBody');
  const me = S.me;
  if (!me) return;
  body.innerHTML = '';
  if (tab === 'gem') {
    body.innerHTML = `<p class="muted">1차 재화는 실제 과금 전용이에요. 지금은 테스트 결제로만 충전돼요.</p><div class="shop-grid" id="gemGrid"></div>`;
    const grid = $('#gemGrid');
    for (const pack of [{ id: 'g100', gems: 100, price: 1200 }, { id: 'g300', gems: 330, price: 3300 }, { id: 'g1000', gems: 1150, price: 9900 }]) {
      const d = document.createElement('div');
      d.className = 'shop-item';
      d.innerHTML = `<div class="n">✦ 별빛 ${pack.gems}</div><div class="p">₩${pack.price.toLocaleString('ko-KR')} <span class="demo">테스트</span></div>`;
      const b = document.createElement('button');
      b.className = 'btn small green';
      b.textContent = '충전하기';
      b.onclick = () => { send({ t: 'shop', action: 'gem', arg: pack.id }); renderShop('gem'); };
      d.appendChild(b);
      grid.appendChild(d);
    }
  } else if (tab === 'coin') {
    const spent = me.exchange?.spent || 0;
    const left = 200 - spent;
    body.innerHTML = `<p class="muted">1✦ = 100🪙 · 오늘 ${spent}/200 사용 (남은 ${left}🪙)</p>
      <div class="shop-grid" id="coinGrid"></div>`;
    const grid = $('#coinGrid');
    for (const n of [100, 200]) {
      const d = document.createElement('div');
      d.className = 'shop-item';
      d.innerHTML = `<div class="n">🪙 코인 ${n}</div><div class="p">✦${Math.ceil(n / 100)} 소모</div>`;
      const b = document.createElement('button');
      b.className = 'btn small';
      b.textContent = '교환';
      b.disabled = left < n;
      b.onclick = () => { send({ t: 'shop', action: 'coin', arg: n }); setTimeout(() => renderShop('coin'), 300); };
      d.appendChild(b);
      grid.appendChild(d);
    }
  } else if (tab === 'mat') {
    body.innerHTML = `<p class="muted">온실 코인 60🪙 = 자재 30개</p><div class="shop-grid" id="matGrid"></div>`;
    const grid = $('#matGrid');
    for (const [k, info] of Object.entries({ wood: ['🪵', '목재'], seed: ['🌸', '꽃씨'], stone: ['🪨', '돌'] })) {
      const d = document.createElement('div');
      d.className = 'shop-item';
      d.innerHTML = `<div class="n">${info[0]} ${info[1]} 30</div><div class="p">🪙60 · 보유 ${me.mats[k] || 0}</div>`;
      const b = document.createElement('button');
      b.className = 'btn small';
      b.textContent = '구매';
      b.onclick = () => { send({ t: 'shop', action: 'mat', arg: k }); setTimeout(() => renderShop('mat'), 300); };
      d.appendChild(b);
      grid.appendChild(d);
    }
  } else if (tab === 'coupon') {
    body.innerHTML = `<p class="muted">테스트 쿠폰: <b>PORONG</b>(✦50) · <b>PORONGHOME</b>(🪙200)</p>
      <div class="field"><label for="couponInput">쿠폰 코드</label><input id="couponInput" type="text" placeholder="PORONG"></div>
      <button class="btn green block" id="couponBtn">쿠폰 사용</button>`;
    $('#couponBtn').onclick = () => {
      const v = $('#couponInput').value.trim();
      send({ t: 'shop', action: 'coupon', arg: v });
    };
  }
}

/* ---------- 소식꾼 모달 ---------- */
function renderScoutModal() {
  const me = S.me;
  if (!me) return;
  drawCharInto($('#scoutPreview'), me.style, me.avatar);
  $('#scoutMe').textContent = `${me.nick}의 도트 캐릭터`;
  const grid = $('#scoutTargets');
  grid.innerHTML = '';
  const run = me.scout?.run;
  for (const p of S.players) {
    if (p.id === me.id) continue;
    const d = document.createElement('div');
    d.className = 'fam-card';
    const online = S.presence.some(pr => pr.id === p.id);
    d.innerHTML = `<b>${styleGlyph(p.style)} ${escapeHtml(p.nick)} 마을</b>
      <small>${escapeHtml(p.presetName || '')} · ${online ? '접속 중' : '오프라인'}</small>`;
    const b = document.createElement('button');
    b.className = 'btn small green';
    b.textContent = run ? (run.toId === p.id ? '파견 중' : '파견 중…') : '✉️ 보내기';
    b.disabled = !!run;
    b.onclick = () => {
      send({ t: 'dispatch', toId: p.id });
      setTimeout(() => { renderScoutModal(); renderAll(); }, 400);
    };
    d.appendChild(b);
    grid.appendChild(d);
  }
  $('#scoutMsg').textContent = run ? `이미 ${run.toNick} 마을로 보냈어요. 귀환하면 다시 보낼 수 있어요.` : '';
}

/* ---------- 설정 ---------- */
function buildSwatches(container, kind, cfg, onChange) {
  if (!container) return;
  container.innerHTML = `<span class="opt-label">${kind === 'skin' ? '피부' : kind === 'outfit' ? '옷' : '모자'}</span>`;
  const list = kind === 'skin' ? SKINS.map((s, i) => ({ i, color: s.a }))
    : kind === 'outfit' ? OUTFITS.map((o, i) => ({ i, color: o.b }))
      : HATS.map((h, i) => ({ i, label: h }));
  for (const item of list) {
    const b = document.createElement('button');
    b.className = 'sw' + (kind !== 'hat' ? ' color' : '') + ((cfg[kind] || 0) === item.i ? ' on' : '');
    b.dataset.i = item.i;
    if (kind === 'hat') b.textContent = item.label;
    else b.style.background = item.color;
    b.onclick = () => {
      cfg[kind] = item.i;
      $$('.sw', container).forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      onChange(cfg);
    };
    container.appendChild(b);
  }
}

/* ---------- 주기 UI 갱신 (수확 쿨다운·소식꾼) ---------- */
function startUiLoop() {
  if (startUiLoop._t) return;
  startUiLoop._t = setInterval(() => {
    updateHarvest();
    updateScoutPanel();
  }, 1000);
}

/* ---------- 유틸 ---------- */
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function resizeCanvas() {
  clampCamera();
  present();
}

/* ---------- 패널(드로어·팝오버) — 버튼을 누르면 펼쳐지고 다시 누르거나 바깥을 누르면 닫힌다 ---------- */
const PANELS = { build: '#buildDrawer', people: '#peopleDrawer', chat: '#chatDock', emote: '#emoteBar' };
const PANEL_BTNS = { build: '#btnBuild', people: '#btnPeople', chat: '#btnChat', emote: '#btnEmote' };
function applyPanel() {
  for (const [k, sel] of Object.entries(PANELS)) {
    const el = $(sel); if (!el) continue;
    el.classList.toggle('open', S.panel === k);
    const btn = $(PANEL_BTNS[k]);
    if (btn) {
      btn.classList.toggle('on', S.panel === k);
      btn.setAttribute('aria-pressed', S.panel === k ? 'true' : 'false');
    }
  }
}
function setPanel(name) {
  S.panel = (S.panel === name) ? null : name;
  applyPanel();
  if (S.panel === 'chat') {
    S.unread = 0;
    const badge = $('#chatBadge'); if (badge) badge.classList.add('hidden');
    const log = $('#chatLog'); if (log) log.scrollTop = log.scrollHeight;
  }
  if (S.panel === 'people') updateScoutPanel();
}
function closeAllPanels() { if (S.panel) { S.panel = null; applyPanel(); } }

/* ---------- 강제 가로모드(방향) + 전체화면 가로 잠금 ---------- */
async function enterFullscreenLandscape() {
  try {
    const el = document.documentElement;
    if (isMobileLike() && !document.fullscreenElement && el.requestFullscreen) {
      const p = el.requestFullscreen({ navigationUI: 'hide' });
      if (p && typeof p.catch === 'function') await p.catch(() => {});
    }
  } catch (e) { /* 전체화면 미지원/거부 */ }
  try {
    if (document.fullscreenElement && screen.orientation && typeof screen.orientation.lock === 'function') {
      const p2 = screen.orientation.lock('landscape');
      if (p2 && typeof p2.catch === 'function') await p2.catch(() => {});
    }
  } catch (e) { /* 방향 잠금 미지원/거부 — CSS 90° 회전이 계속 가로를 유지한다 */ }
  syncOrientationMode();
  resizeCanvas();
}

function initOrientation() {
  const fsBtn = $('#btnFullscreen');
  if (fsBtn) {
    fsBtn.onclick = () => enterFullscreenLandscape();
    const refresh = () => {
      const on = !!document.fullscreenElement;
      fsBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      fsBtn.classList.toggle('on', on);
    };
    document.addEventListener('fullscreenchange', refresh);
    refresh();
  }
  window.addEventListener('resize', () => { syncOrientationMode(); resizeCanvas(); });
  window.addEventListener('orientationchange', () => { syncOrientationMode(); setTimeout(() => { syncOrientationMode(); resizeCanvas(); }, 220); });
}

/* ---------- 로비(입장) — 방 코드·닉네임·캐릭터 외형만 ---------- */
let lobbyStyle = 'gardener';
const lobbyAvatar = { skin: 0, outfit: 0, hat: 0 };
const lobbyProfile = { nick: '', room: 'PORONG-HOME' };

function saveLobbyProfile() {
  try {
    const p = loadProfile() || {};
    localStorage.setItem(STORAGE.profile, JSON.stringify({
      ...p,
      nick: lobbyProfile.nick,
      style: lobbyStyle,
      avatar: { ...lobbyAvatar },
      room: lobbyProfile.room || 'PORONG-HOME'
    }));
  } catch (e) { /* ignore */ }
}

function setLobbyStyle(style, save) {
  lobbyStyle = STYLE_GLYPH[style] ? style : 'gardener';
  $$('#styleGrid .style-card').forEach(x => x.classList.toggle('on', x.dataset.style === lobbyStyle));
  drawCharInto($('#joinPreview'), lobbyStyle, lobbyAvatar);
  if (save) saveLobbyProfile();
}

function prefillLobbyFromProfile() {
  const p = loadProfile() || null;
  if (!p) return;
  if (p.room) $('#roomCode').value = p.room;
  $('#nickInput').value = p.nick || '';
  lobbyProfile.nick = $('#nickInput').value;
  lobbyProfile.room = $('#roomCode').value;
  if (p.style && STYLE_GLYPH[p.style]) lobbyStyle = p.style;
  $$('#styleGrid .style-card').forEach(x => x.classList.toggle('on', x.dataset.style === lobbyStyle));
  if (p.avatar) Object.assign(lobbyAvatar, p.avatar);
  $$('#skinOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.skin));
  $$('#outfitOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.outfit));
  drawCharInto($('#joinPreview'), lobbyStyle, lobbyAvatar);
}

function initJoinScreen() {
  const previews = () => {
    drawCharInto($('#joinPreview'), lobbyStyle, lobbyAvatar);
    drawCharInto($('#setPreview'), lobbyStyle, lobbyAvatar);
  };
  buildSwatches($('#skinOpts'), 'skin', lobbyAvatar, previews);
  buildSwatches($('#outfitOpts'), 'outfit', lobbyAvatar, previews);
  PREVIEW_HOOKS = [previews];
  previews();

  $$('#skinOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.skin));
  $$('#outfitOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.outfit));

  $('#nickDice').addEventListener('click', () => {
    const pool = NICK_SUGGESTIONS.filter(n => n !== $('#nickInput').value);
    const pick = pool[Math.floor(Math.random() * pool.length)] || NICK_SUGGESTIONS[0];
    $('#nickInput').value = pick;
    lobbyProfile.nick = pick;
    saveLobbyProfile();
  });
  $('#nickInput').addEventListener('input', () => { lobbyProfile.nick = $('#nickInput').value; saveLobbyProfile(); });
  $('#roomCode').addEventListener('input', () => { lobbyProfile.room = $('#roomCode').value; saveLobbyProfile(); });

  $$('#styleGrid .style-card').forEach(b => {
    b.addEventListener('click', () => setLobbyStyle(b.dataset.style, true));
  });

  $('#joinBtn').addEventListener('click', async () => {
    const payload = lobbyPayload();
    lobbyProfile.nick = payload.nick;
    lobbyProfile.room = payload.room;
    saveLobbyProfile();
    enterFullscreenLandscape(); // 첫 사용자 동작에서 전체화면 가로 전환 시도
    await join(payload);
  });
}

/* ---------- 게임 초기화 ---------- */
function initGame() {
  $('#gemChip').onclick = () => { renderShop('gem'); openModal('#mShop'); };
  $('#btnShop').onclick = () => { renderShop('gem'); openModal('#mShop'); };
  $('#btnScout2').onclick = () => { renderScoutModal(); openModal('#mScout'); };
  $('#btnSettings').onclick = () => { closeAllPanels(); openSettings(); };

  canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  canvas.addEventListener('pointermove', onPointerMove, { passive: false });
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  $('#btnBuild').onclick = () => setPanel('build');
  $('#btnPeople').onclick = () => setPanel('people');
  $('#btnChat').onclick = () => setPanel('chat');
  $('#btnEmote').onclick = () => setPanel('emote');
  $('#chatHandle').onclick = () => setPanel('chat');

  $('#btnUndo').onclick = () => send({ t: 'undo' });
  $('#btnApply').onclick = () => applyTerra();
  $('#btnHarvest').onclick = () => harvestGreenhouse();

  $('#zoomIn').onclick = () => zoomCenter(1.25);
  $('#zoomOut').onclick = () => zoomCenter(0.8);
  $('#zoomFit').onclick = () => fitAll();

  $('#chatSend').onclick = sendChat;
  $('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
  $('#chatLang').onchange = e => {
    S.lang = e.target.value;
    send({ t: 'profile', patch: { lang: S.lang } });
    renderQuick();
    renderChat(false);
  };
  $('#chatAuto').onchange = e => {
    S.auto = e.target.checked;
    send({ t: 'profile', patch: { autoTranslate: S.auto } });
    renderChat(false);
  };
  $$('#quickPhrases button').forEach(b => {
    b.onclick = () => { send({ t: 'chat', text: b.dataset.phrase, lang: myLang() }); };
  });
  $$('.emote').forEach(b => {
    b.onclick = () => {
      send({ t: 'emote', emoji: b.dataset.emote });
      if (S.me) S.emotes.set(S.me.id, { emoji: b.dataset.emote, at: performance.now() });
      closeAllPanels();
    };
  });

  $$('#shopTabs .tab').forEach(t => {
    t.onclick = () => {
      $$('#shopTabs .tab').forEach(x => x.classList.remove('on'));
      t.classList.add('on');
      renderShop(t.dataset.tab);
    };
  });

  $$('#themeGrid .theme-card').forEach(b => {
    b.onclick = () => setTheme(b.dataset.theme, true);
  });

  document.addEventListener('pointerdown', e => {
    if (!S.panel) return;
    // 공사 도구를 든 채 지형을 탭해 블록을 고르는 중에는 공사 드로어를 유지한다
    if (S.panel === 'build' && S.tool && e.target === canvas) return;
    if (e.target.closest('.drawer, .popover, #btnBuild, #btnPeople, #btnChat, #btnEmote, #topActions, .modal')) return;
    closeAllPanels();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAllPanels(); });
}

function openSettings() {
  const me = S.me;
  if (!me) return;
  const cfg = { ...me.avatar };
  $('#setNick').value = me.nick;
  $('#setStyle').value = me.style || 'gardener';
  $('#setLang').value = me.lang;
  $('#setAuto').checked = !!me.autoTranslate;
  const preview = () => drawCharInto($('#setPreview'), $('#setStyle').value, cfg);
  buildSwatches($('#setSkinOpts'), 'skin', cfg, preview);
  buildSwatches($('#setOutfitOpts'), 'outfit', cfg, preview);
  preview();
  PREVIEW_HOOKS = [preview];
  $$('#themeGrid .theme-card').forEach(b => b.classList.toggle('on', b.dataset.theme === S.theme));
  openModal('#mSettings');

  $('#setStyle').onchange = () => preview();
  $('#setSave').onclick = () => {
    const patch = {
      nick: $('#setNick').value.trim() || me.nick,
      style: $('#setStyle').value,
      lang: $('#setLang').value,
      autoTranslate: $('#setAuto').checked,
      avatar: cfg
    };
    send({ t: 'profile', patch });
    closeModal('#mSettings');
    setTimeout(() => { renderAll(); }, 200);
    toast('설정을 저장했어요.', 'good');
  };
  $('#btnLeave').onclick = async () => {
    closeModal('#mSettings');
    try { await api('/api/leave', { room: S.room?.code, token: S.token }); } catch (e) { /* 이미 만료돼도 로비로 */ }
    handleSessionEnd(true);
  };
}

/* ---------- 부팅 ---------- */
function boot() {
  loadArt();
  const savedTheme = localStorage.getItem(STORAGE.theme) || 'default';
  setTheme(savedTheme, false);
  buildToolbar();
  initOrientation();
  initJoinScreen();
  initSplash();
  initGame();
  prefillLobbyFromProfile();
  clampCamera();
  S.raf = requestAnimationFrame(drawScene);

  // 저장된 입장 정보가 있으면 저장 프로필과 함께 재접속을 시도한다.
  // 서버가 잠들거나 재배포로 상태가 비어 토큰을 모르면 → 새 손님으로 몰래 들어가지 않고 로비로 복귀한다.
  const token = localStorage.getItem(STORAGE.token);
  const room = localStorage.getItem(STORAGE.room);
  if (token) {
    // 저장된 세션으로 자동 이어입장하는 경우에는 스플래시를 건너뛰고 바로 입장한다
    hideSplash(true);
    $('#roomCode').value = room || 'PORONG-HOME';
    const saved = loadProfile() || {};
    api('/api/join', {
      room: room || 'PORONG-HOME',
      token,
      nick: saved.nick || undefined,
      style: saved.style || undefined,
      avatar: saved.avatar || undefined
    })
      .then(out => {
        S.token = out.token;
        enterGame(out);
      })
      .catch(() => {
        localStorage.removeItem(STORAGE.token);
        prefillLobbyFromProfile();
        showJoinScreen();
        const err = $('#joinErr');
        err.textContent = '이전 입장 정보가 만료됐어요. 이름을 확인하고 다시 입장해 주세요.';
        err.classList.add('on', 'info');
      });
  }
}

/* ---------- 디버그/검수용 훅 ---------- */
/* 좌표 규약: centerOf/screenOf/treePoint/nodePoint/pickAt 은 '화면(viewport) 좌표'를 주고받는다.
   내부 계산은 무대 로컬 좌표(강제 가로 회전 시 90° 역변환 포함)로 한다. */
window.__porong = {
  S,
  get T() { return T; },
  MAP_N, CW, CH, tileScreen, pickTile, GH_CX, GH_CY,
  worldToClient, clientToWorld, zoomAt, fitAll, resetCamera,
  isForcedLandscape, viewportToLocal, localToViewport, stageBox, serverNow,
  findPath, walkable, idxOf, sendMove,
  centerOf(tx, ty) {
    const z = T.heights[idxOf(tx, ty)] || 0;
    const { sx, sy } = tileScreen(tx, ty, z);
    const p = worldToClient(sx, sy + 8);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y, lx: p.x, ly: p.y, scale: p.scale };
  },
  screenOf(wx, wy) {
    const p = worldToClient(wx, wy);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y, lx: p.x, ly: p.y, scale: p.scale };
  },
  nodePoint(idx) {
    const { sx, sy } = nodeScreen(Number(idx));
    const p = worldToClient(sx, sy);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y };
  },
  treePoint(idx) {
    const i = Number(idx);
    const x = i % MAP_N, y = Math.floor(i / MAP_N);
    const z = T.heights[i] || 0;
    const { sx, sy } = tileScreen(x, y, z);
    const p = worldToClient(sx, sy - 14); // 나무 잎(캐노피) 중앙
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y };
  },
  pickAt(cssX, cssY) {
    const lp = viewportToLocal(cssX, cssY);
    const w = clientToWorld(lp.x, lp.y);
    return { tile: pickTile(w.x, w.y), canvas: { x: w.x, y: w.y }, rect: w.rect };
  },
  setTool(t) { S.tool = t; $$('#toolWrap .tool').forEach(el => el.classList.toggle('on', el.dataset.op === S.tool)); },
  selectBlock(bx, by) { S.blockSel = { bx, by }; },
  fit() { fitAll(); },
  setCamera(x, y, z) { if (z) S.zoom = clampZoom(z); S.cam.x = x; S.cam.y = y; clampCamera(); updateZoomUi(); }
};

document.addEventListener('DOMContentLoaded', boot);
