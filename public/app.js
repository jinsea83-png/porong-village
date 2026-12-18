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

/* 48×48 타일 (2,304타일 · 24×24 쿼드런트 4장을 이어 붙인 정사각형 섬) — 캔버스 논리 크기 1544×964 */
const MAP_N = 48, MAP_TILES = MAP_N * MAP_N, BLOCK = 3, TW = 32, TH = 16, ZS = 7, CLIFF = 18;
const CW = 1544, CH = 964, OX = 772, OY = 100;
const GH_TILES = [[23, 23], [24, 23], [23, 24], [24, 24]];
const GH_CX = 23.5, GH_CY = 23.5;
const START = { x: 22.5, y: 25.5 };
const ZOOM = { min: 0.2, max: 2.5, defMobile: 1.7 };
const STORAGE = { token: 'porong_token', theme: 'porong_theme', room: 'porong_room', profile: 'porong_profile', uiTheme: 'porong_ui_theme' };
const STYLE_GLYPH = { gardener: '🌿', florist: '🌸', traveler: '🧢', leaf: '🍃', slime: '💚', mushroom: '🍄', fox: '🦊' };
const STYLE_SPRITE = { gardener: 'char_gardener', florist: 'char_florist', traveler: 'char_traveler', leaf: 'char_leaf', slime: 'char_slime', mushroom: 'char_mushroom', fox: 'char_fox' };
const STYLE_LABEL = { gardener: '정원사', florist: '꽃지기', traveler: '나그네', leaf: '잎새', slime: '새싹 슬라임', mushroom: '버섯 요정', fox: '아기 여우' };
const NICK_SUGGESTIONS = ['포롱이', '민들레', '해바라기', '구름', '이슬', '단풍', '별빛', '바람'];

/* ---------- 상태 ---------- */
const S = {
  token: null, me: null, room: null, players: [], place: null, village: null,
  chats: [], presence: [], tool: null, blockSel: null, pending: null,
  theme: 'default', uiTheme: 'warm', auto: true, lang: 'ko',
  pos: { x: START.x, y: START.y }, dir: 'down', path: [], moving: false, lastMove: 0,
  anim: { phase: 0, facing: 1, idle: 0, dustAt: 0 }, dust: [],
  remotes: new Map(), emotes: new Map(), scoutPos: new Map(),
  serverOffset: 0,
  ws: null, connected: false, joinBusy: false, unread: 0,
  zoom: 1, cam: { x: CW / 2, y: CH / 2 }, maxPlayers: 8, panel: null,
  treeCd: {}, floats: [],
  npcs: [], townhall: null, mailbox: [], gifts: {},
  npcRoam: new Map(), npcBubbles: new Map(), npcModal: null,
  terrainDirty: true, partyUntil: 0, visitCode: null, visitFrom: null,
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
      d: Object.assign({
        top: '#8f6238', top2: '#a8763f', bot: '#7a5230', furrow: '#5c3c20', leaf: '#6fae3f',
        flower: '#ffd166', flower2: '#ff9f43', flower3: '#fff7e0', dark: '#6e4a29', deep: '#57381d'
      }, SOIL_WARM, { lip: '#93a34c', lip2: '#b6c25c', soil1: '#8f6238', soil2: '#754c2c', soil3: '#54351d', soilEdge: '#36200f' }),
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
      d: Object.assign({
        top: '#8f6238', top2: '#a8763f', bot: '#7a5230', furrow: '#5c3c20', leaf: '#6fae3f',
        flower: '#ffd166', flower2: '#ff9f43', flower3: '#fff7e0', dark: '#6e4a29', deep: '#57381d'
      }, SOIL_WARM, { lip: '#93a34c', lip2: '#b6c25c', soil1: '#8f6238', soil2: '#754c2c', soil3: '#54351d', soilEdge: '#36200f' }),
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
      d: Object.assign({
        top: '#8f6238', top2: '#a8763f', bot: '#7a5230', furrow: '#5c3c20', leaf: '#6fae3f',
        flower: '#ffd166', flower2: '#ff9f43', flower3: '#fff7e0', dark: '#6e4a29', deep: '#57381d'
      }, SOIL_WARM, { lip: '#93a34c', lip2: '#b6c25c', soil1: '#8f6238', soil2: '#754c2c', soil3: '#54351d', soilEdge: '#36200f' }),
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
   월드는 오프스크린 캔버스(CW*RS × CH*RS)에 그리고, 카메라(줌·팬) 영역을 화면 캔버스에 잘라 그린다.
   최대 2.5× 확대에서도 매끈하게 보이도록 앤티앨리어싱을 켜고(world 좌표 그대로 RS배 해상도에 그린다),
   타일은 3배 해상도(96×48)의 부드러운 벡터 텍스처를 만들어 축소해 그린다. */
const RS = 2;          // 지형 레이어 렌더 배율
const TS = 3;          // 타일 텍스처 배율 (32×16 → 96×48)
const canvas = $('#world');
const screenCtx = canvas.getContext('2d');
/* 정적 지형 레이어(타일·절벽·이음새·작은 장식) — 지도/테마가 바뀔 때만 한 번 그린다 */
const terrainCanvas = document.createElement('canvas');
terrainCanvas.width = Math.round(CW * RS);
terrainCanvas.height = Math.round(CH * RS);
const terrainCtx = terrainCanvas.getContext('2d');
terrainCtx.imageSmoothingEnabled = true;
if ('imageSmoothingQuality' in terrainCtx) terrainCtx.imageSmoothingQuality = 'high';
/* 현재 그리기 대상 컨텍스트 — 지형 레이어는 terrainCtx, 매 프레임 장면은 screenCtx 에 그린다 */
let ctx = terrainCtx;

function mk(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in x) x.imageSmoothingQuality = 'high';
  draw(x, w, h);
  return c;
}

/** 부드러운 다이아몬드 윤곽 — 모서리를 살짝 둥글려 미니어처 다이오라마 느낌을 낸다 */
function diamondPath(g, w = 32, h = 16, r = 0.08, dx = 0, dy = 0) {
  const T = [w / 2, 0], R = [w, h / 2], B = [w / 2, h], L = [0, h / 2];
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const p1 = lerp(T, R, r), p2 = lerp(R, T, r), p3 = lerp(R, B, r), p4 = lerp(B, R, r);
  const p5 = lerp(B, L, r), p6 = lerp(L, B, r), p7 = lerp(L, T, r), p8 = lerp(T, L, r);
  g.beginPath();
  g.moveTo(p1[0] + dx, p1[1] + dy);
  g.lineTo(p2[0] + dx, p2[1] + dy);
  g.quadraticCurveTo(R[0] + dx, R[1] + dy, p3[0] + dx, p3[1] + dy);
  g.lineTo(p4[0] + dx, p4[1] + dy);
  g.quadraticCurveTo(B[0] + dx, B[1] + dy, p5[0] + dx, p5[1] + dy);
  g.lineTo(p6[0] + dx, p6[1] + dy);
  g.quadraticCurveTo(L[0] + dx, L[1] + dy, p7[0] + dx, p7[1] + dy);
  g.lineTo(p8[0] + dx, p8[1] + dy);
  g.quadraticCurveTo(T[0] + dx, T[1] + dy, p1[0] + dx, p1[1] + dy);
  g.closePath();
}

function diamondInside(px, py) {
  return Math.abs(px + 0.5 - 16) / 15.6 + Math.abs(py + 0.5 - 8) / 7.6 <= 1;
}

/** 부드러운 원형 그라데이션 얼룩 */
function softBlob(g, x, y, rx, ry, color, alpha) {
  g.save();
  const grd = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
  grd.addColorStop(0, color);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = alpha;
  g.fillStyle = grd;
  g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
  g.restore();
}

/** 잔디 한 포기 */
function grassBlade(g, x, y, len, lean, color, lw) {
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x, y);
  g.quadraticCurveTo(x + lean * 0.35, y - len * 0.62, x + lean, y - len);
  g.stroke();
}

/** 작은 꽃 한 송이 (꽃잎 5장 + 꽃술) */
function tinyFlower(g, x, y, r, petal, heart) {
  g.fillStyle = petal;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    g.beginPath();
    g.ellipse(x + Math.cos(a) * r * 0.72, y + Math.sin(a) * r * 0.72, r * 0.56, r * 0.46, a, 0, Math.PI * 2);
    g.fill();
  }
  if (heart) {
    g.fillStyle = heart;
    g.beginPath(); g.arc(x, y, r * 0.42, 0, Math.PI * 2); g.fill();
  }
}

let TOP = {};
const TILE_VARIANTS = 5;
let PAD_SPR = null, DUCK_SPR = null;
function buildWaterProps() {
  /* 물 위 연잎 */
  PAD_SPR = mk(64, 40, (g, w, h) => {
    g.fillStyle = 'rgba(30,70,60,.16)';
    g.beginPath(); g.ellipse(w / 2, h * 0.66, w * 0.36, h * 0.2, 0, 0, Math.PI * 2); g.fill();
    const grd = g.createRadialGradient(w * 0.42, h * 0.34, 1, w / 2, h * 0.5, w * 0.46);
    grd.addColorStop(0, '#9fe07c');
    grd.addColorStop(1, '#5da84b');
    g.fillStyle = grd;
    g.beginPath(); g.ellipse(w / 2, h * 0.42, w * 0.36, h * 0.26, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.35)';
    g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(w / 2, h * 0.42); g.lineTo(w * 0.82, h * 0.3); g.stroke();
    g.fillStyle = '#f7a8c4';
    g.beginPath(); g.arc(w * 0.63, h * 0.3, 2.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff3d6';
    g.beginPath(); g.arc(w * 0.62, h * 0.28, 1.1, 0, Math.PI * 2); g.fill();
  });
  /* 물 위 오리 */
  DUCK_SPR = mk(60, 44, (g, w, h) => {
    g.fillStyle = 'rgba(30,70,60,.14)';
    g.beginPath(); g.ellipse(w * 0.5, h * 0.78, w * 0.34, h * 0.13, 0, 0, Math.PI * 2); g.fill();
    const body = g.createLinearGradient(0, h * 0.3, 0, h * 0.8);
    body.addColorStop(0, '#fffdf6');
    body.addColorStop(1, '#e9dfc8');
    g.fillStyle = body;
    g.beginPath(); g.ellipse(w * 0.46, h * 0.6, w * 0.28, h * 0.22, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(w * 0.68, h * 0.38, h * 0.16, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f4b942';
    g.beginPath(); g.ellipse(w * 0.84, h * 0.4, w * 0.09, h * 0.05, -0.2, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2b1d14';
    g.beginPath(); g.arc(w * 0.71, h * 0.35, h * 0.032, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.55)';
    g.lineWidth = 1.4;
    g.beginPath(); g.ellipse(w * 0.46, h * 0.74, w * 0.3, h * 0.1, 0, 0, Math.PI * 2); g.stroke();
  });
}

function buildTiles() {
  buildWaterProps();
  TOP = {};
  ['g', 's', 'p', 'f', 'w', 'd'].forEach(kind => {
    const p = PAL.kinds[kind];
    for (let v = 0; v < TILE_VARIANTS; v++) {
      TOP[kind + v] = mk(TW * TS, TH * TS, x => paintTop(x, kind, p, v));
    }
  });
}

/* ---------- 타일 텍스처 (부드러운 벡터 드로잉, 96×48) ---------- */
function paintTop(g, kind, p, v) {
  const W = TW * TS, H = TH * TS;
  const rnd = mulberry32(kind.charCodeAt(0) * 733 + v * 977 + 17);
  g.clearRect(0, 0, W, H);
  g.save();
  diamondPath(g, W, H, 0.075);
  g.clip();

  if (kind === 'w') {
    /* ---- 맑은 개울: 타일 경계가 보이지 않도록 거의 단색 물 + 아주 옅은 물결 ---- */
    g.fillStyle = p.top;
    g.fillRect(0, 0, W, H);
    if (v === 0) softBlob(g, W * 0.4, H * 0.45, W * 0.55, H * 0.5, p.top2, 0.10);
    if (v === 3) softBlob(g, W * 0.62, H * 0.55, W * 0.5, H * 0.45, p.deep, 0.10);
    // 잔물결은 일부 타일에만 — 반복 패턴이 눈에 띄지 않게
    if (v === 1 || v === 4) {
      g.lineCap = 'round';
      const y = H * (0.34 + rnd() * 0.3);
      const x0 = W * (0.2 + rnd() * 0.3);
      g.strokeStyle = 'rgba(255,255,255,.14)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(x0, y);
      g.quadraticCurveTo(x0 + W * 0.1, y - H * 0.05, x0 + W * 0.2, y + 0.5);
      g.stroke();
    }
    if (v === 2) {
      g.fillStyle = 'rgba(255,255,255,.22)';
      g.beginPath();
      g.ellipse(W * (0.3 + rnd() * 0.4), H * (0.35 + rnd() * 0.3), 2.2, 1.1, 0, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 's') {
    /* ---- 돌길 (조약돌) ---- */
    const base = g.createLinearGradient(0, 0, W * 0.3, H);
    base.addColorStop(0, p.top2);
    base.addColorStop(1, p.bot);
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    const cols = 4, rows = 3;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const jx = (rnd() - 0.5) * 6, jy = (rnd() - 0.5) * 3;
        const x = W * (0.16 + c * 0.23) + jx + (r % 2 ? W * 0.09 : 0);
        const y = H * (0.28 + r * 0.24) + jy;
        const rx = W * (0.105 + rnd() * 0.02), ry = H * (0.15 + rnd() * 0.03);
        const grd = g.createRadialGradient(x - rx * 0.35, y - ry * 0.5, 1, x, y, rx * 1.25);
        grd.addColorStop(0, p.top2);
        grd.addColorStop(0.7, p.top);
        grd.addColorStop(1, p.dark);
        g.fillStyle = 'rgba(90,70,45,.20)';
        g.beginPath(); g.ellipse(x + 0.8, y + 1.6, rx, ry, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = grd;
        g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(255,255,255,.28)';
        g.lineWidth = 1;
        g.beginPath(); g.ellipse(x - rx * 0.1, y - ry * 0.18, rx * 0.62, ry * 0.5, 0, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
      }
    }
    softBlob(g, W * 0.3, H * 0.3, W * 0.3, H * 0.35, '#fffdf6', 0.12);
  } else if (kind === 'p') {
    /* ---- 나무 다리 (판자) ---- */
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(-0.4636); // 판자 결을 따라 (+x 축)
    const L = W * 1.25, T = H * 1.25;
    const base = g.createLinearGradient(0, -T / 2, 0, T / 2);
    base.addColorStop(0, p.top2);
    base.addColorStop(0.5, p.top);
    base.addColorStop(1, p.bot);
    g.fillStyle = base;
    g.fillRect(-L / 2, -T / 2, L, T);
    for (let i = 0; i < 5; i++) {
      const y = -T / 2 + (i / 5) * T;
      g.fillStyle = 'rgba(90,60,35,.28)';
      g.fillRect(-L / 2, y, L, 1.6);
      g.fillStyle = 'rgba(255,255,255,.10)';
      g.fillRect(-L / 2, y + 1.8, L, 1.2);
      for (let k = 0; k < 3; k++) {
        const x = -L / 2 + ((k + 0.5) / 3) * L + (rnd() - 0.5) * 6;
        g.fillStyle = p.nail;
        g.beginPath(); g.arc(x, y + 2.6, 1.15, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
    softBlob(g, W * 0.34, H * 0.3, W * 0.34, H * 0.3, '#fff6dd', 0.18);
  } else if (kind === 'd') {
    /* ---- 밭 흙 (정갈한 두둑 골) ---- */
    const base = g.createLinearGradient(0, 0, W * 0.3, H);
    base.addColorStop(0, p.top2);
    base.addColorStop(0.5, p.top);
    base.addColorStop(1, p.bot);
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    g.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const y = H * (0.24 + i * 0.17);
      g.strokeStyle = 'rgba(52,32,16,.30)';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(W * 0.08, y + H * 0.05);
      g.quadraticCurveTo(W * 0.5, y - H * 0.09, W * 0.92, y + H * 0.05);
      g.stroke();
      g.strokeStyle = 'rgba(255,224,170,.24)';
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(W * 0.1, y + H * 0.05 - 4.5);
      g.quadraticCurveTo(W * 0.5, y - H * 0.09 - 4.5, W * 0.9, y + H * 0.05 - 4.5);
      g.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const x = W * (0.12 + rnd() * 0.76), y = H * (0.2 + rnd() * 0.6);
      g.fillStyle = 'rgba(60,38,20,.35)';
      g.beginPath(); g.ellipse(x, y, 2.2 + rnd() * 1.6, 1.2 + rnd() * 0.8, 0, 0, Math.PI * 2); g.fill();
    }
    softBlob(g, W * 0.4, H * 0.4, W * 0.36, H * 0.42, '#ffe2b0', 0.08);
  } else if (kind === 'f') {
    /* ---- 꽃밭 (흙 두둑) ---- */
    const base = g.createLinearGradient(0, 0, W * 0.3, H);
    base.addColorStop(0, p.top2);
    base.addColorStop(0.5, p.top);
    base.addColorStop(1, p.bot);
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    // 두둑 골
    g.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const y = H * (0.3 + i * 0.2);
      g.strokeStyle = 'rgba(60,38,20,.22)';
      g.lineWidth = 4.5;
      g.beginPath();
      g.moveTo(W * 0.1, y + H * 0.06);
      g.quadraticCurveTo(W * 0.5, y - H * 0.1, W * 0.9, y + H * 0.06);
      g.stroke();
      g.strokeStyle = 'rgba(255,235,205,.20)';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(W * 0.1, y + H * 0.06 - 4);
      g.quadraticCurveTo(W * 0.5, y - H * 0.1 - 4, W * 0.9, y + H * 0.06 - 4);
      g.stroke();
    }
    const flowerCols = [p.flower, p.flower2, p.flower3, p.flower, p.flower2, p.flower3, p.flower];
    for (let i = 0; i < 7; i++) {
      const x = W * (0.16 + rnd() * 0.68), y = H * (0.2 + rnd() * 0.6);
      const c = flowerCols[(i + v) % flowerCols.length];
      g.strokeStyle = p.leaf || p.top2;
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(x, y + 4); g.lineTo(x + (rnd() - 0.5) * 2, y + 1); g.stroke();
      tinyFlower(g, x, y, 4.2, c, p.flower3);
    }
    softBlob(g, W * 0.42, H * 0.45, W * 0.42, H * 0.5, '#fff3d8', 0.10);
  } else {
    /* ---- 풀밭 (기본) ---- */
    const base = g.createLinearGradient(0, 0, W * 0.35, H);
    base.addColorStop(0, p.top2);
    base.addColorStop(0.45, p.top);
    base.addColorStop(1, p.bot);
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    softBlob(g, W * 0.3, H * 0.3, W * 0.34, H * 0.42, p.top2, 0.35);
    softBlob(g, W * 0.74, H * 0.72, W * 0.3, H * 0.3, p.dark, 0.16);
    softBlob(g, W * 0.55, H * 0.5, W * 0.22, H * 0.2, p.top2, 0.2);
    // 잔디 결
    for (let i = 0; i < 16; i++) {
      const x = W * (0.1 + rnd() * 0.8), y = H * (0.12 + rnd() * 0.78);
      grassBlade(g, x, y, 4 + rnd() * 5, (rnd() - 0.5) * 5,
        i % 3 === 0 ? (p.deep || p.dark) : (p.blade || p.top2), 1.3 + rnd() * 0.6);
    }
    for (let i = 0; i < 3; i++) {
      const x = W * (0.2 + rnd() * 0.6), y = H * (0.24 + rnd() * 0.5);
      const palette = [p.flower, p.flower2, p.flower];
      tinyFlower(g, x, y, 3.1, palette[i % 3], p.flower3 || '#fff7e0');
    }
    softBlob(g, W * 0.5, H * 0.5, W * 0.5, H * 0.55, '#fffbe8', 0.06);
  }

  // 가장자리 음영 (살짝 들어가 보이게)
  g.shadowBlur = 0;
  const vig = g.createLinearGradient(0, 0, 0, H);
  vig.addColorStop(0, 'rgba(50,38,24,.05)');
  vig.addColorStop(0.5, 'rgba(50,38,24,0)');
  vig.addColorStop(1, 'rgba(50,38,24,.12)');
  g.fillStyle = vig;
  g.fillRect(0, 0, W, H);
  g.restore();

  // 외곽 하이라이트 (부드러운 테두리) — 물은 이음새가 보이지 않게 생략
  if (kind !== 'w') {
    g.save();
    diamondPath(g, W, H, 0.075);
    g.strokeStyle = 'rgba(255,255,255,.18)';
    g.lineWidth = 1.6;
    g.stroke();
    g.restore();
  }
}

/* ---------- 이미지 스프라이트 에셋 (3D 미니어처 다이오라마) ---------- */
const ART = {};
const ART_DEF = {
  greenhouse: 'greenhouse.png',
  house1: 'house1.png',
  house2: 'house2.png',
  house3: 'house3.png',
  house4: 'house4.png',
  shop: 'shop.png',
  townhall: 'townhall.png',
  tree_apple: 'tree-apple.png',
  tree_oak: 'tree-oak.png',
  bush_flower: 'bush-flower.png',
  rock: 'rock.png',
  log: 'log.png',
  seeds: 'seeds.png',
  char_gardener: 'char_gardener.png',
  char_florist: 'char_florist.png',
  char_traveler: 'char_traveler.png',
  char_leaf: 'char_leaf.png',
  char_slime: 'char_slime.png',
  char_mushroom: 'char_mushroom.png',
  char_fox: 'char_fox.png',
  npc_rabbit: 'npc_rabbit.png',
  npc_cat: 'npc_cat.png',
  npc_corgi: 'npc_corgi.png',
  npc_raccoon: 'npc_raccoon.png',
  npc_deer: 'npc_deer.png',
  npc_otter: 'npc_otter.png',
  npc_swan: 'npc_swan.png',
  npc_bear: 'npc_bear.png',
  npc_owl: 'npc_owl.png',
  npc_frog: 'npc_frog.png',
  npc_sheep: 'npc_sheep.png',
  npc_squirrel: 'npc_squirrel.png',
  npc_hedgehog: 'npc_hedgehog.png',
  crop_sprout: 'crop_sprout.png',
  crop_strawberry: 'crop_strawberry.png',
  crop_basil: 'crop_basil.png',
  crop_lavender: 'crop_lavender.png',
  crop_goldapple: 'crop_goldapple.png'
};
/* 월드(타일 32×16) 기준 표시 크기 — 높이는 원본 비율로 계산한다 */
const ART_SIZE = {
  greenhouse: { w: 142 },
  house1: { w: 98 },
  house2: { w: 96 },
  house3: { w: 102 },
  house4: { w: 102 },
  shop: { w: 116 },
  townhall: { w: 136 },
  tree_apple: { w: 54 },
  tree_oak: { w: 58 },
  bush_flower: { w: 34 },
  rock: { w: 27 },
  log: { w: 30 },
  seeds: { w: 26 },
  char_fox: { w: 36 },
  char_mushroom: { w: 36 },
  char_florist: { w: 44 },
  npc_rabbit: { w: 34 },
  npc_cat: { w: 36 },
  npc_corgi: { w: 34 },
  npc_raccoon: { w: 37 },
  npc_deer: { w: 34 },
  npc_otter: { w: 36 },
  npc_swan: { w: 34 },
  npc_bear: { w: 38 },
  npc_owl: { w: 38 },
  npc_frog: { w: 31 },
  npc_sheep: { w: 36 },
  npc_squirrel: { w: 35 },
  npc_hedgehog: { w: 36 },
  crop_sprout: { w: 22 },
  crop_strawberry: { w: 31 },
  crop_basil: { w: 30 },
  crop_lavender: { w: 30 },
  crop_goldapple: { w: 32 }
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
function artAspect(key) {
  const a = ART[key];
  return a && a.ready ? a.img.height / a.img.width : 1.2;
}
/** 에셋을 바닥 기준점(sx, sy)에 그린다. lift = 바닥에서 띄울 픽셀 */
function drawArt(key, sx, sy, lift = 0, scale = 1) {
  const a = ART[key];
  if (!a || !a.ready) return false;
  const size = ART_SIZE[key] || { w: 40 };
  const w = size.w * scale;
  const h = w * (a.img.height / a.img.width);
  ctx.drawImage(a.img, sx - w / 2, sy - h + lift, w, h);
  return true;
}
function artHeight(key, scale = 1) {
  const a = ART[key];
  if (!a || !a.ready) return 34;
  const size = ART_SIZE[key] || { w: 40 };
  return size.w * scale * (a.img.height / a.img.width);
}

/** 바닥 접지 그림자 — 부드러운 타원 (다이오라마 느낌) */
function groundShadow(sx, sy, rx, ry, alpha = 0.26) {
  const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, Math.max(rx, ry));
  g.addColorStop(0, `rgba(46,32,18,${alpha})`);
  g.addColorStop(0.6, `rgba(46,32,18,${alpha * 0.45})`);
  g.addColorStop(1, 'rgba(46,32,18,0)');
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1, Math.max(0.25, ry / Math.max(1, rx)));
  ctx.translate(-sx, -sy);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(sx, sy, Math.max(rx, ry), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/* 온실 히트박스 (이미지 알파 판정) */
let GH_HIT = null, GH_HIT_W = 0, GH_HIT_H = 0;
function buildGreenhouseHit() {
  const a = ART.greenhouse;
  if (!a || !a.ready) return;
  const c = document.createElement('canvas');
  c.width = 200; c.height = Math.max(1, Math.round(200 * a.img.height / a.img.width));
  const g = c.getContext('2d');
  g.drawImage(a.img, 0, 0, c.width, c.height);
  GH_HIT_W = c.width; GH_HIT_H = c.height;
  GH_HIT = g.getImageData(0, 0, c.width, c.height).data;
}
function ghContains(px, py) {
  if (!GH_HIT) return false;
  const { sx, sy } = tileScreen(GH_CX, GH_CY, 0);
  const w = ART_SIZE.greenhouse.w, h = w * (GH_HIT_H / GH_HIT_W);
  const left = sx - w / 2;
  const top = sy + 17 - h;
  const gx = Math.round((px - left) / w * GH_HIT_W);
  const gy = Math.round((py - top) / h * GH_HIT_H);
  if (gx < 0 || gy < 0 || gx >= GH_HIT_W || gy >= GH_HIT_H) return false;
  return GH_HIT[(gy * GH_HIT_W + gx) * 4 + 3] > 24;
}

/* ---------- 3D 캐릭터 스프라이트 (색 커스터마이즈) ---------- */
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
/* 인게임 표시 높이 (월드 단위) — 부드러운 3D 피규어라 사람은 조금 크게 */
const CHAR_SIZE = { gardener: 47, florist: 46, traveler: 47, leaf: 38, slime: 34, mushroom: 37, fox: 31 };
const CHAR_WORK_H = 132;  // 색 변환 작업 해상도(세로)
/* 사람이 아닌 귀여운 생물 스프라이트 — 몸 전체 색을 바꿔도 윤곽 밖으로 번지지 않는다 */
const CREATURE_SPRITES = new Set(['char_slime', 'char_mushroom', 'char_fox', 'char_leaf']);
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
  const h = CHAR_WORK_H;
  const w = Math.max(1, Math.round(h * a.img.width / a.img.height));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in g) g.imageSmoothingQuality = 'high';
  g.drawImage(a.img, 0, 0, w, h);
  const data = g.getImageData(0, 0, w, h);
  // 윤곽·그림자를 뺀 ‘몸 색’ 대표 색조 찾기 (불투명 픽셀만)
  const bins = new Array(24).fill(0);
  const creature = CREATURE_SPRITES.has(name);
  const y0 = creature ? 0 : Math.floor(h * 0.5);
  for (let y = y0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data.data[i + 3] < 250) continue;
      const [hh, s, l] = rgb2hsl(data.data[i], data.data[i + 1], data.data[i + 2]);
      if (s < 0.22 || l < 0.16 || l > 0.9) continue;
      bins[Math.min(23, Math.floor(hh / 15))]++;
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
  const id = og.createImageData(w, h);
  const src = prime.data.data, dst = id.data;
  const outCol = rgb2hsl(...hexRgb(OUTFITS[outfit].b));
  const skinCol = rgb2hsl(...hexRgb(SKINS[skin].a));
  const bodyHue = prime.bodyHue;
  const headEnd = Math.round(h * 0.48);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      dst[i] = src[i]; dst[i + 1] = src[i + 1]; dst[i + 2] = src[i + 2]; dst[i + 3] = src[i + 3];
      // 불투명 픽셀만 색을 바꾼다 — 반투명·투명 가장자리는 손대지 않아 색이 번지지 않는다
      if (src[i + 3] < 250) continue;
      const [hue, s, l] = rgb2hsl(src[i], src[i + 1], src[i + 2]);
      // 짙은 윤곽선·무채색 하이라이트는 그대로 보존
      if (l < 0.2 || s < 0.17) continue;
      const dh = hueDist(hue, bodyHue);
      if (creature) {
        if (dh < 24 && l < 0.86) {
          const [r, g, b] = hsl2rgb(outCol[0], Math.max(0.34, Math.min(0.9, s)), Math.max(0.18, Math.min(0.86, l)));
          dst[i] = r; dst[i + 1] = g; dst[i + 2] = b;
        }
      } else {
        const inHead = y < headEnd;
        if (!inHead && dh < 28) {
          const [r, g, b] = hsl2rgb(outCol[0], Math.max(0.3, Math.min(0.9, s * 0.95 + 0.05)), Math.max(0.16, Math.min(0.86, l)));
          dst[i] = r; dst[i + 1] = g; dst[i + 2] = b;
        } else if (inHead && s > 0.12 && s < 0.48 && hue > 6 && hue < 46 && l > 0.45) {
          const [r, g, b] = hsl2rgb(skinCol[0] + (hue - skinCol[0]) * 0.25, Math.max(0.2, s), l * 0.6 + skinCol[2] * 0.4);
          dst[i] = r; dst[i + 1] = g; dst[i + 2] = b;
        }
      }
    }
  }
  og.putImageData(id, 0, 0);
  CHAR_CACHE.set(key, out);
  return out;
}

/** 캐릭터를 바닥 기준점에 그린다 (걷기 리듬·숨쉬기·접지 그림자 포함)
   opt: bob(수동 높이) · phase(걷기 위상) · moving · idle(숨쉬기 시간) · flip(좌우 반전) */
function drawCharAt(style, cfg, sx, sy, opt = {}) {
  const spr = charSprite(style, cfg);
  const H = (CHAR_SIZE[style] || 40) * (opt.scale || 1);
  const w = spr ? H * (spr.width / spr.height) : 24;
  const h = spr ? H : 34;
  const moving = !!opt.moving;
  const phase = opt.phase || 0;
  const idle = opt.idle || 0;
  // 두 걸음이 한 주기 — 발이 땅에 닿을 때 낮고 떠오를 때 높다
  const step = moving ? Math.abs(Math.sin(phase)) : 0;
  const sway = moving ? Math.sin(phase * 0.5) : 0;               // 좌우로 살짝 흔들
  const contact = moving ? Math.max(0, 1 - step * 1.6) : 0;      // 접지 순간
  const squash = 1 - contact * 0.05 + step * 0.02;               // 접지 때 눌리고 떠오를 때 늘어난다
  const breath = moving ? 0 : Math.sin(idle * 1.6) * 0.016;      // 서 있을 때 숨쉬기
  const breathe = moving ? 0 : Math.sin(idle * 1.6 + 0.9) * 0.7; // 서 있을 때 아주 살짝 오르내림
  const bob = (opt.bob || 0) - step * 1.8 + breathe;
  const shW = Math.max(8, w * 0.5) * (1 + step * 0.1);
  const shH = Math.max(3.2, w * 0.2) * (1 - step * 0.14);
  groundShadow(sx, sy + 1, shW, shH, 0.3 - step * 0.06);
  if (!spr) return h;
  ctx.save();
  ctx.translate(Math.round(sx * 2) / 2, sy + 2 + bob);
  if (moving) ctx.rotate(sway * 0.03);
  ctx.scale((opt.flip ? -1 : 1) * (1 - contact * 0.02), squash * (1 + breath));
  ctx.drawImage(spr, -w / 2, -h, w, h);
  ctx.restore();
  return h;
}

/** 설정/입장 미리보기 캔버스에 캐릭터 그리기 (캔버스 밖으로 넘치지 않게 잘라 그린다) */
function drawCharInto(canvasEl, style, cfg) {
  const c = canvasEl.getContext('2d');
  c.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in c) c.imageSmoothingQuality = 'high';
  c.clearRect(0, 0, canvasEl.width, canvasEl.height);
  const spr = charSprite(style, cfg);
  if (!spr) return;
  const pad = 3;
  const scale = Math.min((canvasEl.width - pad * 2) / spr.width, (canvasEl.height - pad * 2) / spr.height);
  const w = spr.width * scale, h = spr.height * scale;
  c.save();
  c.beginPath(); c.rect(0, 0, canvasEl.width, canvasEl.height); c.clip();
  c.drawImage(spr, (canvasEl.width - w) / 2, (canvasEl.height - h) / 2 + 1, w, h);
  c.restore();
}

/* ---------- 지도 ---------- */
let T = { tiles: new Array(MAP_TILES).fill('g'), heights: new Array(MAP_TILES).fill(0), decs: [], nodes: {}, buildings: [], farm: {} };
function applyVillage(v) {
  if (!v) return;
  S.village = v;
  T = {
    tiles: v.map.tiles.slice(),
    heights: (v.map.heights || []).slice(),
    decs: (v.map.decs || []).map(d => Array.isArray(d) ? { x: d[0], y: d[1], type: d[2] } : d),
    nodes: Object.assign({}, v.map.nodes || {}),
    buildings: (v.buildings || v.map.buildings || []).map(b => Object.assign({}, b, { door: b.door || { x: b.x, y: b.y + 1 } })),
    farm: Object.assign({}, v.map.farm || {})
  };
  S.npcs = v.npcs || [];
  S.townhall = v.townhall || S.townhall;
  // 주민 시각 위치(집 앞마당 주변을 어슬렁) 동기화
  for (const id of [...S.npcRoam.keys()]) if (!S.npcs.some(n => n.id === id)) { S.npcRoam.delete(id); S.npcBubbles.delete(id); }
  for (const n of S.npcs) {
    if (!S.npcRoam.has(n.id)) {
      const ax = n.x + 0.5, ay = n.y + 0.5;
      S.npcRoam.set(n.id, { x: ax, y: ay, tx: ax, ty: ay, nextAt: performance.now() + 1200 + Math.random() * 2600 });
    }
  }
  if (S.npcModal && !S.npcs.some(n => n.id === S.npcModal.npc?.id)) { /* modal 은 서버 메시지로 닫힘 */ }
  S.terrainDirty = true;
  updateMapInfo();
  updateVisitBar();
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
  // 건물(집·상점·마을회관) 발자리는 막고, 앞마당(door)은 걸어갈 수 있다
  for (const b of T.buildings) if (b.x === x && b.y === y) return false;
  return true;
}

/* 48×48 BFS 길찾기 — 타입 배열 큐 + 머리 포인터로 O(N) (배열 shift 없음) */
const _pathPrev = new Int32Array(MAP_TILES);
const _pathQueue = new Int32Array(MAP_TILES);
function findPath(fromX, fromY, toX, toY) {
  const startX = Math.floor(fromX), startY = Math.floor(fromY);
  let gx = toX, gy = toY;
  if (!walkable(gx, gy)) {
    let best = null, bd = 1e9;
    for (let r = 1; r <= 6 && !best; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = gx + dx, y = gy + dy;
        if (!walkable(x, y)) continue;
        const d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = [x, y]; }
      }
    }
    if (!best) return [];
    gx = best[0]; gy = best[1];
  }
  const N = MAP_N;
  const si = startY * N + startX, gi = gy * N + gx;
  if (si === gi) return [];
  _pathPrev.fill(-2);
  _pathPrev[si] = -1;
  let head = 0, tail = 0;
  _pathQueue[tail++] = si;
  let found = false;
  while (head < tail) {
    const cur = _pathQueue[head++];
    if (cur === gi) { found = true; break; }
    const cx = cur % N, cy = (cur - cx) / N;
    for (let k = 0; k < 4; k++) {
      const nx = cx + (k === 2 ? -1 : k === 3 ? 1 : 0);
      const ny = cy + (k === 0 ? -1 : k === 1 ? 1 : 0);
      if (!walkable(nx, ny)) continue;
      const ni = ny * N + nx;
      if (_pathPrev[ni] !== -2) continue;
      _pathPrev[ni] = cur;
      _pathQueue[tail++] = ni;
    }
  }
  if (!found) return [];
  const path = [];
  for (let cur = gi; cur !== si && cur !== -1; cur = _pathPrev[cur]) {
    const x = cur % N, y = (cur - x) / N;
    path.push({ x, y });
  }
  path.reverse();
  return path;
}

/* ---------- 렌더 ---------- */
const labelsEl = $('#labels');
const labelEls = new Map();

/** 섬 아래 부드러운 그림자 */
function drawIslandShadow() {
  const half = 16 * MAP_N;
  const cx = OX, cy = OY + half / 2;
  ctx.save();
  ctx.translate(cx, cy + 12);
  ctx.scale(1, 0.5);
  const g = ctx.createRadialGradient(0, 0, half * 0.52, 0, 0, half * 1.02);
  g.addColorStop(0, 'rgba(44,32,18,.22)');
  g.addColorStop(0.72, 'rgba(44,32,18,.13)');
  g.addColorStop(1, 'rgba(44,32,18,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, half * 1.02, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** 세로 옆면(지층) — 부드러운 흙 그라데이션 + 물결 지층 + 잔디 립 */
function drawTileSide(g, dir, sx, sy, D, p, seed) {
  if (D <= 0) return;
  const x0 = dir === 'se' ? sx : sx - 16;
  const y0 = dir === 'se' ? sy + 16 : sy + 8;
  const x1 = dir === 'se' ? sx + 16 : sx;
  const y1 = dir === 'se' ? sy + 8 : sy + 16;
  const ymin = Math.min(y0, y1), ymax = Math.max(y0, y1);
  const lip = clamp(D * 0.2, 3.2, 7);

  g.save();
  g.beginPath();
  g.moveTo(x0, y0); g.lineTo(x1, y1); g.lineTo(x1, y1 + D); g.lineTo(x0, y0 + D); g.closePath();
  g.clip();

  const grd = g.createLinearGradient(0, ymin, 0, ymax + D);
  grd.addColorStop(0, p.soil1);
  grd.addColorStop(0.45, p.soil2);
  grd.addColorStop(1, p.soil3);
  g.fillStyle = grd;
  g.fillRect(Math.min(x0, x1) - 1, ymin - 1, Math.abs(x1 - x0) + 2, (ymax - ymin) + D + 2);

  // 물결 지층 띠
  const seg = 10;
  for (let b = 0; b < 3; b++) {
    const t = 0.26 + b * 0.23;
    g.beginPath();
    for (let i = 0; i <= seg; i++) {
      const k = i / seg;
      const x = x0 + (x1 - x0) * k;
      const yy = y0 + (y1 - y0) * k + D * t + Math.sin(k * Math.PI * 2.4 + seed * 0.7 + b) * 0.9;
      if (i) g.lineTo(x, yy); else g.moveTo(x, yy);
    }
    for (let i = seg; i >= 0; i--) {
      const k = i / seg;
      const x = x0 + (x1 - x0) * k;
      const yy = y0 + (y1 - y0) * k + D * (t + 0.13) + Math.sin(k * Math.PI * 2.4 + seed * 0.7 + b) * 0.9;
      g.lineTo(x, yy);
    }
    g.closePath();
    g.fillStyle = b % 2 ? 'rgba(255,238,205,.10)' : 'rgba(44,26,12,.13)';
    g.fill();
  }
  // 잔돌
  for (let i = 0; i < 5; i++) {
    const k = (hash2(i + 3, seed, 7));
    const x = x0 + (x1 - x0) * (0.1 + k * 0.8);
    const yy = y0 + (y1 - y0) * (0.1 + k * 0.8) + D * (0.45 + hash2(i, seed, 9) * 0.4);
    g.fillStyle = 'rgba(255,240,210,.20)';
    g.beginPath(); g.ellipse(x, yy, 1.7, 1.2, 0, 0, Math.PI * 2); g.fill();
  }
  // 잔디 립 (윗면에서 흙으로 떨어지는 경계)
  const lipGrad = g.createLinearGradient(0, ymin - 2, 0, ymax + lip + 3);
  lipGrad.addColorStop(0, p.lip2);
  lipGrad.addColorStop(0.55, p.lip);
  lipGrad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = lipGrad;
  g.beginPath();
  g.moveTo(x0, y0 - 1);
  g.lineTo(x1, y1 - 1);
  for (let i = seg; i >= 0; i--) {
    const k = i / seg;
    const x = x0 + (x1 - x0) * k;
    const yy = y0 + (y1 - y0) * k + lip + Math.sin(k * Math.PI * 3.4 + seed) * 1.1;
    g.lineTo(x, yy);
  }
  g.closePath();
  g.fill();

  // 아래쪽 접지 어둠 (앰비언트 오클루전)
  const ao = g.createLinearGradient(0, ymin + D * 0.45, 0, ymax + D);
  ao.addColorStop(0, 'rgba(1,1,1,0)');
  ao.addColorStop(1, 'rgba(20,12,6,.30)');
  g.fillStyle = ao;
  g.fillRect(Math.min(x0, x1) - 1, ymin, Math.abs(x1 - x0) + 2, (ymax - ymin) + D + 2);
  g.restore();

  // 윗 모서리 하이라이트
  g.save();
  g.strokeStyle = 'rgba(255,255,255,.30)';
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(x0, y0 + 0.5); g.lineTo(x1, y1 + 0.5); g.stroke();
  g.restore();
}

/** 지형 경계(종류가 바뀌는 곳) 부드러운 선 */
function drawTileSeams() {
  const line = (x1, y1, x2, y2) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1 + 0.5);
    ctx.lineTo(x2, y2 + 0.5);
    ctx.stroke();
  };
  ctx.save();
  ctx.lineWidth = 1;
  ctx.lineCap = 'round';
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
            ctx.strokeStyle = 'rgba(74,51,40,.22)';
            line(seg[0], seg[1], seg[2], seg[3]);
          }
          continue;
        }
        const j = idxOf(nx, ny);
        if ((T.tiles[j] || 'g') === kind) continue;
        if ((T.heights[j] || 0) !== z) continue;
        const nk = T.tiles[j] || 'g';
        if (kind === 'w') {
          ctx.strokeStyle = 'rgba(236,253,255,.55)';
          line(seg[0], seg[1], seg[2], seg[3]);
          ctx.strokeStyle = 'rgba(80,160,190,.22)';
          line(seg[0], seg[1] + 1, seg[2], seg[3] + 1);
        } else if (nk === 'w') {
          ctx.strokeStyle = 'rgba(72,140,165,.26)';
          line(seg[0], seg[1], seg[2], seg[3]);
        } else {
          ctx.strokeStyle = 'rgba(74,51,40,.13)';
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
      diamondPath(ctx, 32, 16, 0.07, sx - 16, sy);
      const g = ctx.createLinearGradient(sx - 16, sy, sx + 16, sy + 16);
      g.addColorStop(0, `rgba(110,240,225,${0.42 * pulse})`);
      g.addColorStop(1, `rgba(255,205,96,${0.46 * pulse})`);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.shadowColor = t % 2 === 0 ? 'rgba(110,235,225,.9)' : 'rgba(255,205,96,.9)';
      ctx.shadowBlur = 8;
      ctx.strokeStyle = t % 2 === 0 ? 'rgba(150,250,240,.95)' : 'rgba(255,220,130,.95)';
      ctx.lineWidth = 1.8;
      diamondPath(ctx, 32, 16, 0.07, sx - 16, sy);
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
  upGrad.addColorStop(1, 'rgba(190,245,235,.26)');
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
    ctx.beginPath(); ctx.arc(ox, oy, 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(ox - 2, oy - 0.5, 4, 1);
    ctx.fillRect(ox - 0.5, oy - 2, 1, 4);
  }
  ctx.restore();
}

/* 온실 안에서 자라는 작물 (스프라이트 위에 살짝 보이게) */
const CROP_VIS = {
  basil: { c: '#6fbf4f', name: '바질', emoji: '🌿' },
  strawberry: { c: '#e8556f', name: '딸기', emoji: '🍓' },
  lavender: { c: '#a48be0', name: '라벤더', emoji: '💜' },
  goldapple: { c: '#f2c14e', name: '황금사과', emoji: '🍏' }
};
function drawGreenhouseCrops(sx, sy) {
  const plots = S.me?.garden?.plots || [];
  if (!plots.length) return;
  const spots = [
    [-40, -52], [-18, -46], [4, -44], [26, -48], [-28, -28], [16, -26]
  ];
  ctx.save();
  for (let i = 0; i < Math.min(6, plots.length); i++) {
    const pl = plots[i];
    if (!pl || !pl.crop) continue;
    const info = CROP_VIS[pl.crop] || CROP_VIS.basil;
    const [dx, dy] = spots[i];
    const x = sx + dx, y = sy + dy;
    const t = clamp(pl.progress || 0, 0, 1);
    const r = 3 + t * 2.2;
    if (pl.ready) {
      const pulse = 0.55 + Math.sin(performance.now() / 420 + i) * 0.25;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, 10);
      glow.addColorStop(0, `rgba(255,245,190,${0.5 * pulse})`);
      glow.addColorStop(1, 'rgba(255,245,190,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(60,40,20,.22)';
    ctx.beginPath(); ctx.ellipse(x, y + r * 0.7, r * 0.9, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = info.c;
    ctx.beginPath(); ctx.ellipse(x, y, r * 0.78, r, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.4)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.25, y - r * 0.3, r * 0.3, r * 0.35, -0.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/** 정적 지형 레이어 — 타일·절벽·이음새·작은 장식(돌·덤불·꽃)을 terrainCanvas 에 한 번만 그린다 */
function buildTerrainLayer() {
  const g = terrainCtx;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, terrainCanvas.width, terrainCanvas.height);
  g.setTransform(RS, 0, 0, RS, 0, 0);
  g.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in g) g.imageSmoothingQuality = 'high';
  const prev = ctx;
  ctx = g;
  const ts = 0;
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
      if (top) ctx.drawImage(top, sx - 16.75, sy - 0.38, 33.5, 16.75);
      if (kind === 'w') {
        const hp = hash2(x, y, 71);
        if (hp > 0.965) ctx.drawImage(PAD_SPR, sx - 8.5, sy + 2.5, 17, 10.6);
        else if (hp > 0.945) ctx.drawImage(DUCK_SPR, sx - 8, sy + 2, 16, 11.7);
        else if (hp > 0.925) ctx.drawImage(PAD_SPR, sx - 11, sy + 5, 12.5, 7.8);
      }
    }
  }
  drawTileSeams();
  // 작은 장식 (나무·건물·자재 노드는 깊이 정렬을 위해 매 프레임 그림)
  for (const d of T.decs) {
    if (d.type === 'tree') continue;
    const z = T.heights[idxOf(d.x, d.y)] || 0;
    const { sx, sy } = tileScreen(d.x, d.y, z);
    const gy = sy + 13;
    if (d.type === 'rock') { groundShadow(sx, gy + 1, 13, 5, 0.22); drawArt('rock', sx, gy + 1, 0, 0.9); }
    else if (d.type === 'bush') { groundShadow(sx, gy, 15, 6, 0.22); drawArt('bush_flower', sx, gy, 0, 0.95); }
    else if (d.type === 'flowers') { groundShadow(sx, gy + 2, 12, 5, 0.18); drawArt('bush_flower', sx, gy + 2, 0, 0.62); }
    else { groundShadow(sx, gy, 13, 5, 0.2); drawArt('bush_flower', sx, gy); }
  }
  ctx = prev;
  S.terrainDirty = false;
}

const artW = key => (ART_SIZE[key] || { w: 40 }).w;

/** 주민 NPC는 집 앞마당(문 앞 타일) 주변 1칸을 천천히 어슬렁댄다 (서버 판정은 문 앞 타일 기준) */
function updateNpcs(dt, ts) {
  for (const n of S.npcs) {
    let rp = S.npcRoam.get(n.id);
    if (!rp) {
      const ax = n.x + 0.5, ay = n.y + 0.5;
      rp = { x: ax, y: ay, tx: ax, ty: ay, nextAt: ts + 1200 + Math.random() * 2600 };
      S.npcRoam.set(n.id, rp);
    }
    if (ts >= rp.nextAt) {
      rp.nextAt = ts + 3600 + Math.random() * 4200;
      const cands = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const tx = n.x + dx, ty = n.y + dy;
        if (tx >= 0 && ty >= 0 && tx < MAP_N && ty < MAP_N && walkable(tx, ty)) cands.push([tx, ty]);
      }
      if (cands.length) {
        const c = cands[Math.floor(Math.random() * cands.length)];
        rp.tx = c[0] + 0.5; rp.ty = c[1] + 0.5;
      }
    }
    const dx = rp.tx - rp.x, dy = rp.ty - rp.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.02) {
      const step = Math.min(dist, 0.55 * Math.min(0.05, dt / 1000));
      rp.x += (dx / dist) * step;
      rp.y += (dy / dist) * step;
      rp.moving = true;
      rp.phase = (rp.phase || 0) + step * 5.2;            // 걸은 거리에 맞춘 발걸음
      const scrDx = dx - dy;                                // 화면(아이소메트릭) 가로 방향
      if (Math.abs(scrDx) > 1e-4) rp.facing = scrDx < 0 ? -1 : 1;
      rp.dustAt = (rp.dustAt || 0) + step;
      if (rp.dustAt > 0.9) {
        rp.dustAt = 0;
        spawnDust(rp.x - (dx / dist) * 0.12, rp.y - (dy / dist) * 0.12, dx / dist, dy / dist, 0.6);
      }
    } else {
      rp.moving = false;
    }
  }
  for (const id of [...S.npcBubbles.keys()]) {
    if (ts >= S.npcBubbles.get(id).until) S.npcBubbles.delete(id);
  }
}

function drawScene(ts) {
  const dt = Math.min(80, ts - (S.lastTs || ts));
  S.lastTs = ts;
  updateWalk(dt);
  updateRemotes(dt);
  updateNpcs(dt, ts);
  updateDust(dt);
  if (S.terrainDirty) buildTerrainLayer();

  const rect = stageBox();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const bw = Math.max(1, Math.round(rect.width * dpr));
  const bh = Math.max(1, Math.round(rect.height * dpr));
  if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
  const vw = rect.width / S.zoom, vh = rect.height / S.zoom;
  const left = S.cam.x - vw / 2, top = S.cam.y - vh / 2;
  const scale = S.zoom * dpr;

  screenCtx.setTransform(1, 0, 0, 1, 0, 0);
  screenCtx.clearRect(0, 0, bw, bh);
  screenCtx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in screenCtx) screenCtx.imageSmoothingQuality = 'high';
  // 정적 지형 레이어에서 카메라 영역만 잘라 그린다 (48×48 전체를 매 프레임 다시 그리지 않는다)
  const sx0 = Math.max(0, left * RS), sy0 = Math.max(0, top * RS);
  const sx1 = Math.min(terrainCanvas.width, (left + vw) * RS), sy1 = Math.min(terrainCanvas.height, (top + vh) * RS);
  if (sx1 > sx0 && sy1 > sy0) {
    screenCtx.drawImage(
      terrainCanvas, sx0, sy0, sx1 - sx0, sy1 - sy0,
      (sx0 / RS - left) * scale, (sy0 / RS - top) * scale, ((sx1 - sx0) / RS) * scale, ((sy1 - sy0) / RS) * scale
    );
  }

  // 동적 오브젝트(나무·건물·NPC·플레이어·노드·온실)는 화면 해상도로 직접 그린다
  ctx = screenCtx;
  screenCtx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
  screenCtx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in screenCtx) screenCtx.imageSmoothingQuality = 'high';

  const vl = left - 70, vr = left + vw + 70, vt = top - 170, vb = top + vh + 150;
  const inView = (sx, sy) => sx >= vl && sx <= vr && sy >= vt && sy <= vb;

  const objs = [];
  for (const d of T.decs) {
    if (d.type !== 'tree') continue;
    const z = T.heights[idxOf(d.x, d.y)] || 0;
    const { sx, sy } = tileScreen(d.x, d.y, z);
    if (!inView(sx, sy)) continue;
    objs.push({ kind: 'dec', type: d.type, x: d.x, y: d.y, sx, sy, d: d.x + d.y, z });
  }
  for (const k of Object.keys(T.nodes)) {
    const idx = Number(k);
    const { sx, sy } = nodeScreen(idx);
    if (!inView(sx, sy)) continue;
    const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
    objs.push({ kind: 'node', mat: T.nodes[k], idx, sx, sy, d: x + y, z: T.heights[idx] || 0 });
  }
  for (const k of Object.keys(T.farm || {})) {
    const idx = Number(k), f = T.farm[k];
    if (!f || !f.crop) continue;
    const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
    const z = T.heights[idx] || 0;
    const { sx, sy } = tileScreen(x, y, z);
    if (!inView(sx, sy)) continue;
    objs.push({ kind: 'farm', idx, x, y, sx, sy, crop: f.crop, farm: f, d: x + y, z });
  }
  for (const b of T.buildings) {
    const z = T.heights[idxOf(b.x, b.y)] || 0;
    const { sx, sy } = tileScreen(b.x, b.y, z);
    if (!inView(sx, sy - 40)) continue;
    objs.push({ kind: 'bldg', b, sx, sy, d: b.x + b.y, z });
  }
  objs.push({ kind: 'gh', x: 24, y: 24, d: GH_CX + GH_CY, z: 0 });
  for (const sc of (S.village?.scouts || [])) {
    const p = scoutPosition(sc.fromId);
    objs.push({ kind: 'scout', scout: sc, px: p.x, py: p.y, d: p.x + p.y, z: 0 });
  }
  for (const n of S.npcs) {
    const rp = S.npcRoam.get(n.id) || { x: n.x + 0.5, y: n.y + 0.5, tx: n.x + 0.5, ty: n.y + 0.5 };
    const { sx, sy } = tileScreen(rp.x, rp.y, 0);
    if (!inView(sx, sy)) continue;
    const moving = Math.hypot(rp.tx - rp.x, rp.ty - rp.y) > 0.03;
    objs.push({ kind: 'npc', npc: n, sx, sy, d: rp.x + rp.y, z: 0, moving });
  }
  const people = [];
  if (S.me) people.push({ id: S.me.id, nick: S.me.nick, style: S.me.style, avatar: S.me.avatar, x: S.pos.x, y: S.pos.y, mine: true, dir: S.dir, moving: S.moving, phase: S.anim.phase, facing: S.anim.facing, idle: S.anim.idle });
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id) continue;
    if (pr.place !== S.place) continue;
    const pl = S.players.find(p => p.id === pr.id);
    if (!pl) continue;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    people.push({ id: pr.id, nick: pl.nick, style: pl.style, avatar: pl.avatar, x: rm.x, y: rm.y, dir: pr.dir, moving: !!rm.moving, phase: rm.phase || 0, facing: rm.facing || 1, idle: (ts / 1000) + (pr.id.length % 7) });
  }
  for (const p of people) {
    objs.push({ kind: 'avatar', person: p, d: p.x + p.y, z: 0 });
  }
  objs.sort((a, b) => (a.d - b.d) || (a.z - b.z));

  drawDust();   // 발밑 먼지는 캐릭터보다 먼저(아래에) 그린다

  for (const o of objs) {
    if (o.kind === 'dec') {
      const gy = o.sy + 13;
      const tidx = idxOf(o.x, o.y);
      const fruit = hash2(o.x, o.y, 91) > 0.5;
      const tkey = fruit ? 'tree_apple' : 'tree_oak';
      const until = (S.treeCd && S.treeCd[tidx]) || 0;
      const leftMs = until - serverNow();
      const cooling = leftMs > 0;
      groundShadow(o.sx, gy - 1, 20, 8, 0.26);
      ctx.save();
      if (cooling) ctx.globalAlpha = 0.72;
      drawArt(tkey, o.sx, gy, -1);
      ctx.restore();
      if (cooling) {
        const sec = Math.ceil(leftMs / 1000);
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
        const ph = ((ts / 1300) + (o.x * 3 + o.y) * 0.37) % 1;
        const a = Math.sin(ph * Math.PI);
        if (a > 0.15) {
          ctx.fillStyle = `rgba(255,250,220,${0.95 * a})`;
          const gx2 = o.sx + 9, gy2 = gy - 38 - ph * 7;
          ctx.beginPath(); ctx.arc(gx2, gy2, 1.3, 0, Math.PI * 2); ctx.fill();
          ctx.fillRect(gx2 - 3, gy2 - 0.5, 6, 1);
          ctx.fillRect(gx2 - 0.5, gy2 - 3, 1, 6);
        }
      }
    } else if (o.kind === 'node') {
      const bob = Math.sin(ts / 420 + o.idx) * 1.4;
      const key = o.mat === 'wood' ? 'log' : o.mat === 'stone' ? 'rock' : 'seeds';
      const sc = o.mat === 'wood' ? 1.0 : o.mat === 'stone' ? 0.9 : 1.0;
      groundShadow(o.sx, o.sy + 11, 11 * sc, 4.4 * sc, 0.22);
      drawArt(key, o.sx, o.sy + 11, bob, sc);
      const ph = ((ts / 1100) + o.idx * 0.7) % 1;
      const a = Math.sin(ph * Math.PI);
      if (a > 0.05) {
        ctx.fillStyle = `rgba(255,250,220,${0.9 * a})`;
        const gx = o.sx + 7, gy2 = o.sy + 2 - ph * 6;
        ctx.beginPath(); ctx.arc(gx, gy2, 1.1, 0, Math.PI * 2); ctx.fill();
        ctx.fillRect(gx - 2.5, gy2 - 0.5, 5, 1);
        ctx.fillRect(gx - 0.5, gy2 - 2.5, 1, 5);
      }
    } else if (o.kind === 'farm') {
      const f = o.farm;
      const gy = o.sy + 10;
      const leftMs = (f.readyAt || 0) - serverNow();
      const ripe = leftMs <= 0;
      const total = Math.max(1, f.growMs || 1);
      const prog = ripe ? 1 : Math.max(0.05, Math.min(0.95, 1 - leftMs / total));
      const key = (!ripe && prog < 0.5) ? 'crop_sprout' : ('crop_' + o.crop);
      const sc = ripe ? 1 : 0.74;
      const bob = ripe ? Math.sin(ts / 430 + o.idx) * 1.3 : 0;
      const popped = S.farmPop && S.farmPop.idx === o.idx && (ts - S.farmPop.at) < 400;
      groundShadow(o.sx, gy, 12 * sc, 4.6 * sc, 0.24);
      ctx.save();
      if (popped) { const k2 = 1 - (ts - S.farmPop.at) / 400; ctx.translate(o.sx, gy); ctx.scale(1 + k2 * 0.18, 1 + k2 * 0.18); ctx.translate(-o.sx, -gy); }
      drawArt(key, o.sx, gy, bob, sc);
      ctx.restore();
      if (ripe) {
        const ph = ((ts / 1050) + o.idx * 0.53) % 1;
        const a = Math.sin(ph * Math.PI);
        if (a > 0.08) {
          ctx.fillStyle = `rgba(255,250,220,${0.92 * a})`;
          const gx = o.sx + 8, gy2 = gy - 26 - ph * 6;
          ctx.beginPath(); ctx.arc(gx, gy2, 1.2, 0, Math.PI * 2); ctx.fill();
          ctx.fillRect(gx - 2.8, gy2 - 0.5, 5.6, 1);
          ctx.fillRect(gx - 0.5, gy2 - 2.8, 1, 5.6);
        }
      } else {
        const bw2 = 22, bx = Math.round(o.sx - bw2 / 2), by = Math.round(gy - 24);
        ctx.save();
        ctx.fillStyle = 'rgba(43,29,20,.55)';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx - 1, by - 1, bw2 + 2, 5, 2.5); else ctx.rect(bx - 1, by - 1, bw2 + 2, 5);
        ctx.fill();
        ctx.fillStyle = '#9fe07c';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, by, Math.max(2, bw2 * prog), 3, 1.5); else ctx.rect(bx, by, Math.max(2, bw2 * prog), 3);
        ctx.fill();
        const sec = Math.max(1, Math.ceil(leftMs / 1000));
        ctx.font = '900 8px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 2.4; ctx.strokeStyle = 'rgba(43,29,20,.85)';
        ctx.strokeText(`${sec}s`, o.sx, by - 7);
        ctx.fillStyle = '#ffe9a8';
        ctx.fillText(`${sec}s`, o.sx, by - 7);
        ctx.restore();
      }
    } else if (o.kind === 'bldg') {
      const b = o.b;
      const gy = o.sy + 13;
      const vacant = b.kind === 'house' && !b.npcId;
      groundShadow(o.sx, gy, artW(b.sprite) * 0.34, 12, 0.25);
      ctx.save();
      if (vacant) ctx.globalAlpha = 0.48;
      drawArt(b.sprite, o.sx, gy);
      ctx.restore();
      if (vacant) {
        // 빈집 표찰
        const h = artHeight(b.sprite);
        const px = o.sx + artW(b.sprite) * 0.3, py = gy - h * 0.45;
        ctx.save();
        ctx.fillStyle = '#8a5a36';
        ctx.fillRect(px - 2, py, 4, 20);
        const tw = 46, th = 19;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(px - tw / 2, py - th + 2, tw, th, 5); else ctx.rect(px - tw / 2, py - th + 2, tw, th);
        ctx.fillStyle = '#fff3d6'; ctx.fill();
        ctx.strokeStyle = '#3b2416'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#b6452f';
        ctx.font = '900 10px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('빈집', px, py - th / 2 + 3);
        ctx.restore();
      }
    } else if (o.kind === 'npc') {
      const n = o.npc;
      const rp = S.npcRoam.get(n.id) || {};
      const moving = !!rp.moving;
      const phase = rp.phase || 0;
      const step = moving ? Math.abs(Math.sin(phase)) : 0;
      const contact = moving ? Math.max(0, 1 - step * 1.6) : 0;
      const sway = moving ? Math.sin(phase * 0.5) : 0;
      const breath = moving ? 0 : Math.sin(ts / 620 + n.x * 1.7) * 0.016;
      const bob = -step * 1.5 + (moving ? 0 : Math.sin(ts / 900 + n.y * 1.3) * 0.55);
      groundShadow(o.sx, o.sy + 12, 11 * (1 + step * 0.1), 4.4 * (1 - step * 0.14), 0.28 - step * 0.05);
      ctx.save();
      ctx.translate(Math.round(o.sx * 2) / 2, o.sy + 12);
      if (moving) ctx.rotate(sway * 0.03);
      ctx.scale(((rp.facing || 1) < 0 ? -1 : 1) * (1 - contact * 0.02), (1 - contact * 0.05 + step * 0.02) * (1 + breath));
      drawArt(n.sprite, 0, 0, bob, 1);
      ctx.restore();
      if (n.affinity >= 50) {
        const ph = ((ts / 1400) + (n.x * 7 + n.y)) % 1;
        const a = Math.sin(ph * Math.PI);
        if (a > 0.25) {
          ctx.save();
          ctx.globalAlpha = 0.9 * a;
          ctx.font = '12px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('💛', o.sx + 12, o.sy - 14 - ph * 7);
          ctx.restore();
        }
      }
    } else if (o.kind === 'gh') {
      const { sx, sy } = tileScreen(GH_CX, GH_CY, 0);
      groundShadow(sx, sy + 16, 44, 15, 0.24);
      drawArt('greenhouse', sx, sy + 17);
      drawGreenhouseCrops(sx, sy + 17);
      const ready = (S.me?.garden?.plots || []).filter(p => p && p.ready).length;
      if (ready > 0) {
        const pulse = 0.5 + Math.sin(ts / 500) * 0.3;
        ctx.save();
        ctx.font = '900 10px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = `rgba(255,252,220,${0.6 + pulse * 0.35})`;
        ctx.fillText(`🌾 ${ready}`, sx, sy - 118);
        ctx.restore();
      }
    } else if (o.kind === 'scout') {
      const { sx, sy } = tileScreen(o.px, o.py, 0);
      const st = (S.players.find(p => p.id === o.scout.fromId) || {}).style || 'traveler';
      const h = drawCharAt(st, o.scout.avatar, sx, sy + 12);
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✉️', sx + 10, sy - h);
    } else if (o.kind === 'avatar') {
      const p = o.person;
      const { sx, sy } = tileScreen(p.x, p.y, 0);
      const h = drawCharAt(p.style, p.avatar, sx, sy + 12, {
        moving: p.moving, phase: p.phase || 0, flip: (p.facing || 1) < 0, idle: p.idle || (ts / 1000)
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
  S.raf = requestAnimationFrame(drawScene);
}

function updateWalk(dt) {
  const a = S.anim;
  const dts = Math.min(0.05, Math.max(0, dt) / 1000);   // 프레임 튐 방지
  a.idle += dts;
  if (!S.path.length) { S.moving = false; return; }
  const px = S.pos.x, py = S.pos.y;
  let left = 3.4 * dts;                                  // 타일 한 칸을 끊김 없이 이어서 이동
  let moved = 0, guard = 0;
  while (left > 1e-6 && S.path.length && guard++ < 8) {
    const t = S.path[0];
    const tx = t.x + 0.5, ty = t.y + 0.5;
    const dx = tx - S.pos.x, dy = ty - S.pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= left || dist < 1e-4) {
      S.pos.x = tx; S.pos.y = ty;
      S.path.shift();
      moved += dist; left -= dist;
    } else {
      S.pos.x += (dx / dist) * left;
      S.pos.y += (dy / dist) * left;
      moved += left; left = 0;
    }
  }
  const mdx = S.pos.x - px, mdy = S.pos.y - py;
  if (moved > 1e-4) {
    S.moving = true;
    a.phase += moved * 5.2;                              // 걸은 거리 ↔ 발걸음 리듬
    const scrDx = mdx - mdy;                             // 화면 가로 방향(아이소메트릭)
    if (Math.abs(scrDx) > 1e-4) a.facing = scrDx < 0 ? -1 : 1;
    if (Math.abs(mdx) > Math.abs(mdy)) S.dir = mdx > 0 ? 'right' : 'left';
    else S.dir = mdy > 0 ? 'down' : 'up';
    a.dustAt += moved;                                    // 발밑 먼지
    if (a.dustAt > 0.42) {
      a.dustAt = 0;
      spawnDust(px + mdx * 0.15, py + mdy * 0.15, mdx, mdy, 1);
    }
  }
  if (!S.path.length) {
    S.moving = false;
    sendMove(true); // 도착 위치를 서버에 먼저 알리고 나서 수확 요청을 보낸다 (서버 거리 검증)
    runPending();
    return;
  }
  sendMove(false);
}

function updateRemotes(dt) {
  const dts = Math.min(0.05, Math.max(0, dt) / 1000);
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id) continue;
    let rm = S.remotes.get(pr.id);
    if (!rm) { rm = { x: pr.x, y: pr.y, phase: 0, facing: 1, moving: false }; S.remotes.set(pr.id, rm); }
    const dx = pr.x - rm.x, dy = pr.y - rm.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.02) {
      const step = Math.min(d, 6 * dts);
      rm.x += (dx / d) * step;
      rm.y += (dy / d) * step;
      rm.moving = true;
      rm.phase = (rm.phase || 0) + step * 3.2;
      const scrDx = dx - dy;
      if (Math.abs(scrDx) > 1e-4) rm.facing = scrDx < 0 ? -1 : 1;
    } else { rm.x = pr.x; rm.y = pr.y; rm.moving = false; }
  }
}

/* ---------- 발밑 먼지 (걷기 풍경) ---------- */
const DUST_COLORS = {
  g: ['rgba(232,226,196,', 'rgba(198,190,152,'],   // 풀밭
  f: ['rgba(240,232,190,', 'rgba(216,200,150,'],   // 꽃밭
  s: ['rgba(228,216,190,', 'rgba(188,172,140,'],   // 조약돌 길
  p: ['rgba(216,188,148,', 'rgba(172,140,102,'],   // 나무 다리
  d: ['rgba(228,202,152,', 'rgba(190,152,102,']    // 흙
};
function spawnDust(x, y, mdx, mdy, strength = 1) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= MAP_N || ty >= MAP_N) return;
  const t = T.tiles[idxOf(tx, ty)];
  const pal = DUST_COLORS[t];
  if (!pal) return;
  const n = strength > 0.8 ? (Math.random() < 0.45 ? 2 : 1) : 1;
  for (let i = 0; i < n; i++) {
    S.dust.push({
      x: x + (Math.random() - 0.5) * 0.22, y: y + (Math.random() - 0.5) * 0.22,
      vx: -mdx * 0.6 + (Math.random() - 0.5) * 0.55, vy: -mdy * 0.6 + (Math.random() - 0.5) * 0.55,
      life: 0.38 + Math.random() * 0.2, maxLife: 0.58,
      r: (1.5 + Math.random() * 1.5) * (0.75 + strength * 0.35),
      c0: pal[0], c1: pal[1]
    });
  }
  if (S.dust.length > 70) S.dust.splice(0, S.dust.length - 70);
}
function updateDust(dt) {
  const dts = Math.min(0.05, Math.max(0, dt) / 1000);
  for (let i = S.dust.length - 1; i >= 0; i--) {
    const p = S.dust[i];
    p.life -= dts;
    if (p.life <= 0) { S.dust.splice(i, 1); continue; }
    p.x += p.vx * dts; p.y += p.vy * dts;
    p.vx *= 0.9; p.vy *= 0.9;
  }
}
function drawDust() {
  for (const p of S.dust) {
    const { sx, sy } = tileScreen(p.x, p.y, 0);
    const k = Math.max(0, Math.min(1, p.life / p.maxLife));
    const r = p.r * (1.35 - k * 0.45);
    ctx.fillStyle = p.c0 + (k * 0.5).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(sx, sy + 9, r * 1.6, r * 0.85, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = p.c1 + (k * 0.32).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(sx + 1, sy + 8.4, r * 1.05, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function npcVisualPos(n) {
  const rp = S.npcRoam.get(n.id);
  return rp ? rp : { x: n.x + 0.5, y: n.y + 0.5 };
}

const bubbleEls = new Map();
function updateLabels(ts) {
  const rect = stageBox();
  if (!rect.width) return;
  const vw = rect.width / S.zoom, vh = rect.height / S.zoom;
  const left = S.cam.x - vw / 2;
  const top = S.cam.y - vh / 2;
  const sc = S.zoom;
  const offX = rect.left;
  const offY = rect.top;
  const toStage = (sx, sy) => [offX + (sx - left) * sc, offY + (sy - top) * sc];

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
    const [lx, ly] = toStage(sx, sy + 12 - 46);
    el.style.left = lx + 'px';
    el.style.top = ly + 'px';
    el.style.fontSize = Math.max(10, Math.round(11 * sc)) + 'px';
  }

  // 주민 NPC 이름 + 기분(호감도 구간) 표시
  //  — 전체 보기처럼 멀리서는 이름이 겹쳐 지저분해지므로 집 이름표만 남긴다
  const showNpcNames = sc >= 0.7;
  for (const n of S.npcs) {
    const id = 'npc:' + n.id;
    seen.add(id);
    let el = labelEls.get(id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'lbl npc';
      labelsEl.appendChild(el);
      labelEls.set(id, el);
    }
    if (!showNpcNames) { el.style.display = 'none'; continue; }
    const tier = n.tier || { emoji: '🙂', key: 'iut' };
    el.style.display = '';
    el.textContent = `${tier.emoji} ${n.name}`;
    el.className = 'lbl npc tier-' + tier.key;
    const rp = npcVisualPos(n);
    const { sx, sy } = tileScreen(rp.x, rp.y, 0);
    const [lx, ly] = toStage(sx, sy + 12 - 44);
    el.style.left = lx + 'px';
    el.style.top = ly + 'px';
    el.style.fontSize = Math.max(9, Math.round(10.5 * sc)) + 'px';
  }

  // 건물 이름표 (상점·마을회관·집·빈집) — 집은 어느 줌에서도 주인 이름이 보이게 한다
  const npcByHouse = new Map();
  for (const n of S.npcs) npcByHouse.set(n.houseId, n);
  for (const b of T.buildings) {
    const id = 'bldg:' + b.id;
    let text = '';
    let cls = 'lbl bldg';
    if (b.kind === 'shop') { text = '🛒 상점'; }
    else if (b.kind === 'townhall') { text = '🏛 마을회관'; }
    else if (!b.npcId) { text = '🏚 빈집'; cls += ' vacant'; }
    else { const n = npcByHouse.get(b.id); text = n ? `🏡 ${n.name}` : '🏡 집'; cls += ' house'; }
    if (!text) continue;
    seen.add(id);
    let el = labelEls.get(id);
    if (!el) {
      el = document.createElement('div');
      el.className = cls;
      labelsEl.appendChild(el);
      labelEls.set(id, el);
    }
    el.className = cls;
    el.textContent = text;
    const { sx, sy } = tileScreen(b.x, b.y, T.heights[idxOf(b.x, b.y)] || 0);
    const h = artHeight(b.sprite);
    const [lx, ly] = toStage(sx, sy + 13 - h - 2);
    el.style.left = lx + 'px';
    el.style.top = ly + 'px';
    el.style.fontSize = Math.max(9, Math.round(10 * sc)) + 'px';
  }

  for (const [id, el] of labelEls) {
    if (!seen.has(id)) { el.remove(); labelEls.delete(id); }
  }

  // 먼저 말을 걸어온 이웃의 말풍선 (클릭하면 그 이웃에게 걸어가 대화)
  const bubbleSeen = new Set();
  for (const [npcId, b] of S.npcBubbles) {
    const n = S.npcs.find(x => x.id === npcId);
    if (!n) continue;
    bubbleSeen.add(npcId);
    let el = bubbleEls.get(npcId);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      el.className = 'npc-bubble';
      labelsEl.appendChild(el);
      bubbleEls.set(npcId, el);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const cur = S.npcs.find(x => x.id === npcId);
        if (cur) tapNpc(cur);
      });
    }
    el.innerHTML = `<img src="/assets/${escapeHtml(n.sprite)}.png" alt=""><span>${escapeHtml(b.text)}</span>`;
    const rp = npcVisualPos(n);
    const { sx, sy } = tileScreen(rp.x, rp.y, 0);
    const [lx, ly] = toStage(sx, sy + 12 - 46);
    el.style.left = lx + 'px';
    el.style.top = ly + 'px';
    el.style.fontSize = Math.max(9.5, Math.round(10.5 * sc)) + 'px';
    el.style.maxWidth = Math.max(120, Math.round(190 * Math.min(1.6, Math.max(0.8, sc)))) + 'px';
  }
  for (const [id, el] of bubbleEls) {
    if (!bubbleSeen.has(id)) { el.remove(); bubbleEls.delete(id); }
  }
}

function scoutPosition(fromId) {
  const scouts = S.village?.scouts || [];
  const i = Math.max(0, scouts.findIndex(s => s.fromId === fromId));
  const spots = [
    { x: GH_CX + 2.0, y: GH_CY - 1.9 }, { x: GH_CX - 2.1, y: GH_CY - 0.1 },
    { x: GH_CX + 2.9, y: GH_CY + 1.9 }, { x: GH_CX - 1.1, y: GH_CY - 2.1 }
  ];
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
  return { room, nick, style: lobbyStyle, job: lobbyJob, avatar: { ...lobbyAvatar } };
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
  S.npcBubbles.clear();
  S.npcModal = null;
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
  if ($('#curWood')) $('#curWood').textContent = m.wood || 0;
  if ($('#curSeed')) $('#curSeed').textContent = m.seed || 0;
  if ($('#curStone')) $('#curStone').textContent = m.stone || 0;
  if ($('#myFriendCode')) $('#myFriendCode').textContent = me.friendCode || '—';
  if ($('#myMats')) $('#myMats').textContent = `🪵${m.wood || 0} · 🌸${m.seed || 0} · 🪨${m.stone || 0}` + (me.rare ? ` · 💠${me.rare}` : '');
  $('#chatLang').value = me.lang;
  $('#chatAuto').checked = !!me.autoTranslate;
  renderQuick();
  updateHarvest();
  updateScoutPanel();
  updateUndoState();
  updatePeopleCount();
  missionBadge();
  S.mailbox = me.mailbox || [];
  S.gifts = me.gifts || {};
  if (me.townhall) S.townhall = me.townhall;
  updateMailBadge();
  if ($('#mMission')?.classList.contains('open')) renderMission();
  if ($('#mGreenhouse')?.classList.contains('open')) renderGreenhouse();
  if ($('#mMailbox')?.classList.contains('open')) renderMailbox();
  if ($('#mTownhall')?.classList.contains('open')) renderTownhall();
  if ($('#mNpc')?.classList.contains('open')) { renderNpcHeader(S.npcModal?.npc); renderNpcGifts(); }
  if ($('#mShop')?.classList.contains('open') && shopTab === 'gift') renderShop('gift');
}

function handle(m) {
  switch (m.t) {
    case 'welcome':
      applyWelcome(m.welcome, m.presence);
      setConn(true);
      // ?visit=CODE 로 들어왔으면 입장 직후 그 친구 마을로 놀러 간다
      if (S.visitCode) { const code = S.visitCode; S.visitCode = null; clearVisitQuery(); send({ t: 'visit_code', code }); }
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
    case 'place': {
      const prevPlace = S.place;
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
      updateVisitBar();
      closeModal('#mTownhall');
      if (S.me && S.place !== S.me.id) {
        toast(`🚪 ${S.village?.ownerNick || '친구'}님의 마을에 놀러 왔어요! 주민에게 인사해 보세요.`, 'good');
      } else if (prevPlace && prevPlace !== S.place) {
        toast('🏠 내 마을로 돌아왔어요.', 'good');
      }
      break;
    }
    case 'village':
      if (m.village && m.village.ownerId === S.place) applyVillage(m.village);
      break;
    case 'terra': {
      if (m.ownerId !== S.place) break;
      for (const t of m.tiles) T.tiles[t.i] = t.t;
      if (m.heights) T.heights = m.heights.slice();
      if (S.village) S.village.water = m.water;
      S.terrainDirty = true;
      updateMapInfo();
      toast(`${m.by} 님이 ${opName(m.op)} 공사!`, 'good');
      break;
    }
    case 'mapmeta':
      if (m.ownerId !== S.place) break;
      if (m.nodes) T.nodes = Object.assign({}, m.nodes);
      if (m.decs) T.decs = m.decs.map(d => Array.isArray(d) ? { x: d[0], y: d[1], type: d[2] } : d);
      if (m.farm) T.farm = Object.assign({}, m.farm);
      S.terrainDirty = true;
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
      if (m.kind === 'farm' || m.kind === 'farmplant') {
        const z = T.heights[idxOf(m.x, m.y)] || 0;
        const { sx, sy } = tileScreen(m.x, m.y, z);
        const it = ghItemInfo(m.crop);
        if (m.kind === 'farm') {
          addFloat(sx, sy - 16, `${it.emoji}+${m.count} 🪙+${m.coins} 🌸+${m.seed}`, '#fff7d6');
          spawnDust(m.x + 0.5, m.y + 0.5, 0, -1, 1.0);
          S.farmPop = { idx: m.idx, at: performance.now() };
        } else {
          addFloat(sx, sy - 12, `🌱 ${it.name} 심기`, '#fff7d6');
          spawnDust(m.x + 0.5, m.y + 0.5, 0, -1, 0.5);
        }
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
    case 'missions':
      if (S.me && m.missions) { S.me.missions = m.missions; }
      missionBadge();
      if ($('#mMission')?.classList.contains('open')) renderMission();
      break;
    case 'garden':
      if (S.me && m.garden) { S.me.garden = m.garden; }
      updateHarvest();
      if ($('#mGreenhouse')?.classList.contains('open')) renderGreenhouse();
      break;
    case 'breed-result': {
      const rInfo = m.refunded ? (CROP_LIST.find(c => c.key === m.refunded) || (S.me?.garden?.breeds || []).find(b => b.key === m.refunded)) : null;
      ghBreedResult = {
        success: !!m.success, isNew: !!m.isNew, chance: m.chance,
        name: m.breed?.name || '', emoji: m.breed?.emoji || '',
        refundedName: rInfo ? rInfo.name : null
      };
      ghSlots = { a: null, b: null };
      ghActiveSlot = 'a';
      if ($('#mGreenhouse')?.classList.contains('open')) renderGreenhouse();
      break;
    }
    case 'craft-result':
      ghCraftMsg = m.gift ? { id: m.gift.id, name: m.gift.name, emoji: m.gift.emoji, sprite: m.gift.sprite } : null;
      if ($('#mGreenhouse')?.classList.contains('open')) renderGreenhouse();
      break;
    case 'farm':
      if (m.ownerId !== S.place) break;
      T.farm = Object.assign({}, m.farm || {});
      break;
    case 'npc-dialogue':
      onNpcDialogue(m);
      break;
    case 'npc-gift':
      onNpcGift(m);
      break;
    case 'npc-proactive': {
      S.npcBubbles.set(m.npcId, { text: m.line, until: performance.now() + 9000 });
      // 말풍선이 가려지지 않게 그 이웃 쪽으로 카메라를 부드럽게 옮겨 준다 (가까울 때만)
      const pn = S.npcs.find(x => x.id === m.npcId);
      if (pn) {
        const rp = npcVisualPos(pn);
        const { sx, sy } = tileScreen(rp.x, rp.y, 0);
        if (Math.hypot(sx - S.cam.x, sy - S.cam.y) < 320) { S.cam.x = sx; S.cam.y = sy; clampCamera(); }
      }
      break;
    }
    case 'mailbox':
      S.mailbox = m.mailbox || [];
      updateMailBadge();
      if ($('#mMailbox')?.classList.contains('open')) renderMailbox();
      break;
    case 'townhall':
      S.townhall = m.townhall;
      if ($('#mTownhall')?.classList.contains('open')) renderTownhall();
      break;
    case 'npc-moved-out':
      S.npcRoam.delete(m.npcId);
      S.npcBubbles.delete(m.npcId);
      break;
    case 'npc-moved-in':
      toast(`🏡 새 이웃 ${m.npc?.name || ''}이(가) 이사 왔어요!`, 'good');
      break;
    case 'npc-party':
      S.partyUntil = performance.now() + 2600;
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
        <div class="fv">${escapeHtml(p.job || '마을 친구')} · ${on ? '접속 중' : '오프라인'} · ${escapeHtml(p.presetName || '')}</div>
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
  const fill = $('#waterFill');
  if (fill) {
    const water = Math.round((v.water || 0) * 100);
    fill.style.width = clamp(water, 0, 100) + '%';
  }
  const num = $('#mapWaterNum');
  if (num) num.textContent = `${Math.round((v.water || 0) * MAP_TILES)}/${MAP_TILES}`;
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
  const plots = me.garden?.plots || [];
  const ready = plots.filter(p => p && p.ready).length;
  const btn = $('#btnHarvest');
  const lab = $('#harvestTxt');
  if (!btn) return;
  btn.disabled = S.place !== me.id;
  if (lab) lab.textContent = ready ? `수확 ${ready}` : '온실';
  btn.title = '🌿 온실 안으로 들어가 씨앗을 심고 작물을 수확해요';
  btn.classList.toggle('ready', ready > 0);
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
  return clamp(fitZoomForView(), 0.3, 1.0);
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
  if (S.place !== S.me.id) { toast('내 마을 온실에서만 가꿀 수 있어요.', 'bad'); return; }
  walkToTarget(GH_TILES, greenhouseStands(), () => openGreenhouse());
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
    const gy = sy + 13;
    if (px < sx - 26 || px > sx + 26 || py < gy - 62 || py > gy + 14) continue;
    const key = hash2(d.x, d.y, 91) > 0.5 ? 'tree_apple' : 'tree_oak';
    if (!artContains(key, sx, gy - 1, px, py)) continue;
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
  updateBuildPill();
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

  // 2) 화면 속 오브젝트 탭 — 주민 NPC · 나무 · 자재 노드 · 건물(상점·마을회관·집)을
  //    깊이(x+y)가 큰(화면 앞쪽) 것부터 판정해 겹쳐 있어도 앞의 것을 탭한 셈이 된다.
  if (tapObjectAt(x, y)) return;

  // 3) 온실 수확 (픽셀 알파 판정 — 지붕/몸통을 탭해도 인식) → 온실 앞까지 걸어간 뒤 수확
  const tapTile = pickTile(x, y);
  const onGhTile = !!(tapTile && GH_TILES.some(([gx, gy]) => tapTile.x === gx && tapTile.y === gy));
  const inFrontOfGh = !!(tapTile && (tapTile.x + tapTile.y) >= GH_CX + GH_CY - 0.01);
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

/* ---------- 주민 NPC · 건물 탭 판정 ---------- */
function npcHitAt(px, py) {
  let best = null;
  for (const n of S.npcs) {
    const rp = npcVisualPos(n);
    const { sx, sy } = tileScreen(rp.x, rp.y, 0);
    if (px < sx - 20 || px > sx + 20 || py < sy - 44 || py > sy + 15) continue;
    const d = Math.hypot(px - sx, py - (sy - 14));
    if (!best || d < best.dist) best = { npc: n, dist: d };
  }
  return best;
}
/* 건물 스프라이트 알파 판정 — 사각형 모서리의 투명한 부분은 탭이 통과한다 */
const ART_HIT = new Map();
function artContains(key, sx, gy, px, py) {
  const a = ART[key];
  if (!a || !a.ready) return false;
  let rec = ART_HIT.get(key);
  if (!rec) {
    const c = document.createElement('canvas');
    c.width = 120; c.height = Math.max(1, Math.round(120 * a.img.height / a.img.width));
    const g = c.getContext('2d');
    g.drawImage(a.img, 0, 0, c.width, c.height);
    rec = { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data };
    ART_HIT.set(key, rec);
  }
  const w = artW(key), h = artHeight(key);
  const gx = Math.round((px - (sx - w / 2)) / w * rec.w);
  const gy2 = Math.round((py - (gy - h)) / h * rec.h);
  if (gx < 0 || gy2 < 0 || gx >= rec.w || gy2 >= rec.h) return false;
  return rec.data[(gy2 * rec.w + gx) * 4 + 3] > 24;
}
function buildingHitAt(px, py) {
  let best = null;
  for (const b of T.buildings) {
    const z = T.heights[idxOf(b.x, b.y)] || 0;
    const { sx, sy } = tileScreen(b.x, b.y, z);
    const gy = sy + 13;
    const w = artW(b.sprite), h = artHeight(b.sprite);
    if (px < sx - w * 0.46 || px > sx + w * 0.46) continue;
    if (py < gy - h + 6 || py > gy + 24) continue;
    if (!artContains(b.sprite, sx, gy, px, py)) continue;
    const depth = b.x + b.y;
    if (!best || depth > best.depth) best = { b, depth };
  }
  return best;
}
function tapObjectAt(x, y) {
  // 1) 주민 NPC (작은 스프라이트·문 앞) 우선
  const nh = npcHitAt(x, y);
  if (nh) { tapNpc(nh.npc); return true; }
  // 2) 자재 노드 (정확한 원 — 반짝이는 통나무·돌·꽃씨)
  const preciseNode = nodeHitAt(x, y, 22);
  if (preciseNode) { tapNode(preciseNode.idx); return true; }
  // 3) 나무 vs 건물: 깊이(x+y)가 큰(화면 앞쪽) 쪽. 건물은 알파 판정으로 투명한 모서리를 통과시킨다
  const tree = treeHitAt(x, y);
  const bh = buildingHitAt(x, y);
  const fh = farmHitAt(x, y);
  const list = [];
  if (tree) list.push({ k: 'tree', d: tree.depth, pri: 4, idx: tree.idx });
  if (fh) list.push({ k: 'farm', d: fh.depth, pri: 5, idx: fh.idx });
  if (bh) list.push({ k: 'bldg', d: bh.depth, pri: 1, b: bh.b });
  if (list.length) {
    list.sort((a, b) => (b.d - a.d) || (b.pri - a.pri));
    const c = list[0];
    if (c.k === 'tree') tapTree(c.idx);
    else if (c.k === 'farm') tapFarm(c.idx);
    else tapBuilding(c.b);
    return true;
  }
  // 4) 자재 노드 (넓은 원 — 손가락 터치 여유)
  const looseNode = nodeHitAt(x, y, 30);
  if (looseNode) { tapNode(looseNode.idx); return true; }
  // 5) 빈 밭 타일을 직접 탭한 경우 → 밭 씨앗 심기
  const tt = pickTile(x, y);
  if (tt && T.tiles[idxOf(tt.x, tt.y)] === 'd' && !(T.farm || {})[idxOf(tt.x, tt.y)]) { tapFarm(idxOf(tt.x, tt.y)); return true; }
  return false;
}
/** 야외 밭 작물 판정 — 다 자란 작물은 스프라이트의 실제 픽셀(알파) 안쪽 + 가까운 순,
 *  자라는 중인 작물은 그려지는 크기(새싹/0.74배)에 맞춘 작은 영역만 집는다.
 *  이소메트릭 밭은 이웃 타일과 17px 간격이라 넓게 잡으면 옆 칸(빈 밭·다른 작물)을 잘못 집는다. */
function farmHitAt(px, py) {
  let best = null;
  for (const k of Object.keys(T.farm || {})) {
    const idx = Number(k), f = T.farm[k];
    if (!f || !f.crop) continue;
    const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
    const z = T.heights[idx] || 0;
    const { sx, sy } = tileScreen(x, y, z);
    const gy = sy + 10;
    const leftMs = (f.readyAt || 0) - serverNow();
    const ripe = leftMs <= 0;
    let dist;
    if (ripe) {
      if (px < sx - 20 || px > sx + 20 || py < gy - 40 || py > gy + 8) continue;
      const key = 'crop_' + f.crop;
      if (artReady(key) && !artContains(key, sx, gy, px, py)) continue;
      dist = Math.hypot(px - sx, py - (gy - 14));
    } else {
      const total = Math.max(1, f.growMs || 1);
      const prog = Math.max(0.05, Math.min(0.95, 1 - leftMs / total));
      const key = prog < 0.5 ? 'crop_sprout' : ('crop_' + f.crop);
      if (Math.abs(px - sx) > 11 || py < gy - 22 || py > gy + 5) continue;
      if (artReady(key) && prog >= 0.5 && !artContains(key, sx, gy, px, py)) continue;
      dist = Math.hypot(px - sx, py - (gy - 8));
    }
    const depth = x + y;
    if (!best || dist < best.dist - 1.5 || (Math.abs(dist - best.dist) <= 1.5 && depth > best.depth)) best = { idx, depth, dist };
  }
  return best;
}

function tapFarm(idx) {
  if (!S.me) return;
  if (S.place !== S.me.id) { toast('남의 마을 밭은 수확할 수 없어요. 내 마을 밭에서 해 보세요.', 'bad'); return; }
  const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
  const f = (T.farm || {})[idx];
  if (!f || !f.crop) {
    walkToTarget([[x, y]], standTilesAround(x, y), () => openFarmPick(idx));
    return;
  }
  const left = (f.readyAt || 0) - serverNow();
  if (left > 0) {
    const sec = Math.ceil(left / 1000);
    toast(`아직 자라는 중이에요 · ${sec}초 뒤 수확할 수 있어요`, 'bad');
    const z = T.heights[idx] || 0;
    const { sx, sy } = tileScreen(x, y, z);
    addFloat(sx, sy - 24, `⏳ ${sec}초`, '#ffe9a8');
    return;
  }
  walkToTarget([[x, y]], standTilesAround(x, y), () => send({ t: 'farm_harvest', idx }));
}

/* 빈 밭에 씨앗 심기 모달 */
function renderFarmPick() {
  const grid = $('#farmPickGrid');
  if (!grid) return;
  const me = S.me;
  grid.innerHTML = '';
  for (const c of CROP_LIST) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'farm-seed';
    const lackSeed = (me?.mats?.seed || 0) < c.seed;
    const lackCoin = (me?.coins || 0) < c.coins;
    b.disabled = lackSeed || lackCoin;
    b.dataset.crop = c.key;
    b.innerHTML = `<span class="fs-em">${c.emoji}</span><b>${c.name}</b><small>🌸${c.seed} · 🪙${c.coins}</small><small>⏱ ${c.grow}</small>`;
    b.onclick = () => {
      if (farmPickIdx < 0) return;
      send({ t: 'farm_plant', idx: farmPickIdx, crop: c.key });
      closeModal('#mFarmPick');
    };
    grid.appendChild(b);
  }
}
function openFarmPick(idx) {
  farmPickIdx = idx;
  renderFarmPick();
  openModal('#mFarmPick');
}

function tapNpc(n) {
  if (!S.me) return;
  const rp = npcVisualPos(n);
  walkNear(Math.floor(rp.x), Math.floor(rp.y), () => send({ t: 'npc_talk', npcId: n.id }));
}
function tapBuilding(b) {
  if (!S.me) return;
  if (b.kind === 'shop') {
    if (S.place !== S.me.id) { toast('상점은 내 마을에서 이용할 수 있어요.', 'bad'); return; }
    walkNear(b.door.x, b.door.y, () => openShopModal('gift'));
    return;
  }
  if (b.kind === 'townhall') {
    if (S.place !== S.me.id) { toast('마을회관은 내 마을에서 이용할 수 있어요.', 'bad'); return; }
    walkNear(b.door.x, b.door.y, () => openTownHall());
    return;
  }
  if (b.kind === 'house') {
    const n = S.npcs.find(x => x.houseId === b.id);
    if (!b.npcId || !n) toast('🏚 빈집 · 새 이웃 대기 중이에요. 다음 날 새 이웃이 이사 와요!', '');
    else toast(`🏡 ${n.name}(${n.species})의 집이에요. 문 앞의 이웃에게 말을 걸어 보세요!`, '');
  }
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

/* ---------- UI 색감(밝기·톤) 4종 ---------- */
const UI_THEMES = {
  warm: '따뜻한 나무',
  bright: '화사한 아침',
  sage: '눈 편한 숲',
  dark: '아늑한 밤나무'
};
function setUiTheme(name, announce) {
  S.uiTheme = UI_THEMES[name] ? name : 'warm';
  document.body.dataset.uiTheme = S.uiTheme;
  try { localStorage.setItem(STORAGE.uiTheme, S.uiTheme); } catch (e) { /* 저장 금지 모드 */ }
  $$('#uiThemeGrid .ui-theme-card').forEach(b => b.classList.toggle('on', b.dataset.uiTheme === S.uiTheme));
  if (announce) toast(`🎨 UI 색감 · ${UI_THEMES[S.uiTheme]}`, 'good');
}

/* 모달 닫기(✕) 를 헤더 안에 도킹 — 어떤 화면 크기에서도 프레임 밖으로 튀어나오지 않게 */
function dockCloseButtons() {
  $$('.modal-card').forEach(card => {
    const x = card.querySelector(':scope > .x');
    const head = card.querySelector(':scope > .mhead');
    if (x && head) head.appendChild(x);
  });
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
  land: { name: '매립', icon: '🪨', coins: 180, matName: '돌', matN: 50 },
  farm: { name: '밭', icon: '🌾', coins: 80, matName: '꽃씨', matN: 20 }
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
      if (S.tool === key) { clearBuildTool(); return; }
      S.tool = key;
      S.blockSel = null;
      $('#btnApply').hidden = true;
      $('#tbHint').textContent = `${op.name}: 지형을 탭해 블록 선택`;
      $$('#toolWrap .tool').forEach(el => el.classList.toggle('on', el.dataset.op === S.tool));
      showBuildPill(key);
      // 도구를 고르면 공사 창을 접어 지도를 가리지 않게 한다
      S.panel = null;
      applyPanel();
    });
    wrap.appendChild(b);
  }
}

/** 공사 도구 해제 — 3×3 선택 하이라이트까지 함께 지운다 */
function clearBuildTool() {
  S.tool = null;
  S.blockSel = null;
  $$('#toolWrap .tool').forEach(el => el.classList.remove('on'));
  const ap = $('#btnApply'); if (ap) ap.hidden = true;
  const hint = $('#tbHint'); if (hint) hint.textContent = '지형을 탭해 블록을 고르세요.';
  hideBuildPill();
}

function showBuildPill(key) {
  const op = OPS_LOCAL[key];
  const pill = $('#buildPill');
  if (!pill || !op) return;
  pill.classList.remove('hidden');
  updateBuildPill();
}

function updateBuildPill() {
  const pill = $('#buildPill');
  if (!pill) return;
  if (!S.tool) { pill.classList.add('hidden'); return; }
  const op = OPS_LOCAL[S.tool] || {};
  const txt = S.blockSel
    ? `${op.icon} ${op.name} · 블록 (${S.blockSel.bx}, ${S.blockSel.by})`
    : `${op.icon} ${op.name} 선택 중`;
  $('#buildPillText').textContent = txt;
  const hint = $('#buildPillHint');
  if (hint) hint.textContent = S.blockSel ? `🪙${op.coins} · ${op.matName} ${op.matN}` : '지형을 탭하세요';
  const ap = $('#buildPillApply');
  if (ap) ap.classList.toggle('hidden', !S.blockSel);
}

function hideBuildPill() {
  const pill = $('#buildPill');
  if (pill) pill.classList.add('hidden');
}

function applyTerra() {
  if (!S.tool || !S.blockSel) { toast('공사할 블록과 종류를 먼저 골라 주세요.', 'bad'); return; }
  if (S.place !== S.me.id) { toast('내 마을에서만 공사할 수 있어요.', 'bad'); return; }
  send({ t: 'terra', op: S.tool, bx: S.blockSel.bx, by: S.blockSel.by });
  clearBuildTool();
}

/* ---------- 모달 공통 ---------- */
function openModal(id) { $(id).classList.add('open'); }
function closeModal(id) { $(id).classList.remove('open'); }
$$('.modal').forEach(m => {
  m.addEventListener('click', e => {
    if (e.target === m || e.target.hasAttribute('data-close')) m.classList.remove('open');
  });
});

/* ---------- 랜덤 직업 · 미션/출석 · 온실 화단 ---------- */
const JOBS = ['정원사', '꽃지기', '나무꾼', '연금술사', '탐험가', '온실 관리인', '새싹 돌보미', '별빛 채집가', '씨앗 상인', '허브 요리사', '물길지기', '바람 손님'];
const CROP_LIST = [
  { key: 'basil', name: '바질', emoji: '🌿', seed: 2, coins: 60, grow: '1분' },
  { key: 'strawberry', name: '딸기', emoji: '🍓', seed: 3, coins: 90, grow: '2분 30초' },
  { key: 'lavender', name: '라벤더', emoji: '💜', seed: 4, coins: 140, grow: '4분' },
  { key: 'goldapple', name: '황금사과묘목', emoji: '🍏', seed: 6, coins: 260, grow: '6분' }
];

let missionTab = 'daily';
let ghTab = 'beds';
let ghSeedPick = -1;
let ghSlots = { a: null, b: null };
let ghActiveSlot = 'a';
let ghBreedResult = null;
let ghCraftMsg = null;
let ghCollSel = null;
let farmPickIdx = -1;
const CRAFT_GIFT_LIST = [
  { id: 'dewberry_jam', name: '이슬딸기 잼', emoji: '🍓', sprite: 'gh_gift_jam' },
  { id: 'moontea', name: '달빛 라벤더 차', emoji: '🍵', sprite: 'gh_gift_moontea' },
  { id: 'goldberry_tart', name: '황금딸기 타르트', emoji: '🥧', sprite: 'gh_gift_tart' },
  { id: 'rainbow_wreath', name: '무지개 왕관 화환', emoji: '🌈', sprite: 'gh_gift_wreath' }
];

function missionBadge() {
  const m = S.me?.missions;
  const dot = $('#missionDot');
  const btn = $('#btnMission');
  if (!dot) return;
  const any = !!m && (
    (m.daily?.items || []).some(i => i.claimable) ||
    (m.weekly?.items || []).some(i => i.claimable) ||
    !!m.attend?.claimable
  );
  dot.classList.toggle('hidden', !any);
  if (btn) btn.classList.toggle('ready', any);
}

const REWARD_ICON = {
  coins: '/assets/ui_coin.png', gems: '/assets/ui_gem.png', wood: '/assets/ui_wood.png',
  seed: '/assets/ui_seed.png', stone: '/assets/ui_stone.png'
};
const MISSION_BADGE = {
  harvest: '/assets/ui_badge_greenhouse.png', gather: '/assets/ui_badge_axe.png',
  terra: '/assets/ui_badge_shovel.png', social: '/assets/ui_badge_chat.png',
  harvest15: '/assets/ui_greenhouse.png', terra5: '/assets/ui_badge_shovel.png',
  dispatch3: '/assets/ui_mail.png', visit2: '/assets/ui_people.png', plant3: '/assets/ui_seed.png'
};
const ATTEND_ICONS = ['/assets/ui_coin.png', '/assets/ui_gem.png', '/assets/ui_seed.png', '/assets/ui_water.png'];
function rewardChips(reward) {
  const chips = [];
  if (!reward) return chips;
  if (reward.coins) chips.push({ icon: REWARD_ICON.coins, n: reward.coins });
  if (reward.gems) chips.push({ icon: REWARD_ICON.gems, n: reward.gems });
  for (const [k, v] of Object.entries(reward.mats || {})) if (v) chips.push({ icon: REWARD_ICON[k] || REWARD_ICON.seed, n: v });
  return chips;
}
function rewardChipsHtml(reward, plus) {
  return rewardChips(reward).map(c => `<span class="rw-chip"><img class="ui-ic sm" src="${c.icon}" alt="">${plus ? '+' : ''}${c.n}</span>`).join('');
}

function missionProgressRow(it, kind) {
  const row = document.createElement('div');
  row.className = 'mission-row' + (it.claimed ? ' done' : '') + (it.claimable ? ' ready' : '');
  const pct = Math.round((it.progress / Math.max(1, it.goal)) * 100);
  const badge = MISSION_BADGE[it.id] || '/assets/ui_mission.png';
  row.innerHTML = `<span class="mi-badge"><img src="${badge}" alt=""></span>
    <span class="mtxt">
      <span class="mtitle"><b>${escapeHtml(it.label)}</b></span>
      <span class="mbar-row"><span class="mini-bar"><i style="width:${pct}%"></i></span><span class="mprog">${it.progress} / ${it.goal}</span></span>
    </span>
    <span class="mreward">${rewardChipsHtml(it.reward, true)}</span>`;
  const b = document.createElement('button');
  b.className = 'btn small ' + (it.claimable ? 'green' : 'ghost');
  b.textContent = it.claimed ? '완료 ✓' : it.claimable ? '받기' : '진행 중';
  b.disabled = !it.claimable;
  b.dataset.mid = it.id;
  b.onclick = () => send({ t: 'claim', kind, id: it.id });
  row.appendChild(b);
  return row;
}

function renderAttend(body, att) {
  const [y, mo] = String(att.month || '').split('-');
  const head = document.createElement('div');
  head.className = 'attend-head';
  head.innerHTML = `<b>${y}년 ${Number(mo)}월 출석판</b><span class="ah-count">${att.count} / ${att.total}일</span>`;
  body.appendChild(head);

  const grid = document.createElement('div');
  grid.className = 'attend-grid';
  for (const d of att.days) {
    const cell = document.createElement('div');
    const isToday = !d.stamped && d.day === att.count + 1 && att.claimable;
    cell.className = 'attend-cell' + (d.stamped ? ' on' : '') + (d.special ? ' special' : '') + (isToday ? ' next' : '');
    cell.title = `${d.day}일차 · ${d.rewardText}`;
    cell.dataset.day = String(d.day);
    const icon = d.special ? '/assets/ui_chest.png' : ATTEND_ICONS[(d.day - 1) % 4];
    const chips = rewardChips(d.reward).map(c => `<span class="rw-chip"><img class="ui-ic sm" src="${c.icon}" alt="">${c.n}</span>`).join('');
    cell.innerHTML = `<span class="ad">${d.day}일차</span>
      ${isToday ? '<span class="atoday">오늘</span>' : ''}
      <img class="aicon" src="${icon}" alt="">
      <span class="achips">${chips}</span>
      ${d.stamped ? '<img class="astamp" src="/assets/ui_stamp.png" alt="출석 완료">' : ''}`;
    grid.appendChild(cell);
  }
  body.appendChild(grid);

  const btn = document.createElement('button');
  btn.className = 'btn big green block';
  btn.id = 'attendBtn';
  btn.disabled = !att.claimable;
  btn.textContent = att.complete ? '이번 달 20일 완주! 🎉'
    : att.checkedToday ? '오늘 출석 완료 ✓' : '🌱 오늘 출석 체크 (+보상)';
  btn.onclick = () => send({ t: 'checkin' });
  body.appendChild(btn);
}

function renderMission() {
  const body = $('#missionBody');
  if (!body) return;
  const m = S.me?.missions;
  $$('#missionTabs .tab').forEach(t => t.classList.toggle('on', t.dataset.mtab === missionTab));
  // 출석판(5×4)은 조금 넓은 카드로 — 그 밖의 탭은 콤팩트 카드
  $('#mMission')?.classList.toggle('attend', missionTab === 'attend');
  body.innerHTML = '';
  if (!m) {
    body.innerHTML = '<p class="muted">미션 정보를 불러오는 중이에요…</p>';
    return;
  }
  if (missionTab === 'attend') {
    renderAttend(body, m.attend);
    missionBadge();
    return;
  }
  const sec = missionTab === 'weekly' ? m.weekly : m.daily;
  const list = document.createElement('div');
  list.className = 'mission-list';
  for (const it of sec.items) list.appendChild(missionProgressRow(it, missionTab));
  body.appendChild(list);
  missionBadge();
}

function openMission(tab) {
  if (tab) missionTab = tab;
  renderMission();
  openModal('#mMission');
  missionBadge();
}

/* ---------- 온실 안 (① 화단 · ② 교배소 · ③ 선물 제작 · 도감) ---------- */
function ghItemInfo(key) {
  const g = S.me?.garden;
  const b = (g?.breeds || []).find(x => x.key === key);
  if (b) return { key, name: b.name, emoji: b.emoji, sprite: b.sprite, rarity: b.rarity };
  const c = CROP_LIST.find(x => x.key === key);
  if (c) return { key, name: c.name, emoji: c.emoji, sprite: null, rarity: null };
  return { key, name: key, emoji: '🌱', sprite: null, rarity: null };
}
function ghIconHtml(key, cls = '') {
  const it = ghItemInfo(key);
  if (it.sprite) return `<img class="gh-ic ${cls}" src="/assets/${it.sprite}.png" alt="${escapeHtml(it.name)}">`;
  return `<span class="gh-em ${cls}">${it.emoji}</span>`;
}
function ghBagText(g) {
  const c = g.crops || {};
  const base = CROP_LIST.map(x => `${x.emoji}${c[x.key] || 0}`).join(' ');
  const rareFound = (g.discovered || []).length;
  return base + (rareFound ? ` · 희귀 ${rareFound}종` : '');
}
function ghRecipeMatches(b, a, bb) {
  if (!a || !bb) return false;
  const r = b.recipe || [];
  return (r[0] === a && r[1] === bb) || (r[0] === bb && r[1] === a);
}

function renderGhFoot(g) {
  const el = $('#ghFoot');
  if (!el) return;
  if (ghTab === 'beds') el.innerHTML = `🧺 보유 작물 ${ghBagText(g)} · 💧 물 2회 주면 수확 2배`;
  else if (ghTab === 'breed') el.textContent = (g.firstBreed ? '✨ 첫 교배는 100% 성공! ' : '') + '🍃 실패해도 재료 B 1개는 돌려받아요';
  else el.textContent = "🎁 만든 선물은 주민 대화의 '🎁 선물 주기'에서 호감도 +18~25!";
}

function setGhTab(tab) {
  ghTab = ['beds', 'breed', 'craft'].includes(tab) ? tab : 'beds';
  ghSeedPick = -1;
  renderGreenhouse();
}

function openGreenhouse(tab) {
  if (!S.me) return;
  if (S.place !== S.me.id) { toast('내 마을 온실에서만 가꿀 수 있어요.', 'bad'); return; }
  ghTab = ['beds', 'breed', 'craft'].includes(tab) ? tab : 'beds';
  ghSeedPick = -1;
  ghSlots = { a: null, b: null };
  ghActiveSlot = 'a';
  ghBreedResult = null;
  ghCraftMsg = null;
  ghCollSel = null;
  renderGreenhouse();
  openModal('#mGreenhouse');
  send({ t: 'garden' });
}

function renderGreenhouse() {
  const g = S.me?.garden;
  if (!g) return;
  $$('#ghTabs .tab').forEach(t => t.classList.toggle('on', t.dataset.ghtab === ghTab));
  $$('#ghFlow .ghf-step').forEach(t => t.classList.toggle('on', t.dataset.ghtab === ghTab));
  $('#ghPaneBeds')?.classList.toggle('hidden', ghTab !== 'beds');
  $('#ghPaneBreed')?.classList.toggle('hidden', ghTab !== 'breed');
  $('#ghPaneCraft')?.classList.toggle('hidden', ghTab !== 'craft');
  renderGhFoot(g);
  if (ghTab === 'beds') renderGhBeds(g);
  else if (ghTab === 'breed') renderGhBreed(g);
  else renderGhCraft(g);
}

/* ① 화단 — 빈 화분을 누르면 바로 씨앗 고르기 화면이 열린다 */
function renderGhBeds(g) {
  const wrap = $('#ghPlots'), pick = $('#ghSeedPick');
  if (!wrap || !pick) return;
  const choosing = ghSeedPick >= 0;
  wrap.classList.toggle('hidden', choosing);
  pick.classList.toggle('hidden', !choosing);
  if (choosing) { renderGhSeedPick(g); return; }
  const plots = g.plots || [];
  wrap.innerHTML = '';
  for (let i = 0; i < 6; i++) {
    const pl = plots[i];
    const card = document.createElement('div');
    const has = !!(pl && pl.crop);
    card.className = 'gh-plot' + (!has ? ' empty' : pl.ready ? ' ready' : ' growing');
    card.dataset.plot = i;
    if (!has) {
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      card.innerHTML = `<div class="gh-emoji">🪴</div><b>빈 화분 ${i + 1}</b><small>탭해서 씨앗 심기</small><span class="btn small green gh-act">🌱 심기</span>`;
      card.onclick = () => { ghSeedPick = i; renderGreenhouse(); };
    } else {
      const pct = Math.round((pl.progress || 0) * 100);
      const bonus = (pl.waters || 0) >= (pl.maxWaters || 2);
      card.innerHTML = `<div class="gh-emoji">${pl.emoji}</div><b>${escapeHtml(pl.name)}</b>
        <span class="mini-bar"><i style="width:${pct}%"></i></span>
        <small class="gh-stat">${pl.ready ? '다 자랐어요!' : `${Math.max(1, Math.ceil(pl.leftMs / 1000))}초`} · <span class="gh-water">💧${pl.waters}/${pl.maxWaters}</span>${bonus ? ' · ×2' : ''}</small>`;
      if (pl.ready) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn small green gh-act'; b.textContent = `🌾 수확${bonus ? ' ×2' : ''}`;
        b.onclick = (ev) => { ev.stopPropagation(); send({ t: 'crop', plot: i }); };
        card.appendChild(b);
      } else {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn small gh-act'; b.textContent = '💧 물 주기';
        b.disabled = pl.waters >= pl.maxWaters;
        b.onclick = (ev) => { ev.stopPropagation(); send({ t: 'tend', plot: i }); };
        card.appendChild(b);
      }
    }
    wrap.appendChild(card);
  }
}

function renderGhSeedPick(g) {
  const box = $('#ghSeedPick');
  if (!box) return;
  const me = S.me;
  box.innerHTML = `<div class="gsp-head"><b>🪴 화분 ${ghSeedPick + 1}에 심을 씨앗</b><button type="button" class="btn small ghost" id="ghSeedCancel">← 화단으로</button></div><div class="gsp-grid" id="ghSeedGrid"></div>`;
  const grid = $('#ghSeedGrid');
  for (const c of CROP_LIST) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gsp-seed';
    const lackSeed = (me.mats?.seed || 0) < c.seed;
    const lackCoin = me.coins < c.coins;
    b.disabled = lackSeed || lackCoin;
    b.dataset.crop = c.key;
    b.innerHTML = `<span class="gsp-em">${c.emoji}</span><b>${c.name}</b><small>🌸${c.seed} · 🪙${c.coins}</small><small class="gsp-grow">⏱ ${c.grow}</small>${b.disabled ? `<i class="gsp-lack">${lackSeed ? '꽃씨 부족' : '코인 부족'}</i>` : ''}`;
    b.onclick = () => { send({ t: 'plant', plot: ghSeedPick, crop: c.key }); ghSeedPick = -1; renderGreenhouse(); };
    grid.appendChild(b);
  }
  const cancel = $('#ghSeedCancel');
  if (cancel) cancel.onclick = () => { ghSeedPick = -1; renderGreenhouse(); };
}

/* ② 교배소 — Slot A + Slot B 사이 라이브 미리보기 · 큰 [✨ 교배 시작] */
function renderGhBreed(g) {
  const pane = $('#ghPaneBreed');
  if (!pane) return;
  const crops = g.crops || {};
  const a = ghSlots.a, bb = ghSlots.b;
  const breed = (g.breeds || []).find(x => ghRecipeMatches(x, a, bb)) || null;
  const enough = !!breed && (crops[a] || 0) >= (a === bb ? 2 : 1) && (a === bb || (crops[bb] || 0) >= 1);
  pane.innerHTML = `
    <div class="gh-breed-top">
      <div class="gh-slot-wrap" id="ghSlotA"></div>
      <div class="gh-preview" id="ghPreview"></div>
      <div class="gh-slot-wrap" id="ghSlotB"></div>
    </div>
    <div class="gh-pick">
      <div class="gh-pick-lab">재료 고르기 <b>→ ${ghActiveSlot === 'a' ? '재료 A' : '재료 B'}에 넣기</b></div>
      <div class="gh-pick-row" id="ghPickRow"></div>
    </div>
    <div class="gh-breed-foot">
      <span class="gh-breed-msg" id="ghBreedMsg"></span>
      <button type="button" class="btn green gh-breed-btn" id="ghBreedBtn" ${enough ? '' : 'disabled'}>✨ 교배 시작</button>
    </div>`;
  for (const slot of ['a', 'b']) {
    const el = document.createElement('div');
    const key = ghSlots[slot];
    const info = key ? ghItemInfo(key) : null;
    el.className = 'gh-slot' + (ghActiveSlot === slot ? ' active' : '') + (info ? ' filled' : ' empty');
    el.dataset.slot = slot;
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.innerHTML = `<span class="gs-lab">${slot === 'a' ? '재료 A' : '재료 B'}</span>
      <span class="gs-body">${info ? ghIconHtml(key, 'big') : '<span class="gs-q">?</span>'}</span>
      <b class="gs-name">${info ? escapeHtml(info.name) : '비어 있어요'}</b>
      <small>${info ? `보유 ×${crops[key] || 0}` : '눌러서 고르기'}</small>`;
    if (info) {
      const cl = document.createElement('button');
      cl.type = 'button'; cl.className = 'gs-clear'; cl.textContent = '✕'; cl.title = '비우기';
      cl.onclick = (ev) => { ev.stopPropagation(); ghSlots[slot] = null; ghActiveSlot = slot; ghBreedResult = null; renderGhBreed(S.me.garden); };
      el.appendChild(cl);
    }
    el.onclick = () => { ghActiveSlot = slot; renderGhBreed(g); };
    $(slot === 'a' ? '#ghSlotA' : '#ghSlotB').appendChild(el);
  }
  const pv = $('#ghPreview');
  if (!a || !bb) {
    pv.className = 'gh-preview empty';
    pv.innerHTML = `<span class="gp-lab">예상 결과</span><div class="gp-icon">❓</div><b class="gp-name">${a ? '재료 B를 골라 주세요' : bb ? '재료 A를 골라 주세요' : '두 작물을 조합해요'}</b><small class="gp-sub">A + B → 희귀 품종</small>`;
  } else if (!breed) {
    pv.className = 'gh-preview unknown';
    pv.innerHTML = `<span class="gp-lab">예상 결과</span><div class="gp-icon">🤔</div><b class="gp-name">알 수 없는 조합</b><small class="gp-sub">다른 작물을 조합해 보세요</small>`;
  } else {
    const chance = g.firstBreed ? 100 : breed.chance;
    pv.className = 'gh-preview known r-' + breed.rarity;
    pv.innerHTML = `<span class="gp-lab">예상 결과</span>
      <img class="gp-sprite" src="/assets/${breed.sprite}.png" alt="${escapeHtml(breed.name)}">
      <b class="gp-name">${escapeHtml(breed.name)} <i class="gh-rar r-${breed.rarity}">${breed.rarity}</i></b>
      <span class="gp-chance">성공 확률 <b>${chance}%</b>${g.firstBreed ? ' <i>첫 교배 보장!</i>' : ''}</span>
      <span class="gp-new ${breed.discovered ? 'found' : 'new'}">${breed.discovered ? '📖 발견한 품종' : '🆕 미발견 도감!'}</span>`;
  }
  const row = $('#ghPickRow');
  const keys = [...CROP_LIST.map(c => c.key), ...(g.breeds || []).map(b => b.key).filter(k => (crops[k] || 0) > 0)];
  const otherKey = ghSlots[ghActiveSlot === 'a' ? 'b' : 'a'];
  let anyPickable = false;
  for (const k of keys) {
    const n = crops[k] || 0;
    const need = otherKey === k ? 2 : 1;
    const cur = ghSlots[ghActiveSlot] === k;
    const it = ghItemInfo(k);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gh-pick-chip' + (cur ? ' on' : '') + (n < need ? ' off' : '') + (it.rarity ? ' r-' + it.rarity : '');
    b.dataset.pick = k;
    b.disabled = n < need;
    if (n >= need) anyPickable = true;
    b.innerHTML = `${ghIconHtml(k, 'chip')}<span class="pc-n">${escapeHtml(it.name)}</span><span class="pc-c">×${n}</span>`;
    b.onclick = () => {
      ghSlots[ghActiveSlot] = k;
      if (ghActiveSlot === 'a' && !ghSlots.b) ghActiveSlot = 'b';
      ghBreedResult = null;
      renderGhBreed(S.me.garden);
    };
    row.appendChild(b);
  }
  if (!anyPickable && !a && !bb) {
    const tip = document.createElement('div');
    tip.className = 'gh-pick-empty';
    tip.innerHTML = `아직 넣을 수 있는 작물이 없어요. <button type="button" class="btn tiny green" id="ghGoBeds">🌱 화단에서 키우기</button>`;
    row.appendChild(tip);
    const gb = tip.querySelector('#ghGoBeds');
    if (gb) gb.onclick = () => setGhTab('beds');
  }
  const msg = $('#ghBreedMsg');
  if (ghBreedResult) {
    msg.className = 'gh-breed-msg ' + (ghBreedResult.success ? 'good' : 'bad');
    msg.innerHTML = ghBreedResult.success
      ? `🎉 <b>${escapeHtml(ghBreedResult.name)}</b> 교배 성공!${ghBreedResult.isNew ? ' 🆕 도감 등록!' : ''}`
      : `🍃 아쉽게 실패… <b>${escapeHtml(ghBreedResult.refundedName || '재료 B')}</b> 1개는 돌려받았어요`;
  } else if (breed && enough) {
    msg.className = 'gh-breed-msg hint';
    msg.innerHTML = `재료를 넣고 <b>✨ 교배 시작</b>을 눌러요`;
  } else if (breed && !enough) {
    msg.className = 'gh-breed-msg bad';
    msg.textContent = '작물이 부족해요 — 화단에서 더 키워 보세요';
  } else {
    msg.className = 'gh-breed-msg hint';
    msg.textContent = '두 작물을 고르면 예상 결과와 확률이 보여요';
  }
  const btn = $('#ghBreedBtn');
  btn.onclick = () => {
    if (!enough) return;
    send({ t: 'breed', a: ghSlots.a, b: ghSlots.b });
    btn.disabled = true;
    btn.textContent = '✨ 교배 중…';
  };
}

/* ③ 선물 제작 & 희귀 작물 도감 */
function renderGhCraft(g) {
  const pane = $('#ghPaneCraft');
  if (!pane) return;
  const breeds = g.breeds || [];
  const recipes = g.recipes || [];
  const found = g.progress?.found ?? (g.discovered || []).length;
  const total = g.progress?.total ?? breeds.length;
  if (!ghCollSel || !breeds.some(b => b.key === ghCollSel)) {
    ghCollSel = (breeds.find(b => !b.discovered) || breeds[0] || {}).key || null;
  }
  pane.innerHTML = `
    <div class="gh-craft-wrap">
      <section class="gh-craft-col">
        <div class="gh-col-title">🎁 NPC 최애 선물 제작 ${ghCraftMsg
          ? `<small class="gh-craft-done">🎉 ${ghCraftMsg.emoji || ''} ${escapeHtml(ghCraftMsg.name)} 완성!</small>`
          : '<small>희귀 작물로 만들면 호감도 +18~25!</small>'}</div>
        <div class="gh-gift-list" id="ghGiftList"></div>
      </section>
      <section class="gh-coll-col">
        <div class="gh-col-title">📖 희귀 작물 도감 <b class="gh-progress">${found} / ${total} 발견</b></div>
        <div class="gh-coll-grid" id="ghCollGrid"></div>
        <div class="gh-coll-hint" id="ghCollHint"></div>
      </section>
    </div>`;
  const list = $('#ghGiftList');
  for (const r of recipes) {
    const row = document.createElement('div');
    row.className = 'gh-gift-row' + (r.canCraft ? ' ok' : '');
    row.dataset.gift = r.id;
    const ing = (r.ingredients || []).map(x => `<span class="gh-ing ${x.ok ? 'ok' : 'lack'}">${x.sprite ? `<img src="/assets/${x.sprite}.png" alt="">` : `<em>${x.emoji}</em>`}${escapeHtml(x.name)}×${x.need}<i>(${x.have})</i></span>`).join('');
    let lovers;
    if (r.universal) lovers = '모든 주민 최애!';
    else if ((r.lovers || []).length) {
      const names = r.lovers.slice(0, 3).map(l => l.name).join('·');
      lovers = names + (r.lovers.length > 3 ? ` 외 ${r.lovers.length - 3}명` : '');
    } else lovers = '이 마을엔 아직 없어요 (다른 주민이 좋아해요)';
    row.innerHTML = `<img class="gh-gift-ic" src="/assets/${r.sprite}.png" alt="">
      <div class="gh-gift-txt">
        <b class="gh-gift-name">${r.emoji} ${escapeHtml(r.name)}${r.owned ? ` <i class="gh-owned">보유 ×${r.owned}</i>` : ''}</b>
        <span class="gh-gift-recipe">${ing}</span>
        <span class="gh-gift-lovers">💖 ${escapeHtml(lovers)}</span>
      </div>`;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn small green gh-craft-btn'; b.dataset.gift = r.id;
    b.textContent = '만들기'; b.disabled = !r.canCraft;
    b.onclick = () => send({ t: 'craft', id: r.id });
    row.appendChild(b);
    list.appendChild(row);
  }
  const grid = $('#ghCollGrid');
  for (const b of breeds) {
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.className = `gh-coll-cell r-${b.rarity} ${b.discovered ? 'found' : 'unknown'}${ghCollSel === b.key ? ' sel' : ''}`;
    cell.dataset.breed = b.key;
    cell.title = b.discovered ? b.name : '미발견 — 힌트를 확인해 보세요';
    cell.innerHTML = `${b.discovered ? `<img src="/assets/${b.sprite}.png" alt="${escapeHtml(b.name)}">` : '<span class="gh-unknown">?</span>'}
      <b>${b.discovered ? escapeHtml(b.name) : '???'}</b>
      <i class="gh-rar r-${b.rarity}">${b.rarity}</i>`;
    cell.onclick = () => { ghCollSel = b.key; renderGhCraft(S.me.garden); };
    grid.appendChild(cell);
  }
  const sel = breeds.find(b => b.key === ghCollSel);
  const hint = $('#ghCollHint');
  if (hint && sel) {
    hint.innerHTML = sel.discovered
      ? `✅ <b>${escapeHtml(sel.name)}</b> · ${escapeHtml(sel.desc || '')}`
      : `💡 힌트: <b>${escapeHtml(sel.hint)}</b> · 성공 확률 ${sel.chance}%`;
  }
}

/* ---------- 상점 ---------- */
const GIFT_LIST = [
  { id: 'carrot_cake', name: '당근 케이크', emoji: '🥕', price: 40, desc: '당근 향이 솔솔 나는 폭신한 케이크' },
  { id: 'honey_jar', name: '꿀단지', emoji: '🍯', price: 35, desc: '숲의 꿀이 가득 담긴 작은 단지' },
  { id: 'flower_bouquet', name: '꽃다발', emoji: '💐', price: 45, desc: '마을 꽃밭에서 갓 꺾은 꽃다발' },
  { id: 'starry_tea', name: '별빛 차', emoji: '🍵', price: 50, desc: '밤하늘 향이 은은하게 퍼지는 차' },
  { id: 'berry_basket', name: '베리 바구니', emoji: '🫐', price: 30, desc: '새콤달콤한 열매가 한가득' },
  { id: 'shiny_pebble', name: '반짝이는 조약돌', emoji: '💎', price: 60, desc: '빛에 따라 색이 변하는 신기한 돌' }
];
let shopTab = 'gem';
function openShopModal(tab) {
  shopTab = tab || 'gem';
  $$('#shopTabs .tab').forEach(x => x.classList.toggle('on', x.dataset.tab === shopTab));
  renderShop(shopTab);
  openModal('#mShop');
}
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
  } else if (tab === 'gift') {
    body.innerHTML = `<p class="muted">주민에게 선물해 호감도를 올려 보세요! 좋아하는 선물이면 호감도가 크게 올라요.</p><div class="shop-grid" id="giftGrid"></div>`;
    const grid = $('#giftGrid');
    for (const g of GIFT_LIST) {
      const owned = (me.gifts && me.gifts[g.id]) || 0;
      const d = document.createElement('div');
      d.className = 'shop-item gift-item';
      d.innerHTML = `<div class="n"><span class="gift-emoji">${g.emoji}</span> ${escapeHtml(g.name)}</div><div class="p">🪙${g.price} · 보유 ${owned}</div><small class="muted">${escapeHtml(g.desc || '')}</small>`;
      const b = document.createElement('button');
      b.className = 'btn small green';
      b.textContent = '구매';
      b.onclick = () => { send({ t: 'shop', action: 'gift', arg: g.id }); setTimeout(() => { if (shopTab === 'gift') renderShop('gift'); }, 300); };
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
    if ($('#mGreenhouse')?.classList.contains('open') && ghSeedPick < 0) renderGreenhouse();
  }, 1000);
}

/* ---------- 유틸 ---------- */
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function resizeCanvas() {
  clampCamera();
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
  const prev = S.panel;
  S.panel = (S.panel === name) ? null : name;
  // 공사 창을 닫으면 도구·3×3 하이라이트도 함께 해제
  if (prev === 'build' && S.panel !== 'build') clearBuildTool();
  applyPanel();
  if (S.panel === 'chat') {
    S.unread = 0;
    const badge = $('#chatBadge'); if (badge) badge.classList.add('hidden');
    const log = $('#chatLog'); if (log) log.scrollTop = log.scrollHeight;
  }
  if (S.panel === 'people') updateScoutPanel();
}
function closeAllPanels() {
  if (S.panel === 'build') clearBuildTool();
  if (S.panel) { S.panel = null; applyPanel(); }
}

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
let lobbyJob = JOBS[0];
const lobbyAvatar = { skin: 0, outfit: 0, hat: 0 };
const lobbyProfile = { nick: '', room: 'PORONG-HOME' };

function saveLobbyProfile() {
  try {
    const p = loadProfile() || {};
    localStorage.setItem(STORAGE.profile, JSON.stringify({
      ...p,
      nick: lobbyProfile.nick,
      style: lobbyStyle,
      job: lobbyJob,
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

function setLobbyJob(job, save) {
  lobbyJob = JOBS.includes(job) ? job : JOBS[0];
  const el = $('#lobbyJob');
  if (el) el.textContent = lobbyJob;
  if (save) saveLobbyProfile();
}

/** 🎲 한 번에 캐릭터·피부·옷·직업을 새로 뽑는다 */
function rollLobbyCharacter(save) {
  const styles = Object.keys(STYLE_LABEL);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  lobbyStyle = pick(styles);
  lobbyAvatar.skin = Math.floor(Math.random() * SKINS.length);
  lobbyAvatar.outfit = Math.floor(Math.random() * OUTFITS.length);
  lobbyJob = pick(JOBS);
  $$('#styleGrid .style-card').forEach(x => x.classList.toggle('on', x.dataset.style === lobbyStyle));
  $$('#skinOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.skin));
  $$('#outfitOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.outfit));
  const j = $('#lobbyJob'); if (j) j.textContent = lobbyJob;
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
  if (p.job && JOBS.includes(p.job)) lobbyJob = p.job;
  const jobEl = $('#lobbyJob'); if (jobEl) jobEl.textContent = lobbyJob;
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

  $('#lobbyDice').addEventListener('click', () => {
    rollLobbyCharacter(true);
    const btn = $('#lobbyDice');
    btn.classList.remove('roll'); void btn.offsetWidth; btn.classList.add('roll');
  });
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
  // 처음 열 때는 캐릭터·색·직업을 랜덤으로 뽑아 준다
  if (!loadProfile()?.job) rollLobbyCharacter(false);
  else { setLobbyJob(lobbyJob, false); drawCharInto($('#joinPreview'), lobbyStyle, lobbyAvatar); }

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
  $('#gemChip').onclick = () => openShopModal('gem');
  $('#btnShop').onclick = () => openShopModal('gem');
  const btnMail = $('#btnMail');
  if (btnMail) btnMail.onclick = () => { closeAllPanels(); openMailbox(); };
  const thBtn = $('#thPartyBtn');
  if (thBtn) thBtn.onclick = () => send({ t: 'party' });
  $$('#thTabs .tab').forEach(t => { t.onclick = () => setThTab(t.dataset.thtab); });
  const visitGo = $('#visitGoBtn');
  if (visitGo) visitGo.onclick = () => {
    const code = normalizeFriendCode($('#visitCodeInput')?.value || '');
    const msg = $('#visitMsg');
    if (!code) { if (msg) msg.textContent = '친구 코드를 PRG-XXXX 형식으로 넣어 주세요.'; return; }
    if (msg) msg.textContent = `${code} 마을을 찾고 있어요…`;
    send({ t: 'visit_code', code });
  };
  const visitHome = $('#visitHomeBtn');
  if (visitHome) visitHome.onclick = () => { if (S.me) send({ t: 'goto', place: S.me.id }); };
  const giftToggle = $('#npcGiftToggle');
  if (giftToggle) giftToggle.onclick = () => toggleNpcGifts();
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
  $('#btnMission').onclick = () => openMission();
  $('#buildPillCancel').onclick = () => clearBuildTool();
  $('#buildPillApply').onclick = () => applyTerra();
  $$('#missionTabs .tab').forEach(t => {
    t.onclick = () => { missionTab = t.dataset.mtab; renderMission(); };
  });
  $$('#ghTabs .tab, #ghFlow .ghf-step').forEach(t => {
    t.onclick = () => setGhTab(t.dataset.ghtab);
  });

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
      shopTab = t.dataset.tab;
      $$('#shopTabs .tab').forEach(x => x.classList.toggle('on', x.dataset.tab === shopTab));
      renderShop(shopTab);
    };
  });

  $$('#themeGrid .theme-card').forEach(b => {
    b.onclick = () => setTheme(b.dataset.theme, true);
  });
  $$('#uiThemeGrid .ui-theme-card').forEach(b => {
    b.onclick = () => setUiTheme(b.dataset.uiTheme, true);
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
  if ($('#myFriendCode')) $('#myFriendCode').textContent = me.friendCode || '—';
  const copyBtn = $('#copyFriendCode');
  if (copyBtn) copyBtn.onclick = () => copyInvite();
  $('#setJob').textContent = me.job || JOBS[0];
  $('#setStyle').value = me.style || 'gardener';
  $('#setLang').value = me.lang;
  $('#setAuto').checked = !!me.autoTranslate;
  const preview = () => drawCharInto($('#setPreview'), $('#setStyle').value, cfg);
  buildSwatches($('#setSkinOpts'), 'skin', cfg, preview);
  buildSwatches($('#setOutfitOpts'), 'outfit', cfg, preview);
  preview();
  PREVIEW_HOOKS = [preview];
  $$('#themeGrid .theme-card').forEach(b => b.classList.toggle('on', b.dataset.theme === S.theme));
  $$('#uiThemeGrid .ui-theme-card').forEach(b => b.classList.toggle('on', b.dataset.uiTheme === S.uiTheme));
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

/* ---------- 주민 NPC 대화 모달 ---------- */
function affinityPct(a) { return clamp(((a - (-150)) / 350) * 100, 0, 100); }
function affinityClass(a) { return a < 0 ? 'neg' : a < 50 ? 'mid' : 'pos'; }
function giftEmoji(id) { const g = GIFT_LIST.find(x => x.id === id) || CRAFT_GIFT_LIST.find(x => x.id === id); return g ? g.emoji : ''; }

function renderNpcHeader(n) {
  if (!n) return;
  const tier = n.tier || { emoji: '🙂', label: '이웃', desc: '', key: 'iut' };
  const title = $('#npcTitle'); if (title) title.textContent = `${tier.emoji} ${n.name} · ${n.species} ${n.role}`;
  const sub = $('#npcSub'); if (sub) sub.textContent = `${n.gender} · ${n.personality}`;
  const img = $('#npcPortrait'); if (img) { img.src = `/assets/${n.sprite}.png`; img.alt = n.name; }
  const nm = $('#npcName'); if (nm) nm.textContent = n.name;
  const tr = $('#npcTraits'); if (tr) tr.textContent = `${n.species} · ${n.role}`;
  const meta = $('#npcMeta'); if (meta) meta.textContent = '';
  const likes = $('#npcLikes');
  if (likes) likes.innerHTML = `🎁 좋아하는 선물 <b>${(n.favoriteGifts || []).map(giftEmoji).filter(Boolean).join(' ') || '—'}</b>`;
  const tierEl = $('#npcTier'); if (tierEl) { tierEl.textContent = `${tier.emoji} ${tier.label}`; tierEl.className = 'npc-tier tier-' + (tier.key || 'iut'); }
  const a = Number(n.affinity) || 0;
  const bar = $('#npcAffBar'); if (bar) { bar.style.width = affinityPct(a) + '%'; bar.className = affinityClass(a); }
  const num = $('#npcAffNum'); if (num) { num.textContent = (a > 0 ? '+' : '') + a; num.className = affinityClass(a); }
  const desc = $('#npcTierDesc'); if (desc) desc.textContent = tier.desc || '';
}

function setNpcDelta(delta) {
  const dd = $('#npcDelta');
  if (!dd) return;
  dd.textContent = delta ? `${delta > 0 ? '+' : ''}${delta}` : '';
  dd.className = 'npc-delta ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : '');
  dd.classList.toggle('hidden', !delta);
  if (delta) { void dd.offsetWidth; dd.classList.add('pop'); }
}

function onNpcDialogue(m) {
  const n = m.npc;
  S.npcModal = { npc: n, line: m.line, question: m.question, choices: m.choices || [], closed: !!m.closed, movedOut: !!m.movedOut, delta: m.delta || 0 };
  renderNpcHeader(n);
  openModal('#mNpc');
  $('#npcLine').textContent = m.line || '';
  setNpcDelta(m.delta || 0);
  const q = $('#npcQuestion');
  q.textContent = m.question || '';
  q.classList.toggle('hidden', !m.question || !!m.closed);
  const box = $('#npcChoices');
  box.innerHTML = '';
  if (m.movedOut) {
    box.innerHTML = `<div class="npc-movedout">📦 ${escapeHtml(n.name)}이(가) 마음 상한 채 짐을 싸서 마을을 떠났어요… 빈집은 다음 날 새 이웃이 이사 와요.</div>`;
    $('#npcGiftToggle').disabled = true;
  } else {
    $('#npcGiftToggle').disabled = false;
    if (m.closed) {
      box.innerHTML = `<div class="npc-closed">대화를 마쳤어요. 다시 말을 걸면 또 이야기해요 🙂</div>`;
    } else {
      for (const c of (m.choices || [])) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'npc-choice tone-' + c.key;
        b.dataset.choice = c.key;
        b.innerHTML = `<span class="nc-emoji">${c.emoji || '💬'}</span><span class="nc-text">${escapeHtml(c.text)}</span><span class="nc-tag">${escapeHtml(c.tone || '')}${c.hint ? ' · ' + escapeHtml(c.hint) : ''}</span>`;
        b.onclick = () => send({ t: 'npc_choice', npcId: n.id, choice: c.key });
        box.appendChild(b);
      }
    }
  }
  $('#npcGifts').classList.add('hidden');
}

function onNpcGift(m) {
  const n = m.npc;
  S.npcModal = Object.assign(S.npcModal || {}, { npc: n });
  renderNpcHeader(n);
  $('#npcLine').textContent = m.line || '';
  setNpcDelta(m.delta || 0);
  renderNpcGifts();
  if (!$('#mNpc').classList.contains('open')) openModal('#mNpc');
}

function renderNpcGifts() {
  const wrap = $('#npcGifts');
  if (!wrap || !S.npcModal || !S.npcModal.npc) return;
  const n = S.npcModal.npc;
  const owned = [...GIFT_LIST, ...CRAFT_GIFT_LIST].filter(g => (S.gifts && S.gifts[g.id]) > 0);
  wrap.innerHTML = '';
  if (!owned.length) {
    wrap.innerHTML = `<p class="muted">가진 선물이 없어요. 상점(🛒)의 🎁 선물 탭이나 🌿 온실의 🎁 선물 제작에서 만들 수 있어요.</p>`;
    const b = document.createElement('button');
    b.className = 'btn small green';
    b.textContent = '🛒 상점 열기';
    b.onclick = () => { closeModal('#mNpc'); openShopModal('gift'); };
    wrap.appendChild(b);
    return;
  }
  for (const g of owned) {
    const fav = (n.favoriteGifts || []).includes(g.id);
    const d = document.createElement('div');
    d.className = 'npc-gift-item' + (fav ? ' fav' : '');
    d.innerHTML = `${g.sprite ? `<img class="g-gh-ic" src="/assets/${g.sprite}.png" alt="">` : `<span class="g-emoji">${g.emoji}</span>`}<b>${escapeHtml(g.name)}</b><small>보유 ${S.gifts[g.id]}${fav ? ' · 최애!' : ''}</small>`;
    const b = document.createElement('button');
    b.className = 'btn small green';
    b.textContent = '선물하기';
    b.dataset.gift = g.id;
    b.onclick = () => send({ t: 'npc_gift', npcId: n.id, item: g.id });
    d.appendChild(b);
    wrap.appendChild(d);
  }
}

function toggleNpcGifts() {
  const wrap = $('#npcGifts');
  if (!wrap) return;
  wrap.classList.toggle('hidden');
  if (!wrap.classList.contains('hidden')) renderNpcGifts();
}

/* ---------- 우편함 (NPC 선물) ---------- */
function updateMailBadge() {
  const n = (S.mailbox || []).length;
  const dot = $('#mailDot');
  if (dot) { dot.textContent = n; dot.classList.toggle('hidden', n <= 0); }
  const btn = $('#btnMail'); if (btn) btn.classList.toggle('ready', n > 0);
}
function itemText(items) {
  if (!items) return '';
  const parts = [];
  if (items.coins) parts.push(`🪙${items.coins}`);
  if (items.gems) parts.push(`✦${items.gems}`);
  for (const [k, v] of Object.entries(items.mats || {})) {
    if (!v) continue;
    const ic = k === 'wood' ? '🪵' : k === 'seed' ? '🌸' : '🪨';
    parts.push(`${ic}${v}`);
  }
  return parts.join(' ');
}
function renderMailbox() {
  const body = $('#mailBody');
  if (!body) return;
  const list = (S.mailbox || []).slice().reverse();
  body.innerHTML = '';
  if (!list.length) {
    body.innerHTML = `<p class="muted">아직 도착한 선물이 없어요. 이웃과 호감도가 +50(친구)이 넘으면 먼저 말을 걸고 선물을 보내 와요!</p>`;
    return;
  }
  for (const g of list) {
    const row = document.createElement('div');
    row.className = 'mail-row';
    row.innerHTML = `<img class="mail-portrait" src="/assets/${escapeHtml(g.sprite)}.png" alt="">
      <div class="mail-txt"><b>${escapeHtml(g.fromName)}의 선물</b>
        <span class="mail-line">“${escapeHtml(g.line || '')}”</span>
        <span class="mail-items">${itemText(g.items)}</span></div>`;
    const b = document.createElement('button');
    b.className = 'btn small green';
    b.textContent = '받기';
    b.dataset.gift = g.id;
    b.onclick = () => send({ t: 'npc_claim', id: g.id });
    row.appendChild(b);
    body.appendChild(row);
  }
}
function openMailbox() { renderMailbox(); openModal('#mMailbox'); }

/* ---------- 마을회관 (마을 소식 · 파티 이벤트) ---------- */
function renderTownhall() {
  const th = S.townhall || S.me?.townhall;
  const body = $('#thNews');
  if (!body) return;
  const cost = (th && th.partyCost) || { coins: 120, wood: 15, seed: 15, stone: 15 };
  const costEl = $('#thCost'); if (costEl) costEl.innerHTML = `🪙${cost.coins} · 🪵${cost.wood} · 🌸${cost.seed} · 🪨${cost.stone}`;
  const boost = (th && th.partyBoost) || 12;
  const sub = $('#thPartySub'); if (sub) sub.textContent = `모든 이웃의 호감도가 +${boost} 올라요!`;
  const sum = $('#thSummary');
  if (sum && th) {
    sum.innerHTML = `<span class="th-chip">🏡 입주 이웃 <b>${th.residents}</b></span><span class="th-chip">🏚 빈집 <b>${th.vacant}</b></span><span class="th-chip">💛 친구 이상 <b>${S.npcs.filter(n => (n.affinity || 0) >= 50).length}</b></span>`;
  }
  body.innerHTML = '';
  const news = (th && th.news) || [];
  if (!news.length) body.innerHTML = '<p class="muted">아직 마을 소식이 없어요.</p>';
  for (const n of news) {
    const row = document.createElement('div');
    row.className = 'th-news-row type-' + (n.type || 'etc');
    let tstr = '';
    if (n.at) {
      const w = new Date(n.at);
      tstr = `${String(w.getMonth() + 1).padStart(2, '0')}/${String(w.getDate()).padStart(2, '0')} ${String(w.getHours()).padStart(2, '0')}:${String(w.getMinutes()).padStart(2, '0')}`;
    }
    row.innerHTML = `<span class="th-emoji">${n.emoji || '📰'}</span><div class="th-txt"><span class="th-text">${escapeHtml(n.text)}</span><small class="th-time">${tstr}</small></div>`;
    body.appendChild(row);
  }
}
/* ---------- 친구 코드 · 놀러가기 ---------- */
function normalizeFriendCode(raw) {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = s.startsWith('PRG') ? s.slice(3) : s;
  return body ? `PRG-${body.slice(0, 4)}` : '';
}
function invitePayload() {
  const code = S.me?.friendCode || '';
  const origin = (location.origin && /^https?:/.test(location.origin)) ? location.origin : 'https://porong-village.onrender.com';
  const url = `${origin}/?visit=${encodeURIComponent(code)}`;
  const nick = S.me?.nick || '친구';
  const text = `🌿 포롱 온실 마을 초대장\n${nick}의 온실 마을에 놀러 오세요!\n친구 코드: ${code}\n${url}`;
  return { code, url, text };
}
async function copyInvite() {
  const p = invitePayload();
  let ok = false;
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(p.text); ok = true; } } catch (e) { /* fallback */ }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = p.text; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); document.body.removeChild(ta);
    } catch (e) { ok = false; }
  }
  toast(ok ? `🔗 친구 코드 ${p.code} 와 초대 링크를 복사했어요!` : `친구 코드 ${p.code} · 초대 링크를 길게 눌러 복사해 주세요.`, ok ? 'good' : 'bad');
  S.lastInvite = p;
  return p;
}
function updateVisitBar() {
  const bar = $('#visitBar');
  if (!bar) return;
  const visiting = !!(S.me && S.place && S.place !== S.me.id);
  bar.classList.toggle('hidden', !visiting);
  if (visiting) {
    const who = S.village?.ownerNick || '친구';
    const txt = $('#visitText');
    if (txt) txt.textContent = `${who}님의 마을에 놀러 왔어요! 주민에게 인사해 보세요`;
  }
}
function clearVisitQuery() {
  try {
    const u = new URL(location.href);
    if (u.searchParams.has('visit')) {
      u.searchParams.delete('visit');
      history.replaceState(null, '', u.pathname + (u.search ? u.search : '') + u.hash);
    }
  } catch (e) { /* ignore */ }
}
function initVisitParam() {
  const params = new URLSearchParams(location.search);
  const code = normalizeFriendCode(params.get('visit') || '');
  if (!code) return;
  S.visitCode = code;
  const box = $('#joinVisit');
  if (box) {
    box.innerHTML = `<img class="ui-ic" src="/assets/ui_people.png" alt=""><span>친구 코드 <b>${escapeHtml(code)}</b> 마을에 놀러 가요! 이름을 정하고 입장하면 바로 친구 마을로 이동해요.</span>`;
    box.classList.remove('hidden');
  }
}
function setThTab(tab) {
  const t = tab === 'visit' ? 'visit' : 'news';
  $$('#thTabs .tab').forEach(b => b.classList.toggle('on', b.dataset.thtab === t));
  $('#thNewsPane')?.classList.toggle('hidden', t !== 'news');
  $('#thVisitPane')?.classList.toggle('hidden', t !== 'visit');
  if (t === 'visit') { renderVisitPane(); const inp = $('#visitCodeInput'); if (inp && !inp.value) inp.value = ''; }
}
function renderVisitPane() {
  const msg = $('#visitMsg');
  if (msg && !msg.textContent) msg.textContent = '친구 코드를 넣고 방문하기를 눌러 보세요. (내 코드: ' + (S.me?.friendCode || '—') + ')';
  const wrap = $('#visitNeighbors');
  if (!wrap) return;
  wrap.innerHTML = '';
  const others = (S.players || []).filter(p => S.me && p.id !== S.me.id);
  if (!others.length) {
    wrap.innerHTML = '<p class="muted">지금 같은 마을에 다른 이웃이 없어요. 친구 코드로 다른 마을에도 놀러 갈 수 있어요.</p>';
    return;
  }
  for (const p of others) {
    const row = document.createElement('div');
    row.className = 'visit-neighbor';
    row.innerHTML = `<img class="vn-portrait" src="/assets/${escapeHtml(STYLE_SPRITE[p.style] || 'char_gardener')}.png" alt=""><b>${escapeHtml(p.nick)}</b><small>${escapeHtml(p.presetName || '온실 마을')} · ${escapeHtml(p.job || '')}</small>`;
    const b = document.createElement('button');
    b.className = 'btn small green';
    b.type = 'button';
    b.textContent = '놀러 가기';
    b.dataset.visit = p.id;
    b.onclick = () => send({ t: 'goto', place: p.id });
    row.appendChild(b);
    wrap.appendChild(row);
  }
}
function openTownHall() { renderTownhall(); setThTab('news'); openModal('#mTownhall'); send({ t: 'townhall' }); }

/* ---------- 부팅 ---------- */
function boot() {
  loadArt();
  const savedTheme = localStorage.getItem(STORAGE.theme) || 'default';
  setTheme(savedTheme, false);
  let savedUi = 'warm';
  try { savedUi = localStorage.getItem(STORAGE.uiTheme) || 'warm'; } catch (e) { savedUi = 'warm'; }
  setUiTheme(savedUi, false);
  dockCloseButtons();
  buildToolbar();
  initOrientation();
  initVisitParam();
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
  /** 검수용: 타일까지 걸어가기 (경로 계산은 게임과 같은 findPath) */
  walkTo(x, y) {
    if (!S.me) return false;
    const path = findPath(S.pos.x, S.pos.y, x, y);
    if (!path.length) return false;
    S.path = path;
    return true;
  },
  selectBlock(bx, by) { S.blockSel = { bx, by }; },
  fit() { fitAll(); },
  setCamera(x, y, z) { if (z) S.zoom = clampZoom(z); S.cam.x = x; S.cam.y = y; clampCamera(); updateZoomUi(); },
  openMission, openGreenhouse, clearBuildTool, renderMission, renderGreenhouse,
  setGhTab, openFarmPick,
  get ghTab() { return ghTab; },
  get ghSlots() { return ghSlots; },
  get farm() { return T.farm || {}; },
  get farmPickIdx() { return farmPickIdx; },
  get ghBreedResult() { return ghBreedResult; },
  get ghCraftMsg() { return ghCraftMsg; },
  farmPoint(idx) {
    const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
    const z = T.heights[idx] || 0;
    const { sx, sy } = tileScreen(x, y, z);
    const p = worldToClient(sx, sy - 8);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y, lx: p.x, ly: p.y };
  },
  setUiTheme, setTheme,
  get uiTheme() { return S.uiTheme; },
  openShopModal, openTownHall, openMailbox, renderShop, renderTownhall, renderMailbox,
  get npcs() { return S.npcs; },
  get buildings() { return T.buildings; },
  get giftList() { return GIFT_LIST; },
  get shopTab() { return shopTab; },
  get npcModal() { return S.npcModal; },
  npcPoint(id) {
    const n = S.npcs.find(x => x.id === id);
    if (!n) return null;
    const rp = npcVisualPos(n);
    const { sx, sy } = tileScreen(rp.x, rp.y, 0);
    const p = worldToClient(sx, sy - 12);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y, lx: p.x, ly: p.y };
  },
  buildingPoint(id) {
    const b = T.buildings.find(x => x.id === id || x.kind === id || x.sprite === id);
    if (!b) return null;
    const z = T.heights[idxOf(b.x, b.y)] || 0;
    const { sx, sy } = tileScreen(b.x, b.y, z);
    const p = worldToClient(sx, sy + 13 - artHeight(b.sprite) * 0.25);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y, lx: p.x, ly: p.y };
  },
  /** 건물 스프라이트 안에서 앞에 가려지지 않은 실제 탭 가능 지점 (검수용) */
  buildingTapPoint(id) {
    const b = T.buildings.find(x => x.id === id || x.kind === id || x.sprite === id);
    if (!b) return null;
    const z = T.heights[idxOf(b.x, b.y)] || 0;
    const { sx, sy } = tileScreen(b.x, b.y, z);
    const gy = sy + 13;
    const w = artW(b.sprite), h = artHeight(b.sprite);
    const fracs = [[0, 0.25], [0, 0.4], [0, 0.15], [-0.2, 0.25], [0.2, 0.25], [0, 0.55], [-0.25, 0.4], [0.25, 0.4], [0, 0.7]];
    for (const [fx, fy] of fracs) {
      const px = sx + fx * w, py = gy - fy * h;
      if (!artContains(b.sprite, sx, gy, px, py)) continue;
      if (npcHitAt(px, py)) continue;
      if (nodeHitAt(px, py, 30)) continue;
      const tr = treeHitAt(px, py);
      if (tr && tr.depth >= b.x + b.y) continue;
      const bh = buildingHitAt(px, py);
      if (bh && bh.b.id !== b.id) continue;
      const p = worldToClient(px, py);
      const v = localToViewport(p.x, p.y);
      return { x: v.x, y: v.y, lx: p.x, ly: p.y };
    }
    return this.buildingPoint(id);
  },
  get smoothing() { return ctx.imageSmoothingEnabled; },
  get worldScale() { return RS; },
  get spriteSizes() { return Object.fromEntries(Object.entries(ART).filter(([, a]) => a.ready).map(([k, a]) => [k, [a.img.naturalWidth, a.img.naturalHeight]])); },
  get missionTab() { return missionTab; },
  set missionTab(v) { missionTab = v; renderMission(); },
  rollLobbyCharacter, get lobbyJob() { return lobbyJob; },
  get lobbyStyle() { return lobbyStyle; },
  invitePayload, copyInvite, updateVisitBar, setThTab, renderVisitPane, normalizeFriendCode
};

document.addEventListener('DOMContentLoaded', boot);
