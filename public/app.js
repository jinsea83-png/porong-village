/* =========================================================
   포롱 온실 마을 — 클라이언트
   Canvas 2D 아이소메트릭 도트 마을 · WebSocket 실시간 · 3테마
   ========================================================= */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const MAP_N = 12, MAP_TILES = 144, BLOCK = 3, TW = 32, TH = 16, ZS = 7, OX = 200, OY = 22, CLIFF = 18;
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
const SOIL_WARM = { lip: '#8fc07a', lip2: '#b2e094', soil1: '#a9764f', soil2: '#8d5f3e', soil3: '#754b2f', soilEdge: '#5b3823', pebble: '#c8a67c' };
const PALETTES = {
  default: {
    edge: 'rgba(74,51,40,.30)',
    outline: '#4a3328',
    patternAlpha: 0.5,
    kinds: {
      g: Object.assign({
        top: '#abd96c', top2: '#c6ea8e', bot: '#97cb5c', dark: '#8bc054', deep: '#78b148',
        blade: '#8ec95a', flower: '#f9bcd0', flower2: '#fff6da', flowerDark: '#d98aa5', clover: '#6fae4a'
      }, SOIL_WARM),
      s: Object.assign({
        top: '#f7ead0', top2: '#fffbe9', bot: '#eeddb2', dark: '#dfc99b', deep: '#cdb488', pebble: '#c3ab84'
      }, SOIL_WARM, { lip: '#c8d99a', lip2: '#e2edb8', soil1: '#c39a63', soil2: '#a87c4d', soil3: '#8c6438', soilEdge: '#6d4a28' }),
      p: Object.assign({
        top: '#dcae72', top2: '#efc994', bot: '#c99a5f', seam: '#a4734a', nail: '#7a5636', dark: '#bd8f58', deep: '#9a7044'
      }, SOIL_WARM, { lip: '#b7c98b', lip2: '#d5e4a8', soil1: '#a97a52', soil2: '#8d6240', soil3: '#744c30', soilEdge: '#573620' }),
      f: Object.assign({
        top: '#c1885a', top2: '#d19a69', bot: '#a87449', furrow: '#8a5a36', leaf: '#7cba64',
        flower: '#f9789f', flower2: '#ffd166', flower3: '#fffdf0', dark: '#8e5f3b', deep: '#6f452a'
      }, SOIL_WARM, { lip: '#9cc97f', lip2: '#bfe19c', soil1: '#b07c50', soil2: '#945f3c', soil3: '#7a4a2d', soilEdge: '#5d3821' }),
      w: Object.assign({
        top: '#79cdec', top2: '#a7e4f8', bot: '#63bede', dark: '#4aaacd', deep: '#3a93b8', foam: '#eafcff'
      }, SOIL_WARM, { lip: '#bfeafa', lip2: '#e4fbff', soil1: '#7e6350', soil2: '#654b3b', soil3: '#513a2c', soilEdge: '#3f2c21', pebble: '#9b8571' })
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
  char_dad: 'char_dad.png',
  char_mom: 'char_mom.png',
  char_sprout: 'char_sprout.png',
  char_scout: 'char_scout.png'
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
  const { sx, sy } = tileScreen(5.5, 5.5, 0);
  const left = sx - GH_HIT_W / 2;
  const top = sy + 17 - GH_HIT_H;
  const gx = Math.round(px - left);
  const gy = Math.round(py - top);
  if (gx < 0 || gy < 0 || gx >= GH_HIT_W || gy >= GH_HIT_H) return false;
  return GH_HIT[(gy * GH_HIT_W + gx) * 4 + 3] > 24;
}

/* ---------- 도트 캐릭터 (역할별 스프라이트 + 색 커스터마이즈) ---------- */
let PREVIEW_HOOKS = [];
function refreshCharPreviews() {
  PREVIEW_HOOKS.forEach(fn => { try { fn(); } catch (e) { /* 미리보기 없음 */ } });
}
const SKINS = [{ a: '#f7e3c8' }, { a: '#ecc9a4' }, { a: '#cfe6c0' }, { a: '#f3cbc0' }];
const OUTFITS = [{ b: '#8fbf7a' }, { b: '#f2b96b' }, { b: '#8fb6df' }, { b: '#e79bb4' }, { b: '#c3a8e6' }];
const HATS = ['없음', '🌿', '🍄', '👒'];
const CHAR_ROLE = { dad: 'char_dad', mom: 'char_mom', sprout: 'char_sprout', guest: 'char_scout' };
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
  // 몸통 영역에서 옷 대표 색조 찾기
  const bins = new Array(24).fill(0);
  for (let y = Math.floor(c.height * 0.55); y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      if (data.data[i + 3] < 128) continue;
      const [h, s, l] = rgb2hsl(data.data[i], data.data[i + 1], data.data[i + 2]);
      if (s < 0.18 || l < 0.12) continue;
      bins[Math.min(23, Math.floor(h / 15))]++;
    }
  }
  let best = 0, bestN = -1;
  bins.forEach((n, i) => { if (n > bestN) { bestN = n; best = i; } });
  CHAR_PRIME[name] = { canvas: c, data, bodyHue: best * 15 + 7 };
}

function charSprite(role, cfg) {
  const name = CHAR_ROLE[role] || 'char_scout';
  const prime = CHAR_PRIME[name];
  if (!prime) return null;
  const skin = Math.abs((cfg && cfg.skin) | 0) % SKINS.length;
  const outfit = Math.abs((cfg && cfg.outfit) | 0) % OUTFITS.length;
  const key = `${name}:${skin}:${outfit}`;
  if (CHAR_CACHE.has(key)) return CHAR_CACHE.get(key);
  if (skin === 0 && outfit === 0) { CHAR_CACHE.set(key, prime.canvas); return prime.canvas; }
  const w = prime.canvas.width, h = prime.canvas.height;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const og = out.getContext('2d');
  const id = og.createImageData(w, h);
  const src = prime.data.data, dst = id.data;
  const outCol = rgb2hsl(...hexRgb(OUTFITS[outfit].b));
  const skinCol = rgb2hsl(...hexRgb(SKINS[skin].a));
  const bodyHue = prime.bodyHue;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      dst[i] = src[i]; dst[i + 1] = src[i + 1]; dst[i + 2] = src[i + 2]; dst[i + 3] = src[i + 3];
      if (src[i + 3] < 128) continue;
      const [hue, s, l] = rgb2hsl(src[i], src[i + 1], src[i + 2]);
      const inHead = y < h * 0.5;
      if (!inHead && s > 0.16 && hueDist(hue, bodyHue) < 34) {
        const [r, g, b] = hsl2rgb(outCol[0], Math.min(1, s * 0.95 + 0.06), Math.max(0.14, Math.min(0.9, l * 0.92 + 0.04)));
        dst[i] = r; dst[i + 1] = g; dst[i + 2] = b;
      } else if (inHead && y > h * 0.1 && s > 0.12 && s < 0.5 && hue > 8 && hue < 48 && l > 0.42) {
        const [r, g, b] = hsl2rgb(skinCol[0] + (hue - skinCol[0]) * 0.2, s, l * 0.55 + skinCol[2] * 0.45);
        dst[i] = r; dst[i + 1] = g; dst[i + 2] = b;
      }
    }
  }
  og.putImageData(id, 0, 0);
  CHAR_CACHE.set(key, out);
  return out;
}

/** 캐릭터를 바닥 기준점에 그린다 (그림자 포함) */
function drawCharAt(role, cfg, sx, sy, opt = {}) {
  const spr = charSprite(role, cfg);
  const w = spr ? spr.width : 24, h = spr ? spr.height : 34;
  ctx.globalAlpha = opt.alpha == null ? 0.3 : opt.alpha;
  ctx.fillStyle = '#2b1d14';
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

/** 설정/입장 미리보기 캔버스에 캐릭터 그리기 */
function drawCharInto(canvasEl, role, cfg) {
  const c = canvasEl.getContext('2d');
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, canvasEl.width, canvasEl.height);
  const spr = charSprite(role, cfg);
  if (!spr) return;
  const scale = Math.max(1, Math.min(Math.floor(canvasEl.width / spr.width), Math.floor(canvasEl.height / spr.height)));
  const w = spr.width * scale, h = spr.height * scale;
  c.drawImage(spr, Math.floor((canvasEl.width - w) / 2), Math.floor((canvasEl.height - h) / 2), w, h);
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
  const top = OY, mid = OY + 96, bot = OY + 192;
  for (const [off, alpha] of [[9, 0.07], [5, 0.09], [2, 0.11]]) {
    ctx.fillStyle = `rgba(72,58,42,${alpha})`;
    ctx.beginPath();
    ctx.moveTo(OX, top + off);
    ctx.lineTo(OX + 192, mid + off);
    ctx.lineTo(OX, bot + off);
    ctx.lineTo(OX - 192, mid + off);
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
  objs.push({ kind: 'gh', x: 6, y: 6, d: 12, z: 0 });
  for (const sc of (S.village?.scouts || [])) {
    const p = scoutPosition(sc.fromId);
    objs.push({ kind: 'scout', scout: sc, px: p.x, py: p.y, d: p.x + p.y, z: 0 });
  }
  const people = [];
  if (S.me) people.push({ id: S.me.id, nick: S.me.nick, role: S.me.role, avatar: S.me.avatar, x: S.pos.x, y: S.pos.y, mine: true, dir: S.dir, moving: S.moving });
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id) continue;
    if (pr.place !== S.place) continue;
    const pl = S.players.find(p => p.id === pr.id);
    if (!pl) continue;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    people.push({ id: pr.id, nick: pl.nick, role: pl.role, avatar: pl.avatar, x: rm.x, y: rm.y, dir: pr.dir, moving: pr.moving });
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
      else if (o.type === 'tree') drawArt(hash2(o.x, o.y, 91) > 0.5 ? 'tree_fruit' : 'tree_oak', o.sx, gy, -1);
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
      const { sx, sy } = tileScreen(5.5, 5.5, 0);
      drawArt('greenhouse', sx, sy + 17);
    } else if (o.kind === 'scout') {
      const { sx, sy } = tileScreen(o.px, o.py, 0);
      const role = (S.players.find(p => p.id === o.scout.fromId) || {}).role || 'guest';
      drawCharAt(role, o.scout.avatar, sx, sy + 12);
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✉️', sx + 9, sy - artHeight('char_scout') + 2);
    } else if (o.kind === 'avatar') {
      const p = o.person;
      const { sx, sy } = tileScreen(p.x, p.y, 0);
      const bob = p.moving ? -Math.round(Math.abs(Math.sin(ts / 130)) * 1.5) : 0;
      const h = drawCharAt(p.role, p.avatar, sx, sy + 12, {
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
  const onGhTile = !!(tapTile && GH_TILES.some(([gx, gy]) => tapTile.x === gx && tapTile.y === gy));
  const inFrontOfGh = !!(tapTile && (tapTile.x + tapTile.y) >= 12);
  const onGreenhouse = onGhTile || (inFrontOfGh && ghContains(x, y));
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
  drawCharInto($('#scoutPreview'), me.role, me.avatar);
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
  if (!container) return;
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
  let previewRole = role;
  const previews = () => {
    drawCharInto($('#joinPreview'), previewRole, cfg);
    drawCharInto($('#setPreview'), previewRole, cfg);
  };

  buildSwatches($('#skinOpts'), 'skin', cfg, previews);
  buildSwatches($('#outfitOpts'), 'outfit', cfg, previews);
  buildSwatches($('#hatOpts'), 'hat', cfg, previews);
  PREVIEW_HOOKS = [previews];
  previews();

  $$('#roleGrid .role-card').forEach(b => {
    b.addEventListener('click', () => {
      $$('#roleGrid .role-card').forEach(x => x.classList.remove('on'));
      b.classList.add('on');
      role = b.dataset.role;
      previewRole = role;
      const nick = { dad: '아빠', mom: '엄마', sprout: '새싹', guest: '' }[role];
      $('#nickInput').value = nick;
      $('#curfewField').classList.toggle('hidden', role !== 'sprout' && role !== 'guest');
      previews();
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
  buildSwatches($('#setSkinOpts'), 'skin', cfg, () => drawCharInto($('#setPreview'), me.role, cfg));
  buildSwatches($('#setOutfitOpts'), 'outfit', cfg, () => drawCharInto($('#setPreview'), me.role, cfg));
  buildSwatches($('#setHatOpts'), 'hat', cfg, () => drawCharInto($('#setPreview'), me.role, cfg));
  drawCharInto($('#setPreview'), me.role, cfg);
  PREVIEW_HOOKS = [() => drawCharInto($('#setPreview'), me.role, cfg)];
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
  loadArt();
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
