/* =========================================================
   포롱 온실 마을 — 클라이언트
   Canvas 2D 아이소메트릭 도트 마을 · WebSocket 실시간 · 3테마
   ========================================================= */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const MAP_N = 12, MAP_TILES = 144, BLOCK = 3, TW = 32, TH = 16, ZS = 7, OX = 200, OY = 40;
const CW = 400, CH = 240;
const GH_TILES = [[5, 5], [6, 5], [5, 6], [6, 6]];
const STORAGE = { token: 'porong_token', theme: 'porong_theme', room: 'porong_room' };

/* ---------- 상태 ---------- */
const S = {
  token: null, me: null, room: null, players: [], place: null, village: null,
  chats: [], presence: [], tool: null, blockSel: null, pending: null,
  theme: 'default', auto: true, lang: 'ko',
  pos: { x: 4.5, y: 7.5 }, dir: 'down', path: [], moving: false, lastMove: 0,
  remotes: new Map(), emotes: new Map(), scoutPos: new Map(),
  serverOffset: 0, curfew: null, demoCurfew: null, exited: false,
  ws: null, connected: false, joinBusy: false, unread: 0,
  lastTs: 0, raf: 0
};

/* ---------- 테마 팔레트 ---------- */
const PALETTES = {
  default: {
    edge: 'rgba(74,51,40,.30)',
    outline: '#4a3328',
    patternAlpha: 0.5,
    kinds: {
      g: { top: '#b9e0a1', bot: '#a9d68e', side: '#7fb76c', side2: '#6ba45b', dot: '#cdefb0', dark: '#95c77f', pattern: 'dots' },
      s: { top: '#f3e4bd', bot: '#ecd8ab', side: '#d9bd8b', side2: '#c5a775', dot: '#fcf2d8', dark: '#e3ce9e', pattern: 'speckle' },
      p: { top: '#ecdcb8', bot: '#e3cda4', side: '#cbab7d', side2: '#b6966b', dot: '#f8ecd0', dark: '#d5b98a', pattern: 'hatch' },
      f: { top: '#c1e4a6', bot: '#b1d992', side: '#86bb70', side2: '#70a35e', dot: '#f8bad0', dark: '#a5d18a', pattern: 'flowers' },
      w: { top: '#9fdaee', bot: '#8ecfe7', side: '#7bbfd8', side2: '#66abc8', dot: '#dcf5fc', dark: '#b9e8f6', pattern: 'waves' }
    }
  },
  cba: {
    edge: 'rgba(18,58,77,.45)',
    outline: '#123a4d',
    patternAlpha: 0.85,
    kinds: {
      g: { top: '#b6eef7', bot: '#a4e7f2', side: '#59b8cd', side2: '#469fb4', dot: '#ffffff', dark: '#7fd0de', pattern: 'dots' },
      s: { top: '#fffaf0', bot: '#fdf2d8', side: '#e6d3a8', side2: '#d2bd8e', dot: '#ffffff', dark: '#efe0bd', pattern: 'speckle' },
      p: { top: '#f7e8bd', bot: '#efdcab', side: '#d3b781', side2: '#bd9f68', dot: '#fffbe8', dark: '#c8a974', pattern: 'hatch' },
      f: { top: '#ffbe3d', bot: '#f5ae24', side: '#cc8510', side2: '#b0700a', dot: '#fff0b0', dark: '#c07d0c', pattern: 'flowers' },
      w: { top: '#14508c', bot: '#10447a', side: '#0a3358', side2: '#072844', dot: '#8fc6ff', dark: '#1c62a8', pattern: 'waves' }
    }
  },
  cbb: {
    edge: 'rgba(43,29,20,.6)',
    outline: '#2b1d14',
    patternAlpha: 0.95,
    kinds: {
      g: { top: '#2b8f84', bot: '#23796f', side: '#12544f', side2: '#0d4441', dot: '#8ee6d8', dark: '#1a6b62', pattern: 'dots' },
      s: { top: '#fffaf0', bot: '#fdf2d8', side: '#e2cda6', side2: '#cbb488', dot: '#ffffff', dark: '#eeddb8', pattern: 'speckle' },
      p: { top: '#f5e3bd', bot: '#ecd6a8', side: '#c9a877', side2: '#ac8b5c', dot: '#fff8e6', dark: '#bf9a66', pattern: 'hatch' },
      f: { top: '#ffc94d', bot: '#f7b62f', side: '#cc8310', side2: '#ab6a08', dot: '#fff3c0', dark: '#bf7a0c', pattern: 'flowers' },
      w: { top: '#ff8a66', bot: '#f27550', side: '#b8462a', side2: '#983520', dot: '#ffe1d6', dark: '#d45936', pattern: 'waves' }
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
const glyphName = { dad: '👨', mom: '👩', sprout: '🧒', guest: '🙂' };

/* ---------- 스프라이트 도구 ---------- */
const canvas = $('#world');
const ctx = canvas.getContext('2d');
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

/* ---------- 타일 스프라이트 ---------- */
let TOP = {}, COL = {};
function buildTiles() {
  TOP = {}; COL = {};
  const themePatternAlpha = PAL.patternAlpha;
  ['g', 's', 'p', 'f', 'w'].forEach(kind => {
    const p = PAL.kinds[kind];
    for (let v = 0; v < 3; v++) {
      TOP[kind + v] = mk(TW, TH, (x) => {
        diamondRows(x, TW / 2, 0, TW, TH, p.top, p.bot);
        x.save();
        diamondPath(x); x.clip();
        const rnd = mulberry32(kind.charCodeAt(0) * 31 + v * 977);
        // 기본 텍스처 점
        for (let i = 0; i < 7; i++) {
          const rx = Math.floor(rnd() * 24) + 4;
          const ry = Math.floor(rnd() * 12) + 2;
          const hw = (1 - Math.abs((ry - 8) / 8)) * 14;
          if (Math.abs(rx - 16) > hw - 3) continue;
          x.fillStyle = rnd() > 0.5 ? p.dot : p.dark;
          x.fillRect(rx, ry, 2, 1);
        }
        drawTilePattern(x, p.pattern, v, p, themePatternAlpha);
        x.restore();
        // 가장자리 윤곽선
        x.strokeStyle = PAL.edge;
        x.lineWidth = 1;
        x.beginPath();
        x.moveTo(16, 0.5); x.lineTo(31.5, 8); x.lineTo(16, 15.5); x.lineTo(0.5, 8);
        x.closePath();
        x.stroke();
      });
    }
    for (let z = 0; z <= 2; z++) {
      const d = z * ZS + 5;
      COL[kind + z] = mk(TW, TH + d + 2, (x) => {
        const top = 8, bot = 16;
        polyPix(x, [[0, top], [TW / 2, bot], [TW / 2, bot + d], [0, top + d]], p.side);
        polyPix(x, [[TW / 2, bot], [TW, top], [TW, top + d], [TW / 2, bot + d]], p.side2);
        x.fillStyle = 'rgba(0,0,0,.10)';
        for (let i = 0; i < d; i += 3) {
          x.fillRect(4 + (i % 5), top + 3 + i, 5, 1);
          x.fillRect(18 + (i % 4), bot + 2 + i, 6, 1);
        }
        // 측면 윤곽
        x.strokeStyle = PAL.edge;
        x.lineWidth = 1;
        x.beginPath();
        x.moveTo(0.5, top); x.lineTo(TW / 2, bot); x.lineTo(TW / 2, bot + d); x.lineTo(0.5, top + d);
        x.stroke();
        x.beginPath();
        x.moveTo(TW / 2, bot); x.lineTo(TW - 0.5, top); x.lineTo(TW - 0.5, top + d); x.lineTo(TW / 2, bot + d);
        x.stroke();
      });
    }
  });
}

function drawTilePattern(x, pattern, v, p, alpha) {
  x.globalAlpha = alpha;
  if (pattern === 'waves') {
    x.fillStyle = p.dot;
    for (let row = 0; row < 3; row++) {
      const yy = 5 + row * 4 + (v % 2);
      for (let k = 0; k < 3; k++) {
        const xx = 6 + k * 8 + ((row + v) % 2) * 3;
        x.fillRect(xx, yy, 4, 1);
        x.fillRect(xx + 2, yy + 1, 3, 1);
      }
    }
    x.fillStyle = p.dark;
    for (let k = 0; k < 2; k++) x.fillRect(10 + k * 9, 11, 3, 1);
  } else if (pattern === 'dots') {
    x.fillStyle = p.dot;
    for (let i = 0; i < 8; i++) {
      const dx = 5 + ((i * 7 + v * 3) % 22);
      const dy = 3 + ((i * 5 + v) % 11);
      if (Math.abs(dx - 16) / 14 + Math.abs(dy - 8) / 7 > 0.9) continue;
      x.fillRect(dx, dy, 1, 1);
    }
  } else if (pattern === 'hatch') {
    x.strokeStyle = p.dark;
    x.lineWidth = 1;
    for (let i = -12; i < 28; i += 5) {
      x.beginPath();
      x.moveTo(i, 16);
      x.lineTo(i + 14, 0);
      x.stroke();
    }
  } else if (pattern === 'flowers') {
    for (let i = 0; i < 4; i++) {
      const fx = 6 + ((i * 9 + v * 5) % 20);
      const fy = 4 + ((i * 6 + v * 3) % 9);
      if (Math.abs(fx - 16) / 14 + Math.abs(fy - 8) / 7 > 0.85) continue;
      x.fillStyle = p.dot;
      x.fillRect(fx, fy, 3, 3);
      x.fillStyle = p.dark;
      x.fillRect(fx + 1, fy - 1, 1, 1);
      x.fillRect(fx + 1, fy + 3, 1, 1);
      x.fillRect(fx - 1, fy + 1, 1, 1);
      x.fillRect(fx + 3, fy + 1, 1, 1);
    }
  } else if (pattern === 'speckle') {
    x.fillStyle = p.dark;
    for (let i = 0; i < 4; i++) {
      const dx = 7 + ((i * 8 + v * 4) % 18);
      const dy = 4 + ((i * 5 + v * 2) % 9);
      x.fillRect(dx, dy, 1, 1);
    }
  }
  x.globalAlpha = 1;
}

/* ---------- 큰 스프라이트 ---------- */
let GH_SPR = null, HOUSE_SPR = {}, DEC_SPR = {}, NODE_SPR = {}, AV_CACHE = new Map();

function buildGreenhouse() {
  const W = 140, H = 112;
  GH_SPR = mk(W, H, (x) => {
    const ax = 70, ay = 48;
    const A = [ax, ay], B = [ax + 32, ay + 16], C = [ax, ay + 32], D = [ax - 32, ay + 16];
    const Hh = 21;
    const up = (p, h) => [p[0], p[1] - h];
    const A1 = up(A, Hh), B1 = up(B, Hh), C1 = up(C, Hh), D1 = up(D, Hh);
    const apexH = 15;
    const M1 = [(A1[0] + B1[0]) / 2, (A1[1] + B1[1]) / 2 - apexH];
    const M2 = [(D1[0] + C1[0]) / 2, (D1[1] + C1[1]) / 2 - apexH];

    polyPix(x, [[A[0], A[1] + 2], [B[0] + 2, B[1] + 2], [C[0], C[1] + 5], [D[0] - 2, D[1] + 2]], 'rgba(50,70,45,.20)');
    diamondRows(x, ax, ay, 64, 32, '#f0e6cf', '#e3d6b8');
    for (let i = 0; i < 32; i++) {
      const t = 1 - Math.abs(((i + 0.5) / 32) * 2 - 1);
      const ww = Math.round(64 * t * 1.07);
      x.fillStyle = 'rgba(120,95,60,.20)';
      x.fillRect(ax - Math.floor(ww / 2), ay + i, 1, 1);
      x.fillRect(ax + Math.floor(ww / 2) - 1, ay + i, 1, 1);
    }
    polyPix(x, [A, B, B1, A1], '#a9d8d0', 0.9);
    polyPix(x, [A, D, D1, A1], '#9bcdc5', 0.9);
    polyPix(x, [A1, B1, C1, D1], '#d7eccd', 0.8);
    const pots = [[ax - 12, ay + 24], [ax + 12, ay + 24], [ax, ay + 18], [ax - 22, ay + 20], [ax + 22, ay + 20]];
    pots.forEach(([px, py], i) => {
      x.fillStyle = '#c98f5f'; x.fillRect(px - 4, py, 8, 5);
      x.fillStyle = '#8fc46f'; x.fillRect(px - 3, py - 6, 6, 6);
      x.fillStyle = '#a9d886'; x.fillRect(px - 1, py - 9, 3, 4);
      if (i % 2 === 0) { x.fillStyle = '#f5a8c0'; x.fillRect(px, py - 8, 2, 2); }
    });
    polyPix(x, [D, C, C1, D1], '#c3e7df', 0.62);
    polyPix(x, [C, B, B1, C1], '#b2dbd3', 0.62);
    const frame = '#456151';
    const mull = (p0, p1, n) => {
      for (let i = 1; i < n; i++) {
        const t = i / n;
        const a = [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
        x.fillStyle = frame;
        x.fillRect(Math.round(a[0]), Math.round(a[1]) - Hh, 1, Hh);
      }
    };
    mull(D, C, 2); mull(C, B, 2);
    x.fillStyle = frame;
    x.fillRect(D[0], D[1], 1, -Hh); x.fillRect(C[0] - 1, C[1], 2, -Hh); x.fillRect(B[0] - 1, B[1], 1, -Hh);
    x.fillStyle = 'rgba(255,255,255,.6)';
    x.fillRect(D[0] + 6, D[1] - 14, 2, 9);
    x.fillRect(C[0] + 5, C[1] - 15, 2, 10);
    polyPix(x, [A1, D1, M2, M1], '#eaf7f1', 0.97);
    polyPix(x, [B1, C1, M2, M1], '#dff2ec', 0.97);
    x.fillStyle = frame;
    const line = (p0, p1) => {
      const steps = Math.max(Math.abs(p1[0] - p0[0]), Math.abs(p1[1] - p0[1]));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        x.fillRect(Math.round(p0[0] + (p1[0] - p0[0]) * t), Math.round(p0[1] + (p1[1] - p0[1]) * t), 1, 1);
      }
    };
    line(A1, M1); line(M1, B1); line(A1, M2); line(M2, D1); line(B1, M1); line(C1, M2); line(M2, M1);
    line(A1, C1); line(B1, D1);
    x.fillStyle = '#f2c96a'; x.fillRect(Math.round(M1[0]) - 1, Math.round(M1[1]) - 2, 3, 3);
    x.fillStyle = '#fff6d8'; x.fillRect(Math.round(M1[0]), Math.round(M1[1]) - 3, 1, 1);
  });
  GH_SPR = outlineSprite(GH_SPR, PAL.outline);
  GH_HIT = null;
}

/* 온실 픽셀 알파 판정용 캐시 */
let GH_HIT = null;
function ghContains(px, py) {
  if (!GH_SPR) return false;
  const { sx, sy } = tileScreen(5.5, 5.5, 0);
  const gx = Math.round(px - (sx - 71));
  const gy = Math.round(py - (sy - 65));
  if (gx < 0 || gy < 0 || gx >= GH_SPR.width || gy >= GH_SPR.height) return false;
  if (!GH_HIT) {
    GH_HIT = GH_SPR.getContext('2d').getImageData(0, 0, GH_SPR.width, GH_SPR.height).data;
  }
  return GH_HIT[(gy * GH_SPR.width + gx) * 4 + 3] > 24;
}

function buildHouses() {
  HOUSE_SPR = {};
  const cfgs = [
    { wall: '#f4dfba', wall2: '#e2c79c', roof: '#d9784f', roof2: '#b95f3c', door: '#7c4b2e' },
    { wall: '#e7efd7', wall2: '#d3e0c0', roof: '#6f9dc0', roof2: '#557f9f', door: '#5f4732' }
  ];
  cfgs.forEach((c, ci) => {
    const spr = mk(64, 78, (x) => {
      const A = [32, 52], B = [50, 61], C = [32, 70], D = [14, 61];
      const Hh = 17;
      const up = (p, h) => [p[0], p[1] - h];
      const A1 = up(A, Hh), B1 = up(B, Hh), C1 = up(C, Hh), D1 = up(D, Hh);
      const apex = [32, A1[1] - 13];
      // 그림자
      polyPix(x, [[A[0], A[1] + 2], [B[0] + 2, B[1] + 2], [C[0], C[1] + 4], [D[0] - 2, D[1] + 2]], 'rgba(50,70,45,.20)');
      // 벽 (뒤는 어둡게, 앞은 밝게)
      polyPix(x, [A, B, B1, A1], c.wall2);
      polyPix(x, [A, D, D1, A1], c.wall2);
      polyPix(x, [D, C, C1, D1], c.wall);
      polyPix(x, [C, B, B1, C1], c.wall);
      // 창문
      x.fillStyle = '#ffe9a8'; x.fillRect(D[0] + 4, D[1] - 12, 5, 5);
      x.fillStyle = '#8f6a45'; x.fillRect(D[0] + 4, D[1] - 12, 5, 1); x.fillRect(D[0] + 6, D[1] - 12, 1, 5);
      x.fillStyle = '#ffe9a8'; x.fillRect(C[0] + 3, C[1] - 11, 4, 4);
      // 문
      x.fillStyle = c.door; x.fillRect(C[0] - 7, C[1] - 11, 5, 10);
      x.fillStyle = '#ffe7b0'; x.fillRect(C[0] - 4, C[1] - 6, 1, 1);
      // 지붕 (피라미드)
      polyPix(x, [A1, D1, apex], c.roof);
      polyPix(x, [B1, C1, apex], c.roof2);
      polyPix(x, [D1, C1, apex], c.roof);
      polyPix(x, [A1, B1, apex], c.roof2);
      // 지붕 능선
      x.fillStyle = 'rgba(255,255,255,.5)';
      x.fillRect(apex[0], apex[1], 1, A1[1] - apex[1]);
      // 굴뚝
      x.fillStyle = '#c9a488'; x.fillRect(B1[0] - 6, B1[1] - 16, 5, 10);
      x.fillStyle = '#a9866c'; x.fillRect(B1[0] - 6, B1[1] - 16, 5, 2);
    });
    HOUSE_SPR['house' + (ci + 1)] = outlineSprite(spr, PAL.outline);
  });
}

function buildDecs() {
  DEC_SPR = {};
  DEC_SPR.tree = outlineSprite(mk(28, 40, (x) => {
    x.fillStyle = 'rgba(50,70,45,.18)'; x.fillRect(9, 35, 12, 3);
    x.fillStyle = '#9a6b45'; x.fillRect(12, 22, 4, 13);
    x.fillStyle = '#835a39'; x.fillRect(12, 22, 1, 13);
    const blob = (cx, cy, w, h, col, col2) => {
      x.fillStyle = col;
      for (let i = 0; i < h; i++) {
        const t = 1 - Math.abs(((i + 0.5) / h) * 2 - 1);
        const ww = clamp(Math.round(w * Math.sqrt(t)), 2, w);
        x.fillRect(cx - Math.floor(ww / 2), cy + i, ww, 1);
      }
      x.fillStyle = col2; x.fillRect(cx - 3, cy + 2, 3, 2);
    };
    blob(14, 6, 22, 20, '#7cbe6f', '#a8dc92');
    blob(8, 12, 14, 12, '#6db362', '#95d083');
    blob(20, 13, 13, 11, '#77b96b', '#a2d78d');
    x.fillStyle = '#f6d07a';
    x.fillRect(9, 12, 2, 2); x.fillRect(18, 16, 2, 2);
  }), PAL.outline);
  DEC_SPR.rock = outlineSprite(mk(20, 18, (x) => {
    x.fillStyle = 'rgba(50,70,45,.18)'; x.fillRect(4, 13, 12, 3);
    x.fillStyle = '#b9b3a4'; x.fillRect(5, 7, 10, 7);
    x.fillStyle = '#cfc9ba'; x.fillRect(6, 6, 8, 3);
    x.fillStyle = '#9a9488'; x.fillRect(5, 12, 10, 2);
    x.fillStyle = '#dcd7c9'; x.fillRect(8, 7, 3, 1);
    x.fillStyle = '#8fc47a'; x.fillRect(12, 11, 3, 2);
  }), PAL.outline);
  DEC_SPR.bush = outlineSprite(mk(22, 20, (x) => {
    x.fillStyle = 'rgba(50,70,45,.16)'; x.fillRect(4, 15, 14, 2);
    x.fillStyle = '#7ab96b'; x.fillRect(4, 9, 14, 7);
    x.fillStyle = '#8fcd7d'; x.fillRect(3, 7, 16, 5);
    x.fillStyle = '#a6dc90'; x.fillRect(6, 6, 8, 3);
    x.fillStyle = '#f3a9c1'; x.fillRect(7, 9, 2, 2); x.fillRect(12, 8, 2, 2);
    x.fillStyle = '#fff'; x.fillRect(7, 9, 1, 1);
  }), PAL.outline);
  DEC_SPR.flowers = outlineSprite(mk(22, 18, (x) => {
    x.fillStyle = '#7dbb6a'; x.fillRect(4, 11, 14, 4);
    [[6, 6], [11, 4], [16, 7]].forEach(([px, py], i) => {
      x.fillStyle = '#6fae5e'; x.fillRect(px + 1, py + 3, 1, 5);
      x.fillStyle = ['#f7a7c2', '#f7d78a', '#c7a7f2'][i];
      x.fillRect(px, py, 3, 3);
      x.fillStyle = '#fff5d8'; x.fillRect(px + 1, py + 1, 1, 1);
    });
  }), PAL.outline);
}

function buildNodes() {
  NODE_SPR = {};
  NODE_SPR.wood = outlineSprite(mk(16, 16, (x) => {
    x.fillStyle = '#a9744a'; x.fillRect(3, 7, 10, 4);
    x.fillStyle = '#c08a5c'; x.fillRect(4, 6, 8, 2);
    x.fillStyle = '#e0b985'; x.fillRect(11, 7, 2, 4);
    x.fillStyle = '#8b5b34'; x.fillRect(11, 8, 2, 1);
    x.fillStyle = '#8fc47a'; x.fillRect(6, 5, 3, 1);
  }), PAL.outline);
  NODE_SPR.seed = outlineSprite(mk(16, 16, (x) => {
    x.fillStyle = '#6fae5e'; x.fillRect(8, 9, 1, 5);
    x.fillStyle = '#f7a7c2'; x.fillRect(5, 5, 4, 4);
    x.fillStyle = '#f7d78a'; x.fillRect(9, 4, 4, 4);
    x.fillStyle = '#fff6d8'; x.fillRect(6, 6, 1, 1); x.fillRect(10, 5, 1, 1);
  }), PAL.outline);
  NODE_SPR.stone = outlineSprite(mk(16, 16, (x) => {
    x.fillStyle = '#b6b0a2'; x.fillRect(4, 8, 8, 5);
    x.fillStyle = '#cfc9ba'; x.fillRect(5, 6, 6, 3);
    x.fillStyle = '#9b9589'; x.fillRect(4, 12, 8, 1);
    x.fillStyle = '#ded9ca'; x.fillRect(6, 7, 2, 1);
  }), PAL.outline);
}

/* ---------- 도트 캐릭터 ---------- */
const AVATAR_ROWS = [
  '....aaaa....',
  '...aaaaaa...',
  '..aaaaaaaa..',
  '..aeaaaaea..',
  '..aaaaaaaa..',
  '...aammaa...',
  '..bbbbbbbb..',
  '.abbbbbbbba.',
  '.abbbbbbbba.',
  '..bbbbbbbb..',
  '..bbbbbbbb..',
  '..bbb..bbb..',
  '.bbbb..bbbb.',
  '.ssss..ssss.'
];
const SKINS = [{ a: '#f7e3c8' }, { a: '#ecc9a4' }, { a: '#cfe6c0' }, { a: '#f3cbc0' }];
const OUTFITS = [{ b: '#8fbf7a', s: '#6fa45c' }, { b: '#f2b96b', s: '#d29a4f' }, { b: '#8fb6df', s: '#6f97c4' }, { b: '#e79bb4', s: '#c97f99' }, { b: '#c3a8e6', s: '#a385cc' }];
const HATS = ['없음', '🌿', '🍄', '👒'];

function drawAvatar(x, cfg, scale, ox, oy, t) {
  const sk = SKINS[(cfg.skin || 0) % SKINS.length], of = OUTFITS[(cfg.outfit || 0) % OUTFITS.length];
  const map = { a: sk.a, b: of.b, s: of.s, e: '#3a2a1e', m: '#c9737f' };
  const bob = t ? Math.round(Math.sin(t / 120)) : 0;
  oy += bob;
  for (let r = 0; r < AVATAR_ROWS.length; r++) {
    const row = AVATAR_ROWS[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.') continue;
      x.fillStyle = map[ch] || '#000';
      x.fillRect(ox + c * scale, oy + r * scale, scale, scale);
    }
  }
  const hat = (cfg.hat || 0) % 4;
  const px = (c, r, w, h, col) => { x.fillStyle = col; x.fillRect(ox + c * scale, oy + r * scale, w * scale, h * scale); };
  if (hat === 1) {
    px(5, -1, 2, 1, '#6fae5e'); px(4, -1, 1, 2, '#8fce7a'); px(7, -2, 1, 1, '#8fce7a');
  } else if (hat === 2) {
    px(3, -1, 6, 2, '#e07b6a'); px(4, -2, 4, 1, '#f09580');
    px(4, -1, 1, 1, '#fff2e0'); px(6, -1, 1, 1, '#fff2e0');
  } else if (hat === 3) {
    px(2, -1, 8, 1, '#e8c983'); px(3, -2, 6, 1, '#f2d99b'); px(4, -3, 4, 1, '#f2d99b');
  }
}

function avatarSprite(cfg) {
  const key = `${cfg.skin}-${cfg.outfit}-${cfg.hat}`;
  if (AV_CACHE.has(key)) return AV_CACHE.get(key);
  const scale = 2;
  const base = mk(12 * scale + 8, (AVATAR_ROWS.length + 3) * scale + 8, (x) => {
    drawAvatar(x, cfg, scale, 4, 3 * scale + 4);
  });
  const spr = outlineSprite(base, PAL.outline);
  AV_CACHE.set(key, spr);
  return spr;
}

function drawAvatarInto(canvasEl, cfg) {
  const c = canvasEl.getContext('2d');
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, canvasEl.width, canvasEl.height);
  const scale = Math.max(2, Math.floor(Math.min(canvasEl.width / 16, canvasEl.height / 20)));
  drawAvatar(c, cfg, scale, Math.floor((canvasEl.width - 12 * scale) / 2), Math.floor((canvasEl.height - 14 * scale) / 2) + 2);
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

function drawScene(ts) {
  const dt = Math.min(80, ts - (S.lastTs || ts));
  S.lastTs = ts;
  updateWalk(dt);
  updateRemotes(dt);

  ctx.clearRect(0, 0, CW, CH);

  // 타일 (뒤 → 앞)
  for (let d = 0; d <= 2 * (MAP_N - 1); d++) {
    for (let x = 0; x < MAP_N; x++) {
      const y = d - x;
      if (y < 0 || y >= MAP_N) continue;
      const i = idxOf(x, y);
      const kind = T.tiles[i] || 'g';
      const z = T.heights[i] || 0;
      const { sx, sy } = tileScreen(x, y, z);
      const col = COL[kind + z];
      const top = TOP[kind + (hash2(x, y, 3) > 0.66 ? 2 : hash2(x, y, 5) > 0.33 ? 1 : 0)];
      if (col) ctx.drawImage(col, sx - 16, sy);
      if (top) ctx.drawImage(top, sx - 16, sy);
    }
  }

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
  objs.push({ kind: 'gh', x: 6, y: 6, d: 12, z: 0 });
  for (const sc of (S.village?.scouts || [])) {
    const p = scoutPosition(sc.fromId);
    objs.push({ kind: 'scout', scout: sc, px: p.x, py: p.y, d: p.x + p.y, z: 0 });
  }
  // 접속자 (나 + 다른 사람)
  const people = [];
  if (S.me) people.push({ id: S.me.id, nick: S.me.nick, avatar: S.me.avatar, x: S.pos.x, y: S.pos.y, mine: true, dir: S.dir, moving: S.moving });
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id) continue;
    if (pr.place !== S.place) continue;
    const pl = S.players.find(p => p.id === pr.id);
    if (!pl) continue;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    people.push({ id: pr.id, nick: pl.nick, avatar: pl.avatar, x: rm.x, y: rm.y, dir: pr.dir, moving: pr.moving });
  }
  for (const p of people) {
    objs.push({ kind: 'avatar', person: p, d: p.x + p.y, z: 0 });
  }
  objs.sort((a, b) => (a.d - b.d) || (a.z - b.z));

  for (const o of objs) {
    if (o.kind === 'dec') {
      const off = { tree: [15, 27], rock: [11, 12], bush: [12, 13], flowers: [12, 11], house1: [32, 50], house2: [32, 50] }[o.type] || [10, 10];
      const img = o.type.startsWith('house') ? HOUSE_SPR[o.type] : DEC_SPR[o.type];
      if (img) ctx.drawImage(img, o.sx - off[0], o.sy - off[1]);
    } else if (o.kind === 'node') {
      const img = NODE_SPR[o.mat];
      if (img) {
        const bob = Math.sin(ts / 380 + o.idx) * 1.2;
        ctx.drawImage(img, o.sx - 9, o.sy - 12 + bob);
      }
    } else if (o.kind === 'gh') {
      if (GH_SPR) {
        const { sx, sy } = tileScreen(5.5, 5.5, 0);
        ctx.drawImage(GH_SPR, sx - 71, sy - 65);
      }
    } else if (o.kind === 'scout') {
      const spr = avatarSprite(o.scout.avatar);
      const { sx, sy } = tileScreen(o.px, o.py, 0);
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#2b1d14';
      ctx.beginPath(); ctx.ellipse(sx, sy + 12, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.drawImage(spr, sx - spr.width / 2, sy + 12 - spr.height);
    } else if (o.kind === 'avatar') {
      const p = o.person;
      const { sx, sy } = tileScreen(p.x, p.y, 0);
      ctx.globalAlpha = 0.32;
      ctx.fillStyle = '#2b1d14';
      ctx.beginPath(); ctx.ellipse(sx, sy + 12, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      const spr = avatarSprite(p.avatar);
      ctx.drawImage(spr, sx - spr.width / 2, sy + 12 - spr.height);
      // 감정 표현
      const em = S.emotes.get(p.id);
      if (em && ts - em.at < 2600) {
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'center';
        const rise = Math.min(14, (ts - em.at) / 120);
        ctx.fillText(em.emoji, sx, sy - spr.height - 4 - rise);
      }
    }
  }

  // 선택 블록 하이라이트
  if (S.blockSel) {
    const { bx, by } = S.blockSel;
    ctx.save();
    ctx.strokeStyle = 'rgba(255,214,90,.95)';
    ctx.lineWidth = 1.5;
    for (let y = by * BLOCK; y < by * BLOCK + BLOCK; y++) {
      for (let x = bx * BLOCK; x < bx * BLOCK + BLOCK; x++) {
        if (x >= MAP_N || y >= MAP_N) continue;
        const z = T.heights[idxOf(x, y)] || 0;
        const { sx, sy } = tileScreen(x, y, z);
        ctx.beginPath();
        ctx.moveTo(sx, sy + 0.5); ctx.lineTo(sx + 16, sy + 8); ctx.lineTo(sx, sy + 16); ctx.lineTo(sx - 16, sy + 8);
        ctx.closePath();
        ctx.fillStyle = 'rgba(255,225,120,.22)';
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 목적지 표시
  if (S.path.length) {
    const t = S.path[S.path.length - 1];
    const { sx, sy } = tileScreen(t.x, t.y, T.heights[idxOf(t.x, t.y)] || 0);
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(sx, sy + 8, 7, 3.5, 0, 0, Math.PI * 2); ctx.stroke();
  }

  updateLabels(ts);
  S.raf = requestAnimationFrame(drawScene);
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
      runPending();
      sendMove(true);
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
  const rect = canvas.getBoundingClientRect();
  const wrapRect = $('#viewWrap').getBoundingClientRect();
  if (!rect.width) return;
  const sc = rect.width / CW;
  const offX = rect.left - wrapRect.left;
  const offY = rect.top - wrapRect.top;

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
    el.style.left = (offX + sx * sc) + 'px';
    el.style.top = (offY + (sy + 12 - sprH) * sc) + 'px';
    el.style.fontSize = Math.max(9, Math.round(10 * sc)) + 'px';
  }
  for (const [id, el] of labelEls) {
    if (!seen.has(id)) { el.remove(); labelEls.delete(id); }
  }
}

function scoutPosition(fromId) {
  const scouts = S.village?.scouts || [];
  const i = Math.max(0, scouts.findIndex(s => s.fromId === fromId));
  const spots = [{ x: 7.5, y: 3.6 }, { x: 3.4, y: 5.4 }, { x: 8.4, y: 7.4 }, { x: 4.4, y: 3.4 }];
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
  if (!res.ok || json.ok === false) throw new Error(json.error || '요청에 실패했어요.');
  return json;
}

async function join(role, nick, avatar, token) {
  const room = ($('#roomCode').value || 'PORONG-HOME').trim().toUpperCase();
  S.joinBusy = true;
  $('#joinBtn').disabled = true;
  $('#joinErr').classList.remove('on');
  try {
    const out = await api('/api/join', { room, role, nick, avatar, token });
    S.token = out.token;
    localStorage.setItem(STORAGE.token, out.token);
    localStorage.setItem(STORAGE.room, out.room.code);
    applyWelcome(out.snapshot, [], null);
    $('#joinScreen').classList.add('hidden');
    $('#game').classList.remove('hidden');
    fitCanvas();
    setTimeout(fitCanvas, 120);
    setTimeout(fitCanvas, 500);
    connect();
    startCurfewLoop();
  } catch (e) {
    $('#joinErr').textContent = e.message;
    $('#joinErr').classList.add('on');
    if (/이미 입장/.test(e.message)) {
      // 역할 중복 → 다른 역할 고르도록
      $$('#roleGrid .role-card').forEach(b => b.classList.toggle('on', b.dataset.role === 'guest'));
      $('#nickInput').value = '';
    }
  } finally {
    S.joinBusy = false;
    $('#joinBtn').disabled = false;
  }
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
    wsRetry = Math.min(wsRetry + 1, 8);
    setTimeout(() => { if (!S.connected) connect(); }, 800 * wsRetry);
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

function applyWelcome(w, presence, curfew) {
  S.room = w.room;
  S.serverOffset = (w.serverTime || Date.now()) - Date.now();
  updateMe(w.me);
  S.players = w.players || [];
  S.place = w.place || w.me.id;
  S.chats = w.chats || [];
  if (presence) S.presence = presence;
  if (curfew) S.curfew = curfew;
  applyVillage(w.village);
  S.pos = { x: 4.5, y: 7.5 };
  S.path = [];
  S.blockSel = null;
  renderAll();
}

function updateMe(me) {
  if (!me) return;
  S.me = me;
  S.lang = me.lang;
  S.auto = me.autoTranslate;
  $('#curGem').textContent = me.gems;
  $('#curCoin').textContent = me.coins;
  const m = me.mats || {};
  $('#curMat').textContent = `🪵${m.wood || 0} 🌸${m.seed || 0} 🪨${m.stone || 0}`;
  $('#myMats').textContent = `🪵${m.wood || 0} · 🌸${m.seed || 0} · 🪨${m.stone || 0}` + (me.rare ? ` · 💠${me.rare}` : '');
  $('#chatLang').value = me.lang;
  $('#chatAuto').checked = !!me.autoTranslate;
  renderQuick();
  updateHarvest();
  updateScoutPanel();
  updateCurfewText();
  updateUndoState();
}

function handle(m) {
  switch (m.t) {
    case 'welcome':
      applyWelcome(m.welcome, m.presence, m.curfew);
      setConn(true);
      break;
    case 'presence':
      S.presence = m.presence || [];
      if (m.players) S.players = m.players;
      renderPlayers();
      renderPlaces();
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
      S.pos = { x: 4.5, y: 7.5 };
      S.path = [];
      S.blockSel = null;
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
      if (m.ownerId === S.place) toast(`🌾 ${m.by} 님이 온실을 수확했어요`, 'good');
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
      toast(m.error, 'bad');
      if (m.code === 'auth') {
        localStorage.removeItem(STORAGE.token);
        setTimeout(() => location.reload(), 1200);
      }
      break;
    default:
      break;
  }
}

/* ---------- UI ---------- */
function setConn(on) {
  S.connected = on;
  const dot = $('#connDot');
  dot.classList.toggle('on', on);
  dot.classList.toggle('off', !on);
  $('#onlineText').textContent = on
    ? `실시간 연결됨 · 가족 ${S.presence.length || 1}명 접속`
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
  updateCurfewText();
  $('#villageMeta').textContent = `${S.room?.code || ''} · ${S.me?.nick || ''} · ${(S.village?.villageName || '')}`;
}

function renderPlaces() {
  const bar = $('#placeBar');
  if (!S.me) return;
  const parts = [];
  const mine = S.players.find(p => p.id === S.me?.id);
  parts.push({ id: S.me.id, label: '내 마을', emoji: '🏡' });
  for (const p of S.players) {
    if (p.id === S.me.id) continue;
    parts.push({ id: p.id, label: `${p.nick} 마을`, emoji: glyphName[p.role] || '🙂' });
  }
  bar.innerHTML = '';
  for (const part of parts) {
    const b = document.createElement('button');
    b.className = 'place-btn' + (S.place === part.id ? ' on' : '');
    const who = S.presence.filter(pr => pr.place === part.id).length;
    b.innerHTML = `${part.emoji} ${part.label}${who > 1 ? '<span class="on-dot"></span>' : ''}`;
    b.dataset.place = part.id;
    b.addEventListener('click', () => {
      if (S.place === part.id) return;
      send({ t: 'goto', place: part.id });
    });
    bar.appendChild(b);
  }
}

function renderPlayers() {
  const list = $('#famList');
  if (!list) return;
  list.innerHTML = '';
  const onlineIds = new Set(S.presence.map(p => p.id));
  for (const p of S.players) {
    const on = onlineIds.has(p.id);
    const row = document.createElement('div');
    row.className = 'fam-row' + (on ? '' : ' off') + (S.place === p.id ? ' here' : '');
    row.innerHTML = `
      <span class="fi">${glyphName[p.role] || '🙂'}</span>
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
  $('#famCount').textContent = `${S.players.length}/3`;
  $('#onlineText').textContent = S.connected
    ? `실시간 연결됨 · 가족 ${S.players.length}명 중 ${onlineIds.size}명 접속`
    : '연결이 끊겼어요. 다시 연결 중…';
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
  $('#harvestBar').style.width = (ratio * 100) + '%';
  const btn = $('#btnHarvest');
  if (left > 0) {
    btn.disabled = true;
    btn.textContent = `🌾 ${Math.ceil(left / 1000)}초 뒤 수확`;
  } else {
    btn.disabled = S.place !== me.id;
    btn.textContent = '🌾 온실 수확 +🪙40 · 자재 25';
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

function updateCurfewText() {
  const me = S.me;
  if (!me) return;
  $('#modeTxt').textContent = me.child ? '어린이 모드' : '어른';
  $('#curfewTxt').textContent = me.child ? `${String(me.curfew.hour).padStart(2, '0')}:${String(me.curfew.minute).padStart(2, '0')}` : '제한 없음';
  $('#remainTxt').textContent = me.child ? remainText() : '—';
  $('#btnMode').textContent = me.child ? '어린이 모드 끄기' : '어린이 모드 켜기';
}

function remainText() {
  const me = S.me;
  if (!me || !me.child) return '제한 없음';
  const now = new Date(Date.now() + S.serverOffset);
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
  const h = Number(parts.find(p => p.type === 'hour').value);
  const mm = Number(parts.find(p => p.type === 'minute').value);
  const remain = (me.curfew.hour * 60 + me.curfew.minute) - (h * 60 + mm);
  if (remain <= 0) return '종료 시간';
  return `${Math.floor(remain / 60)}시간 ${remain % 60}분`;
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
      div.innerHTML = `<div class="who">${glyphName[m.role] || ''} ${escapeHtml(m.nick)}</div>
        <span class="bub">${escapeHtml(text)}${tag === 'T' ? '<span class="tagT">번역</span>' : tag === 'O' ? '<span class="tagO">원문</span>' : ''}</span>`;
    }
    log.appendChild(div);
  }
  if (scroll) log.scrollTop = log.scrollHeight;
  if (!isChatOpen() && scroll) {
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

/* ---------- 입력 ---------- */
function canvasPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (ev.clientX - rect.left) * (CW / rect.width),
    y: (ev.clientY - rect.top) * (CH / rect.height)
  };
}

function onCanvasPointer(ev) {
  if (S.exited) return;
  ev.preventDefault();
  if (!S.me) return;
  const { x, y } = canvasPoint(ev);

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

  // 2) 자재 노드
  let hitNode = null;
  for (const k of Object.keys(T.nodes)) {
    const idx = Number(k);
    const { sx, sy } = nodeScreen(idx);
    if (Math.hypot(x - sx, y - sy) < 20) { hitNode = idx; break; }
  }
  if (hitNode != null) {
    if (S.place !== S.me.id) { toast('남의 마을 자재는 채집할 수 없어요. 내 마을에서 채집해 보세요.', 'bad'); return; }
    const nx = hitNode % MAP_N, ny = Math.floor(hitNode / MAP_N);
    walkNear(nx, ny, () => { send({ t: 'gather', idx: hitNode }); });
    return;
  }

  // 3) 온실 수확 (픽셀 알파 판정 — 지붕/몸통을 탭해도 인식)
  const tapTile = pickTile(x, y);
  const onGreenhouse = ghContains(x, y) || (tapTile && GH_TILES.some(([gx, gy]) => tapTile.x === gx && tapTile.y === gy));
  if (onGreenhouse) {
    if (S.place !== S.me.id) { toast('내 마을에서만 수확할 수 있어요.', 'bad'); return; }
    send({ t: 'harvest' });
    return;
  }

  // 4) 타일
  const t = tapTile;
  if (!t) return;
  if (S.tool) {
    const bx = Math.floor(t.x / BLOCK), by = Math.floor(t.y / BLOCK);
    S.blockSel = { bx, by };
    $('#mapBlock').textContent = `(${bx}, ${by})`;
    const cost = OPS_LOCAL[S.tool];
    $('#btnApply').hidden = false;
    $('#btnApply').textContent = `${cost.icon} ${cost.name} 실행`;
    $('#tbHint').textContent = `블록 (${bx}, ${by}) 선택 · ${cost.name} 🪙${cost.coins} + ${cost.matName} ${cost.matN}`;
    if (S.place !== S.me.id) { toast('남의 마을은 공사할 수 없어요. 내 마을에서 해 보세요.', 'bad'); }
    return;
  }
  S.pending = null;
  const path = findPath(S.pos.x, S.pos.y, t.x, t.y);
  if (path.length) S.path = path; else S.path = [];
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
  AV_CACHE = new Map();
  buildTiles();
  buildGreenhouse();
  buildHouses();
  buildDecs();
  buildNodes();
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
        $('#tbHint').textContent = '블록을 먼저 선택하세요.';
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
  drawAvatarInto($('#scoutPreview'), me.avatar);
  $('#scoutMe').textContent = `${me.nick}의 도트 캐릭터`;
  const grid = $('#scoutTargets');
  grid.innerHTML = '';
  const run = me.scout?.run;
  for (const p of S.players) {
    if (p.id === me.id) continue;
    const d = document.createElement('div');
    d.className = 'fam-card';
    const online = S.presence.some(pr => pr.id === p.id);
    d.innerHTML = `<b>${glyphName[p.role] || '🙂'} ${escapeHtml(p.nick)} 마을</b>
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
  container.innerHTML = `<span class="opt-label">${kind === 'skin' ? '피부' : kind === 'outfit' ? '옷' : '모자'}</span>`;
  const list = kind === 'skin' ? SKINS.map((s, i) => ({ i, color: s.a }))
    : kind === 'outfit' ? OUTFITS.map((o, i) => ({ i, color: o.b }))
      : HATS.map((h, i) => ({ i, label: h }));
  for (const item of list) {
    const b = document.createElement('button');
    b.className = 'sw' + (kind !== 'hat' ? ' color' : '') + ((cfg[kind] || 0) === item.i ? ' on' : '');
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

/* ---------- 이용시간 ---------- */
function startCurfewLoop() {
  if (startCurfewLoop._t) return;
  startCurfewLoop._t = setInterval(() => {
    updateHarvest();
    updateScoutPanel();
    updateCurfewText();
    checkCurfew();
  }, 1000);
}

function kstNow(offset) {
  const d = new Date(Date.now() + (offset || 0));
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(d);
  return {
    h: Number(parts.find(p => p.type === 'hour').value),
    m: Number(parts.find(p => p.type === 'minute').value),
    s: Number(parts.find(p => p.type === 'second').value)
  };
}

function checkCurfew() {
  const me = S.me;
  if (!me || S.exited) return;
  if (!me.child) { hideCurfewPop(); return; }
  if (!S.demoCurfew && S.curfewSnooze && Date.now() < S.curfewSnooze) { hideCurfewPop(); return; }

  let remainSec;
  if (S.demoCurfew) {
    const el = Date.now() - S.demoCurfew.start;
    remainSec = Math.max(0, 10 - el / 1000);
  } else {
    const now = kstNow(S.serverOffset);
    const nowSec = now.h * 3600 + now.m * 60 + now.s;
    const limit = me.curfew.hour * 3600 + me.curfew.minute * 60;
    remainSec = limit - nowSec;
  }

  if (remainSec <= 0) {
    hideCurfewPop();
    showExit();
    return;
  }
  if (remainSec <= 600) {
    const pop = $('#curfewPop');
    pop.classList.add('open');
    const minLeft = Math.ceil(remainSec / 60);
    $('#cpHead').textContent = remainSec <= 60 ? '곧 종료돼요' : '종료 10분 전';
    $('#cpBig').textContent = remainSec <= 60 ? Math.ceil(remainSec) : minLeft;
    $('#cpText').textContent = remainSec <= 60
      ? `${Math.ceil(remainSec)}초 뒤 이용 시간이 끝나요. 하던 공사는 자동 저장돼요.`
      : `${minLeft}분 뒤 이용 시간이 끝나요. 하던 공사는 자동 저장돼요.`;
  } else {
    hideCurfewPop();
  }
}

function hideCurfewPop() { $('#curfewPop').classList.remove('open'); }

function showExit() {
  if (S.exited) return;
  S.exited = true;
  S.path = [];
  const el = $('#exitTime');
  const d = new Date(Date.now() + S.serverOffset);
  el.textContent = `저장 시각 ${new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' }).format(d)} · 다음 접속 때 이어서 시작해요.`;
  openModal('#mExit');
  $('#exitReason').textContent = '어린이 이용 시간 제한 시각이 되었어요.';
}

/* ---------- 유틸 ---------- */
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fitCanvas() {
  const wrap = $('#viewWrap');
  const rect = wrap.getBoundingClientRect();
  const pad = 10;
  const availW = Math.max(120, rect.width - pad * 2);
  const availH = Math.max(120, rect.height - pad * 2);
  let w = availW, h = w * CH / CW;
  if (h > availH) { h = availH; w = h * CW / CH; }
  canvas.style.width = Math.floor(w) + 'px';
  canvas.style.height = Math.floor(h) + 'px';
  if (rect.height > 80 && rect.width > 80) {
    const root = document.documentElement.style;
    root.setProperty('--view-top', Math.round(rect.top) + 'px');
    root.setProperty('--view-bottom', Math.round(window.innerHeight - rect.bottom) + 'px');
  }
}

/* ---------- 초기화 ---------- */
function initJoinScreen() {
  const cfg = { skin: 0, outfit: 0, hat: 0 };
  let role = 'dad';
  const previews = () => {
    drawAvatarInto($('#joinPreview'), cfg);
    drawAvatarInto($('#setPreview'), cfg);
  };

  buildSwatches($('#skinOpts'), 'skin', cfg, previews);
  buildSwatches($('#outfitOpts'), 'outfit', cfg, previews);
  buildSwatches($('#hatOpts'), 'hat', cfg, previews);
  previews();

  $$('#roleGrid .role-card').forEach(b => {
    b.addEventListener('click', () => {
      $$('#roleGrid .role-card').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      role = b.dataset.role;
      const nick = { dad: '아빠', mom: '엄마', sprout: '새싹', guest: '' }[role];
      $('#nickInput').value = nick;
      $('#curfewField').classList.toggle('hidden', role !== 'sprout' && role !== 'guest');
      if (role === 'sprout') previews();
    });
  });

  $('#joinBtn').addEventListener('click', async () => {
    const nick = $('#nickInput').value.trim() || { dad: '아빠', mom: '엄마', sprout: '새싹', guest: '손님' }[role];
    await join(role, nick, cfg);
    if (role === 'sprout') {
      send({ t: 'profile', patch: { child: true, curfew: { hour: Number($('#joinCurfew').value), minute: 0 } } });
    }
  });
}

function initGame() {
  $('#gemChip').onclick = () => { renderShop('gem'); openModal('#mShop'); };
  $('#btnShop').onclick = () => { renderShop('gem'); openModal('#mShop'); };
  $('#btnScout').onclick = () => { renderScoutModal(); openModal('#mScout'); };
  $('#btnScout2').onclick = () => { renderScoutModal(); openModal('#mScout'); };
  $('#btnSettings').onclick = () => { openSettings(); };

  canvas.addEventListener('pointerdown', onCanvasPointer, { passive: false });
  canvas.addEventListener('contextmenu', e => e.preventDefault());

  $('#tbToggle').onclick = () => {
    $('#toolbar').classList.toggle('expanded');
    setTimeout(fitCanvas, 30);
  };
  $('#btnUndo').onclick = () => send({ t: 'undo' });
  $('#btnApply').onclick = () => applyTerra();
  $('#btnHarvest').onclick = () => send({ t: 'harvest' });

  $('#chatHandle').onclick = () => {
    const d = $('#chatDock');
    d.classList.toggle('open');
    d.classList.toggle('collapsed', !d.classList.contains('open'));
    $('#chatArrow').textContent = d.classList.contains('open') ? '▼' : '▲';
    S.unread = 0;
    $('#chatBadge').classList.add('hidden');
    if (d.classList.contains('open')) { const log = $('#chatLog'); log.scrollTop = log.scrollHeight; }
    fitCanvas();
  };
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
    b.onclick = () => { if (send({ t: 'chat', text: b.dataset.phrase, lang: myLang() })) {} };
  });
  $$('.emote').forEach(b => {
    b.onclick = () => {
      send({ t: 'emote', emoji: b.dataset.emote });
      if (S.me) S.emotes.set(S.me.id, { emoji: b.dataset.emote, at: performance.now() });
    };
  });

  $$('#shopTabs .tab').forEach(t => {
    t.onclick = () => {
      $$('#shopTabs .tab').forEach(x => x.classList.remove('on'));
      t.classList.add('on');
      renderShop(t.dataset.tab);
    };
  });

  $('#btnMode').onclick = () => {
    if (!S.me) return;
    const child = !S.me.child;
    send({ t: 'profile', patch: { child, curfew: { hour: child ? 21 : 22, minute: 0 } } });
    setTimeout(updateCurfewText, 200);
  };
  $('#btnSimCurfew').onclick = () => {
    S.demoCurfew = { start: Date.now() };
    S.exited = false;
    toast('10초 시뮬레이션: 종료 10분 전 알림부터 시작해요.', 'good');
    checkCurfew();
  };
  $('#cpClose').onclick = () => hideCurfewPop();
  $('#exitDemo').onclick = () => {
    S.demoCurfew = null;
    S.exited = false;
    S.curfewSnooze = Date.now() + 30 * 60 * 1000;
    closeModal('#mExit');
    hideCurfewPop();
    toast('30분 더 놀 수 있어요. (보호자 확인)', 'good');
  };

  $('#themeGrid') && $$('#themeGrid .theme-card').forEach(b => {
    b.onclick = () => setTheme(b.dataset.theme, true);
  });

  window.addEventListener('resize', () => { fitCanvas(); });
  window.addEventListener('orientationchange', () => setTimeout(fitCanvas, 250));
}

function openSettings() {
  const me = S.me;
  if (!me) return;
  const cfg = { ...me.avatar };
  $('#setNick').value = me.nick;
  $('#setLang').value = me.lang;
  $('#setAuto').checked = !!me.autoTranslate;
  $('#setChild').checked = !!me.child;
  $('#setCurfew').value = String(me.curfew.hour);
  buildSwatches($('#setSkinOpts'), 'skin', cfg, () => drawAvatarInto($('#setPreview'), cfg));
  buildSwatches($('#setOutfitOpts'), 'outfit', cfg, () => drawAvatarInto($('#setPreview'), cfg));
  buildSwatches($('#setHatOpts'), 'hat', cfg, () => drawAvatarInto($('#setPreview'), cfg));
  drawAvatarInto($('#setPreview'), cfg);
  $$('#themeGrid .theme-card').forEach(b => b.classList.toggle('on', b.dataset.theme === S.theme));
  openModal('#mSettings');

  $('#setSave').onclick = () => {
    const patch = {
      nick: $('#setNick').value.trim() || me.nick,
      lang: $('#setLang').value,
      autoTranslate: $('#setAuto').checked,
      child: $('#setChild').checked,
      curfew: { hour: Number($('#setCurfew').value), minute: 0 },
      avatar: cfg
    };
    send({ t: 'profile', patch });
    closeModal('#mSettings');
    setTimeout(() => { renderAll(); }, 200);
    toast('설정을 저장했어요.', 'good');
  };
}

/* ---------- 부팅 ---------- */
function boot() {
  const savedTheme = localStorage.getItem(STORAGE.theme) || 'default';
  setTheme(savedTheme, false);
  buildToolbar();
  initJoinScreen();
  initGame();
  fitCanvas();
  S.raf = requestAnimationFrame(drawScene);

  // 저장된 입장 정보가 있으면 자동 입장
  const token = localStorage.getItem(STORAGE.token);
  const room = localStorage.getItem(STORAGE.room);
  if (token) {
    $('#roomCode').value = room || 'PORONG-HOME';
    api('/api/join', { room: room || 'PORONG-HOME', token })
      .then(out => {
        S.token = out.token;
        applyWelcome(out.snapshot, [], null);
        $('#joinScreen').classList.add('hidden');
        $('#game').classList.remove('hidden');
        fitCanvas();
        connect();
        startCurfewLoop();
      })
      .catch(() => {
        localStorage.removeItem(STORAGE.token);
      });
  }
}

/* ---------- 디버그/검수용 훅 (히트박스 확인) ---------- */
window.__porong = {
  S,
  get T() { return T; },
  MAP_N, tileScreen, pickTile,
  pickAt(cssX, cssY) {
    const rect = canvas.getBoundingClientRect();
    const x = (cssX - rect.left) * (CW / rect.width);
    const y = (cssY - rect.top) * (CH / rect.height);
    return { tile: pickTile(x, y), canvas: { x, y }, rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } };
  },
  centerOf(tx, ty) {
    const z = T.heights[idxOf(tx, ty)] || 0;
    const { sx, sy } = tileScreen(tx, ty, z);
    const rect = canvas.getBoundingClientRect();
    const s = rect.width / CW;
    return { x: rect.left + sx * s, y: rect.top + (sy + 8) * s, scale: s };
  },
  setTool(t) { S.tool = t; },
  selectBlock(bx, by) { S.blockSel = { bx, by }; }
};

document.addEventListener('DOMContentLoaded', boot);
