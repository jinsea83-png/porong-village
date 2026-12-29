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
const STORAGE = { token: 'porong_token', theme: 'porong_theme', room: 'porong_room', profile: 'porong_profile', uiTheme: 'porong_ui_theme', tutorial: 'porong_tutorial_done', artStyle: 'porong_art_style', connBar: 'porong_conn_bar' };
const STYLE_GLYPH = { gardener: '🌿', florist: '🌸', traveler: '🧢', leaf: '🍃', slime: '💚', mushroom: '🍄', fox: '🦊', rabbit: '🐰', cat: '🐱', squirrel: '🐿️', bear: '🐻', cactus: '🌵', duck: '🦆', frog: '🐸', starlight_knight: '✨', moon_fairy: '🌙', golden_dragon: '👑' };
const STYLE_SPRITE = { gardener: 'char_gardener', florist: 'char_florist', traveler: 'char_traveler', leaf: 'char_leaf', slime: 'char_slime', mushroom: 'char_mushroom', fox: 'char_fox', rabbit: 'char_rabbit', cat: 'char_cat', squirrel: 'char_squirrel', bear: 'char_bear', cactus: 'char_cactus', duck: 'char_duck', frog: 'char_frog', starlight_knight: 'rare_starlight_knight', moon_fairy: 'rare_moon_fairy', golden_dragon: 'rare_golden_dragon' };
const STYLE_LABEL = { gardener: '정원사', florist: '꽃지기', traveler: '나그네', leaf: '잎새', slime: '새싹 슬라임', mushroom: '버섯 요정', fox: '아기 여우', rabbit: '아기 토끼', cat: '아기 고양이', squirrel: '다람쥐', bear: '아기 곰', cactus: '선인장 요정', duck: '아기 오리', frog: '개구리' };
const RARE_STYLE_ORDER = ['starlight_knight', 'moon_fairy', 'golden_dragon'];
const RARE_STYLE_LABEL = { starlight_knight: '별빛 기사', moon_fairy: '달빛 요정', golden_dragon: '황금 드래곤' };
const isRareStyle = s => RARE_STYLE_ORDER.includes(s);
const NICK_SUGGESTIONS = ['포롱이', '민들레', '해바라기', '구름', '이슬', '단풍', '별빛', '바람'];
/* ---------- Phase 9 추가: 🧺 가판대 · 🎆 축제 등불 좌표 ---------- */
const STALL_SITE = { x: 32, y: 32 };   // 🛍️ 플리마켓 광장(남동 구역) 주인 가판대 — 서버 terrain.js V3_LOTS.flea.owner 와 동일
const FESTIVAL_LANTERNS = [[19, 23], [28, 24], [23, 19], [24, 28], [20, 21], [27, 26]];
const FESTIVAL_CLIENT = { startMin: 18 * 60, endMin: 24 * 60, weekendDays: [5, 6, 0], loopSec: 28, shots: 47, windowText: '금·토·일 18:00~24:00 (KST)' };

/* ---------- 상태 ---------- */
const S = {
  token: null, me: null, room: null, players: [], place: null, village: null,
  chats: [], presence: [], tool: null, blockSel: null, pending: null,
  theme: 'default', uiTheme: 'warm', artStyle: 'diorama', auto: true, lang: 'ko', showConnBar: true,
  pos: { x: START.x, y: START.y }, dir: 'down', path: [], moving: false, lastMove: 0,
  anim: { phase: 0, facing: 1, idle: 0, dustAt: 0 }, dust: [],
  remotes: new Map(), emotes: new Map(), scoutPos: new Map(),
  serverOffset: 0,
  ws: null, connected: false, joinBusy: false, unread: 0,
  zoom: 1, cam: { x: CW / 2, y: CH / 2 }, maxPlayers: 8, panel: null,
  treeCd: {}, floats: [],
  npcs: [], townhall: null, mailbox: [], gifts: {},
  npcRoam: new Map(), npcBubbles: new Map(), chatBubbles: new Map(), npcModal: null,
  npcEmotions: new Map(), npcReactAt: new Map(), lastBurstInfo: null,
  terrainDirty: true, partyUntil: 0, visitCode: null, visitFrom: null,
  npcApproach: new Map(), npcAsk: null, pendingAsk: null, npcGuideId: null,
  lastPhoto: null, lastGiftIn: null,
  /* Phase 9 — 신규 6종 기능 상태 */
  meta: null, creatures: [], creatureBucket: null, observeFx: [], confetti: [],
  fishCast: null, fishBarRaf: 0, decorMode: null, decorSel: null,
  muralSel: 0, muralPainting: false, muralLastSent: 0,
  beatView: null, beatPlay: null, beatRaf: 0, beatLocalHits: [], beatFlash: [],
  natureTab: 'fish',
  /* Phase 9 추가 — 🧺 시세·가판대 · 🎆 주말 축제 · 🐾 펫 */
  market: null, marketTab: 'prices', marketPick: null, stallQty: 1,
  petFollow: new Map(),
  lastTs: 0, raf: 0
};
const MAT_ICON = { wood: { icon: '🪵', name: '목재' }, seed: { icon: '🌸', name: '꽃씨' }, stone: { icon: '🪨', name: '돌' } };

/* ---------- 마을(village) 키 — 같은 방은 playerId, 다른 방에서 놀러 왔으면 "방코드:playerId" ----------
   presence/place/ownerId 를 같은 마을 기준으로 비교해 개인 마을 간 방문에서도 함께 있는 사람을 안다. */
function villageKeyOf(place, roomCode) {
  const s = String(place == null ? '' : place);
  const i = s.indexOf(':');
  if (i > 0) return `${s.slice(0, i).toUpperCase()}:${s.slice(i + 1)}`;
  return `${String(roomCode || '').toUpperCase()}:${s}`;
}
function curVillageKey() { return villageKeyOf(S.place, S.room?.code); }
function presenceKey(pr) { return villageKeyOf(pr.place, pr.room || S.room?.code); }
function msgOwnerIsHere(ownerId) { return villageKeyOf(ownerId, S.village?.roomCode || S.room?.code) === curVillageKey(); }
function isMyVillage() {
  if (!S.me) return true;
  return curVillageKey() === villageKeyOf(S.me.id, S.room?.code);
}
/** 지금 이 마을에 함께 접속해 있는 다른 사람들 */
function coopPeers() {
  if (!S.me) return [];
  const k = curVillageKey();
  return (S.presence || []).filter(pr => pr.id !== S.me.id && presenceKey(pr) === k);
}
function coopOccupants() {
  if (!S.me) return [];
  const k = curVillageKey();
  const meP = { id: S.me.id, nick: S.me.nick, style: S.me.style, avatar: S.me.avatar, job: S.me.job, mine: true };
  const others = (S.presence || []).filter(pr => pr.id !== S.me.id && presenceKey(pr) === k)
    .map(pr => ({ id: pr.id, nick: pr.nick || '친구', style: pr.style || 'traveler', avatar: pr.avatar, job: pr.job || '' }));
  return [meP, ...others];
}
function coopViewNow() { return S.village?.coop || null; }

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

/* ---------- 🖼️ 화풍(비주얼 스타일) 팔레트 — 모던 카툰 벡터 ----------
   참고 이미지(porong-style-2-vector.png)처럼 밝고 선명한 잔디·하늘빛 개울·크림 돌길,
   짙은 잉크(#1d160f) 윤곽선의 깔끔한 셀 채색을 위한 타일 색.
   기존 3D 디오라마 팔레트(PALETTES)는 손대지 않고, 화풍이 cartoon 일 때만 이 팔레트를 쓴다. */
const CARTOON_INK = '#1d160f';
const CARTOON_SOIL = { lip: '#8fd24f', lip2: '#c0eb7c', soil1: '#b98145', soil2: '#915d31', soil3: '#6a3f1f', soilEdge: '#2b1a0d', pebble: '#e0bf7c' };
const PALETTES_CARTOON = {
  default: {
    edge: 'rgba(29,22,15,.58)', outline: CARTOON_INK, patternAlpha: 0.6, cartoon: true,
    kinds: {
      g: Object.assign({
        top: '#8fd24f', top2: '#b8e772', bot: '#75bd40', dark: '#5da836', deep: '#43872c',
        blade: '#c9f083', flower: '#ff8ab3', flower2: '#fff4c2', flowerDark: '#e4588a', clover: '#4a9833'
      }, CARTOON_SOIL),
      s: Object.assign({
        top: '#d9cfb2', top2: '#f1e8cf', bot: '#c3b592', dark: '#a99976', deep: '#8c7c5a', pebble: '#dccca6'
      }, CARTOON_SOIL, { lip: '#8fd24f', lip2: '#c0eb7c' }),
      p: Object.assign({
        top: '#d9a05c', top2: '#f3c283', bot: '#bb8243', seam: '#2b1c10', nail: '#1d160f', dark: '#a46f38', deep: '#7d5127'
      }, CARTOON_SOIL, { lip: '#8fd24f', lip2: '#c0eb7c' }),
      f: Object.assign({
        top: '#b4763c', top2: '#d09354', bot: '#985d2d', furrow: '#5f3417', leaf: '#56b53b',
        flower: '#ff5f96', flower2: '#ffd24a', flower3: '#fff8e4', dark: '#8d5a30', deep: '#6b4020'
      }, CARTOON_SOIL, { lip: '#8fd24f', lip2: '#c0eb7c' }),
      d: Object.assign({
        top: '#a96d39', top2: '#c68c50', bot: '#8a5428', furrow: '#573014', leaf: '#56b53b',
        flower: '#ffd24a', flower2: '#ff9a3d', flower3: '#fff8e4', dark: '#7d4f27', deep: '#5c391a'
      }, CARTOON_SOIL, { lip: '#8fd24f', lip2: '#c0eb7c' }),
      w: Object.assign({
        top: '#56b6e3', top2: '#8ed8f4', bot: '#3ba1d0', dark: '#2a88bb', deep: '#1e6ea0', foam: '#eefaff'
      }, CARTOON_SOIL, { lip: '#79c7e8', lip2: '#c4ecf8', soil1: '#8a6240', soil2: '#6b4628', soil3: '#4c2f18' })
    }
  }
};
const _cartoonPaletteCache = {};
function cartoonPalette(theme) {
  if (PALETTES_CARTOON[theme]) return PALETTES_CARTOON[theme];
  if (_cartoonPaletteCache[theme]) return _cartoonPaletteCache[theme];
  // 색각 배려 테마(cba·cbb)는 원래 팔레트의 색상 의도를 살리면서 채도·밝기만 카툰 톤으로 올린다
  const base = PALETTES[theme] || PALETTES.default;
  const kinds = {};
  for (const [kind, kp] of Object.entries(base.kinds)) {
    const o = {};
    for (const [ck, cv] of Object.entries(kp)) {
      if (typeof cv === 'string' && cv[0] === '#') {
        const [r, g, b] = hexRgb(cv);
        const [h, s, l] = rgb2hsl(r, g, b);
        const bump = 0.055 * (1 - Math.abs(l - 0.5) * 2);
        const [r2, g2, b2] = hsl2rgb(h, Math.min(1, s * 1.24), clamp(l + bump, 0, 1));
        o[ck] = '#' + [r2, g2, b2].map(v => v.toString(16).padStart(2, '0')).join('');
      } else o[ck] = cv;
    }
    if (!o.seam) o.seam = '#2b1c10';
    o.nail = '#1d160f';
    if (!o.foam) o.foam = '#eefaff';
    kinds[kind] = o;
  }
  const pal = { edge: 'rgba(29,22,15,.58)', outline: CARTOON_INK, patternAlpha: 0.6, cartoon: true, kinds };
  _cartoonPaletteCache[theme] = pal;
  return pal;
}
function effectivePalette() {
  return S.artStyle === 'cartoon' ? cartoonPalette(S.theme) : (PALETTES[S.theme] || PALETTES.default);
}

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
  const cart = isCartoon();
  /* 물 위 연잎 */
  PAD_SPR = mk(64, 40, (g, w, h) => {
    g.fillStyle = 'rgba(30,70,60,.16)';
    g.beginPath(); g.ellipse(w / 2, h * 0.66, w * 0.36, h * 0.2, 0, 0, Math.PI * 2); g.fill();
    const grd = g.createRadialGradient(w * 0.42, h * 0.34, 1, w / 2, h * 0.5, w * 0.46);
    grd.addColorStop(0, cart ? '#b4ef86' : '#9fe07c');
    grd.addColorStop(1, cart ? '#4f9f3c' : '#5da84b');
    g.fillStyle = grd;
    g.beginPath(); g.ellipse(w / 2, h * 0.42, w * 0.36, h * 0.26, 0, 0, Math.PI * 2); g.fill();
    if (cart) { g.strokeStyle = CARTOON_INK; g.lineWidth = 2.6; g.stroke(); }
    g.strokeStyle = 'rgba(255,255,255,.35)';
    g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(w / 2, h * 0.42); g.lineTo(w * 0.82, h * 0.3); g.stroke();
    g.fillStyle = '#f7a8c4';
    g.beginPath(); g.arc(w * 0.63, h * 0.3, 2.4, 0, Math.PI * 2); g.fill();
    if (cart) { g.strokeStyle = CARTOON_INK; g.lineWidth = 1.4; g.stroke(); }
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
    if (cart) { g.strokeStyle = CARTOON_INK; g.lineWidth = 2.4; g.stroke(); }
    g.beginPath(); g.arc(w * 0.68, h * 0.38, h * 0.16, 0, Math.PI * 2); g.fill();
    if (cart) g.stroke();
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
  const cart = isCartoon();
  ['g', 's', 'p', 'f', 'w', 'd'].forEach(kind => {
    const p = PAL.kinds[kind];
    for (let v = 0; v < TILE_VARIANTS; v++) {
      TOP[kind + v] = mk(TW * TS, TH * TS, x => cart ? paintTopCartoon(x, kind, p, v) : paintTop(x, kind, p, v));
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

/* ---------- 🖼️ 모던 카툰 벡터 타일 (96×48) ----------
   참고 이미지처럼 깔끔한 셀 채색 + 짙은 잉크 윤곽선. 3D 디오라마 타일(paintTop)과 완전히 분리된 함수다. */
function cartoonFlower(g, x, y, r, petal, heart, lw) {
  g.save();
  g.fillStyle = petal;
  g.strokeStyle = CARTOON_INK;
  g.lineWidth = lw || 1.35;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    g.beginPath();
    g.ellipse(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78, r * 0.66, r * 0.54, a, 0, Math.PI * 2);
    g.fill(); g.stroke();
  }
  g.fillStyle = heart || '#fff4c2';
  g.beginPath(); g.arc(x, y, r * 0.46, 0, Math.PI * 2); g.fill(); g.stroke();
  g.restore();
}

function paintTopCartoon(g, kind, p, v) {
  const W = TW * TS, H = TH * TS;
  const rnd = mulberry32(kind.charCodeAt(0) * 733 + v * 977 + 17);
  g.clearRect(0, 0, W, H);
  g.save();
  diamondPath(g, W, H, 0.075);
  g.clip();

  if (kind === 'w') {
    /* 맑은 하늘빛 개울 — 깔끔한 단색 + 또렷한 흰 물결 */
    g.fillStyle = p.top;
    g.fillRect(0, 0, W, H);
    if (v === 0) softBlob(g, W * 0.4, H * 0.45, W * 0.55, H * 0.5, p.top2, 0.26);
    if (v === 3) softBlob(g, W * 0.62, H * 0.55, W * 0.5, H * 0.45, p.deep, 0.16);
    g.lineCap = 'round';
    if (v === 1 || v === 4) {
      const y = H * (0.34 + rnd() * 0.3), x0 = W * (0.16 + rnd() * 0.28);
      g.strokeStyle = 'rgba(255,255,255,.78)'; g.lineWidth = 3.2;
      g.beginPath(); g.moveTo(x0, y); g.quadraticCurveTo(x0 + W * 0.1, y - H * 0.07, x0 + W * 0.24, y + 0.5); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(x0 + W * 0.08, y + 5.5); g.quadraticCurveTo(x0 + W * 0.16, y + 1.5, x0 + W * 0.28, y + 5.5); g.stroke();
    }
    if (v === 2) {
      g.fillStyle = 'rgba(255,255,255,.66)';
      g.beginPath(); g.ellipse(W * (0.32 + rnd() * 0.36), H * (0.36 + rnd() * 0.28), 3.6, 1.8, 0, 0, Math.PI * 2); g.fill();
    }
  } else if (kind === 's') {
    /* 조약돌 길 — 크림빛 둥근 돌 + 짙은 잉크 윤곽선 */
    g.fillStyle = p.bot;
    g.fillRect(0, 0, W, H);
    const cols = 4, rows = 3;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const jx = (rnd() - 0.5) * 6, jy = (rnd() - 0.5) * 3;
        const x = W * (0.16 + c * 0.23) + jx + (r % 2 ? W * 0.09 : 0);
        const y = H * (0.28 + r * 0.24) + jy;
        const rx = W * (0.105 + rnd() * 0.02), ry = H * (0.15 + rnd() * 0.03);
        g.fillStyle = p.top2;
        g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = p.top;
        g.beginPath(); g.ellipse(x + rx * 0.08, y + ry * 0.3, rx * 0.7, ry * 0.44, 0, 0, Math.PI); g.fill();
        g.strokeStyle = 'rgba(29,22,15,.56)'; g.lineWidth = 1.7;
        g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.stroke();
      }
    }
  } else if (kind === 'p') {
    /* 나무 다리 — 판자 결을 짙은 잉크 선으로 */
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(-0.4636);
    const L = W * 1.25, T = H * 1.25;
    g.fillStyle = p.top;
    g.fillRect(-L / 2, -T / 2, L, T);
    for (let i = 0; i < 5; i++) {
      const y = -T / 2 + (i / 5) * T;
      g.fillStyle = i % 2 ? p.top2 : p.bot;
      g.fillRect(-L / 2, y + 2.2, L, T / 5 - 2.2);
      g.strokeStyle = CARTOON_INK; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(-L / 2, y); g.lineTo(L / 2, y); g.stroke();
      for (let k = 0; k < 3; k++) {
        const x = -L / 2 + ((k + 0.5) / 3) * L + (rnd() - 0.5) * 6;
        g.fillStyle = p.nail;
        g.beginPath(); g.arc(x, y + 8, 1.9, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
  } else if (kind === 'd' || kind === 'f') {
    /* 밭 흙 · 꽃밭 — 두둑 골을 또렷한 잉크 라인으로, 꽃밭은 윤곽 있는 꽃 */
    g.fillStyle = p.top;
    g.fillRect(0, 0, W, H);
    g.fillStyle = p.top2;
    g.fillRect(0, 0, W, H * 0.36);
    g.lineCap = 'round';
    const rowsN = kind === 'f' ? 3 : 4;
    for (let i = 0; i < rowsN; i++) {
      const y = H * (kind === 'f' ? 0.3 + i * 0.2 : 0.24 + i * 0.17);
      g.strokeStyle = p.furrow || CARTOON_INK; g.lineWidth = 4.2;
      g.beginPath(); g.moveTo(W * 0.08, y + H * 0.05); g.quadraticCurveTo(W * 0.5, y - H * 0.09, W * 0.92, y + H * 0.05); g.stroke();
      g.strokeStyle = p.top2; g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(W * 0.1, y + H * 0.05 - 5); g.quadraticCurveTo(W * 0.5, y - H * 0.09 - 5, W * 0.9, y + H * 0.05 - 5); g.stroke();
    }
    if (kind === 'f') {
      const flowerCols = [p.flower, p.flower2, p.flower3, p.flower, p.flower2, p.flower3, p.flower];
      for (let i = 0; i < 6; i++) {
        const x = W * (0.18 + rnd() * 0.64), y = H * (0.22 + rnd() * 0.56);
        g.strokeStyle = CARTOON_INK; g.lineWidth = 2.4;
        g.beginPath(); g.moveTo(x, y + 5); g.lineTo(x, y + 1); g.stroke();
        cartoonFlower(g, x, y, 5.4, flowerCols[(i + v) % flowerCols.length], p.flower3);
      }
    }
  } else {
    /* 풀밭 — 참고 이미지처럼 밝고 고른 잔디판 + 성긴 풀결 + 띄엄띄엄 윤곽 있는 꽃 */
    g.fillStyle = p.top;
    g.fillRect(0, 0, W, H);
    // 타일 격자가 보이지 않도록 변형 간 밝기 차이를 아주 작게, 위치만 살짝 달리한다
    if (v === 0) softBlob(g, W * 0.3, H * 0.32, W * 0.42, H * 0.48, p.top2, 0.14);
    else if (v === 1) softBlob(g, W * 0.68, H * 0.4, W * 0.36, H * 0.4, p.top2, 0.1);
    else if (v === 3) softBlob(g, W * 0.72, H * 0.7, W * 0.34, H * 0.3, p.dark, 0.08);
    else if (v === 4) softBlob(g, W * 0.45, H * 0.58, W * 0.32, H * 0.3, p.bot, 0.1);
    for (let i = 0; i < 5; i++) {
      const x = W * (0.12 + rnd() * 0.76), y = H * (0.16 + rnd() * 0.68);
      grassBlade(g, x, y, 4 + rnd() * 5, (rnd() - 0.5) * 5, i % 3 === 0 ? p.deep : p.blade, 1.6 + rnd() * 0.5);
    }
    /* 꽃은 타일 텍스처에 박지 않고 buildTerrainLayer 에서 타일 좌표마다 드물게 직접 그린다 —
       모든 타일에 같은 꽃이 찍혀 규칙적인 물방울무늬처럼 보이지 않게. */
  }
  g.restore();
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
  char_rabbit: 'char_rabbit.png',
  char_cat: 'char_cat.png',
  char_squirrel: 'char_squirrel.png',
  char_bear: 'char_bear.png',
  char_cactus: 'char_cactus.png',
  char_duck: 'char_duck.png',
  char_frog: 'char_frog.png',
  rare_starlight_knight: 'rare_starlight_knight.png',
  rare_moon_fairy: 'rare_moon_fairy.png',
  rare_golden_dragon: 'rare_golden_dragon.png',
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
  crop_goldapple: 'crop_goldapple.png',
  /* Phase 9 추가 — 🧺 가판대 · 🎆 축제 등불 · 🐾 펫 3종 */
  stall: 'stall.png',
  festival_lantern: 'festival_lantern.png',
  pet_fairy: 'pet_fairy.png',
  pet_shiba: 'pet_shiba.png',
  pet_duck: 'pet_duck.png'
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
  char_rabbit: { w: 30 },
  char_cat: { w: 40 },
  char_squirrel: { w: 38 },
  char_bear: { w: 34 },
  char_cactus: { w: 48 },
  char_duck: { w: 38 },
  char_frog: { w: 40 },
  rare_starlight_knight: { w: 41 },
  rare_moon_fairy: { w: 35 },
  rare_golden_dragon: { w: 40 },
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
  crop_goldapple: { w: 32 },
  stall: { w: 82 },
  festival_lantern: { w: 56 },
  pet_fairy: { w: 28 },
  pet_shiba: { w: 25 },
  pet_duck: { w: 20 }
};
/* 💎 보물찾기 상자 — UI 아이콘(ui_chest.png)을 월드에 그린다 (ART 고해상도 스프라이트 목록과 분리) */
const CHEST_ART = { img: new Image(), ready: false, vec: null };
function loadChestArt() {
  CHEST_ART.img.onload = () => { CHEST_ART.ready = true; if (isCartoon()) buildChestVec(); };
  CHEST_ART.img.src = '/assets/ui_chest.png';
}
function buildChestVec() {
  if (!CHEST_ART.ready || CHEST_ART.vec) return;
  CHEST_ART.vec = vectorizeImage(CHEST_ART.img, 4);
}
function drawChestArt(sx, sy, lift = 0, scale = 1) {
  if (!CHEST_ART.ready) return false;
  const useVec = isCartoon() && (CHEST_ART.vec || (buildChestVec(), CHEST_ART.vec));
  const src = useVec ? CHEST_ART.vec.canvas : CHEST_ART.img;
  const sw = src.width, sh = src.height;
  const pad = useVec ? CHEST_ART.vec.pad : 0;
  const cw = sw - pad * 2, ch = sh - pad * 2;
  const k = (46 * scale) / cw;
  ctx.drawImage(src, sx - (sw * k) / 2, sy + lift - sh * k + pad * k, sw * k, sh * k);
  return true;
}
function loadArt() {
  loadChestArt();
  for (const [key, file] of Object.entries(ART_DEF)) {
    const img = new Image();
    img.decoding = 'async';
    ART[key] = { img, ready: false, topTrim: 0, vec: null };
    img.onload = () => {
      // 머리·귀·모자 꼭대기가 실제로 시작하는 높이(위쪽 투명 여백 비율)를 미리 재 둔다
      ART[key].topTrim = measureTopTrim(img);
      ART[key].ready = true;
      if (isCartoon()) buildVectorSprite(key);
      if (key === 'greenhouse') buildGreenhouseHit();
      if (key.startsWith('char_') || key.startsWith('rare_')) { primeCharSprite(key); refreshCharPreviews(); }
    };
    img.src = '/assets/' + file;
  }
}

/* =========================================================
   🖼️ 화풍 엔진 — 모던 카툰 벡터 (런타임 벡터화)
   기존 3D 미니어처 클레이 PNG 는 그대로 두고, 화풍이 'cartoon' 일 때만
   다음 세 단계를 적은 캔버스를 만들어 쓴다.
     ① 채도·대비 보정 + 밝기 6단계 포스터라이즈 → 깔끔한 셀 채색
     ② 소벨 엣지 → 내부에 짙은 잉크 라인
     ③ 실루엣 팽창(24방향 스탬프) → 바깥에 굵고 선명한 잉크 윤곽선(패딩 포함)
   결과물({ canvas, pad, R })은 ART[key].vec 에 캐시한다.
   ========================================================= */
const VEC_INK = [29, 22, 15];   // #1d160f — 참고 이미지의 짙은 갈-검정 윤곽선
function vecGaussMask(mask, w, h, sigma) {
  // 이진 실루엣 마스크를 가우시안 블러 후 0.5 로 임계 — 팽창 전 가장자리를 매끈하게
  const rad = Math.max(1, Math.ceil(sigma * 2.5));
  const k = new Float32Array(rad * 2 + 1);
  let ks = 0;
  for (let i = -rad; i <= rad; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k[i + rad] = v; ks += v; }
  for (let i = 0; i < k.length; i++) k[i] /= ks;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -rad; i <= rad; i++) { const xx = x + i; if (xx >= 0 && xx < w) s += mask[row + xx] * k[i + rad]; }
      tmp[row + x] = s;
    }
  }
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -rad; i <= rad; i++) { const yy = y + i; if (yy >= 0 && yy < h) s += tmp[yy * w + x] * k[i + rad]; }
      out[row + x] = s > 0.5 ? 1 : 0;
    }
  }
  return out;
}
function vectorizeImage(img, Ropt) {
  const sw = img.naturalWidth || img.width, sh = img.naturalHeight || img.height;
  if (!sw || !sh) return null;
  const R = Ropt || Math.max(3, Math.min(9, Math.round(Math.min(sw, sh) * 0.026)));
  const pad = R + 2;
  const srcC = document.createElement('canvas'); srcC.width = sw; srcC.height = sh;
  const sg = srcC.getContext('2d', { willReadFrequently: true });
  sg.drawImage(img, 0, 0);
  let src;
  try { src = sg.getImageData(0, 0, sw, sh).data; } catch (e) { return null; }
  const n = sw * sh;
  const outRgb = new Float32Array(n * 3), lum = new Float32Array(n), maskF = new Float32Array(n);
  // ① 채색 보정(HSL) + 밝기 포스터라이즈 + ③ 마스크 추출
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const al = src[p + 3];
    if (al < 8) continue;
    const r = src[p] / 255, g = src[p + 1] / 255, b = src[p + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const l = (mx + mn) / 2, d = mx - mn;
    const s = d < 1e-6 ? 0 : d / (1 - Math.abs(2 * l - 1) + 1e-6);
    let h = 0;
    if (d > 1e-6) {
      if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = 2 + (b - r) / d; else h = 4 + (r - g) / d;
      h = ((h / 6) % 1 + 1) % 1;
    }
    const s2 = Math.min(1, s * 1.42);
    const l2 = clamp((l - 0.5) * 1.10 + 0.5 + 0.03, 0, 1);
    const q = (Math.floor(l2 * 6) + 0.55) / 6;
    const l3 = clamp(l2 * 0.5 + q * 0.5, 0, 1);
    const s3 = Math.min(1, s2 * (1 + 0.08 * (l3 - 0.5)));
    const c = (1 - Math.abs(2 * l3 - 1)) * s3, hp = h * 6, x = c * (1 - Math.abs(hp % 2 - 1)), m = l3 - c / 2;
    let rr = 0, gg = 0, bb = 0;
    if (hp < 1) { rr = c; gg = x; } else if (hp < 2) { rr = x; gg = c; } else if (hp < 3) { gg = c; bb = x; }
    else if (hp < 4) { gg = x; bb = c; } else if (hp < 5) { rr = x; bb = c; } else { rr = c; bb = x; }
    const i3 = i * 3;
    outRgb[i3] = rr + m; outRgb[i3 + 1] = gg + m; outRgb[i3 + 2] = bb + m;
    lum[i] = 0.299 * outRgb[i3] + 0.587 * outRgb[i3 + 1] + 0.114 * outRgb[i3 + 2];
    if (al > 89) maskF[i] = 1;              // alpha > 0.35
  }
  // ② 내부 윤곽선 — 부드러운 밝기(Sobel) 엣지를 짙은 잉크 라인으로
  const tmpL = new Float32Array(n), lumS = new Float32Array(n);
  for (let y = 0; y < sh; y++) {
    const row = y * sw;
    for (let x = 0; x < sw; x++) {
      const a0 = x > 0 ? lum[row + x - 1] : lum[row + x];
      const a2 = x < sw - 1 ? lum[row + x + 1] : lum[row + x];
      tmpL[row + x] = 0.22 * a0 + 0.56 * lum[row + x] + 0.22 * a2;
    }
  }
  for (let y = 0; y < sh; y++) {
    const row = y * sw, r0 = (y > 0 ? y - 1 : y) * sw, r2 = (y < sh - 1 ? y + 1 : y) * sw;
    for (let x = 0; x < sw; x++) lumS[row + x] = 0.22 * tmpL[r0 + x] + 0.56 * tmpL[row + x] + 0.22 * tmpL[r2 + x];
  }
  const edgeT = 0.13, edgeA = 0.82;
  const inkR = VEC_INK[0] / 255, inkG = VEC_INK[1] / 255, inkB = VEC_INK[2] / 255;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const i = y * sw + x;
      if (src[i * 4 + 3] < 128) continue;
      const xm = x > 0 ? x - 1 : x, xp = x < sw - 1 ? x + 1 : x, ym = (y > 0 ? y - 1 : y) * sw, yp = (y < sh - 1 ? y + 1 : y) * sw;
      const gx = (lumS[ym + xm] + 2 * lumS[y * sw + xm] + lumS[yp + xm]) - (lumS[ym + xp] + 2 * lumS[y * sw + xp] + lumS[yp + xp]);
      const gy = (lumS[ym + xm] + 2 * lumS[ym + x] + lumS[ym + xp]) - (lumS[yp + xm] + 2 * lumS[yp + x] + lumS[yp + xp]);
      const mag = Math.sqrt(gx * gx + gy * gy) / 4;
      const e = clamp((mag - edgeT) / (edgeT * 1.6), 0, 1) * edgeA;
      if (e > 0.01) {
        const k = 1 - e, i3 = i * 3;
        outRgb[i3] = outRgb[i3] * k + inkR * e;
        outRgb[i3 + 1] = outRgb[i3 + 1] * k + inkG * e;
        outRgb[i3 + 2] = outRgb[i3 + 2] * k + inkB * e;
      }
    }
  }
  // 채색 레이어 캔버스
  const fillC = document.createElement('canvas'); fillC.width = sw; fillC.height = sh;
  const fg = fillC.getContext('2d');
  const fimg = fg.createImageData(sw, sh);
  const fd = fimg.data;
  for (let i = 0; i < n; i++) {
    fd[i * 4] = Math.round(clamp(outRgb[i * 3], 0, 1) * 255);
    fd[i * 4 + 1] = Math.round(clamp(outRgb[i * 3 + 1], 0, 1) * 255);
    fd[i * 4 + 2] = Math.round(clamp(outRgb[i * 3 + 2], 0, 1) * 255);
    fd[i * 4 + 3] = src[i * 4 + 3];
  }
  fg.putImageData(fimg, 0, 0);
  // 실루엣 마스크(가우시안 스무딩 → 임계)와 잉크 실루엣
  const mask = vecGaussMask(maskF, sw, sh, Math.max(0.8, R * 0.30));
  const maskC = document.createElement('canvas'); maskC.width = sw; maskC.height = sh;
  const mg = maskC.getContext('2d');
  const mimg = mg.createImageData(sw, sh);
  for (let i = 0; i < n; i++) if (mask[i]) mimg.data[i * 4 + 3] = 255;
  mg.putImageData(mimg, 0, 0);
  const inkC = document.createElement('canvas'); inkC.width = sw; inkC.height = sh;
  const ig = inkC.getContext('2d');
  ig.drawImage(maskC, 0, 0);
  ig.globalCompositeOperation = 'source-in';
  ig.fillStyle = `rgb(${VEC_INK[0]},${VEC_INK[1]},${VEC_INK[2]})`;
  ig.fillRect(0, 0, sw, sh);
  // 최종 캔버스(패딩 포함) — ③ 바깥 윤곽선 → 채색 → 안쪽 경계 마무리
  const out = document.createElement('canvas'); out.width = sw + pad * 2; out.height = sh + pad * 2;
  const og = out.getContext('2d');
  og.imageSmoothingEnabled = true;
  og.drawImage(inkC, pad, pad);
  const STAMPS = 24;
  for (let k = 0; k < STAMPS; k++) {
    const th = (k / STAMPS) * Math.PI * 2;
    og.drawImage(inkC, pad + Math.cos(th) * R, pad + Math.sin(th) * R);
  }
  og.drawImage(fillC, pad, pad);
  // 실루엣 안쪽 경계 1px 를 살짝 어둡게 — 윤곽선이 더 또렷해진다
  const edgeC = document.createElement('canvas'); edgeC.width = sw; edgeC.height = sh;
  const eg = edgeC.getContext('2d');
  eg.drawImage(maskC, 0, 0);
  eg.globalCompositeOperation = 'destination-out';
  eg.drawImage(maskC, 1, 0); eg.drawImage(maskC, -1, 0); eg.drawImage(maskC, 0, 1); eg.drawImage(maskC, 0, -1);
  eg.globalCompositeOperation = 'source-in';
  eg.fillStyle = `rgb(${VEC_INK[0]},${VEC_INK[1]},${VEC_INK[2]})`;
  eg.fillRect(0, 0, sw, sh);
  og.save(); og.globalAlpha = 0.5; og.drawImage(edgeC, pad, pad); og.restore();
  return { canvas: out, pad, R, w: sw, h: sh, ready: true };
}
function buildVectorSprite(key) {
  const a = ART[key];
  if (!a || !a.ready) return;
  if (a.vec && a.vec.ready) return;
  const v = vectorizeImage(a.img);
  if (v) a.vec = v;
}
function syncVectorSprites() {
  let n = 0;
  for (const key of Object.keys(ART)) {
    if (ART[key] && ART[key].ready) {
      if (!ART[key].vec || !ART[key].vec.ready) buildVectorSprite(key);
      if (ART[key].vec && ART[key].vec.ready) n++;
    }
  }
  if (CHEST_ART.ready) buildChestVec();
  return n;
}
/** 이미지 맨 위의 투명 여백 비율(0~1) — 불투명 픽셀이 실제로 시작하는 첫 줄 */
function measureTopTrim(img) {
  try {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    if (!iw || !ih) return 0;
    const w = Math.min(96, iw), h = Math.max(1, Math.round(w * ih / iw));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++) {
      let n = 0;
      for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24 && ++n >= 2) return y / h;
    }
  } catch (e) { /* 캔버스로 잴 수 없으면 투명 여백 없음으로 본다 */ }
  return 0;
}
function artTopTrim(key) {
  const a = ART[key];
  if (!a) return 0;
  const base = a.topTrim || 0;
  // 카툰 벡터 모드는 바깥 윤곽선(R px)이 머리 위로 더 나오므로 그만큼 위 여백을 줄인다
  if (isCartoon() && a.vec && a.vec.ready && a.vec.h) return clamp(base - a.vec.R / a.vec.h, 0, 1);
  return base;
}
/** 바닥 기준점(baseY)에 선 스프라이트의 실제 머리 꼭대기(월드 Y) — drawWalkSprite 의 상체는 baseY - h + 0.9 에서 시작한다 */
const WALK_TOP_PAD = 0.9;
function walkerHeadTop(h, baseY, trim) {
  return baseY - (h || 0) * (1 - (trim || 0)) + WALK_TOP_PAD;
}
function artReady(key) { return !!(ART[key] && ART[key].ready); }
/** 화풍별 스프라이트 그리기 정보 — 3D 디오라마: 원본 PNG · 모던 카툰 벡터: 벡터화 캔버스(윤곽선 패딩 포함)
 *  w/h = 패딩 포함 전체 그리기 크기 · baseDy = 패딩만큼 내려간 바닥 보정 · contentH = 원본(내용) 높이 */
function artDrawInfo(key, scale = 1) {
  const size = ART_SIZE[key] || { w: 40 };
  const contentW = size.w * scale;
  const a = ART[key];
  if (!a || !a.ready) return null;
  if (isCartoon() && a.vec && a.vec.ready) {
    const sw = a.vec.canvas.width, sh = a.vec.canvas.height, pad = a.vec.pad;
    const cw = sw - pad * 2, ch = sh - pad * 2;
    const k = contentW / cw;
    return { src: a.vec.canvas, w: sw * k, h: sh * k, baseDy: pad * k, contentH: ch * k, aspect: ch / cw };
  }
  const aspect = a.img.height / a.img.width;
  return { src: a.img, w: contentW, h: contentW * aspect, baseDy: 0, contentH: contentW * aspect, aspect };
}
function artAspect(key) {
  const info = artDrawInfo(key, 1);
  return info ? info.aspect : 1.2;
}
/** 에셋을 바닥 기준점(sx, sy)에 그린다. lift = 바닥에서 띄울 픽셀 */
function drawArt(key, sx, sy, lift = 0, scale = 1) {
  const info = artDrawInfo(key, scale);
  if (!info) return false;
  ctx.drawImage(info.src, sx - info.w / 2, sy - info.h + info.baseDy + lift, info.w, info.h);
  return true;
}
function artHeight(key, scale = 1) {
  const info = artDrawInfo(key, scale);
  return info ? info.contentH : 34;
}

/** 바닥 접지 그림자 — 부드러운 타원 (다이오라마 느낌). g 를 주면 그 캔버스에 그린다(기본: 현재 장면 ctx) */
function groundShadow(sx, sy, rx, ry, alpha = 0.26, g2 = ctx) {
  const g = g2.createRadialGradient(sx, sy, 0, sx, sy, Math.max(rx, ry));
  g.addColorStop(0, `rgba(46,32,18,${alpha})`);
  g.addColorStop(0.6, `rgba(46,32,18,${alpha * 0.45})`);
  g.addColorStop(1, 'rgba(46,32,18,0)');
  g2.save();
  g2.translate(sx, sy);
  g2.scale(1, Math.max(0.25, ry / Math.max(1, rx)));
  g2.translate(-sx, -sy);
  g2.fillStyle = g;
  g2.beginPath();
  g2.arc(sx, sy, Math.max(rx, ry), 0, Math.PI * 2);
  g2.fill();
  g2.restore();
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
  slime: 'char_slime', mushroom: 'char_mushroom', fox: 'char_fox',
  rabbit: 'char_rabbit', cat: 'char_cat', squirrel: 'char_squirrel', bear: 'char_bear',
  cactus: 'char_cactus', duck: 'char_duck', frog: 'char_frog',
  starlight_knight: 'rare_starlight_knight', moon_fairy: 'rare_moon_fairy', golden_dragon: 'rare_golden_dragon'
};
/* 인게임 표시 높이 (월드 단위) — 부드러운 3D 피규어라 사람은 조금 크게 */
const CHAR_SIZE = { gardener: 47, florist: 46, traveler: 47, leaf: 38, slime: 34, mushroom: 37, fox: 31, rabbit: 40, cat: 32, squirrel: 36, bear: 40, cactus: 37, duck: 33, frog: 32, starlight_knight: 49, moon_fairy: 47, golden_dragon: 43 };
const CHAR_WORK_H = 132;  // 색 변환 작업 해상도(세로)
/* 사람이 아닌 귀여운 생물 스프라이트 — 몸 전체 색을 바꿔도 윤곽 밖으로 번지지 않는다 */
const CREATURE_SPRITES = new Set(['char_slime', 'char_mushroom', 'char_fox', 'char_leaf', 'char_rabbit', 'char_cat', 'char_squirrel', 'char_bear', 'char_cactus', 'char_duck', 'char_frog']);
/* 5% 히든 레어 — 원본 특유의 색(별빛·달빛·황금)을 지키기 위해 피부/옷 색 변환을 하지 않는다 */
const RARE_SPRITES = new Set(['rare_starlight_knight', 'rare_moon_fairy', 'rare_golden_dragon']);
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
  // 모던 카툰 벡터 모드에서는 벡터화 캔버스(윤곽선 포함)를 작업 원본으로 쓴다
  const useVec = isCartoon() && a.vec && a.vec.ready;
  const base = useVec ? a.vec.canvas : a.img;
  const bw = useVec ? a.vec.canvas.width : a.img.width, bh = useVec ? a.vec.canvas.height : a.img.height;
  const h = CHAR_WORK_H;
  const w = Math.max(1, Math.round(h * bw / bh));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in g) g.imageSmoothingQuality = 'high';
  g.drawImage(base, 0, 0, w, h);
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

/** 화풍이 바뀌면 캐릭터 작업 캐시를 새 화풍으로 다시 만든다 (미리보기 포함) */
function resetCharSprites() {
  for (const k of Object.keys(CHAR_PRIME)) delete CHAR_PRIME[k];
  CHAR_CACHE.clear();
  CHAR_ANIM_CACHE.clear();   // 화풍이 바뀌면 프레임 세트도 새 원본으로 다시 만든다
  for (const key of Object.keys(ART)) {
    if ((key.startsWith('char_') || key.startsWith('rare_')) && ART[key] && ART[key].ready) primeCharSprite(key);
  }
  refreshCharPreviews();
}

function charSprite(style, cfg) {
  const name = CHAR_STYLE[style] || 'char_traveler';
  const prime = CHAR_PRIME[name];
  if (!prime) return null;
  // 레어 외형은 어떤 피부/옷 조합에서도 고유한 원본 색을 그대로 유지한다
  if (RARE_SPRITES.has(name)) return prime.canvas;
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

/* =========================================================================
   🎞️ 캐릭터 멀티프레임 절차 애니메이션 (메시 워프 — 파일 추가 없음)
   -------------------------------------------------------------------------
   · 색 변환이 끝난 스프라이트 캔버스(작업 해상도 132px)에서 8프레임 걷기 ·
     8프레임 대기 · 4프레임 방향 전환 프레임을 한 번만 만들어 캐시한다.
   · 절차: 캐릭터별 관절 리그(정규화 좌표)를 정의하고, 스프라이트를 격자
     삼각형으로 나눠 각 정점을 부드럽게 변위시킨다 → 몸통·머리·팔·다리
     (꼬리·귀·날개·망토·치마)가 이음새 없이 이어져 움직인다.
   · 체형 원형(archetype):
       biped  — 두발 사람형·인간형 동물 (관절 리그 + 선택: 귀·꼬리·날개·망토·치마·소품)
       quad   — 네발 동물형 (fox · cat)
       blob   — 젤리형 (slime: 통통 튀며 좌우로 출렁)
       plant  — 화분 식물형 (cactus: 화분은 고정, 몸통·잎·꽃·팔이 흔들)
     리그의 점 위치·움직임 세기(stride·lift·arm·ear·tail·wing·cape·hop …)를
     외형마다 따로 지정해 몸 비율에 맞는 자연스러운 걸음·대기를 만든다.
   · 플레이어 17종(일반 14 + 희귀 3) + 마을 주민 NPC 13종(템플릿 16종) 전부 적용.
   · CHAR_ANIM 에 없는 외형은 기존 통째 바운스·기울기·착지 스쿼시·그림자
     애니메이션(7331843)을 그대로 쓴다.
   · 색(피부/옷) 변환은 원본 캔버스에 이미 적용돼 있으므로, 조합별 캔버스마다
     프레임을 만든다(Map LRU 캐시 — 오래 안 쓴 세트부터 비워 메모리 상한 유지).
   ========================================================================= */
function caSeed(R) {
  const P = {};
  for (const k in R) P[k] = [R[k][0], R[k][1], 0, 0];
  return P;
}
function caSet(P, k, dx, dy) { if (P[k]) { P[k][2] = dx; P[k][3] = dy; } }
const CA_EARLIKE = ['earL', 'earR', 'antL', 'antR', 'bow'];

/* ── 두발 사람형·인간형 동물: 걷기(다리 번갈이 + 팔 스윙 + 바운스) · 대기(호흡·두리번) · 전환 ── */
function charAnimBipedPose(mode, i, n, R, O = {}) {
  const th = (i / n) * Math.PI * 2;
  const S = Math.sin(th), C = Math.cos(th), C2 = Math.cos(th * 2);
  const P = caSeed(R);
  const v = (k, d) => (O[k] == null ? d : O[k]);
  const stride = v('stride', 0.070), liftA = v('lift', 0.055), bounce = v('bounce', 0.020), swayA = v('sway', 0.013);
  const armL = v('armL', 1), armR = v('armR', 1), headA = v('head', 1), topA = v('topA', 1), topSway = v('topSway', 0);
  const earA = v('ear', 0), tailA = v('tail', 0), wingA = v('wing', 0), capeA = v('cape', 0), skirtA = v('skirt', 0), hopA = v('hop', 0);
  if (mode === 'walk') {
    const bob = -bounce * C2;
    const sway = swayA * S;
    const hopY = hopA ? -hopA * Math.max(0, Math.sin(th)) : 0;
    const fLdx = stride * S, fRdx = -stride * S;
    const fLdy = -liftA * Math.max(0, C), fRdy = -liftA * Math.max(0, -C);
    caSet(P, 'footL', fLdx, fLdy + hopY * 0.6); caSet(P, 'footR', fRdx, fRdy + hopY * 0.6);
    caSet(P, 'kneeL', fLdx * 0.5, fLdy * 0.55 + hopY * 0.8); caSet(P, 'kneeR', fRdx * 0.5, fRdy * 0.55 + hopY * 0.8);
    caSet(P, 'hip', -sway, bob * 0.9 + hopY);
    caSet(P, 'belly', -sway * 0.8, bob * 1.05 + hopY);
    caSet(P, 'shL', sway * 0.7, bob * 1.15 + hopY); caSet(P, 'shR', sway * 0.7, bob * 1.15 + hopY);
    const hDx = (sway * 0.9 - S * 0.006) * headA;
    const hDy = (bob * 1.35 + 0.003 * C2) * headA + hopY;
    caSet(P, 'head', hDx, hDy);
    caSet(P, 'top', hDx * (1 + 0.10 * topA) + topSway * Math.sin(th - 0.6), hDy * (1 + 0.15 * topA) + topSway * 0.35 * Math.sin(2 * th - 0.4));
    const hldx = -stride * 0.95 * S * armL, hrdx = stride * 0.65 * S * armR;
    const hldy = (0.018 * Math.max(0, C)) * armL + bob * 0.6 + hopY * 0.9;
    const hrdy = (0.016 * Math.max(0, -C)) * armR + bob * 0.6 + hopY * 0.9;
    caSet(P, 'handL', hldx, hldy); caSet(P, 'handR', hrdx, hrdy);
    caSet(P, 'propL', hldx, hldy); caSet(P, 'propR', hrdx, hrdy);
    for (const k of CA_EARLIKE) {
      if (!P[k]) continue;
      P[k][2] = hDx + earA * Math.sin(th - 0.4);
      P[k][3] = hDy + earA * 0.45 * Math.sin(2 * th + 0.8);
    }
    if (P.tailB) {
      caSet(P, 'tailB', tailA * 0.045 * Math.sin(th + 1.0), bob * 0.8 + hopY * 0.8);
      caSet(P, 'tailM', tailA * 0.085 * Math.sin(th + 1.0), bob * 0.9 + tailA * 0.020 * Math.sin(2 * th + 0.5) + hopY * 0.7);
      caSet(P, 'tailT', tailA * 0.13 * Math.sin(th + 1.0), bob + tailA * 0.034 * Math.sin(2 * th + 0.5) + hopY * 0.6);
    }
    if (P.wingL || P.wingLT) {
      const fl = 0.5 + 0.5 * Math.sin(th - 0.6);
      caSet(P, 'wingL', sway * 0.5, bob * 1.1 + hopY); caSet(P, 'wingR', sway * 0.5, bob * 1.1 + hopY);
      caSet(P, 'wingLT', -wingA * fl, -wingA * 0.7 * fl + bob * 0.9 + hopY);
      caSet(P, 'wingRT', wingA * fl, -wingA * 0.7 * fl + bob * 0.9 + hopY);
    }
    if (P.capeL || P.capeR) {
      const fl = 0.5 + 0.5 * Math.sin(th - 0.9);
      caSet(P, 'capeL', -capeA * fl - sway * 0.4, -capeA * 0.3 * fl + bob * 0.6 + hopY * 0.8);
      caSet(P, 'capeR', capeA * fl - sway * 0.4, -capeA * 0.3 * fl + bob * 0.6 + hopY * 0.8);
    }
    if (P.skirtL || P.skirtR) {
      const sk = skirtA * Math.sin(th + 0.5);
      caSet(P, 'skirtL', sk - sway * 0.3, bob * 0.5 + hopY * 0.4); caSet(P, 'skirtR', sk - sway * 0.3, bob * 0.5 + hopY * 0.4);
    }
  } else if (mode === 'idle') {
    const br = Math.sin(th), lk = Math.cos(th);
    caSet(P, 'hip', 0.005 * lk, 0.006 * br);
    caSet(P, 'belly', 0, 0.010 * br);
    caSet(P, 'shL', 0.003 * lk, 0.011 * br); caSet(P, 'shR', 0.003 * lk, 0.011 * br);
    const hDx = 0.020 * lk * headA, hDy = (0.014 * br + 0.002) * headA;
    caSet(P, 'head', hDx, hDy);
    caSet(P, 'top', hDx * (1 + 0.15 * topA) + topSway * 0.6 * Math.sin(th - 0.5), hDy + topSway * 0.25 * br);
    caSet(P, 'handL', 0.004 * lk * armL, 0.005 * Math.sin(th + 0.5) * armL);
    caSet(P, 'handR', 0.004 * lk * armR, 0.005 * Math.sin(th + 0.9) * armR);
    caSet(P, 'propL', P.handL ? P.handL[2] : 0, P.handL ? P.handL[3] : 0);
    caSet(P, 'propR', P.handR ? P.handR[2] : 0, P.handR ? P.handR[3] : 0);
    for (const k of CA_EARLIKE) if (P[k]) { P[k][2] = hDx + earA * 0.6 * Math.sin(th + 0.5); P[k][3] = hDy; }
    if (P.tailB) {
      caSet(P, 'tailB', tailA * 0.03 * Math.sin(th + 0.4), 0);
      caSet(P, 'tailM', tailA * 0.06 * Math.sin(th + 0.4), tailA * 0.014 * br);
      caSet(P, 'tailT', tailA * 0.09 * Math.sin(th + 0.4), tailA * 0.02 * br);
    }
    if (P.wingL) {
      const fl = 0.5 + 0.5 * Math.sin(th - 0.4);
      caSet(P, 'wingL', 0, 0.004 * br); caSet(P, 'wingR', 0, 0.004 * br);
      caSet(P, 'wingLT', -wingA * 0.5 * fl, -wingA * 0.35 * fl); caSet(P, 'wingRT', wingA * 0.5 * fl, -wingA * 0.35 * fl);
    }
    if (P.capeL) {
      const fl = 0.5 + 0.5 * Math.sin(th - 0.6);
      caSet(P, 'capeL', -capeA * 0.5 * fl, 0); caSet(P, 'capeR', capeA * 0.5 * fl, 0);
    }
    if (P.skirtL) { caSet(P, 'skirtL', 0.004 * lk, 0.004 * br); caSet(P, 'skirtR', 0.004 * lk, 0.004 * br); }
  } else { /* turn — 방향을 바꿀 때 좌우로 몸을 실으며 두 발을 번갈아 딛는다 */
    const k = i / Math.max(1, n - 1), lf = Math.sin(k * Math.PI);
    caSet(P, 'hip', 0.016 * lf, 0.004 * lf);
    caSet(P, 'belly', 0.014 * lf, 0);
    const hDx = 0.028 * lf * headA, hDy = -0.007 * lf * headA;
    caSet(P, 'head', hDx, hDy);
    caSet(P, 'top', 0.032 * lf * (0.5 + 0.5 * headA) + topSway * lf, -0.008 * lf * (0.5 + 0.5 * headA));
    caSet(P, 'shL', 0, -0.006 * lf); caSet(P, 'shR', 0, -0.006 * lf);
    caSet(P, 'handL', -0.02 * lf * armL, 0); caSet(P, 'handR', 0.02 * lf * armR, 0);
    caSet(P, 'propL', -0.02 * lf * armL, 0); caSet(P, 'propR', 0.02 * lf * armR, 0);
    caSet(P, 'footL', -0.028 * lf, -(i === 1 ? 0.036 : 0.01 * lf));
    caSet(P, 'footR', 0.028 * lf, -(i === 2 ? 0.036 : 0.01 * lf));
    caSet(P, 'kneeL', P.footL[2] * 0.5, P.footL[3] * 0.55); caSet(P, 'kneeR', P.footR[2] * 0.5, P.footR[3] * 0.55);
    for (const k2 of CA_EARLIKE) if (P[k2]) { P[k2][2] = hDx + earA * 0.4 * lf; P[k2][3] = hDy; }
    if (P.tailB) {
      caSet(P, 'tailB', -tailA * 0.03 * lf, 0); caSet(P, 'tailM', -tailA * 0.055 * lf, 0); caSet(P, 'tailT', -tailA * 0.08 * lf, 0);
    }
    if (P.wingL) {
      caSet(P, 'wingLT', -wingA * 0.6 * lf, -wingA * 0.4 * lf); caSet(P, 'wingRT', wingA * 0.6 * lf, -wingA * 0.4 * lf);
    }
    if (P.capeL) { caSet(P, 'capeL', -capeA * 0.6 * lf, 0); caSet(P, 'capeR', capeA * 0.6 * lf, 0); }
    if (P.skirtL) { caSet(P, 'skirtL', -0.008 * lf, 0); caSet(P, 'skirtR', 0.008 * lf, 0); }
  }
  return Object.values(P);
}

/* ── 네발 동물형: 대각선 쌍 트로트 · 머리/귀/꼬리 흔들림 ── */
function charAnimQuadPose(mode, i, n, R, O = {}) {
  const th = (i / n) * Math.PI * 2;
  const S = Math.sin(th), C = Math.cos(th), C2 = Math.cos(th * 2);
  const P = caSeed(R);
  const v = (k, d) => (O[k] == null ? d : O[k]);
  const stride = v('stride', 0.060), liftA = v('lift', 0.052), bounce = v('bounce', 0.020), headA = v('head', 1);
  const earA = v('ear', 1), tailA = v('tail', 1);
  if (mode === 'walk') {
    /* 대각선 쌍(앞왼발+뒤오른발 / 앞오른발+뒤왼발)이 번갈아 — 포유류의 트로트 걸음 */
    const bob = -bounce * C2;
    const aDx = stride * S, aLift = -liftA * Math.max(0, C);
    const bDx = -stride * S, bLift = -liftA * Math.max(0, -C);
    caSet(P, 'fpL', aDx, aLift); caSet(P, 'bpR', aDx, aLift);
    caSet(P, 'fpR', bDx, bLift); caSet(P, 'bpL', bDx, bLift);
    caSet(P, 'fkL', aDx * 0.5, aLift * 0.55); caSet(P, 'bkR', aDx * 0.5, aLift * 0.55);
    caSet(P, 'fkR', bDx * 0.5, bLift * 0.55); caSet(P, 'bkL', bDx * 0.5, bLift * 0.55);
    caSet(P, 'chest', 0.008 * S * headA, bob * 1.05);
    caSet(P, 'belly', 0, bob * 1.1); caSet(P, 'hip', 0, bob * 0.9);
    const fDx = 0.016 * S * headA, fDy = bob * 1.4 + 0.005 * Math.sin(2 * th + 0.6) * headA;
    caSet(P, 'face', fDx, fDy); caSet(P, 'headTop', fDx, fDy * 1.1);
    caSet(P, 'earL', fDx + earA * (0.010 * S + 0.006 * C2), fDy);
    caSet(P, 'earR', fDx + earA * (0.010 * S - 0.006 * C2), fDy);
    caSet(P, 'tailBase', tailA * 0.045 * Math.sin(th + 1.0), bob * 0.8);
    caSet(P, 'tailMid', tailA * 0.085 * Math.sin(th + 1.0), bob * 0.9 + tailA * 0.020 * Math.sin(2 * th + 0.5));
    caSet(P, 'tailTip', tailA * 0.13 * Math.sin(th + 1.0), bob + tailA * 0.034 * Math.sin(2 * th + 0.5));
  } else if (mode === 'idle') {
    const br = Math.sin(th), lk = Math.cos(th);
    caSet(P, 'chest', 0, 0.010 * br); caSet(P, 'belly', 0, 0.009 * br); caSet(P, 'hip', 0, 0.004 * br);
    const fDx = 0.016 * lk * headA, fDy = (0.012 * br + 0.001) * headA;
    caSet(P, 'face', fDx, fDy); caSet(P, 'headTop', 0.010 * lk * headA, 0.008 * br);
    caSet(P, 'earL', earA * (0.012 * lk + ((i === 5 || i === 6) ? 0.018 : 0)), 0.008 * br);
    caSet(P, 'earR', earA * 0.012 * lk, 0.008 * br);
    caSet(P, 'tailBase', tailA * 0.03 * Math.sin(th + 0.4), 0);
    caSet(P, 'tailMid', tailA * 0.06 * Math.sin(th + 0.4), tailA * 0.014 * br);
    caSet(P, 'tailTip', tailA * 0.09 * Math.sin(th + 0.4), tailA * 0.02 * br);
  } else { /* turn — 머리와 꼬리가 먼저 돌고 네 발이 잇달아 딛는다 */
    const k = i / Math.max(1, n - 1), lf = Math.sin(k * Math.PI);
    caSet(P, 'face', 0.035 * lf * headA, -0.006 * lf * headA);
    caSet(P, 'headTop', 0.03 * lf * headA, -0.005 * lf * headA);
    caSet(P, 'earL', 0.03 * lf * earA, 0); caSet(P, 'earR', 0.035 * lf * earA, 0);
    caSet(P, 'chest', 0.015 * lf, 0.005 * lf);
    caSet(P, 'fpL', -0.03 * lf, -(i === 1 ? 0.035 : 0.008 * lf)); caSet(P, 'bpR', -0.03 * lf, -(i === 1 ? 0.03 : 0.008 * lf));
    caSet(P, 'fpR', 0.03 * lf, -(i === 2 ? 0.035 : 0.008 * lf)); caSet(P, 'bpL', 0.03 * lf, -(i === 2 ? 0.03 : 0.008 * lf));
    caSet(P, 'tailBase', -tailA * 0.03 * lf, 0); caSet(P, 'tailMid', -tailA * 0.055 * lf, 0); caSet(P, 'tailTip', -tailA * 0.08 * lf, 0);
  }
  return Object.values(P);
}

/* ── 젤리형(slime): 다리 없이 통통 튀고, 착지 때 눌리며 좌우로 출렁 · 새싹 잎이 늦게 따라 흔들 ── */
function charAnimBlobPose(mode, i, n, R, O = {}) {
  const th = (i / n) * Math.PI * 2;
  const S = Math.sin(th), C2 = Math.cos(th * 2);
  const P = caSeed(R);
  const v = (k, d) => (O[k] == null ? d : O[k]);
  const hopA = v('hop', 0.030), squash = v('squash', 0.026), bulge = v('bulge', 0.030), tiltA = v('tilt', 0.020), leafA = v('leaf', 0.030);
  if (mode === 'walk') {
    const contact = 0.5 + 0.5 * C2;                    // 0 = 공중 정점, 1 = 착지 순간
    const hopY = -hopA * Math.max(0, Math.sin(th));     // 한 걸음에 한 번 통통
    const tilt = tiltA * S;
    const sq = squash * contact;
    caSet(P, 'top', tilt, hopY + sq);
    caSet(P, 'topL', tilt * 0.9 - bulge * contact, hopY * 0.95 + sq * 0.85);
    caSet(P, 'topR', tilt * 0.9 + bulge * contact, hopY * 0.95 + sq * 0.85);
    caSet(P, 'sideL', tilt * 0.5 - bulge * contact * 1.15, hopY * 0.85 + sq * 0.45);
    caSet(P, 'sideR', tilt * 0.5 + bulge * contact * 1.15, hopY * 0.85 + sq * 0.45);
    caSet(P, 'botL', -bulge * contact * 0.55, hopY); caSet(P, 'botR', bulge * contact * 0.55, hopY);
    caSet(P, 'eyeL', tilt * 0.85, hopY + sq * 0.9); caSet(P, 'eyeR', tilt * 0.85, hopY + sq * 0.9);
    const lag = Math.sin(th - 0.8);
    caSet(P, 'stem', tilt * 1.3 - leafA * 0.7 * lag, hopY + sq * 0.4);
    caSet(P, 'sproutL', tilt * 1.7 - leafA * (0.5 + 0.6 * lag), hopY * 0.9 + leafA * 0.4 * Math.sin(2 * th - 0.3));
    caSet(P, 'sproutR', tilt * 1.7 + leafA * (0.5 + 0.6 * lag), hopY * 0.9 - leafA * 0.4 * Math.sin(2 * th - 0.3));
  } else if (mode === 'idle') {
    const br = Math.sin(th), lk = Math.cos(th);
    caSet(P, 'top', 0.008 * lk, 0.012 * br);
    caSet(P, 'topL', -0.006 * br + 0.006 * lk, 0.010 * br); caSet(P, 'topR', 0.006 * br + 0.006 * lk, 0.010 * br);
    caSet(P, 'sideL', -0.008 * br, 0.005 * br); caSet(P, 'sideR', 0.008 * br, 0.005 * br);
    caSet(P, 'botL', -0.004 * br, 0); caSet(P, 'botR', 0.004 * br, 0);
    caSet(P, 'eyeL', 0.007 * lk, 0.010 * br); caSet(P, 'eyeR', 0.007 * lk, 0.010 * br);
    caSet(P, 'stem', 0.012 * lk - leafA * 0.5 * Math.sin(th - 0.6), 0.008 * br);
    caSet(P, 'sproutL', 0.016 * lk - leafA * 0.7 * Math.sin(th - 0.7), 0.006 * br + leafA * 0.25 * Math.sin(2 * th - 0.2));
    caSet(P, 'sproutR', 0.016 * lk + leafA * 0.7 * Math.sin(th - 0.7), 0.006 * br - leafA * 0.25 * Math.sin(2 * th - 0.2));
  } else {
    const k = i / Math.max(1, n - 1), lf = Math.sin(k * Math.PI);
    caSet(P, 'top', 0.030 * lf, -0.008 * lf);
    caSet(P, 'topL', 0.022 * lf, -0.004 * lf); caSet(P, 'topR', 0.030 * lf, -0.004 * lf);
    caSet(P, 'sideL', 0.010 * lf, 0); caSet(P, 'sideR', 0.020 * lf, 0);
    caSet(P, 'botL', 0.005 * lf, 0); caSet(P, 'botR', 0.010 * lf, 0);
    caSet(P, 'eyeL', 0.026 * lf, -0.006 * lf); caSet(P, 'eyeR', 0.026 * lf, -0.006 * lf);
    caSet(P, 'stem', 0.038 * lf, -0.006 * lf);
    caSet(P, 'sproutL', 0.050 * lf, -0.008 * lf); caSet(P, 'sproutR', 0.058 * lf, -0.008 * lf);
  }
  return Object.values(P);
}

/* ── 화분 식물형(cactus): 화분은 뿌리처럼 고정, 몸통·가시팔·잎·꽃이 좌우로 흔들 ── */
function charAnimPlantPose(mode, i, n, R, O = {}) {
  const th = (i / n) * Math.PI * 2;
  const S = Math.sin(th);
  const P = caSeed(R);
  const v = (k, d) => (O[k] == null ? d : O[k]);
  const swayA = v('sway', 0.022), armA = v('arm', 0.016), leafA = v('leaf', 0.012), flowerA = v('flower', 0.014), bobA = v('bounce', 0.006);
  if (mode === 'walk') {
    const sway = swayA * S;
    const armL = Math.max(0, Math.sin(th)), armR = Math.max(0, Math.sin(th + Math.PI));
    const bob = -bobA * Math.abs(Math.sin(th));
    caSet(P, 'base', sway * 0.2, 0);
    caSet(P, 'mid', sway * 0.65, bob * 0.5);
    caSet(P, 'top', sway, bob); caSet(P, 'eyeL', sway * 0.9, bob); caSet(P, 'eyeR', sway * 0.9, bob);
    caSet(P, 'armL', -armA * 0.5 * armL + sway * 0.5, -armA * armL + bob * 0.5);
    caSet(P, 'armR', armA * 0.5 * armR + sway * 0.5, -armA * armR + bob * 0.5);
    caSet(P, 'leafL', -leafA * (0.4 + 0.7 * Math.sin(th - 0.5)) + sway * 0.7, -leafA * 0.4 * Math.abs(Math.sin(th - 0.5)) + bob);
    caSet(P, 'leafR', leafA * (0.4 + 0.7 * Math.sin(th - 0.5)) + sway * 0.7, -leafA * 0.4 * Math.abs(Math.sin(th - 0.5)) + bob);
    caSet(P, 'flower', sway * 1.5 + flowerA * Math.sin(th - 0.8), -flowerA * 0.5 * Math.abs(Math.sin(th - 0.8)) + bob);
  } else if (mode === 'idle') {
    const br = Math.sin(th), lk = Math.cos(th);
    const sway = swayA * 0.5 * lk;
    caSet(P, 'base', sway * 0.2, 0); caSet(P, 'mid', sway * 0.6, 0.003 * br); caSet(P, 'top', sway, 0.006 * br);
    caSet(P, 'eyeL', sway * 0.9, 0.006 * br); caSet(P, 'eyeR', sway * 0.9, 0.006 * br);
    caSet(P, 'armL', -armA * 0.35 * (0.5 + 0.5 * Math.sin(th - 0.3)) + sway * 0.4, -armA * 0.3 * Math.sin(th - 0.3));
    caSet(P, 'armR', armA * 0.35 * (0.5 + 0.5 * Math.sin(th - 0.3)) + sway * 0.4, armA * 0.3 * Math.sin(th - 0.3));
    caSet(P, 'leafL', -leafA * 0.4 * Math.sin(th - 0.4) + sway * 0.6, leafA * 0.25 * br);
    caSet(P, 'leafR', leafA * 0.4 * Math.sin(th - 0.4) + sway * 0.6, -leafA * 0.25 * br);
    caSet(P, 'flower', sway * 1.3 + flowerA * 0.6 * Math.sin(th - 0.5), flowerA * 0.3 * br);
  } else {
    const k = i / Math.max(1, n - 1), lf = Math.sin(k * Math.PI);
    const sway = 0.032 * lf;
    caSet(P, 'base', sway * 0.25, 0); caSet(P, 'mid', sway * 0.65, -0.003 * lf); caSet(P, 'top', sway, -0.008 * lf);
    caSet(P, 'eyeL', sway * 0.9, -0.006 * lf); caSet(P, 'eyeR', sway * 0.9, -0.006 * lf);
    caSet(P, 'armL', -armA * 0.7 * lf + sway * 0.5, -armA * 0.5 * lf); caSet(P, 'armR', armA * 0.7 * lf + sway * 0.5, -armA * 0.5 * lf);
    caSet(P, 'leafL', -leafA * 1.2 * lf + sway * 0.6, -leafA * 0.4 * lf); caSet(P, 'leafR', leafA * 1.2 * lf + sway * 0.6, -leafA * 0.4 * lf);
    caSet(P, 'flower', sway * 1.5, -flowerA * 0.6 * lf);
  }
  return Object.values(P);
}

/* ── 외형별 리그·세기 표 ──
   rig  : 원본 스프라이트(0~1 정규화)에서 각 관절·부위의 중심 좌표
   opt  : 걷기/대기/전환 변위 세기 (생략 값은 기본값) */
const CHAR_ANIM = {};
function caReg(keys, def) { (Array.isArray(keys) ? keys : [keys]).forEach(k => { CHAR_ANIM[k] = def; }); }
const CA_GRID_BIPED = [7, 10], CA_GRID_QUAD = [8, 8], CA_GRID_BLOB = [7, 10], CA_GRID_PLANT = [8, 10];

/* ── 플레이어 캐릭터 14종 ── */
caReg(['gardener', 'char_gardener'], { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.48, 0.12], head: [0.48, 0.30], shL: [0.30, 0.46], shR: [0.68, 0.46], belly: [0.48, 0.62], hip: [0.48, 0.75], handL: [0.18, 0.72], handR: [0.80, 0.72], kneeL: [0.37, 0.84], kneeR: [0.60, 0.84], footL: [0.38, 0.955], footR: [0.60, 0.955] } });
caReg(['florist', 'char_florist'], { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.50, 0.09], head: [0.47, 0.33], shL: [0.27, 0.52], shR: [0.67, 0.52], belly: [0.48, 0.68], hip: [0.47, 0.82], handL: [0.30, 0.62], handR: [0.62, 0.66], kneeL: [0.41, 0.89], kneeR: [0.58, 0.89], footL: [0.40, 0.94], footR: [0.60, 0.94], skirtL: [0.22, 0.86], skirtR: [0.76, 0.86] },
  opt: { stride: 0.048, lift: 0.036, armL: 0.3, armR: 0.3, bounce: 0.016, head: 0.9, topA: 0.8, skirt: 0.010, sway: 0.009 } });
caReg(['traveler', 'char_traveler'], { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.50, 0.10], head: [0.47, 0.32], shL: [0.22, 0.58], shR: [0.67, 0.56], belly: [0.48, 0.72], hip: [0.48, 0.84], handL: [0.11, 0.80], handR: [0.79, 0.79], kneeL: [0.37, 0.90], kneeR: [0.57, 0.90], footL: [0.36, 0.95], footR: [0.60, 0.95] },
  opt: { stride: 0.058, lift: 0.044, armL: 0.7, armR: 0.7, bounce: 0.018, head: 0.9, topA: 0.7 } });
caReg(['leaf', 'char_leaf'], { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.70, 0.06], head: [0.52, 0.47], shL: [0.28, 0.68], shR: [0.74, 0.68], belly: [0.50, 0.76], hip: [0.50, 0.88], handL: [0.15, 0.79], handR: [0.83, 0.78], kneeL: [0.43, 0.92], kneeR: [0.57, 0.92], footL: [0.43, 0.97], footR: [0.57, 0.97] },
  opt: { stride: 0.038, lift: 0.030, armL: 0.8, armR: 0.8, bounce: 0.014, head: 0.5, topA: 2.0, topSway: 0.04, sway: 0.008 } });
caReg('slime', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BLOB[0], rows: CA_GRID_BLOB[1], build: charAnimBlobPose,
  rig: { top: [0.47, 0.24], topL: [0.20, 0.34], topR: [0.76, 0.34], sideL: [0.08, 0.70], sideR: [0.94, 0.70], botL: [0.22, 0.95], botR: [0.74, 0.95], eyeL: [0.30, 0.48], eyeR: [0.65, 0.48], stem: [0.47, 0.17], sproutL: [0.33, 0.06], sproutR: [0.57, 0.04] },
  opt: { hop: 0.030, squash: 0.026, bulge: 0.030, tilt: 0.020, leaf: 0.030 } });
caReg(['mushroom', 'char_mushroom'], { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.50, 0.04], head: [0.50, 0.42], shL: [0.27, 0.60], shR: [0.72, 0.60], belly: [0.50, 0.68], hip: [0.50, 0.82], handL: [0.15, 0.71], handR: [0.86, 0.72], kneeL: [0.45, 0.91], kneeR: [0.57, 0.91], footL: [0.44, 0.98], footR: [0.58, 0.98], skirtL: [0.24, 0.83], skirtR: [0.76, 0.83] },
  opt: { stride: 0.040, lift: 0.030, armL: 0.8, armR: 0.8, bounce: 0.016, head: 0.8, topA: 1.2, topSway: 0.006, skirt: 0.008, sway: 0.009 } });
caReg(['fox', 'char_fox'], { frames: 8, idle: 8, turn: 4, cols: CA_GRID_QUAD[0], rows: CA_GRID_QUAD[1], build: charAnimQuadPose,
  rig: { earL: [0.11, 0.12], earR: [0.57, 0.11], headTop: [0.32, 0.08], face: [0.33, 0.30], chest: [0.28, 0.56], belly: [0.52, 0.64], hip: [0.66, 0.62], tailBase: [0.74, 0.50], tailMid: [0.84, 0.40], tailTip: [0.93, 0.28], fkL: [0.26, 0.82], fkR: [0.42, 0.84], bkL: [0.53, 0.82], bkR: [0.70, 0.82], fpL: [0.26, 0.94], fpR: [0.42, 0.96], bpL: [0.53, 0.92], bpR: [0.71, 0.92] },
  opt: { stride: 0.060, lift: 0.052, bounce: 0.020, head: 1, ear: 1, tail: 1 } });
caReg('rabbit', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { earL: [0.30, 0.03], earR: [0.67, 0.02], head: [0.45, 0.38], shL: [0.28, 0.60], shR: [0.62, 0.60], belly: [0.47, 0.70], hip: [0.47, 0.84], handL: [0.35, 0.68], handR: [0.58, 0.67], kneeL: [0.42, 0.90], kneeR: [0.56, 0.90], footL: [0.40, 0.97], footR: [0.57, 0.97] },
  opt: { stride: 0.045, lift: 0.035, armL: 0.35, armR: 0.35, bounce: 0.015, head: 0.8, ear: 0.02, sway: 0.008 } });
caReg('cat', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_QUAD[0], rows: CA_GRID_QUAD[1], build: charAnimQuadPose,
  rig: { earL: [0.10, 0.07], earR: [0.73, 0.05], headTop: [0.40, 0.06], face: [0.45, 0.33], chest: [0.42, 0.58], belly: [0.52, 0.68], hip: [0.52, 0.78], tailBase: [0.78, 0.50], tailMid: [0.87, 0.45], tailTip: [0.95, 0.40], fkL: [0.37, 0.86], fkR: [0.62, 0.86], bkL: [0.23, 0.84], bkR: [0.76, 0.84], fpL: [0.37, 0.96], fpR: [0.62, 0.96], bpL: [0.22, 0.91], bpR: [0.78, 0.91] },
  opt: { stride: 0.048, lift: 0.038, bounce: 0.016, head: 0.7, ear: 0.9, tail: 0.5 } });
caReg('squirrel', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { earL: [0.15, 0.05], earR: [0.55, 0.05], head: [0.35, 0.25], shL: [0.20, 0.50], shR: [0.50, 0.50], handL: [0.27, 0.57], handR: [0.42, 0.58], belly: [0.35, 0.70], hip: [0.35, 0.86], kneeL: [0.20, 0.90], kneeR: [0.52, 0.90], footL: [0.13, 0.93], footR: [0.55, 0.94], tailB: [0.64, 0.52], tailM: [0.82, 0.42], tailT: [0.86, 0.24] },
  opt: { stride: 0.045, lift: 0.035, armL: 0.4, armR: 0.4, bounce: 0.016, head: 0.85, ear: 0.012, tail: 0.75, sway: 0.009 } });
caReg('bear', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { earL: [0.10, 0.07], earR: [0.80, 0.07], head: [0.46, 0.28], shL: [0.20, 0.52], shR: [0.75, 0.55], belly: [0.46, 0.68], hip: [0.46, 0.84], handL: [0.11, 0.66], handR: [0.82, 0.68], kneeL: [0.36, 0.90], kneeR: [0.57, 0.90], footL: [0.35, 0.97], footR: [0.58, 0.97] },
  opt: { stride: 0.045, lift: 0.032, armL: 0.7, armR: 0.7, bounce: 0.018, head: 0.85, ear: 0.012, sway: 0.011 } });
caReg('cactus', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_PLANT[0], rows: CA_GRID_PLANT[1], build: charAnimPlantPose,
  rig: { potL: [0.20, 0.70], potR: [0.85, 0.70], potM: [0.52, 0.84], potB: [0.52, 0.98], base: [0.50, 0.66], mid: [0.50, 0.45], top: [0.48, 0.24], eyeL: [0.36, 0.40], eyeR: [0.62, 0.40], armL: [0.07, 0.43], armR: [0.95, 0.43], leafL: [0.20, 0.21], leafR: [0.80, 0.20], flower: [0.45, 0.06] },
  opt: { sway: 0.022, arm: 0.016, leaf: 0.012, flower: 0.014, bounce: 0.006 } });
caReg('duck', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.50, 0.03], head: [0.48, 0.28], shL: [0.27, 0.58], shR: [0.70, 0.58], belly: [0.48, 0.68], hip: [0.48, 0.80], handL: [0.09, 0.67], handR: [0.87, 0.68], kneeL: [0.40, 0.88], kneeR: [0.58, 0.88], footL: [0.38, 0.95], footR: [0.62, 0.95] },
  opt: { stride: 0.042, lift: 0.03, armL: 0.6, armR: 0.6, bounce: 0.022, head: 0.9, topA: 1.5, sway: 0.012 } });
caReg('frog', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.47, 0.07], head: [0.48, 0.32], shL: [0.24, 0.58], shR: [0.76, 0.58], belly: [0.48, 0.76], hip: [0.48, 0.80], handL: [0.30, 0.72], handR: [0.70, 0.72], kneeL: [0.10, 0.80], kneeR: [0.93, 0.80], footL: [0.22, 0.93], footR: [0.80, 0.93] },
  opt: { hop: 0.030, stride: 0.022, lift: 0.016, armL: 0.4, armR: 0.4, bounce: 0, head: 0.7, topA: 1.4, topSway: 0.010, sway: 0.006 } });

/* ── 플레이어 희귀 3종 ── */
caReg('starlight_knight', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.37, 0.06], head: [0.38, 0.34], shL: [0.22, 0.56], shR: [0.58, 0.56], belly: [0.36, 0.66], hip: [0.36, 0.81], handL: [0.14, 0.70], handR: [0.70, 0.80], kneeL: [0.34, 0.88], kneeR: [0.50, 0.88], footL: [0.36, 0.95], footR: [0.52, 0.95], capeL: [0.10, 0.86], capeR: [0.84, 0.86] },
  opt: { stride: 0.050, lift: 0.038, armL: 0.25, armR: 0.7, bounce: 0.016, head: 0.85, topA: 1.2, cape: 0.02, sway: 0.009 } });
caReg('moon_fairy', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.48, 0.05], head: [0.47, 0.32], shL: [0.36, 0.55], shR: [0.58, 0.55], belly: [0.48, 0.66], hip: [0.48, 0.82], handL: [0.42, 0.62], handR: [0.55, 0.62], kneeL: [0.44, 0.90], kneeR: [0.55, 0.90], footL: [0.44, 0.96], footR: [0.56, 0.96], wingL: [0.33, 0.48], wingR: [0.62, 0.48], wingLT: [0.06, 0.36], wingRT: [0.96, 0.34], skirtL: [0.22, 0.94], skirtR: [0.78, 0.94] },
  opt: { stride: 0.040, lift: 0.030, armL: 0.2, armR: 0.2, bounce: 0.015, head: 0.85, topA: 1.2, wing: 0.04, skirt: 0.010, sway: 0.008 } });
caReg('golden_dragon', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.47, 0.07], head: [0.46, 0.33], shL: [0.28, 0.55], shR: [0.62, 0.55], belly: [0.45, 0.72], hip: [0.45, 0.84], handL: [0.20, 0.70], handR: [0.62, 0.68], kneeL: [0.34, 0.87], kneeR: [0.54, 0.89], footL: [0.28, 0.93], footR: [0.52, 0.95], wingL: [0.24, 0.56], wingR: [0.62, 0.55], wingLT: [0.04, 0.57], wingRT: [0.88, 0.56], tailB: [0.66, 0.80], tailM: [0.79, 0.86], tailT: [0.92, 0.89] },
  opt: { stride: 0.040, lift: 0.030, armL: 0.35, armR: 0.35, bounce: 0.016, head: 0.85, topA: 1.2, wing: 0.035, tail: 0.6, sway: 0.008 } });

/* ── 마을 주민 NPC 13종 (npc_*.png — 템플릿 16종: char_fox·char_mushroom·char_florist 는 위 플레이어 리그를 그대로 쓴다) ── */
caReg('npc_rabbit', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.45, 0.07], head: [0.43, 0.32], shL: [0.28, 0.52], shR: [0.66, 0.52], belly: [0.46, 0.73], hip: [0.46, 0.85], handL: [0.30, 0.63], handR: [0.60, 0.63], kneeL: [0.40, 0.90], kneeR: [0.56, 0.90], footL: [0.39, 0.96], footR: [0.58, 0.96], earL: [0.11, 0.44], earR: [0.86, 0.43], skirtL: [0.24, 0.87], skirtR: [0.72, 0.87] },
  opt: { stride: 0.038, lift: 0.028, armL: 0.3, armR: 0.3, bounce: 0.014, head: 0.8, topA: 0.8, ear: 0.018, skirt: 0.008, sway: 0.008 } });
caReg('npc_cat', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { earL: [0.12, 0.04], earR: [0.78, 0.04], head: [0.46, 0.32], shL: [0.14, 0.56], shR: [0.78, 0.56], belly: [0.45, 0.74], hip: [0.45, 0.86], handL: [0.08, 0.72], handR: [0.69, 0.68], kneeL: [0.36, 0.90], kneeR: [0.56, 0.90], footL: [0.36, 0.95], footR: [0.58, 0.95], propR: [0.75, 0.58] },
  opt: { stride: 0.040, lift: 0.030, armL: 0.35, armR: 0.35, bounce: 0.016, head: 0.85, ear: 0.012, sway: 0.010 } });
caReg('npc_corgi', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.50, 0.03], earL: [0.10, 0.15], earR: [0.75, 0.12], head: [0.46, 0.30], shL: [0.22, 0.52], shR: [0.70, 0.52], belly: [0.47, 0.80], hip: [0.47, 0.86], handL: [0.28, 0.68], handR: [0.72, 0.67], kneeL: [0.38, 0.92], kneeR: [0.57, 0.92], footL: [0.36, 0.97], footR: [0.60, 0.97] },
  opt: { stride: 0.040, lift: 0.030, armL: 0.25, armR: 0.25, bounce: 0.016, head: 0.85, ear: 0.016, topA: 1.0, sway: 0.010 } });
caReg('npc_raccoon', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { earL: [0.12, 0.04], earR: [0.68, 0.04], head: [0.43, 0.30], shL: [0.16, 0.50], shR: [0.72, 0.50], belly: [0.45, 0.70], hip: [0.45, 0.84], handL: [0.34, 0.60], handR: [0.55, 0.62], kneeL: [0.34, 0.90], kneeR: [0.56, 0.90], footL: [0.28, 0.95], footR: [0.62, 0.95], tailB: [0.78, 0.82], tailM: [0.86, 0.86], tailT: [0.95, 0.88], capeL: [0.10, 0.75], capeR: [0.70, 0.75] },
  opt: { stride: 0.038, lift: 0.028, armL: 0.25, armR: 0.25, bounce: 0.015, head: 0.85, ear: 0.010, tail: 0.55, cape: 0.014, sway: 0.009 } });
caReg('npc_deer', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { antL: [0.12, 0.05], antR: [0.56, 0.05], earL: [0.07, 0.16], earR: [0.80, 0.15], head: [0.42, 0.30], shL: [0.30, 0.50], shR: [0.65, 0.50], belly: [0.44, 0.72], hip: [0.44, 0.85], handL: [0.22, 0.72], handR: [0.68, 0.70], kneeL: [0.36, 0.90], kneeR: [0.54, 0.90], footL: [0.33, 0.96], footR: [0.55, 0.96], skirtL: [0.30, 0.85], skirtR: [0.62, 0.85] },
  opt: { stride: 0.040, lift: 0.030, armL: 0.35, armR: 0.35, bounce: 0.015, head: 0.85, ear: 0.012, skirt: 0.006, sway: 0.009 } });
caReg('npc_otter', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { earL: [0.14, 0.16], earR: [0.63, 0.17], head: [0.38, 0.32], shL: [0.16, 0.52], shR: [0.62, 0.52], belly: [0.38, 0.72], hip: [0.38, 0.85], handL: [0.30, 0.60], handR: [0.52, 0.60], kneeL: [0.33, 0.90], kneeR: [0.52, 0.90], footL: [0.32, 0.94], footR: [0.55, 0.95], tailB: [0.68, 0.86], tailM: [0.80, 0.89], tailT: [0.90, 0.90] },
  opt: { stride: 0.038, lift: 0.028, armL: 0.2, armR: 0.2, bounce: 0.015, head: 0.85, ear: 0.006, tail: 0.45, sway: 0.009 } });
caReg('npc_swan', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.44, 0.07], head: [0.40, 0.21], shL: [0.30, 0.56], shR: [0.58, 0.58], belly: [0.40, 0.70], hip: [0.40, 0.82], handL: [0.16, 0.66], handR: [0.72, 0.55], kneeL: [0.38, 0.90], kneeR: [0.55, 0.90], footL: [0.38, 0.95], footR: [0.60, 0.95], tailB: [0.18, 0.64], tailM: [0.12, 0.66], tailT: [0.07, 0.69], propR: [0.80, 0.66] },
  opt: { stride: 0.035, lift: 0.028, armL: 0.4, armR: 0.15, bounce: 0.014, head: 0.8, topA: 1.0, tail: 0.4, sway: 0.008 } });
caReg('npc_bear', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { earL: [0.12, 0.05], earR: [0.62, 0.05], head: [0.40, 0.22], shL: [0.10, 0.45], shR: [0.68, 0.42], belly: [0.40, 0.65], hip: [0.40, 0.82], handL: [0.12, 0.62], handR: [0.78, 0.40], kneeL: [0.30, 0.88], kneeR: [0.55, 0.88], footL: [0.25, 0.92], footR: [0.55, 0.92], propR: [0.73, 0.27] },
  opt: { stride: 0.038, lift: 0.028, armL: 0.25, armR: 0.3, bounce: 0.016, head: 0.85, ear: 0.010, sway: 0.010 } });
caReg('npc_owl', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { earL: [0.20, 0.03], earR: [0.78, 0.03], head: [0.48, 0.28], shL: [0.22, 0.56], shR: [0.78, 0.56], belly: [0.48, 0.75], hip: [0.48, 0.84], handL: [0.22, 0.66], handR: [0.85, 0.66], kneeL: [0.42, 0.90], kneeR: [0.60, 0.90], footL: [0.38, 0.95], footR: [0.62, 0.95], propL: [0.28, 0.66] },
  opt: { stride: 0.032, lift: 0.025, armL: 0.2, armR: 0.35, bounce: 0.016, head: 0.9, ear: 0.008, sway: 0.009 } });
caReg('npc_frog', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.43, 0.07], head: [0.40, 0.28], shL: [0.16, 0.55], shR: [0.62, 0.55], belly: [0.40, 0.73], hip: [0.40, 0.85], handL: [0.20, 0.72], handR: [0.55, 0.72], kneeL: [0.32, 0.90], kneeR: [0.52, 0.90], footL: [0.30, 0.95], footR: [0.55, 0.96], propR: [0.68, 0.66] },
  opt: { stride: 0.038, lift: 0.028, armL: 0.3, armR: 0.2, bounce: 0.015, head: 0.85, topA: 0.9, sway: 0.009 } });
caReg('npc_sheep', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.42, 0.08], earL: [0.12, 0.25], earR: [0.82, 0.25], bow: [0.75, 0.10], head: [0.40, 0.32], shL: [0.20, 0.52], shR: [0.66, 0.52], belly: [0.42, 0.72], hip: [0.42, 0.86], handL: [0.35, 0.62], handR: [0.62, 0.62], kneeL: [0.36, 0.92], kneeR: [0.54, 0.92], footL: [0.35, 0.96], footR: [0.57, 0.96] },
  opt: { stride: 0.035, lift: 0.025, armL: 0.2, armR: 0.2, bounce: 0.016, head: 0.85, ear: 0.008, topA: 1.0, sway: 0.009 } });
caReg('npc_squirrel', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { top: [0.35, 0.08], earL: [0.12, 0.13], earR: [0.55, 0.13], head: [0.35, 0.28], shL: [0.14, 0.50], shR: [0.50, 0.50], belly: [0.35, 0.72], hip: [0.35, 0.85], handL: [0.18, 0.62], handR: [0.42, 0.68], kneeL: [0.27, 0.90], kneeR: [0.46, 0.90], footL: [0.25, 0.95], footR: [0.48, 0.95], tailB: [0.62, 0.60], tailM: [0.80, 0.45], tailT: [0.88, 0.30] },
  opt: { stride: 0.038, lift: 0.028, armL: 0.3, armR: 0.3, bounce: 0.015, head: 0.85, ear: 0.010, topA: 0.9, tail: 0.7, sway: 0.009 } });
caReg('npc_hedgehog', { frames: 8, idle: 8, turn: 4, cols: CA_GRID_BIPED[0], rows: CA_GRID_BIPED[1], build: charAnimBipedPose,
  rig: { head: [0.47, 0.35], shL: [0.22, 0.60], shR: [0.74, 0.60], belly: [0.47, 0.76], hip: [0.47, 0.86], handL: [0.35, 0.63], handR: [0.65, 0.62], kneeL: [0.40, 0.92], kneeR: [0.58, 0.92], footL: [0.38, 0.95], footR: [0.64, 0.96] },
  opt: { stride: 0.035, lift: 0.025, armL: 0.2, armR: 0.2, bounce: 0.016, head: 0.85, sway: 0.009 } });

/* 프레임 세트 캐시 — 조합(색)별 캔버스를 키로 하고, 오래 안 쓴 세트부터 비운다(LRU 상한) */
const CHAR_ANIM_CACHE = new Map();
const CHAR_ANIM_MAX_SETS = 36;
const CHAR_ANIM_HITS = {};   // 검수용: 외형별으로 프레임 세트가 호출된 횟수(플레이어·NPC 공통 경로 증명)
function charAnimWarpFrame(src, controls, pad, cols, rows, aspect) {
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const W = sw + pad * 2, H = sh + pad * 2;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in g) g.imageSmoothingQuality = 'high';
  const gw = cols + 1, gh = rows + 1;
  const vx = new Float32Array(gw * gh), vy = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) {
    for (let i = 0; i < gw; i++) {
      const u = i / cols, v = j / rows;
      let nx = 0, ny = 0, den = 0;
      for (const cp of controls) {
        const du = (u - cp[0]) * aspect, dv = v - cp[1];
        const w = 1 / (du * du + dv * dv + 0.0012);
        const ww = w * w;
        nx += ww * cp[2]; ny += ww * cp[3]; den += ww;
      }
      const dx = den ? nx / den : 0, dy = den ? ny / den : 0;
      vx[j * gw + i] = pad + u * sw + dx * sh;
      vy[j * gw + i] = pad + v * sh + dy * sh;
    }
  }
  const tri = (x1, y1, x2, y2, x3, y3, X1, Y1, X2, Y2, X3, Y3) => {
    const cx = (X1 + X2 + X3) / 3, cy = (Y1 + Y2 + Y3) / 3, ex = 0.6;
    const ax = X1 + (X1 - cx) / (Math.hypot(X1 - cx, Y1 - cy) || 1) * ex, ay = Y1 + (Y1 - cy) / (Math.hypot(X1 - cx, Y1 - cy) || 1) * ex;
    const bx = X2 + (X2 - cx) / (Math.hypot(X2 - cx, Y2 - cy) || 1) * ex, by = Y2 + (Y2 - cy) / (Math.hypot(X2 - cx, Y2 - cy) || 1) * ex;
    const qx = X3 + (X3 - cx) / (Math.hypot(X3 - cx, Y3 - cy) || 1) * ex, qy = Y3 + (Y3 - cy) / (Math.hypot(X3 - cx, Y3 - cy) || 1) * ex;
    const den = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1);
    if (Math.abs(den) < 1e-7) return;
    g.save();
    g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.lineTo(qx, qy); g.closePath(); g.clip();
    const A = ((X2 - X1) * (y3 - y1) - (X3 - X1) * (y2 - y1)) / den;
    const C = ((X3 - X1) * (x2 - x1) - (X2 - X1) * (x3 - x1)) / den;
    const B = ((Y2 - Y1) * (y3 - y1) - (Y3 - Y1) * (y2 - y1)) / den;
    const D = ((Y3 - Y1) * (x2 - x1) - (Y2 - Y1) * (x3 - x1)) / den;
    const E = X1 - A * x1 - C * y1, F = Y1 - B * x1 - D * y1;
    g.setTransform(A, B, C, D, E, F);
    g.drawImage(src, 0, 0, sw, sh);
    g.restore();
  };
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const sx0 = i / cols * sw, sy0 = j / rows * sh, sx1 = (i + 1) / cols * sw, sy1 = (j + 1) / rows * sh;
      const k00 = j * gw + i, k10 = k00 + 1, k01 = k00 + gw, k11 = k01 + 1;
      tri(sx0, sy0, sx1, sy0, sx0, sy1, vx[k00], vy[k00], vx[k10], vy[k10], vx[k01], vy[k01]);
      tri(sx1, sy0, sx1, sy1, sx0, sy1, vx[k10], vy[k10], vx[k11], vy[k11], vx[k01], vy[k01]);
    }
  }
  return c;
}
function charAnimBuild(src, def) {
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  const cols = def.cols || 5, rows = def.rows || 7, aspect = sh ? sw / sh : 1;
  const ctl = (mode, n) => { const a = []; for (let i = 0; i < n; i++) a.push(def.build(mode, i, n, def.rig, def.opt)); return a; };
  const walkC = ctl('walk', def.frames), idleC = ctl('idle', def.idle), turnC = ctl('turn', def.turn);
  // 프레임 여백(pad): 어떤 프레임에서도 그림이 잘리지 않도록 최대 변위만큼 넉넉히 잡는다 (IDW 보간은 점 변위의 볼록 결합 → 최대 변위가 상한)
  let maxD = 0;
  for (const arr of [walkC, idleC, turnC]) for (const cs of arr) for (const cp of cs) maxD = Math.max(maxD, Math.abs(cp[2]), Math.abs(cp[3]));
  const pad = Math.max(3, Math.ceil(maxD * sh) + 2);
  const mk = (arr) => arr.map(cs => charAnimWarpFrame(src, cs, pad, cols, rows, aspect));
  return { walk: mk(walkC), idle: mk(idleC), turn: mk(turnC), pad, sw, sh };
}
/** NPC 스프라이트(ART 원본·벡터 캔버스) → 높이 132px 작업 캔버스(플레이어 charSprite 와 같은 해상도라 메모리·속도도 같다) */
const NPC_ANIM_SRC = new WeakMap();
function charAnimNpcCanvas(src) {
  let c = NPC_ANIM_SRC.get(src);
  if (c) return c;
  const sw = src.naturalWidth || src.width, sh = src.naturalHeight || src.height;
  if (!sw || !sh) return null;
  const h = CHAR_WORK_H, w = Math.max(1, Math.round(h * sw / sh));
  c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in g) g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  NPC_ANIM_SRC.set(src, c);
  return c;
}
/** 외형 style(플레이어 style 키) 또는 NPC 스프라이트 이름에 맞는 원본 캔버스·이미지 */
function charAnimSource(style, cfg) {
  if (CHAR_STYLE[style]) return charSprite(style, cfg);
  const a = ART[style];
  if (a && a.ready) { const info = artDrawInfo(style); return info ? charAnimNpcCanvas(info.src) : null; }
  return null;
}
/** style 이 CHAR_ANIM 에 있으면 멀티프레임 세트를, 없으면 null 을 돌려준다 */
function charAnimFrames(style, cfg) {
  const def = CHAR_ANIM[style];
  if (!def) return null;
  CHAR_ANIM_HITS[style] = (CHAR_ANIM_HITS[style] || 0) + 1;
  const src = charAnimSource(style, cfg);
  if (!src) return null;
  let set = CHAR_ANIM_CACHE.get(src);
  if (set) { CHAR_ANIM_CACHE.delete(src); CHAR_ANIM_CACHE.set(src, set); return set; }   // LRU: 최근 사용으로 이동
  set = charAnimBuild(src, def);
  CHAR_ANIM_CACHE.set(src, set);
  while (CHAR_ANIM_CACHE.size > CHAR_ANIM_MAX_SETS) CHAR_ANIM_CACHE.delete(CHAR_ANIM_CACHE.keys().next().value);
  return set;
}
/** 걷기 스프라이트 — 이미지를 부위별로 자르지 않고 통째로 그린다(이음새 없음).
 *  · 걷기: 걸음 위상(phase)에 맞춘 부드러운 상하 바운스 + 착지 순간 스쿼시&스트레치(발바닥 기준)
 *          + 번갈아 딛는 발 쪽으로 살짝 옮겨가는 무게 이동(좌우 스웨이) + 몸 기울기, 그리고 진행 방향으로 아주 살짝 기움.
 *  · 방향 전환: turn 이 1보다 작은 동안 가로로 좁아지며 세로로 살짝 늘었다가(관성) 제 모습으로 돌아온다.
 *  · 그림자: 발밑 접지 그림자 하나가 걸음 주기에 맞춰 — 뜨는 순간엔 작고 옅게, 딛는 순간엔 넓고 짙게 — 따라간다.
 *  · 서 있을 때 숨쉬기·두리번·기지개, 앉기, 도구/물주기 액션 기울기(actLean)는 그대로 유지한다.
 *  좌표는 발바닥 중심(sx, sy). opt: moving · phase · flip · idle · turn · sit · actionLean · bob */
function drawWalkSprite(g, img, w, h, sx, sy, opt = {}) {
  const moving = !!opt.moving;
  const phase = opt.phase || 0;
  const idle = opt.idle || 0;
  const flip = opt.flip ? -1 : 1;
  const turn = opt.turn == null ? 1 : clamp(opt.turn, 0.5, 1);   // 방향을 바꿀 때 살짝 좁아졌다 펴지는 관성
  const sit = !!opt.sit;
  const actLean = opt.actionLean || 0;
  const anim = opt.anim || null;                              // 파일럿 멀티프레임 세트(있으면 프레임으로 그린다)
  const useFrames = !!anim && !sit;
  const legFrac = 0.28;                                    // 아래 28% = 다리 구간, 위 72% = 상체 (흔들림 축·탄성 기준)
  const legH = Math.max(5, h * legFrac);
  const upH = h - legH;                                    // 허리 위 상체 높이 — 바운스 탄성의 기준
  const iw = img ? (img.naturalWidth || img.width || 0) : 0;
  const ih = img ? (img.naturalHeight || img.height || 0) : 0;
  const srcLegH = ih * legFrac;                            // 원본 이미지의 다리 구간 높이(px)
  const ankleY = -(srcLegH * (h / Math.max(1, ih))) * 0.35;  // 발목 축 — 발바닥 바로 위, 기울기 회전축
  const stride = moving ? Math.sin(phase) : 0;             // 왼발(+)·오른발(−)이 번갈아 내딛는 위상
  const strideL = stride, strideR = -stride;
  const lift = stride * stride;                            // 0 = 발을 딛는 순간(바닥), 1 = 다리가 교차하는 꼭대기
  const contact = 1 - lift;                                // 딛는 순간의 눌림(스쿼시)
  const plantL = Math.max(0, -strideL), plantR = Math.max(0, -strideR);   // 지면을 딛고 체중이 실리는 발
  // 서 있을 때: 숨쉬기 + 가끔 두리번거리기 + 가끔 기지개 켜기 (통째로 그리되 같은 리듬·세기를 유지)
  const rest = !moving && !sit;
  const breath = rest ? Math.sin(idle * 1.6) * 0.014 : 0;
  const lookEnv = rest ? Math.pow(Math.max(0, Math.sin(idle * 0.33)), 2) : 0;
  const lookA = rest ? Math.sin(idle * 0.95) * 0.075 * lookEnv : 0;
  const stretchP = rest ? ((idle + 1.3) % 7.5) / 7.5 : 1;
  const stretch = stretchP > 0.92 ? Math.sin(((stretchP - 0.92) / 0.08) * Math.PI) : 0;

  // 1) 발밑 접지 그림자 — 뜨는 순간엔 작고 옅게, 딛는 순간엔 넓고 짙게. 체중이 실린 발 쪽으로 살짝 따라간다.
  const baseY = sy + (opt.bob || 0) + (sit ? h * 0.12 : 0);
  const shBaseX = Math.max(8, w * (sit ? 0.5 : 0.46)), shBaseY = Math.max(3.1, w * 0.18);
  const shX = sx + (moving ? flip * (plantR - plantL) * w * 0.022 : 0);
  const shRx = shBaseX * (moving ? 1 - lift * 0.10 + contact * 0.045 : 1);
  const shRy = Math.max(2.2, shBaseY * (moving ? 1 - lift * 0.12 + contact * 0.05 : 1));
  const shA = moving ? 0.235 + contact * 0.055 - lift * 0.045 : 0.27;
  groundShadow(shX, baseY + 0.6, shRx, shRy, shA, g);
  if (!img || !iw || !ih) return;

  // 2) 걷기 자세 — 통째로 그리되 발바닥을 축으로: 무게 이동(좌우) · 상하 바운스 · 기울기 · 스쿼시&스트레치
  const bounce = moving && !useFrames ? lift * upH * 0.042 : 0;          // 다리가 교차하는 꼭대기에서 살짝 떠오른다
  const swayX = moving && !useFrames ? stride * w * 0.045 : 0;           // 딛는 발 쪽으로 몸무게가 살짝 실린다
  const lean = useFrames ? 0.018 : (moving ? stride * 0.052 + 0.03 : 0); // 좌우로 살짝 기울며 + 진행 방향으로 아주 살짝 기움
  const idleTilt = useFrames ? 0 : (rest ? lookA * 0.5 - stretch * 0.04 : 0);  // 두리번(살짝 기울기) · 기지개(뒤로 젖히기)
  const sqX = useFrames ? 1 : (moving ? 1 + contact * 0.03 - lift * 0.012 : 1) * (stretch ? 1 - stretch * 0.014 : 1);
  const sqY = useFrames ? 1 : (moving ? 1 - contact * 0.045 + lift * 0.02 : 1) * (1 + breath + stretch * 0.04);
  const bulge = useFrames ? 1 : 1 + (1 - turn) * 0.25;     // 방향 전환 순간 가로로 좁아진 만큼 세로로 살짝 늘어난다
  // 파일럿 프레임 선택: 방향 전환(150ms) → 걷기 8프레임 → 대기 8프레임
  let animFrame = null;
  if (useFrames) {
    if (turn < 0.994) {
      const p = clamp((1 - turn) / 0.42, 0, 0.999);
      animFrame = anim.turn[Math.floor(p * anim.turn.length)];
    } else if (moving) {
      const u = (((phase / (Math.PI * 2)) % 1) + 1) % 1;
      animFrame = anim.walk[Math.floor(u * anim.walk.length) % anim.walk.length];
    } else {
      animFrame = anim.idle[Math.floor(idle * 2.4) % anim.idle.length];
    }
  }

  g.save();
  g.translate(Math.round(sx * 2) / 2, baseY);
  g.scale(flip, 1);
  if (!useFrames) g.scale(turn, bulge);
  if (!useFrames) g.translate(swayX, -bounce);
  g.translate(0, ankleY);
  g.rotate((moving ? lean : actLean) + idleTilt);
  g.translate(0, -ankleY);
  g.scale(sqX, sqY);
  if (useFrames && animFrame) {
    const kx = w / anim.sw, ky = h / anim.sh;
    g.drawImage(animFrame, -w / 2 - anim.pad * kx, -h + WALK_TOP_PAD - anim.pad * ky,
      w + anim.pad * 2 * kx, h + anim.pad * 2 * ky);
  } else if (moving && !sit) {
    /* 다리 구간 좌/우를 나눠 번갈아 내딛는 걷기 — 상체는 반대 위상으로 살짝 흔들린다 */
    const legTop = ih * (1 - legFrac), overlap = ih * 0.04;
    const swing = w * 0.07, liftPx = h * 0.045;
    const leg = (side, s) => { // side -1 왼다리 / +1 오른다리, s = 내딛는 위상
      const dx = s * swing, dy = -Math.max(0, s) * liftPx;
      g.save(); g.translate(dx, dy);
      g.drawImage(img, iw / 2 + (side < 0 ? -iw / 2 : 0), legTop - overlap, iw / 2, ih - legTop + overlap,
        side < 0 ? -w / 2 : 0, -legH - overlap * (h / ih) + WALK_TOP_PAD, w / 2, legH + overlap * (h / ih));
      g.restore();
    };
    leg(-1, strideL); leg(1, strideR);
    g.save(); g.translate(-stride * w * 0.018, 0); g.rotate(-stride * 0.02);
    g.drawImage(img, 0, 0, iw, legTop + overlap, -w / 2, -h + WALK_TOP_PAD, w, upH + overlap * (h / ih));
    g.restore();
  } else {
    g.drawImage(img, -w / 2, -h + WALK_TOP_PAD, w, h);
  }
  g.restore();
}

/* 방향 전환 관성 — 좌우가 뒤집히는 순간 살짝 좁아졌다가 150ms에 걸쳐 제 모습으로 돌아온다 */
const FACING_TURN = new Map();
function facingTurn(key, facing, now) {
  let st = FACING_TURN.get(key);
  if (!st || st.f !== facing) { st = { f: facing, at: now }; FACING_TURN.set(key, st); }
  const k = clamp((now - st.at) / 150, 0, 1);
  const e = k * k * (3 - 2 * k);
  return 0.58 + 0.42 * e;
}

/** 캐릭터를 바닥 기준점에 그린다 — 상체 + 좌우 다리 번갈아 걷기·숨쉬기·접지 그림자 포함
   opt: bob(수동 높이) · phase(걷기 위상) · moving · idle(숨쉬기 시간) · flip(좌우 반전) */
function drawCharAt(style, cfg, sx, sy, opt = {}) {
  const spr = charSprite(style, cfg);
  const H = (CHAR_SIZE[style] || 40) * (opt.scale || 1);
  const w = spr ? H * (spr.width / spr.height) : 24;
  const h = spr ? H : 34;
  if (!spr) {
    groundShadow(sx, sy + 1, Math.max(8, w * 0.46), Math.max(3.2, w * 0.19), 0.26);
    return h;
  }
  const anim = opt.anim !== undefined ? opt.anim : charAnimFrames(style, cfg);
  drawWalkSprite(ctx, spr, w, h, sx, sy + 2, anim ? Object.assign({ anim }, opt) : opt);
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
  // Phase 9: 꾸미기 소품 · 랜드마크 · 벽화
  T.decor = (v.decor || []).map(d => Object.assign({}, d));
  if (typeof maybeRefreshCreatures === 'function') maybeRefreshCreatures(true);
  // 주민 시각 위치(집 앞마당 주변을 어슬렁) 동기화
  for (const id of [...S.npcRoam.keys()]) if (!S.npcs.some(n => n.id === id)) { S.npcRoam.delete(id); S.npcBubbles.delete(id); }
  for (const n of S.npcs) {
    if (!S.npcRoam.has(n.id)) {
      const ax = n.x + 0.5, ay = n.y + 0.5;
      S.npcRoam.set(n.id, { x: ax, y: ay, tx: ax, ty: ay, nextAt: performance.now() + 1200 + Math.random() * 2600 });
    }
  }
  if (S.npcModal && !S.npcs.some(n => n.id === S.npcModal.npc?.id)) { /* modal 은 서버 메시지로 닫힘 */ }
  for (const id of [...S.npcApproach.keys()]) if (!S.npcs.some(n => n.id === id)) S.npcApproach.delete(id);
  S.terrainDirty = true;
  updateMapInfo();
  updateVisitBar();
  if (typeof renderCoopBar === 'function') { renderCoopBar(); renderCoopHere(); renderGuestbook(); }
  if (typeof syncFestivalUi === 'function') syncFestivalUi();
  if ($('#mMarket')?.classList.contains('open')) renderMarket();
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
  if (x === STALL_SITE.x && y === STALL_SITE.y) return false;   // 🧺 가판대 자리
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

/** 카툰 벡터용 절벽 옆면 — 두 단 셀 채색(위 흙·아래 그늘) + 잔디 립 + 짙은 잉크 아래 윤곽선 */
function drawTileSideCartoon(g, dir, sx, sy, D, p, seed) {
  if (D <= 0) return;
  const x0 = dir === 'se' ? sx : sx - 16, y0 = dir === 'se' ? sy + 16 : sy + 8;
  const x1 = dir === 'se' ? sx + 16 : sx, y1 = dir === 'se' ? sy + 8 : sy + 16;
  const ymin = Math.min(y0, y1), ymax = Math.max(y0, y1);
  const lip = clamp(D * 0.26, 3.5, 8);
  g.save();
  g.beginPath();
  g.moveTo(x0, y0); g.lineTo(x1, y1); g.lineTo(x1, y1 + D); g.lineTo(x0, y0 + D); g.closePath();
  g.clip();
  // 흙 벽면 — 위는 밝은 흙, 아래는 그늘 흙 (깔끔한 셀 채색)
  g.fillStyle = p.soil1;
  g.fillRect(Math.min(x0, x1) - 1, ymin - 1, Math.abs(x1 - x0) + 2, ymax - ymin + D + 2);
  g.fillStyle = p.soil2;
  g.beginPath();
  g.moveTo(x0, y0 + D * 0.56); g.lineTo(x1, y1 + D * 0.56);
  g.lineTo(x1, y1 + D + 2); g.lineTo(x0, y0 + D + 2); g.closePath();
  g.fill();
  // 잔디 립 — 잎이 흙 위로 살짝 내려온 모양
  g.fillStyle = p.lip;
  g.beginPath();
  g.moveTo(x0, y0 - 1); g.lineTo(x1, y1 - 1);
  for (let i = 8; i >= 0; i--) {
    const k = i / 8, x = x0 + (x1 - x0) * k;
    const yy = y0 + (y1 - y0) * k + lip + (i % 2 ? 1.7 : -1.3);
    g.lineTo(x, yy);
  }
  g.closePath(); g.fill();
  g.restore();
  // 윤곽선 — 아래 변과 잡디 립 경계를 짙은 잉크로
  g.save();
  g.strokeStyle = CARTOON_INK; g.lineWidth = 1.8; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(x0, y0 + D); g.lineTo(x1, y1 + D); g.stroke();
  g.strokeStyle = 'rgba(29,22,15,.55)'; g.lineWidth = 1.4;
  g.beginPath();
  g.moveTo(x0, y0 + lip); g.lineTo(x1, y1 + lip);
  g.stroke();
  g.restore();
}

/** 지형 경계(종류가 바뀌는 곳) — 3D 디오라마: 부드러운 선 · 모던 카툰 벡터: 짙은 잉크/흰 물거품 선 */
function drawTileSeams() {
  const cart = isCartoon();
  const line = (x1, y1, x2, y2) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1 + 0.5);
    ctx.lineTo(x2, y2 + 0.5);
    ctx.stroke();
  };
  ctx.save();
  ctx.lineWidth = cart ? 1.8 : 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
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
            if (cart) {
              ctx.strokeStyle = 'rgba(29,22,15,.72)';
              ctx.lineWidth = 2;
            } else {
              ctx.strokeStyle = 'rgba(74,51,40,.22)';
              ctx.lineWidth = 1;
            }
            line(seg[0], seg[1], seg[2], seg[3]);
          }
          continue;
        }
        const j = idxOf(nx, ny);
        if ((T.tiles[j] || 'g') === kind) continue;
        if ((T.heights[j] || 0) !== z) continue;
        const nk = T.tiles[j] || 'g';
        if (cart) {
          if (kind === 'w' || nk === 'w') {
            // 개울 가장자리 — 또렷한 흰 물거품 선 + 옅은 잉크 테두리
            ctx.strokeStyle = 'rgba(29,22,15,.38)'; ctx.lineWidth = 2.6;
            line(seg[0], seg[1] + 1.2, seg[2], seg[3] + 1.2);
            ctx.strokeStyle = 'rgba(255,255,255,.88)'; ctx.lineWidth = 2.1;
            line(seg[0], seg[1], seg[2], seg[3]);
          } else {
            ctx.strokeStyle = 'rgba(29,22,15,.50)'; ctx.lineWidth = 1.7;
            line(seg[0], seg[1], seg[2], seg[3]);
          }
          continue;
        }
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
/* ---------- 🌿 온실 단계별 장식(1~5단계) — 아이소메트릭 다이오라마 스타일 주변 오브제 ----------
   기존의 정면 2D 꽃상자·전구줄·덩굴을 없애고, 온실 기단(2:1 마름모, 중심 gy-36.6)의 두 앞변
   (SW면 v=+2.2 · SE면 u=+2.2)을 따라 돌 정돈 · 꽃화단 · 등각 화분 상자 · 풍성한 꽃포기 ·
   등각 등불 기둥과 전구 가랜드 · 꽃 아치 · 별빛 캐노피로 다시 그렸다. (3D 디오라마 · 카툰 공용)
   lv1: 앞변 디딤돌 + 꽃포기 정돈 (기본 온실도 허전하지 않게)
   lv2: + 등각 화분 상자 2개 · 모양 화분 2개
   lv3: + 등각 등불 기둥 2개 · 전구 가랜드 · 장미 덩굴 2개
   lv4: + 꽃 아치 · 초승달 · 덩굴 3개 · 작은 별
   lv5: + 황금 화분 · 오로라 리본 · 황금 왕관 · 별빛 캐노피 · 반딧불 */
function ghFlower(g, x, y, r, col) {
  g.save();
  g.fillStyle = col;
  for (let k = 0; k < 5; k++) { const a = k * 1.2566; g.beginPath(); g.arc(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85, r * 0.66, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#fff3b0'; g.beginPath(); g.arc(x, y, r * 0.5, 0, Math.PI * 2); g.fill();
  g.restore();
}
/** 온실 기단 중심을 원점으로 한 등각 좌표 (half-width 70.4px ↔ a=2.2) */
function ghIso(sx, gy) {
  const cy = gy - 36.6;
  const pt = (u, v, z) => [sx + (u - v) * 16, cy + (u + v) * 8 - (z || 0)];
  return pt;
}
function drawGreenhouseEvolution(g, sx, sy, lv, ts) {
  if (lv < 1) return;
  const t = ts / 1000;
  const cart = isCartoon();
  const gy = sy + 17;
  const imgTop = gy - 116.6;
  const pt = ghIso(sx, gy);
  const ink = cart ? '#1d160f' : 'rgba(58,42,30,.45)';
  const lw = cart ? 1.5 : 0.85;
  const vgrad = (pts, c1, c2) => {
    if (cart || !c2) return c1;
    let y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    if (y1 - y0 < 0.5) return c1;
    const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, c1); gr.addColorStop(1, c2); return gr;
  };
  const polyF = (pts, fill, lw2) => {
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath(); g.fillStyle = fill; g.fill();
    if (lw2 !== 0) { g.strokeStyle = ink; g.lineWidth = lw2 === undefined ? lw : lw2; g.lineJoin = 'round'; g.stroke(); }
  };
  const cols = cart ? ['#f48fb1', '#ffe28a', '#c2a6f0', '#ff9a85'] : ['#e896b0', '#eed28e', '#b9a3de', '#e89a8a'];
  const leafCol = cart ? '#5db84e' : '#669f52', leafCol2 = cart ? '#7fd25a' : '#82b965';
  const pebble = (x, y, rx, ry, seed) => {
    const cc = cart ? ['#e8e2d4', '#cfc7b8'] : ['#e2dacb', '#c6beae'];
    g.fillStyle = 'rgba(46,32,18,.22)'; g.beginPath(); g.ellipse(x, y + 1.3, rx, ry, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = cc[seed % 2]; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = ink; g.lineWidth = cart ? 1.1 : 0.7; g.stroke();
    g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.ellipse(x - rx * 0.25, y - ry * 0.3, rx * 0.45, ry * 0.35, 0, 0, Math.PI * 2); g.fill();
  };
  const flowerTuft = (x, y, size, seed) => {
    /* 잎 3장 + 꽃 2~3송이 (풍성하게) */
    g.fillStyle = leafCol;
    g.beginPath(); g.ellipse(x - 4.5 * size, y - 2.5 * size, 4.2 * size, 2.2 * size, -0.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(x + 4.5 * size, y - 2.5 * size, 4.2 * size, 2.2 * size, 0.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = leafCol2; g.beginPath(); g.ellipse(x, y - 4.8 * size, 3.4 * size, 2.4 * size, 0, 0, Math.PI * 2); g.fill();
    ghFlower(g, x - 2.2 * size, y - 6.5 * size, 2.5 * size, cols[seed % cols.length]);
    ghFlower(g, x + 3.4 * size, y - 5.0 * size, 2.1 * size, cols[(seed + 1) % cols.length]);
    if (seed % 3 === 0) ghFlower(g, x + 0.6 * size, y - 9.2 * size, 1.9 * size, cols[(seed + 2) % cols.length]);
  };
  const planter = (u0, u1, v0, v1, c1, c2, seed) => {
    /* 등각 나무 화분 상자 + 흙 + 꽃 */
    polyF([pt(u0, v1, 0), pt(u1, v1, 0), pt(u1, v1, 7.5), pt(u0, v1, 7.5)], vgrad([pt(u0, v1, 0), pt(u0, v1, 7.5)], c1, c2));
    polyF([pt(u1, v1, 0), pt(u1, v0, 0), pt(u1, v0, 7.5), pt(u1, v1, 7.5)], c2, c2);
    polyF([pt(u0, v0, 7.5), pt(u1, v0, 7.5), pt(u1, v1, 7.5), pt(u0, v1, 7.5)], cart ? '#6e4a2c' : '#6b4a30', 0);
    for (let i = 0; i < 4; i++) {
      const f = (i + 0.5) / 4;
      const [fx, fy] = pt(u0 + (u1 - u0) * f, v0 + (v1 - v0) * f, 8.2);
      g.fillStyle = leafCol2; g.beginPath(); g.ellipse(fx - 2, fy, 3.2, 1.8, -0.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = leafCol; g.beginPath(); g.ellipse(fx + 2, fy, 3.2, 1.8, 0.5, 0, Math.PI * 2); g.fill();
      ghFlower(g, fx, fy - 3.4 - (i % 2) * 1.2, 2.5, cols[(seed + i) % cols.length]);
    }
  };
  const topiary = (u, v, golden, seed) => {
    const [px, py] = pt(u, v, 0);
    /* 화분 */
    const potC1 = golden ? (cart ? '#ffd166' : '#f0c86a') : (cart ? '#d47b52' : '#c27a55');
    const potC2 = golden ? (cart ? '#e0a94a' : '#c99a48') : (cart ? '#b05f3c' : '#9c5f42');
    g.fillStyle = 'rgba(46,32,18,.24)'; g.beginPath(); g.ellipse(px, py + 1, 9, 3.6, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(px - 7, py - 10); g.lineTo(px + 7, py - 10); g.lineTo(px + 5.4, py); g.lineTo(px - 5.4, py); g.closePath();
    g.fillStyle = vgrad([[px, py - 10], [px, py]], potC1, potC2); g.fill(); g.strokeStyle = ink; g.lineWidth = lw; g.stroke();
    g.beginPath(); g.ellipse(px, py - 10, 7.6, 2.8, 0, 0, Math.PI * 2); g.fillStyle = potC1; g.fill(); g.stroke();
    /* 잎 공 3덩이 */
    const ballC = golden ? (cart ? '#e2c24e' : '#d9bc62') : leafCol;
    for (const [dx, dy, r] of [[0, -19, 8.6], [-5, -15, 6.2], [5, -15, 6.2]]) {
      g.beginPath(); g.arc(px + dx, py + dy, r, 0, Math.PI * 2); g.fillStyle = ballC; g.fill();
      if (cart) { g.strokeStyle = ink; g.lineWidth = 1.2; g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.arc(px + dx - r * 0.3, py + dy - r * 0.35, r * 0.34, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 4; i++) {
      const a = i * 1.6 + seed;
      ghFlower(g, px + Math.cos(a) * 5.2, py - 18 + Math.sin(a) * 3.8, 2.2 * 0.78 + 0.7, golden ? '#fff3b0' : cols[(seed + i) % cols.length]);
    }
    if (golden) {
      const tw = 0.35 + 0.5 * Math.abs(Math.sin(t * 2.6 + seed));
      g.globalAlpha = tw; g.fillStyle = '#fff3b0';
      for (const [dx, dy] of [[-7, -27], [6, -24], [1, -31]]) { g.beginPath(); g.arc(px + dx, py + dy, 1.5, 0, Math.PI * 2); g.fill(); g.fillRect(px + dx - 3, py + dy - 0.5, 6, 1); g.fillRect(px + dx - 0.5, py + dy - 3, 1, 6); }
      g.globalAlpha = 1;
    }
  };
  const lanternPost = (u, v, seed) => {
    const [bx, by] = pt(u, v, 0), [tx2, ty2] = pt(u, v, 48);
    g.fillStyle = 'rgba(46,32,18,.24)'; g.beginPath(); g.ellipse(bx, by + 1, 8, 3.2, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(bx, by, 6.4, 2.6, 0, 0, Math.PI * 2); g.fillStyle = cart ? '#d9d2c4' : '#c7beb0'; g.fill(); g.strokeStyle = ink; g.lineWidth = lw; g.stroke();
    g.strokeStyle = cart ? '#8f5c2e' : '#8a5e38'; g.lineWidth = cart ? 3.6 : 3.0; g.lineCap = 'round';
    g.beginPath(); g.moveTo(bx, by - 1); g.lineTo(tx2, ty2 + 4); g.stroke();
    g.strokeStyle = cart ? '#d39a5c' : 'rgba(210,168,110,.55)'; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(bx - 0.8, by - 2); g.lineTo(tx2 - 0.8, ty2 + 4); g.stroke();
    /* 램프 꼭지 + 매다는 등불 */
    g.beginPath(); g.arc(tx2, ty2 + 3, 3.4, 0, Math.PI * 2); g.fillStyle = cart ? '#f0c040' : '#e2c070'; g.fill(); g.strokeStyle = ink; g.lineWidth = cart ? 1.3 : 0.8; g.stroke();
    const sw = Math.sin(t * 1.6 + seed * 1.7) * 1.8;
    const lx = tx2 + 10 + sw, ly = ty2 + 8;
    g.strokeStyle = ink; g.lineWidth = 1.0; g.beginPath(); g.moveTo(tx2, ty2 + 5); g.lineTo(lx, ly - 4); g.stroke();
    const night = typeof ENV !== 'undefined' && ['sunset', 'night'].includes(ENV.phase);
    const ga = night ? 0.42 + 0.08 * Math.sin(t * 2.4 + seed) : 0.26 + 0.06 * Math.sin(t * 2.2 + seed);
    const gr = g.createRadialGradient(lx, ly + 2, 1, lx, ly + 2, 20);
    gr.addColorStop(0, `rgba(255,220,130,${ga})`); gr.addColorStop(1, 'rgba(255,220,130,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(lx, ly + 2, 20, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(lx - 6, ly - 2); g.lineTo(lx, ly - 7); g.lineTo(lx + 6, ly - 2); g.closePath(); g.fillStyle = cart ? '#8f5c2e' : '#8a5e38'; g.fill();
    g.beginPath(); if (g.roundRect) g.roundRect(lx - 5, ly - 2.5, 10, 10, 2.6); else g.rect(lx - 5, ly - 2.5, 10, 10);
    g.fillStyle = cart ? '#ffe28a' : '#ffe7a3'; g.fill(); g.strokeStyle = ink; g.lineWidth = cart ? 1.3 : 0.8; g.stroke();
    g.beginPath(); g.moveTo(lx - 3.6, ly + 0.4); g.lineTo(lx - 3.6, ly + 5.2); g.moveTo(lx + 3.6, ly + 0.4); g.lineTo(lx + 3.6, ly + 5.2); g.stroke();
    return [tx2, ty2 + 4];
  };
  const vineOn = (points, golden, seed) => {
    /* 제어점 목록을 따라 장미 덩굴 (잎·꽃이 풍성하게) */
    g.strokeStyle = golden ? (cart ? '#d9a93c' : '#c9a04a') : (cart ? '#3f8f3f' : '#4c8d3c');
    g.lineWidth = cart ? 2.0 : 1.5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length - 1; i += 2) g.quadraticCurveTo(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1]);
    g.stroke();
    for (let s = 0; s + 2 < points.length; s += 2) {
      const [x0, y0] = points[s], [cx2, cy2] = points[s + 1], [x1, y1] = points[s + 2];
      for (let k = 1; k <= 4; k++) {
        const u = k / 5;
        const x = (1 - u) * (1 - u) * x0 + 2 * (1 - u) * u * cx2 + u * u * x1;
        const y = (1 - u) * (1 - u) * y0 + 2 * (1 - u) * u * cy2 + u * u * y1;
        const side = (k + seed + s) % 2 ? 1 : -1;
        g.fillStyle = golden ? (k % 2 ? (cart ? '#e8c25e' : '#d9bc62') : leafCol2) : (k % 2 ? leafCol : leafCol2);
        g.beginPath(); g.ellipse(x + side * 4.2, y - 1.5, 4.0, 2.1, side * 0.55, 0, Math.PI * 2); g.fill();
        if (cart) { g.strokeStyle = ink; g.lineWidth = 0.8; g.stroke(); }
        if ((k + seed) % 2 === 0) {
          ghFlower(g, x - side * 3.4, y + 1.4, 2.8, golden ? (cart ? '#ffe28a' : '#f3dd96') : (cart ? (k % 4 ? '#ff9fb8' : '#ffe28a') : (k % 4 ? '#e88fae' : '#eed28e')));
        }
      }
    }
  };

  g.save(); g.lineJoin = 'round'; g.lineCap = 'round';

  /* ---------- 0) 모든 단계: 앞변 디딤돌 + 꽃포기 정돈 (기본 온실도 허전하지 않게) ---------- */
  for (let i = 0; i < 12; i++) {
    const f = i / 11, uu = -2.05 + f * 4.1;
    if (i % 2 === 0) { const [px, py] = pt(uu, 2.28, 0); pebble(px, py + 0.8, 5.0, 2.5, i); }
    else { const [fx, fy] = pt(uu, 2.3, 0); flowerTuft(fx, fy, 0.95, i); }
  }
  for (let i = 0; i < 12; i++) {
    const f = i / 11, vv = 2.05 - f * 4.1;
    if (i % 2 === 0) { const [px, py] = pt(2.28, vv, 0); pebble(px, py + 0.8, 5.0, 2.5, i + 1); }
    else { const [fx, fy] = pt(2.3, vv, 0); flowerTuft(fx, fy, 0.95, i + 2); }
  }
  /* 코너 풀숲 + 꽃 */
  { const [lx, ly] = pt(-2.3, 2.3, 0); flowerTuft(lx - 1, ly + 1, 1.25, 1); }
  { const [rx, ry] = pt(2.3, -2.3, 0); flowerTuft(rx + 1, ry + 1, 1.25, 3); }
  /* 앞 모서리(맨 앞 꼭짓점) 꽃 포인트 */
  { const [fx, fy] = pt(2.24, 2.24, 0); ghFlower(g, fx, fy - 4, 3.0, cols[lv % 4]); g.fillStyle = leafCol; g.beginPath(); g.ellipse(fx - 4, fy - 1.5, 4.2, 2.1, -0.5, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(fx + 4, fy - 1.5, 4.2, 2.1, 0.5, 0, Math.PI * 2); g.fill(); }

  /* ---------- 1) 2단계+: 등각 화분 상자 2개 + 모양 화분 2개 ---------- */
  if (lv >= 2) {
    planter(-1.82, -0.62, 2.28, 2.6, cart ? '#d39a5c' : '#b98552', cart ? '#8f5c2e' : '#8a5a36', 0);
    planter(2.28, 2.6, 0.72, 1.9, cart ? '#d39a5c' : '#b98552', cart ? '#8f5c2e' : '#8a5a36', 2);
    topiary(-2.42, 2.42, false, 1);
    topiary(2.42, -2.42, false, 3);
  }

  /* ---------- 2) 3단계+: 등각 등불 기둥 2개 + 전구 가랜드 + 장미 덩굴 2개 ---------- */
  if (lv >= 3) {
    const topL = lanternPost(-2.58, 2.58, 0);
    const topR = lanternPost(2.58, -2.58, 1);
    /* 전구 가랜드 — 두 등불 기둥 꼭지 사이로 처지는 곡선 */
    const cxg = sx, cyg = gy - 16;
    g.strokeStyle = cart ? '#2f2317' : 'rgba(70,52,32,.65)'; g.lineWidth = cart ? 1.4 : 1.1;
    g.beginPath(); g.moveTo(topL[0], topL[1]); g.quadraticCurveTo(cxg, cyg, topR[0], topR[1]); g.stroke();
    const nb = lv === 3 ? 9 : lv === 4 ? 12 : 15;
    for (let i = 1; i < nb; i++) {
      const u = i / nb, iu = 1 - u;
      const bx = iu * iu * topL[0] + 2 * iu * u * cxg + u * u * topR[0];
      const by = iu * iu * topL[1] + 2 * iu * u * cyg + u * u * topR[1];
      const tw = 0.62 + 0.38 * Math.sin(t * 2.7 + i * 1.4);
      const bc = lv >= 5 ? (i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#ffb3d1' : '#9fe0ff') : (i % 3 === 1 ? '#ffd88a' : '#ffe9b0');
      g.strokeStyle = ink; g.lineWidth = 0.8; g.beginPath(); g.moveTo(bx, by); g.lineTo(bx, by + 3.2); g.stroke();
      g.globalAlpha = 0.3 * tw; g.fillStyle = bc; g.beginPath(); g.arc(bx, by + 5.6, 5.2, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 0.98; g.beginPath(); g.arc(bx, by + 5.6, lv >= 5 ? 2.0 : 1.8, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      if (cart) { g.strokeStyle = ink; g.lineWidth = 0.9; g.beginPath(); g.arc(bx, by + 5.6, 1.9, 0, Math.PI * 2); g.stroke(); }
    }
    vineOn([pt(-2.05, 2.12, 4), [sx - 66, gy - 28], [sx - 54, gy - 58], [sx - 58, gy - 76], [sx - 44, gy - 86]], lv >= 5, 1);
    vineOn([pt(2.12, -2.05, 4), [sx + 66, gy - 28], [sx + 54, gy - 58], [sx + 58, gy - 76], [sx + 44, gy - 86]], lv >= 5, 2);
  }

  /* ---------- 3) 4단계+: 등각 꽃 아치 + 초승달 + 덩굴 ---------- */
  if (lv >= 4) {
    const vA = 2.34;
    const arch = (f) => { const u = 0.5 + f * 1.05; const z = 25 + Math.sin(f * Math.PI) * 13; return pt(u, vA, z); };
    /* 기둥 2개 */
    for (const f of [0, 1]) {
      const [ax, ay] = pt(0.5 + f * 1.05, vA, 0), [bx, by] = pt(0.5 + f * 1.05, vA, 25);
      g.strokeStyle = cart ? '#fffaf0' : '#f4ead2'; g.lineWidth = 4.6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      g.strokeStyle = ink; g.lineWidth = 1.0; g.beginPath(); g.moveTo(bx - 2.3, by); g.lineTo(ax - 2.3, ay); g.moveTo(bx + 2.3, by); g.lineTo(ax + 2.3, ay); g.stroke();
    }
    /* 아치 곡선 */
    const pts = []; for (let i = 0; i <= 12; i++) pts.push(arch(i / 12));
    g.strokeStyle = cart ? '#fffaf0' : '#f4ead2'; g.lineWidth = 5.2; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke();
    g.strokeStyle = ink; g.lineWidth = 1.1;
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke();
    /* 아치에 핀 꽃·잎 */
    for (let i = 1; i < 11; i++) {
      const [fx, fy] = pts[i];
      g.fillStyle = i % 2 ? leafCol : leafCol2; g.beginPath(); g.ellipse(fx - 1, fy + 2.4, 3.6, 2.0, 0.5, 0, Math.PI * 2); g.fill();
      ghFlower(g, fx + (i % 2 ? 1.6 : -1.6), fy - 1.6 + (i % 3), 2.9, cols[i % cols.length]);
    }
    /* 아치 꼭대기 등불 */
    { const [ax, ay] = arch(0.5); const sw = Math.sin(t * 1.8) * 1.6;
      g.strokeStyle = ink; g.lineWidth = 1.0; g.beginPath(); g.moveTo(ax, ay - 3); g.lineTo(ax + sw, ay + 6); g.stroke();
      const gr = g.createRadialGradient(ax + sw, ay + 10, 1, ax + sw, ay + 10, 18);
      gr.addColorStop(0, 'rgba(255,220,130,.34)'); gr.addColorStop(1, 'rgba(255,220,130,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(ax + sw, ay + 10, 18, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(ax + sw, ay + 10, 3.6, 0, Math.PI * 2); g.fillStyle = cart ? '#ffe28a' : '#ffe7a3'; g.fill(); g.strokeStyle = ink; g.lineWidth = cart ? 1.2 : 0.8; g.stroke();
    }
    /* 초승달 장식 (왼쪽 등불 기둥 옆) + 덩굴 2개 */
    { const [mx, my] = pt(-1.7, 2.2, 22);
      g.save(); g.translate(mx - 8, my - 6); g.rotate(Math.sin(t * 1.2) * 0.1);
      g.fillStyle = lv >= 5 ? '#ffe08a' : (cart ? '#dfe6ff' : '#dde4f5');
      g.beginPath(); g.arc(0, 0, 5.2, 0.5, Math.PI * 2 - 0.5); g.fill();
      if (cart) { g.strokeStyle = ink; g.lineWidth = 1.1; g.stroke(); }
      g.globalAlpha = 0.5 + 0.4 * Math.abs(Math.sin(t * 2)); g.fillStyle = '#fff6c9'; g.beginPath(); g.arc(9, -9, 1.4, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      g.restore();
    }
    vineOn([pt(1.75, 2.15, 6), [sx + 4, gy - 28], [sx - 10, gy - 56], [sx - 2, gy - 74], [sx - 14, gy - 88]], lv >= 5, 3);
    vineOn([pt(2.15, 1.2, 4), [sx + 50, gy - 26], [sx + 40, gy - 48], [sx + 46, gy - 62], [sx + 36, gy - 72]], lv >= 5, 4);
  }

  /* ---------- 4) 5단계: 황금 화분 · 오로라 리본 · 황금 왕관 · 별빛 캐노피 · 반딧불 ---------- */
  if (lv >= 5) {
    topiary(-2.3, 2.72, true, 5);
    topiary(2.72, -2.3, true, 7);
    /* 오로라 리본 */
    g.save();
    g.globalAlpha = 0.45 + 0.14 * Math.sin(t * 1.4);
    for (let k = 0; k < 3; k++) {
      const yy = imgTop + 2 + k * 7;
      const gd = g.createLinearGradient(sx - 62, 0, sx + 62, 0);
      gd.addColorStop(0, 'rgba(120,231,255,0)');
      gd.addColorStop(0.25, k === 0 ? 'rgba(120,231,255,.7)' : k === 1 ? 'rgba(183,156,255,.7)' : 'rgba(255,209,102,.7)');
      gd.addColorStop(0.75, k === 0 ? 'rgba(183,156,255,.6)' : k === 1 ? 'rgba(255,180,220,.66)' : 'rgba(120,231,255,.6)');
      gd.addColorStop(1, 'rgba(255,255,255,0)');
      g.strokeStyle = gd; g.lineWidth = 4.4 - k * 0.7; g.lineCap = 'round';
      g.beginPath(); g.moveTo(sx - 58, yy + 10);
      g.bezierCurveTo(sx - 28, yy - 12 + Math.sin(t + k) * 3, sx + 20, yy + 12 + Math.cos(t * 1.1 + k) * 3, sx + 60, yy - 2);
      g.stroke();
    }
    g.restore();
    /* 황금 왕관 (지붕 꼭대기) */
    { const cx0 = sx, cy0 = imgTop - 4 + Math.sin(t * 1.6) * 1.2;
      g.save();
      g.fillStyle = '#ffd166'; g.strokeStyle = cart ? '#1d160f' : '#a36a1f'; g.lineWidth = cart ? 1.5 : 1.1; g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(cx0 - 10, cy0); g.lineTo(cx0 - 12, cy0 - 10); g.lineTo(cx0 - 5, cy0 - 5); g.lineTo(cx0, cy0 - 13.5); g.lineTo(cx0 + 5, cy0 - 5); g.lineTo(cx0 + 12, cy0 - 10); g.lineTo(cx0 + 10, cy0);
      g.closePath(); g.fill(); g.stroke();
      g.beginPath(); if (g.roundRect) g.roundRect(cx0 - 10, cy0 - 1, 20, 4, 1.6); else g.rect(cx0 - 10, cy0 - 1, 20, 4); g.fillStyle = '#ffe28a'; g.fill(); g.stroke();
      g.fillStyle = '#e46a80'; g.beginPath(); g.arc(cx0, cy0 - 2.5, 1.8, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#6fc4e8'; g.beginPath(); g.arc(cx0 - 5.2, cy0 - 2.5, 1.3, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#b08cdc'; g.beginPath(); g.arc(cx0 + 5.2, cy0 - 2.5, 1.3, 0, Math.PI * 2); g.fill();
      g.restore();
    }
    /* 황금 별빛 캐노피 */
    g.save();
    g.globalCompositeOperation = 'lighter';
    const cg = g.createRadialGradient(sx, sy - 58, 6, sx, sy - 58, 90);
    const ca = 0.2 + 0.07 * Math.sin(t * 1.8);
    cg.addColorStop(0, `rgba(255,214,120,${ca})`);
    cg.addColorStop(0.45, `rgba(140,230,255,${ca * 0.5})`);
    cg.addColorStop(0.75, `rgba(190,150,255,${ca * 0.3})`);
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = cg; g.beginPath(); g.ellipse(sx, sy - 58, 88, 72, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 12; i++) {
      const ph = ((t * 0.35 + i / 12) % 1), a = i * 2.4;
      const px = sx + Math.cos(a) * (28 + (i % 4) * 12) + Math.sin(t + i) * 3;
      const py = sy - 62 + Math.sin(a * 1.2) * (18 + (i % 3) * 8) - ph * 10;
      g.globalAlpha = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * 3.2 + i * 1.7), 2);
      g.fillStyle = i % 3 === 0 ? '#fff6c9' : i % 3 === 1 ? '#bde8ff' : '#ffd9f0';
      g.beginPath(); g.arc(px, py, 1.5, 0, Math.PI * 2); g.fill();
      g.fillRect(px - 3.4, py - 0.5, 6.8, 1); g.fillRect(px - 0.5, py - 3.4, 1, 6.8);
    }
    g.restore();
    /* 반딧불 — 기단 둘레를 천천히 돈다 */
    for (let i = 0; i < 8; i++) {
      const a = t * 0.7 + i * 0.8;
      const px = sx + Math.cos(a) * (58 + (i % 3) * 9), py = gy - 10 + Math.sin(a * 1.3) * 9 - (i % 3) * 6;
      const tw = 0.35 + 0.55 * Math.abs(Math.sin(t * 2.2 + i));
      g.globalAlpha = tw; g.fillStyle = i % 2 ? '#fff6c9' : '#ffe08a';
      g.beginPath(); g.arc(px, py, 1.7, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1;
    }
  }
  g.restore();
}

function drawGreenhouseCrops(sx, sy) {
  const plots = S.me?.garden?.plots || [];
  if (!plots.length) return;
  /* 화단 6칸(1단계) → 9칸 → 12칸까지 온실 안에 차례로 자란다 */
  /* 화단 6칸(1단계) → 9칸 → 12칸 → 16칸 → 20칸(5단계)까지 온실 안에 차례로 자란다 */
  const spots = [
    [-40, -52], [-18, -46], [4, -44], [26, -48], [-28, -28], [16, -26],
    [-52, -38], [38, -36], [-8, -60], [14, -60], [-34, -18], [28, -18],
    [-50, -22], [40, -22], [-22, -34], [6, -30], [-46, -8], [42, -8], [-4, -16], [20, -38]
  ];
  ctx.save();
  for (let i = 0; i < Math.min(spots.length, plots.length); i++) {
    const pl = plots[i];
    if (!pl || !pl.crop) continue;
    const info = CROP_VIS[pl.crop] || (pl.rare ? { c: '#c88ce0' } : CROP_VIS.basil);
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
    if (isCartoon()) { ctx.save(); ctx.strokeStyle = CARTOON_INK; ctx.lineWidth = 1.1; ctx.stroke(); ctx.restore(); }
    ctx.fillStyle = 'rgba(255,255,255,.4)';
    ctx.beginPath(); ctx.ellipse(x - r * 0.25, y - r * 0.3, r * 0.3, r * 0.35, -0.4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

/* ---------- 낮은 울타리 · 담장 (집 앞마당 8곳 + 야외 밭) ----------
   지형 레이어에 정적으로 그려서(테두리·울타리는 길·문·밭 타일을 막지 않는다 — 100% 걸어 다닐 수 있음).
   · 집 8채: 앞마당(7×5) 둘레에 아늑한 낮은 크림 피켓 울타리. 문·동네 길·대로가 지나는 변은 활짝 열어 둔다.
   · 야외 밭: 밭 흙('d') 무리 둘레에 시골 통나무 레일 울타리. 길(대로·순환로)에 닿은 변은 입구로 열어 둔다. */
const FENCE_INFO = { houses: [], farms: [], segments: 0, gaps: 0, drawn: [] };

/** 등각 타일 가장자리 한 칸(약 18px)의 낮은 울타리 조각.
 *  style 'garden' = 크림 화이트 피켓 + 나무 기둥 · 'farm' = 통나무 말뚝 + 가로 레일 2줄 */
function drawFenceSeg(g, ax, ay, bx, by, style, seed) {
  const len = Math.hypot(bx - ax, by - ay);
  if (len < 1) return;
  const cart = isCartoon();
  const inkStroke = cart ? CARTOON_INK : null;
  const P = (t, up) => [ax + (bx - ax) * t, ay + (by - ay) * t - (up || 0)];
  g.save();
  g.lineCap = 'round';
  // 바닥 그림자
  g.strokeStyle = 'rgba(46,32,18,.22)';
  g.lineWidth = 4.4;
  g.beginPath(); g.moveTo(ax + 0.6, ay + 0.9); g.lineTo(bx + 0.6, by + 0.9); g.stroke();
  if (style === 'garden') {
    // 가로대 2줄 (피켓 뒤)
    for (const up of [3.1, 6.0]) {
      g.strokeStyle = '#8a6238'; g.lineWidth = 2.3;
      g.beginPath(); g.moveTo(...P(0, up)); g.lineTo(...P(1, up)); g.stroke();
      g.strokeStyle = '#f6e2ba'; g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(...P(0, up - 0.35)); g.lineTo(...P(1, up - 0.35)); g.stroke();
    }
    // 세로 피켓 3장 (가운데 피켓이 살짝 높다)
    for (let k = 0; k < 3; k++) {
      const [px, py] = P(0.2 + k * 0.3, 0);
      const h = 8.4 + (k === 1 ? 0.8 : 0);
      g.fillStyle = cart ? '#fffaf0' : '#fff6e2';
      g.strokeStyle = inkStroke || '#7a5630';
      g.lineWidth = cart ? 1.35 : 1.05;
      g.beginPath();
      if (g.roundRect) g.roundRect(px - 1.5, py - h, 3.0, h, 1.1); else g.rect(px - 1.5, py - h, 3.0, h);
      g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,.8)';
      g.fillRect(px - 1.05, py - h + 1.2, 0.85, h - 2.2);
    }
    // 양 끝 나무 기둥 + 둥근 기둥머리
    for (const t of [0, 1]) {
      const [px, py] = P(t, 0);
      g.fillStyle = cart ? '#c98d52' : '#b07a45';
      g.strokeStyle = inkStroke || '#5c3a1e';
      g.lineWidth = cart ? 1.4 : 1.1;
      g.beginPath();
      if (g.roundRect) g.roundRect(px - 2.1, py - 10.4, 4.2, 10.4, 1.4); else g.rect(px - 2.1, py - 10.4, 4.2, 10.4);
      g.fill(); g.stroke();
      g.fillStyle = '#e8c08d';
      g.beginPath();
      if (g.roundRect) g.roundRect(px - 2.3, py - 11.7, 4.6, 2.7, 1.35); else g.rect(px - 2.3, py - 11.7, 4.6, 2.7);
      g.fill(); g.stroke();
    }
  } else {
    // 통나무 가로 레일 2줄
    for (const [up, th] of [[4.3, 2.5], [8.0, 2.3]]) {
      g.strokeStyle = inkStroke || '#4f3219'; g.lineWidth = cart ? th + 2.0 : th + 1.4;
      g.beginPath(); g.moveTo(...P(0, up)); g.lineTo(...P(1, up)); g.stroke();
      g.strokeStyle = cart ? '#d99a5e' : '#bd8550'; g.lineWidth = th;
      g.beginPath(); g.moveTo(...P(0, up)); g.lineTo(...P(1, up)); g.stroke();
      g.strokeStyle = 'rgba(255,232,190,.62)'; g.lineWidth = 0.9;
      g.beginPath(); g.moveTo(...P(0, up - th * 0.32)); g.lineTo(...P(1, up - th * 0.32)); g.stroke();
    }
    // 말뚝 (양 끝) — 씨드로 살짝 높낮이
    for (const t of [0, 1]) {
      const [px, py] = P(t, 0);
      const hh = (Math.floor(hash2(Math.round(px), Math.round(py), seed + 5) * 3) === 0) ? 1.1 : 0;
      g.fillStyle = cart ? '#c98d52' : '#a56f3f';
      g.strokeStyle = inkStroke || '#4a2f18';
      g.lineWidth = cart ? 1.4 : 1.1;
      g.beginPath();
      if (g.roundRect) g.roundRect(px - 2.4, py - 11.2 - hh, 4.8, 11.2 + hh, 1.5); else g.rect(px - 2.4, py - 11.2 - hh, 4.8, 11.2 + hh);
      g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,226,178,.5)';
      g.fillRect(px - 1.7, py - 10.4 - hh, 1.3, 9.2 + hh);
      g.fillStyle = '#e8c08b';
      g.beginPath();
      if (g.roundRect) g.roundRect(px - 2.5, py - 12.6 - hh, 5.0, 2.8, 1.4); else g.rect(px - 2.5, py - 12.6 - hh, 5.0, 2.8);
      g.fill(); g.stroke();
    }
  }
  g.restore();
}

function drawVillageFences(g) {
  FENCE_INFO.houses = []; FENCE_INFO.farms = []; FENCE_INFO.segments = 0; FENCE_INFO.gaps = 0; FENCE_INFO.drawn = []; FENCE_INFO.lanterns = [];
  if (!T.buildings || !T.buildings.length) return;
  const inMap = (x, y) => x >= 0 && y >= 0 && x < MAP_N && y < MAP_N;
  const isRoad = (x, y) => inMap(x, y) && (T.tiles[idxOf(x, y)] === 's' || T.tiles[idxOf(x, y)] === 'p');
  const addSeg = (kind, ax, ay, bx, by, style, seed, owner) => {
    drawFenceSeg(g, ax, ay, bx, by, style, seed);
    FENCE_INFO.segments++;
    FENCE_INFO.drawn.push({ kind, x: (ax + bx) / 2, y: (ay + by) / 2, ax, ay, bx, by });
    owner.segments++;
  };
  // 1) 집 8채 — 앞마당(7×5: x±3 · y-3..y+1) 둘레
  let hi = 0;
  for (const b of T.buildings) {
    if (b.kind !== 'house') continue;
    const info = { id: b.id, x: b.x, y: b.y, segments: 0, gaps: 0 };
    const x0 = b.x - 3, x1 = b.x + 3, y0 = b.y - 3, y1 = b.y + 1;
    const houseStyle = ((Number.isFinite(b.houseIndex) ? b.houseIndex : hi) % 2 === 1) ? 'farm' : 'garden';   // 한 채 걸러 시골 레일 울타리로 변화
    hi++;
    // 위쪽 변 — 타일 (x, y0)의 위-오른쪽 변(T→R). 바깥 이웃 (x, y0-1)
    for (let x = x0; x <= x1; x++) {
      if (isRoad(x, y0)) { info.gaps++; continue; }
      const { sx, sy } = tileScreen(x, y0, T.heights[idxOf(x, y0)] || 0);
      addSeg('house', sx, sy, sx + 16, sy + 8, houseStyle, x * 7 + y0, info);
    }
    // 오른쪽 변 — 타일 (x1, y)의 아래-오른쪽 변(R→B). 바깥 이웃 (x1+1, y)
    for (let y = y0; y <= y1; y++) {
      if (isRoad(x1, y)) { info.gaps++; continue; }
      const { sx, sy } = tileScreen(x1, y, T.heights[idxOf(x1, y)] || 0);
      addSeg('house', sx + 16, sy + 8, sx, sy + 16, houseStyle, x1 * 7 + y, info);
    }
    // 아래쪽 변 — 타일 (x, y1)의 아래-왼쪽 변(L→B). 바깥 이웃 (x, y1+1)
    for (let x = x0; x <= x1; x++) {
      if (isRoad(x, y1)) { info.gaps++; continue; }
      const { sx, sy } = tileScreen(x, y1, T.heights[idxOf(x, y1)] || 0);
      addSeg('house', sx - 16, sy + 8, sx, sy + 16, houseStyle, x * 7 + y1, info);
    }
    // 왼쪽 변 — 타일 (x0, y)의 위-왼쪽 변(T→L). 바깥 이웃 (x0-1, y)
    for (let y = y0; y <= y1; y++) {
      if (isRoad(x0, y)) { info.gaps++; continue; }
      const { sx, sy } = tileScreen(x0, y, T.heights[idxOf(x0, y)] || 0);
      addSeg('house', sx, sy, sx - 16, sy + 8, houseStyle, x0 * 7 + y, info);
    }
    FENCE_INFO.houses.push(info);
  }
  // 2) 야외 밭 — 밭 흙('d') 타일 무리 둘레에 시골 레일 울타리 (길에 닿은 변은 입구로 열어 둔다)
  const seen = new Uint8Array(MAP_TILES);
  for (let i = 0; i < MAP_TILES; i++) {
    if (T.tiles[i] !== 'd' || seen[i]) continue;
    const stack = [i]; seen[i] = 1; const cells = [];
    while (stack.length) {
      const k = stack.pop(); cells.push(k);
      const x = k % MAP_N, y = (k / MAP_N) | 0;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!inMap(nx, ny)) continue;
        const ni = idxOf(nx, ny);
        if (!seen[ni] && T.tiles[ni] === 'd') { seen[ni] = 1; stack.push(ni); }
      }
    }
    const set = new Set(cells);
    const info = { tiles: cells.length, segments: 0, gaps: 0 };
    // 주민 집 앞마당 안의 밭은 집 피켓 울타리 안에 있으므로 밭 레일 울타리를 따로 두지 않는다 (이중 울타리 방지)
    const insideYard = cells.every(k => {
      const x = k % MAP_N, y = (k / MAP_N) | 0;
      return T.buildings.some(b => b.kind === 'house' && x >= b.x - 3 && x <= b.x + 3 && y >= b.y - 3 && y <= b.y + 1);
    });
    if (insideYard) { info.yard = true; FENCE_INFO.farms.push(info); continue; }
    for (const k of cells) {
      const x = k % MAP_N, y = (k / MAP_N) | 0;
      const { sx, sy } = tileScreen(x, y, T.heights[k] || 0);
      const seed = x * 5 + y * 11;
      // 위 이웃 (x, y-1) → T→R
      if (!inMap(x, y - 1) || !set.has(idxOf(x, y - 1))) {
        if (isRoad(x, y - 1)) info.gaps++;
        else if (inMap(x, y - 1)) addSeg('farm', sx, sy, sx + 16, sy + 8, 'farm', seed, info);
      }
      // 오른쪽 이웃 (x+1, y) → R→B
      if (!inMap(x + 1, y) || !set.has(idxOf(x + 1, y))) {
        if (isRoad(x + 1, y)) info.gaps++;
        else if (inMap(x + 1, y)) addSeg('farm', sx + 16, sy + 8, sx, sy + 16, 'farm', seed + 1, info);
      }
      // 아래 이웃 (x, y+1) → L→B
      if (!inMap(x, y + 1) || !set.has(idxOf(x, y + 1))) {
        if (isRoad(x, y + 1)) info.gaps++;
        else if (inMap(x, y + 1)) addSeg('farm', sx - 16, sy + 8, sx, sy + 16, 'farm', seed + 2, info);
      }
      // 왼쪽 이웃 (x-1, y) → T→L
      if (!inMap(x - 1, y) || !set.has(idxOf(x - 1, y))) {
        if (isRoad(x - 1, y)) info.gaps++;
        else if (inMap(x - 1, y)) addSeg('farm', sx, sy, sx - 16, sy + 8, 'farm', seed + 3, info);
      }
    }
    FENCE_INFO.farms.push(info);
  }
  FENCE_INFO.gaps = FENCE_INFO.houses.reduce((a, h) => a + h.gaps, 0) + FENCE_INFO.farms.reduce((a, f) => a + (f.gaps || 0), 0);
  // 밤에 불을 켤 길가 호롱 위치도 여기서 한 번만 추려 둔다
  const lanterns = [];
  for (let i = 0; i < MAP_TILES; i++) {
    if (T.tiles[i] !== 'p') continue;
    const x = i % MAP_N, y = (i / MAP_N) | 0;
    if (hash2(x, y, 17) < 0.88) continue;
    const { sx, sy } = tileScreen(x, y, T.heights[i] || 0);
    lanterns.push({ sx, sy: sy - 5, seed: x * 1.3 + y * 0.7 });
  }
  FENCE_INFO.lanterns = lanterns;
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
  const cart = isCartoon();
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
      const sideFn = isCartoon() ? drawTileSideCartoon : drawTileSide;
      if (dSW > 0) sideFn(ctx, 'sw', sx, sy, Math.min(dSW, 64), p, x * 31 + y * 17);
      if (dSE > 0) sideFn(ctx, 'se', sx, sy, Math.min(dSE, 64), p, x * 13 + y * 29);
      const hsh = hash2(x, y, 3);
      const v = hsh > 0.93 ? 4 : hsh > 0.72 ? 3 : hsh > 0.5 ? 2 : hsh > 0.28 ? 1 : 0;
      const top = TOP[kind + v];
      if (top) ctx.drawImage(top, sx - 16.75, sy - 0.38, 33.5, 16.75);
      if (cart && kind === 'g' && hash2(x, y, 131) > 0.9) {
        // 카툰 벡터 풀밭 — 드물고 자연스럽게 흩어진 윤곽 있는 꽃 (타일 좌표 시드로 위치·색·크기가 다르다)
        const fx = sx + (hash2(x, y, 211) - 0.5) * 18, fy = sy + 8 + (hash2(x, y, 233) - 0.5) * 7;
        const fc = hash2(x, y, 173);
        const petal = fc > 0.62 ? p.flower : fc > 0.28 ? p.flower2 : p.flower;
        cartoonFlower(ctx, fx, fy, 3.9 + hash2(x, y, 251) * 1.4, petal, p.flower3 || '#fff7e0', 0.85);
        if (hash2(x, y, 293) > 0.965) cartoonFlower(ctx, fx + 8, fy + 3.4, 3.1, p.flower, p.flower3 || '#fff7e0', 0.7);
      }
      if (kind === 'w') {
        const hp = hash2(x, y, 71);
        if (hp > 0.965) ctx.drawImage(PAD_SPR, sx - 8.5, sy + 2.5, 17, 10.6);
        else if (hp > 0.945) ctx.drawImage(DUCK_SPR, sx - 8, sy + 2, 16, 11.7);
        else if (hp > 0.925) ctx.drawImage(PAD_SPR, sx - 11, sy + 5, 12.5, 7.8);
      }
    }
  }
  drawTileSeams();
  // 낮은 울타리·담장 (집 앞마당 8곳 + 야외 밭) — 타일 위에 정적으로 한 번만
  drawVillageFences(g);
  // Phase 11 시설 3곳(🍳 찻집 · ✉️ 우체국 · 🛍️ 플리마켓 광장)의 구역 바닥 — 지형 레이어에 한 번만
  if (window.PorongV3UI && PorongV3UI.paintWorldGround) { try { PorongV3UI.paintWorldGround(g); } catch (e) { console.error('[v3] ground', e); } }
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

/* ---------- 💬 NPC 감정 표현 (불꽃놀이 축하 + 일상 맥락 이모지) ----------
   S.npcEmotions: npcId -> { emoji, text, startAt, until, cheer } — 이름표 위에 겹치지 않게 별도 DOM 말풍선 + 몸짓 */
const NPC_FW_REACTIONS = [
  { emoji: '👏', text: '짝짝짝!' }, { emoji: '🤩', text: '오~!!' }, { emoji: '😍', text: '와 예쁘다!' },
  { emoji: '😮', text: '와아…!' }, { emoji: '🎆', text: '최고야!' }, { emoji: '✨', text: '반짝반짝!' },
  { emoji: '🥳', text: '신난다~!' }, { emoji: '👏', text: '짝짝짝!' }
];
function npcExpress(npcId, emoji, text = '', ms = 2200, opts = {}) {
  if (!npcId) return;
  const now = performance.now();
  const startAt = opts.startAt !== undefined ? opts.startAt : now;
  S.npcEmotions.set(npcId, { emoji, text, startAt, until: startAt + ms, cheer: !!opts.cheer });
}
function triggerNpcFireworkReaction(info) {
  if (!S.npcs.length) return 0;
  const now = performance.now();
  const size = info && info.size ? info.size : 180;
  const want = size >= 220 ? 3 : 2;
  const pool = S.npcs.filter(n => now - (S.npcReactAt.get(n.id) || -99999) > 2400 && !S.npcBubbles.has(n.id));
  // 위치가 흩어진 주민이 자연스럽게 번갈아 반응하도록 섞는다
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  let count = 0;
  for (let i = 0; i < Math.min(want, pool.length); i++) {
    const n = pool[i];
    const r = NPC_FW_REACTIONS[Math.floor(Math.random() * NPC_FW_REACTIONS.length)];
    const startAt = now + i * 190 + Math.random() * 220;
    S.npcReactAt.set(n.id, startAt + 2400);
    S.npcEmotions.set(n.id, { emoji: r.emoji, text: r.text, startAt, until: startAt + 2150, cheer: true, firework: true });
    count++;
  }
  return count;
}
function queueAmbientNpcEmotion(n, rp, ts) {
  const w = ENV.weather;
  let emoji = '', text = '';
  const dx = S.pos.x - rp.x, dy = S.pos.y - rp.y;
  const nearPlayer = Math.hypot(dx, dy) < 2.4;
  const now = performance.now();
  if (w === 'rain') { emoji = '☔'; text = '비 오네~'; }
  else if (w === 'snow') { emoji = '❄️'; text = '눈이다!'; }
  else if (w === 'blossom') { emoji = '🌸'; text = '꽃 피었네!'; }
  else if (ENV.phase === 'night') { emoji = '😴'; text = '밤이네~'; }
  else if (nearPlayer && now - (rp.lastGreetAt || -99999) > 9000) { emoji = Math.random() < 0.5 ? '👋' : '😊'; text = emoji === '👋' ? '안녕!' : '반가워요~'; rp.lastGreetAt = now; }
  else {
    const pool = [['💬', '수다수다~'], ['😄', '기분 좋은 날!'], ['🎵', '흥얼흥얼~'], ['😊', '평화롭네~']];
    const p = pool[Math.floor(Math.random() * pool.length)]; emoji = p[0]; text = p[1];
  }
  npcExpress(n.id, emoji, text, 2400, { cheer: false });
  rp.nextEmoteAt = ts + 6500 + Math.random() * 7500;
}

/* ---------- 🧑‍🌾 살아 움직이는 주민 NPC 일상 (독립 생활 상태 기계) ----------
   각 주민은 자기 역할·성격에 따라 마을 곳곳을 오가며 서로 다른 일을 한다.
   roam(집 앞 산책) · inspect_crop(온실 화분 살피기) · water_garden(화단에 물 주기) · fish_watch(물가 구경)
   · browse_stall(가판대 구경) · use_decor(벤치 앉기·모닥불 쬐기·분수 구경) · chat_npc(다른 주민과 마주 보고 수다 💬/😄)
   · sprint(신나게 달리기) · sit_rest(집 앞마당에서 잠깐 쉬기) */
let NPC_SPOTS = null;
function npcSpots() {
  if (NPC_SPOTS && NPC_SPOTS.mapRef === T.tiles) return NPC_SPOTS;
  const walkAt = (x, y) => x >= 0 && y >= 0 && x < MAP_N && y < MAP_N && walkable(x, y);
  const around = (tx, ty, diag = true) => {
    const out = [];
    const dirs = diag ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of dirs) { const x = tx + dx, y = ty + dy; if (walkAt(x, y)) out.push({ x: x + 0.5, y: y + 0.5 }); }
    return out;
  };
  const gh = [];
  for (const [gx, gy] of GH_TILES) for (const pt of around(gx, gy)) if (!gh.some(q => q.x === pt.x && q.y === pt.y)) gh.push(pt);
  const stall = around(STALL_SITE.x, STALL_SITE.y);
  const water = [];
  for (let y = 1; y < MAP_N - 1; y++) for (let x = 1; x < MAP_N - 1; x++) {
    if (!walkAt(x, y)) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => T.tiles[idxOf(x + dx, y + dy)] === 'w')) water.push({ x: x + 0.5, y: y + 0.5 });
  }
  const plaza = [];
  for (let y = 19; y <= 29; y++) for (let x = 19; x <= 29; x++) if (walkAt(x, y) && Math.hypot(x - 24, y - 24) <= 5.4) plaza.push({ x: x + 0.5, y: y + 0.5 });
  NPC_SPOTS = { mapRef: T.tiles, gh, stall, water, plaza };
  return NPC_SPOTS;
}
function npcPick(arr) { return arr && arr.length ? arr[Math.floor(Math.random() * arr.length)] : ''; }
function npcPersonaWeights(n) {
  const id = n.templateId || '';
  const w = { roam: 2.2, sit_rest: 1.2, chat_npc: 2.2, use_decor: 1.2, inspect_crop: 0.8, water_garden: 0.6, fish_watch: 0.5, browse_stall: 0.5, sprint: 0.5 };
  if (['rabbit', 'deer', 'mushroom'].includes(id)) { w.inspect_crop = 3.4; w.water_garden = 3.4; w.sit_rest = 1.6; }
  else if (id === 'otter') { w.fish_watch = 5.5; w.sit_rest = 1.4; w.chat_npc = 1.0; }
  else if (id === 'fox') { w.browse_stall = 5.2; w.sprint = 1.0; }
  else if (['painter', 'owl', 'swan', 'raccoon'].includes(id)) { w.use_decor = 3.4; w.inspect_crop = 1.4; w.chat_npc = 2.0; }
  else if (['corgi', 'squirrel', 'bear', 'sheep', 'frog', 'hedgehog', 'cat'].includes(id)) { w.sprint = 1.4; w.chat_npc = 2.6; w.use_decor = 1.8; w.browse_stall = 0.8; }
  return w;
}
/** 꾸며 둔 소품 종류별로 주민이 하는 행동(앉기/모닥불 쬐기/물구경/둘러보기) */
function npcDecorAct(d) {
  const id = d.item;
  if (['bench', 'swing', 'hammock', 'picnic', 'pergola'].includes(id)) {
    return { sit: true, emoji: '😌', dur: 4800 + Math.random() * 2600, lean: 0,
      texts: ['앉으니 참 따뜻하네~', '여기 앉아 쉬는 맛이 있지~', '잠깐 숨 돌리기 딱 좋다!'] };
  }
  if (id === 'campfire') {
    return { sit: false, emoji: '🔥', dur: 4200 + Math.random() * 2200, lean: 0.06,
      texts: ['모닥불이 참 따뜻하네~', '불멍은 못 참지~', '몸이 후끈후끈해진다!'] };
  }
  if (['fountain', 'pond_mini', 'wishing_well', 'birdbath'].includes(id)) {
    return { sit: false, emoji: '💧', dur: 3800 + Math.random() * 2000, lean: 0.08,
      texts: ['물소리가 참 맑다~', '찰랑찰랑 신기하네~', '시원한 기운이 느껴져~'] };
  }
  return { sit: false, emoji: pickNpc(['✨', '👀', '🌼']), dur: 3000 + Math.random() * 1800, lean: 0.06,
    texts: ['어, 이건 뭐지~', '정말 예쁘게 꾸몄다!', '구경하는 재미가 있네~'] };
}
function pickNpc(arr) { return npcPick(arr); }
function npcNeighborTiles(n, radius = 1) {
  const out = [];
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
    if (!dx && !dy) continue;
    const x = n.x + dx, y = n.y + dy;
    if (x >= 0 && y >= 0 && x < MAP_N && y < MAP_N && walkable(x, y)) out.push({ x: x + 0.5, y: y + 0.5 });
  }
  return out;
}
function npcChooseActivityKind(n, rp) {
  const spots = npcSpots();
  const w = npcPersonaWeights(n);
  const avail = [];
  const add = (kind, weight) => { if (weight > 0) avail.push({ kind, weight }); };
  if (spots.gh.length) { add('inspect_crop', w.inspect_crop); add('water_garden', w.water_garden); }
  if (spots.water.length) add('fish_watch', w.fish_watch);
  if (spots.stall.length) add('browse_stall', w.browse_stall);
  if ((T.decor || []).some(d => d && d.active !== false)) add('use_decor', w.use_decor);
  const partnerOk = S.npcs.some(o => {
    if (o.id === n.id) return false;
    const op = S.npcRoam.get(o.id);
    if (!op || op.act || S.npcApproach.has(o.id)) return false;
    const emo = S.npcEmotions.get(o.id);
    if (emo && emo.cheer) return false;
    return Math.hypot(op.x - rp.x, op.y - rp.y) < 12;
  });
  if (partnerOk) add('chat_npc', w.chat_npc);
  add('sprint', w.sprint);
  add('sit_rest', w.sit_rest);
  add('roam', w.roam);
  let total = 0; for (const a of avail) total += a.weight;
  let r = Math.random() * total;
  for (const a of avail) { r -= a.weight; if (r <= 0) return a.kind; }
  return 'roam';
}
/** NPC가 다음에 할 일을 고르고 그 자리로 출발한다 (BFS 길찾기). 실패하면 집 앞 산책으로 대신한다 */
function npcStartAct(n, rp, ts) {
  const spots = npcSpots();
  const tryGo = (pt, act) => {
    const path = findPath(rp.x, rp.y, Math.floor(pt.x), Math.floor(pt.y));
    if (!path.length) return false;
    rp.npcPath = path;
    rp.act = Object.assign({ gx: Math.floor(pt.x), gy: Math.floor(pt.y), phase: 'go' }, act);
    rp.dashing = !!act.sprint;
    return true;
  };
  const kind = npcChooseActivityKind(n, rp);
  if (kind === 'inspect_crop' || kind === 'water_garden') {
    const pt = npcPick(spots.gh);
    const act = kind === 'inspect_crop'
      ? { kind, dur: 3200 + Math.random() * 1800, emoji: '🔍', text: npcPick(['화분이 잘 자라네~', '잎이 싱싱하다!', '오늘 물은 충분한가~']), lean: 0.12 }
      : { kind, dur: 3000 + Math.random() * 1600, emoji: '💧', text: npcPick(['몽글몽글 물 한 모금~', '싱그럽게 잘 자라라~']), lean: 0.16 };
    if (tryGo(pt, act)) return;
  } else if (kind === 'fish_watch' && spots.water.length) {
    const pt = npcPick(spots.water);
    const act = { kind, dur: 4200 + Math.random() * 2600, emoji: npcPick(['🎣', '🐟']), text: npcPick(['물결이 잔잔하네~', '물고기 보일락 말락~', '오늘은 잘 잡히려나~']), lean: 0.05 };
    if (tryGo(pt, act)) return;
  } else if (kind === 'browse_stall' && spots.stall.length) {
    const pt = npcPick(spots.stall);
    const act = { kind, dur: 3000 + Math.random() * 1800, emoji: npcPick(['🧺', '🛒']), text: npcPick(['오늘은 뭐가 나왔나~', '구경하는 재미가 있지!']), lean: 0.04 };
    if (tryGo(pt, act)) return;
  } else if (kind === 'use_decor') {
    const decor = (T.decor || []).filter(d => d && d.active !== false);
    for (let tries = 0; tries < Math.min(4, decor.length); tries++) {
      const d = decor[Math.floor(Math.random() * decor.length)];
      const near = [[d.x + 1, d.y], [d.x - 1, d.y], [d.x, d.y + 1], [d.x, d.y - 1], [d.x, d.y]].filter(([x, y]) => x >= 0 && y >= 0 && x < MAP_N && y < MAP_N && walkable(x, y));
      if (!near.length) continue;
      const [nx, ny] = near[Math.floor(Math.random() * near.length)];
      const info = npcDecorAct(d);
      const face = (((d.x - nx) - (d.y - ny)) >= 0) ? 1 : -1;
      const act = { kind: 'use_decor', dur: info.dur, emoji: info.emoji, text: npcPick(info.texts), sit: info.sit, lean: info.lean, face, decorItem: d.item };
      if (tryGo({ x: nx + 0.5, y: ny + 0.5 }, act)) return;
    }
  } else if (kind === 'chat_npc') {
    const cands = S.npcs.filter(o => {
      if (o.id === n.id) return false;
      const op = S.npcRoam.get(o.id);
      if (!op || op.act || S.npcApproach.has(o.id)) return false;
      const emo = S.npcEmotions.get(o.id);
      if (emo && emo.cheer) return false;
      return Math.hypot(op.x - rp.x, op.y - rp.y) < 12;
    });
    const o = npcPick(cands);
    if (o) {
      const op = S.npcRoam.get(o.id);
      const dx = rp.x - op.x, dy = rp.y - op.y, dd = Math.hypot(dx, dy) || 1;
      let gx = Math.floor(op.x + (dx / dd) * 0.8), gy = Math.floor(op.y + (dy / dd) * 0.8);
      if (!walkable(gx, gy)) { gx = Math.floor(op.x); gy = Math.floor(op.y); }
      if (walkable(gx, gy)) {
        const path = findPath(rp.x, rp.y, gx, gy);
        if (path.length) {
          rp.npcPath = path;
          rp.act = { kind: 'chat_npc', phase: 'go', partnerId: o.id, gx, gy, dur: 4600 + Math.random() * 2200,
            face: (((op.x - rp.x) - (op.y - rp.y)) >= 0) ? 1 : -1 };
          return;
        }
      }
    }
  } else if (kind === 'sprint') {
    const base = spots.plaza.length ? spots.plaza : spots.gh;
    const far = base.filter(p => Math.hypot(p.x - rp.x, p.y - rp.y) > 4.2);
    const pool = far.length ? far : base;
    if (pool.length) {
      const pt = npcPick(pool);
      const act = { kind: 'sprint', dur: 900 + Math.random() * 700, emoji: '💨', text: npcPick(['빠샤—!', '달리면 시원해!', '오늘은 발이 가볍네!']), sprint: true };
      if (tryGo(pt, act)) return;
    }
  } else if (kind === 'sit_rest') {
    const near = npcNeighborTiles(n, 1);
    if (near.length) {
      const pt = npcPick(near);
      const act = { kind: 'sit_rest', dur: 3600 + Math.random() * 2200, emoji: '😌', text: npcPick(['잠깐 앉아 쉬어요~', '햇살이 참 좋네~', '숨 한 번 돌리자~']), sit: true };
      if (tryGo(pt, act)) return;
    }
  }
  // 기본: 집 앞마당 주변을 천천히 산책
  const near = npcNeighborTiles(n, 2);
  if (near.length) {
    const pt = npcPick(near);
    const path = findPath(rp.x, rp.y, Math.floor(pt.x), Math.floor(pt.y));
    if (path.length) {
      rp.npcPath = path;
      rp.act = { kind: 'roam', gx: Math.floor(pt.x), gy: Math.floor(pt.y), phase: 'go', dur: 1200 + Math.random() * 1600 };
      return;
    }
  }
  rp.nextActAt = ts + 2000 + Math.random() * 2000;
}
/** NPC가 길을 따라 걷는다 — 도착하면 true */
function npcFollowPath(rp, dt, ts, sprint) {
  const path = rp.npcPath;
  if (!path || !path.length) { rp.moving = false; return true; }
  const dts = Math.min(0.05, Math.max(0, dt) / 1000);
  let left = (sprint ? 2.7 : 1.15) * (rp.speed || 1) * dts;
  let moved = 0, guard = 0, dirX = 0, dirY = 0;
  while (left > 1e-6 && rp.npcPath.length && guard++ < 6) {
    const t = rp.npcPath[0];
    const tx = t.x + 0.5, ty = t.y + 0.5;
    const dx = tx - rp.x, dy = ty - rp.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= left || dist < 1e-4) {
      rp.x = tx; rp.y = ty; rp.npcPath.shift(); moved += dist; left -= dist;
    } else {
      dirX = dx; dirY = dy;
      rp.x += (dx / dist) * left; rp.y += (dy / dist) * left; moved += left; left = 0;
    }
  }
  if (!dirX && !dirY && rp.npcPath.length) { const t = rp.npcPath[0]; dirX = t.x + 0.5 - rp.x; dirY = t.y + 0.5 - rp.y; }
  if (moved > 0.0001) {
    rp.moving = true;
    const before = rp.phase || 0;
    rp.phase = before + moved * (sprint ? 7.4 : 5.2);
    const scrDx = dirX - dirY;
    if (Math.abs(scrDx) > 1e-4) rp.facing = scrDx < 0 ? -1 : 1;
    if (Math.floor(rp.phase / Math.PI) !== Math.floor(before / Math.PI)) {
      const fside = (Math.floor(rp.phase / Math.PI) % 2 === 0) ? 1 : -1;
      const dl = Math.hypot(dirX, dirY) || 1;
      spawnDust(rp.x + fside * 0.07, rp.y - fside * 0.07, (dirX / dl) * (sprint ? 1.4 : 0.7), (dirY / dl) * (sprint ? 1.4 : 0.7), sprint ? 0.85 : 0.55);
    }
    if (sprint && (!rp._dashFxAt || ts - rp._dashFxAt > 320)) {
      rp._dashFxAt = ts;
      const pxs = tileScreen(rp.x, rp.y, 0);
      addFloat(pxs.sx - (scrDx < 0 ? 18 : -18), pxs.sy - 22, '💨', '#e8f4ff');
    }
  }
  return !rp.npcPath.length;
}
function npcCancelAct(rp) {
  if (!rp || !rp.act) return;
  const pid = rp.act.kind === 'chat_npc' ? rp.act.partnerId : null;
  rp.act = null; rp.npcPath = null; rp.dashing = false;
  if (pid) { const op = S.npcRoam.get(pid); if (op && op.act && op.act.partnerId) { op.act = null; op.npcPath = null; } }
}

/** 주민 NPC — 각자 독립 생활(산책·화분 살피기·물가 구경·소품 이용·주민끼리 수다·달리기)을 하며, 플레이어가 가까이 오면 먼저 말도 건다 */
function updateNpcs(dt, ts) {
  for (const n of S.npcs) {
    let rp = S.npcRoam.get(n.id);
    if (!rp) {
      const ax = n.x + 0.5, ay = n.y + 0.5;
      const nm = n.name || '';
      const sp = /토토|할머니|할아버지|느림/.test(nm) ? 0.72 : (n.tier === 'best' || /톡톡|몽글|가시|몽실|피오나/.test(nm) ? 1.28 + Math.random() * 0.1 : 0.92 + Math.random() * 0.26);
      const idx = S.npcs.indexOf(n);
      rp = { x: ax, y: ay, tx: ax, ty: ay, nextAt: ts + 1200 + Math.random() * 2600, nextEmoteAt: ts + 1800 + Math.random() * 4200,
        speed: sp, dashy: sp >= 1.2, dashUntil: 0, nextDashAt: ts + 6000 + Math.random() * 8000, phase: 0,
        act: null, npcPath: null, nextActAt: ts + 700 + idx * 620 + Math.random() * 900 };
      S.npcRoam.set(n.id, rp);
    }
    // 🎆 불꽃놀이·축하 반응: 잠깐 멈춰 광장 하늘 쪽을 보고 박수/만세 몸짓
    const emo = S.npcEmotions.get(n.id);
    const cheering = !!(emo && emo.cheer && ts >= emo.startAt && ts < emo.until);
    if (cheering) {
      if (rp.act) npcCancelAct(rp);
      rp.moving = false; rp.tx = rp.x; rp.ty = rp.y; rp.cheering = true;
      const pc = tileScreen(GH_CX, GH_CY, 0), nc = tileScreen(rp.x, rp.y, 0);
      rp.facing = pc.sx >= nc.sx ? 1 : -1;
      continue;
    }
    rp.cheering = false;
    if (emo && ts >= emo.until) S.npcEmotions.delete(n.id);

    // 주민이 먼저 다가오기 (플레이어 쪽으로 직접 걸어와 말을 건다) — 하던 일은 잠시 멈춘다
    const ap = S.npcApproach.get(n.id);
    if (ap && ts < ap.until) {
      if (rp.act) npcCancelAct(rp);
      const txx = ap.mode === 'player' ? S.pos.x : ap.x;
      const tyy = ap.mode === 'player' ? S.pos.y : ap.y;
      const ddx = txx - rp.x, ddy = tyy - rp.y;
      const dd = Math.hypot(ddx, ddy);
      const stopDist = ap.mode === 'player' ? 1.5 : 0.35;
      if (dd > stopDist) {
        rp.tx = Math.max(0.5, Math.min(MAP_N - 0.5, txx - (ddx / dd) * (stopDist - 0.15)));
        rp.ty = Math.max(0.5, Math.min(MAP_N - 0.5, tyy - (ddy / dd) * (stopDist - 0.15)));
      } else {
        rp.tx = rp.x; rp.ty = rp.y;
        if (!ap.arrived) { ap.arrived = true; onNpcArrived(n, ap); }
      }
      const dx = rp.tx - rp.x, dy = rp.ty - rp.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.02) {
        const step = Math.min(dist, 2.8 * Math.min(0.05, dt / 1000));
        rp.x += (dx / dist) * step;
        rp.y += (dy / dist) * step;
        rp.moving = true;
        rp.phase = (rp.phase || 0) + step * 5.2;
        const scrDx = dx - dy;
        if (Math.abs(scrDx) > 1e-4) rp.facing = scrDx < 0 ? -1 : 1;
      } else rp.moving = false;
      continue;
    }
    if (ap && ts >= ap.until) S.npcApproach.delete(n.id);

    // ---- 독립 생활 상태 기계: act.phase 'go'(목적지로 이동) → 'do'(행동) ----
    if (rp.act) {
      const act = rp.act;
      if (act.phase === 'go') {
        const arrived = npcFollowPath(rp, dt, ts, !!act.sprint);
        if (arrived) {
          rp.moving = false; rp.dashing = false;
          act.phase = 'do'; act.startedAt = ts; act.until = ts + (act.dur || 3600);
          if (act.face !== undefined) rp.facing = act.face;
          if (act.kind === 'chat_npc') {
            const o = S.npcs.find(x => x.id === act.partnerId);
            const op = o && S.npcRoam.get(o.id);
            if (o && op && !op.act && !S.npcApproach.has(o.id)) {
              // 상대 주민도 멈춰 서로 마주 본다 + 💬/😄 버블
              op.act = { kind: 'chat_npc', phase: 'do', partnerId: n.id, startedAt: ts, until: act.until, face: (((rp.x - op.x) - (rp.y - op.y)) >= 0) ? 1 : -1 };
              op.tx = op.x; op.ty = op.y; op.npcPath = null; op.moving = false; op.dashing = false;
              op.facing = op.act.face;
              act.face = (((op.x - rp.x) - (op.y - rp.y)) >= 0) ? 1 : -1; rp.facing = act.face;
              npcExpress(n.id, '💬', npcPick(['수다수다~', '그러니까 말이야~', '헤헤, 재밌다!']), 2400);
              npcExpress(o.id, '😄', npcPick(['맞아맞아!', '호호, 그렇지~', '정말? 신난다!']), 2400, { startAt: ts + 1100 });
            } else {
              rp.act = null; rp.npcPath = null; rp.nextActAt = ts + 1500 + Math.random() * 1500;
            }
          } else if (act.emoji) {
            npcExpress(n.id, act.emoji, act.text || '', 2700);
          }
        }
      } else {   // act.phase === 'do'
        rp.moving = false; rp.dashing = false;
        if (act.face !== undefined) rp.facing = act.face;
        if (act.kind === 'chat_npc' && !act.swapped && ts > act.startedAt + 2400) {
          act.swapped = true;
          npcExpress(n.id, '😄', npcPick(['헤헤, 정말?', '그렇구나~', '재밌겠다!']), 2000);
        }
        if (ts >= act.until) {
          const partnerId = act.kind === 'chat_npc' ? act.partnerId : null;
          rp.act = null; rp.npcPath = null;
          rp.nextActAt = ts + 1800 + Math.random() * 3200;
          if (partnerId) {
            const op = S.npcRoam.get(partnerId);
            if (op && op.act && op.act.partnerId === n.id) { op.act = null; op.npcPath = null; op.nextActAt = ts + 1500 + Math.random() * 2800; }
          }
        }
      }
    }
    // 다음 행동 고르기 (일정 시간이 지나면)
    if (!rp.act && ts >= (rp.nextActAt || 0)) {
      npcStartAct(n, rp, ts);
    }
    // 일상 감정 이모지 (행동 중이 아닐 때만)
    if (!rp.act && (!emo || ts >= emo.until) && ts >= (rp.nextEmoteAt || 0) && !S.npcBubbles.has(n.id)) {
      queueAmbientNpcEmotion(n, rp, ts);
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
  updatePetFollow(dt, ts);
  if (S.terrainDirty) buildTerrainLayer();
  maybeRefreshCreatures(false);
  updateConfetti(dt);
  const festOn = festivalIsActive();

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
  // 💎 광장 보물찾기 상자
  const treasure = S.village?.coop?.treasure;
  if (treasure && treasure.status === 'active' && Array.isArray(treasure.chests)) {
    for (const ch of treasure.chests) {
      const z = T.heights[idxOf(ch.x, ch.y)] || 0;
      const { sx, sy } = tileScreen(ch.x, ch.y, z);
      if (!inView(sx, sy)) continue;
      objs.push({ kind: 'chest', chest: ch, x: ch.x, y: ch.y, sx, sy, d: ch.x + ch.y + 0.15, z });
    }
  }
  // 🎀 꾸미기 소품 (깊이 정렬 — 타일 보행 판정과 무관)
  for (const dc of (T.decor || [])) {
    const z = T.heights[idxOf(dc.x, dc.y)] || 0;
    const { sx, sy } = tileScreen(dc.x, dc.y, z);
    if (!inView(sx, sy - 20)) continue;
    objs.push({ kind: 'decor', decor: dc, x: dc.x, y: dc.y, sx, sy, d: dc.x + dc.y + 0.12, z });
  }
  // 🏗️ 함께 짓는 마을 랜드마크 (광장 모서리)
  const lmNow = S.village?.landmark;
  if (lmNow && lmNow.type && lmNow.status !== 'none') {
    const s = lmNow.site || { x: 20, y: 26 };
    const z = T.heights[idxOf(s.x, s.y)] || 0;
    const { sx, sy } = tileScreen(s.x, s.y, z);
    if (inView(sx, sy - 40)) objs.push({ kind: 'landmark', lm: lmNow, x: s.x, y: s.y, sx, sy, d: s.x + s.y + 0.08, z });
  }
  // 🎨 광장 벽화판 (항상 광장 동북쪽 모서리에 서 있다)
  {
    const site = { x: 27, y: 20 };
    const z = T.heights[idxOf(site.x, site.y)] || 0;
    const { sx, sy } = tileScreen(site.x, site.y, z);
    if (inView(sx, sy - 30)) objs.push({ kind: 'mural', mural: S.village?.mural || null, x: site.x, y: site.y, sx, sy, d: site.x + site.y + 0.08, z });
  }
  // 🧺 친구 가판대 (광장 남동쪽 모서리 — 항상 서 있다)
  {
    const z = T.heights[idxOf(STALL_SITE.x, STALL_SITE.y)] || 0;
    const { sx, sy } = tileScreen(STALL_SITE.x, STALL_SITE.y, z);
    if (inView(sx, sy - 40)) objs.push({ kind: 'stall', x: STALL_SITE.x, y: STALL_SITE.y, sx, sy, d: STALL_SITE.x + STALL_SITE.y + 0.07, z });
  }
  // 🎆 주말 축제 등불 (주말 저녁 · 수동 축제 중)
  if (festOn) {
    for (let i = 0; i < FESTIVAL_LANTERNS.length; i++) {
      const [lx, ly] = FESTIVAL_LANTERNS[i];
      const z = T.heights[idxOf(lx, ly)] || 0;
      const { sx, sy } = tileScreen(lx, ly, z);
      if (!inView(sx, sy - 40)) continue;
      objs.push({ kind: 'lantern', i, x: lx, y: ly, sx, sy, d: lx + ly + (i === 4 ? -0.02 : 0.1), z });
    }
  }
  const people = [];
  if (S.me) people.push({ id: S.me.id, nick: S.me.nick, style: S.me.style, avatar: S.me.avatar, x: S.pos.x, y: S.pos.y, mine: true, dir: S.dir, moving: S.moving, phase: S.anim.phase, facing: S.anim.facing, idle: S.anim.idle, pet: S.me.pets?.equipped || null });
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id) continue;
    if (presenceKey(pr) !== curVillageKey()) continue;
    const pl = S.players.find(p => p.id === pr.id) || pr;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    people.push({ id: pr.id, nick: pl.nick, style: pl.style, avatar: pl.avatar, x: rm.x, y: rm.y, dir: pr.dir, moving: !!rm.moving, phase: rm.phase || 0, facing: rm.facing || 1, idle: (ts / 1000) + (pr.id.length % 7), pet: pl.pet ?? pr.pet ?? null });
  }
  for (const p of people) {
    objs.push({ kind: 'avatar', person: p, d: p.x + p.y, z: 0 });
    if (p.pet) {
      const st = S.petFollow.get(p.mine ? 'me' : p.id);
      if (st) {
        const ps = tileScreen(st.x, st.y, 0);
        objs.push({ kind: 'pet', pet: p.pet, pkey: p.mine ? 'me' : p.id, x: st.x, y: st.y, sx: ps.sx, sy: ps.sy, facing: st.facing, moving: st.moving, d: st.x + st.y - 0.01, z: 0 });
      }
    }
  }
  if (window.PorongV3UI && PorongV3UI.addWorldObjects) PorongV3UI.addWorldObjects(objs, ts, inView);   // Phase 11 v3 월드 소품
  objs.sort((a, b) => (a.d - b.d) || (a.z - b.z));

  drawDust();   // 발밑 먼지는 캐릭터보다 먼저(아래에) 그린다

  for (const o of objs) {
    if (window.PorongV3UI && PorongV3UI.drawWorldObject && PorongV3UI.drawWorldObject(o, ts)) {
      /* Phase 11 v3 월드 오브젝트(찻집·우체국·캡슐·플리마켓) */
    } else if (o.kind === 'dec') {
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
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const tw = ctx.measureText(label).width + 12;
        ctx.fillStyle = 'rgba(43,29,20,.85)';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(lx - tw / 2, ly - 10, tw, 20, 7); else ctx.rect(lx - tw / 2, ly - 10, tw, 20);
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
        ctx.font = '900 15px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(43,29,20,.85)';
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
        const tw = 62, th = 24;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(px - tw / 2, py - th + 2, tw, th, 5); else ctx.rect(px - tw / 2, py - th + 2, tw, th);
        ctx.fillStyle = '#fff3d6'; ctx.fill();
        ctx.strokeStyle = '#3b2416'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = '#b6452f';
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('빈집', px, py - th / 2 + 3);
        ctx.restore();
      }
    } else if (o.kind === 'npc') {
      const n = o.npc;
      const rp = S.npcRoam.get(n.id) || {};
      const moving = !!rp.moving;
      const phase = rp.phase || 0;
      const nInfo = artDrawInfo(n.sprite);
      const nImg = nInfo ? nInfo.src : null;
      const acting = !!(S.npcEmotions.get(n.id) && S.npcEmotions.get(n.id).cheer && ts >= S.npcEmotions.get(n.id).startAt && ts < S.npcEmotions.get(n.id).until);
      // 주민도 같은 걷기 방식 — 상체(위 72%) + 좌우 다리(아래 28%) 번갈아 내딛기, 통째로 뜨지 않는다
      const nFacing = (rp.facing || 1) < 0 ? -1 : 1;
      const nDo = !!(rp.act && rp.act.phase === 'do');
      // 주민 NPC 도 플레이어와 같은 멀티프레임(걷기 8 · 대기 8 · 전환 4) 메시 워프 세트로 그린다
      drawWalkSprite(ctx, nImg, nInfo ? nInfo.w : artW(n.sprite), nInfo ? nInfo.h : artHeight(n.sprite), o.sx, o.sy + 12 + (nInfo ? nInfo.baseDy : 0), {
        moving: acting ? false : moving, phase, flip: nFacing < 0,
        turn: facingTurn('npc:' + n.id, nFacing, ts),
        sit: nDo && !!rp.act.sit,
        actionLean: nDo ? (rp.act.lean || 0) : 0,
        idle: acting ? ts / 90 : ts / 992 + n.x * 1.1,
        bob: acting ? -Math.abs(Math.sin(ts / 115 + n.x * 1.7)) * 5 : 0,
        anim: charAnimFrames(n.sprite)
      });
      if (acting) {
        // 박수 치는 손짓(👏) + 반짝이 — 머리 옆·위로 작게 튀어 오른다
        const beat = Math.sin(ts / 115 + n.x);
        ctx.save();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '900 15px system-ui, sans-serif';
        ctx.globalAlpha = 0.95;
        ctx.fillText('👏', o.sx - 13 - beat * 2, o.sy - 20 - Math.abs(beat) * 4);
        ctx.fillText('👏', o.sx + 13 + beat * 2, o.sy - 20 - Math.abs(beat) * 4);
        ctx.globalAlpha = 0.65 + 0.3 * Math.sin(ts / 180 + n.y);
        ctx.fillText('✨', o.sx + 19, o.sy - 43 - Math.abs(beat) * 5);
        ctx.restore();
      }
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
      const ghLv = Math.max(1, Math.min(5, Number(S.me?.garden?.level) || 1));
      // 온실 외형 진화(1→5단계): 단계마다 낮 장식(꽃 상자·덩굴·아치·황금 별빛 캐노피)이 더해진다
      if (ghLv >= 2) {
        const glow = ctx.createRadialGradient(sx, sy - 52, 8, sx, sy - 52, 86 + ghLv * 12);
        const ga = (0.10 + Math.sin(ts / 900) * 0.035) * (1 + (ghLv - 2) * 0.16);
        const gc0 = ghLv >= 5 ? `rgba(255,214,120,${ga * 1.2})` : ghLv >= 4 ? `rgba(190,205,255,${ga * 1.35})` : ghLv >= 3 ? `rgba(196,172,255,${ga * 1.25})` : `rgba(255,232,150,${ga})`;
        glow.addColorStop(0, gc0);
        if (ghLv >= 4) glow.addColorStop(0.45, ghLv >= 5 ? `rgba(150,231,255,${ga * 0.65})` : `rgba(150,180,255,${ga * 0.5})`);
        glow.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.save(); ctx.fillStyle = glow;
        ctx.beginPath(); ctx.ellipse(sx, sy - 52, 74 + ghLv * 8, 68 + ghLv * 7, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      groundShadow(sx, sy + 16, 44 + (ghLv - 1) * 4, 15 + (ghLv - 1), 0.24);
      drawArt('greenhouse', sx, sy + 17);
      drawGreenhouseEvolution(ctx, sx, sy, ghLv, ts);
      if (ghLv >= 3) {
        // 별빛 온실 이상: 지붕 위 별 장식 (단계마다 개수·반짝임이 늘어난다)
        ctx.save();
        const nStars = 4 + (ghLv - 3) * 3;
        for (let i = 0; i < nStars; i++) {
          const a = ts / 1300 + i * 1.7;
          const px = sx + Math.cos(a) * (30 + (i % 5) * 6), py = sy - 86 - Math.sin(a * 1.3 + i) * 14;
          ctx.globalAlpha = 0.55 + Math.sin(ts / 420 + i) * 0.35;
          ctx.font = `${ghLv >= 5 ? 13 : 11}px sans-serif`; ctx.textAlign = 'center';
          ctx.fillText('✨', px, py);
        }
        ctx.restore();
      }
      drawGreenhouseCrops(sx, sy + 17);
      if (ghLv >= 2) {
        ctx.save();
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(59,36,22,.72)';
        const lab = `${'🌿'.repeat(ghLv)} Lv.${ghLv}`;
        ctx.strokeText(lab, sx, sy - 104);
        ctx.fillStyle = ghLv >= 5 ? '#ffe08a' : ghLv >= 3 ? '#ffe9a6' : '#fff7d6';
        ctx.fillText(lab, sx, sy - 104);
        ctx.restore();
      }
      const ready = (S.me?.garden?.plots || []).filter(p => p && p.ready).length;
      if (ready > 0) {
        const pulse = 0.5 + Math.sin(ts / 500) * 0.3;
        ctx.save();
        ctx.font = '900 16px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = `rgba(255,252,220,${0.6 + pulse * 0.35})`;
        ctx.fillText(`🌿 수확 가능! ×${ready}`, sx, sy - 118);
        ctx.restore();
      }
    } else if (o.kind === 'scout') {
      const { sx, sy } = tileScreen(o.px, o.py, 0);
      const st = (S.players.find(p => p.id === o.scout.fromId) || {}).style || 'traveler';
      const h = drawCharAt(st, o.scout.avatar, sx, sy + 12);
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✉️', sx + 10, sy - h);
    } else if (o.kind === 'chest') {
      const ch = o.chest;
      const gy = o.sy + 11;
      if (ch.opened) {
        groundShadow(o.sx, gy, 12, 4.5, 0.14);
        ctx.save(); ctx.globalAlpha = 0.5;
        drawChestArt(o.sx, gy, 0, 0.72);
        ctx.restore();
      } else {
        const bob = Math.sin(ts / 380 + o.x * 1.3) * 1.6;
        const ga = 0.34 + Math.sin(ts / 320 + o.y) * 0.14;
        const glow = ctx.createRadialGradient(o.sx, gy - 14 + bob, 2, o.sx, gy - 14 + bob, 30);
        glow.addColorStop(0, `rgba(255,240,150,${ga})`);
        glow.addColorStop(1, 'rgba(255,240,150,0)');
        ctx.save(); ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(o.sx, gy - 14 + bob, 30, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        groundShadow(o.sx, gy, 14, 5, 0.25);
        drawChestArt(o.sx, gy, bob, 1);
        for (let i = 0; i < 3; i++) {
          const ph = ((ts / 900) + i / 3 + o.x * 0.3) % 1;
          const a = Math.sin(ph * Math.PI);
          if (a <= 0.05) continue;
          ctx.fillStyle = `rgba(255,252,220,${0.95 * a})`;
          const gx = o.sx + Math.cos(i * 2.1 + ts / 700) * 15;
          const gy2 = gy - 14 - ph * 14;
          ctx.beginPath(); ctx.arc(gx, gy2, 1.4, 0, Math.PI * 2); ctx.fill();
          ctx.fillRect(gx - 3, gy2 - 0.5, 6, 1);
          ctx.fillRect(gx - 0.5, gy2 - 3, 1, 6);
        }
      }
    } else if (o.kind === 'decor') {
      drawDecorItem(ctx, o.decor.item, o.sx, o.sy + 12, ts, o.decor);
    } else if (o.kind === 'landmark') {
      drawLandmarkWorld(ctx, o.lm, o.sx, o.sy + 13, ts);
    } else if (o.kind === 'mural') {
      drawMuralBoardWorld(ctx, o.mural, o.sx, o.sy + 12, ts);
    } else if (o.kind === 'stall') {
      const gy = o.sy + 12;
      groundShadow(o.sx, gy, 30, 11, 0.25);
      drawArt('stall', o.sx, gy);
      if (S.zoom >= 0.55) {
        const ph2 = ((ts / 1500) + 0.2) % 1;
        const a2 = Math.sin(ph2 * Math.PI);
        if (a2 > 0.08) {
          ctx.save(); ctx.globalAlpha = 0.85 * a2; ctx.font = '10px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('🧺', o.sx + 24, gy - artHeight('stall') - 3 - ph2 * 6); ctx.restore();
        }
      }
    } else if (o.kind === 'lantern') {
      const gy = o.sy + 12;
      const sway = Math.sin(ts / 900 + o.i * 1.3) * 1.4;
      const flick = 0.82 + Math.sin(ts / 130 + o.i * 2.1) * 0.18;
      groundShadow(o.sx, gy, 14, 5, 0.22);
      ctx.save();
      ctx.globalAlpha = flick;
      const gx = o.sx + sway, gy2 = gy - artHeight('festival_lantern') * 0.55;
      const gr = ctx.createRadialGradient(gx, gy2, 2, gx, gy2, 34);
      gr.addColorStop(0, 'rgba(255,214,120,0.55)'); gr.addColorStop(1, 'rgba(255,170,80,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(gx, gy2, 34, 0, Math.PI * 2); ctx.fill();
      drawArt('festival_lantern', o.sx, gy, Math.sin(ts / 1100 + o.i) * 1.2, 1);
      ctx.restore();
    } else if (o.kind === 'pet') {
      const st = S.petFollow.get(o.pkey);
      const gy = o.sy + 9;
      const bob = o.moving ? Math.sin(ts / 190 + (st?.phase || 0)) * 1.4 : Math.sin(ts / 520 + (st?.phase || 0)) * 0.6;
      groundShadow(o.sx, gy - 1, 10, 4, 0.22);
      drawPetSprite('pet_' + o.pet, o.sx, gy, bob, 1, o.facing < 0);
      if (o.pet === 'fairy' && Math.floor(ts / 350) % 2 === 0) {
        ctx.save(); ctx.globalAlpha = 0.75; ctx.font = '9px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('✨', o.sx + 10, gy - 28 - bob); ctx.restore();
      }
    } else if (o.kind === 'avatar') {
      const p = o.person;
      const { sx, sy } = tileScreen(p.x, p.y, 0);
      const aFacing = (p.facing || 1) < 0 ? -1 : 1;
      const h = drawCharAt(p.style, p.avatar, sx, sy + 12, {
        moving: p.moving, phase: p.phase || 0, flip: aFacing < 0, turn: facingTurn('av:' + p.id, aFacing, ts), idle: p.idle || (ts / 1000)
      });
      const em = S.emotes.get(p.id);
      if (em && ts - em.at < 2600) {
        ctx.font = '16px sans-serif';
        ctx.textAlign = 'center';
        // 이름표 바로 위까지 올려 감정 이모지가 이름표에 가리지 않고 또렷하게 보이게 한다
        const zz = Math.max(0.3, S.zoom);
        const aboveName = (LABEL_GAP_PX + Math.round(11 * S.zoom) * 1.45 + 6) / zz;
        const rise = Math.min(16, (ts - em.at) / 110) / zz;
        ctx.fillText(em.emoji, sx, sy + 14 - h - aboveName - 3 - rise);
      }
    }
    if (window.PorongV3UI && PorongV3UI.afterObject) PorongV3UI.afterObject(o, ts);
  }

  // 🦋 계절 생물 · 🎣 낚시 찌 · 관찰 연출 · 색종이
  drawCreatures(ts);
  drawFishCast(ts);
  drawObserveFx(ts);
  drawConfetti(ts);

  if (S.blockSel) drawBlockGlow(S.blockSel.bx, S.blockSel.by, ts);
  if (S.decorMode) drawDecorGhost(ts);
  drawFloats(ts);
  if (window.PorongV3UI && PorongV3UI.drawFx) PorongV3UI.drawFx(ts);   // Phase 11 v3 이펙트(먹기·흥정·거래·편지)

  // 목적지 표시
  if (S.path.length) {
    const t = S.path[S.path.length - 1];
    const { sx, sy } = tileScreen(t.x, t.y, T.heights[idxOf(t.x, t.y)] || 0);
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(sx, sy + 8, 7, 3.5, 0, 0, Math.PI * 2); ctx.stroke();
  }

  // 🌦️ 시간대 색조 · 별밤 · 계절/날씨 파티클 (화면 공간 레이어)
  envFrame(ts, dt, rect, dpr, left, top);
  if (festOn) drawFestivalLights(ts, rect, dpr);

  updateLabels(ts);
  S.raf = requestAnimationFrame(drawScene);
}

function updateWalk(dt) {
  const a = S.anim;
  const dts = Math.min(0.05, Math.max(0, dt) / 1000);   // 프레임 튐 방지
  a.idle += dts;
  if (!S.path.length) { S.moving = false; return; }
  const px = S.pos.x, py = S.pos.y;
  let left = 3.4 * dts * ((window.PorongV3UI && PorongV3UI.moveMul) ? PorongV3UI.moveMul() : 1) * ((window.PorongJobBuffs && PorongJobBuffs.moveSpeedMul) ? PorongJobBuffs.moveSpeedMul(S.me) : 1);   // 타일 한 칸을 끊김 없이 이어서 이동 (+🍳 신바람 버프 · 탐험가 +12%)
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
    const phaseBefore = a.phase;
    a.phase += moved * 5.2;                              // 걸은 거리 ↔ 발걸음 리듬
    if (Math.floor(a.phase / Math.PI) !== Math.floor(phaseBefore / Math.PI)) {
      // 발이 땅에 닿는 순간 — 밟은 타일(풀밭·조약돌·나무 다리·흙)에 맞춘 발걸음 소리 + 딛은 발밑에 작은 먼지
      const stx = Math.floor(S.pos.x), sty = Math.floor(S.pos.y);
      const tt = (stx >= 0 && sty >= 0 && stx < MAP_N && sty < MAP_N) ? T.tiles[idxOf(stx, sty)] : 'g';
      sfxPlay('step', tt);
      const footSide = (Math.floor(a.phase / Math.PI) % 2 === 0) ? 1 : -1;   // 왼발·오른발 번갈아
      const off = footSide * 0.09;
      spawnDust(S.pos.x + off, S.pos.y - off, mdx * 0.7, mdy * 0.7, 0.7);
    }
    const scrDx = mdx - mdy;                             // 화면 가로 방향(아이소메트릭)
    if (Math.abs(scrDx) > 1e-4) a.facing = scrDx < 0 ? -1 : 1;
    if (Math.abs(mdx) > Math.abs(mdy)) S.dir = mdx > 0 ? 'right' : 'left';
    else S.dir = mdy > 0 ? 'down' : 'up';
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
const LABEL_GAP_PX = 10;  // 이름표 아랫변과 머리 꼭대기 사이 화면 여백(px) — 키가 큰 NPC·카툰 벡터(윤곽선 패딩)에서도 겹치지 않는다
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
  if (S.me) people.push({ id: S.me.id, nick: S.me.nick + ' (나)', avatar: S.me.avatar, style: S.me.style, x: S.pos.x, y: S.pos.y, mine: true });
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id) continue;
    if (presenceKey(pr) !== curVillageKey()) continue;
    const pl = S.players.find(p => p.id === pr.id) || pr;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    people.push({ id: pr.id, nick: pl.nick, style: pl.style, x: rm.x, y: rm.y });
  }
  for (const sc2 of (S.village?.scouts || [])) {
    const p = scoutPosition(sc2.fromId);
    const ow = S.players.find(pl => pl.id === sc2.fromId) || {};
    people.push({ id: 'scout_' + sc2.fromId, nick: `✉️ ${sc2.fromNick}의 소식꾼`, style: ow.style || 'traveler', x: p.x, y: p.y, isScout: true });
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
    if (p.id === S.me?.id) delete el.dataset.target;
    const { sx, sy } = tileScreen(p.x, p.y, 0);
    // 캐릭터 외형마다 실제 그려지는 키(CHAR_SIZE)가 달라 그 머리 꼭대기 바로 위에 띄운다 (drawCharAt → 바닥 sy+14)
    const H = CHAR_SIZE[p.style] || 40;
    const [lx, ly] = toStage(sx, walkerHeadTop(H, sy + 14, artTopTrim(CHAR_STYLE[p.style] || 'char_traveler')));
    el.style.left = lx + 'px';
    el.style.top = (ly - LABEL_GAP_PX) + 'px';
    el.style.fontSize = Math.max(14.5, Math.min(22, Math.round(17 * sc))) + 'px';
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
    // 스프라이트가 실제로 그려지는 높이(artHeight)에서 위쪽 투명 여백을 뺀 머리 꼭대기 바로 위에 띄운다
    const h = artHeight(n.sprite);
    const [lx, ly] = toStage(sx, walkerHeadTop(h, sy + 12, artTopTrim(n.sprite)));
    el.style.left = lx + 'px';
    el.style.top = (ly - LABEL_GAP_PX) + 'px';
    el.style.fontSize = Math.max(12.8, Math.min(19.5, Math.round(15.3 * sc))) + 'px';
    el.dataset.target = 'npc:' + n.id;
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
    el.style.fontSize = Math.max(12.8, Math.min(18.7, Math.round(14.5 * sc))) + 'px';
    el.dataset.target = 'bldg:' + b.id;
  }

  for (const [id, el] of labelEls) {
    if (!seen.has(id)) { el.remove(); labelEls.delete(id); }
  }

  // 먼저 말을 걸어온 이웃의 말풍선 (클릭하면 그 이웃에게 걸어가 대화)
  const npcEmoteEls = window.__porongNpcEmoteEls || (window.__porongNpcEmoteEls = new Map());
  const shownEmotes = new Set();
  for (const [npcId, emo] of S.npcEmotions) {
    if (ts < emo.startAt || ts >= emo.until) continue;
    const n = S.npcs.find(x => x.id === npcId);
    if (!n) continue;
    // 일반 말풍선(npc-bubble)이 이미 떠 있으면 겹치지 않게 감정 말풍선은 잠시 숨김
    if (S.npcBubbles.has(npcId) && !emo.firework) continue;
    shownEmotes.add(npcId);
    let el = npcEmoteEls.get(npcId);
    if (!el) {
      el = document.createElement('div');
      el.className = 'npc-emote';
      el.dataset.npc = npcId;
      labelsEl.appendChild(el);
      npcEmoteEls.set(npcId, el);
    }
    el.classList.toggle('cheer', !!emo.cheer);
    el.innerHTML = `<span class="ne-emoji">${emo.emoji}</span>${emo.text ? `<span class="ne-text">${escapeHtml(emo.text)}</span>` : ''}`;
    const rp = npcVisualPos(n);
    const { sx, sy } = tileScreen(rp.x, rp.y, 0);
    const [lx, ly] = toStage(sx, walkerHeadTop(artHeight(n.sprite), sy + 12, artTopTrim(n.sprite)));
    const lbl = labelEls.get('npc:' + npcId);
    const lh = lbl ? lbl.offsetHeight : 22;
    el.style.left = lx + 'px';
    el.style.top = (ly - LABEL_GAP_PX - lh - 7) + 'px';
  }
  for (const [id, el] of npcEmoteEls) {
    if (!shownEmotes.has(id)) { el.remove(); npcEmoteEls.delete(id); }
  }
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
        ev.stopPropagation(); ev.preventDefault();
        const nowTap = performance.now();
        if (el._lastTap && nowTap - el._lastTap < 420) return;
        el._lastTap = nowTap;
        activateNpcBubble(npcId);
      });
      el.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation(); ev.preventDefault();
        const nowTap = performance.now();
        if (el._lastTap && nowTap - el._lastTap < 420) return;
        el._lastTap = nowTap;
        activateNpcBubble(npcId);
      });
    }
    el.innerHTML = `<img src="/assets/${escapeHtml(n.sprite)}.png" alt=""><span>${escapeHtml(b.text)}</span>`;
    el.dataset.npc = npcId; el.dataset.askId = b.askId || '';
    const rp = npcVisualPos(n);
    const { sx, sy } = tileScreen(rp.x, rp.y, 0);
    const [lx, ly] = toStage(sx, walkerHeadTop(artHeight(n.sprite), sy + 12, artTopTrim(n.sprite)));
    const bCl = Math.min(1.3, Math.max(0.85, sc));
    el.style.fontSize = Math.max(11, Math.round(12 * bCl)) + 'px';
    el.style.maxWidth = Math.max(150, Math.round(226 * bCl)) + 'px';
    el.style.top = (ly - LABEL_GAP_PX) + 'px';
    // 화면 밖으로 잘리지 않게 말풍선 가로 위치를 무대 안으로 붙잡아 둔다
    const bHalf = Math.min(rect.width / 2 - 4, Math.max(60, el.offsetWidth / 2 + 4));
    el.style.left = clamp(lx, bHalf, Math.max(bHalf, rect.width - bHalf)) + 'px';
  }
  for (const [id, el] of bubbleEls) {
    if (!bubbleSeen.has(id)) { el.remove(); bubbleEls.delete(id); }
  }
  // 플레이어 채팅 말풍선 (내 캐릭터·같은 마을 친구 머리 위에 크게)
  const chatBubbleEls = window.__porongChatBubbleEls || (window.__porongChatBubbleEls = new Map());
  const chatSeen = new Set();
  if (S.chatBubbles.size) {
    const now = ts || performance.now();
    for (const [pid, cb] of [...S.chatBubbles]) {
      if (now >= cb.until) { S.chatBubbles.delete(pid); continue; }
      let actor = null;
      if (S.me && pid === S.me.id) actor = { x: S.pos.x, y: S.pos.y, style: S.me.style, avatar: S.me.avatar, mine: true };
      else {
        const pr = S.presence.find(x => x.id === pid);
        if (!pr || presenceKey(pr) !== curVillageKey()) continue;
        const pl = S.players.find(x => x.id === pid) || pr;
        const rm = S.remotes.get(pid) || { x: pr.x, y: pr.y };
        actor = { x: rm.x, y: rm.y, style: pl.style, avatar: pl.avatar, mine: false };
      }
      if (!actor) continue;
      chatSeen.add(pid);
      let el = chatBubbleEls.get(pid);
      if (!el) {
        el = document.createElement('div');
        el.className = 'chat-bubble';
        el.dataset.player = pid;
        labelsEl.appendChild(el);
        chatBubbleEls.set(pid, el);
      }
      el.classList.toggle('me', !!actor.mine);
      el.textContent = cb.text;
      const { sx, sy } = tileScreen(actor.x, actor.y, 0);
      const H = CHAR_SIZE[actor.style] || 40;
      const [lx, ly] = toStage(sx, walkerHeadTop(H, sy + 14, artTopTrim(CHAR_STYLE[actor.style] || 'char_traveler')));
      const cCl = Math.min(1.3, Math.max(0.85, sc));
      el.style.fontSize = Math.max(11.5, Math.round(12.8 * cCl)) + 'px';
      el.style.maxWidth = Math.max(150, Math.round(238 * cCl)) + 'px';
      el.style.top = (ly - LABEL_GAP_PX - 2) + 'px';
      const cHalf = Math.min(rect.width / 2 - 4, Math.max(60, el.offsetWidth / 2 + 4));
      el.style.left = clamp(lx, cHalf, Math.max(cHalf, rect.width - cHalf)) + 'px';
    }
  }
  for (const [id, el] of chatBubbleEls) {
    if (!chatSeen.has(id)) { el.remove(); chatBubbleEls.delete(id); }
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

/** 검수용: 이름표(DOM)와 스프라이트 실제 머리 꼭대기(불투명 픽셀)의 무대 로컬 좌표 — 겹침 0 검사 */
function labelGeometry() {
  const loc = (el) => {
    const r = el.getBoundingClientRect();
    const a = viewportToLocal(r.left, r.top), b = viewportToLocal(r.right, r.bottom);
    return { l: Math.min(a.x, b.x), t: Math.min(a.y, b.y), r: Math.max(a.x, b.x), b: Math.max(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  };
  const out = { npcs: [], people: [], bubbles: [] };
  for (const n of S.npcs) {
    const el = labelEls.get('npc:' + n.id);
    if (!el || el.style.display === 'none') continue;
    const rp = npcVisualPos(n);
    const { sx, sy } = tileScreen(rp.x, rp.y, 0);
    const h = artHeight(n.sprite);
    const headTop = worldToClient(sx, walkerHeadTop(h, sy + 12, artTopTrim(n.sprite))).y;
    const lb = loc(el);
    out.npcs.push({ id: n.id, name: n.name, sprite: n.sprite, h, label: lb, headTop, gap: headTop - lb.b });
  }
  const people = [];
  if (S.me) people.push({ id: S.me.id, style: S.me.style, x: S.pos.x, y: S.pos.y, mine: true });
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id || presenceKey(pr) !== curVillageKey()) continue;
    const pl = S.players.find(p => p.id === pr.id) || pr;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    people.push({ id: pr.id, style: pl.style, x: rm.x, y: rm.y });
  }
  for (const sc2 of (S.village?.scouts || [])) {
    const p = scoutPosition(sc2.fromId);
    const ow = S.players.find(pl => pl.id === sc2.fromId) || {};
    people.push({ id: 'scout_' + sc2.fromId, style: ow.style || 'traveler', x: p.x, y: p.y, isScout: true });
  }
  for (const p of people) {
    const el = labelEls.get(p.id);
    if (!el) continue;
    const { sx, sy } = tileScreen(p.x, p.y, 0);
    const H = CHAR_SIZE[p.style] || 40;
    const headTop = worldToClient(sx, walkerHeadTop(H, sy + 14, artTopTrim(CHAR_STYLE[p.style] || 'char_traveler'))).y;
    const lb = loc(el);
    out.people.push({ id: p.id, style: p.style, mine: !!p.mine, label: lb, headTop, gap: headTop - lb.b });
  }
  for (const [npcId, el] of bubbleEls) {
    const n = S.npcs.find(x => x.id === npcId);
    if (!n || !el.isConnected) continue;
    const rp = npcVisualPos(n);
    const { sx, sy } = tileScreen(rp.x, rp.y, 0);
    const headTop = worldToClient(sx, walkerHeadTop(artHeight(n.sprite), sy + 12, artTopTrim(n.sprite))).y;
    const lb = loc(el);
    out.bubbles.push({ id: npcId, label: lb, headTop, gap: headTop - lb.b });
  }
  return out;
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
  // 로비로 돌아올 때 인게임 모달·v3 팝업이 남아 로비 위로 겹치지 않게 닫는다
  $$('.modal.open').forEach(m => m.classList.remove('open'));
  const vpop = $('#v3Pop'); if (vpop) vpop.classList.add('hidden');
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

/* 로비 입력값 → 입장 payload
   방 코드를 비워 두면 서버가 이 유저만의 고유 마을을 새로 만들어 준다. */
function lobbyPayload() {
  const room = ($('#roomCode').value || '').trim().toUpperCase();
  const nick = ($('#nickInput').value || '').trim();
  const out = { nick, style: lobbyStyle, job: lobbyJob, avatar: { ...lobbyAvatar } };
  if (room && room !== 'AUTO') out.room = room;
  return out;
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
  loadFeatureMeta();
  updateRepBadge(false);
  connect();
  startUiLoop();
  // 새 마을 첫 입장이면 토토 할머니가 다가와 첫 시작 튜토리얼을 안내한다
  setTimeout(() => maybeStartTutorial(), 450);
  // 위치 기반 실제 날씨 opt-in 안내 — 아직 정하지 않았을 때만 한 번 조용히 띄운다 (위치를 바로 묻지 않는다)
  setTimeout(() => { envApply(); envMaybePrompt(); }, 900);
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
  S.npcBubbles.clear(); S.chatBubbles.clear();
  S.npcApproach.clear();
  S.npcAsk = null; S.pendingAsk = null; S.npcGuideId = null;
  S.npcModal = null;
  S.room = w.room;
  S.serverOffset = (w.serverTime || Date.now()) - Date.now();
  if (w.config?.maxPlayers) S.maxPlayers = w.config.maxPlayers;
  S.market = w.market || S.market || null;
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
  updateRepBadge(false);
  if ($('#mNature')?.classList.contains('open')) renderNature();
  if ($('#mLandmark')?.classList.contains('open')) renderLandmark();
  if ($('#mMural')?.classList.contains('open')) renderMural();
  if ($('#decorDrawer')?.classList.contains('open')) renderDecorDrawer();
  if ($('#mNpc')?.classList.contains('open')) renderNpcGifts();
  S.mailbox = me.mailbox || [];
  S.gifts = me.gifts || {};
  if (me.townhall) S.townhall = me.townhall;
  if (me.requests) S.requests = me.requests;
  if (me.letters) S.letters = me.letters;
  updateMailBadge();
  if ($('#mMission')?.classList.contains('open')) renderMission();
  if ($('#mGreenhouse')?.classList.contains('open')) renderGreenhouse();
  if ($('#mMailbox')?.classList.contains('open')) renderMailbox();
  if ($('#mTownhall')?.classList.contains('open')) renderTownhall();
  if ($('#mRequests')?.classList.contains('open')) renderRequests();
  if ($('#mNpc')?.classList.contains('open')) { renderNpcHeader(S.npcModal?.npc); renderNpcGifts(); }
  if ($('#mShop')?.classList.contains('open') && shopTab === 'gift') renderShop('gift');
  if ($('#mShop')?.classList.contains('open') && shopTab === 'buyback') renderShop('buyback');
  if ($('#mShop')?.classList.contains('open') && shopTab === 'pet') renderShop('pet');
  if ($('#mSettings')?.classList.contains('open')) renderMeCard();
  if ($('#mMe')?.classList.contains('open')) renderMeCard();
  if ($('#mMarket')?.classList.contains('open')) renderMarket();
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
      renderCoopHere();
      if ($('#mGift')?.classList.contains('open')) renderGiftModal();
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
      S.npcApproach.clear(); S.npcBubbles.clear(); S.npcAsk = null; S.pendingAsk = null;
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
      renderCoopBar(); renderCoopHere(); renderGuestbook();
      closeModal('#mTownhall');
      if (S.me && !isMyVillage()) {
        toast(`🚪 ${S.village?.ownerNick || '친구'}님의 마을에 놀러 왔어요! 🤝 함께 놀아요 · 주민에게 인사해 보세요.`, 'good');
      } else if (prevPlace && prevPlace !== S.place) {
        toast('🏠 내 마을로 돌아왔어요.', 'good');
      }
      break;
    }
    case 'village':
      if (m.village && msgOwnerIsHere(m.village.ownerId)) applyVillage(m.village);
      break;
    case 'terra': {
      if (!msgOwnerIsHere(m.ownerId)) break;
      for (const t of m.tiles) T.tiles[t.i] = t.t;
      if (m.heights) T.heights = m.heights.slice();
      if (S.village) S.village.water = m.water;
      S.terrainDirty = true;
      updateMapInfo();
      toast(`${m.by} 님이 ${opName(m.op)} 공사!`, 'good');
      if (S.me && m.by === S.me.nick) sfxPlay('build');
      break;
    }
    case 'mapmeta':
      if (!msgOwnerIsHere(m.ownerId)) break;
      if (m.nodes) T.nodes = Object.assign({}, m.nodes);
      if (m.decs) T.decs = m.decs.map(d => Array.isArray(d) ? { x: d[0], y: d[1], type: d[2] } : d);
      if (m.farm) T.farm = Object.assign({}, m.farm);
      S.terrainDirty = true;
      break;
    case 'nodes':
      if (!msgOwnerIsHere(m.ownerId)) break;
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
      // 플레이어 머리 위 말풍선 (내 말·친구 말 모두) — 5초쯤 떠 있다 사라진다
      if (m.msg && m.msg.kind !== 'sys' && m.msg.from && m.msg.text) {
        const txt = (typeof messageText === 'function' ? messageText(m.msg).text : m.msg.text);
        S.chatBubbles.set(m.msg.from, { text: String(txt || '').slice(0, 90), until: performance.now() + 5200 });
      }
      break;
    case 'chat-error':
      showChatErr(m.error);
      break;
    case 'emote': {
      S.emotes.set(m.id, { emoji: m.emoji, at: performance.now() });
      break;
    }
    case 'fx':
      if (!msgOwnerIsHere(m.ownerId)) break;
      if (m.kind === 'harvest') {
        toast(`🌾 ${m.by} 님이 온실을 수확했어요`, 'good');
        if (S.me && m.by === S.me.nick) { sfxPlay('harvest'); sfxPlay('coin'); }
        break;
      }
      if (m.kind === 'gather') {
        const z = T.heights[idxOf(m.x, m.y)] || 0;
        const { sx, sy } = tileScreen(m.x, m.y, z);
        const info = MAT_ICON[m.mat] || { icon: '🌿' };
        addFloat(sx, sy - 4, `${info.icon} +${m.count}`, '#fff7d6');
        if (S.me && m.by === S.me.nick) sfxPlay('harvest');
        break;
      }
      if (m.kind === 'tree') {
        const z = T.heights[idxOf(m.x, m.y)] || 0;
        const { sx, sy } = tileScreen(m.x, m.y, z);
        const txt = `${m.fruit ? '🍎' : '🌳'} 🪵+${m.wood} 🪙+${m.coins}${m.seed ? ` 🌸+${m.seed}` : ''}`;
        addFloat(sx, sy - 30, txt, '#fff7d6');
        if (S.me) { S.treeCd = S.treeCd || {}; S.treeCd[m.idx] = m.until; }
        if (S.me && m.by === S.me.nick) { sfxPlay('harvest'); sfxPlay('coin'); }
        break;
      }
      if (m.kind === 'farm' || m.kind === 'farmplant') {
        const z = T.heights[idxOf(m.x, m.y)] || 0;
        const { sx, sy } = tileScreen(m.x, m.y, z);
        const it = ghItemInfo(m.crop);
        const mine = !!(S.me && m.by === S.me.nick);
        if (m.kind === 'farm') {
          addFloat(sx, sy - 16, `${it.emoji}+${m.count} 🪙+${m.coins} 🌸+${m.seed}`, '#fff7d6');
          spawnDust(m.x + 0.5, m.y + 0.5, 0, -1, 1.0);
          S.farmPop = { idx: m.idx, at: performance.now() };
          if (mine) { sfxPlay('harvest'); sfxPlay('coin'); }
        } else {
          addFloat(sx, sy - 12, `🌱 ${it.name} 심기`, '#fff7d6');
          spawnDust(m.x + 0.5, m.y + 0.5, 0, -1, 0.5);
          if (mine) sfxPlay('plant');
        }
        break;
      }
      if (m.kind === 'plant') { if (S.me && m.by === S.me.nick) sfxPlay('plant'); break; }
      if (m.kind === 'crop') { if (S.me && m.by === S.me.nick) { sfxPlay('harvest'); sfxPlay('coin'); } break; }
      if (m.kind === 'ghupgrade') { toast(`🏡 온실이 Lv.${m.level}로 증축됐어요!`, 'good'); break; }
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
    case 'gh-levelup': {
      // 온실 진화(자연 진화·증축) — 축하 배너 + 색종이 + 팡파레
      sfxPlay('fanfare');
      showGreenhouseUpBanner(m);
      if (S.me && m.level && S.me.garden) S.me.garden.level = m.level;
      updateHarvest();
      break;
    }
    case 'requests':
      if (S.me && m.requests) S.me.requests = m.requests;
      if ($('#mRequests')?.classList.contains('open')) renderRequests();
      break;
    case 'letters':
      if (S.me && m.letters) S.me.letters = m.letters;
      if ($('#mGreenhouse')?.classList.contains('open')) renderGreenhouse();
      break;
    case 'letter-achieved':
      sfxPlay('fanfare');
      if (m.letter) { S.lastLetterAchieved = m.letter; }
      break;
    case 'letter-open':
      if (S.me && m.letters) S.me.letters = m.letters;
      ghLetterOpen = m.templateId || ghLetterOpen;
      closeModal('#mMailbox');
      closeModal('#mRequests');
      if (isMyVillage()) {
        ghTab = 'letters'; ghSeedPick = -1;
        renderGreenhouse();
        openModal('#mGreenhouse');
        send({ t: 'garden' });
        sfxPlay('claim');
      }
      break;
    case 'breed-result': {
      const rInfo = m.refunded ? (CROP_LIST.find(c => c.key === m.refunded) || (S.me?.garden?.breeds || []).find(b => b.key === m.refunded)) : null;
      ghBreedResult = {
        success: !!m.success, isNew: !!m.isNew, chance: m.chance,
        name: m.breed?.name || '', emoji: m.breed?.emoji || '',
        bonusText: m.bonusText || '',
        refundedName: rInfo ? rInfo.name : null
      };
      ghSlots = { a: null, b: null };
      ghActiveSlot = 'a';
      if ($('#mGreenhouse')?.classList.contains('open')) renderGreenhouse();
      if (m.success) sfxPlay('fanfare'); else sfxPlay('fail');
      break;
    }
    case 'craft-result':
      ghCraftMsg = m.gift ? { id: m.gift.id, name: m.gift.name, emoji: m.gift.emoji, sprite: m.gift.sprite } : null;
      if ($('#mGreenhouse')?.classList.contains('open')) renderGreenhouse();
      break;
    case 'farm':
      if (!msgOwnerIsHere(m.ownerId)) break;
      T.farm = Object.assign({}, m.farm || {});
      break;
    case 'npc-dialogue': {
      const npcWasOpen = !!$('#mNpc')?.classList.contains('open');
      onNpcDialogue(m);
      if (!npcWasOpen) sfxPlay('dialogue');
      if (m.delta > 0) { sfxPlay('affUp'); if (m.npc?.id) npcExpress(m.npc.id, '💕', '기뻐요!', 2300); }
      else if (m.delta < 0) { sfxPlay('affDown'); if (m.npc?.id) npcExpress(m.npc.id, '💧', '', 1800); }
      break;
    }
    case 'npc-gift':
      onNpcGift(m);
      if (m.delta > 0) { sfxPlay('affUp'); if (m.npc?.id) npcExpress(m.npc.id, '😍', '고마워요!', 2600, { cheer: true }); }
      else if (m.delta < 0) { sfxPlay('affDown'); if (m.npc?.id) npcExpress(m.npc.id, '💧', '', 1800); }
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
    /* ---------- Phase 8: 협동 5종 · 튜토리얼 · NPC 선제 상호작용 ---------- */
    case 'coop': {
      if (S.village && m.coop) {
        S.village.coop = Object.assign({}, S.village.coop || {}, m.coop);
        renderCoopBar(); renderCoopHere(); renderGuestbook();
        if ($('#mCoopWater')?.classList.contains('open')) renderCoopWater();
      }
      break;
    }
    case 'coop-mission': {
      if (!S.village) break;
      if (!S.village.coop) S.village.coop = {};
      S.village.coop.mission = m.mission;
      renderCoopBar();
      if ($('#mTownhall')?.classList.contains('open')) renderTownhall();
      if (m.completed) sfxPlay('fanfare');
      else if (m.started) sfxPlay('stamp');
      break;
    }
    case 'coop-treasure': {
      if (!S.village) break;
      if (!S.village.coop) S.village.coop = {};
      S.village.coop.treasure = m.treasure;
      updateCoopTreasureCool();
      if (m.started) sfxPlay('fanfare');
      if (m.opened) sfxPlay('claim');
      break;
    }
    case 'coop-guestbook': {
      if (S.village) {
        if (!S.village.coop) S.village.coop = {};
        S.village.coop.guestbook = m.guestbook;
      }
      renderGuestbook();
      sfxPlay('stamp');
      break;
    }
    case 'coop-gift-in': {
      S.lastGiftIn = m;
      sfxPlay('claim');
      setTimeout(() => sfxPlay('fanfare'), 220);
      const { sx, sy } = tileScreen(S.pos.x, S.pos.y, 0);
      addFloat(sx, sy - 34, `🎁 ${m.fromNick} → ${m.emoji} ${m.label} +${m.amount}`, '#fff1b8');
      spawnDust(S.pos.x, S.pos.y, 0, -1, 1.0);
      break;
    }
    case 'coop-fx': {
      if (m.kind === 'coopwater') {
        const z = T.heights[idxOf(m.x || 23, m.y || 23)] || 0;
        const { sx, sy } = tileScreen(m.x || 23, m.y || 23, z);
        addFloat(sx, sy - 26, `💧 ${m.byNick} 품앗이 물! ${m.label || ''}`, '#d8f3ff');
        if (S.me && m.fromId === S.me.id) sfxPlay('water');
        else if (S.me) sfxPlay('toastGood');
      } else if (m.kind === 'coopchest') {
        const z = T.heights[idxOf(m.x, m.y)] || 0;
        const { sx, sy } = tileScreen(m.x, m.y, z);
        addFloat(sx, sy - 24, `💎 ${m.byNick} 발견!`, '#fff1b8');
      }
      break;
    }
    case 'npc-approach': {
      if (!m.ask) break;
      S.npcAsk = m.ask;
      if (anyModalOpen()) { S.pendingAsk = m.ask; break; }  // 대화 중·모달 열려 있으면 방해하지 않는다
      startNpcApproach(m.ask);
      break;
    }
    case 'npc-ask-expire': {
      const ask = S.npcAsk;
      S.npcAsk = null; S.pendingAsk = null;
      if (ask) { S.npcApproach.delete(ask.npcId); S.npcBubbles.delete(ask.npcId); }
      break;
    }
    case 'npc-ask-result': {
      S.lastAskResult = m;
      if (m.granted) { sfxPlay('fanfare'); if (S.npcAsk?.npcId) npcExpress(S.npcAsk.npcId, '🥳', '최고!', 2500, { cheer: true }); } else sfxPlay('fail');
      break;
    }
    case 'npc-bubble': {
      if (!m.npcId) break;
      const txt = String(m.text || '').replace(/^[^:]+:\s*/, '');
      S.npcBubbles.set(m.npcId, { text: txt, until: performance.now() + (m.ms || 5000) });
      break;
    }
    case 'tutorial': {
      if (S.me && m.tutorial) S.me.tutorial = m.tutorial;
      if (m.tutorial && m.tutorial.done) {
        setTutorialDoneLocal();
        if (isTutorialOpen()) closeTutorial();
      } else if (m.skipped) closeTutorial();
      break;
    }
    /* ---------- Phase 9: 🎣 낚시 · 🦋 생물 · 🏡 명성/꾸미기 · 🏗️ 랜드마크 · 🎨 벽화 · 🎵 비트 ---------- */
    case 'rep-up': {
      if (S.me && m.rep) S.me.rep = m.rep;
      updateRepBadge(true);
      sfxPlay('fanfare');
      showLevelUpBanner(m);
      if ($('#mReputation')?.classList.contains('open')) renderReputationModal();
      break;
    }
    case 'fishing': {
      if (S.me && m.fishing) {
        S.me.fishing = m.fishing;
        if (S.me.fishing.pendingCast && !S.fishCast) S.fishCast = null;
        if ($('#mNature')?.classList.contains('open')) renderNature();
      }
      if ($('#mShop')?.classList.contains('open') && shopTab === 'fish') renderShop('fish');
      break;
    }
    case 'fish-cast': {
      startFishBar(m.cast);
      break;
    }
    case 'fish-result': {
      stopFishBar();
      if (m.success && S.me) {
        const { sx, sy } = tileScreen(S.pos.x, S.pos.y, 0);
        addFloat(sx, sy - 34, `${m.trophy ? '🏆' : '🎣'} ${m.fish.emoji} ${m.fish.name} ${m.size}cm`, m.isNew ? '#ffe9a8' : '#fff7d6');
        sfxPlay(m.isNew ? 'fanfare' : 'claim');
        showFishResultCard(m);
      } else { sfxPlay('fail'); showFishFailCard(); }
      if ($('#mNature')?.classList.contains('open')) renderNature();
      break;
    }
    case 'creatures': {
      if (S.me && m.creatures) S.me.creatures = m.creatures;
      if ($('#mNature')?.classList.contains('open')) renderNature();
      break;
    }
    case 'creature-result': {
      if (m.ok) {
        S.observeFx.push({ x: m.x, y: m.y, species: m.species, at: performance.now(), first: m.isNew });
        sfxPlay(m.isNew ? 'fanfare' : 'claim');
        if (S.me && S.me.creatures && typeof m.speciesCount === 'number') S.me.creatures.speciesCount = m.speciesCount;
      }
      if ($('#mNature')?.classList.contains('open')) renderNature();
      break;
    }
    case 'decor': {
      if (!msgOwnerIsHere(m.ownerId)) break;
      if (S.village) S.village.decor = m.decor || [];
      T.decor = (m.decor || []).map(d => Object.assign({}, d));
      if (S.me && m.ownerId === S.me.id) S.me.decor = m.decor || [];
      if (S.me && S.decorSel && !T.decor.some(d => d.id === S.decorSel)) S.decorSel = null;
      if ($('#decorDrawer')?.classList.contains('open')) renderDecorDrawer();
      break;
    }
    case 'landmark': {
      if (!msgOwnerIsHere(m.ownerId)) break;
      if (S.village) S.village.landmark = m.landmark;
      if (S.me && isMyVillage()) S.me.landmark = m.landmark;
      if (m.started) sfxPlay('build');
      if (m.completed) { addConfetti((m.landmark?.site || {}).x ?? 20, (m.landmark?.site || {}).y ?? 20, 60); sfxPlay('fanfare'); }
      if ($('#mLandmark')?.classList.contains('open')) renderLandmark();
      break;
    }
    case 'landmark-confetti': {
      addConfetti(m.x ?? 20, m.y ?? 20, 70);
      sfxPlay('fanfare');
      break;
    }
    case 'mural': {
      if (!msgOwnerIsHere(m.ownerId)) break;
      if (S.village) S.village.mural = m.mural;
      if (S.me && isMyVillage()) S.me.mural = m.mural;
      if (m.completedNow) sfxPlay('fanfare');
      if ($('#mMural')?.classList.contains('open')) renderMural();
      break;
    }
    case 'beat': {
      S.beatView = m.beat;
      if (m.started) startBeatPlay(m.beat);
      if (m.ended) stopBeatPlay();
      if ($('#mBeat')?.classList.contains('open')) renderBeat();
      break;
    }
    case 'beat-progress': {
      if (S.beatView && Array.isArray(S.beatView.players)) {
        const pl = S.beatView.players.find(x => x.id === m.playerId);
        if (pl) { pl.score = m.score; pl.combo = m.combo; pl.maxCombo = Math.max(pl.maxCombo || 0, m.maxCombo || 0); }
      }
      if (S.beatPlay) S.beatPlay.others = m;
      break;
    }
    case 'beat-hit': {
      if (S.beatPlay) {
        S.beatPlay.score = m.score; S.beatPlay.combo = m.combo; S.beatPlay.maxCombo = m.maxCombo;
        S.beatFlash.push({ judge: m.judge, at: performance.now() });
      }
      break;
    }
    /* ---------- Phase 9 추가: 🧺 시세·가판대 · 🎆 주말 축제 · 🐾 펫 ---------- */
    case 'market': {
      if (m.market) S.market = m.market;
      if (m.daily && S.me) S.me.marketDaily = m.daily;
      if ($('#mMarket')?.classList.contains('open')) renderMarket();
      break;
    }
    case 'stall': {
      if (!msgOwnerIsHere(m.ownerId)) break;
      if (S.village) S.village.stall = m.stall;
      if ($('#mMarket')?.classList.contains('open')) renderMarketStall();
      break;
    }
    case 'festival': {
      if (!msgOwnerIsHere(m.ownerId)) break;
      if (S.village) S.village.festival = m.festival;
      if (m.festival && Number.isFinite(m.festival.cooldownLeftMs)) festCooldownUntil = Date.now() + m.festival.cooldownLeftMs;
      if (m.started) sfxPlay('fanfare');
      syncFestivalUi();
      break;
    }
    case 'pets': {
      if (S.me && m.pets) S.me.pets = m.pets;
      renderPetWardrobe();
      if ($('#mShop')?.classList.contains('open') && shopTab === 'pet') renderShop('pet');
      break;
    }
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
  try { localStorage.removeItem(STORAGE.room); } catch (e) { /* ignore */ }
  try { if (S.ws) S.ws.close(); } catch (e) { /* ignore */ }
  S.ws = null;
  S.connected = false;
  S.me = null;
  closeTutorial();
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
  const myRoom = S.room?.code || '';
  const myKey = curVillageKey();
  const online = new Set(S.presence.filter(p => p.room === myRoom || presenceKey(p) === myKey).map(p => p.id));
  const n = S.players.length || (S.me ? 1 : 0);
  if ($('#peopleCount')) $('#peopleCount').textContent = n || 1;
  if ($('#peopleCount2')) $('#peopleCount2').textContent = `${n || 1}/${S.maxPlayers || 8}`;
  const onlineN = online.size || (S.connected && S.me ? 1 : 0);
  /* 상단 상태 바에는 방 코드·전체 참여자 수를 빼고 지금 접속 중인 인원만 깔끔하게 (전체 인원은 우상단 👥 버튼·참여자 드로어에 이미 표시) */
  $('#onlineText').textContent = S.connected
    ? `접속 ${onlineN}명`
    : '연결이 끊겼어요. 다시 연결 중…';
}

/* ⚙️ 설정: 상단 접속 인원 표시 ON/OFF — localStorage 에 저장해 재접속 후에도 유지된다.
   #onlineBar 안에는 명성 배지·날씨 배지도 함께 있으므로 바 전체를 지우지 않고 접속 표시 영역(점·문구)만 숨긴다. */
function applyConnBarPref() {
  const bar = $('#onlineBar');
  if (bar) bar.classList.toggle('conn-off', !S.showConnBar);
  const cb = $('#setConnBar');
  if (cb) cb.checked = !!S.showConnBar;
}
function setConnBarVisible(on, announce = false) {
  S.showConnBar = !!on;
  try { localStorage.setItem(STORAGE.connBar, S.showConnBar ? '1' : '0'); } catch (e) { /* 저장 금지 모드 */ }
  applyConnBarPref();
  if (announce) toast(S.showConnBar ? '👥 상단 접속 인원 표시를 켰어요' : '🌿 상단 접속 인원 표시를 껐어요 — 마을 화면을 더 넓게 볼 수 있어요', 'good');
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
    const partKey = villageKeyOf(part.id, S.room?.code);
    b.className = 'place-btn' + (curVillageKey() === partKey ? ' on' : '');
    const who = S.presence.filter(pr => presenceKey(pr) === partKey).length;
    b.innerHTML = `${part.emoji} ${escapeHtml(part.label)}${who > 1 ? '<span class="on-dot"></span>' : ''}`;
    b.dataset.place = part.id;
    b.addEventListener('click', () => {
      if (curVillageKey() === partKey) return;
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
    const isHere = villageKeyOf(p.id, S.room?.code) === curVillageKey();
    const row = document.createElement('div');
    row.className = 'fam-row' + (on ? '' : ' off') + (isHere ? ' here' : '');
    row.innerHTML = `
      <span class="fi">${styleGlyph(p.style)}</span>
      <div>
        <div class="fn">${escapeHtml(p.nick)}${p.id === S.me?.id ? ' (나)' : ''}</div>
        <div class="fv">${escapeHtml(p.job || '마을 친구')} · ${on ? '접속 중' : '오프라인'} · ${escapeHtml(p.presetName || '')}</div>
      </div>
      <span class="go"></span>`;
    if (p.id !== S.me?.id) {
      const btn = document.createElement('button');
      btn.textContent = isHere ? '여기' : '방문';
      btn.addEventListener('click', () => send({ t: 'goto', place: p.id }));
      row.querySelector('.go').appendChild(btn);
    }
    list.appendChild(row);
  }
  updatePeopleCount();
}

const VISIT_POLICY_LABEL = { look: '👀 구경만', play: '🤝 함께 놀기', decorate: '🎀 꾸미기 돕기' };
function syncVisitPolicyUi() {
  const banner = $('#visitPolicyBanner');
  if (banner && S.village) {
    const pol = S.village.visitPolicy || 'play';
    banner.textContent = isMyVillage()
      ? `🚪 내 마을 방문 정책: ${VISIT_POLICY_LABEL[pol]} (설정에서 변경)`
      : `🚪 ${S.village.ownerNick} 마을 정책: ${VISIT_POLICY_LABEL[pol]}${pol === 'look' ? ' — 구경과 채팅만 할 수 있어요' : ''}`;
    banner.classList.remove('hidden');
  }
  $$('#visitPolicyGrid button').forEach(b => b.classList.toggle('on', b.dataset.policy === (S.me?.visitPolicy || 'play')));
  const st = $('#accountState');
  if (st) st.textContent = S.me?.accountId
    ? `🔐 계정 '${S.me.accountId}' 연결됨 — 다른 기기에서 로그인하면 이 마을이 열려요.`
    : '계정을 연결하면 다른 기기에서도 아이디·비밀번호로 내 마을을 열 수 있어요.';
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
  $('#placeOwner').textContent = isMyVillage() ? '내 마을' : `${v.ownerNick} 마을`;
  syncVisitPolicyUi();
  $('#villageMeta').textContent = `${S.room?.code || ''} · ${S.me?.nick || ''} · ${v.villageName}`;
  updateUndoState();
}

function updateUndoState() {
  const can = !!(S.me && S.me.canUndo && S.village && isMyVillage());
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
  const badge = $('#ghReadyBadge');
  if (badge) {
    badge.textContent = ready > 99 ? '99+' : String(ready || '!');
    badge.classList.toggle('hidden', ready <= 0);
    badge.classList.toggle('pulse', ready > 0);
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

const chatShowOriginal = new Set();
function renderChat(scroll) {
  const log = $('#chatLog');
  if (!log) return;
  log.innerHTML = '';
  const blocked = new Set(S.me?.blockedIds || []);
  for (const m of S.chats) {
    if (m.kind !== 'sys' && blocked.has(m.from)) continue;
    const div = document.createElement('div');
    if (m.kind === 'sys') {
      div.className = 'msg sys';
      div.innerHTML = `<span class="bub">${escapeHtml(m.text)}</span>`;
    } else {
      const mine = m.from === S.me?.id;
      div.className = 'msg' + (mine ? ' me' : '');
      const shown = messageText(m);
      const showOrig = chatShowOriginal.has(m.id);
      const text = showOrig ? m.text : shown.text;
      const canTranslate = m.lang !== myLang() && m.tr && m.tr[myLang()] && m.tr[myLang()] !== m.text;
      div.innerHTML = `<div class="who">${styleGlyph(m.style)} ${escapeHtml(m.nick)}</div>
        <span class="bub">${escapeHtml(text)}${shown.tag === 'T' && !showOrig ? '<span class="tagT">번역</span>' : shown.tag === 'O' || showOrig ? '<span class="tagO">원문</span>' : ''}</span>
        <span class="msg-actions">${canTranslate ? `<button type="button" data-act="tr">${showOrig || shown.tag === 'O' ? '번역 보기' : '원문 보기'}</button>` : ''}${mine ? '' : '<button type="button" data-act="report">신고</button><button type="button" data-act="block">차단</button>'}</span>`;
      div.querySelectorAll('.msg-actions button').forEach(b => b.addEventListener('click', () => {
        if (b.dataset.act === 'tr') { showOrig ? chatShowOriginal.delete(m.id) : chatShowOriginal.add(m.id); renderChat(false); }
        else if (b.dataset.act === 'report') send({ t: 'chat_report', msgId: m.id });
        else if (b.dataset.act === 'block') send({ t: 'chat_block', targetId: m.from, block: true });
      }));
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
  // 알림 효과음 (잦은 알림은 살짝 묶어서)
  const now = performance.now();
  if (now - AUDIO.lastToast > 240) {
    AUDIO.lastToast = now;
    if (kind === 'good') sfxPlay('toastGood');
    else if (kind === 'bad') sfxPlay('toastBad');
    else sfxPlay('toast');
  }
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
  if (S.decorMode) {
    const w0 = clientToWorld(ev.clientX, ev.clientY);
    const ht0 = pickTile(w0.x, w0.y);
    if (ht0) S.decorMode.tile = { x: ht0.x, y: ht0.y };
  }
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
  // 꾸미기 배치/이동 중 — 포인터가 가리키는 타일에 반투명 고스트 미리보기를 띄운다
  if (S.decorMode && S.me) {
    const w0 = clientToWorld(ev.clientX, ev.clientY);
    const ht0 = pickTile(w0.x, w0.y);
    if (ht0) S.decorMode.tile = { x: ht0.x, y: ht0.y };
  }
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
  if (!isMyVillage()) { toast('내 마을 온실에서만 가꿀 수 있어요.', 'bad'); return; }
  // 도크의 🌿 온실 버튼도, 맵 위 온실 건물을 직접 터치해도 어디에 있든 바로 온실 모달을 연다
  openGreenhouse();
}

/* ---------- 온실 모달 액션 즉시 실행 ----------
   온실 돌보기(심기·물 주기·시간 단축·수확·일괄 수확·교배·선물 제작·증축)는 거리 제한이 없다 —
   캐릭터가 마을 어디에 있든 온실 앞까지 걸어가지 않고 누른 즉시 요청을 보낸다. */
function ghWalkThen(action) {
  if (!S.me) return false;
  action();
  return true;
}

function tapNode(idx) {
  // 놀러 간 친구 마을에서도 자재를 함께 거둰다 (보상은 거둔 나에게)
  const nx = idx % MAP_N, ny = Math.floor(idx / MAP_N);
  walkToTarget([[nx, ny]], standTilesAround(nx, ny), () => send({ t: 'gather', idx }));
}

function tapTree(idx) {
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
  if (!isMyVillage()) { toast('남의 마을은 공사할 수 없어요. 내 마을에서 해 보세요.', 'bad'); }
}

/* ---------- 이름표/라벨 탭 → 같은 상호작용으로 자동 이동 ----------
   화면에 그려진 NPC·상점·마을회관 이름표와 가판대·온실·랜드마크·벽화·보물 라벨의
   넉넉한 터치 영역(+8px)을 판정한다. 기존 스프라이트 탭(handleTap)은 그대로 유지된다. */
function triggerLabelTarget(tg) {
  if (!tg) return false;
  if (tg.startsWith('npc:')) {
    const n = S.npcs.find(x => x.id === tg.slice(4));
    if (n) { tapNpc(n); return true; }
  } else if (tg.startsWith('bldg:')) {
    const b = T.buildings.find(x => x.id === tg.slice(5));
    if (b) {
      if (b.kind === 'house') {
        const n = S.npcs.find(x => x.houseId === b.id);
        if (n) { tapNpc(n); return true; }
      }
      tapBuilding(b); return true;
    }
  }
  return false;
}
function labelHitboxList() {
  const out = [];
  for (const [id, el] of labelEls) {
    const tg = el.dataset.target;
    if (!tg || el.style.display === 'none') continue;
    const w = el.offsetWidth, h = el.offsetHeight;
    if (!w || !h) continue;
    out.push({ id, target: tg, l: el.offsetLeft - w / 2 - 8, t: el.offsetTop - h - 8, r: el.offsetLeft + w / 2 + 8, b: el.offsetTop + 8 });
  }
  return out;
}
function tapWorldLabelAt(x, y, clientX, clientY) {
  const lp = viewportToLocal(clientX, clientY);
  for (const hb of labelHitboxList()) {
    if (lp.x >= hb.l && lp.x <= hb.r && lp.y >= hb.t && lp.y <= hb.b) {
      if (triggerLabelTarget(hb.target)) return true;
    }
  }
  // DOM 이름표가 없는 월드 라벨(그려진 아이콘·표찰)도 넉넉한 박스로 받는다
  // 🧺 가판대
  {
    const z = T.heights[idxOf(STALL_SITE.x, STALL_SITE.y)] || 0;
    const { sx: stx, sy: sty } = tileScreen(STALL_SITE.x, STALL_SITE.y, z);
    const top = sty + 12 - artHeight('stall');
    if (Math.abs(x - stx) <= 46 && y >= top - 28 && y <= top + 12) { tapStall(); return true; }
  }
  // 🌿 온실 레벨/수확 라벨
  {
    const { sx, sy } = tileScreen(GH_CX, GH_CY, 0);
    if (Math.abs(x - sx) <= 68 && y >= sy - 146 && y <= sy - 86) { harvestGreenhouse(); return true; }
  }
  // 🏗️ 랜드마크 라벨
  {
    const lm = S.village?.landmark;
    if (lm && lm.type && lm.status !== 'none') {
      const s = lm.site || { x: 20, y: 26 };
      const { sx, sy } = tileScreen(s.x, s.y, T.heights[idxOf(s.x, s.y)] || 0);
      if (Math.abs(x - sx) <= 58 && y >= sy - 92 && y <= sy - 50) { openLandmark(); return true; }
    }
  }
  // 💎 보물찾기 상자 위 반짝임 라벨
  {
    const treasure = S.village?.coop?.treasure;
    if (treasure && treasure.status === 'active' && Array.isArray(treasure.chests)) {
      for (const ch of treasure.chests) {
        if (ch.opened) continue;
        const { sx, sy } = tileScreen(ch.x, ch.y, T.heights[idxOf(ch.x, ch.y)] || 0);
        if (Math.abs(x - sx) <= 24 && y >= sy - 42 && y <= sy - 4) { tapChest(ch); return true; }
      }
    }
  }
  return false;
}

function handleTap(clientX, clientY) {
  if (!S.me) return;
  const { x, y } = clientToWorld(clientX, clientY);

  // 0-0) 🎀 꾸미기 배치/이동 모드 — 풀밭 타일을 탭하면 그 자리에 놓는다
  if (S.decorMode) {
    const t0 = pickTile(x, y);
    if (t0) handleDecorTap(t0);
    return;
  }

  // 0) 공사 도구를 든 동안에는 탭 = 지형 블록 선택 (나무·노드·온실을 가로채지 않는다)
  if (S.tool) {
    const t0 = pickTile(x, y);
    if (t0) selectBlockAt(t0);
    return;
  }

  // 0-1) 그려진 이름표/말 라벨을 탭하면 같은 상호작용 위치로 자동으로 걸어간다
  //     (물 타일 위에 걸친 라벨은 낚시 탭을 우선시켜 낚시를 가로채지 않는다)
  {
    const lt = pickTile(x, y);
    const onWater = !!(lt && T.tiles[idxOf(lt.x, lt.y)] === 'w');
    if (!onWater && tapWorldLabelAt(x, y, clientX, clientY)) return;
  }
  // 1) 소식꾼 인사
  for (const sc of (S.village?.scouts || [])) {
    const p = scoutPosition(sc.fromId);
    const { sx, sy } = tileScreen(p.x, p.y, 0);
    if (Math.hypot(x - sx, y - (sy - 10)) < 26) {
      if (!isMyVillage()) { toast('소식꾼은 내 마을에서 만날 수 있어요.', 'bad'); return; }
      walkNear(p.x, p.y, () => { send({ t: 'greet', fromId: sc.fromId }); });
      return;
    }
  }

  // 1-1) 🦋 계절 생물 탭 → 다가가서 관찰
  const crHit = creatureHitAt(x, y);
  if (crHit) { tapCreature(crHit.creature); return; }

  // 1-2) 🏗️ 랜드마크 · 🎨 벽화판 탭
  {
    const lm = S.village?.landmark;
    if (lm && lm.type && lm.status !== 'none') {
      const s = lm.site || { x: 20, y: 26 };
      const { sx, sy } = tileScreen(s.x, s.y, T.heights[idxOf(s.x, s.y)] || 0);
      if (Math.abs(x - sx) < 26 && y > sy - 82 && y < sy + 14) { openLandmark(); return; }
    }
    const { sx: mx, sy: my } = tileScreen(27, 20, T.heights[idxOf(27, 20)] || 0);
    if (Math.abs(x - mx) < 24 && y > my - 48 && y < my + 10) { openMural(); return; }
  }

  // 2) 화면 속 오브젝트 탭 — 주민 NPC · 나무 · 자재 노드 · 건물(상점·마을회관·집)을
  //    깊이(x+y)가 큰(화면 앞쪽) 것부터 판정해 겹쳐 있어도 앞의 것을 탭한 셈이 된다.
  if (tapObjectAt(x, y)) return;

  // 3) 👤 내 캐릭터 탭 → 내 캐릭터 카드(프로필 · 🐾 펫 장착/해제).
  //      다른 오브젝트(NPC·건물·나무)를 먼저 판정한 뒤에 두고, 온실 알파 히트박스보다 먼저다 —
  //      캐릭터가 온실 앞에 서 있을 때 내 캐릭터를 눌러도 온실이 가로채지 않는다.
  //      드래그 팬은 handleTap 이 호출되지 않으며, 가로 ±14px 로 좁혀 옆 타일 탭을 가로채지 않는다.
  if (myCharHit(x, y)) { openMePopup(); return; }

  // 3-5) 온실 건물 직접 터치 (픽셀 알파 판정 — 지붕·몸통 어디를 눌러도 인식) → 어디에 있든 바로 온실 모달
  const tapTile = pickTile(x, y);
  const onGhTile = !!(tapTile && GH_TILES.some(([gx, gy]) => tapTile.x === gx && tapTile.y === gy));
  const onGreenhouse = onGhTile || ghContains(x, y);
  if (onGreenhouse) {
    harvestGreenhouse();
    return;
  }

  // 4) 타일로 걸어가기 — 물 타일을 탭했으면 낚시 시작(낚싯대 보유 시)
  const t = tapTile;
  if (!t) return;
  if (T.tiles[idxOf(t.x, t.y)] === 'w') { tapWaterTile(t); return; }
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
  // 0) 같은 마을 친구 캐릭터를 톡 → 즉석 선물·재료 팝업
  const rh = remoteHitAt(x, y);
  if (rh) { openGiftModal(rh.pr.id); return true; }
  // 0-1) 💎 광장 보물찾기 상자
  const treasure = S.village?.coop?.treasure;
  if (treasure && treasure.status === 'active' && Array.isArray(treasure.chests)) {
    for (const ch of treasure.chests) {
      if (ch.opened) continue;
      const z = T.heights[idxOf(ch.x, ch.y)] || 0;
      const { sx, sy } = tileScreen(ch.x, ch.y, z);
      if (Math.hypot(x - sx, y - (sy + 2)) < 26) { tapChest(ch); return true; }
    }
  }
  // 1) 주민 NPC (작은 스프라이트·문 앞) 우선
  const nh = npcHitAt(x, y);
  if (nh) { tapNpc(nh.npc); return true; }
  // 1-1) 🎀 꾸미기 소품 — 탭하면 선택(드로어에서 이동/회수)
  const dh = decorHitAt(x, y);
  if (dh) { tapDecor(dh.decor); return true; }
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
  // 4-5) 🧺 친구 가판대 — 다른 오브젝트·캐릭터에 우선하지 않도록 맨 뒤에서 스프라이트 알파 판정
  {
    const { sx: stx, sy: sty } = tileScreen(STALL_SITE.x, STALL_SITE.y, T.heights[idxOf(STALL_SITE.x, STALL_SITE.y)] || 0);
    const gy = sty + 12;
    if (Math.abs(x - stx) <= 44 && y >= gy - 80 && y <= gy + 8
        && (!artReady('stall') || artContains('stall', stx, gy, x, y))) { tapStall(); return true; }
  }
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
  const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
  const f = (T.farm || {})[idx];
  if (!f || !f.crop) {
    if (!isMyVillage()) { toast('친구 마을의 빈 밭에는 씨앗을 심을 수 없어요. 다 자란 작물을 함께 수확해 보세요!', 'bad'); return; }
    walkToTarget([[x, y]], standTilesAround(x, y), () => openFarmPick(idx));
    return;
  }
  const left = (f.readyAt || 0) - serverNow();
  if (left > 0) {
    if (!isMyVillage()) { toast('아직 자라는 중이에요! 내 마을에서 시간 단축할 수 있어요.', 'bad'); return; }
    openFarmSpeedUp(idx);
    return;
  }
  walkToTarget([[x, y]], standTilesAround(x, y), () => send({ t: 'farm_harvest', idx, weather: envEffective().weather }));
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
/* ⚡ 자라는 중인 야외 밭 작물 검사/시간 단축 모달 — 남은 시간에 비례한 코인 */
let speedUpFarmIdx = -1;
function openFarmSpeedUp(idx) {
  const f = (T.farm || {})[idx];
  const left = Math.max(0, (f?.readyAt || 0) - serverNow());
  if (!f || !f.crop || left <= 0) return;
  speedUpFarmIdx = idx;
  const c = ghItemInfo(f.crop);
  const cost = speedUpCostMs(left);
  const sec = Math.max(1, Math.ceil(left / 1000));
  const txt = $('#speedUpText'), sub = $('#speedUpSub'), btn = $('#speedUpConfirm');
  if (txt) txt.innerHTML = `${c.emoji} <b>${escapeHtml(c.name)}</b>이(가) 아직 자라는 중이에요 · 남은 시간 <b>${Math.floor(sec / 60)}분 ${sec % 60}초</b>`;
  if (sub) sub.textContent = `남은 시간에 비례해 코인 🪙${cost}를 내면 즉시 수확 준비 완료! (보유 🪙${S.me?.coins || 0})`;
  if (btn) {
    btn.textContent = `⚡ 지금 단축하기 (🪙${cost})`;
    btn.disabled = (S.me?.coins || 0) < cost;
    btn.onclick = () => {
      if (farmSpeedIdx < 0) return;
      const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
      closeModal('#mSpeedUp');
      sfxPlay('coin');
      walkToTarget([[x, y]], standTilesAround(x, y), () => send({ t: 'speedup_farm', idx }));
    };
  }
  openModal('#mSpeedUp');
}

function tapNpc(n) {
  if (!S.me || !n) return;
  // 주민이 마을 곳곳을 돌아다니므로: 지금 위치 기준으로 가까운 설 자리를 찾아 걸어가고,
  // 걷는 사이 주민이 더 가면 도착 후 한 번 더 쫓아가 말을 건다 (최대 2번)
  const isAsk = () => { const a = S.npcAsk; return !!(a && a.npcId === n.id); };
  const talkNow = () => {
    const q = npcVisualPos(n);
    if (isAsk()) openNpcAsk();
    else send({ t: 'npc_talk', npcId: n.id, nx: q.x, ny: q.y });
  };
  const chase = (attempt) => {
    const rp = npcVisualPos(n);
    if (Math.hypot(rp.x - S.pos.x, rp.y - S.pos.y) <= 2.4) { talkNow(); return true; }
    const bx = Math.floor(rp.x), by = Math.floor(rp.y);
    let best = null;
    for (let r = 1; r <= 3; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = bx + dx, y = by + dy;
        if (x < 0 || y < 0 || x >= MAP_N || y >= MAP_N || !walkable(x, y)) continue;
        const path = findPath(S.pos.x, S.pos.y, x, y);
        if (path.length && (!best || path.length < best.length)) best = path;
      }
      if (best) break;
    }
    if (!best) {
      if (attempt < 2) { setTimeout(() => { if (S.me) chase(attempt + 1); }, 450); return true; }
      toast('지금은 그 주민에게 다가갈 수 없어요.', 'bad');
      return false;
    }
    S.pending = () => {
      const rp2 = npcVisualPos(n);
      if (attempt < 2 && Math.hypot(rp2.x - S.pos.x, rp2.y - S.pos.y) > 2.4) { chase(attempt + 1); return; }
      talkNow();
    };
    S.path = best;
    return true;
  };
  chase(0);
}
function tapBuilding(b) {
  if (!S.me) return;
  if (b.kind === 'shop') {
    if (!isMyVillage()) { toast('상점은 내 마을에서 이용할 수 있어요.', 'bad'); return; }
    walkNear(b.door.x, b.door.y, () => openShopModal('gift'));
    return;
  }
  if (b.kind === 'townhall') {
    // 놀러 간 마을에서도 마을회관을 열어 그 마을의 방명록·소식을 볼 수 있다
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
  PAL = effectivePalette();
  document.body.dataset.theme = S.theme;
  localStorage.setItem(STORAGE.theme, S.theme);
  buildTiles();
  S.terrainDirty = true;
  $$('#themeGrid .theme-card').forEach(b => b.classList.toggle('on', b.dataset.theme === S.theme));
  if (announce) toast(S.theme === 'default' ? '기본 테마' : S.theme === 'cba' ? '색각 배려 A · 적록' : '색각 배경 B · 청황', 'good');
}

/* ---------- 🖼️ 화풍(비주얼 스타일): 3D 디오라마 ↔ 모던 카툰 벡터 ---------- */
const ART_STYLES = { diorama: '3D 디오라마', cartoon: '모던 카툰 벡터' };
function isCartoon() { return S.artStyle === 'cartoon'; }
function setArtStyle(name, announce) {
  S.artStyle = ART_STYLES[name] ? name : 'diorama';
  document.body.dataset.artStyle = S.artStyle;
  try { localStorage.setItem(STORAGE.artStyle, S.artStyle); } catch (e) { /* 저장 금지 모드 */ }
  if (isCartoon()) syncVectorSprites();
  PAL = effectivePalette();
  buildTiles();
  S.terrainDirty = true;
  resetCharSprites();          // 캐릭터 작업 캐시를 새 화풍(원본 ↔ 벡터)으로 다시 만든다
  $$('#artStyleGrid .art-style-card').forEach(b => b.classList.toggle('on', b.dataset.artStyle === S.artStyle));
  if (announce) toast(isCartoon() ? '🖼️ 화풍 · 모던 카툰 벡터' : '\uD83E\uDDF8 화풍 · 3D 디오라마', 'good');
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
  if (!isMyVillage()) { toast('내 마을에서만 공사할 수 있어요.', 'bad'); return; }
  send({ t: 'terra', op: S.tool, bx: S.blockSel.bx, by: S.blockSel.by });
  clearBuildTool();
}

/* ---------- 모달 공통 ---------- */
function openModal(id) {
  const el = $(id);
  if (!el) return;
  const was = el.classList.contains('open');
  el.classList.add('open');
  const wp = $('#weatherPrompt');
  if (wp) { wp.classList.add('hidden'); ENV.promptClosed = true; }
  if (!was) sfxPlay('modalOpen');
}
function closeModal(id) {
  const el = $(id);
  if (!el) return;
  const was = el.classList.contains('open');
  el.classList.remove('open');
  if (was) sfxPlay('modalClose');
  if (was) setTimeout(() => flushPendingAsk(), 60);
}
$$('.modal').forEach(m => {
  m.addEventListener('click', e => {
    if (e.target === m || e.target.hasAttribute('data-close')) { m.classList.remove('open'); setTimeout(() => flushPendingAsk(), 60); }
  });
});

/* ---------- 랜덤 직업 · 미션/출석 · 온실 화단 ---------- */
const JOBS = ['정원사', '꽃지기', '나무꾼', '연금술사', '탐험가', '온실 관리인', '새싹 돌보미', '별빛 채집가', '씨앗 상인', '허브 요리사', '물길지기', '바람 손님'];
const CROP_LIST = [
  { key: 'basil', name: '바질', emoji: '🌿', seed: 2, coins: 60, grow: '1분', preferred: 'sun' },
  { key: 'strawberry', name: '딸기', emoji: '🍓', seed: 3, coins: 90, grow: '2분 30초', preferred: 'sun' },
  { key: 'lavender', name: '라벤더', emoji: '💜', seed: 4, coins: 140, grow: '4분', preferred: 'mist' },
  { key: 'goldapple', name: '황금사과묘목', emoji: '🍏', seed: 6, coins: 260, grow: '6분', preferred: 'star' }
];
const GH_PRESET_FALLBACK = [
  { key: 'sun', name: '따뜻한 햇살', emoji: '☀️' },
  { key: 'mist', name: '촉촉한 안개', emoji: '💧' },
  { key: 'star', name: '별빛 보온', emoji: '🌙' }
];

let missionTab = 'daily';
let ghTab = 'beds';
let ghSeedPick = -1;
let ghSlots = { a: null, b: null };
let ghActiveSlot = 'a';
let ghBreedResult = null;
let ghCraftMsg = null;
let ghCollSel = null;
let ghLetterSel = null;
let ghLetterOpen = null;
let reqListOpen = false;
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
  b.onclick = () => { if (it.claimable) sfxPlay('claim'); send({ t: 'claim', kind, id: it.id }); };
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
  btn.onclick = () => { if (!btn.disabled) sfxPlay('stamp'); send({ t: 'checkin' }); };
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

/* ---------- 온실 안 (① 화단 · ② 교배소 · ③ 선물 제작 · 도감 · 💌 추억의 편지) ---------- */
function speedUpCostMs(remainMs) {
  const sec = Math.max(0, Math.ceil(Number(remainMs || 0) / 1000));
  if (sec <= 0) return 0;
  return Math.max(5, Math.ceil(sec / 10) * 3);
}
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
function ghPresetInfo(g, key) {
  return (g?.presets || []).find(p => p.key === key) || GH_PRESET_FALLBACK.find(p => p.key === key) || { key, emoji: '🌿', name: key };
}

function renderGhFoot(g) {
  const el = $('#ghFoot');
  if (!el) return;
  if (ghTab === 'beds') el.innerHTML = `🧺 보유 ${ghBagText(g)} · 🌰${g.rareSeeds || 0}`;
  else if (ghTab === 'breed') el.textContent = (g.firstBreed ? '✨ 첫 교배는 100% 성공! ' : '') + '🍃 실패해도 재료 B 1개 반환 · 프리셋·날씨 보너스 +10%';
  else if (ghTab === 'letters') el.textContent = '💌 최고 호감도 +200 주민의 편지 · 도착은 📬 우편함으로 알려요';
  else el.textContent = "🎁 만든 선물은 주민 대화의 '🎁 선물 주기'에서 호감도 +18~25!";
}

function setGhTab(tab) {
  ghTab = ['beds', 'breed', 'craft', 'letters'].includes(tab) ? tab : 'beds';
  ghSeedPick = -1;
  renderGreenhouse();
}

function openGreenhouse(tab) {
  if (!S.me) return;
  if (!isMyVillage()) { toast('내 마을 온실에서만 가꿀 수 있어요.', 'bad'); return; }
  ghTab = ['beds', 'breed', 'craft', 'letters'].includes(tab) ? tab : 'beds';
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
  $('#ghPaneLetters')?.classList.toggle('hidden', ghTab !== 'letters');
  renderGhFoot(g);
  if (ghTab === 'beds') renderGhBeds(g);
  else if (ghTab === 'breed') renderGhBreed(g);
  else if (ghTab === 'letters') renderGhLetters(g);
  else renderGhCraft(g);
}

/* 온실 상단: 레벨 증축 배지 + 원터치 환경 프리셋 3종 (☀️ 따뜻한 햇살 / 💧 촉촉한 안개 / 🌙 별빛 보온) */
function renderGhEnv(g) {
  const box = $('#ghEnv');
  if (!box) return;
  const lv = g.level || 1;
  const slots = g.slots || (g.plots || []).length || 6;
  const presets = g.presets && g.presets.length ? g.presets : GH_PRESET_FALLBACK.map(p => ({ ...p, active: (g.preset || 'sun') === p.key }));
  const active = presets.find(p => p.active) || presets[0];
  const nx = g.nextLevel;
  let upLabel = '🏆 최고 단계';
  if (nx) upLabel = `⬆️ Lv.${nx.level} 증축 🪙${nx.cost.coins} 🪵${nx.cost.wood} 🪨${nx.cost.stone}`;
  const xp = Number(g.xp) || 0;
  const xpNext = Number(g.xpNext) || 0;
  const readyCount = (g.plots || []).filter(pl => pl && pl.crop && pl.ready).length;
  const xpPct = xpNext > 0 ? Math.max(0, Math.min(100, Math.round(xp / xpNext * 100))) : 100;
  const xpHtml = xpNext > 0
    ? `<div class="gh-xp" id="ghXp" title="온실에서 심기·물 주기·수확·교배·선물 제작을 하면 온실 경험치가 쌓이고, 가득 차면 저절로 진화해요!"><span class="gh-xp-lab">✨ 온실 XP</span><span class="gh-xp-bar"><i style="width:${xpPct}%"></i></span><b>${xp}/${xpNext}</b></div>`
    : `<div class="gh-xp max" id="ghXp" title="온실이 최고 단계에 도달했어요!"><span class="gh-xp-lab">✨ 온실 XP</span><b>최고 단계!</b></div>`;
  box.innerHTML = `
    <div class="gh-lv" id="ghLevelBadge" title="${escapeHtml(g.levelDesc || '')}">${g.levelBadge || '🌿'} <b>Lv.${lv}</b> ${escapeHtml(g.levelName || '새싹 온실')} · <span class="gh-slot-n">${slots}칸</span></div>
    ${xpHtml}
    <button type="button" class="btn small green gh-harvest-all${readyCount ? '' : ' hidden'}" id="ghHarvestAllBtn" title="다 자란 화분을 한 번에 수확해요">🌾 일괄 수확 <b>${readyCount}칸</b></button>
    <div class="gh-presets" id="ghPresets" role="group" aria-label="온실 환경 프리셋">
      ${presets.map(p => `<button type="button" class="gh-preset${p.active ? ' on' : ''}" data-preset="${p.key}" title="${escapeHtml(p.desc || '')}" aria-pressed="${p.active ? 'true' : 'false'}">${p.emoji} ${escapeHtml(p.name)}</button>`).join('')}
    </div>
    <button type="button" class="btn tiny green gh-up-btn${nx ? '' : ' max'}" id="ghUpgradeBtn" ${nx ? '' : 'disabled'}>${upLabel}</button>`;
  box.querySelectorAll('.gh-preset').forEach(b => {
    b.onclick = () => {
      if (b.classList.contains('on')) return;
      sfxPlay('click');
      send({ t: 'gh_preset', preset: b.dataset.preset });
    };
  });
  const hab = box.querySelector('#ghHarvestAllBtn');
  if (hab && readyCount) hab.onclick = () => { sfxPlay('harvest'); ghWalkThen(() => send({ t: 'crop_all' }), '일괄 수확할게요'); };
  const ub = box.querySelector('#ghUpgradeBtn');
  if (ub && nx) {
    ub.title = `${nx.badge || ''} Lv.${nx.level} ${nx.name} · 화분 ${nx.slots}칸` + (nx.affordable ? '' : ` · 부족: ${(nx.lacks || []).join(' ')}`);
    ub.classList.toggle('lack', !nx.affordable);
    ub.onclick = () => { sfxPlay('build'); ghWalkThen(() => send({ t: 'gh_upgrade' }), '증축할게요'); };
  }
  const cur = box.querySelector('.gh-preset.on');
  if (cur && active) cur.setAttribute('aria-pressed', 'true');
}

/* ① 화단 — 빈 화분을 누르면 바로 씨앗 고르기 화면이 열린다 */
function renderGhBeds(g) {
  const wrap = $('#ghPlots'), pick = $('#ghSeedPick');
  if (!wrap || !pick) return;
  renderGhEnv(g);
  const choosing = ghSeedPick >= 0;
  $('#ghPaneBeds')?.classList.toggle('choosing', choosing);
  wrap.classList.toggle('hidden', choosing);
  pick.classList.toggle('hidden', !choosing);
  if (choosing) { renderGhSeedPick(g); return; }
  const plots = g.plots || [];
  wrap.innerHTML = '';
  wrap.classList.toggle('four', plots.length >= 9);
  for (let i = 0; i < plots.length; i++) {
    const pl = plots[i];
    const card = document.createElement('div');
    const has = !!(pl && pl.crop);
    card.className = 'gh-plot' + (!has ? ' empty' : pl.ready ? ' ready' : ' growing') + (has && pl.rare ? ' rare' : '');
    card.dataset.plot = i;
    if (!has) {
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      card.innerHTML = `<div class="gh-emoji">🪴</div><b>빈 화분 ${i + 1}</b><small>탭해서 씨앗 심기</small><span class="btn small green gh-act">🌱 심기</span>`;
      card.onclick = () => { ghSeedPick = i; renderGreenhouse(); };
    } else {
      const pct = Math.round((pl.progress || 0) * 100);
      const bonus = (pl.waters || 0) >= (pl.maxWaters || 2);
      const emojiHtml = pl.sprite ? `<img class="gh-spr" src="/assets/${pl.sprite}.png" alt="${escapeHtml(pl.name)}">` : pl.emoji;
      const yld = pl.yield || 1;
      card.innerHTML = `<div class="gh-emoji">${emojiHtml}</div><b>${escapeHtml(pl.name)}</b>
        <span class="mini-bar"><i style="width:${pct}%"></i></span>
        <small class="gh-stat">${pl.ready ? '다 자랐어요!' : `${Math.max(1, Math.ceil(pl.leftMs / 1000))}초`} · <span class="gh-water">💧${pl.waters}/${pl.maxWaters}</span>${bonus ? ' · ×2' : ''}${pl.presetBonus ? ' · ✨+1' : ''}</small>`;
      if (pl.ready) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn small green gh-act'; b.textContent = `🌾 수확${yld > 1 ? ' ×' + yld : ''}`;
        b.onclick = (ev) => { ev.stopPropagation(); ghWalkThen(() => send({ t: 'crop', plot: i }), '수확할게요'); };
        card.appendChild(b);
      } else {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn small gh-act'; b.textContent = '💧 물 주기';
        b.disabled = pl.waters >= pl.maxWaters;
        b.onclick = (ev) => { ev.stopPropagation(); if (!b.disabled) { sfxPlay('water'); ghWalkThen(() => send({ t: 'tend', plot: i }), '물을 줄게요'); } };
        card.appendChild(b);
        const cost = speedUpCostMs(pl.leftMs);
        const sb = document.createElement('button');
        sb.type = 'button'; sb.className = 'btn small gh-act speedup-btn'; sb.innerHTML = `⚡ 시간 단축 <span class="sp-cost">(🪙${cost})</span>`;
        sb.disabled = (S.me?.coins || 0) < cost;
        sb.onclick = (ev) => { ev.stopPropagation(); if (!sb.disabled) { sfxPlay('coin'); ghWalkThen(() => send({ t: 'speedup_crop', plot: i }), '시간을 단축할게요'); } };
        card.appendChild(sb);
      }
    }
    wrap.appendChild(card);
  }
}

function renderGhSeedPick(g) {
  const box = $('#ghSeedPick');
  if (!box) return;
  const me = S.me;
  const presetKey = g.preset || 'sun';
  box.innerHTML = `<div class="gsp-head"><b>🪴 화분 ${ghSeedPick + 1}에 심을 씨앗</b><button type="button" class="btn small ghost" id="ghSeedCancel">← 화단으로</button></div><div class="gsp-grid" id="ghSeedGrid"></div><div id="ghRarePick"></div>`;
  const grid = $('#ghSeedGrid');
  for (const c of CROP_LIST) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gsp-seed';
    const lackSeed = (me.mats?.seed || 0) < c.seed;
    const lackCoin = me.coins < c.coins;
    b.disabled = lackSeed || lackCoin;
    b.dataset.crop = c.key;
    const fit = c.preferred === presetKey ? ' · ✨+1' : '';
    b.innerHTML = `<span class="gsp-em">${c.emoji}</span><b>${c.name}</b><small>🌸${c.seed} · 🪙${c.coins}</small><small class="gsp-grow">⏱ ${c.grow}${fit}</small>${b.disabled ? `<i class="gsp-lack">${lackSeed ? '꽃씨 부족' : '코인 부족'}</i>` : ''}`;
    b.onclick = () => { const plot = ghSeedPick, crop = c.key; ghSeedPick = -1; renderGreenhouse(); ghWalkThen(() => send({ t: 'plant', plot, crop }), '씨앗을 심을게요'); };
    grid.appendChild(b);
  }
  /* 온실 전용 · 계절 초월 희귀 작물 (도감에 발견한 품종만 · 🌰 희귀 씨앗 1개 + 코인) */
  const rareWrap = $('#ghRarePick');
  const rareOpts = (g.rareOptions || []).filter(r => r.discovered);
  if (rareWrap && rareOpts.length) {
    rareWrap.innerHTML = `<div class="gsp-rare-head"><b>🌿 온실 전용 · 계절 초월 희귀 작물</b><small>🌰 희귀 씨앗 ${g.rareSeeds || 0}개 · 야외 밭에서는 자라지 않아요</small></div><div class="gsp-rare-row" id="ghRareGrid"></div>`;
    const rg = $('#ghRareGrid');
    for (const r of rareOpts) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gsp-seed rare r-' + r.rarity;
      const lackSeed = (g.rareSeeds || 0) < r.needRareSeed;
      const lackCoin = me.coins < r.coins;
      b.disabled = lackSeed || lackCoin;
      b.dataset.crop = r.key;
      const fit = r.preferred === presetKey ? ' · ✨+1' : '';
      b.innerHTML = `<img class="gsp-spr" src="/assets/${r.sprite}.png" alt="${escapeHtml(r.name)}"><b>${escapeHtml(r.name)}</b><small>🌰${r.needRareSeed} · 🪙${r.coins}</small><small class="gsp-grow">⏱ ${escapeHtml(r.growLabel || `${Math.round((r.growMs || 0) / 60000)}분`)} · 작물 보유 ×${r.owned}${fit}</small>${b.disabled ? `<i class="gsp-lack">${lackSeed ? '희귀 씨앗 부족' : '코인 부족'}</i>` : ''}`;
      b.onclick = () => { const plot = ghSeedPick, crop = r.key; ghSeedPick = -1; renderGreenhouse(); ghWalkThen(() => send({ t: 'plant', plot, crop }), '씨앗을 심을게요'); };
      rg.appendChild(b);
    }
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
    <div class="gh-breed-foot">
      <span class="gh-breed-msg" id="ghBreedMsg"></span>
      <button type="button" class="btn green gh-breed-btn" id="ghBreedBtn" ${enough ? '' : 'disabled'}>✨ 교배 시작</button>
    </div>
    <div class="gh-pick">
      <div class="gh-pick-lab">재료 고르기 <b>→ ${ghActiveSlot === 'a' ? '재료 A' : '재료 B'}에 넣기</b></div>
      <div class="gh-pick-row" id="ghPickRow"></div>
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
    /* 어울리는 온실 프리셋(+10%) + 지금 날씨·시간대 분위기(+10%) — 도감에 적힌 조건을 그대로 적용한다 */
    const en = envEffective();
    const presetHit = (breed.preferredPreset && g.preset === breed.preferredPreset);
    const auraHit = !!(breed.aura && ((breed.aura.weather && breed.aura.weather === en.weather) || (breed.aura.phase && breed.aura.phase === en.phase)));
    const pBonus = presetHit ? 10 : 0, aBonus = auraHit ? 10 : 0;
    const chance = g.firstBreed ? 100 : Math.min(100, (breed.chance || 0) + pBonus + aBonus);
    const bonusTxt = [presetHit ? `${breed.preferredEmoji} +10%` : '', auraHit ? `${breed.auraLabel} +10%` : ''].filter(Boolean).join(' · ');
    pv.className = 'gh-preview known r-' + breed.rarity;
    pv.innerHTML = `<span class="gp-lab">예상 결과</span>
      <img class="gp-sprite" src="/assets/${breed.sprite}.png" alt="${escapeHtml(breed.name)}">
      <b class="gp-name">${escapeHtml(breed.name)} <i class="gh-rar r-${breed.rarity}">${breed.rarity}</i></b>
      <span class="gp-chance">성공 확률 <b>${chance}%</b>${g.firstBreed ? ' <i>첫 교배 보장!</i>' : (bonusTxt ? ` <i>${escapeHtml(bonusTxt)}</i>` : '')}</span>
      <span class="gp-cond" title="어울리는 조건이 맞으면 교배 확률이 올라가요"><i class="${presetHit ? 'hit' : ''}">${breed.preferredEmoji} ${escapeHtml(breed.preferredName || '')}${presetHit ? ' ✓' : ''}</i><i class="${auraHit ? 'hit' : ''}">${escapeHtml(breed.auraLabel || '')}${auraHit ? ' ✓' : ''}</i></span>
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
      ? `🎉 <b>${escapeHtml(ghBreedResult.name)}</b> 교배 성공!${ghBreedResult.isNew ? ' 🆕 도감 등록!' : ''}${ghBreedResult.bonusText ? ` <small class="gh-bonus">(${escapeHtml(ghBreedResult.bonusText)})</small>` : ''}`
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
    sfxPlay('breed');
    const en = envEffective();
    const a = ghSlots.a, bKey = ghSlots.b;
    btn.disabled = true;
    btn.textContent = '✨ 교배 중…';
    const started = ghWalkThen(() => send({ t: 'breed', a, b: bKey, weather: en.weather, phase: en.phase }), '교배할게요');
    if (!started) { btn.disabled = false; btn.textContent = '✨ 교배 시작'; }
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
    b.onclick = () => { if (r.canCraft) { sfxPlay('claim'); ghWalkThen(() => send({ t: 'craft', id: r.id }), '선물을 만들게요'); } };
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
      : `💡 힌트: <b>${escapeHtml(sel.hint)}</b> 조합 · 기본 확률 ${sel.chance}%<br><span class="gh-cond-hint">조건: ${escapeHtml(sel.conditionHint || '')}</span> <button type="button" class="btn tiny ghost gh-go-breed" id="ghGoBreed">🧬 이 조합 교배해 보기</button>`;
    const gb = $('#ghGoBreed');
    if (gb) gb.onclick = () => {
      ghSlots = { a: sel.recipe[0], b: sel.recipe[1] };
      ghActiveSlot = 'a'; ghBreedResult = null;
      setGhTab('breed');
    };
  }
}

/* ---------- 💌 도감 · 추억의 편지 (최고 호감도 +200 수집품) ---------- */
function renderGhLetters(g) {
  const pane = $('#ghPaneLetters');
  if (!pane) return;
  const L = S.me?.letters || { total: 16, count: 0, items: [] };
  const items = L.items || [];
  if (!ghLetterOpen) ghLetterOpen = (items.find(i => i.acquired) || {}).templateId || null;
  const opened = items.find(i => i.templateId === ghLetterOpen) || null;
  pane.innerHTML = `
    <div class="gh-letters-wrap">
      <section class="gh-lcol">
        <div class="gh-col-title">📖 도감 · 💌 추억의 편지 <b class="gh-progress" id="ghLetterProgress">${L.count || 0} / ${L.total || 16} 수집</b></div>
        <div class="gh-letter-grid" id="ghLetterGrid"></div>
        <div class="gh-letter-hint" id="ghLetterHint">최고 호감도 <b>+200</b>을 달성하면 주민 한 명당 편지 1통 · 도착하면 📬 우편함으로 알려요</div>
      </section>
      <section class="gh-lview" id="ghLetterView"></section>
    </div>`;
  const grid = $('#ghLetterGrid');
  for (const it of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `gh-letter-card ${it.acquired ? 'got' : 'locked'}${ghLetterOpen === it.templateId ? ' sel' : ''}`;
    b.dataset.template = it.templateId;
    b.title = it.acquired ? `${it.name}의 편지 — ${it.title}` : '아직 받지 못한 편지 (최고 호감도 +200)';
    b.innerHTML = it.acquired
      ? `<img src="/assets/${escapeHtml(it.sprite)}.png" alt="${escapeHtml(it.name)}"><b>${escapeHtml(it.name)}</b><small>${escapeHtml((it.date || '').slice(5))}</small>`
      : `<span class="hl-lock">✉️</span><b>???</b><small>+200</small>`;
    b.onclick = () => {
      ghLetterOpen = it.templateId;
      renderGhLetters(S.me.garden);
    };
    grid.appendChild(b);
  }
  const view = $('#ghLetterView');
  if (!view) return;
  if (opened && opened.acquired) {
    view.innerHTML = `
      <article class="letter-card" data-template="${opened.templateId}">
        <div class="letter-photo">
          <span class="lp-tape" aria-hidden="true"></span>
          <img id="letterPhoto" src="/assets/${escapeHtml(opened.sprite)}.png" alt="${escapeHtml(opened.name)}">
          <span class="lp-name">${escapeHtml(opened.name)}</span>
        </div>
        <div class="letter-paper">
          <div class="letter-top"><b class="letter-title">${escapeHtml(opened.title)}</b><span class="letter-date">${escapeHtml(opened.date || '')}</span></div>
          <p class="letter-body">${escapeHtml(opened.body || '').replace(/\n/g, '<br>')}</p>
          <div class="letter-sign">— ${escapeHtml(opened.name)} <small>(${escapeHtml(opened.species)} · ${escapeHtml(opened.role)})</small></div>
        </div>
      </article>`;
  } else if (opened) {
    view.innerHTML = `
      <div class="letter-locked">
        <div class="ll-stamp">✉️</div>
        <b>아직 받지 못한 편지예요</b>
        <p>이 주민과의 호감도를 <b>+200</b>까지 채우면 캐릭터 사진이 들어간 편지가 도착해요.</p>
        <small>지금까지 모은 편지 ${L.count || 0} / ${L.total || 16}</small>
      </div>`;
  } else {
    view.innerHTML = `
      <div class="letter-locked empty">
        <div class="ll-stamp">💌</div>
        <b>아직 모은 편지가 없어요</b>
        <p>주민과 대화하고 선물을 주며 호감도를 <b>+200</b>까지 올려 보세요. 최고 호감도에 닿는 순간 편지가 📬 우편함에 도착해요!</p>
        <small>🌰 희귀 씨앗으로 온실에서 희귀 작물을 키우면 최애 선물을 만들기 쉬워요</small>
      </div>`;
  }
}

/* ---------- 📋 오늘의 마을 의뢰판 ---------- */
function openRequests() {
  if (!S.me) return;
  renderRequests();
  openModal('#mRequests');
  send({ t: 'requests' });
}
function renderRequests() {
  const me = S.me;
  const box = $('#reqList');
  if (!box || !me) return;
  const R = me.requests || { date: '', total: 3, completed: 0, claimed: 0, items: [] };
  const items = R.items || [];
  const sum = $('#reqSummary');
  if (sum) {
    sum.innerHTML = `<span class="req-chip">📅 <b>${escapeHtml(R.date || '')}</b></span>
      <span class="req-chip">✅ 완료 <b>${R.completed || 0}</b> / ${R.total || items.length}</span>
      <span class="req-chip">🌰 희귀 씨앗 <b>${me.rareSeeds || 0}</b></span>
      <span class="req-chip">🪙 <b>${me.coins || 0}</b></span>`;
  }
  box.innerHTML = '';
  for (const it of items) {
    const card = document.createElement('div');
    card.className = 'req-card-item' + (it.claimed ? ' done' : it.delivered ? ' ready' : it.canDeliver ? ' can' : '');
    card.dataset.req = it.id;
    const reqSprite = it.requester?.sprite;
    const itemIcon = it.itemSprite ? `<img class="req-item-ic" src="/assets/${it.itemSprite}.png" alt="">` : `<span class="req-item-em">${it.itemEmoji}</span>`;
    card.innerHTML = `
      <div class="req-top">
        <img class="req-face" src="/assets/${escapeHtml(reqSprite || 'ui_townhall')}.png" alt="">
        <div class="req-who"><b>${it.requester?.emoji || '📋'} ${escapeHtml(it.requester?.name || '')}</b><small>${it.kind === 'npc' ? escapeHtml(it.requester?.role || '주민') + ' · 주민 부탁' : it.kind === 'shop' ? '상점 주문' : '마을회관 의뢰'}</small></div>
      </div>
      <div class="req-need">${itemIcon}<div><b>${escapeHtml(it.itemName)} <span class="req-cnt">×${it.need}</span></b><small>보유 ${it.have} / ${it.need}${it.itemKind === 'gift' ? ' · 온실 선물 제작' : it.itemKind === 'rare' ? ' · 교배·온실 재배' : ' · 온실·밭'}</small></div></div>
      <div class="req-reward"><span class="req-rw-lab">보상</span>${escapeHtml(it.rewardText || '')}</div>`;
    let btn;
    if (it.claimed) {
      const done = document.createElement('span');
      done.className = 'req-done';
      done.textContent = '✅ 완료';
      card.appendChild(done);
    } else if (it.delivered) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn small green req-claim'; btn.dataset.req = it.id;
      btn.textContent = '🎁 보상 받기';
      btn.onclick = () => { sfxPlay('claim'); send({ t: 'request_claim', id: it.id }); };
      card.appendChild(btn);
    } else {
      btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn small green req-deliver'; btn.dataset.req = it.id;
      btn.textContent = it.canDeliver ? '📦 납품하기' : `${it.itemEmoji} ${it.need - (it.have || 0)}개 더 필요`;
      btn.disabled = !it.canDeliver;
      btn.onclick = () => { if (!btn.disabled) send({ t: 'request_deliver', id: it.id }); };
      card.appendChild(btn);
    }
    box.appendChild(card);
  }
  const foot = $('#reqFoot');
  if (foot) foot.textContent = `오늘 ${R.completed || 0}/${R.total || 3}건 완료 · 매일 자정에 새 의뢰가 걸려요 · 희귀 씨앗 🌰 은 온실 희귀 작물 심기에 쓰여요`;
  const sub = $('#reqSub');
  if (sub) sub.textContent = `매일 3건 · 주민·상점·마을회관이 원하는 작물·꽃·선물을 납품하세요`;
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
/* ⚙️ 설정 좌측 탭 레일 — 상점과 같은 방식 (프로필·친구·테마·날씨·소리·쿠폰·기타) */
let settingsTab = 'profile';
function setSettingsTab(name) {
  settingsTab = name || 'profile';
  $$('#setTabs .tab').forEach(t => {
    const on = t.dataset.stab === settingsTab;
    t.classList.toggle('on', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  $$('#mSettings .set-pane').forEach(p => p.classList.toggle('hidden', p.dataset.pane !== settingsTab));
}
function openShopModal(tab) {
  shopTab = tab || 'gem';
  $$('#shopTabs .tab').forEach(x => x.classList.toggle('on', x.dataset.tab === shopTab));
  renderShop(shopTab);
  openModal('#mShop');
}
function shopSyncCur(me) {
  // 상점 머리글 보유 재화 — 모달을 열 때마다 최신 값으로
  if (!me) return;
  if ($('#shopCurGem')) $('#shopCurGem').textContent = me.gems || 0;
  if ($('#shopCurCoin')) $('#shopCurCoin').textContent = me.coins || 0;
  const m = me.mats || {};
  if ($('#shopCurWood')) $('#shopCurWood').textContent = m.wood || 0;
  if ($('#shopCurSeed')) $('#shopCurSeed').textContent = m.seed || 0;
  if ($('#shopCurStone')) $('#shopCurStone').textContent = m.stone || 0;
}
function renderShop(tab) {
  const body = $('#shopBody');
  const me = S.me;
  if (!me) return;
  shopSyncCur(me);
  $$('#shopTabs .tab').forEach(x => {
    const on = x.dataset.tab === tab;
    x.classList.toggle('on', on);
    x.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  body.innerHTML = '';
  if (tab === 'gem') {
    body.innerHTML = `<div class="cmp-line">1차 재화는 실제 과금 전용이에요 · 지금은 <b class="demo">테스트 결제</b>로만 충전돼요.</div><div class="shop-grid cmp-grid" id="gemGrid"></div>`;
    const grid = $('#gemGrid');
    for (const pack of [{ id: 'g100', gems: 100, price: 1200 }, { id: 'g300', gems: 330, price: 3300 }, { id: 'g1000', gems: 1150, price: 9900 }]) {
      const d = document.createElement('div');
      d.className = 'shop-item';
      d.innerHTML = `<img class="item-art" src="/assets/ui_gem.png" alt=""><div class="n">✦ 별빛 ${pack.gems}</div><div class="p">₩${pack.price.toLocaleString('ko-KR')} <span class="demo">테스트</span></div>`;
      const b = document.createElement('button');
      b.className = 'btn small green';
      b.textContent = '충전하기';
      b.onclick = () => { send({ t: 'shop', action: 'gem', arg: pack.id }); renderShop('gem'); };
      d.appendChild(b);
      grid.appendChild(d);
    }
  } else if (tab === 'coin') {
    const spent = me.exchange?.spent || 0;
    body.innerHTML = `<div class="cmp-line">1✦ = 100🪙 · 보유 ✦${me.gems || 0} · 한도 없이 자유 교환 (오늘 교환 🪙${spent})</div>
      <div class="shop-grid cmp-grid" id="coinGrid"></div>`;
    const grid = $('#coinGrid');
    for (const n of [100, 200, 500]) {
      const d = document.createElement('div');
      d.className = 'shop-item';
      d.innerHTML = `<img class="item-art" src="/assets/ui_coin.png" alt=""><div class="n">🪙 코인 ${n}</div><div class="p">✦${Math.ceil(n / 100)} 소모</div>`;
      const b = document.createElement('button');
      b.className = 'btn small';
      b.textContent = '교환';
      b.disabled = (me.gems || 0) < Math.ceil(n / 100);
      b.onclick = () => { send({ t: 'shop', action: 'coin', arg: n }); setTimeout(() => renderShop('coin'), 300); };
      d.appendChild(b);
      grid.appendChild(d);
    }
  } else if (tab === 'mat') {
    body.innerHTML = `<div class="cmp-line">온실 코인 60🪙 = 자재 30개</div><div class="shop-grid cmp-grid" id="matGrid"></div>`;
    const grid = $('#matGrid');
    for (const [k, info] of Object.entries({ wood: ['🪵', '목재'], seed: ['🌸', '꽃씨'], stone: ['🪨', '돌'] })) {
      const d = document.createElement('div');
      d.className = 'shop-item';
      d.innerHTML = `<img class="item-art" src="/assets/ui_${k === 'wood' ? 'wood' : k === 'seed' ? 'seed' : 'stone'}.png" alt=""><div class="n">${info[0]} ${info[1]} 30</div><div class="p">🪙60 · 보유 ${me.mats[k] || 0}</div>`;
      const b = document.createElement('button');
      b.className = 'btn small';
      b.textContent = '구매';
      b.onclick = () => { send({ t: 'shop', action: 'mat', arg: k }); setTimeout(() => renderShop('mat'), 300); };
      d.appendChild(b);
      grid.appendChild(d);
    }
    // 🌰 희귀 씨앗 — 교배소에서 희귀 작물을 1종 이상 오픈(발견)했을 때만 구매 가능
    const gg = me.garden || {};
    const discovered = gg.discovered || [];
    const unlocked = discovered.length > 0;
    const openedNames = (gg.rareOptions || []).filter(r => r.discovered).map(r => `${r.emoji}${r.name}`).join(', ');
    const rsCost = 120;
    const rd = document.createElement('div');
    rd.className = 'shop-item seed-item' + (unlocked ? '' : ' locked');
    rd.id = 'rareSeedShopCard';
    rd.innerHTML = `<div class="n">🌰 희귀 씨앗 (오픈된 품종용)</div><div class="p">🪙${rsCost} · 보유 🌰${me.rareSeeds || 0}</div><small class="muted">${unlocked ? `오픈한 희귀 품종: ${escapeHtml(openedNames)} · 온실 화단에서만 자라요` : '🔒 교배소에서 희귀 작물을 먼저 오픈해 주세요'}</small>`;
    const rb = document.createElement('button');
    rb.className = 'btn small green';
    rb.id = 'rareSeedBuyBtn';
    rb.textContent = unlocked ? '🌰 희귀 씨앗 사기' : '🔒 잠김 — 교배소 먼저';
    rb.disabled = !unlocked || (me.coins || 0) < rsCost;
    rb.onclick = () => { send({ t: 'shop', action: 'rare_seed' }); setTimeout(() => { if (shopTab === 'mat') renderShop('mat'); }, 300); };
    rd.appendChild(rb);
    grid.appendChild(rd);
  } else if (tab === 'buyback') {
    const b = me.shopBuyback;
    if (!b) { body.innerHTML = '<p class="muted">오늘의 매입 상품을 불러오는 중이에요…</p>'; return; }
    const remain = Math.max(0, (b.resetsAt || 0) - serverNow());
    const hh = Math.floor(remain / 3600000), mm = Math.floor((remain % 3600000) / 60000);
    body.innerHTML = `<div class="shop-buyback-head"><b>🛒 오늘의 매입 상품 <span class="buyback-only">1종 한정</span></b><small class="muted">매일 자정에 다른 품목으로 바뀌어요 · 남은 시간 ${hh}시간 ${mm}분</small></div>
      <div class="shop-buyback-card" id="shopBuybackCard">
        <div class="sbb-emoji">${escapeHtml(b.emoji || '🌿')}</div>
        <div class="sbb-main">
          <b class="sbb-name">${escapeHtml(b.name)}${b.rare ? ' <span class="sbb-rare">✨ 희귀 품종</span>' : ''}</b>
          <div class="sbb-price-row"><span>기본 매입가 <b>🪙${b.basePrice}</b></span><span class="sbb-bonus">🏅 Lv.${b.level} 보너스 <b>+${b.bonusPct}%</b> (🪙+${b.bonusCoins})</span></div>
          <div class="sbb-total">오늘의 매입가 <b>🪙${b.price}</b> · 보유 <b>${b.owned}개</b></div>
          <small class="muted">다른 작물은 오늘 상점에서 매입하지 않아요. 오늘 판매 ${b.soldToday || 0}회</small>
        </div>
        <button class="btn small green" id="shopBuybackSell" ${b.owned < 1 ? 'disabled' : ''}>🪙 ${b.price}에 팔기</button>
      </div>`;
    const sb = $('#shopBuybackSell');
    if (sb) sb.onclick = () => { send({ t: 'shop', action: 'buyback_sell' }); setTimeout(() => { if (shopTab === 'buyback') renderShop('buyback'); }, 350); };
  } else if (tab === 'gift') {
    body.innerHTML = `<div class="cmp-line">주민에게 선물해 호감도를 올려 보세요! 좋아하는 선물이면 호감도가 크게 올라요.</div><div class="shop-grid cmp-grid" id="giftGrid"></div>`;
    const grid = $('#giftGrid');
    for (const g of GIFT_LIST) {
      const owned = (me.gifts && me.gifts[g.id]) || 0;
      const d = document.createElement('div');
      d.className = 'shop-item gift-item';
      d.innerHTML = `<span class="gift-emoji">${g.emoji}</span><div class="n">${escapeHtml(g.name)}</div><div class="p">🪙${g.price} · 보유 ${owned}</div>`;
      const b = document.createElement('button');
      b.className = 'btn small green';
      b.textContent = '구매';
      b.onclick = () => { send({ t: 'shop', action: 'gift', arg: g.id }); setTimeout(() => { if (shopTab === 'gift') renderShop('gift'); }, 300); };
      d.appendChild(b);
      grid.appendChild(d);
    }
  } else if (tab === 'fish') {
    const fm = S.meta?.fishing;
    if (!fm) { body.innerHTML = '<p class="muted">낚시 정보를 불러오는 중이에요…</p>'; loadFeatureMeta().then(() => { if (shopTab === 'fish') renderShop('fish'); }); return; }
    const rod = me.fishing?.rod || 0;
    const cur = rod > 0 ? fm.rodLevels[rod - 1] : null;
    const cost = rod === 0 ? { action: 'buy', ...fm.rodCost.buy } : rod === 1 ? { action: 'up2', ...fm.rodCost.up2 } : rod === 2 ? { action: 'up3', ...fm.rodCost.up3 } : null;
    const costTxt = cost ? `${cost.coins ? `🪙${cost.coins}` : ''}${cost.wood ? ` 🪵${cost.wood}` : ''}${cost.stone ? ` 🪨${cost.stone}` : ''}` : '';
    const caughtN = me.fishing?.speciesCount || 0;
    const bagN = Object.values(me.fishing?.bag || {}).reduce((a, b) => a + (b.count || 0), 0);
    body.innerHTML = `<div class="rod-card">
        <div class="rod-ico">${cur ? cur.emoji : '🎣'}</div>
        <div class="rod-info">
          <b>${cur ? `Lv.${cur.level} ${escapeHtml(cur.name)}` : '낚싯대 없음'}</b>
          <small class="rod-effect">${cur ? `🎯 초록 구간 ${Math.round(cur.zoneHalf * 200)}% · 🍀 희귀 확률 ×${cur.luck}` : '물가에서 찌를 던지려면 낚싯대가 필요해요 · 한 번 구매하면 평생 사용'}</small>
          <small class="rod-stat">🐟 도감 ${caughtN} / ${fm.total}종 · 🪣 보관함 ${bagN}마리</small>
        </div>
        ${cost ? `<button class="btn small green" id="rodBuyBtn" type="button">${cost.action === 'buy' ? '🛒 낚싯대 구매' : `⬆ Lv.${rod + 1} 강화`} <small>(${costTxt})</small></button>` : `<span class="rod-max">✨ 최고 단계!</span>`}
      </div>
      <div class="rod-levels">${fm.rodLevels.map(l => `<span class="rod-lv ${rod >= l.level ? 'on' : ''}">${l.emoji} Lv.${l.level} ${escapeHtml(l.name)}</span>`).join('')}</div>
      <p class="muted">🎣 물가에 바짝 다가가 물 타일을 탭하면 찌를 던져요. 타이밍 바의 초록 칸에 마커가 왔을 때 “찌 멈추기”! 낚은 물고기는 판매하거나, 좋아하는 주민에게 선물해 호감도를 올려요.</p>
      <button class="btn tiny" id="shopFishLogBtn" type="button">📖 낚시 일지 열기</button>`;
    const rb = $('#rodBuyBtn');
    if (rb) rb.onclick = () => { send({ t: 'rod', action: cost.action }); setTimeout(() => { if (shopTab === 'fish') renderShop('fish'); }, 350); };
    const lb = $('#shopFishLogBtn');
    if (lb) lb.onclick = () => { closeModal('#mShop'); openNature('fish'); };
  } else if (tab === 'pet') {
    const list = me.pets?.pets || [];
    if (!list.length) { body.innerHTML = '<p class="muted">펫 정보를 불러오는 중이에요…</p>'; loadFeatureMeta().then(() => { if (shopTab === 'pet') renderShop('pet'); }); return; }
    const ownedN = list.filter(p => p.owned).length;
    body.innerHTML = `<div class="cmp-line">🐾 펫 3종 — 입양한 펫은 마을을 걸을 때 뒤따라오고, 여기서 바로 <b>데리고 다니기 / 쉬게 하기</b>를 바꿀 수 있어요. (보유 ${ownedN}/${list.length} · 🪙${me.coins})</div>
      <div class="pet-shop-grid" id="petShopGrid"></div>`;
    const grid = $('#petShopGrid');
    for (const p of list) {
      const d = document.createElement('div');
      d.className = 'pet-shop-card' + (p.equipped ? ' on' : '');
      d.dataset.pet = p.id;
      const badge = p.equipped ? '<span class="pet-badge on">🐾 함께 걷는 중</span>' : p.owned ? '<span class="pet-badge">보유 중</span>' : '<span class="pet-badge">미보유</span>';
      d.innerHTML = `${badge}<img class="pet-art" src="/assets/${escapeHtml(p.sprite)}.png" alt="${escapeHtml(p.name)}"><b>${p.emoji} ${escapeHtml(p.name)}</b><small class="pet-effect">🐾 걸어 다니면 뒤따라와요</small>${p.owned ? `<small class="pet-state">${p.equipped ? '지금 함께 걷는 중' : '입양 완료 · 쉬는 중'}</small>` : ''}`;
      const b = document.createElement('button');
      b.type = 'button';
      if (!p.owned) {
        b.className = 'btn small green';
        b.textContent = `🛒 입양하기 🪙${p.price}`;
        b.disabled = (me.coins || 0) < p.price;
        b.dataset.petAct = 'buy';
        b.onclick = () => { send({ t: 'pet_buy', pet: p.id }); sfxPlay('coin'); };
      } else if (p.equipped) {
        b.className = 'btn small ghost';
        b.textContent = '💤 쉬게 하기';
        b.dataset.petAct = 'unequip';
        b.onclick = () => { send({ t: 'pet_equip', pet: null }); sfxPlay('click'); };
      } else {
        b.className = 'btn small green';
        b.textContent = '🐾 데리고 다니기';
        b.dataset.petAct = 'equip';
        b.onclick = () => { send({ t: 'pet_equip', pet: p.id }); sfxPlay('click'); };
      }
      d.appendChild(b);
      grid.appendChild(d);
    }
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
    tickCoopUi();
    flushPendingAsk();
    maybeRefreshCreatures(false);
    if (typeof syncFestivalUi === 'function') syncFestivalUi();
    if ($('#mGreenhouse')?.classList.contains('open') && ghSeedPick < 0) renderGreenhouse();
    /* 화단 탭에서 자라는 작물이 있으면 1.5초마다 최신 온실 상태를 받아옴 — 다 자라면 바로 [수확]·[🌾 일괄 수확] 버튼이 바뀐다 */
    const ghOpen = $('#mGreenhouse')?.classList.contains('open');
    const gPlots = S.me?.garden?.plots || [];
    if (ghOpen && ghTab === 'beds' && ghSeedPick < 0 && gPlots.some(p => p && p.crop && !p.ready)) {
      const n = serverNow();
      if (!startUiLoop._ghAsk || n - startUiLoop._ghAsk >= 1500) { startUiLoop._ghAsk = n; send({ t: 'garden' }); }
    }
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
const lobbyProfile = { nick: '', room: '' };

function saveLobbyProfile() {
  try {
    const p = loadProfile() || {};
    localStorage.setItem(STORAGE.profile, JSON.stringify({
      ...p,
      nick: lobbyProfile.nick,
      style: lobbyStyle,
      job: lobbyJob,
      avatar: { ...lobbyAvatar },
      room: lobbyProfile.room || ''
    }));
  } catch (e) { /* ignore */ }
}

function syncLobbyRareUi(celebrate) {
  const rare = isRareStyle(lobbyStyle);
  const prev = $('#lobbyAvatarPreview');
  const badge = $('#lobbyRareBadge');
  const chip = $('#lobbyJobChip');
  if (prev) prev.classList.toggle('rare', rare);
  if (chip) chip.classList.toggle('rare', rare);
  if (badge) {
    badge.classList.toggle('hidden', !rare);
    const nm = $('#lobbyRareName');
    if (nm) nm.textContent = rare ? `${STYLE_GLYPH[lobbyStyle]} ${RARE_STYLE_LABEL[lobbyStyle]}` : '';
    if (rare && celebrate) {
      badge.classList.remove('pop'); void badge.offsetWidth; badge.classList.add('pop');
      if (prev) { prev.classList.remove('flash'); void prev.offsetWidth; prev.classList.add('flash'); }
    } else if (!rare) {
      badge.classList.remove('pop');
      if (prev) prev.classList.remove('flash');
    }
  }
}

function setLobbyStyle(style, save) {
  lobbyStyle = STYLE_GLYPH[style] ? style : 'gardener';
  $$('#styleGrid .style-card').forEach(x => x.classList.toggle('on', x.dataset.style === lobbyStyle));
  syncLobbyRareUi(false);
  syncLobbyJobBuff();
  drawCharInto($('#joinPreview'), lobbyStyle, lobbyAvatar);
  if (save) saveLobbyProfile();
}

/* 직업 패시브 1줄 설명 (+ 히든 레어 외형이면 레어 전용 버프 1줄) */
function syncLobbyJobBuff() {
  const el = $('#lobbyJobBuff');
  if (!el) return;
  const J = window.PorongJobBuffs;
  el.innerHTML = J ? J.linesHtml(lobbyJob, lobbyStyle) : '';
  el.classList.toggle('has-rare', !!(J && J.isRare(lobbyStyle)));
}

function setLobbyJob(job, save) {
  lobbyJob = JOBS.includes(job) ? job : JOBS[0];
  const el = $('#lobbyJob');
  if (el) el.textContent = lobbyJob;
  syncLobbyJobBuff();
  if (save) saveLobbyProfile();
}

/** 🎲 한 번에 캐릭터·피부·옷·직업을 새로 뽑는다
 *  기본 95%는 평소 7종 외형, 5% 확률(Math.random() < 0.05)로 숨겨진 레어 3종 중 하나가 등장한다.
 *  검수용: window.__PORONG_FORCE_RARE = true | 'starlight_knight' | 'moon_fairy' | 'golden_dragon' */
function rollLobbyCharacter(save) {
  const styles = Object.keys(STYLE_LABEL);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const force = window.__PORONG_FORCE_RARE;
  const forcedRare = typeof force === 'string' && isRareStyle(force) ? force : null;
  const rareHit = !!forcedRare || force === true || Math.random() < 0.05;
  let rareStyle = null;
  if (rareHit) {
    const pool = RARE_STYLE_ORDER.filter(s => s !== lobbyStyle);
    rareStyle = forcedRare || pick(pool.length ? pool : RARE_STYLE_ORDER);
  }
  lobbyStyle = rareStyle || pick(styles);
  lobbyAvatar.skin = Math.floor(Math.random() * SKINS.length);
  lobbyAvatar.outfit = Math.floor(Math.random() * OUTFITS.length);
  lobbyJob = pick(JOBS);
  $$('#styleGrid .style-card').forEach(x => x.classList.toggle('on', x.dataset.style === lobbyStyle));
  $$('#skinOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.skin));
  $$('#outfitOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.outfit));
  const j = $('#lobbyJob'); if (j) j.textContent = lobbyJob;
  syncLobbyRareUi(!!rareStyle);
  syncLobbyJobBuff();
  drawCharInto($('#joinPreview'), lobbyStyle, lobbyAvatar);
  if (save) saveLobbyProfile();
}

function prefillLobbyFromProfile() {
  const p = loadProfile() || null;
  if (!p) return;
  $('#nickInput').value = p.nick || '';
  lobbyProfile.nick = $('#nickInput').value;
  lobbyProfile.room = ($('#roomCode').value || '').trim().toUpperCase();
  if (p.style && STYLE_GLYPH[p.style]) lobbyStyle = p.style;
  if (p.job && JOBS.includes(p.job)) lobbyJob = p.job;
  const jobEl = $('#lobbyJob'); if (jobEl) jobEl.textContent = lobbyJob;
  $$('#styleGrid .style-card').forEach(x => x.classList.toggle('on', x.dataset.style === lobbyStyle));
  if (p.avatar) Object.assign(lobbyAvatar, p.avatar);
  $$('#skinOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.skin));
  $$('#outfitOpts .sw').forEach(b => b.classList.toggle('on', Number(b.dataset.i) === lobbyAvatar.outfit));
  syncLobbyRareUi(false);
  syncLobbyJobBuff();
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
  $('#roomCode').addEventListener('input', () => { lobbyProfile.room = $('#roomCode').value.trim().toUpperCase(); saveLobbyProfile(); });

  $$('#styleGrid .style-card').forEach(b => {
    b.addEventListener('click', () => setLobbyStyle(b.dataset.style, true));
  });
  // 처음 열 때는 캐릭터·색·직업을 랜덤으로 뽑아 준다
  if (!loadProfile()?.job) rollLobbyCharacter(false);
  else { setLobbyJob(lobbyJob, false); syncLobbyRareUi(false); syncLobbyJobBuff(); drawCharInto($('#joinPreview'), lobbyStyle, lobbyAvatar); }

  $('#joinBtn').addEventListener('click', async () => {
    const payload = lobbyPayload();
    lobbyProfile.nick = payload.nick || '';
    lobbyProfile.room = payload.room || '';
    saveLobbyProfile();
    enterFullscreenLandscape(); // 첫 사용자 동작에서 전체화면 가로 전환 시도
    await join(payload);
  });
  const loginBtn = $('#accountLoginBtn');
  if (loginBtn) loginBtn.onclick = async () => {
    try {
      const out = await api('/api/account/login', { accountId: $('#accountId').value, password: $('#accountPw').value });
      enterFullscreenLandscape();
      await join({ room: out.room, token: out.token });
    } catch (e) {
      const err = $('#joinErr'); err.textContent = e.message; err.classList.add('on');
    }
  };
}

/* ---------- 게임 초기화 ---------- */
function initGame() {
  $('#gemChip').onclick = () => openShopModal('gem');
  const shopBtn0 = $('#btnShop');
  if (shopBtn0) shopBtn0.onclick = () => openShopModal('gem');   // 좌하단 도크(#v3Actions)에 생기기 전이면 v3_ui 가 바인딩한다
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
  $$('#todayLoop button').forEach(b => b.addEventListener('click', () => {
    const k = b.dataset.loop;
    if (k === 'mission') openMission();
    else if (k === 'requests') openRequests();
    else if (k === 'scout') { renderScoutModal(); openModal('#mScout'); }
    else if (k === 'visit') setPanel('people');
  }));
  $$('#visitPolicyGrid button').forEach(b => b.addEventListener('click', () => send({ t: 'visit_policy', policy: b.dataset.policy })));
  const regBtn = $('#accountRegisterBtn');
  if (regBtn) regBtn.onclick = async () => {
    try {
      const out = await api('/api/account/register', {
        accountId: $('#setAccountId').value, password: $('#setAccountPw').value,
        token: localStorage.getItem(STORAGE.token), room: localStorage.getItem(STORAGE.room)
      });
      if (S.me) S.me.accountId = out.accountId;
      syncVisitPolicyUi();
      toast(`🔐 계정 '${out.accountId}' 연결 완료! 다른 기기에서도 로그인할 수 있어요.`, 'good');
    } catch (e) { toast(e.message, 'bad'); }
  };
  const repBadgeEl = $('#repBadge');
  if (repBadgeEl) repBadgeEl.onclick = () => openReputation();

  canvas.addEventListener('pointerdown', onPointerDown, { passive: false });
  canvas.addEventListener('pointermove', onPointerMove, { passive: false });
  // 꾸미기 배치/이동 중에는 이름표·오버레이 위에서도 포인터 위치를 따라 고스트 미리보기를 갱신
  window.addEventListener('pointermove', (ev) => {
    if (!S.decorMode || !S.me) return;
    if (ev.target && ev.target.closest && ev.target.closest('.modal.open, .drawer.open, #leftActions, #topActions, #zoomCtl, #decorPill, #chatDock.open')) return;
    const w0 = clientToWorld(ev.clientX, ev.clientY);
    const ht0 = pickTile(w0.x, w0.y);
    if (ht0) S.decorMode.tile = { x: ht0.x, y: ht0.y };
  }, { passive: true });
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
  ['#ghReqBtn', '#thReqBtn', '#shopReqBtn'].forEach(sel => {
    const el = $(sel);
    if (el) el.onclick = () => openRequests();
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
      sfxPlay('click');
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
  $$('#setTabs .tab').forEach(t => {
    t.onclick = () => setSettingsTab(t.dataset.stab);
  });

  $$('#themeGrid .theme-card').forEach(b => {
    b.onclick = () => setTheme(b.dataset.theme, true);
  });
  $$('#uiThemeGrid .ui-theme-card').forEach(b => {
    b.onclick = () => setUiTheme(b.dataset.uiTheme, true);
  });
  $$('#artStyleGrid .art-style-card').forEach(b => {
    b.onclick = () => { if (b.dataset.artStyle !== S.artStyle) setArtStyle(b.dataset.artStyle, true); };
  });
  initCoopUi();
  initNewFeatureUi();
  initPhase9ExtraUi();
  $('#btnDecor').onclick = () => toggleDecorDrawer();
  $('#btnNature').onclick = () => { if ($('#mNature')?.classList.contains('open')) closeModal('#mNature'); else { closeAllPanels(); openNature(S.natureTab || 'fish'); } };

  document.addEventListener('pointerdown', e => {
    if (!S.panel) return;
    // 공사 도구를 든 채 지형을 탭해 블록을 고르는 중에는 공사 드로어를 유지한다
    if (S.panel === 'build' && S.tool && e.target === canvas) return;
    if (e.target.closest('.drawer, .popover, #btnBuild, #btnPeople, #btnChat, #btnEmote, #topActions, .modal')) return;
    closeAllPanels();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAllPanels(); });
}

function syncSettingsStyleSelect(style) {
  const sel = $('#setStyle');
  if (!sel) return;
  $$('#setStyle option[data-rare]').forEach(o => o.remove());
  if (isRareStyle(style)) {
    const o = document.createElement('option');
    o.value = style;
    o.disabled = true;
    o.dataset.rare = '1';
    o.textContent = `${STYLE_GLYPH[style]} ${RARE_STYLE_LABEL[style]} · 5% 히든 레어`;
    sel.appendChild(o);
  }
  sel.value = style;
}

function syncSettingsJobBuff(job, style) {
  const el = $('#setJobBuff');
  if (!el) return;
  const J = window.PorongJobBuffs;
  el.innerHTML = J ? J.linesHtml(job, style) : '';
  el.classList.toggle('has-rare', !!(J && J.isRare(style)));
  el.classList.toggle('hidden', !el.innerHTML);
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
  syncSettingsStyleSelect(me.style || 'gardener');
  syncSettingsJobBuff(me.job || JOBS[0], me.style || 'gardener');
  $('#setLang').value = me.lang;
  $('#setAuto').checked = !!me.autoTranslate;
  const cbConn = $('#setConnBar');
  if (cbConn) {
    cbConn.checked = !!S.showConnBar;
    cbConn.onchange = () => setConnBarVisible(cbConn.checked, true);
  }
  const preview = () => drawCharInto($('#setPreview'), $('#setStyle').value || me.style, cfg);
  buildSwatches($('#setSkinOpts'), 'skin', cfg, preview);
  buildSwatches($('#setOutfitOpts'), 'outfit', cfg, preview);
  preview();
  PREVIEW_HOOKS = [preview];
  // 🎟 쿠폰 — 상점에서 설정으로 옮겨 온 입력 (테스트 쿠폰: PORONG ✦50 · PORONGHOME 🪙200)
  const couponBtn = $('#couponBtn');
  if (couponBtn) couponBtn.onclick = () => {
    const v = ($('#couponInput')?.value || '').trim();
    if (!v) { toast('쿠폰 코드를 입력해 주세요.', ''); return; }
    send({ t: 'shop', action: 'coupon', arg: v });
  };
  const couponInput = $('#couponInput');
  if (couponInput) couponInput.onkeydown = (e) => { if (e.key === 'Enter' && couponBtn) couponBtn.click(); };
  renderPetWardrobe();
  $$('#themeGrid .theme-card').forEach(b => b.classList.toggle('on', b.dataset.theme === S.theme));
  $$('#uiThemeGrid .ui-theme-card').forEach(b => b.classList.toggle('on', b.dataset.uiTheme === S.uiTheme));
  $$('#artStyleGrid .art-style-card').forEach(b => b.classList.toggle('on', b.dataset.artStyle === S.artStyle));
  envSyncUi();
  audioUpdateUi();
  setSettingsTab(settingsTab);
  openModal('#mSettings');

  $('#setStyle').onchange = () => {
    if (!isRareStyle($('#setStyle').value)) $$('#setStyle option[data-rare]').forEach(o => o.remove());
    syncSettingsJobBuff(me.job || JOBS[0], $('#setStyle').value || me.style);
    preview();
  };
  $('#setSave').onclick = () => {
    const patch = {
      nick: $('#setNick').value.trim() || me.nick,
      style: $('#setStyle').value || me.style,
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
  const cap = $('#npcCap');
  if (cap) {
    const used = n.dailyGain || 0, lim = n.dailyCap || 20;
    cap.textContent = used >= lim
      ? `💬 오늘 대화 호감도 ${used}/${lim} · 오늘은 상한 도달! 선물은 상한 없이 계속 올라요`
      : `💬 오늘 대화 호감도 ${used}/${lim} · 선물은 상한 없이 계속 올라요`;
    cap.classList.toggle('full', used >= lim);
  }
  const lb = $('#npcLetterBtn');
  if (lb) {
    const can = a >= (n.letterAt || 200) || n.letterCollected;
    lb.classList.toggle('hidden', !can);
    lb.textContent = n.letterCollected ? '💌 추억의 편지 보기' : '💌 추억의 편지 받기';
    lb.onclick = () => { closeModal('#mNpc'); ghLetterOpen = n.templateId; openGreenhouse('letters'); };
  }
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
  S.npcModal = { npc: n, line: m.line, question: m.question, choices: m.choices || [], closed: !!m.closed, movedOut: !!m.movedOut, delta: m.delta || 0, capNotice: m.capNotice || null, capped: !!m.capped };
  renderNpcHeader(n);
  openModal('#mNpc');
  $('#npcLine').textContent = m.line || '';
  setNpcDelta(m.delta || 0);
  const capN = $('#npcNotice');
  if (capN) {
    capN.textContent = m.capNotice ? `💡 ${m.capNotice}` : '';
    capN.classList.toggle('hidden', !m.capNotice);
    capN.classList.toggle('on', !!m.capped);
  }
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
        b.onclick = () => { sfxPlay('choice'); send({ t: 'npc_choice', npcId: n.id, choice: c.key }); };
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
  const capN = $('#npcNotice'); if (capN) capN.classList.add('hidden');
  renderNpcGifts();
  if (!$('#mNpc').classList.contains('open')) openModal('#mNpc');
}

function renderNpcGifts() {
  const wrap = $('#npcGifts');
  if (!wrap || !S.npcModal || !S.npcModal.npc) return;
  const n = S.npcModal.npc;
  const owned = [...GIFT_LIST, ...CRAFT_GIFT_LIST].filter(g => (S.gifts && S.gifts[g.id]) > 0);
  const fm = S.meta?.fishing;
  const bag = S.me?.fishing?.bag || {};
  const fishRows = fm ? Object.entries(bag).filter(([, b]) => b.count > 0) : [];
  wrap.innerHTML = '';
  if (!owned.length && !fishRows.length) {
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
    b.onclick = () => { const q = npcVisualPos(n); send({ t: 'npc_gift', npcId: n.id, item: g.id, nx: q.x, ny: q.y }); };
    d.appendChild(b);
    wrap.appendChild(d);
  }
  if (fishRows.length) {
    const hd = document.createElement('div');
    hd.className = 'npc-fish-head';
    hd.innerHTML = `<b>🎣 낚은 생선</b><small class="muted">좋아하는 주민에게 주면 호감도가 크게 올라요!</small>`;
    wrap.appendChild(hd);
    for (const [id, b] of fishRows) {
      const sp = fm.species.find(s => s.id === id);
      if (!sp) continue;
      const fav = (sp.lovers || []).includes(n.templateId) || n.templateId === 'otter';
      const d = document.createElement('div');
      d.className = 'npc-gift-item' + (fav ? ' fav' : '');
      d.innerHTML = `<span class="g-emoji">${sp.emoji}</span><b>${escapeHtml(sp.name)}</b><small>보유 ${b.count} · 최고 ${b.bestSize || 0}cm${fav ? ' · 선호!' : ''}</small>`;
      const btn = document.createElement('button');
      btn.className = 'btn small green';
      btn.textContent = '선물하기';
      btn.dataset.fish = sp.id;
      btn.onclick = () => { const q = npcVisualPos(n); send({ t: 'npc_fish', npcId: n.id, fishId: sp.id, nx: q.x, ny: q.y }); };
      d.appendChild(btn);
      wrap.appendChild(d);
    }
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
    body.innerHTML = `<p class="muted">아직 도착한 선물·편지가 없어요. 이웃과 호감도가 +50(친구)이 넘으면 먼저 말을 걸고 선물을 보내 오고, 최고 호감도 +200을 달성하면 💌 추억의 편지가 도착해요!</p>`;
    return;
  }
  for (const g of list) {
    const row = document.createElement('div');
    if (g.letter) {
      row.className = 'mail-row letter-mail';
      row.innerHTML = `<img class="mail-portrait" src="/assets/${escapeHtml(g.sprite)}.png" alt="">
        <div class="mail-txt"><b>💌 ${escapeHtml(g.fromName)}의 추억의 편지</b>
          <span class="mail-line">“${escapeHtml(g.line || '')}”</span>
          <span class="mail-items">최고 호감도 +200 달성 보상 · 📖 도감 &gt; 💌 추억의 편지에 보관</span></div>`;
      const lb = document.createElement('button');
      lb.className = 'btn small green mail-letter-btn';
      lb.textContent = '💌 열어 보기';
      lb.dataset.letter = g.templateId || '';
      lb.dataset.gift = g.id;
      lb.onclick = () => send({ t: 'npc_claim', id: g.id });
      row.appendChild(lb);
    } else {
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
    }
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
  if (typeof syncFestivalUi === 'function') syncFestivalUi();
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
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(p.url); ok = true; } } catch (e) { /* fallback */ }
  if (!ok) {
    try {
      const ta = document.createElement('textarea');
      ta.value = p.url; ta.style.position = 'fixed'; ta.style.left = '-9999px';
      document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); document.body.removeChild(ta);
    } catch (e) { ok = false; }
  }
  toast(ok ? `🔗 초대 링크를 복사했어요! (친구 코드 ${p.code} 넣어서 놀러 오라고 전해 주세요)` : `친구 코드 ${p.code} · 초대 링크를 길게 눌러 복사해 주세요.`, ok ? 'good' : 'bad');
  S.lastInvite = p;
  return p;
}
function updateVisitBar() {
  const bar = $('#visitBar');
  if (!bar) return;
  const visiting = !!(S.me && S.place && !isMyVillage());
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
  const t = ['visit', 'guestbook'].includes(tab) ? tab : 'news';
  $$('#thTabs .tab').forEach(b => b.classList.toggle('on', b.dataset.thtab === t));
  $('#thNewsPane')?.classList.toggle('hidden', t !== 'news');
  $('#thVisitPane')?.classList.toggle('hidden', t !== 'visit');
  $('#thGuestPane')?.classList.toggle('hidden', t !== 'guestbook');
  if (t === 'visit') { renderVisitPane(); const inp = $('#visitCodeInput'); if (inp && !inp.value) inp.value = ''; }
  if (t === 'guestbook') renderGuestbook();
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
function openTownHall() { renderTownhall(); syncFestivalUi(); setThTab('news'); openModal('#mTownhall'); send({ t: 'festival_state' }); if (isMyVillage()) send({ t: 'townhall' }); else if (S.village?.townhall) S.townhall = S.village.townhall; }

/* =========================================================
   🤝 Phase 8 — 개인 마을 · 협동 5종 · 첫 시작 튜토리얼 · NPC 선제 상호작용
   ========================================================= */
const TUTORIAL_FALLBACK_STEPS = [
  { icon: '🌾', title: '야외 밭 수확 · 걷기', text: '화면을 톡 누르면 그곳으로 걸어가요. 다 자란 밭 작물을 톡 누르면 바로 수확!' },
  { icon: '🌿', title: '온실 화단 · 교배', text: '온실을 톡 누르면 화단에 씨앗을 심고 물을 줄 수 있어요.' },
  { icon: '💬', title: '주민 대화 · 선물 · 의뢰판', text: '주민을 톡 누르면 대화와 선물을 나눠요.' },
  { icon: '🚪', title: '친구 코드로 놀러가기', text: '마을회관의 🚪 놀러가기에 친구 코드를 넣어 친구 마을에 놀러 가요!' }
];
function tutorialDoneLocally() { try { return localStorage.getItem(STORAGE.tutorial) === '1'; } catch (e) { return false; } }
function setTutorialDoneLocal() { try { localStorage.setItem(STORAGE.tutorial, '1'); } catch (e) { /* ignore */ } }
function isTutorialOpen() { const el = $('#tutorial'); return !!el && !el.classList.contains('hidden'); }
function tutorialSteps() { return (S.me?.tutorial?.steps && S.me.tutorial.steps.length) ? S.me.tutorial.steps : TUTORIAL_FALLBACK_STEPS; }
function maybeStartTutorial() {
  const t = S.me?.tutorial;
  if (!t || t.done || tutorialDoneLocally()) return;
  if (isTutorialOpen()) return;
  S.tutorialStep = Math.max(0, Math.min(tutorialSteps().length - 1, Number(t.step) || 0));
  renderTutorial();
  $('#tutorial').classList.remove('hidden');
  send({ t: 'tutorial_step', step: S.tutorialStep });
  // 안내 NPC 토토 할머니가 플레이어 쪽으로 걸어온다
  const guide = S.npcs.find(n => n.templateId === 'rabbit') || S.npcs[0];
  if (guide) {
    S.npcGuideId = guide.id;
    S.npcApproach.set(guide.id, { mode: 'player', until: performance.now() + 15000, arrived: false, guide: true });
  }
}
function renderTutorial() {
  const steps = tutorialSteps();
  const i = Math.max(0, Math.min(steps.length - 1, Number(S.tutorialStep) || 0));
  S.tutorialStep = i;
  const st = steps[i] || { icon: '🌱', title: '환영해요!', text: '포롱 온실 마을에 온 것을 환영해요!' };
  const setT = (sel, v) => { const el = $(sel); if (el) el.textContent = v; };
  setT('#tutStep', `${i + 1} / ${steps.length}`);
  setT('#tutTitle', `${st.icon || '🌱'} ${st.title || ''}`);
  setT('#tutText', st.text || '');
  const last = i >= steps.length - 1;
  setT('#tutNext', last ? '🎁 보상 받고 시작!' : '다음 →');
  $('#tutReward')?.classList.toggle('hidden', !last);
  const dots = $('#tutDots');
  if (dots) dots.innerHTML = steps.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
}
function closeTutorial() {
  const el = $('#tutorial'); if (el) el.classList.add('hidden');
  if (S.npcGuideId) { S.npcApproach.delete(S.npcGuideId); S.npcGuideId = null; }
}
function tutorialNext() {
  if (!isTutorialOpen()) return;
  const total = tutorialSteps().length;
  if (S.tutorialStep < total - 1) {
    S.tutorialStep += 1;
    renderTutorial();
    send({ t: 'tutorial_step', step: S.tutorialStep });
    sfxPlay('click');
    return;
  }
  send({ t: 'tutorial_complete' });
  setTutorialDoneLocal();
  sfxPlay('fanfare');
  closeTutorial();
}
function tutorialSkip() {
  send({ t: 'tutorial_skip' });
  setTutorialDoneLocal();
  closeTutorial();
  toast('튜토리얼을 건너뛰었어요. 언제든 천천히 둘러보세요!', '');
}

/* ---------- 🎯 반짝 협동 미션 바 · 🤝 참여자 ---------- */
function fmtCoopTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function renderCoopBar() {
  const bar = $('#coopMissionBar');
  if (!bar) return;
  const m = coopViewNow()?.mission;
  if (!m || !m.active) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  const t = $('#coopMissionTitle'); if (t) t.textContent = m.title || '반짝 협동 미션';
  const pr = $('#coopMissionProg'); if (pr) pr.textContent = `${m.progress}/${m.goal}`;
  const tm = $('#coopMissionTime'); if (tm) tm.textContent = fmtCoopTime(m.endsAt - serverNow());
  bar.classList.toggle('done', m.progress >= m.goal);
}
function tickCoopUi() {
  updateCoopTreasureCool();
  const bar = $('#coopMissionBar');
  if (!bar || bar.classList.contains('hidden')) return;
  const m = coopViewNow()?.mission;
  if (!m || !m.active) { renderCoopBar(); return; }
  const pr = $('#coopMissionProg'); if (pr) pr.textContent = `${m.progress}/${m.goal}`;
  const tm = $('#coopMissionTime'); if (tm) tm.textContent = fmtCoopTime(m.endsAt - serverNow());
}
/** 💎 보물찾기 쿨다운 남은 시간 안내 (참여자 드로어) */
function treasureCooldownLeft() {
  const tr = coopViewNow()?.treasure;
  if (!tr || tr.active || !tr.nextAt) return 0;
  return Math.max(0, tr.nextAt - serverNow());
}
function updateCoopTreasureCool() {
  const el = $('#coopTreasureCool');
  if (!el) return;
  const left = treasureCooldownLeft();
  if (left > 0) {
    el.textContent = `💎 보물찾기 쿨다운 · ${fmtCoopTime(left)} 남음`;
    el.classList.remove('hidden');
  } else if (!el.classList.contains('hidden')) {
    el.textContent = '';
    el.classList.add('hidden');
  }
}
function renderCoopHere() {
  updateCoopTreasureCool();
  const box = $('#coopHere');
  if (!box || !S.me) return;
  const occ = coopOccupants();
  const cnt = $('#coopPeerCount');
  if (cnt) cnt.textContent = occ.length > 1 ? `${occ.length}명 함께` : '혼자';
  box.innerHTML = '';
  for (const o of occ) {
    const row = document.createElement('div');
    row.className = 'coop-row' + (o.mine ? ' me' : '');
    const role = isMyVillage()
      ? (o.mine ? '집주인 · 나' : '손님')
      : (o.id === S.village?.ownerPlayerId ? '집주인' : (o.mine ? '놀러 온 나' : '함께 온 친구'));
    row.innerHTML = `<img class="coop-av" src="/assets/${escapeHtml(STYLE_SPRITE[o.style] || 'char_gardener')}.png" alt=""><b>${escapeHtml(o.nick)}</b><small>${role}</small>`;
    if (!o.mine) {
      const btns = document.createElement('span'); btns.className = 'coop-row-btns';
      const bw = document.createElement('button'); bw.type = 'button'; bw.className = 'btn tiny green'; bw.textContent = '🎁 선물'; bw.dataset.giftTo = o.id;
      bw.onclick = () => openGiftModal(o.id);
      const bp = document.createElement('button'); bp.type = 'button'; bp.className = 'btn tiny'; bp.textContent = '📸'; bp.title = '나란히 기념사진'; bp.dataset.photoWith = o.id;
      bp.onclick = () => takeGroupPhoto();
      btns.append(bw, bp);
      row.appendChild(btns);
    }
    box.appendChild(row);
  }
  if (occ.length <= 1) {
    const hint = document.createElement('p');
    hint.className = 'muted coop-hint';
    hint.textContent = isMyVillage()
      ? '친구가 친구 코드로 놀러 오면 함께 물을 주고, 선물하고, 협동 미션·보물찾기·기념사진을 즐겨요!'
      : '집주인·친구와 함께 협동 미션·보물찾기·기념사진을 즐겨요!';
    box.appendChild(hint);
  }
}

/* ---------- 🎁 즉석 선물·재료 보내기 ---------- */
const giftState = { toId: null, cat: 'crop', key: null, kind: null, itemKey: null, label: '', emoji: '', amount: 1 };
function giftCropList() {
  const crops = S.me?.garden?.crops || {};
  const meta = new Map();
  for (const c of CROP_LIST) meta.set(c.key, { name: c.name, emoji: c.emoji });
  for (const r of (S.me?.garden?.rareOptions || [])) meta.set(r.key, { name: r.name, emoji: r.emoji });
  const out = [];
  for (const [k, info] of meta) {
    const have = crops[k] || 0;
    if (have > 0) out.push({ kind: 'crop', key: k, name: info.name, emoji: info.emoji, have });
  }
  return out;
}
function openGiftModal(toId) {
  const peers = coopPeers();
  if (!peers.length) { toast('같은 마을에 친구가 있어야 선물을 보낼 수 있어요! 친구 코드로 놀러 와 달라고 해 보세요.', 'bad'); return; }
  giftState.toId = (toId && peers.some(p => p.id === toId)) ? toId : peers[0].id;
  giftState.cat = ['crop', 'mat', 'gem'].includes(giftState.cat) ? giftState.cat : 'crop';
  giftState.key = null; giftState.kind = null; giftState.itemKey = null; giftState.label = ''; giftState.emoji = '';
  giftState.amount = 1;
  renderGiftModal();
  openModal('#mGift');
}
function renderGiftModal() {
  const peers = coopPeers();
  const tBox = $('#giftTargets');
  if (!tBox) return;
  tBox.innerHTML = '';
  if (giftState.toId && !peers.some(p => p.id === giftState.toId)) giftState.toId = peers[0]?.id || null;
  for (const p of peers) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gift-target' + (p.id === giftState.toId ? ' on' : '');
    b.dataset.giftTarget = p.id;
    b.innerHTML = `<img src="/assets/${escapeHtml(STYLE_SPRITE[p.style] || 'char_gardener')}.png" alt=""><b>${escapeHtml(p.nick)}</b>`;
    b.onclick = () => { giftState.toId = p.id; renderGiftModal(); };
    tBox.appendChild(b);
  }
  const sub = $('#giftSub');
  const target = peers.find(p => p.id === giftState.toId);
  if (sub) sub.textContent = target ? `${target.nick} 님에게 바로 건네요` : '같은 마을 친구에게 바로 건네요';
  $$('#giftCats .tab').forEach(b => b.classList.toggle('on', b.dataset.gcat === giftState.cat));
  const grid = $('#giftGrid');
  grid.innerHTML = '';
  let items = [];
  if (giftState.cat === 'crop') items = giftCropList();
  else if (giftState.cat === 'mat') items = [
    { kind: 'mat', key: 'wood', name: '목재', emoji: '🪵', have: S.me?.mats?.wood || 0 },
    { kind: 'mat', key: 'stone', name: '돌', emoji: '🪨', have: S.me?.mats?.stone || 0 },
    { kind: 'mat', key: 'seed', name: '꽃씨', emoji: '🌸', have: S.me?.mats?.seed || 0 }
  ];
  else items = [
    { kind: 'gem', key: 'gem', name: '별빛 보석', emoji: '✦', have: S.me?.gems || 0 },
    { kind: 'rareSeed', key: 'rareSeed', name: '희귀 씨앗', emoji: '🌰', have: S.me?.rareSeeds || 0 }
  ];
  if (!items.length) grid.innerHTML = '<p class="muted">보낼 수 있는 아이템이 없어요.</p>';
  for (const it of items) {
    const idKey = it.kind + ':' + it.key;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gift-item' + (giftState.key === idKey ? ' on' : '') + (it.have <= 0 ? ' off' : '');
    b.dataset.giftKey = idKey;
    b.disabled = it.have <= 0;
    b.innerHTML = `<span class="gi-emoji">${it.emoji}</span><b>${escapeHtml(it.name)}</b><small>${it.have}개</small>`;
    b.onclick = () => {
      giftState.key = idKey; giftState.kind = it.kind; giftState.itemKey = it.key; giftState.label = it.name; giftState.emoji = it.emoji;
      renderGiftModal();
    };
    grid.appendChild(b);
  }
  $$('#mGift .amt-chip').forEach(b => b.classList.toggle('on', Number(b.dataset.amt) === giftState.amount));
  const picked = $('#giftPicked');
  if (picked) picked.textContent = giftState.key ? `${giftState.emoji} ${giftState.label} ×${giftState.amount}` : '보낼 아이템을 골라 주세요';
  // 🎁 일일 선물 한도 안내 — 서버 권위 규칙(하루 총 10회 · 같은 대상 5회 · 1회 최대 10개)을 미리 보여 준다
  const cd = S.me?.coopDaily || {};
  const gTotal = cd.giftGiven || 0, gLimit = cd.giftLimit || 10;
  const gTargetLimit = cd.giftSameTargetLimit || 5, gMax = cd.giftMaxAmount || 10;
  const gTarget = giftState.toId ? ((cd.giftByTarget || {})[giftState.toId] || 0) : 0;
  const totalFull = gTotal >= gLimit;
  const targetFull = gTarget >= gTargetLimit;
  const limitEl = $('#giftLimitInfo');
  if (limitEl) {
    limitEl.textContent = totalFull
      ? `🎁 오늘 선물 ${gTotal}/${gLimit} · 한도 도달 (내일 다시)`
      : targetFull
        ? `🎁 이 친구에게 ${gTarget}/${gTargetLimit} · 한도 도달 (내일 다시)`
        : `🎁 오늘 선물 ${gTotal}/${gLimit} · 이 친구에게 ${gTarget}/${gTargetLimit} · 1회 최대 ${gMax}개`;
    limitEl.classList.toggle('full', totalFull || targetFull);
  }
  const sendBtn = $('#giftSendBtn');
  if (sendBtn) sendBtn.disabled = !giftState.key || !giftState.toId || totalFull || targetFull || giftState.amount > gMax;
}
function sendGift() {
  if (!giftState.key || !giftState.toId) return;
  const cd = S.me?.coopDaily || {};
  const gTotal = cd.giftGiven || 0, gLimit = cd.giftLimit || 10;
  const gTargetLimit = cd.giftSameTargetLimit || 5, gMax = cd.giftMaxAmount || 10;
  const gTarget = (cd.giftByTarget || {})[giftState.toId] || 0;
  if (gTotal >= gLimit) { toast(`🎁 오늘 보낸 선물이 ${gLimit}회로 가득 찼어요! 내일 다시 선물해 주세요.`, 'bad'); return; }
  if (gTarget >= gTargetLimit) { toast(`🎁 오늘 이 친구에게는 선물을 ${gTargetLimit}번까지 보낼 수 있어요. 내일 또 선물해 주세요!`, 'bad'); return; }
  if (giftState.amount > gMax) { toast(`보낼 수량은 1~${gMax}개 사이로 정해 주세요.`, 'bad'); return; }
  send({ t: 'coop_gift', toId: giftState.toId, kind: giftState.kind, key: giftState.itemKey, amount: giftState.amount });
  sfxPlay('click');
  closeModal('#mGift');
}

/* ---------- 🌿 품앗이 물주기 ---------- */
function openCoopWater() {
  if (!S.me) return;
  if (isMyVillage()) {
    toast('품앗이 물주기는 친구 마을의 화분·밭에 물을 줄 수 있어요! 마을회관 🚪 놀러가기로 친구 마을에 가 보세요.', 'bad');
    return;
  }
  renderCoopWater();
  openModal('#mCoopWater');
}
function renderCoopWater() {
  const box = $('#coopWaterList');
  if (!box) return;
  const wt = coopViewNow()?.waterTargets || { garden: [], farm: [] };
  const owner = S.village?.ownerNick || '친구';
  const daily = S.me?.coopDaily || { waterGiven: 0, limit: 5 };
  const sub = $('#coopWaterSub');
  if (sub) sub.textContent = `${owner}님의 화분·밭에 물을 줘요 · 오늘 보상 ${daily.waterGiven}/${daily.limit}`;
  box.innerHTML = '';
  const rows = [...(wt.garden || []), ...(wt.farm || [])];
  if (!rows.length) { box.innerHTML = '<p class="muted">지금은 물을 줄 수 있는 자라는 작물이 없어요. 다 자란 작물은 수확을 기다리고 있어요!</p>'; return; }
  for (const t of rows) {
    const row = document.createElement('div');
    row.className = 'water-row' + (t.helped ? ' helped' : '');
    const sec = Math.ceil((t.leftMs || 0) / 1000);
    const leftTxt = sec > 60 ? `${Math.ceil(sec / 60)}분` : `${sec}초`;
    row.innerHTML = `<span class="wr-emoji">${t.emoji}</span><div class="wr-txt"><b>${escapeHtml(t.name)}</b><small>${t.kind === 'garden' ? `온실 화분 ${Number(t.idx) + 1}` : `야외 밭 (${t.x}, ${t.y})`} · ${leftTxt} 남음${t.helped ? ' · ✅ 품앗이 물 줬어요' : ''}</small></div>`;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn tiny green';
    b.textContent = t.helped ? '완료 ✓' : '💧 물 주기';
    b.disabled = !!t.helped;
    b.dataset.waterKey = `${t.kind}:${t.idx}`;
    b.onclick = () => waterPlot(t);
    row.appendChild(b);
    box.appendChild(row);
  }
}
function waterPlot(t) {
  if (!t) return;
  const go = () => send({ t: 'coop_water', plotKind: t.kind, idx: t.idx });
  if (t.kind === 'garden') walkToTarget(GH_TILES, greenhouseStands(), go);
  else walkToTarget([[t.x, t.y]], standTilesAround(t.x, t.y), go);
  closeModal('#mCoopWater');
  toast('💧 품앗이 물을 주러 걸어가요…', '');
}

/* ---------- 💎 광장 보물찾기 · 📸 기념사진 ---------- */
function startCoopTreasure() {
  if (coopOccupants().length < 2) { toast('💎 보물찾기는 같은 마을에 2명 이상 모였을 때 시작할 수 있어요! 친구 코드로 놀러 와 보세요.', 'bad'); return; }
  const left = treasureCooldownLeft();
  if (left > 0) { toast(`💎 보물상자가 다시 나타나려면 ${fmtCoopTime(left)} 남았어요!`, 'bad'); return; }
  send({ t: 'coop_treasure_start' });
}
function buildPhotoPostcard() {
  const w = 900, h = 660;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const rr = (x, y, ww, hh, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, ww, hh, r); else g.rect(x, y, ww, hh); };
  g.fillStyle = '#fdf6e6'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#8a5a36'; rr(18, 18, w - 36, h - 36, 30); g.fill();
  g.fillStyle = '#c08851'; rr(24, 24, w - 48, h - 48, 26); g.fill();
  g.fillStyle = '#fffbf0'; rr(36, 36, w - 72, h - 72, 22); g.fill();
  g.strokeStyle = '#d9b98a'; g.lineWidth = 3; g.setLineDash([9, 7]); rr(46, 46, w - 92, h - 92, 16); g.stroke(); g.setLineDash([]);
  const px = 60, py = 60, pw = w - 120, ph = 442;
  g.save(); rr(px, py, pw, ph, 12); g.clip();
  const cw = canvas.width, chh = canvas.height;
  if (cw && chh) {
    const targetAspect = pw / ph;
    let sw = cw, sh = Math.round(cw / targetAspect);
    if (sh > chh) { sh = chh; sw = Math.round(chh * targetAspect); }
    const sx = Math.round((cw - sw) / 2), sy = Math.round((chh - sh) / 2);
    g.drawImage(canvas, sx, sy, sw, sh, px, py, pw, ph);
  } else { g.fillStyle = '#a2ae4e'; g.fillRect(px, py, pw, ph); }
  g.restore();
  g.strokeStyle = '#7a4f28'; g.lineWidth = 5; rr(px, py, pw, ph, 12); g.stroke();
  const names = coopOccupants().map(o => o.nick);
  const d = new Date(); const pad = n => String(n).padStart(2, '0');
  const dateStr = `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  g.fillStyle = '#4a2f18'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  g.font = '900 34px "Pretendard","Noto Sans KR",system-ui,sans-serif';
  g.fillText('포롱 온실 마을 · 기념사진', 66, 558);
  g.font = '700 20px "Pretendard","Noto Sans KR",system-ui,sans-serif';
  g.fillStyle = '#6a4a2e';
  g.fillText(`함께: ${names.join(' · ')}`, 66, 594);
  g.fillText(dateStr, 66, 623);
  g.save(); g.translate(w - 112, 588); g.rotate(-0.18);
  g.fillStyle = 'rgba(247,167,194,0.9)'; g.beginPath(); g.arc(0, 0, 46, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#7a3b55'; g.lineWidth = 4; g.beginPath(); g.arc(0, 0, 46, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(0, 0, 36, 0, Math.PI * 2); g.lineWidth = 2; g.stroke();
  g.font = '40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText('🌿', 0, 2);
  g.restore();
  return c;
}
function takeGroupPhoto() {
  if (!S.me) return;
  const c = buildPhotoPostcard();
  try { S.lastPhoto = c.toDataURL('image/png'); } catch (e) { S.lastPhoto = null; }
  const img = $('#photoImg'); if (img && S.lastPhoto) img.src = S.lastPhoto;
  const names = coopOccupants().map(o => o.nick);
  const sub = $('#photoSub'); if (sub) sub.textContent = `${names.length}명이 나란히 · ${names.join(' · ')}`;
  const foot = $('#photoFoot'); if (foot) foot.textContent = '폴라로이드 엽서 완성! PNG로 저장하고, 방명록에 날짜·닉네임·스탬프가 찍혔어요.';
  openModal('#mPhoto');
  sfxPlay('fanfare');
  send({ t: 'coop_photo' });
}
function downloadPhoto() {
  if (!S.lastPhoto) return;
  const a = document.createElement('a');
  const d = new Date(); const pad = n => String(n).padStart(2, '0');
  a.href = S.lastPhoto;
  a.download = `porong-postcard-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.png`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  toast('📥 폴라로이드 엽서 PNG를 저장했어요!', 'good');
}

/* ---------- 📖 방명록 (마을회관 탭) ---------- */
function renderGuestbook() {
  const sum = $('#thGuestSummary');
  const list = $('#thGuestList');
  if (!sum || !list) return;
  const gb = S.village?.coop?.guestbook || { total: 0, entries: [] };
  const who = S.village?.ownerNick || S.me?.nick || '';
  sum.innerHTML = `📖 <b>${escapeHtml(who)}</b> 마을 방명록 · <b>${gb.total || 0}개</b> 스탬프 <span class="muted">기념사진을 찍으면 날짜·닉네임·스탬프가 자동으로 찍혀요</span>`;
  list.innerHTML = '';
  const entries = gb.entries || [];
  if (!entries.length) { list.innerHTML = '<p class="muted">아직 방명록이 비어 있어요. 👥 참여자 탭의 📸 기념사진을 찍어 보세요!</p>'; return; }
  for (const e of entries) {
    const row = document.createElement('div');
    row.className = 'gb-row';
    row.innerHTML = `<span class="gb-stamp">${e.stamp || '🌿'}</span><div class="gb-txt"><b>${escapeHtml(e.nick)}</b><small>${escapeHtml(e.msg || '')}</small></div><time>${escapeHtml(e.date || '')}</time>`;
    list.appendChild(row);
  }
}

/* ---------- 🗣 주민 NPC 선제 접근 ---------- */
function anyModalOpen() { return !!document.querySelector('.modal.open') || isTutorialOpen(); }
function stripSpeaker(text) { return String(text || '').replace(/^[^:]+:\s*/, ''); }
function startNpcApproach(ask) {
  if (!ask) return;
  S.npcApproach.set(ask.npcId, { mode: 'player', until: performance.now() + 22000, arrived: false, askId: ask.id });
  // 다가오는 주민이 화면 밖에서 걸어와 말풍선이 잘리지 않도록, 플레이어를 화면 가운데보다 살짝 아래로 맞춘다
  // (위쪽 상단 HUD·액션 바와 말풍선이 겹치지 않게 위쪽 여유를 둔다)
  const pl = tileScreen(S.pos.x, S.pos.y, 0);
  S.cam.x = pl.sx;
  S.cam.y = pl.sy - 22;
  clampCamera();
}
function flushPendingAsk() {
  if (!S.pendingAsk) return;
  if (anyModalOpen()) return;
  const ask = S.pendingAsk;
  if (S.npcAsk && (S.npcAsk.id !== ask.id || (ask.expiresAt && serverNow() > ask.expiresAt))) { S.pendingAsk = null; return; }
  S.pendingAsk = null;
  startNpcApproach(ask);
}
function askBubbleText(ask) {
  if (!ask) return '';
  if (ask.kind === 'quiz') return '❓ 잠깐 퀴즈 하나! (탭)';
  if (ask.kind === 'cheer') return '💛 응원의 선물이란다! (탭)';
  if (ask.kind === 'favor') return '🙏 잠깐 부탁이 있어! (탭)';
  return '👋 안녕! 잠깐 인사해요 (탭)';
}
function onNpcArrived(n, ap) {
  const ask = S.npcAsk;
  if (ask && ask.npcId === n.id && (!ap.askId || ap.askId === ask.id)) {
    S.npcBubbles.set(n.id, { text: askBubbleText(ask), askId: ask.id, until: performance.now() + 18000 });
    sfxPlay('dialogue');
  } else if (ap.guide) {
    S.npcBubbles.set(n.id, { text: '어서 오렴! 마을 구경을 도와줄게~', until: performance.now() + 9000 });
  }
}
function openNpcAsk() {
  const ask = S.npcAsk;
  if (!ask) return;
  const title = $('#askTitle'); if (title) title.textContent = `${ask.npcName || '주민'}의 말 걸기`;
  const sub = $('#askSub'); if (sub) sub.textContent = ask.kind === 'quiz' ? '소소한 퀴즈 · 맞히면 선물 🪙+10' : '먼저 다가와 말을 걸었어요 · 🪙+10';
  const port = $('#askPortrait'); if (port) port.src = `/assets/${ask.npcSprite || 'npc_rabbit'}.png`;
  const line = $('#askLine'); if (line) line.textContent = stripSpeaker(ask.line || ask.question || '');
  const box = $('#askOptions');
  if (!box) return;
  box.innerHTML = '';
  if (ask.kind === 'quiz' && Array.isArray(ask.options)) {
    ask.options.forEach((opt, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn small ask-opt'; b.dataset.choice = i; b.textContent = opt;
      b.onclick = () => { send({ t: 'npc_ask_respond', id: ask.id, choice: i }); closeModal('#mNpcAsk'); };
      box.appendChild(b);
    });
  } else {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn small green ask-opt'; b.dataset.choice = 'accept';
    b.textContent = ask.kind === 'cheer' ? '🎁 응원 선물 받기 (🪙+10)' : ask.kind === 'favor' ? '🙌 도와줄게요! (🪙+10)' : '👋 반가워요! (🪙+10)';
    b.onclick = () => { send({ t: 'npc_ask_respond', id: ask.id, choice: 'accept' }); closeModal('#mNpcAsk'); };
    box.appendChild(b);
  }
  openModal('#mNpcAsk');
}
/** 활성 NPC 말풍선(특히 '잠깐 부탁이 있어! (탭)')을 탭했을 때 — 부탁/퀴즈면 즉시 모달, 일반 인사면 다가가 말 걸기 */
function activateNpcBubble(npcId) {
  const cur = S.npcs.find(x => x.id === npcId);
  if (!cur) return;
  const bub = S.npcBubbles.get(npcId);
  const ask = S.npcAsk;
  if (ask && (ask.npcId === npcId || (bub && bub.askId && ask.id === bub.askId))) { openNpcAsk(); return; }
  tapNpc(cur);
}
function remoteHitAt(px, py) {
  let best = null;
  for (const pr of S.presence) {
    if (!S.me || pr.id === S.me.id || presenceKey(pr) !== curVillageKey()) continue;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    const { sx, sy } = tileScreen(rm.x, rm.y, 0);
    const d = Math.hypot(px - sx, py - (sy + 2));
    if (d < 17 && (!best || d < best.dist)) best = { pr, dist: d };
  }
  return best;
}
function tapChest(ch) {
  if (!ch || ch.opened) return;
  walkToTarget([[ch.x, ch.y]], standTilesAround(ch.x, ch.y), () => send({ t: 'coop_treasure_open', chestId: ch.id }));
}
function initCoopUi() {
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
  on('#btnCoopWater', 'click', openCoopWater);
  on('#btnCoopGift', 'click', () => openGiftModal(null));
  on('#btnCoopPhoto', 'click', takeGroupPhoto);
  on('#btnCoopTreasure', 'click', startCoopTreasure);
  on('#btnLandmark', 'click', openLandmark);
  on('#btnMural', 'click', openMural);
  on('#btnBeat', 'click', openBeat);
  on('#giftSendBtn', 'click', sendGift);
  $$('#giftCats .tab').forEach(b => b.addEventListener('click', () => {
    giftState.cat = b.dataset.gcat;
    giftState.key = null; giftState.kind = null; giftState.itemKey = null; giftState.label = ''; giftState.emoji = '';
    renderGiftModal();
  }));
  $$('#mGift .amt-chip').forEach(b => b.addEventListener('click', () => { giftState.amount = Number(b.dataset.amt) || 1; renderGiftModal(); }));
  on('#photoDownload', 'click', downloadPhoto);
  on('#tutNext', 'click', tutorialNext);
  on('#tutSkip', 'click', tutorialSkip);
}

/* =========================================================
   🌦️ 환경 — 시간대 · 계절 · 위치 기반 실제 날씨(옵트인)
   🎵 오디오 — BGM 4종 · Web Audio 효과음
   ========================================================= */
const STORAGE_ENV = 'porong_env';
const STORAGE_AUDIO = 'porong_audio';
const ENV_TIME_MODES = ['auto', 'morning', 'day', 'sunset', 'night'];
const ENV_WEATHER_MODES = ['auto', 'clear', 'rain', 'snow', 'blossom', 'autumn'];
const PHASE_INFO = {
  morning: { icon: '🌅', label: '아침' },
  day: { icon: '☀️', label: '낮' },
  sunset: { icon: '🌇', label: '노을' },
  night: { icon: '🌙', label: '밤' }
};
const WEATHER_INFO = {
  clear: { icon: '☀️', label: '맑음' },
  rain: { icon: '🌧️', label: '비' },
  snow: { icon: '❄️', label: '눈' },
  blossom: { icon: '🌸', label: '봄꽃' },
  autumn: { icon: '🍁', label: '가을단풍' }
};
const SEASON_WEATHER = { spring: 'blossom', summer: 'clear', autumn: 'autumn', winter: 'snow' };

/* 시간대 보간 키프레임 — 새벽 밤 → 여명 → 화사한 낮 → 황금빛 노을 → 별밤 */
const ENV_KEYS = [
  { h: 0.0,  w: { night: 1, morning: 0, day: 0, sunset: 0 }, tint: [18, 26, 74], alpha: 0.50 },
  { h: 4.6,  w: { night: 1, morning: 0, day: 0, sunset: 0 }, tint: [20, 28, 80], alpha: 0.50 },
  { h: 6.3,  w: { night: 0, morning: 1, day: 0, sunset: 0 }, tint: [255, 186, 148], alpha: 0.16 },
  { h: 8.6,  w: { night: 0, morning: 0, day: 1, sunset: 0 }, tint: [255, 252, 230], alpha: 0.028 },
  { h: 15.4, w: { night: 0, morning: 0, day: 1, sunset: 0 }, tint: [255, 248, 222], alpha: 0.04 },
  { h: 17.4, w: { night: 0, morning: 0, day: 0, sunset: 1 }, tint: [255, 130, 62], alpha: 0.26 },
  { h: 19.7, w: { night: 1, morning: 0, day: 0, sunset: 0 }, tint: [18, 26, 74], alpha: 0.50 },
  { h: 24.0, w: { night: 1, morning: 0, day: 0, sunset: 0 }, tint: [18, 26, 74], alpha: 0.50 }
];
const PHASE_VIS = {
  morning: { night: 0, morning: 1, day: 0, sunset: 0, tint: [255, 186, 148], alpha: 0.16 },
  day:     { night: 0, morning: 0, day: 1, sunset: 0, tint: [255, 252, 230], alpha: 0.028 },
  sunset:  { night: 0, morning: 0, day: 0, sunset: 1, tint: [255, 130, 62], alpha: 0.26 },
  night:   { night: 1, morning: 0, day: 0, sunset: 0, tint: [18, 26, 74], alpha: 0.50 }
};

const ENV = {
  timeMode: 'auto',     // auto | morning | day | sunset | night
  weatherMode: 'auto',  // auto | clear | rain | snow | blossom | autumn
  optIn: null,          // null(안 물음) | granted | skipped | denied
  geo: 'off',           // off | pending | granted | denied | error
  real: null,           // { code, isDay, temp, at, lat, lon } — 브라우저에만 보관
  phase: 'day', weather: 'clear', fetching: false, promptClosed: false,
  vis: PHASE_VIS.day,
  fx: { w: 0, h: 0, kind: '', fw: 0, fh: 0, drops: [], ripples: [], flakes: [], petals: [], leaves: [], sparks: [], fireflies: [], stars: [], rippleT: 0 }
};

function envSeason(d = new Date()) {
  const m = d.getMonth() + 1;
  return m >= 3 && m <= 5 ? 'spring' : m >= 6 && m <= 8 ? 'summer' : m >= 9 && m <= 11 ? 'autumn' : 'winter';
}
function envHourNow(d = new Date()) { return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; }
function envPhaseFromHour(h) {
  if (h >= 5 && h < 8.5) return 'morning';
  if (h >= 8.5 && h < 16.5) return 'day';
  if (h >= 16.5 && h < 19.5) return 'sunset';
  return 'night';
}
function envHourForPhase(phase) {
  if (phase === 'morning') return 6.8;
  if (phase === 'day') return 12;
  if (phase === 'sunset') return 17.8;
  return 23;
}
/* WMO 날씨 코드 → 마을 효과 종류 (Open-Meteo) */
function wmoKind(code) {
  if (typeof code !== 'number') return null;
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  return 'clear';
}
function wmoLabel(code) {
  if (code === 0) return '맑음';
  if (code === 1 || code === 2) return '구름 조금';
  if (code === 3) return '흐림';
  if (code === 45 || code === 48) return '안개';
  if (code >= 51 && code <= 57) return '이슬비';
  if (code >= 61 && code <= 67) return '비';
  if (code >= 71 && code <= 77) return '눈';
  if (code >= 80 && code <= 82) return '소나기';
  if (code === 85 || code === 86) return '눈 소나기';
  if (code >= 95) return '천둥번개';
  return '맑음';
}

function envLoad() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_ENV) || 'null');
    if (!raw || typeof raw !== 'object') return;
    if (ENV_TIME_MODES.includes(raw.timeMode)) ENV.timeMode = raw.timeMode;
    if (ENV_WEATHER_MODES.includes(raw.weatherMode)) ENV.weatherMode = raw.weatherMode;
    if (['granted', 'skipped', 'denied'].includes(raw.optIn)) ENV.optIn = raw.optIn;
    const r = raw.real;
    if (r && typeof r === 'object' && typeof r.code === 'number') {
      ENV.real = {
        code: r.code, isDay: r.isDay ? 1 : 0,
        temp: typeof r.temp === 'number' ? r.temp : null,
        at: Number(r.at) || 0,
        lat: typeof r.lat === 'number' ? r.lat : null,
        lon: typeof r.lon === 'number' ? r.lon : null
      };
    }
  } catch (e) { /* 저장소를 쓸 수 없는 환경 */ }
}
function envSave() {
  try {
    localStorage.setItem(STORAGE_ENV, JSON.stringify({
      timeMode: ENV.timeMode, weatherMode: ENV.weatherMode, optIn: ENV.optIn,
      real: ENV.real ? { code: ENV.real.code, isDay: ENV.real.isDay, temp: ENV.real.temp, at: ENV.real.at, lat: ENV.real.lat, lon: ENV.real.lon } : null
    }));
  } catch (e) { /* 저장소를 쓸 수 없는 환경 */ }
}

function envEffective() {
  const now = new Date();
  const phase = ENV.timeMode === 'auto' ? envPhaseFromHour(envHourNow(now)) : ENV.timeMode;
  let weather;
  if (ENV.weatherMode !== 'auto') weather = ENV.weatherMode;
  else if (ENV.optIn === 'granted' && ENV.real) {
    const k = wmoKind(ENV.real.code);
    if (k === 'clear') weather = { spring: 'blossom', autumn: 'autumn' }[envSeason(now)] || 'clear';
    else weather = k || SEASON_WEATHER[envSeason(now)];
  } else {
    weather = SEASON_WEATHER[envSeason(now)];
  }
  return { phase, weather };
}
function envVisualsFor(hour) {
  const keys = ENV_KEYS;
  let a = keys[0], b = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (hour >= keys[i].h && hour <= keys[i + 1].h) { a = keys[i]; b = keys[i + 1]; break; }
  }
  let t = clamp((hour - a.h) / Math.max(0.0001, b.h - a.h), 0, 1);
  t = t * t * (3 - 2 * t);
  const mix = (x, y) => x + (y - x) * t;
  const w = {};
  for (const k of ['night', 'morning', 'day', 'sunset']) w[k] = mix(a.w[k], b.w[k]);
  w.tint = [0, 1, 2].map(i => mix(a.tint[i], b.tint[i]));
  w.alpha = mix(a.alpha, b.alpha);
  return w;
}
function envCurrentVisuals(now = new Date()) {
  if (ENV.timeMode === 'auto') return envVisualsFor(envHourNow(now));
  return PHASE_VIS[ENV.timeMode] || PHASE_VIS.day;
}

function envBadgeInfo() {
  const ph = PHASE_INFO[ENV.phase] || PHASE_INFO.day;
  const w = WEATHER_INFO[ENV.weather] || WEATHER_INFO.clear;
  let icon = w.icon;
  if (ENV.weather === 'clear' && ENV.phase === 'night') icon = '🌙';
  const label = `${ph.label} · ${w.label}`;
  const source = ENV.weatherMode !== 'auto' ? '수동 날씨'
    : (ENV.optIn === 'granted' && ENV.real ? `내 위치 · ${wmoLabel(ENV.real.code)}` : '계절 기본');
  return { icon, label, title: `${ph.label} · ${source} — 눌러서 날씨·시간대·음악 설정` };
}
function envStatusText() {
  if (ENV.geo === 'pending') return '📍 위치로 날씨를 확인하는 중…';
  if (ENV.optIn === 'granted' && ENV.real) {
    const when = ENV.real.at ? new Date(ENV.real.at) : null;
    const hh = when ? ` · ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')} 기준` : '';
    return `📍 위치 기반 켜짐 · ${wmoLabel(ENV.real.code)}${hh}`;
  }
  if (ENV.optIn === 'granted') return '📍 위치 기반 켜짐 · 날씨를 다시 확인해 주세요';
  if (ENV.optIn === 'denied') return '꺼짐 · 위치 권한이 없어 계절 기본 날씨를 보여 줘요';
  if (ENV.optIn === 'skipped') return '꺼짐 · 계절 기본 날씨를 보여 줘요';
  return '아직 정하지 않았어요 · 계절 기본 날씨를 보여 줘요';
}
function envSyncUi() {
  const badge = envBadgeInfo();
  const wbI = $('#wbIcon'), wbT = $('#wbText'), wb = $('#envBadge');
  if (wbI) wbI.textContent = badge.icon;
  if (wbT) wbT.textContent = badge.label;
  if (wb) wb.title = badge.title;
  const sw = $('#setWeather'); if (sw && sw.value !== ENV.weatherMode) sw.value = ENV.weatherMode;
  const st = $('#setTime'); if (st && st.value !== ENV.timeMode) st.value = ENV.timeMode;
  const ws = $('#weatherStatus'); if (ws) ws.textContent = envStatusText();
  const oi = $('#weatherOptIn');
  if (oi) { oi.disabled = ENV.geo === 'pending'; oi.textContent = ENV.optIn === 'granted' ? '📍 위치 다시 확인' : '📍 동의하고 켜기'; }
  const oo = $('#weatherOptOut'); if (oo) oo.disabled = ENV.optIn !== 'granted';
}
let envPromptTimer = 0;
function envMaybePrompt() {
  const prompt = $('#weatherPrompt');
  if (!prompt) return;
  const show = !!(S.me && ENV.optIn === null && !ENV.promptClosed && $('#game') && !$('#game').classList.contains('hidden'));
  if (show && document.querySelector('.modal.open')) { prompt.classList.add('hidden'); return; }
  prompt.classList.toggle('hidden', !show);
  // 한 번 조용히 띄우고 14초 뒤에는 저절로 내려 둔다 (방해하지 않게 · 설정에서 언제든 켤 수 있다)
  if (show && !envPromptTimer) {
    envPromptTimer = setTimeout(() => {
      ENV.promptClosed = true;
      $('#weatherPrompt')?.classList.add('hidden');
    }, 14000);
  }
}
function envHidePrompt(closed) {
  if (closed) ENV.promptClosed = true;
  const prompt = $('#weatherPrompt');
  if (prompt) prompt.classList.add('hidden');
}
function envApply() {
  const e = envEffective();
  ENV.phase = e.phase;
  ENV.weather = e.weather;
  envSyncUi();
  audioHandleEnvChange();
  envMaybePrompt();
  try { maybeRefreshCreatures(false); } catch (err) { /* ignore */ }
}
function setWeatherMode(mode, announce) {
  if (!ENV_WEATHER_MODES.includes(mode)) mode = 'auto';
  ENV.weatherMode = mode;
  envSave(); envApply();
  if (announce) {
    const w = WEATHER_INFO[ENV.weather];
    const src = mode === 'auto' ? (ENV.optIn === 'granted' && ENV.real ? '자동 · 내 위치' : '자동 · 계절 기본') : w.label;
    toast(`🌦️ 마을 날씨 · ${src}`, 'good');
  }
}
function setTimeMode(mode, announce) {
  if (!ENV_TIME_MODES.includes(mode)) mode = 'auto';
  ENV.timeMode = mode;
  envSave(); envApply();
  if (announce) toast(`🕒 시간대 · ${mode === 'auto' ? '자동(내 기기 시간)' : PHASE_INFO[ENV.phase].label}`, 'good');
}

/* ---------- 위치 기반 실제 날씨(옵트인) ----------
   · [동의하고 켜기]를 누른 순간에만 navigator.geolocation 을 호출한다.
   · 좌표는 반올림해 날씨 조회용으로만 쓰고, 서버로는 보내지 않는다(브라우저 저장소에만 보관). */
function weatherOptInFlow() {
  envHidePrompt(true);
  if (!('geolocation' in navigator) || !navigator.geolocation) {
    ENV.geo = 'error'; ENV.optIn = 'skipped';
    envSave(); envApply();
    toast('이 기기에서는 위치를 쓸 수 없어요. 계절 기본 날씨로 보여 줄게요.', 'bad');
    return;
  }
  ENV.optIn = 'granted';
  ENV.geo = 'pending';
  envSave(); envSyncUi();
  toast('📍 위치로 내 지역 날씨를 확인하고 있어요…', '');
  let done = false;
  const fail = (err) => {
    if (done) return;
    done = true;
    const denied = !!(err && err.code === 1);
    ENV.geo = denied ? 'denied' : 'error';
    if (denied) ENV.optIn = 'skipped';
    envSave(); envApply();
    toast(denied ? '위치 권한이 없어 계절 기본 날씨로 보여 줄게요.' : '위치를 찾지 못했어요. 계절 기본 날씨로 보여 줄게요.', 'bad');
  };
  try {
    navigator.geolocation.getCurrentPosition(
      pos => {
        if (done) return;
        done = true;
        const lat = Math.round(pos.coords.latitude * 100) / 100;
        const lon = Math.round(pos.coords.longitude * 100) / 100;
        ENV.geo = 'granted';
        fetchRealWeather(lat, lon);
      },
      fail,
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 600000 }
    );
  } catch (e) { fail(e); }
}
function weatherOptOutFlow() {
  ENV.optIn = 'skipped';
  ENV.geo = 'off';
  ENV.real = null;
  envSave(); envApply();
  toast('위치 기반 날씨를 껐어요. 계절 기본 날씨로 보여 줄게요.', '');
}
async function fetchRealWeather(lat, lon, opts = {}) {
  if (typeof fetch !== 'function') return false;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=weather_code,is_day,temperature_2m&timezone=auto`;
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw new Error('http ' + r.status);
    const j = await r.json();
    const cur = (j && j.current) || {};
    if (typeof cur.weather_code !== 'number') throw new Error('no weather_code');
    ENV.real = {
      code: cur.weather_code, isDay: cur.is_day ? 1 : 0,
      temp: typeof cur.temperature_2m === 'number' ? cur.temperature_2m : null,
      at: Date.now(), lat, lon
    };
    if (ENV.optIn !== 'granted') ENV.optIn = 'granted';
    ENV.geo = 'granted';
    envSave(); envApply();
    if (!opts.silent) {
      const w = WEATHER_INFO[envEffective().weather] || WEATHER_INFO.clear;
      toast(`${w.icon} 내 지역 날씨를 마을에 반영했어요 · ${wmoLabel(ENV.real.code)}`, 'good');
    }
    return true;
  } catch (e) {
    if (!opts.silent) toast('날씨 정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.', 'bad');
    if (ENV.geo === 'pending') ENV.geo = 'error';
    envSyncUi();
    return false;
  }
}
async function refreshRealWeatherIfPermitted() {
  if (ENV.optIn !== 'granted' || !navigator.geolocation || ENV.fetching) return;
  ENV.fetching = true;
  let state = 'prompt';
  try {
    if (navigator.permissions && navigator.permissions.query) state = (await navigator.permissions.query({ name: 'geolocation' })).state;
  } catch (e) { state = 'prompt'; }
  if (state === 'granted') {
    try {
      navigator.geolocation.getCurrentPosition(
        pos => {
          ENV.fetching = false;
          const lat = Math.round(pos.coords.latitude * 100) / 100, lon = Math.round(pos.coords.longitude * 100) / 100;
          fetchRealWeather(lat, lon, { silent: true });
        },
        () => {
          ENV.fetching = false;
          if (ENV.real && ENV.real.lat != null) fetchRealWeather(ENV.real.lat, ENV.real.lon, { silent: true });
        },
        { enableHighAccuracy: false, timeout: 8000, maximumAge: 600000 }
      );
    } catch (e) { ENV.fetching = false; }
    return;
  }
  if (ENV.real && ENV.real.lat != null) await fetchRealWeather(ENV.real.lat, ENV.real.lon, { silent: true });
  ENV.fetching = false;
}
function envTick() {
  if (ENV.timeMode === 'auto') {
    const ph = envPhaseFromHour(envHourNow(new Date()));
    if (ph !== ENV.phase) envApply();
  }
  if (ENV.optIn === 'granted' && !ENV.fetching && Date.now() - ((ENV.real && ENV.real.at) || 0) > 10 * 60 * 1000) refreshRealWeatherIfPermitted();
  audioHandleEnvChange();
}

/* ---------- 날씨·시간대 파티클 & 빛 ---------- */
let GLOW_WARM = null, GLOW_MOON = null, GLOW_FIRE = null, GLOW_LAMP = null;
let GLOW_SUNSET = null, GLOW_MORNING = null, GLOW_DAY = null;
let ENV_TINT_CACHE = { key: '', cv: null };
function envMakeGlow(size, stops) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [p, col] of stops) gr.addColorStop(p, col);
  x.fillStyle = gr;
  x.fillRect(0, 0, size, size);
  return c;
}
function envGlowSprites() {
  if (GLOW_WARM) return;
  GLOW_WARM = envMakeGlow(96, [[0, 'rgba(255,226,150,.95)'], [0.35, 'rgba(255,196,104,.6)'], [0.7, 'rgba(255,160,70,.2)'], [1, 'rgba(255,150,60,0)']]);
  GLOW_MOON = envMakeGlow(128, [[0, 'rgba(226,236,255,.72)'], [0.35, 'rgba(180,206,255,.32)'], [0.7, 'rgba(140,170,255,.1)'], [1, 'rgba(120,150,255,0)']]);
  GLOW_FIRE = envMakeGlow(48, [[0, 'rgba(250,255,170,.95)'], [0.35, 'rgba(220,255,120,.5)'], [0.7, 'rgba(190,240,90,.14)'], [1, 'rgba(170,230,80,0)']]);
  GLOW_LAMP = envMakeGlow(64, [[0, 'rgba(255,238,180,.98)'], [0.3, 'rgba(255,206,120,.62)'], [0.65, 'rgba(255,170,80,.2)'], [1, 'rgba(255,150,60,0)']]);
  // 화면 전체에 까는 시간대 광원 — 미리 구워 둔 스프라이트를 drawImage 로 빠르게
  GLOW_SUNSET = envMakeGlow(128, [[0, 'rgba(255,214,130,.34)'], [0.45, 'rgba(255,152,84,.14)'], [1, 'rgba(255,120,60,0)']]);
  GLOW_MORNING = envMakeGlow(128, [[0, 'rgba(255,226,196,.26)'], [0.5, 'rgba(255,206,178,.10)'], [1, 'rgba(255,200,170,0)']]);
  GLOW_DAY = envMakeGlow(128, [[0, 'rgba(255,252,214,.12)'], [0.55, 'rgba(255,252,214,.04)'], [1, 'rgba(255,252,214,0)']]);
}

function envSeedFx(W, H) {
  const f = ENV.fx;
  f.w = W; f.h = H; f.kind = ENV.weather;
  const rnd = mulberry32(((Date.now() & 0x7fffffff) ^ (W * 7919 + H * 104729)) | 0);
  const area = W * H;
  f.drops = []; f.ripples = []; f.flakes = []; f.petals = []; f.leaves = []; f.sparks = []; f.rippleT = 0;
  if (ENV.weather === 'rain') {
    const n = clamp(Math.round(area / 5200), 46, 220);
    for (let i = 0; i < n; i++) f.drops.push({ x: rnd() * (W + 120) - 60, y: rnd() * H, len: 9 + rnd() * 13, sp: 520 + rnd() * 300, a: 0.2 + rnd() * 0.32, lw: 0.9 + rnd() * 1.0 });
  } else if (ENV.weather === 'snow') {
    const n = clamp(Math.round(area / 8500), 36, 150);
    for (let i = 0; i < n; i++) f.flakes.push({ x: rnd() * W, y: rnd() * H, r: 1.1 + rnd() * 2.1, vy: 24 + rnd() * 34, ph: rnd() * Math.PI * 2, sway: 8 + rnd() * 16, sp: 0.6 + rnd() * 0.9, a: 0.55 + rnd() * 0.4 });
  } else if (ENV.weather === 'blossom') {
    const n = clamp(Math.round(area / 15000), 22, 80);
    const cols = ['#ffd6e6', '#ffc2da', '#ffe9f2', '#ffb7d2', '#fff0f6'];
    for (let i = 0; i < n; i++) f.petals.push({ x: rnd() * W, y: rnd() * H, s: 3.4 + rnd() * 3.4, rot: rnd() * Math.PI * 2, vr: (rnd() - 0.5) * 2.4, vy: 24 + rnd() * 30, ph: rnd() * Math.PI * 2, sway: 14 + rnd() * 22, sp: 0.7 + rnd() * 0.8, c: cols[Math.floor(rnd() * cols.length)], a: 0.72 + rnd() * 0.26 });
  } else if (ENV.weather === 'autumn') {
    const n = clamp(Math.round(area / 19000), 18, 64);
    const cols = ['#f4a261', '#e76f51', '#e9c46a', '#d97925', '#c8553d', '#f6bd60'];
    for (let i = 0; i < n; i++) f.leaves.push({ x: rnd() * W, y: rnd() * H, s: 4.4 + rnd() * 3.6, rot: rnd() * Math.PI * 2, vr: (rnd() - 0.5) * 3.0, vy: 30 + rnd() * 34, ph: rnd() * Math.PI * 2, sway: 18 + rnd() * 26, sp: 0.7 + rnd() * 0.8, c: cols[Math.floor(rnd() * cols.length)], a: 0.78 + rnd() * 0.2 });
  } else if (ENV.weather === 'clear') {
    const n = clamp(Math.round(area / 26000), 12, 46);
    for (let i = 0; i < n; i++) f.sparks.push({ x: rnd() * W, y: rnd() * H, s: 2.2 + rnd() * 3.2, ph: rnd() * Math.PI * 2, sp: 0.9 + rnd() * 1.3 });
  }
  if (f.fw !== W || f.fh !== H || !f.stars.length) {
    f.fw = W; f.fh = H;
    const sr = mulberry32(20261218);
    f.stars = [];
    const ns = clamp(Math.round(W / 14), 40, 120);
    for (let i = 0; i < ns; i++) {
      const yFrac = Math.pow(sr(), 1.6) * 0.52;
      f.stars.push({ x: sr() * W, y: yFrac * H + 4, r: 0.7 + sr() * 1.3, ph: sr() * Math.PI * 2, sp: 0.6 + sr() * 1.6 });
    }
    f.fireflies = [];
    const nf = clamp(Math.round(W / 64), 9, 24);
    const fr = mulberry32(1013);
    for (let i = 0; i < nf; i++) {
      f.fireflies.push({ bx: fr() * W, by: H * (0.3 + fr() * 0.66), ax: 18 + fr() * 46, ay: 10 + fr() * 24, ph: fr() * Math.PI * 2, sp: 0.25 + fr() * 0.45, bl: fr() * Math.PI * 2, bsp: 1.2 + fr() * 1.6, r: 1.3 + fr() * 1.3 });
    }
  }
}

function envDrawStars(g, W, H, t, nw) {
  g.save();
  for (const st of ENV.fx.stars) {
    const tw = 0.5 + 0.5 * Math.sin(t * st.sp + st.ph);
    const a = nw * (0.25 + 0.75 * tw * tw);
    if (a < 0.03) continue;
    g.globalAlpha = Math.min(1, a);
    g.fillStyle = st.r > 1.5 ? '#fff7d8' : '#eaf2ff';
    g.beginPath(); g.arc(st.x, st.y, st.r, 0, Math.PI * 2); g.fill();
    if (st.r > 1.45 && tw > 0.72) {
      g.strokeStyle = 'rgba(255,248,220,.7)';
      g.lineWidth = 0.8;
      const s = st.r * 3;
      g.beginPath(); g.moveTo(st.x - s, st.y); g.lineTo(st.x + s, st.y); g.moveTo(st.x, st.y - s); g.lineTo(st.x, st.y + s); g.stroke();
    }
  }
  g.restore();
}
function envDrawMoon(g, W, H, t, nw) {
  envGlowSprites();
  const mx = W - Math.min(148, W * 0.14), my = Math.min(128, H * 0.27) + 8;
  g.save();
  const halo = Math.max(96, H * 0.34);
  g.globalAlpha = nw * (0.82 + 0.06 * Math.sin(t * 0.8));
  g.drawImage(GLOW_MOON, mx - halo / 2, my - halo / 2, halo, halo);
  g.globalAlpha = nw;
  g.fillStyle = '#fff6cf';
  g.beginPath(); g.arc(mx, my, 19, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(236,212,158,.55)';
  g.beginPath(); g.arc(mx - 6, my - 4, 4.0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(mx + 6, my + 4, 3.0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(mx + 2, my - 9, 2.1, 0, Math.PI * 2); g.fill();
  g.restore();
}
function envDrawGreenhouseLights(g, W, H, t, nw, left, top, zoom) {
  const { sx, sy } = tileScreen(GH_CX, GH_CY, 0);
  const bx = (sx - left) * zoom, by = (sy + 17 - top) * zoom;
  const s = zoom;
  if (bx + 130 * s < -60 || bx - 130 * s > W + 60 || by + 30 * s < -40 || by - 150 * s > H + 40) return;
  const lv = Math.max(1, Math.min(5, Number(S.me?.garden?.level) || 1));
  const imgTop = by - 116.6 * s, eaveY = imgTop + 52 * s;
  const ex0 = bx - 50 * s, ex1 = bx + 51 * s, cx = bx;

  // 1) 유리 안에서 새어 나오는 따뜻한 불빛 (단계가 높을수록 환하고 넓다)
  const flick = 0.88 + 0.12 * Math.sin(t * 2 + 0.6);
  const gs0 = Math.max(100, (100 + lv * 6) * s);
  g.save();
  g.globalAlpha = Math.min(0.3, nw * (0.12 + lv * 0.012) * flick);
  g.drawImage(GLOW_WARM, bx - gs0 / 2, imgTop + 34 * s - gs0 * 0.3, gs0, gs0 * 0.72);
  // 따뜻한 창 유리 사각형 (은은한 금빛 막)
  g.globalAlpha = nw * (0.045 + lv * 0.008) * flick;
  g.fillStyle = '#ffd98a';
  const rw = 82 * s, rh = 50 * s;
  g.beginPath();
  if (g.roundRect) g.roundRect(cx - rw / 2, imgTop + 50 * s, rw, rh, 7 * s); else g.rect(cx - rw / 2, imgTop + 50 * s, rw, rh);
  g.fill();
  g.restore();

  // 2) 단계별 따뜻한 램프 — Lv.1 2~3개 → Lv.5 7개
  const lampSpots = [[-57, -4], [57, -6], [0, -3], [-44, -32], [44, -32], [-22, 7], [22, 8]];
  const lampN = [3, 3, 4, 5, 6, 7][lv - 1];
  for (let i = 0; i < lampN; i++) {
    const [ox, oy] = lampSpots[i];
    const px = bx + ox * s, py = by + oy * s;
    const lf = 0.8 + 0.2 * Math.sin(t * 2.7 + i * 1.9);
    const sz = Math.max(16, (20 + lv * 1.8) * s);
    g.globalAlpha = nw * 0.42 * lf;
    g.drawImage(GLOW_LAMP, px - sz / 2, py - sz / 2, sz, sz);
    g.globalAlpha = nw * 0.96;
    g.fillStyle = '#ffe4a0';
    g.beginPath(); g.arc(px, py, Math.max(1.6, (2.0 + lv * 0.18) * s), 0, Math.PI * 2); g.fill();
  }

  // 3) 처마 전구 가랜드 — Lv.3부터 처마를 따라 매달리고, 단계가 오를수록 촘촘하고 화려하다
  if (lv >= 3) {
    const strings = lv === 3 ? [{ n: 12, sag: 20 }] : lv === 4 ? [{ n: 18, sag: 20 }, { n: 10, sag: -10 }] : [{ n: 30, sag: 20 }, { n: 16, sag: -9 }];
    let idx = 0;
    for (const st of strings) {
      for (let i = 1; i < st.n; i++) {
        const u = i / st.n;
        const x = (1 - u) * (1 - u) * ex0 + 2 * (1 - u) * u * cx + u * u * ex1;
        const y = (1 - u) * (1 - u) * eaveY + 2 * (1 - u) * u * (eaveY + st.sag * s) + u * u * eaveY;
        const tw = 0.5 + 0.5 * Math.pow(0.5 + 0.5 * Math.sin(t * 3.1 + idx * 1.7), 2);
        const col = lv >= 5 ? (idx % 3 === 0 ? '#ffd166' : idx % 3 === 1 ? '#ffb0d6' : '#9fe6ff') : '#ffe38f';
        const br = Math.max(1.1, (lv >= 5 ? 1.6 : 1.4) * s);
        g.globalAlpha = nw * 0.26 * tw;
        g.drawImage(GLOW_LAMP, x - br * 6, y - br * 6, br * 12, br * 12);
        g.globalAlpha = nw * (0.6 + 0.4 * tw);
        g.fillStyle = col;
        g.beginPath(); g.arc(x, y + 2.2 * s, br, 0, Math.PI * 2); g.fill();
        idx++;
      }
    }
  }

  // 4) 달빛 등불(4단계+) — 처마 양끝에 은은한 달빛
  if (lv >= 4) {
    for (let k = 0; k < 2; k++) {
      const px = bx + (k ? 46 : -46) * s, py = eaveY + 8 * s + Math.sin(t * 1.8 + k * 1.6) * 1.6 * s;
      const sz = Math.max(14, 26 * s);
      g.globalAlpha = nw * 0.42;
      g.drawImage(GLOW_MOON, px - sz / 2, py - sz / 2, sz, sz);
      g.globalAlpha = nw * 0.95; g.fillStyle = '#e8f0ff';
      g.beginPath(); g.arc(px, py, Math.max(1.4, 2.2 * s), 0, Math.PI * 2); g.fill();
    }
  }

  // 5) Lv.5 — 촘촘히 반짝이는 요정 조명 + 황금/오로라 후광
  if (lv >= 5) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    const hx = bx, hy = imgTop + 46 * s;
    const hr = Math.max(78, 112 * s);
    const ha = 0.45 + 0.15 * Math.sin(t * 1.5);
    const halo = g.createRadialGradient(hx, hy, hr * 0.22, hx, hy, hr);
    halo.addColorStop(0, `rgba(255,226,150,${0.08 * ha * nw})`);
    halo.addColorStop(0.4, `rgba(255,196,110,${0.15 * ha * nw})`);
    halo.addColorStop(0.66, `rgba(140,220,255,${0.14 * ha * nw})`);
    halo.addColorStop(0.85, `rgba(190,150,255,${0.1 * ha * nw})`);
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = halo;
    g.beginPath(); g.ellipse(hx, hy, hr * 1.15, hr * 0.95, 0, 0, Math.PI * 2); g.fill();
    // 오로라 리본
    for (let k = 0; k < 3; k++) {
      const yy = imgTop - (24 + k * 8) * s;
      const grad = g.createLinearGradient(ex0 - 10 * s, 0, ex1 + 10 * s, 0);
      grad.addColorStop(0, 'rgba(120,231,255,0)');
      grad.addColorStop(0.25, k === 0 ? `rgba(120,231,255,${0.22 * nw})` : k === 1 ? `rgba(183,156,255,${0.22 * nw})` : `rgba(255,209,102,${0.22 * nw})`);
      grad.addColorStop(0.72, k === 0 ? `rgba(183,156,255,${0.2 * nw})` : k === 1 ? `rgba(255,180,220,${0.2 * nw})` : `rgba(120,231,255,${0.2 * nw})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.strokeStyle = grad; g.lineWidth = Math.max(1.2, (2.4 - k * 0.35) * s);
      g.beginPath(); g.moveTo(bx - 68 * s, yy + 7 * s);
      g.bezierCurveTo(bx - 28 * s, yy - 8 * s + Math.sin(t * 1.1 + k) * 4 * s, bx + 24 * s, yy + 8 * s + Math.cos(t * 1.2 + k) * 4 * s, bx + 70 * s, yy - 2 * s);
      g.stroke();
    }
    // 지붕을 덮는 촘촘한 요정 조명 (반짝임)
    const seeds = [
      [-44,-40],[-34,-44],[-24,-48],[-14,-52],[-4,-56],[6,-52],[16,-48],[26,-44],[36,-40],[46,-36],
      [-30,-34],[-18,-38],[-6,-42],[6,-38],[18,-34],[30,-30],[42,-26],
      [-40,-26],[-28,-22],[-16,-26],[-4,-30],[8,-26],[20,-22],[32,-18],[44,-14],
      [-36,-12],[-18,-10],[0,-12],[18,-10],[36,-8],[-52,-18],[52,-16]
    ];
    for (let i = 0; i < seeds.length; i++) {
      const [ox, oy] = seeds[i];
      const px = bx + ox * s, py = imgTop + 58 * s + oy * s;   // imgTop+58 ≈ eaveY+6
      const tw = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * 4.2 + i * 1.37), 2);
      const br = Math.max(0.9, (1.0 + (i % 3) * 0.3) * s);
      g.globalAlpha = nw * (0.5 + 0.5 * tw);
      g.fillStyle = i % 4 === 0 ? '#fff7d0' : i % 4 === 1 ? '#ffe08a' : i % 4 === 2 ? '#bfe9ff' : '#ffd0ee';
      g.beginPath(); g.arc(px, py, br, 0, Math.PI * 2); g.fill();
      if (tw > 0.84) {
        g.globalAlpha = nw * (tw - 0.78) * 3;
        const sp = br * 2.6;
        g.fillRect(px - sp, py - 0.5, sp * 2, 1);
        g.fillRect(px - 0.5, py - sp, 1, sp * 2);
      }
    }
    g.restore();
  }
}

function envDrawNightLights(g, W, H, t, nw, left, top, zoom) {
  envGlowSprites();
  g.save();
  // 1) 집·상점·마을회관의 창문 불빛과 마당에 번지는 온기
  for (const b of T.buildings) {
    if (!b || !b.sprite) continue;
    const z = T.heights[idxOf(b.x, b.y)] || 0;
    const { sx, sy } = tileScreen(b.x, b.y, z);
    const gy = sy + 13;
    const wx = (sx - left) * zoom, wy = (gy - top) * zoom;
    const wvw = artW(b.sprite) * zoom, hvh = artHeight(b.sprite) * zoom;
    if (wx + wvw < -50 || wx - wvw > W + 50 || wy < -50 || wy - hvh > H + 50) continue;
    const flick = 0.86 + 0.14 * Math.sin(t * 2.1 + b.x * 1.7 + b.y);
    for (const [fx, fy] of [[-0.165, 0.40], [0.175, 0.42]]) {
      const px = wx + fx * wvw, py = wy - fy * hvh;
      const gs = Math.max(26, hvh * 0.52);
      g.globalAlpha = nw * 0.6 * flick;
      g.drawImage(GLOW_WARM, px - gs / 2, py - gs / 2, gs, gs);
      g.globalAlpha = nw * (0.55 + 0.25 * flick);
      g.fillStyle = '#ffd88a';
      const rw = Math.max(3, wvw * 0.075), rh = Math.max(4, hvh * 0.085);
      g.beginPath();
      if (g.roundRect) g.roundRect(px - rw / 2, py - rh / 2, rw, rh, Math.min(rw, rh) * 0.35);
      else g.rect(px - rw / 2, py - rh / 2, rw, rh);
      g.fill();
    }
    g.globalAlpha = nw * 0.26;
    const pool = Math.max(64, wvw * 0.95);
    g.drawImage(GLOW_WARM, wx - pool / 2, wy - pool * 0.34, pool, pool * 0.7);
  }
  // 2) 온실 유리의 따뜻한 불빛 + 단계별 장식 조명(램프·전구 가랜드·요정 조명·오로라 후광)
  envDrawGreenhouseLights(g, W, H, t, nw, left, top, zoom);
  // 3) 길가에 놓인 호롱·랜턴 불빛 (지형을 만들 때 추려 둔 위치를 그대로 쓴다)
  for (const ln of (FENCE_INFO.lanterns || [])) {
    const wx = (ln.sx - left) * zoom, wy = (ln.sy - top) * zoom;
    if (wx < -30 || wx > W + 30 || wy < -30 || wy > H + 30) continue;
    const flick = 0.78 + 0.22 * Math.sin(t * 3.1 + ln.seed);
    const gs = Math.max(24, 46 * zoom);
    g.globalAlpha = nw * 0.62 * flick;
    g.drawImage(GLOW_LAMP, wx - gs / 2, wy - gs / 2, gs, gs);
    g.globalAlpha = nw * 0.95;
    g.fillStyle = '#ffe4a0';
    g.beginPath(); g.arc(wx, wy, Math.max(1.6, 2.4 * zoom), 0, Math.PI * 2); g.fill();
  }
  // 4) 광장의 은은한 온기 — 마을 사람들이 모이는 자리
  {
    const { sx, sy } = tileScreen(24, 26, 0);
    const wx = (sx - left) * zoom, wy = (sy - top) * zoom;
    if (wx > -160 && wx < W + 160 && wy > -160 && wy < H + 200) {
      const gs = Math.max(150, 260 * zoom);
      g.globalAlpha = nw * (0.16 + 0.03 * Math.sin(t * 1.3));
      g.drawImage(GLOW_WARM, wx - gs / 2, wy - gs * 0.55, gs, gs * 0.8);
    }
  }
  // 5) 꾸며 둔 조명 소품(가로등·별빛 등대·석등·모닥불)이 밤·노을에 번지는 온기 — 3D·카툰 공통
  for (const d of (T.decor || [])) {
    if (!d || d.active === false) continue;
    const kind = d.item;
    if (kind !== 'lamp' && kind !== 'star_lamp' && kind !== 'lantern_stone' && kind !== 'campfire') continue;
    const z = T.heights[idxOf(d.x, d.y)] || 0;
    const { sx, sy } = tileScreen(d.x, d.y, z);
    const px = (sx - left) * zoom;
    const gy = sy + 12;
    const py = (gy - top) * zoom;
    const spec = kind === 'lamp' ? { oy: -26, r: 30, core: '#ffe4a0', cr: 2.3 }
      : kind === 'star_lamp' ? { oy: -41, r: 36, core: '#ffe9a6', cr: 2.6 }
      : kind === 'lantern_stone' ? { oy: -27, r: 32, core: '#ffe08a', cr: 2.5 }
      : { oy: -11, r: 44, core: '#ffd27a', cr: 3.4 };
    const cy = py + spec.oy * zoom;
    const gsr = Math.max(22, spec.r * 2 * zoom);
    if (px + gsr < -20 || px - gsr > W + 20 || cy + gsr < -20 || cy - gsr > H + 20) continue;
    const fl = 0.8 + 0.2 * Math.sin(t * (kind === 'campfire' ? 7 : 2.5) + d.x * 1.7 + d.y);
    g.globalAlpha = Math.min(1, nw * 0.82 * fl);
    g.drawImage(kind === 'campfire' ? GLOW_LAMP : GLOW_WARM, px - gsr / 2, cy - gsr / 2, gsr, gsr);
    g.globalAlpha = nw * 0.95;
    g.fillStyle = spec.core;
    g.beginPath(); g.arc(px, cy, Math.max(1.5, spec.cr * zoom), 0, Math.PI * 2); g.fill();
    // 바닥에 번지는 작은 빛웅덩이
    g.globalAlpha = nw * 0.22;
    const pw = Math.max(26, 46 * zoom);
    g.drawImage(GLOW_WARM, px - pw / 2, py - pw * 0.3, pw, pw * 0.55);
  }
  g.restore();
}
function envDrawFireflies(g, t, nw) {
  envGlowSprites();
  g.save();
  for (const ff of ENV.fx.fireflies) {
    const x = ff.bx + Math.sin(t * ff.sp + ff.ph) * ff.ax + Math.sin(t * ff.sp * 0.37 + ff.bl) * ff.ax * 0.4;
    const y = ff.by + Math.cos(t * ff.sp * 0.8 + ff.ph) * ff.ay;
    const glow = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(t * ff.bsp + ff.bl), 2);
    const a = nw * glow;
    const gs = 30 * (0.75 + ff.r * 0.4);
    g.globalAlpha = a * 0.75;
    g.drawImage(GLOW_FIRE, x - gs / 2, y - gs / 2, gs, gs);
    g.globalAlpha = a;
    g.fillStyle = '#f8ffb0';
    g.beginPath(); g.arc(x, y, ff.r, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}
function envDrawRain(g, W, H, dts) {
  const f = ENV.fx;
  g.save();
  g.lineCap = 'round';
  for (const d of f.drops) {
    d.y += d.sp * dts; d.x -= 78 * dts;
    if (d.y > H + 16) { d.y = -18; d.x = Math.random() * (W + 140) - 40; }
    if (d.x < -30) d.x += W + 60;
    g.globalAlpha = d.a;
    g.strokeStyle = '#cfe8ff';
    g.lineWidth = d.lw;
    g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x + 2.2, d.y - d.len); g.stroke();
  }
  f.rippleT += dts;
  while (f.rippleT > 0.028) {
    f.rippleT -= 0.028;
    if (f.ripples.length < 90) f.ripples.push({ x: Math.random() * W, y: H * 0.12 + Math.random() * H * 0.86, life: 0, dur: 0.5 + Math.random() * 0.35, rx: 5 + Math.random() * 6 });
  }
  for (let i = f.ripples.length - 1; i >= 0; i--) {
    const r = f.ripples[i];
    r.life += dts;
    if (r.life >= r.dur) { f.ripples.splice(i, 1); continue; }
    const p = r.life / r.dur;
    const rx = r.rx * (0.35 + p * 0.9), ry = rx * 0.5;
    g.globalAlpha = (1 - p) * 0.62;
    g.strokeStyle = '#d8efff';
    g.lineWidth = 1.1;
    g.beginPath(); g.ellipse(r.x, r.y, rx, ry, 0, 0, Math.PI * 2); g.stroke();
    if (p < 0.4) {
      g.globalAlpha = (1 - p / 0.4) * 0.5;
      g.beginPath(); g.ellipse(r.x, r.y, rx * 0.5, ry * 0.5, 0, 0, Math.PI * 2); g.stroke();
    }
  }
  g.restore();
}
function envDrawSnow(g, W, H, dts) {
  const f = ENV.fx;
  g.save();
  for (const s of f.flakes) {
    s.ph += dts * s.sp;
    s.y += s.vy * dts;
    s.x += (Math.sin(s.ph) * s.sway - 16) * dts;
    if (s.y > H + 8) { s.y = -8; s.x = Math.random() * W; }
    if (s.x < -8) s.x += W + 16; else if (s.x > W + 8) s.x -= W + 16;
    g.globalAlpha = s.a * (0.86 + 0.14 * Math.sin(s.ph * 2));
    g.fillStyle = '#ffffff';
    g.beginPath(); g.arc(s.x, s.y, s.r, 0, Math.PI * 2); g.fill();
    if (s.r > 2.4) { g.globalAlpha *= 0.32; g.beginPath(); g.arc(s.x, s.y, s.r * 1.9, 0, Math.PI * 2); g.fill(); }
  }
  g.restore();
}
function envDrawPetals(g, W, H, dts) {
  const f = ENV.fx;
  g.save();
  for (const p of f.petals) {
    p.ph += dts * p.sp; p.rot += p.vr * dts;
    p.y += p.vy * dts; p.x += (Math.sin(p.ph) * p.sway - 30) * dts;
    if (p.y > H + 10) { p.y = -10; p.x = Math.random() * W; }
    if (p.x < -12) p.x += W + 24; else if (p.x > W + 12) p.x -= W + 24;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.rot);
    g.scale(1, 0.52 + 0.3 * Math.sin(p.ph * 1.7));
    g.globalAlpha = p.a;
    g.fillStyle = p.c;
    g.beginPath(); g.ellipse(0, 0, p.s, p.s * 0.78, 0, 0, Math.PI * 2); g.fill();
    g.globalAlpha = p.a * 0.5;
    g.fillStyle = '#f48fb1';
    g.beginPath(); g.ellipse(0, 0, p.s * 0.45, p.s * 0.3, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  g.restore();
}
function envDrawLeaves(g, W, H, dts) {
  const f = ENV.fx;
  g.save();
  for (const l of f.leaves) {
    l.ph += dts * l.sp; l.rot += l.vr * dts;
    l.y += l.vy * dts; l.x += (Math.sin(l.ph) * l.sway - 34) * dts;
    if (l.y > H + 12) { l.y = -12; l.x = Math.random() * W; }
    if (l.x < -14) l.x += W + 28; else if (l.x > W + 14) l.x -= W + 28;
    g.save();
    g.translate(l.x, l.y);
    g.rotate(l.rot);
    g.scale(1, 0.55 + 0.35 * Math.sin(l.ph * 1.5));
    g.globalAlpha = l.a;
    g.fillStyle = l.c;
    g.beginPath();
    g.moveTo(-l.s, 0);
    g.quadraticCurveTo(0, -l.s * 0.85, l.s, 0);
    g.quadraticCurveTo(0, l.s * 0.85, -l.s, 0);
    g.fill();
    g.globalAlpha = l.a * 0.55;
    g.strokeStyle = '#7a3b18';
    g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(-l.s * 0.85, 0); g.lineTo(l.s * 0.85, 0); g.stroke();
    g.restore();
  }
  g.restore();
}
function envDrawSparks(g, t) {
  const f = ENV.fx;
  g.save();
  g.lineCap = 'round';
  for (const sp of f.sparks) {
    const tw = Math.pow(0.5 + 0.5 * Math.sin(t * sp.sp + sp.ph), 2);
    if (tw < 0.08) continue;
    const sz = sp.s * (0.7 + tw * 0.7);
    g.globalAlpha = tw * 0.9;
    g.strokeStyle = '#fffbe0';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(sp.x - sz, sp.y); g.lineTo(sp.x + sz, sp.y);
    g.moveTo(sp.x, sp.y - sz); g.lineTo(sp.x, sp.y + sz);
    g.stroke();
    g.globalAlpha = tw;
    g.fillStyle = '#fffef2';
    g.beginPath(); g.arc(sp.x, sp.y, Math.max(0.8, sp.s * 0.28), 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

/* 매 프레임 — 장면 위에 시간대 색조·별·달·불빛·날씨 파티클을 그린다 (화면 공간) */
function envFrame(ts, dt, rect, dpr, left, top) {
  const W = rect.width, H = rect.height;
  if (!W || !H) return;
  const vis = envCurrentVisuals();
  ENV.vis = vis;
  const f = ENV.fx;
  if (f.w !== W || f.h !== H || f.kind !== ENV.weather) envSeedFx(W, H);
  const g = screenCtx;
  const t = ts / 1000;
  const dts = Math.min(0.05, Math.max(0, dt) / 1000);
  const zoom = S.zoom || 1;
  const nw = vis.night || 0, sw = vis.sunset || 0, mw = vis.morning || 0, dw = vis.day || 0;
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.imageSmoothingEnabled = true;

  // 1) 시간대 색조 — 미리 구워 둔 세로 그라데이션 스트립을 drawImage 로 빠르게 (매 프레임 그라데이션 계산 X)
  const [tr, tg, tb] = vis.tint;
  if (vis.alpha > 0.06) {
    const a0 = Math.round(tr), a1 = Math.round(tg), a2 = Math.round(tb);
    const key = a0 + ',' + a1 + ',' + a2 + ',' + vis.alpha.toFixed(3);
    if (ENV_TINT_CACHE.key !== key) {
      const cv = document.createElement('canvas'); cv.width = 1; cv.height = 64;
      const x = cv.getContext('2d');
      const grd = x.createLinearGradient(0, 0, 0, 64);
      grd.addColorStop(0, `rgba(${a0},${a1},${a2},${(vis.alpha * 1.06).toFixed(3)})`);
      grd.addColorStop(0.55, `rgba(${a0},${a1},${a2},${(vis.alpha * 0.86).toFixed(3)})`);
      grd.addColorStop(1, `rgba(${a0},${a1},${a2},${(vis.alpha * 0.6).toFixed(3)})`);
      x.fillStyle = grd; x.fillRect(0, 0, 64, 64);
      ENV_TINT_CACHE.key = key; ENV_TINT_CACHE.cv = cv;
    }
    const prevSm = g.imageSmoothingEnabled;
    g.imageSmoothingEnabled = false;
    g.drawImage(ENV_TINT_CACHE.cv, 0, 0, W, H);
    g.imageSmoothingEnabled = prevSm;
  }
  envGlowSprites();
  if (sw > 0.02) {
    const R = Math.max(W, H) * 0.8;
    g.globalAlpha = Math.min(1, sw);
    g.drawImage(GLOW_SUNSET, W * 0.86 - R, H * 0.16 - R, R * 2, R * 2);
  }
  if (mw > 0.02) {
    const R = Math.max(W, H) * 0.72;
    g.globalAlpha = Math.min(1, mw);
    g.drawImage(GLOW_MORNING, W * 0.12 - R, H * 0.1 - R, R * 2, R * 2);
  }
  if (dw > 0.02 && ENV.weather === 'clear') {
    const R = Math.max(W, H) * 0.7;
    g.globalAlpha = Math.min(1, dw);
    g.drawImage(GLOW_DAY, W * 0.5 - R, H * 0.02 - R, R * 2, R * 2);
  }
  g.globalAlpha = 1;
  if (ENV.weather === 'rain') { g.fillStyle = `rgba(34,52,78,${(0.13 + nw * 0.1).toFixed(3)})`; g.fillRect(0, 0, W, H); }
  else if (ENV.weather === 'snow' && nw > 0.15) { g.fillStyle = `rgba(210,226,244,${(0.05 + nw * 0.05).toFixed(3)})`; g.fillRect(0, 0, W, H); }

  // 2) 별밤 — 별·달·집 창문 불빛·호롱·반딧불
  if (nw > 0.03) {
    envDrawStars(g, W, H, t, nw);
    envDrawMoon(g, W, H, t, nw);
  }
  // 해 질 무렵(노을)에도 가로등·온실·꾸미기 조명이 은은하게 켜진다
  const lightW = Math.max(nw, sw * 0.82);
  if (lightW > 0.05) {
    envDrawNightLights(g, W, H, t, lightW, left, top, zoom);
    if (nw > 0.05) envDrawFireflies(g, t, nw);
  }

  // 3) 날씨 파티클
  if (ENV.weather === 'rain') envDrawRain(g, W, H, dts);
  else if (ENV.weather === 'snow') envDrawSnow(g, W, H, dts);
  else if (ENV.weather === 'blossom') envDrawPetals(g, W, H, dts);
  else if (ENV.weather === 'autumn') envDrawLeaves(g, W, H, dts);
  else if (ENV.weather === 'clear') envDrawSparks(g, t);
  g.restore();
}

function initEnvUi() {
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
  on('#wpAllow', 'click', () => { envHidePrompt(true); weatherOptInFlow(); });
  on('#wpSkip', 'click', () => {
    envHidePrompt(true);
    ENV.optIn = 'skipped';
    envSave(); envApply();
    toast('계절 기본 날씨로 보여 줄게요. ⚙️ 설정에서 언제든 켤 수 있어요.', '');
  });
  on('#envBadge', 'click', () => { if (S.me) { closeAllPanels(); openSettings(); } });
  on('#setWeather', 'change', e => setWeatherMode(e.target.value, true));
  on('#setTime', 'change', e => setTimeMode(e.target.value, true));
  on('#weatherOptIn', 'click', () => weatherOptInFlow());
  on('#weatherOptOut', 'click', () => weatherOptOutFlow());
  $$('#sfxPreview [data-sfx]').forEach(b => {
    b.addEventListener('click', () => {
      const n = b.dataset.sfx;
      if (n === 'step') sfxPlay('step', 'p'); else sfxPlay(n);
    });
  });
}

/* =========================================================
   🎵 오디오 — BGM 4종(시간·날씨 자동 전환 / 직접 선택) + Web Audio 효과음
   ========================================================= */
const AUDIO = {
  unlocked: false, ctx: null, master: null, bgmGain: null, sfxGain: null,
  el: null, srcNode: null, current: null, noiseBuf: null,
  cfg: { bgmOn: true, sfxOn: true, bgmVol: 0.6, sfxVol: 0.7, track: 'auto', muted: false },
  lastStep: 0, lastToast: 0, lastClick: 0,
  tracks: {
    sunny: '/assets/audio/bgm_sunny.mp3',
    sunset: '/assets/audio/bgm_sunset.mp3',
    rain: '/assets/audio/bgm_rain.mp3',
    night: '/assets/audio/bgm_night.mp3'
  }
};
const BGM_TRACK_NAMES = { auto: '자동 (시간·날씨)', sunny: '화사한 낮 — 온실 마을', sunset: '따뜻한 노을 — 어쿠스틱', rain: '차분한 비 — 뮤직박스', night: '별빛 밤 — 자장가' };

function audioLoad() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_AUDIO) || 'null');
    if (!raw || typeof raw !== 'object') return;
    const c = AUDIO.cfg;
    if (typeof raw.bgmOn === 'boolean') c.bgmOn = raw.bgmOn;
    if (typeof raw.sfxOn === 'boolean') c.sfxOn = raw.sfxOn;
    if (Number.isFinite(raw.bgmVol)) c.bgmVol = clamp(raw.bgmVol, 0, 1);
    if (Number.isFinite(raw.sfxVol)) c.sfxVol = clamp(raw.sfxVol, 0, 1);
    if (['auto', 'sunny', 'sunset', 'rain', 'night'].includes(raw.track)) c.track = raw.track;
    if (typeof raw.muted === 'boolean') c.muted = raw.muted;
  } catch (e) { /* 저장소를 쓸 수 없는 환경 */ }
}
function audioSave() {
  try { localStorage.setItem(STORAGE_AUDIO, JSON.stringify(AUDIO.cfg)); } catch (e) { /* 저장소를 쓸 수 없는 환경 */ }
}
function audioUpdateUi() {
  const c = AUDIO.cfg;
  const btn = $('#btnMute');
  if (btn) {
    const silent = c.muted || (!c.bgmOn && !c.sfxOn);
    btn.classList.toggle('off', silent);
    btn.setAttribute('aria-pressed', String(!!c.muted));
    btn.title = c.muted ? '소리 켜기' : '소리 끄기';
    btn.setAttribute('aria-label', btn.title);
    const ic = $('#muteIcon'); if (ic) ic.textContent = silent ? '🔇' : '🔊';
  }
  const sb = $('#setBgm'); if (sb && sb.value !== c.track) sb.value = c.track;
  const bgmOn = $('#setBgmOn'); if (bgmOn) bgmOn.checked = !!c.bgmOn;
  const sfxOn = $('#setSfxOn'); if (sfxOn) sfxOn.checked = !!c.sfxOn;
  const bv = $('#setBgmVol'); if (bv) bv.value = String(Math.round(c.bgmVol * 100));
  const sv = $('#setSfxVol'); if (sv) sv.value = String(Math.round(c.sfxVol * 100));
  const bvl = $('#setBgmVolVal'); if (bvl) bvl.textContent = `${Math.round(c.bgmVol * 100)}%`;
  const svl = $('#setSfxVolVal'); if (svl) svl.textContent = `${Math.round(c.sfxVol * 100)}%`;
}
function audioCtx() {
  if (AUDIO.ctx) return AUDIO.ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC();
    AUDIO.ctx = ctx;
    AUDIO.master = ctx.createGain();
    AUDIO.master.gain.value = 1;
    AUDIO.master.connect(ctx.destination);
    AUDIO.bgmGain = ctx.createGain();
    AUDIO.bgmGain.gain.value = 0;
    AUDIO.bgmGain.connect(AUDIO.master);
    AUDIO.sfxGain = ctx.createGain();
    AUDIO.sfxGain.gain.value = AUDIO.cfg.sfxVol;
    AUDIO.sfxGain.connect(AUDIO.master);
    const len = Math.floor(ctx.sampleRate * 0.8);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    AUDIO.noiseBuf = buf;
  } catch (e) { AUDIO.ctx = null; }
  return AUDIO.ctx;
}
function safePlay(el) {
  try {
    const p = el.play();
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* 재생 실패는 게임을 막지 않는다 */ }
}
function audioEnsureBgmEl() {
  if (AUDIO.el) return;
  let el;
  try { el = new Audio(); } catch (e) { return; }
  el.preload = 'auto';
  el.loop = true;
  el.volume = 1;
  el.addEventListener('error', () => { /* 곡을 못 읽어도 게임은 계속 */ });
  AUDIO.el = el;
  const ctx = AUDIO.ctx;
  if (ctx && ctx.createMediaElementSource) {
    try {
      AUDIO.srcNode = ctx.createMediaElementSource(el);
      AUDIO.srcNode.connect(AUDIO.bgmGain);
    } catch (e) { AUDIO.srcNode = null; }
  }
}
function audioUnlock() {
  if (AUDIO.unlocked) {
    if (AUDIO.ctx && AUDIO.ctx.state === 'suspended') {
      try { const p = AUDIO.ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* 무시 */ }
    }
    return;
  }
  AUDIO.unlocked = true;
  const ctx = audioCtx();
  if (ctx && ctx.state === 'suspended') {
    try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* 무시 */ }
  }
  audioEnsureBgmEl();
  AUDIO.current = null;
  audioApplyVolumes();
  audioSwitchTrack(audioResolveTrack(), true);
  audioUpdateUi();
}
function audioShouldPlay() { const c = AUDIO.cfg; return !!(c.bgmOn && !c.muted); }
function audioResolveTrack() {
  const sel = AUDIO.cfg.track;
  if (sel !== 'auto' && AUDIO.tracks[sel]) return sel;
  if (ENV.weather === 'rain') return 'rain';
  if (ENV.phase === 'night') return 'night';
  if (ENV.phase === 'sunset') return 'sunset';
  return 'sunny';
}
function audioSwitchTrack(key, force) {
  if (!AUDIO.tracks[key]) return;
  if (!AUDIO.unlocked) { AUDIO.current = key; return; }
  audioEnsureBgmEl();
  const el = AUDIO.el;
  if (!el) return;
  const same = AUDIO.current === key && typeof el.src === 'string' && el.src.indexOf('/assets/audio/' + key) !== -1;
  if (same && !force) {
    if (audioShouldPlay() && el.paused) safePlay(el);
    audioApplyVolumes();
    return;
  }
  AUDIO.current = key;
  try { el.src = AUDIO.tracks[key]; el.currentTime = 0; } catch (e) { /* 무시 */ }
  if (audioShouldPlay()) safePlay(el);
  audioApplyVolumes(true);
}
function audioApplyVolumes(fade) {
  if (!AUDIO.unlocked) { audioUpdateUi(); return; }
  const c = AUDIO.cfg;
  const bgmT = audioShouldPlay() ? c.bgmVol * 0.9 : 0;
  const sfxT = (c.sfxOn && !c.muted) ? c.sfxVol : 0;
  const ctx = AUDIO.ctx;
  if (ctx && AUDIO.bgmGain && AUDIO.sfxGain) {
    try {
      const t = ctx.currentTime;
      if (fade) {
        AUDIO.bgmGain.gain.cancelScheduledValues(t);
        AUDIO.bgmGain.gain.setValueAtTime(0, t);
        AUDIO.bgmGain.gain.linearRampToValueAtTime(bgmT, t + 0.5);
      } else {
        AUDIO.bgmGain.gain.setTargetAtTime(bgmT, t, 0.04);
      }
      AUDIO.sfxGain.gain.setTargetAtTime(sfxT, t, 0.03);
    } catch (e) { /* 무시 */ }
  }
  try { if (typeof syncFireworksSound === 'function') syncFireworksSound(); } catch (e) { /* 무시 */ }
  const el = AUDIO.el;
  if (el) {
    if (!AUDIO.srcNode) el.volume = clamp(bgmT, 0, 1);
    if (!el.getAttribute('src')) { /* 아직 곡을 고르지 않음 */ }
    else if (bgmT <= 0.0001) { if (!el.paused) { try { el.pause(); } catch (e) { /* 무시 */ } } }
    else if (el.paused) safePlay(el);
  }
  audioUpdateUi();
}
function audioHandleEnvChange() {
  if (!AUDIO.cfg) return;
  if (AUDIO.cfg.track === 'auto') audioSwitchTrack(audioResolveTrack());
  audioUpdateUi();
}
function setBgmTrack(sel, announce) {
  if (!['auto', 'sunny', 'sunset', 'rain', 'night'].includes(sel)) sel = 'auto';
  AUDIO.cfg.track = sel;
  audioSave();
  if (!AUDIO.unlocked) audioUnlock();
  audioSwitchTrack(audioResolveTrack(), true);
  audioUpdateUi();
  if (announce) toast(`🎵 BGM · ${BGM_TRACK_NAMES[sel]}`, 'good');
}
function setBgmOn(on) {
  AUDIO.cfg.bgmOn = !!on;
  audioSave();
  if (AUDIO.cfg.bgmOn && !AUDIO.unlocked) audioUnlock();
  else { if (AUDIO.cfg.bgmOn) audioSwitchTrack(audioResolveTrack()); audioApplyVolumes(); }
  audioUpdateUi();
}
function setSfxOn(on) {
  AUDIO.cfg.sfxOn = !!on;
  audioSave();
  if (AUDIO.cfg.sfxOn && !AUDIO.unlocked) audioUnlock();
  else audioApplyVolumes();
  if (AUDIO.cfg.sfxOn) sfxPlay('coin');
  audioUpdateUi();
}
function setBgmVol(v) { AUDIO.cfg.bgmVol = clamp(Number(v) || 0, 0, 1); audioSave(); audioApplyVolumes(); audioUpdateUi(); }
function setSfxVol(v) { AUDIO.cfg.sfxVol = clamp(Number(v) || 0, 0, 1); audioSave(); audioApplyVolumes(); audioUpdateUi(); }
function toggleMute() {
  AUDIO.cfg.muted = !AUDIO.cfg.muted;
  audioSave();
  if (!AUDIO.cfg.muted) {
    if (!AUDIO.unlocked) audioUnlock();
    else { audioSwitchTrack(audioResolveTrack()); audioApplyVolumes(); }
  } else audioApplyVolumes();
  audioUpdateUi();
  toast(AUDIO.cfg.muted ? '🔇 소리를 껐어요' : '🔊 소리를 켰어요', '');
}

/* BGM 즉시 정지 공통 규칙 — 뒤로가기·앱 전환·화면 끄기·탭 전환에서 즉시 멈추고,
   돌아오면 켜 둔 소리 설정대로 다시 재생한다. (안드로이드 껍데기도 pagehide·visibilitychange 를
   보내고 AUDIO 를 직접 멈추지만, 웹·브라우저에서도 같은 규칙이 지켜지도록 여기서 한 번 더 잠근다) */
function audioPauseNow() {
  try { if (AUDIO.el && !AUDIO.el.paused) AUDIO.el.pause(); } catch (e) { /* 무시 */ }
  try { if (AUDIO.ctx && AUDIO.ctx.state === 'running') AUDIO.ctx.suspend(); } catch (e) { /* 무시 */ }
  try { if (window.PorongV3UI && window.PorongV3UI.pauseAudio) window.PorongV3UI.pauseAudio(); } catch (e) { /* 무시 */ }
  try { if (window.FW && FW.sfx && FW.sfx.ctx && FW.sfx.ctx.state === 'running') FW.sfx.ctx.suspend(); } catch (e) { /* 무시 */ }
}
function audioResumeIfAllowed() {
  if (!AUDIO.unlocked) return;
  try { if (AUDIO.ctx && AUDIO.ctx.state === 'suspended') { const pr = AUDIO.ctx.resume(); if (pr && pr.catch) pr.catch(() => {}); } } catch (e) { /* 무시 */ }
  try { if (audioShouldPlay()) { audioEnsureBgmEl(); if (AUDIO.el && AUDIO.el.paused) safePlay(AUDIO.el); audioApplyVolumes(); } } catch (e) { /* 무시 */ }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) audioPauseNow(); else audioResumeIfAllowed(); });
window.addEventListener('pagehide', audioPauseNow);
window.addEventListener('beforeunload', audioPauseNow);
window.addEventListener('blur', audioPauseNow);
window.addEventListener('focus', audioResumeIfAllowed);
window.addEventListener('pageshow', audioResumeIfAllowed);

/* ---------- Web Audio 합성 효과음 (외부 파일 없이 즉시 재생) ---------- */
function sfxTone(o) {
  const ctx = AUDIO.ctx;
  if (!ctx) return;
  const t0 = ctx.currentTime + (o.at || 0);
  const dur = o.dur || 0.15;
  const vol = o.vol == null ? 0.15 : o.vol;
  const att = o.attack == null ? 0.006 : o.attack;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(Math.max(30, o.freq), t0);
  if (o.freq2) {
    try { osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.freq2), t0 + dur); } catch (e) { /* 무시 */ }
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + att);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain);
  gain.connect(AUDIO.sfxGain);
  osc.start(t0);
  osc.stop(t0 + dur + 0.04);
}
function sfxNoise(o) {
  const ctx = AUDIO.ctx;
  if (!ctx || !AUDIO.noiseBuf) return;
  const t0 = ctx.currentTime + (o.at || 0);
  const dur = o.dur || 0.08;
  const vol = o.vol == null ? 0.08 : o.vol;
  const src = ctx.createBufferSource();
  src.buffer = AUDIO.noiseBuf;
  const filt = ctx.createBiquadFilter();
  filt.type = o.filter || 'lowpass';
  filt.frequency.setValueAtTime(Math.max(60, o.freq || 800), t0);
  if (o.freq2) {
    try { filt.frequency.exponentialRampToValueAtTime(Math.max(60, o.freq2), t0 + dur); } catch (e) { /* 무시 */ }
  }
  if (o.q) filt.Q.value = o.q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filt);
  filt.connect(gain);
  gain.connect(AUDIO.sfxGain);
  src.start(t0, Math.random() * 0.4, dur + 0.05);
}
const SFX = {
  click() { sfxTone({ type: 'triangle', freq: 880, freq2: 660, dur: 0.055, vol: 0.085 }); },
  modalOpen() { sfxTone({ type: 'sine', freq: 520, freq2: 780, dur: 0.14, vol: 0.11 }); },
  modalClose() { sfxTone({ type: 'sine', freq: 620, freq2: 420, dur: 0.12, vol: 0.09 }); },
  step(surface) {
    const now = performance.now();
    if (now - AUDIO.lastStep < 125) return;
    AUDIO.lastStep = now;
    const p = 0.9 + Math.random() * 0.2;
    if (surface === 'p') {
      sfxTone({ type: 'triangle', freq: 240 * p, freq2: 170 * p, dur: 0.085, vol: 0.15 });
      sfxNoise({ filter: 'bandpass', freq: 700 * p, dur: 0.05, vol: 0.05, q: 1.2 });
    } else if (surface === 's' || surface === 'd') {
      sfxNoise({ filter: 'highpass', freq: 1100 * p, dur: 0.045, vol: 0.055 });
      sfxTone({ type: 'sine', freq: 150 * p, freq2: 90 * p, dur: 0.05, vol: 0.065 });
    } else {
      sfxNoise({ filter: 'lowpass', freq: 620 * p, dur: 0.075, vol: 0.07 });
      sfxTone({ type: 'sine', freq: 120 * p, freq2: 80 * p, dur: 0.05, vol: 0.045 });
    }
  },
  harvest() {
    sfxTone({ type: 'sine', freq: 520, freq2: 980, dur: 0.12, vol: 0.19 });
    sfxTone({ type: 'triangle', freq: 1320, dur: 0.12, vol: 0.11, at: 0.06 });
  },
  coin() {
    sfxTone({ type: 'triangle', freq: 988, dur: 0.09, vol: 0.13 });
    sfxTone({ type: 'triangle', freq: 1319, dur: 0.18, vol: 0.13, at: 0.075 });
  },
  plant() {
    sfxNoise({ filter: 'lowpass', freq: 700, freq2: 260, dur: 0.14, vol: 0.11 });
    sfxTone({ type: 'sine', freq: 330, freq2: 520, dur: 0.1, vol: 0.075, at: 0.05 });
  },
  water() {
    for (let i = 0; i < 3; i++) sfxTone({ type: 'sine', freq: 740 - i * 70, freq2: 1180 - i * 80, dur: 0.09, vol: 0.085, at: i * 0.07 });
    sfxNoise({ filter: 'bandpass', freq: 1800, dur: 0.22, vol: 0.038, q: 1.4 });
  },
  till() {
    sfxNoise({ filter: 'lowpass', freq: 420, dur: 0.14, vol: 0.15 });
    sfxTone({ type: 'sine', freq: 130, freq2: 70, dur: 0.14, vol: 0.15 });
  },
  build() {
    sfxTone({ type: 'sine', freq: 170, freq2: 58, dur: 0.24, vol: 0.28 });
    sfxNoise({ filter: 'lowpass', freq: 320, freq2: 120, dur: 0.16, vol: 0.17 });
    sfxTone({ type: 'triangle', freq: 520, freq2: 380, dur: 0.08, vol: 0.065, at: 0.03 });
  },
  breed() {
    [523, 659, 784, 1047].forEach((f, i) => sfxTone({ type: 'triangle', freq: f, dur: 0.16, vol: 0.1, at: i * 0.055 }));
  },
  fanfare() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => sfxTone({ type: 'triangle', freq: f, dur: i === 4 ? 0.42 : 0.16, vol: 0.12, at: i * 0.085 }));
    sfxTone({ type: 'sine', freq: 1568, dur: 0.35, vol: 0.065, at: 0.42 });
  },
  fail() {
    sfxTone({ type: 'sine', freq: 440, freq2: 294, dur: 0.2, vol: 0.095 });
    sfxTone({ type: 'sine', freq: 294, freq2: 220, dur: 0.22, vol: 0.095, at: 0.16 });
  },
  stamp() {
    sfxTone({ type: 'sine', freq: 150, freq2: 60, dur: 0.2, vol: 0.3 });
    sfxNoise({ filter: 'lowpass', freq: 500, dur: 0.08, vol: 0.14 });
    sfxTone({ type: 'triangle', freq: 880, dur: 0.16, vol: 0.075, at: 0.09 });
  },
  claim() {
    [659, 880, 1175].forEach((f, i) => sfxTone({ type: 'triangle', freq: f, dur: 0.18, vol: 0.11, at: i * 0.07 }));
    sfxTone({ type: 'sine', freq: 1760, dur: 0.22, vol: 0.055, at: 0.21 });
  },
  dialogue() { sfxTone({ type: 'sine', freq: 520, freq2: 760, dur: 0.12, vol: 0.1 }); },
  choice() { sfxTone({ type: 'triangle', freq: 760, dur: 0.07, vol: 0.095 }); },
  affUp() { [523, 659, 784].forEach((f, i) => sfxTone({ type: 'triangle', freq: f, dur: 0.15, vol: 0.095, at: i * 0.06 })); },
  affDown() { [494, 392, 294].forEach((f, i) => sfxTone({ type: 'sine', freq: f, dur: 0.18, vol: 0.095, at: i * 0.08 })); },
  toastGood() {
    sfxTone({ type: 'sine', freq: 880, dur: 0.1, vol: 0.055 });
    sfxTone({ type: 'sine', freq: 1175, dur: 0.16, vol: 0.055, at: 0.07 });
  },
  toastBad() { sfxTone({ type: 'sine', freq: 330, freq2: 247, dur: 0.18, vol: 0.065 }); },
  toast() { sfxTone({ type: 'sine', freq: 660, dur: 0.09, vol: 0.045 }); }
};
function sfxPlay(name, arg) {
  if (!AUDIO.unlocked || !AUDIO.ctx || !AUDIO.cfg.sfxOn || AUDIO.cfg.muted) return;
  if (AUDIO.ctx.state === 'suspended') {
    try { const p = AUDIO.ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* 무시 */ }
    if (name !== 'click') return;
  }
  const fn = SFX[name];
  if (!fn) return;
  try { fn(arg); } catch (e) { /* 오디오 실패는 게임을 막지 않는다 */ }
}
function audioInit() {
  audioLoad();
  audioUpdateUi();
  const unlock = () => audioUnlock();
  window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
  window.addEventListener('keydown', unlock, { capture: true });
  window.addEventListener('touchstart', unlock, { capture: true, passive: true });
  // 버튼·탭 클릭 효과음 (한 곳에서 위임)
  document.addEventListener('click', e => {
    const t = e.target;
    const el = t && t.closest ? t.closest('button, .theme-card, .ui-theme-card, .gh-plot, .gh-coll-cell, .tool, .place-btn, [role="button"]') : null;
    if (!el || el.disabled) return;
    const now = performance.now();
    if (now - AUDIO.lastClick < 35) return;
    AUDIO.lastClick = now;
    sfxPlay('click');
  }, true);
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
  on('#btnMute', 'click', () => toggleMute());
  on('#setBgm', 'change', e => setBgmTrack(e.target.value, true));
  on('#setBgmOn', 'change', e => setBgmOn(e.target.checked));
  on('#setSfxOn', 'change', e => setSfxOn(e.target.checked));
  on('#setBgmVol', 'input', e => setBgmVol(Number(e.target.value) / 100));
  on('#setSfxVol', 'input', e => setSfxVol(Number(e.target.value) / 100));
}

/* ?room=CODE — 테스트용 방 코드 입장 호환 (로비 고급 옵션에 채워 두고 펼쳐 둔다) */
function initRoomParam() {
  try {
    const params = new URLSearchParams(location.search);
    const room = String(params.get('room') || '').trim().toUpperCase();
    if (!room) return;
    const inp = $('#roomCode');
    if (inp) inp.value = room;
    const det = $('#roomAdv');
    if (det) det.open = true;
    // 초대 링크(?room=CODE)로 들어온 경우에만 로비의 방 코드 칸을 노출한다
    const scr = $('#joinScreen');
    if (scr) scr.classList.add('room-link');
    lobbyProfile.room = room;
  } catch (e) { /* ignore */ }
}

/* =========================================================
   Phase 9 — 신규 6종 기능 (클라이언트)
   🎣 포롱 낚시 일지 · 🏡 마을 명성/꾸미기 · 🦋 계절 생물 도감
   🏗️ 함께 짓는 랜드마크 · 🎨 광장 벽화 · 🎵 포롱 가든 비트
   ========================================================= */

/* ---------- 기능 메타(/api/meta) 로드 ---------- */
let _metaPromise = null;
function loadFeatureMeta(force) {
  if (S.meta && !force) return Promise.resolve(S.meta);
  if (_metaPromise && !force) return _metaPromise;
  _metaPromise = fetch('/api/meta').then(r => r.json()).then(m => {
    if (m && m.ok) {
      S.meta = m;
      if ($('#mNature')?.classList.contains('open')) renderNature();
      if ($('#decorDrawer')?.classList.contains('open')) renderDecorDrawer();
      if ($('#mLandmark')?.classList.contains('open')) renderLandmark();
      if ($('#mMural')?.classList.contains('open')) renderMural();
      if ($('#mBeat')?.classList.contains('open')) renderBeat();
      if ($('#mShop')?.classList.contains('open') && shopTab === 'fish') renderShop('fish');
      if ($('#mMarket')?.classList.contains('open')) renderMarket();
      maybeRefreshCreatures(true);
    }
    return S.meta;
  }).catch(() => null);
  return _metaPromise;
}

/* ---------- 🏅 HUD 명성 배지 ---------- */
const REP_LEVEL_FALLBACK = [
  { level: 1, min: 0, title: '새싹 살림꾼', unlocks: [] },
  { level: 2, min: 40, title: '정원 손님', unlocks: [{ emoji: '🪴', name: '화분대' }, { emoji: '🐦', name: '새집' }] },
  { level: 3, min: 100, title: '살림 초보', unlocks: [{ emoji: '🏮', name: '가로등' }] },
  { level: 4, min: 180, title: '동네 살림꾼', unlocks: [{ emoji: '🌾', name: '허수아비' }] },
  { level: 5, min: 280, title: '마을 살림꾼', unlocks: [{ emoji: '🧺', name: '피크닉 매트' }] },
  { level: 6, min: 420, title: '살림 달인', unlocks: [{ emoji: '🌺', name: '꽃 아치' }] },
  { level: 7, min: 600, title: '온실 명인', unlocks: [{ emoji: '📮', name: '포롱 우체통' }] },
  { level: 8, min: 820, title: '마을 명인', unlocks: [{ emoji: '🛝', name: '정원 그네' }] },
  { level: 9, min: 1100, title: '살림 장인', unlocks: [{ emoji: '⛲', name: '꽃분수' }] },
  { level: 10, min: 1500, title: '포롱 살림 장인', unlocks: [{ emoji: '🗼', name: '별빛 등대' }, { emoji: '🌈', name: '무지개 아치' }] }
];
const REP_REWARD_FALLBACK = { 2:{coins:150,flowerSeeds:2,rareSeeds:0}, 3:{coins:250,flowerSeeds:2,rareSeeds:1}, 4:{coins:320,flowerSeeds:3,rareSeeds:0}, 5:{coins:420,flowerSeeds:3,rareSeeds:1}, 6:{coins:550,flowerSeeds:4,rareSeeds:2}, 7:{coins:700,flowerSeeds:4,rareSeeds:2}, 8:{coins:850,flowerSeeds:5,rareSeeds:2}, 9:{coins:1050,flowerSeeds:5,rareSeeds:3}, 10:{coins:1500,flowerSeeds:6,rareSeeds:4} };
function repRewardText(rw) {
  if (!rw) return '';
  const bits = [];
  if (rw.coins) bits.push(`🪙 ${rw.coins}`);
  if (rw.flowerSeeds) bits.push(`🌸 꽃씨 ${rw.flowerSeeds}`);
  if (rw.rareSeeds) bits.push(`✨ 희귀 씨앗 ${rw.rareSeeds}`);
  return bits.join(' · ');
}
function renderReputationModal() {
  const body = $('#repBody');
  if (!body) return;
  const rep = S.me?.rep || { level: 1, score: 0, title: '새싹 살림꾼', next: { level: 2, min: 40, title: '정원 손님', remaining: 40 }, progressPct: 0 };
  const meta = S.meta?.reputation;
  const levels = meta?.levels?.length ? meta.levels : REP_LEVEL_FALLBACK;
  const nextTxt = rep.next ? `다음 Lv.${rep.next.level} ${rep.next.title}까지 ${rep.next.remaining}점 남음` : '최고 레벨 달성! ✨';
  const hero = `<div class="rep-hero"><div class="rep-seal">🏅</div><div class="rep-hero-main"><b>Lv.${rep.level} ${escapeHtml(rep.title || '')}</b><span>현재 ${rep.score}점 · ${escapeHtml(nextTxt)}</span><div class="rep-bar"><i style="width:${Math.max(0, Math.min(100, Number(rep.progressPct) || 0))}%"></i></div></div></div>`;
  const roadmap = levels.map(l => {
    const rw = l.reward || REP_REWARD_FALLBACK[l.level] || null;
    const un = (l.unlocks || []).map(u => `${u.emoji || '🎀'} ${escapeHtml(u.name || '')}`).join(' · ');
    const cur = l.level === rep.level;
    return `<div class="rep-lv-row${cur ? ' on' : ''}${l.level > rep.level ? ' locked' : ''}" data-lv="${l.level}">
      <span class="rl-badge">Lv.${l.level}</span>
      <div class="rl-main"><b>${escapeHtml(l.title || '')}</b><small>${l.min}점부터${un ? ` · 🎀 해금 ${un}` : ''}</small></div>
      <div class="rl-reward">${l.level === 1 ? '시작 레벨' : repRewardText(rw)}</div>
    </div>`;
  }).join('');
  const earn = [['🌾 수확', '+1~3'], ['🎣 낚시', '+2~4'], ['🦋 생물 관찰', '+1~2'], ['📋 의뢰 완료', '+4'], ['💬 NPC 대화·선물', '+1~3'], ['🤝 협동 활동', '+2~10']];
  const earnHtml = earn.map(([k, v]) => `<span class="rep-earn-chip"><b>${k}</b> ${v}점</span>`).join('');
  body.innerHTML = `${hero}<div class="sec-title">📜 레벨 로드맵 · 해금 소품 · 레벨업 보상</div><div class="rep-roadmap" id="repRoadmap">${roadmap}</div><div class="sec-title">✨ 명성 점수 얻는 법</div><div class="rep-earn-grid">${earnHtml}</div>`;
  const foot = $('#repFoot');
  if (foot) foot.textContent = rep.next ? `다음 보상: ${repRewardText(levels.find(l => l.level === rep.next.level)?.reward || REP_REWARD_FALLBACK[rep.next.level])}` : '모든 레벨 보상을 받았어요!';
}
function openReputation() {
  loadFeatureMeta().then(renderReputationModal);
  renderReputationModal();
  openModal('#mReputation');
  sfxPlay('click');
}
function showLevelUpBanner(m) {
  const el = $('#levelUpBanner');
  if (!el) return;
  const lv = (m.levelsUp || []).slice(-1)[0] || m.rep?.level || 1;
  const lvls = S.meta?.reputation?.levels || REP_LEVEL_FALLBACK;
  const info = lvls.find(l => l.level === lv) || {};
  const title = info.title || m.rep?.title || m.title || '';
  const rw = m.rewards || {};
  const un = (m.unlocks || []).map(u => `${u.emoji || '🎀'} ${escapeHtml(u.name || '')}`).join(' · ');
  const rwt = repRewardText(rw);
  el.innerHTML = `<div class="lu-top">🎉 레벨 업! 🏅 Lv.${lv} 달성</div><div class="lu-title">${escapeHtml(title)}</div>${un ? `<div class="lu-unlock">🎀 해금: ${un}</div>` : ''}${rwt ? `<div class="lu-reward">🎁 ${rwt}</div>` : ''}`;
  el.classList.remove('hidden', 'show'); void el.offsetWidth; el.classList.add('show');
  addConfetti(S.pos.x, S.pos.y, 90);
  setTimeout(() => { if (S.me) addConfetti(S.pos.x, S.pos.y, 60); }, 420);
  addFloat(...(() => { const { sx, sy } = tileScreen(S.pos.x, S.pos.y, 0); return [sx, sy - 46]; })(), `🏅 Lv.${lv} 달성!`, '#ffe08a');
  clearTimeout(showLevelUpBanner._t);
  showLevelUpBanner._t = setTimeout(() => el.classList.add('hidden'), 6200);
}
function showGreenhouseUpBanner(m) {
  const el = $('#levelUpBanner');
  if (!el) return;
  const lv = m.level || 1;
  el.innerHTML = `<div class="lu-top">🌈 온실 진화! ${m.auto ? '경험치 가득' : '증축 완료'}</div><div class="lu-title">${m.badge || '🌿'} Lv.${lv} ${escapeHtml(m.name || '')}</div><div class="lu-unlock">🪴 화분 ${m.slots || 0}칸 · ${escapeHtml(m.desc || '')}</div>`;
  el.classList.remove('hidden', 'show'); void el.offsetWidth; el.classList.add('show');
  addConfetti(S.pos.x, S.pos.y, 80);
  setTimeout(() => { if (S.me) addConfetti(S.pos.x, S.pos.y, 50); }, 420);
  const { sx, sy } = tileScreen(GH_CX, GH_CY, 0);
  addFloat(sx, sy - 120, `🌈 온실 Lv.${lv} 진화!`, '#ffe08a');
  clearTimeout(showGreenhouseUpBanner._t);
  showGreenhouseUpBanner._t = setTimeout(() => el.classList.add('hidden'), 6000);
}
function updateRepBadge(pulse) {
  const el = $('#repBadge');
  const rep = S.me?.rep;
  if (!el) return;
  if (!rep) { el.textContent = '🏅 Lv.1'; return; }
  el.innerHTML = `🏅 <b>Lv.${rep.level}</b><span class="rb-title">${escapeHtml(rep.title || '')}</span>`;
  el.title = `마을 명성 Lv.${rep.level} ${rep.title} · ${rep.score}점${rep.next ? ` (다음 Lv.${rep.next.level}까지 ${rep.next.remaining}점)` : ' (최고 레벨!)'}`;
  el.classList.toggle('max', !rep.next);
  if (pulse) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
}

/* ---------- 📖 도감 모달 (🎣 낚시 일지 · 🦋 생물 도감) ---------- */
function openNature(tab) {
  if (tab) S.natureTab = tab;
  loadFeatureMeta();
  renderNature();
  openModal('#mNature');
  sfxPlay('click');
}
function setNatureTab(tab) {
  S.natureTab = tab === 'creatures' ? 'creatures' : 'fish';
  renderNature();
}
function renderNature() {
  $$('#natureTabs .tab').forEach(t => t.classList.toggle('on', t.dataset.ntab === S.natureTab));
  const fp = $('#natureFishPane'), cp = $('#natureCreaturePane');
  if (fp) fp.classList.toggle('hidden', S.natureTab !== 'fish');
  if (cp) cp.classList.toggle('hidden', S.natureTab !== 'creatures');
  renderNatureFish();
  renderNatureCreatures();
  const foot = $('#natureFoot');
  if (foot) foot.textContent = S.natureTab === 'fish'
    ? '물가에서 물 타일을 탭하면 낚시 시작! · 낚싯대는 상점 🎣 낚시 탭에서 구매·강화'
    : '지도에 나타난 생물을 다가가 탭하면 관찰! · 첫 관찰은 꽃씨/희귀 씨앗 보상';
}
function renderNatureFish() {
  const pane = $('#natureFishPane');
  if (!pane) return;
  const fm = S.meta?.fishing;
  if (!fm) { pane.innerHTML = '<p class="muted empty-note">낚시 도감을 불러오는 중이에요…</p>'; return; }
  const f = S.me?.fishing || { rod: 0, caught: {}, bag: {}, speciesCount: 0, totalCaught: 0 };
  const caught = f.caught || {}, bag = f.bag || {};
  const rod = f.rod || 0;
  const curRod = rod > 0 ? fm.rodLevels[rod - 1] : null;
  const cost = rod === 0 ? { action: 'buy', ...fm.rodCost.buy } : rod === 1 ? { action: 'up2', ...fm.rodCost.up2 } : rod === 2 ? { action: 'up3', ...fm.rodCost.up3 } : null;
  const costTxt = cost ? `${cost.coins ? `🪙${cost.coins}` : ''}${cost.wood ? ` 🪵${cost.wood}` : ''}${cost.stone ? ` 🪨${cost.stone}` : ''}` : '';
  const bagRows = Object.entries(bag).filter(([, b]) => b.count > 0).map(([id, b]) => {
    const sp = fm.species.find(s => s.id === id);
    if (!sp) return '';
    return `<div class="fish-bag-row"><span class="fb-emoji">${sp.emoji}</span><b>${escapeHtml(sp.name)}</b><small>×${b.count} · 최고 ${b.bestSize || 0}cm</small><button class="btn tiny green fish-sell-btn" data-fish="${sp.id}" type="button">🐟 ${sp.price}🪙 판매</button></div>`;
  }).join('');
  pane.innerHTML = `
    <div class="fish-top">
      <div class="rod-box">
        <div class="rod-line"><b>${curRod ? `${curRod.emoji} Lv.${curRod.level} ${escapeHtml(curRod.name)}` : '🎣 낚싯대 없음'}</b>
          ${cost ? `<button class="btn tiny green" id="natureRodBtn" data-action="${cost.action}" type="button">${cost.action === 'buy' ? '🛒 구매' : `⬆ Lv.${rod + 1} 강화`} (${costTxt})</button>` : `<span class="rod-max">✨ Lv.${fm.rodMax} 최고!</span>`}
        </div>
        <small class="muted">${curRod ? escapeHtml(curRod.desc) : '상점(🛒)의 🎣 낚시 탭에서 목재+코인으로 1회 구매 · 3단계까지 강화!'}</small>
        <div class="fish-stats"><span>🐟 도감 <b>${f.speciesCount || 0} / ${fm.total}</b></span><span>🎣 총 ${f.totalCaught || 0}마리</span>${f.biggest ? `<span>🏆 최대어 ${f.biggest.emoji} ${escapeHtml(f.biggest.name)} ${f.biggest.size}cm</span>` : ''}</div>
      </div>
      <div class="fish-bag">
        <div class="fb-head"><b>🪣 보관함</b><small class="muted">낚은 물고기 — 판매하거나 주민에게 선물해요</small></div>
        ${bagRows ? `<div class="fish-bag-list">${bagRows}</div>` : '<p class="muted fish-bag-empty">아직 낚은 물고기가 없어요. 물가에서 물 타일을 탭해 찌를 던져 보세요!</p>'}
      </div>
    </div>
    <div class="fish-grid">${fm.species.map(sp => {
      const rec = caught[sp.id];
      const got = rec && rec.count > 0;
      return `<div class="fish-card ${got ? 'got' : 'locked'} r-${sp.rarity}">
        <div class="fc-emoji">${got ? sp.emoji : '❓'}</div>
        <b class="fc-name">${got ? escapeHtml(sp.name) : '???'}</b>
        <small class="fc-rarity" style="color:${sp.rarityColor}">${sp.rarityEmoji} ${sp.rarityLabel}</small>
        <small class="fc-cond">${escapeHtml(sp.conditionText)}</small>
        ${got ? `<small class="fc-rec">기록 ${rec.count}마리 · ${rec.bestSize}cm</small>` : `<small class="fc-rec">${escapeHtml(sp.desc)}</small>`}
      </div>`;
    }).join('')}</div>`;
  const rb = $('#natureRodBtn');
  if (rb) rb.onclick = () => { send({ t: 'rod', action: rb.dataset.action }); sfxPlay('click'); };
  $$('#natureFishPane .fish-sell-btn').forEach(b => { b.onclick = () => { send({ t: 'fish_sell', fishId: b.dataset.fish, n: 1 }); sfxPlay('coin'); }; });
}
function renderNatureCreatures() {
  const pane = $('#natureCreaturePane');
  if (!pane) return;
  const cm = S.meta?.nature;
  if (!cm) { pane.innerHTML = '<p class="muted empty-note">생물 도감을 불러오는 중이에요…</p>'; return; }
  const cr = S.me?.creatures || { seen: {}, speciesCount: 0, total: cm.total, dailyRepeat: { count: 0, cap: 8 } };
  const seen = cr.seen || {};
  pane.innerHTML = `
    <div class="cr-top"><b>🦋 생물 도감 <span class="cr-prog">${cr.speciesCount || 0} / ${cm.total}</span></b>
      <small class="muted">시간대·날씨·계절·타일(꽃밭/풀밭/물가)에 따라 지도에 나타나요 · 오늘 반복 보상 ${cr.dailyRepeat?.count || 0}/${cm.repeatDailyCap}</small></div>
    <div class="cr-grid">${cm.species.map(sp => {
      const rec = seen[sp.id];
      const got = rec && rec.count > 0;
      return `<div class="cr-card ${got ? 'got' : 'locked'} r-${sp.rarity}">
        <div class="cr-emoji">${got ? sp.emoji : '❓'}</div>
        <b class="cr-name">${got ? escapeHtml(sp.name) : '???'}</b>
        <small class="cr-rarity" style="color:${sp.rarityColor}">${sp.rarityEmoji} ${sp.rarityLabel}</small>
        <small class="cr-cond">${escapeHtml(sp.conditionText)}</small>
        <small class="cr-rec">${got ? `관찰 ${rec.count}회 · ${escapeHtml(sp.rewardText)}` : escapeHtml(sp.desc)}</small>
      </div>`;
    }).join('')}</div>`;
}

/* ---------- 🎣 낚시 타이밍 바 ---------- */
function startFishBar(cast) {
  stopFishBar();
  S.fishCast = { ...cast, localStart: serverNow() };
  const bar = $('#fishBar');
  if (!bar) return;
  bar.classList.remove('hidden');
  const zone = $('#fishZone');
  zone.style.left = `${Math.max(0, cast.zoneCenter - cast.zoneHalf) * 100}%`;
  zone.style.width = `${Math.min(1, cast.zoneHalf * 2) * 100}%`;
  const info = $('#fishBarInfo');
  if (info) info.textContent = `${cast.habitat === 'pond' ? '연못' : '개울'} · ${cast.rarityHint || ''} 기운이 느껴져요! 마커가 초록 칸에 왔을 때 멈춰요!`;
  const loop = () => {
    if (!S.fishCast) return;
    const c = S.fishCast;
    const el = (serverNow() - c.localStart) % (c.durationMs * 2);
    const pos = el <= c.durationMs ? el / c.durationMs : 2 - el / c.durationMs;
    const mk = $('#fishMark'); if (mk) mk.style.left = `${clamp(pos, 0, 1) * 100}%`;
    S.fishCast.pos = pos;
    if (serverNow() > c.expiresAt) { stopFishBar(); return; }
    S.fishBarRaf = requestAnimationFrame(loop);
  };
  S.fishBarRaf = requestAnimationFrame(loop);
}
function stopFishBar() {
  S.fishCast = null;
  if (S.fishBarRaf) cancelAnimationFrame(S.fishBarRaf);
  S.fishBarRaf = 0;
  const bar = $('#fishBar'); if (bar) bar.classList.add('hidden');
}
function fishReelNow() {
  if (!S.fishCast || !S.me) return;
  const c = S.fishCast;
  const el = (serverNow() - c.localStart) % (c.durationMs * 2);
  const pos = el <= c.durationMs ? el / c.durationMs : 2 - el / c.durationMs;
  send({ t: 'fish_reel', castId: c.id, pos: clamp(pos, 0, 1) });
  sfxPlay('click');
}
let _fishCardTimer = 0;
function hideFishResultCard() { const el = $('#fishResultCard'); if (el) el.classList.add('hidden'); }
function showFishResultCard(m) {
  const el = $('#fishResultCard'); if (!el) return;
  const f = m.fish || {};
  const rCol = { common: '#6d8b4e', uncommon: '#3f86bd', rare: '#9b63d3', epic: '#e08a2e', legend: '#e0a020' }[f.rarity] || '#7a5430';
  el.className = 'fish-result-card success' + (m.isNew ? ' is-new' : '');
  el.innerHTML = `<button type="button" class="frc-close" aria-label="닫기">✕</button>
    <div class="frc-art"><span class="frc-emoji">${escapeHtml(f.emoji || '🐟')}</span>${m.isNew ? '<span class="frc-new">✨ NEW!</span>' : ''}</div>
    <div class="frc-main"><b class="frc-title">${m.trophy ? '🏆 대물 낚시 성공!' : '🎣 낚시 성공!'}</b>
      <span class="frc-name">${escapeHtml(f.name || '물고기')} <b>${m.size || 0}cm</b></span>
      <span class="frc-rarity" style="--rc:${rCol}">${escapeHtml(f.rarityEmoji || '🐟')} ${escapeHtml(f.rarityLabel || '일반')}${m.isNew ? ' · 🆕 도감 첫 등록!' : ''}</span>
      <small class="frc-reward">🪙+${(m.bonusCoins || 0) + (f.sellPrice || f.price || 0) ? `🪙${f.sellPrice || f.price || 0}${m.bonusCoins ? ` + 🪙${m.bonusCoins}` : ''}` : '도감에 저장'} · 🏅 명성 +${m.isNew ? 6 : 2}</small></div>`;
  el.classList.remove('hidden');
  el.querySelector('.frc-close')?.addEventListener('click', hideFishResultCard);
  if (m.isNew) { const { sx, sy } = tileScreen(S.pos.x, S.pos.y, 0); for (let i = 0; i < 10; i++) addFloat(sx + (Math.random() * 30 - 15), sy - 34 - Math.random() * 20, '✨', '#ffe58a'); }
  clearTimeout(_fishCardTimer); _fishCardTimer = setTimeout(hideFishResultCard, 4200);
}
function showFishFailCard() {
  const el = $('#fishResultCard'); if (!el) return;
  el.className = 'fish-result-card fail';
  el.innerHTML = `<button type="button" class="frc-close" aria-label="닫기">✕</button><div class="frc-art"><span class="frc-emoji">💦</span></div><div class="frc-main"><b class="frc-title">앗! 놓쳤어요</b><span class="frc-name">물고기가 미끼만 물고 도망갔어요!</span><small class="frc-reward">다시 한 번 타이밍을 노려 보세요 🎣</small></div>`;
  el.classList.remove('hidden');
  el.querySelector('.frc-close')?.addEventListener('click', hideFishResultCard);
  clearTimeout(_fishCardTimer); _fishCardTimer = setTimeout(hideFishResultCard, 3200);
}
function waterStandTiles(wx, wy) {
  const out = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const nx = wx + dx, ny = wy + dy;
    if (nx < 0 || ny < 0 || nx >= MAP_N || ny >= MAP_N) continue;
    if (!walkable(nx, ny)) continue;
    out.push([nx, ny]);
  }
  return out;
}
function tapWaterTile(t) {
  if (!S.me) return;
  if (!(S.me.fishing?.rod > 0)) {
    toast('🎣 낚싯대가 없어요! 🛒 상점의 🎣 낚시 탭에서 목재+코인으로 구매해 보세요.', 'bad');
    openShopModal('fish');
    return;
  }
  const stands = waterStandTiles(t.x, t.y);
  if (!stands.length) { blockedToast(); return; }
  walkToTarget([[t.x, t.y]], stands, () => {
    const env = envEffective();
    send({ t: 'fish_cast', phase: env.phase, weather: env.weather, season: envSeason(new Date()) });
  });
}
function drawFishCast(ts) {
  const c = S.fishCast;
  if (!c || !c.water) return;
  const z = T.heights[idxOf(c.water.x, c.water.y)] || 0;
  const { sx, sy } = tileScreen(c.water.x, c.water.y, z);
  const { sx: px, sy: py } = tileScreen(S.pos.x, S.pos.y, 0);
  const bx = sx, by = sy + 5 + Math.sin(ts / 260) * 1.6;
  const cart = isCartoon();
  ctx.save();
  ctx.strokeStyle = cart ? '#1d160f' : 'rgba(255,250,230,.92)';
  ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.moveTo(px + 8, py - 16); ctx.quadraticCurveTo((px + bx) / 2, Math.min(py, by) - 26, bx, by); ctx.stroke();
  const k = (ts % 1200) / 1200;
  ctx.strokeStyle = `rgba(255,255,255,${0.55 * (1 - k)})`;
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.ellipse(bx, by + 2, 4 + k * 10, 2 + k * 5, 0, 0, Math.PI * 2); ctx.stroke();
  groundShadow(bx, by + 4, 4, 1.8, 0.2);
  ctx.beginPath(); ctx.ellipse(bx, by, 2.8, 4.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#fff7e0'; ctx.fill();
  if (cart) { ctx.strokeStyle = '#1d160f'; ctx.lineWidth = 1.3; ctx.stroke(); }
  ctx.beginPath(); ctx.ellipse(bx, by - 2.2, 2.8, 2.2, 0, Math.PI, 0);
  ctx.fillStyle = '#e8554a'; ctx.fill();
  if (cart) { ctx.strokeStyle = '#1d160f'; ctx.lineWidth = 1.3; ctx.stroke(); }
  ctx.fillStyle = '#4f9a4a';
  ctx.beginPath(); ctx.ellipse(bx + 2.6, by + 3.4, 2.2, 1.1, -0.6, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/* ---------- 🦋 계절 생물 도감 — 지도 등장 · 관찰 ---------- */
const CR_RARITY_P = { common: 0.8, uncommon: 0.55, rare: 0.32 };
const CREATURE_BUCKET_MS = 4 * 60 * 1000;
function creatureBucketNow() {
  const env = envEffective();
  const season = envSeason(new Date());
  const bucket = Math.floor(serverNow() / CREATURE_BUCKET_MS);
  return { env, season, bucket, key: `${S.village?.seed || 0}|${curVillageKey()}|${env.phase}|${env.weather}|${season}|${bucket}` };
}
function crMatches(sp, env) {
  if (sp.time && !sp.time.includes(env.phase)) return false;
  if (sp.weather && !sp.weather.includes(env.weather)) return false;
  if (sp.season && !sp.season.includes(env.season)) return false;
  return true;
}
function regenerateCreatures(force) {
  const cm = S.meta?.nature;
  if (!cm || !T.tiles || !T.tiles.length) { S.creatures = []; return; }
  const bk = creatureBucketNow();
  if (!force && S.creatureBucket === bk.key) return;
  S.creatureBucket = bk.key;
  const env = { phase: bk.env.phase, weather: bk.env.weather, season: bk.season };
  const flowers = [], grass = [], waterside = [];
  const blocked = new Set();
  for (const b of T.buildings) blocked.add(idxOf(b.x, b.y));
  for (const [gx, gy] of GH_TILES) blocked.add(idxOf(gx, gy));
  {
    const lms = S.meta?.landmark?.site || { x: 20, y: 26 };
    const mrs = S.meta?.mural?.site || { x: 27, y: 20 };
    blocked.add(idxOf(lms.x, lms.y)); blocked.add(idxOf(mrs.x, mrs.y));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { blocked.add(idxOf(lms.x + dx, lms.y + dy)); blocked.add(idxOf(mrs.x + dx, mrs.y + dy)); }
    for (const [vx, vy] of [[27, 22], [16, 22], [15, 22]]) { blocked.add(idxOf(vx, vy)); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) blocked.add(idxOf(vx + dx, vy + dy)); }
  }
  for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
    const i = idxOf(x, y);
    if (blocked.has(i)) continue;
    const t = T.tiles[i];
    if (t === 'f') flowers.push([x, y]);
    else if (t === 'g') {
      grass.push([x, y]);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_N || ny >= MAP_N) continue;
        if (T.tiles[idxOf(nx, ny)] === 'w') { waterside.push([x, y]); break; }
      }
    }
  }
  const out = [];
  const used = new Set();
  const mapSeed = Number(S.village?.seed) || 1;
  let order = 0;
  for (const sp of cm.species) {
    if (!crMatches(sp, env)) continue;
    order += 1;
    const p = CR_RARITY_P[sp.rarity] || 0.5;
    const r = hash2(order * 17, bk.bucket % 97, mapSeed + 5);
    if (r > p) continue;
    let pool;
    if (sp.habitat === 'water') pool = waterside;
    else {
      const hab = Array.isArray(sp.habitat) ? sp.habitat : [sp.habitat];
      pool = [];
      if (hab.includes('f')) pool = pool.concat(flowers);
      if (hab.includes('g')) pool = pool.concat(grass);
    }
    if (!pool.length) continue;
    const want = sp.rarity === 'common' ? (hash2(order, 3, bk.bucket % 89) > 0.55 ? 2 : 1) : 1;
    for (let n = 0; n < want; n++) {
      let tryN = 0, placed = false;
      while (tryN++ < 24 && !placed) {
        const idx = Math.floor(hash2(order * 31 + n * 7, tryN, mapSeed + bk.bucket * 13) * pool.length) % pool.length;
        const [x, y] = pool[idx];
        const key = x + ',' + y;
        if (used.has(key)) continue;
        if (out.some(c => Math.abs(c.x - x) + Math.abs(c.y - y) < 3)) continue;
        used.add(key);
        out.push({ key: bk.key + '|' + sp.id + '|' + n, speciesId: sp.id, x, y });
        placed = true;
      }
    }
  }
  // 최소 3마리는 꼭 등장하게 보정 (희박한 날씨·계절·시간대 조합에서도 지도가 비지 않도록)
  if (out.length < 3) {
    const rank = { common: 0, uncommon: 1, rare: 2 };
    const matchList = cm.species.filter(sp => crMatches(sp, env)).sort((a, b) => (rank[a.rarity] - rank[b.rarity]));
    let guard = 0;
    while (out.length < 3 && matchList.length && guard < 40) {
      const sp = matchList[guard % matchList.length];
      guard += 1;
      let pool;
      if (sp.habitat === 'water') pool = waterside;
      else {
        const hab = Array.isArray(sp.habitat) ? sp.habitat : [sp.habitat];
        pool = [];
        if (hab.includes('f')) pool = pool.concat(flowers);
        if (hab.includes('g')) pool = pool.concat(grass);
      }
      if (!pool.length) continue;
      const minDist = guard <= 10 ? 3 : 2;
      for (let tryN = 0; tryN < 40; tryN++) {
        const idx = Math.floor(hash2(order * 53 + guard * 11 + tryN, guard, mapSeed + bk.bucket * 7)) % pool.length;
        const [x, y] = pool[idx];
        const key = x + ',' + y;
        if (used.has(key)) continue;
        if (out.some(c => Math.abs(c.x - x) + Math.abs(c.y - y) < minDist)) continue;
        used.add(key);
        out.push({ key: bk.key + '|' + sp.id + '|g' + guard, speciesId: sp.id, x, y });
        break;
      }
    }
  }
  S.creatures = out.slice(0, 14);
}
function maybeRefreshCreatures(force) {
  if (!S.meta?.nature) return;
  if (force) { regenerateCreatures(true); return; }
  if (!T.tiles || !T.tiles.length) return;
  const bk = creatureBucketNow();
  if (bk.key !== S.creatureBucket) regenerateCreatures(true);
}
function creatureHitAt(px, py) {
  let best = null;
  for (const c of S.creatures) {
    const z = T.heights[idxOf(c.x, c.y)] || 0;
    const { sx, sy } = tileScreen(c.x + 0.5, c.y + 0.5, z);
    const dx = px - sx, dy = py - (sy - 4);
    if (Math.abs(dx) > 16 || dy < -22 || dy > 14) continue;
    const d = Math.hypot(dx, dy);
    if (!best || d < best.dist) best = { creature: c, dist: d };
  }
  return best;
}
function tapCreature(c) {
  if (!S.me) return;
  const doObserve = () => {
    const env = envEffective();
    send({ t: 'creature_observe', speciesId: c.speciesId, x: c.x, y: c.y, phase: env.phase, weather: env.weather, season: envSeason(new Date()) });
  };
  if (Math.hypot(S.pos.x - (c.x + 0.5), S.pos.y - (c.y + 0.5)) <= 2.6) { doObserve(); return; }
  const stands = standTilesAround(c.x, c.y).filter(([x, y]) => walkable(x, y));
  if (!stands.length) { blockedToast(); return; }
  const startX = Math.floor(S.pos.x), startY = Math.floor(S.pos.y);
  let bestPath = null;
  for (const [x, y] of stands) {
    if (x === startX && y === startY) continue;
    const path = findPath(S.pos.x, S.pos.y, x, y);
    if (path.length && (!bestPath || path.length < bestPath.length)) bestPath = path;
  }
  if (!bestPath) { blockedToast(); return; }
  S.pending = doObserve;
  S.path = bestPath;
}
function drawCreatures(ts) {
  if (!S.creatures.length || !S.meta?.nature) return;
  const cm = S.meta.nature;
  const t = ts / 1000;
  for (const c of S.creatures) {
    const sp = cm.species.find(s => s.id === c.speciesId);
    if (!sp) continue;
    const z = T.heights[idxOf(c.x, c.y)] || 0;
    const { sx, sy } = tileScreen(c.x + 0.5, c.y + 0.5, z);
    if (sx < S.cam.x - 760 || sx > S.cam.x + 760 || sy < S.cam.y - 560 || sy > S.cam.y + 560) continue;
    const flying = ['butterfly', 'bee', 'cherry_bee', 'dragonfly', 'firefly', 'moon_moth', 'rainbow_butterfly', 'kingfisher', 'heron', 'swan', 'bunting'].includes(sp.id);
    const bob = Math.sin(t * 2.4 + c.x * 1.7 + c.y) * (flying ? 4.5 : 1.4);
    const driftX = Math.sin(t * 0.9 + c.y * 0.8) * 4;
    const gy = sy + 4;
    groundShadow(sx + driftX * 0.3, gy + 2, 7, 3, 0.16);
    ctx.save();
    if (sp.rarity === 'rare') {
      const ga = 0.35 + Math.sin(t * 3 + c.x) * 0.15;
      const gr = ctx.createRadialGradient(sx, gy - 8 + bob, 1, sx, gy - 8 + bob, 20);
      gr.addColorStop(0, `rgba(255,240,170,${ga})`); gr.addColorStop(1, 'rgba(255,240,170,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(sx, gy - 8 + bob, 20, 0, Math.PI * 2); ctx.fill();
    }
    ctx.font = '17px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(sp.emoji, sx + driftX, gy - 8 + bob);
    if (sp.id === 'firefly' || sp.id === 'moon_moth') {
      const a = 0.5 + Math.sin(t * 5 + c.x) * 0.4;
      ctx.fillStyle = `rgba(255,240,150,${a})`; ctx.beginPath(); ctx.arc(sx + driftX + 5, gy - 12 + bob, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
}
function drawObserveFx(ts) {
  if (!S.observeFx.length) return;
  S.observeFx = S.observeFx.filter(fx => ts - fx.at < 1500);
  for (const fx of S.observeFx) {
    const p = (ts - fx.at) / 1500;
    const z = T.heights[idxOf(fx.x, fx.y)] || 0;
    const { sx, sy } = tileScreen(fx.x + 0.5, fx.y + 0.5, z);
    ctx.save();
    ctx.globalAlpha = 1 - p;
    ctx.strokeStyle = fx.first ? 'rgba(255,225,130,1)' : 'rgba(255,255,255,.9)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) { ctx.beginPath(); ctx.ellipse(sx, sy + 4, 10 + p * (34 + i * 18), 5 + p * (17 + i * 9), 0, 0, Math.PI * 2); ctx.stroke(); }
    ctx.font = '20px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(fx.species?.emoji || '✨', sx, sy - 16 - p * 26);
    ctx.font = '900 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(43,29,20,.8)';
    const lbl = `${fx.species?.name || ''} 관찰!`;
    ctx.strokeText(lbl, sx, sy - 38 - p * 26);
    ctx.fillStyle = '#fff6d8'; ctx.fillText(lbl, sx, sy - 38 - p * 26);
    ctx.restore();
  }
}

/* ---------- 🎀 꾸미기 — 소품 벡터 드로잉 (3D 디오라마 · 카툰 벡터 공용) ---------- */
const DECOR_FALLBACK = [
  { id: 'bench', name: '나무 벤치', emoji: '🪑', unlock: 1 }, { id: 'stone_path', name: '돌 징검다리', emoji: '🪨', unlock: 1 }, { id: 'birdbath', name: '돌 새목욕탕', emoji: '🐦', unlock: 1 },
  { id: 'planter', name: '화분대', emoji: '🪴', unlock: 2 }, { id: 'birdhouse', name: '새집', emoji: '🐦', unlock: 2 }, { id: 'garden_table', name: '원목 티테이블', emoji: '☕', unlock: 2 },
  { id: 'lamp', name: '가로등', emoji: '🏮', unlock: 3 }, { id: 'flower_cart', name: '꽃 수레', emoji: '🌼', unlock: 3 }, { id: 'flag_post', name: '마을 깃발', emoji: '🚩', unlock: 3 },
  { id: 'scarecrow', name: '허수아비', emoji: '🌾', unlock: 4 }, { id: 'hydrangea', name: '수국 화단', emoji: '💠', unlock: 4 }, { id: 'lantern_stone', name: '정원 석등', emoji: '🪔', unlock: 4 },
  { id: 'picnic', name: '피크닉 매트', emoji: '🧺', unlock: 5 }, { id: 'parasol', name: '줄무늬 파라솔', emoji: '🏖️', unlock: 5 }, { id: 'bonsai', name: '소나무 분재', emoji: '🌲', unlock: 5 },
  { id: 'flower_arch', name: '꽃 아치', emoji: '🌺', unlock: 6 }, { id: 'pergola', name: '등나무 쉼터', emoji: '🌿', unlock: 6 }, { id: 'bunny_statue', name: '토끼 석상', emoji: '🐇', unlock: 6 },
  { id: 'mailbox', name: '포롱 우체통', emoji: '📮', unlock: 7 }, { id: 'clock_post', name: '정원 시계탑', emoji: '🕰️', unlock: 7 }, { id: 'pond_mini', name: '연꽃 연못', emoji: '🪷', unlock: 7 },
  { id: 'swing', name: '정원 그네', emoji: '🛝', unlock: 8 }, { id: 'hammock', name: '나무 해먹', emoji: '🛖', unlock: 8 }, { id: 'windmill', name: '미니 풍차', emoji: '🌬️', unlock: 8 },
  { id: 'fountain', name: '꽃분수', emoji: '⛲', unlock: 9 }, { id: 'campfire', name: '돌 화덕', emoji: '🔥', unlock: 9 }, { id: 'wishing_well', name: '소원 우물', emoji: '🪣', unlock: 9 },
  { id: 'star_lamp', name: '별빛 등대', emoji: '🗼', unlock: 10 }, { id: 'rainbow_arch', name: '무지개 아치', emoji: '🌈', unlock: 10 }, { id: 'telescope', name: '별빛 망원경', emoji: '🔭', unlock: 10 }
];
function decorItemList() { return S.meta?.reputation?.items || DECOR_FALLBACK; }
function decorItemDef(id) { return decorItemList().find(d => d.id === id) || null; }
function decorStyle() {
  const cart = isCartoon();
  return {
    cart, ink: cart ? '#1d160f' : 'rgba(58,42,30,.45)', lw: cart ? 1.5 : 0.9,
    wood: cart ? '#d39a5c' : '#b98552', woodDark: cart ? '#8f5c2e' : '#8a5a36', woodLite: cart ? '#f0c88a' : '#d9b07a',
    cream: '#fff6e2', leaf: cart ? '#7fd25a' : '#86b85c', leafDark: cart ? '#3f9a4a' : '#5b8a46',
    flower: '#f48fb1', flower2: '#ffe28a', flower3: '#d85c8f', stone: cart ? '#cfc7b8' : '#bdb5a6', stoneDark: '#8a8378',
    water: cart ? '#63c6e6' : '#67b5cf', metal: '#8a93a0', gold: '#f0c040', red: '#e8655a', blue: '#6b8fe0', purple: '#b07cd8'
  };
}
function drawDecorItem(g, id, sx, gy, ts, d = null) {
  /* 진짜 아이소메트릭 3D 입체 렌더러(porong_decor3d.js)에 위임한다.
     - 윗면·앞왼면·앞오른면과 높이감(Z extrusion), 천판·지붕·테두리, 접지·투사 그림자까지
       소품 30종 전부를 입체로 그리고, 회전(rot 0/1/2/3)은 소품 기하 자체를 90°씩 돌려
       보이는 면·등받이·지붕·그림자 방향이 월드 기준으로 다시 계산된다.
     - 3D 디오라마(isCartoon()=false)와 모던 카툰 벡터(isCartoon()=true) 화풍을 모두 지원한다. */
  const P = decorStyle();
  if (window.PorongDecor3D && PorongDecor3D.draw) {
    PorongDecor3D.draw(g, id, sx, gy, ts, d, {
      cart: P.cart, night: ['sunset', 'night'].includes(ENV.phase), now: serverNow()
    });
    return;
  }
  /* 폴백(모듈 미로드 시): 최소한의 입체 상자 */
  g.save(); g.lineJoin = 'round'; g.lineCap = 'round';
  groundShadow(sx, gy + 2, 14, 5.5, 0.24);
  const off = d && d.active === false;
  const x0 = sx - 12, w = 24, top = gy - (off ? 16 : 22);
  g.fillStyle = P.wood; g.fillRect(x0, top, w, gy - top);
  g.fillStyle = P.woodLite; g.beginPath(); g.moveTo(x0, top); g.lineTo(x0 + w, top); g.lineTo(x0 + w - 5, top - 6); g.lineTo(x0 + 5, top - 6); g.closePath(); g.fill();
  g.strokeStyle = P.ink; g.lineWidth = P.lw; g.strokeRect(x0, top, w, gy - top);
  g.restore();
}

/* ---------- 👻 꾸미기 배치/이동 전 고스트 미리보기 ----------
   포인터가 가리키는 풀밭 타일 위에 회전(rot)을 반영한 반투명 소품 + 접지 그림자·풀숲을 겹쳐 보여 준다.
   놓을 수 있는 자리면 초록빛, 물·길·건물·이미 소품이 있는 자리면 빨간빛으로 표시한다. */
function decorGhostTileOf() {
  const m = S.decorMode;
  if (!m) return null;
  if (m.tile) return m.tile;
  // 터치 기기처럼 아직 가리킨 타일이 없으면 플레이어가 바라보는 앞 타일을 기본으로 보여 준다
  const d = S.dir === 'up' ? [0, -1] : S.dir === 'down' ? [0, 1] : S.dir === 'left' ? [-1, 0] : [1, 0];
  const tx = Math.floor(S.pos.x) + d[0], ty = Math.floor(S.pos.y) + d[1];
  if (tx >= 0 && ty >= 0 && tx < MAP_N && ty < MAP_N) return { x: tx, y: ty };
  return null;
}
function decorGhostTileFree(tx, ty) {
  if (tx < 0 || ty < 0 || tx >= MAP_N || ty >= MAP_N) return false;
  if (T.tiles[idxOf(tx, ty)] !== 'g') return false;
  if ((T.buildings || []).some(b => b.x === tx && b.y === ty)) return false;
  if (GH_TILES.some(([gx, gy]) => gx === tx && gy === ty)) return false;
  if ((T.decor || []).some(d => d.x === tx && d.y === ty && !(S.decorMode && S.decorMode.kind === 'move' && d.id === S.decorMode.id))) return false;
  return true;
}
function drawDecorGhost(ts) {
  const m = S.decorMode;
  if (!m) return;
  const tile = decorGhostTileOf();
  if (!tile) return;
  const z = T.heights[idxOf(tile.x, tile.y)] || 0;
  const { sx, sy } = tileScreen(tile.x, tile.y, z);
  const gy = sy + 12;
  const ok = decorGhostTileFree(tile.x, tile.y);
  const t = ts / 1000;
  const pulse = 0.5 + 0.5 * Math.sin(t * 4.2);
  ctx.save();
  // 1) 대상 타일 하이라이트 마름모
  ctx.fillStyle = ok ? `rgba(126,214,112,${0.26 + pulse * 0.12})` : `rgba(240,110,92,${0.24 + pulse * 0.1})`;
  ctx.strokeStyle = ok ? 'rgba(86,170,72,.95)' : 'rgba(214,80,60,.95)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(sx, sy - 1); ctx.lineTo(sx + 16, sy + 8); ctx.lineTo(sx, sy + 17); ctx.lineTo(sx - 16, sy + 8); ctx.closePath();
  ctx.fill(); ctx.stroke();
  // 2) 바닥 접지 그림자·풀숲 (소품이 땅에 착 붙어 보이도록)
  groundShadow(sx, gy + 1.5, ok ? 17 : 14, 6, ok ? 0.26 : 0.16);
  ctx.strokeStyle = ok ? 'rgba(86,150,66,.85)' : 'rgba(150,110,90,.5)';
  ctx.lineWidth = 1.2; ctx.lineCap = 'round';
  for (const [gx2, len, lean] of [[-9, 5, -1.6], [7, 5, 1.4], [11, 4, 1.8], [-4, 4, 1.2], [-13, 4, -1.2]]) {
    ctx.beginPath(); ctx.moveTo(sx + gx2, gy + 2.2); ctx.quadraticCurveTo(sx + gx2 + lean * 0.5, gy - len * 0.5, sx + gx2 + lean, gy - len); ctx.stroke();
  }
  // 3) 반투명 고스트 — 실제 drawDecorItem 그대로(회전 반영) + 살짝 떠오르는 숨쉬기
  ctx.globalAlpha = ok ? 0.62 : 0.38;
  const lift = Math.sin(t * 3.1) * 0.8;
  drawDecorItem(ctx, m.item, sx, gy - lift, ts, { rot: m.rot || 0, active: true });
  ctx.globalAlpha = 1;
  // 4) 회전 표시 + 놓을 수 없는 자리 안내
  const rotArrow = ['⬇', '⬅', '⬆', '➡'][((m.rot || 0) % 4 + 4) % 4];
  ctx.font = '900 12px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(43,29,20,.75)';
  const lab = ok ? `👻 ${rotArrow}` : '✖';
  ctx.strokeText(lab, sx, gy - 46);
  ctx.fillStyle = ok ? '#fff6cf' : '#ffb4a6';
  ctx.fillText(lab, sx, gy - 46);
  ctx.restore();
}

/* ---------- 🎀 꾸미기 드로어 · 배치/이동/회수 ---------- */
function setPanelDecor(open) {
  const dr = $('#decorDrawer');
  if (!dr) return;
  if (open) { S.panel = 'decor'; dr.classList.add('open'); renderDecorDrawer(); }
  else { dr.classList.remove('open'); if (S.panel === 'decor') S.panel = null; }
}
function toggleDecorDrawer() {
  const dr = $('#decorDrawer');
  if (!dr) return;
  if (dr.classList.contains('open')) { setPanelDecor(false); S.decorSel = null; }
  else { closeAllPanels(); setPanelDecor(true); sfxPlay('click'); }
}
function renderDecorDrawer() {
  const dr = $('#decorDrawer');
  if (!dr) return;
  const rep = S.me?.rep || { level: 1, score: 0, title: '', unlockedCount: 3, totalItems: 30, next: null };
  const items = decorItemList();
  const sub = $('#decorHeadSub');
  if (sub) sub.textContent = `🏅 Lv.${rep.level} ${rep.title || ''} · 해금 ${rep.unlockedCount || 0}/${rep.totalItems || items.length}`;
  const placed = T.decor || [];
  const list = $('#decorList');
  if (!list) return;
  list.innerHTML = '';
  if (placed.length) {
    const sec = document.createElement('div');
    sec.className = 'decor-placed';
    sec.innerHTML = `<div class="dp-head"><b>🌿 놓인 소품 ${placed.length}개</b><small class="muted">탭하면 선택 · 이동/회수</small></div>`;
    const row = document.createElement('div');
    row.className = 'dp-rows';
    for (const d of placed) {
      const def = decorItemDef(d.item);
      const r = document.createElement('div');
      r.className = 'dp-row' + (S.decorSel === d.id ? ' on' : '');
      r.innerHTML = `<span class="dp-emoji">${def ? def.emoji : '🎀'}</span><b>${escapeHtml(def ? def.name : d.item)}</b><small>(${d.x},${d.y})</small>`;
      const mv = document.createElement('button'); mv.type = 'button'; mv.className = 'btn tiny'; mv.textContent = '↔ 이동';
      mv.onclick = () => startDecorMode('move', d.id);
      const rm = document.createElement('button'); rm.type = 'button'; rm.className = 'btn tiny ghost'; rm.textContent = '↩ 회수';
      rm.onclick = () => { send({ t: 'decor_remove', id: d.id }); sfxPlay('click'); };
      r.appendChild(mv); r.appendChild(rm);
      r.onclick = ev => { if (ev.target.closest('button')) return; S.decorSel = S.decorSel === d.id ? null : d.id; renderDecorDrawer(); };
      row.appendChild(r);
    }
    sec.appendChild(row);
    list.appendChild(sec);
  }
  const grid = document.createElement('div');
  grid.className = 'decor-grid';
  for (const it of items) {
    const unlocked = rep.level >= it.unlock;
    const count = placed.filter(d => d.item === it.id).length;
    const card = document.createElement('div');
    card.className = 'decor-card' + (unlocked ? '' : ' locked');
    card.innerHTML = `<div class="dc-emoji">${unlocked ? it.emoji : '🔒'}</div><b class="dc-name">${escapeHtml(it.name)}</b><small class="dc-lv">${unlocked ? (count ? `배치 ${count}개` : `Lv.${it.unlock} 해금`) : `Lv.${it.unlock} 해금`}</small>`;
    if (unlocked) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn tiny green dc-place-btn'; b.textContent = '🌿 배치'; b.dataset.item = it.id;
      b.onclick = () => startDecorMode('place', it.id);
      card.appendChild(b);
    }
    grid.appendChild(card);
  }
  list.appendChild(grid);
  const foot = $('#decorFoot');
  if (foot) foot.textContent = rep.next ? `다음 Lv.${rep.next.level} ${rep.next.title}까지 ${rep.next.remaining}점 · 소품은 풀밭 타일 위에만 놓여요 (보행 판정 그대로)` : '최고 레벨! 명성 점수로 모든 소품을 해금했어요';
}
function startDecorMode(kind, key) {
  if (!S.me) return;
  if (!isMyVillage()) { toast('🎀 꾸미기는 내 마을에서만 할 수 있어요.', 'bad'); return; }
  if (S.tool) clearBuildTool();
  if (kind === 'place') {
    const def = decorItemDef(key);
    if (!def) return;
    if ((S.me.rep?.level || 1) < def.unlock) { toast(`🔒 ${def.name}은(는) 마을 명성 Lv.${def.unlock}에서 해금돼요!`, 'bad'); return; }
    S.decorMode = { kind: 'place', item: key, name: def.name, emoji: def.emoji, rot: 0, tile: null };
  } else {
    const d = (T.decor || []).find(x => x.id === key);
    if (!d) return;
    const def = decorItemDef(d.item);
    S.decorMode = { kind: 'move', id: key, item: d.item, name: def ? def.name : '소품', emoji: def ? def.emoji : '🎀', rot: d.rot || 0, tile: null };
  }
  S.decorSel = kind === 'move' ? key : null;
  setPanelDecor(false);
  updateDecorPill();
  sfxPlay('click');
}
function cancelDecorMode() {
  S.decorMode = null;
  updateDecorPill();
}
function updateDecorPill() {
  const pill = $('#decorPill');
  if (!pill) return;
  if (!S.decorMode) { pill.classList.add('hidden'); return; }
  pill.classList.remove('hidden');
  const m = S.decorMode;
  const txt = $('#decorPillText');
  const rotLabel = ['0°', '90°', '180°', '270°'][((m.rot || 0) % 4 + 4) % 4];
  if (txt) txt.textContent = m.kind === 'place' ? `🎀 ${m.emoji} ${m.name} 배치 중 · 🔄 ${rotLabel} · 풀밭 타일을 탭하세요` : `🎀 ${m.emoji} ${m.name} 이동 중 · 🔄 ${rotLabel} · 옮길 풀밭 타일을 탭하세요`;
}
function rotateDecorMode() {
  const m = S.decorMode;
  if (!m) return;
  m.rot = ((m.rot || 0) + 1) % 4;
  updateDecorPill();
  sfxPlay('click');
}
function handleDecorTap(t) {
  const m = S.decorMode;
  if (!m) return false;
  if (!t) return true;
  if (m.kind === 'place') send({ t: 'decor_place', item: m.item, x: t.x, y: t.y, rot: m.rot || 0 });
  else if (m.kind === 'move') send({ t: 'decor_move', id: m.id, x: t.x, y: t.y, rot: m.rot || 0 });
  S.decorMode = null;
  updateDecorPill();
  return true;
}
function decorHitAt(px, py) {
  let best = null;
  for (const d of (T.decor || [])) {
    const z = T.heights[idxOf(d.x, d.y)] || 0;
    const { sx, sy } = tileScreen(d.x, d.y, z);
    const gy = sy + 12;
    if (px < sx - 18 || px > sx + 18 || py < gy - 58 || py > gy + 8) continue;
    const dist = Math.hypot(px - sx, py - (gy - 14));
    const depth = d.x + d.y;
    if (!best || depth > best.depth || (depth === best.depth && dist < best.dist)) best = { decor: d, depth, dist };
  }
  return best;
}
function tapDecor(d) {
  if (!S.me) return;
  if (S.decorSel || S.panel === 'decor') { S.decorSel = d.id; setPanelDecor(true); sfxPlay('click'); return; }
  const def = decorItemDef(d.item);
  const z = T.heights[idxOf(d.x, d.y)] || 0;
  const { sx, sy } = tileScreen(d.x, d.y, z);
  const lightSet = ['lamp', 'star_lamp', 'lantern_stone', 'campfire'];
  const seatSet = ['bench', 'swing', 'hammock', 'picnic', 'pergola'];
  walkNear(d.x, d.y, () => {
    sfxPlay('click');
    if (lightSet.includes(d.item)) {
      send({ t: 'decor_toggle', id: d.id });
    } else if (seatSet.includes(d.item)) {
      toast(`😌 ${def ? def.name : '소품'}에 앉아 잠시 쉬어요…`, 'good');
      addFloat(sx, sy - 34, '😌', '#fff3c4');
    } else if (d.item === 'mailbox' && isMyVillage()) {
      openMailbox(); return;
    } else if (d.item === 'fountain' || d.item === 'pond_mini' || d.item === 'wishing_well') {
      toast(d.item === 'wishing_well' ? '🪙 동전을 던지며 소원을 빌었어요 ✨' : '💦 찰랑찰랑 물방울이 튀어요!', 'good');
      addFloat(sx, sy - 32, '💧', '#cdeeff');
    } else if (d.item === 'telescope') {
      toast('🔭 별빛 망원경으로 밤하늘을 올려다봐요 ✨', 'good'); addFloat(sx, sy - 42, '✨', '#fff1b8');
    } else if (d.item === 'clock_post') {
      const now = new Date(); toast(`🕰️ 정원 시계탑 — 지금 ${now.getHours()}시 ${now.getMinutes()}분!`, 'good'); addFloat(sx, sy - 34, '🎵', '#fff1b8');
    } else if (d.item === 'windmill') {
      toast('🌬️ 송골송골 미니 풍차가 돌아가요!', 'good'); addFloat(sx, sy - 34, '🌀', '#e8f6ff');
    } else if (['birdhouse', 'birdbath'].includes(d.item)) {
      toast('🐦 짹짹! 작은 새가 날아와 머물러요', 'good'); addFloat(sx, sy - 32, '🐦', '#e8f6ff');
    } else {
      toast(`${def ? def.emoji + ' ' + def.name : '소품'}을(를) 살펴봐요 — 꾸미기에서 이동·회전할 수 있어요`, 'good');
      addFloat(sx, sy - 30, '✨', '#fff1b8');
    }
  });
}

/* ---------- 🏗️ 랜드마크 월드 드로잉 + 모달 ---------- */
function drawLandmarkWorld(g, lm, sx, gy, ts) {
  const P = decorStyle();
  const t = ts / 1000;
  const pal = { belltower: ['#d9a441', '#7fb8d8'], fountain: ['#6fc3d6', '#f48fb1'], sunflower_arch: ['#f2c13d', '#6da343'] }[lm.type] || ['#d9a441', '#7fb8d8'];
  const stage = lm.stage ?? 0;
  const prog = lm.progress || 0;
  const ol = (fill, stroke = P.ink, lw = P.lw) => { g.fillStyle = fill; g.fill(); if (lw > 0) { g.strokeStyle = stroke; g.lineWidth = lw; g.stroke(); } };
  const rr = (x, y, w, h, r) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); };
  g.save();
  g.lineJoin = 'round'; g.lineCap = 'round';
  groundShadow(sx, gy + 1, 22 + stage * 5, 8 + stage * 1.5, 0.26);
  g.beginPath(); g.ellipse(sx, gy - 3, 18, 7.5, 0, 0, Math.PI * 2); ol(P.stone);
  g.beginPath(); g.ellipse(sx, gy - 5, 15, 6, 0, 0, Math.PI * 2); ol(stage >= 3 ? (lm.type === 'fountain' ? pal[0] : '#e8dcc0') : '#c9c0ae');
  if (stage === 1) {
    for (const dx of [-12, 0, 12]) { rr(sx + dx - 1.6, gy - 18, 3.2, 15, 1); ol(P.woodLite); }
    rr(sx - 10, gy - 24, 20, 3, 1.2); ol(P.wood);
    rr(sx + 12, gy - 30, 2, 16, 0.8); ol(P.woodDark); rr(sx + 7, gy - 36, 12, 9, 2); ol(P.cream);
    g.fillStyle = pal[0]; g.beginPath(); g.arc(sx + 11, gy - 31.5, 2, 0, Math.PI * 2); g.fill();
  } else if (stage === 2) {
    if (lm.type === 'belltower') {
      rr(sx - 11, gy - 30, 22, 25, 2); ol(P.stone);
      rr(sx - 9, gy - 46, 18, 18, 2); ol(P.wood);
      for (let i = 0; i < 4; i++) { g.strokeStyle = P.woodLite; g.lineWidth = 1.5; g.beginPath(); g.moveTo(sx - 14, gy - 10 - i * 9); g.lineTo(sx + 14, gy - 16 - i * 9); g.stroke(); }
    } else if (lm.type === 'fountain') {
      rr(sx - 13, gy - 16, 26, 13, 2); ol(P.stone);
      g.beginPath(); g.ellipse(sx, gy - 16, 13, 5, 0, 0, Math.PI * 2); ol(P.cart ? '#bfe6f2' : '#a9d8e6');
      rr(sx - 3, gy - 28, 6, 13, 1.5); ol(P.stone);
    } else {
      for (const dx of [-13, 13]) { rr(sx + dx - 3, gy - 34, 6, 31, 1.5); ol(P.wood); }
      g.strokeStyle = P.woodLite; g.lineWidth = 4; g.beginPath(); g.arc(sx, gy - 8, 22, Math.PI, Math.PI * 1.72); g.stroke();
      g.fillStyle = P.leaf; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(sx - 16 + i * 3.2, gy - 28 - i * 2.2, 3, 0, Math.PI * 2); g.fill(); }
    }
    for (const dx of [-18, 18]) { rr(sx + dx - 1.4, gy - 30, 2.8, 28, 1); g.fillStyle = P.woodDark; g.fill(); }
  } else if (stage >= 3) {
    const glow = g.createRadialGradient(sx, gy - 30, 4, sx, gy - 30, 46);
    const ga = 0.2 + Math.sin(t * 2) * 0.05;
    glow.addColorStop(0, `rgba(255,235,160,${ga})`); glow.addColorStop(1, 'rgba(255,235,160,0)');
    g.fillStyle = glow; g.beginPath(); g.arc(sx, gy - 30, 46, 0, Math.PI * 2); g.fill();
    if (lm.type === 'belltower') {
      rr(sx - 10, gy - 26, 20, 22, 2); ol(P.stone);
      rr(sx - 8, gy - 48, 16, 24, 2); ol(P.wood);
      g.strokeStyle = P.woodLite; g.lineWidth = 1.4; g.beginPath(); g.moveTo(sx - 8, gy - 34); g.lineTo(sx + 8, gy - 34); g.moveTo(sx - 8, gy - 40); g.lineTo(sx + 8, gy - 40); g.stroke();
      g.beginPath(); g.moveTo(sx - 12, gy - 48); g.lineTo(sx, gy - 62); g.lineTo(sx + 12, gy - 48); g.closePath(); ol(pal[1]);
      rr(sx - 2.5, gy - 42, 5, 6, 2); ol(P.gold);
      g.strokeStyle = P.woodDark; g.lineWidth = 2; g.beginPath(); g.moveTo(sx, gy - 62); g.lineTo(sx, gy - 70); g.stroke();
      g.beginPath(); g.moveTo(sx, gy - 70); g.lineTo(sx + 8, gy - 67); g.lineTo(sx, gy - 64); g.closePath(); ol(P.red);
      g.fillStyle = '#3a2a1e'; g.beginPath(); g.arc(sx, gy - 26, 3, 0, Math.PI); g.fill();
    } else if (lm.type === 'fountain') {
      rr(sx - 15, gy - 18, 30, 15, 2); ol(P.stone);
      g.beginPath(); g.ellipse(sx, gy - 18, 15, 6, 0, 0, Math.PI * 2); ol(pal[0]);
      rr(sx - 4, gy - 32, 8, 15, 2); ol(P.stone);
      g.beginPath(); g.ellipse(sx, gy - 32, 10, 4, 0, 0, Math.PI * 2); ol(P.stone);
      g.beginPath(); g.ellipse(sx, gy - 33, 8, 3, 0, 0, Math.PI * 2); ol(pal[0]);
      for (let i = 0; i < 5; i++) { const k = (t * 0.8 + i / 5) % 1; g.fillStyle = `rgba(190,235,255,${0.9 * (1 - k)})`; g.beginPath(); g.arc(sx + Math.sin(i * 2.2) * 8 * k, gy - 38 - Math.sin(k * Math.PI) * 14, 1.8, 0, Math.PI * 2); g.fill(); }
      for (const [fx, fy, fc] of [[-12, -19, pal[1]], [11, -20, '#ffe28a'], [0, -36, pal[1]], [-6, -30, '#fff']]) { g.fillStyle = fc; g.beginPath(); g.arc(sx + fx, gy + fy, 2.4, 0, Math.PI * 2); g.fill(); }
    } else {
      for (const dx of [-14, 14]) { rr(sx + dx - 3, gy - 38, 6, 35, 2); ol(P.wood); }
      g.strokeStyle = P.woodDark; g.lineWidth = 6; g.beginPath(); g.arc(sx, gy - 12, 26, Math.PI, 0); g.stroke();
      g.strokeStyle = P.leaf; g.lineWidth = 3.5; g.beginPath(); g.arc(sx, gy - 12, 26, Math.PI, 0); g.stroke();
      for (const [fx, fy, r] of [[-17, -26, 5], [-9, -34, 5.5], [0, -38, 6], [9, -34, 5.5], [17, -26, 5], [-22, -12, 4.5], [22, -12, 4.5]]) {
        g.fillStyle = '#5a3a1e'; g.beginPath(); g.arc(sx + fx, gy + fy, r, 0, Math.PI * 2); g.fill();
        g.fillStyle = pal[0]; for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; g.beginPath(); g.ellipse(sx + fx + Math.cos(a) * r * 0.85, gy + fy + Math.sin(a) * r * 0.85, r * 0.5, r * 0.3, a, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = '#6b4423'; g.beginPath(); g.arc(sx + fx, gy + fy, r * 0.42, 0, Math.PI * 2); g.fill();
      }
      g.font = '9px system-ui, sans-serif'; g.textAlign = 'center';
      for (let i = 0; i < 4; i++) { const k = (t * 0.6 + i / 4) % 1; g.fillStyle = `rgba(255,250,220,${0.9 * (1 - k)})`; g.fillText('✨', sx - 15 + i * 10, gy - 44 - k * 12); }
    }
  }
  if (stage > 0 && stage < 3) {
    const lab = `${lm.def?.emoji || '🏗️'} ${lm.def?.name || ''} ${prog}%`;
    g.font = '900 17px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(lab).width + 16;
    rr(sx - tw / 2, gy - 80, tw, 25, 11); g.fillStyle = 'rgba(43,29,20,.82)'; g.fill();
    g.fillStyle = '#ffe9a8'; g.fillText(lab, sx, gy - 67.5);
    rr(sx - 18, gy - 56, 36, 4, 2); g.fillStyle = 'rgba(43,29,20,.5)'; g.fill();
    rr(sx - 18, gy - 56, Math.max(2, 36 * prog / 100), 4, 2); g.fillStyle = '#9fe07c'; g.fill();
  }
  g.restore();
}

function openLandmark() {
  loadFeatureMeta();
  renderLandmark();
  openModal('#mLandmark');
  sfxPlay('click');
}
let lmPick = null;
function renderLandmark() {
  const body = $('#lmBody');
  if (!body) return;
  const lm = S.village?.landmark || S.me?.landmark || { status: 'none', type: null, progress: 0 };
  const meta = S.meta?.landmark;
  const footer = $('#lmFoot');
  if (footer) footer.textContent = '주인·방문객 누구나 재료를 보탤 수 있어요 · 마지막 10%는 2명 이상 함께!';
  if (!meta) { body.innerHTML = '<p class="muted empty-note">불러오는 중이에요…</p>'; return; }
  const me = S.me;
  const isOwner = isMyVillage();
  if (!lm.type || lm.status === 'none') {
    if (!isOwner) { body.innerHTML = '<p class="muted empty-note">이 마을에는 아직 시작한 랜드마크가 없어요. 마을 주인이 공사를 시작하면 함께 보탤 수 있어요!</p>'; return; }
    if (!lmPick || !meta.landmarks.some(l => l.id === lmPick)) lmPick = meta.landmarks[0].id;
    body.innerHTML = `<p class="muted">마을 주인이 랜드마크 3종 중 하나를 골라 공사를 시작해요. 광장 한쪽에 기초 → 뼈대 → 완성 3단계로 함께 지어요!</p>
      <div class="lm-picks">${meta.landmarks.map(l => `<button type="button" class="lm-pick ${l.id === lmPick ? 'on' : ''}" data-lm="${l.id}"><span class="lmp-emoji">${l.emoji}</span><b>${escapeHtml(l.name)}</b><small>${escapeHtml(l.desc)}</small><em>칭호 · ${escapeHtml(l.title)} / ${l.souvenir.emoji} ${escapeHtml(l.souvenir.name)}</em></button>`).join('')}</div>
      <div class="lm-start-row"><span class="muted">목표 ${meta.goal}% · 🪵10 / 🪨5 / 🪙40 묶음마다 +10%</span><button type="button" class="btn green" id="lmStartBtn">🏗️ 공사 시작!</button></div>`;
    $$('#lmBody .lm-pick').forEach(b => b.onclick = () => { lmPick = b.dataset.lm; renderLandmark(); sfxPlay('click'); });
    const sb = $('#lmStartBtn');
    if (sb) sb.onclick = () => { send({ t: 'landmark_start', type: lmPick }); sfxPlay('build'); };
    return;
  }
  const def = lm.def || meta.landmarks.find(l => l.id === lm.type);
  if (lm.status === 'done') {
    body.innerHTML = `<div class="lm-done">
      <div class="lmd-emoji">${def.emoji}</div>
      <h3>🎉 ${escapeHtml(def.name)} 완성!</h3>
      <p class="muted">마지막 망치를 든 사람: <b>${escapeHtml(lm.completedByNick || '—')}</b> · 참여자 ${lm.contributorCount}명</p>
      <div class="lmd-people">${lm.contributors.map(c => `<span class="lm-chipper">${escapeHtml(c.nick)} <small>+${c.pts}%</small></span>`).join('')}</div>
      <div class="lmd-reward">🏅 칭호 <b>${escapeHtml(def.title)}</b> · ${def.souvenir.emoji} ${escapeHtml(def.souvenir.name)}</div>
      <p class="muted">우리 마을 광장에 멋진 랜드마크가 세워졌어요! 마을회관 소식에도 기록됐어요.</p>
    </div>`;
    return;
  }
  const locked = lm.lastLocked;
  body.innerHTML = `
    <div class="lm-head">
      <div class="lm-emoji">${def.emoji}</div>
      <div class="lm-hinfo"><b>${escapeHtml(def.name)}</b><small>${escapeHtml(lm.stageText || '')} · ${lm.progress}% / ${lm.goal}%</small>
        <div class="lm-bar"><i style="width:${lm.progress}%"></i></div>
        <small class="muted">${locked ? '🤝 마지막 10%는 2명 이상이 함께해야 완성할 수 있어요!' : lm.progress >= 67 ? '뼈대가 거의 다 세워졌어요! 마지막 10%는 2명 이상 함께!' : '기초 → 뼈대 → 완성 · 누구나 재료를 보탤 수 있어요'}</small>
      </div>
    </div>
    <div class="lm-contrib">${lm.bundles.map(b => `<button type="button" class="btn lm-bundle" data-kind="${b.kind}"><span>${b.icon}</span> ${b.kind === 'coins' ? `코인 ${b.amount}` : b.kind === 'wood' ? `목재 ${b.amount}` : `돌 ${b.amount}`}<small>+${b.pts}%</small></button>`).join('')}</div>
    <div class="lm-chippers"><b>👷 함께 짓는 사람 ${lm.contributorCount}명</b><div>${lm.contributors.length ? lm.contributors.map(c => `<span class="lm-chipper ${c.id === me?.id ? 'me' : ''}">${escapeHtml(c.nick)} <small>+${c.pts}%</small></span>`).join('') : '<span class="muted">아직 아무도 보태지 않았어요. 첫 삽을 떠 보세요!</span>'}</div></div>`;
  $$('#lmBody .lm-bundle').forEach(b => b.onclick = () => { send({ t: 'landmark_contribute', kind: b.dataset.kind }); sfxPlay('click'); });
}

/* ---------- 🎨 광장 벽화 — 월드 벽화판 + 모달 ---------- */
const MURAL_PALETTE_FALLBACK = ['#ffffff', '#f3d36b', '#f2a65a', '#e8655a', '#f08fb4', '#b07cd8', '#6b8fe0', '#5fc4d8', '#7fc86a', '#3f9a6a', '#8a5a36', '#3a2a1e'];
function muralPalette() { return S.meta?.mural?.palette || MURAL_PALETTE_FALLBACK.map((hex, i) => ({ i, c: i < 10 ? String(i) : i === 10 ? 'a' : 'b', hex, name: '' })); }
function drawMuralBoardWorld(g, mural, sx, gy, ts) {
  const P = decorStyle();
  const cols = muralPalette();
  const cw = 32, chh = 20;
  const bx = sx - cw / 2, by = gy - 20 - chh;
  g.save();
  g.lineJoin = 'round';
  g.strokeStyle = P.woodDark; g.lineWidth = 3; g.lineCap = 'round';
  g.beginPath(); g.moveTo(sx - 9, gy); g.lineTo(sx - 7, by + chh - 2); g.moveTo(sx + 9, gy); g.lineTo(sx + 7, by + chh - 2); g.stroke();
  g.beginPath(); if (g.roundRect) g.roundRect(bx - 3, by - 3, cw + 6, chh + 6, 2.5); else g.rect(bx - 3, by - 3, cw + 6, chh + 6);
  g.fillStyle = P.wood; g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
  const cells = (mural && mural.cells) || '.'.repeat(160);
  for (let r = 0; r < 10; r++) for (let c = 0; c < 16; c++) {
    const ch = cells[r * 16 + c];
    const pi = cols.findIndex(p => p.c === ch);
    g.fillStyle = ch === '.' || pi < 0 ? '#fff8e6' : cols[pi].hex;
    g.fillRect(bx + c * 2, by + r * 2, 2, 2);
  }
  g.strokeStyle = P.ink; g.lineWidth = P.lw; g.strokeRect(bx, by, cw, chh);
  g.fillStyle = P.red; g.beginPath(); g.arc(sx + 17, gy - 5, 3.6, 0, Math.PI * 2); g.fill(); g.strokeStyle = P.ink; g.lineWidth = P.lw; g.stroke();
  g.strokeStyle = P.woodDark; g.lineWidth = 1.4; g.beginPath(); g.moveTo(sx + 17, gy - 9); g.lineTo(sx + 21, gy - 17); g.stroke();
  g.restore();
}
function openMural() {
  loadFeatureMeta();
  S.muralDraft = null; S.muralPending = []; S.muralPainting = false; S.muralServerCells = null;
  renderMural();
  openModal('#mMural');
  send({ t: 'mural' });
  sfxPlay('click');
}
function muralCurrent() {
  return S.village?.mural || S.me?.mural || null;
}
function renderMural() {
  const body = $('#muralBody');
  if (!body) return;
  const m = muralCurrent();
  const meta = S.meta?.mural;
  if (!m || !meta) { body.innerHTML = '<p class="muted empty-note">벽화판을 불러오는 중이에요…</p>'; return; }
  if (S.muralServerCells !== m.cells) {
    S.muralServerCells = m.cells;
    S.muralBase = m.cells;
    if (!S.muralPainting) { S.muralDraft = m.cells; S.muralPending = []; }
  }
  if (!S.muralDraft) { S.muralDraft = m.cells; S.muralBase = m.cells; }
  const draft = (S.muralDraft + '').padEnd(160, '.').slice(0, 160);
  let filled = 0; for (const ch of draft) if (ch !== '.') filled++;
  const theme = m.theme || m.todayTheme || { title: '', emoji: '🎨', hint: '' };
  const top = $('#muralTop');
  if (top) top.innerHTML = `<div class="mu-theme"><span class="mu-emoji">${theme.emoji || '🎨'}</span><div><b>오늘의 주제 · ${escapeHtml(theme.title || '')}</b><small>${escapeHtml(theme.hint || '')}</small></div></div>
    <div class="mu-stats"><span>🖌 ${filled} / 160칸</span><span>👥 화가 ${m.painterCount || 0}명</span>${m.completed ? '<span class="mu-complete">🎉 완성!</span>' : ''}</div>`;
  const sub = $('#muralSub');
  if (sub) sub.textContent = `16×10 격자 · 같은 마을 친구들과 실시간 공동 색칠 · ${m.completed ? '완성됨' : '색칠 중'}`;
  const cv = $('#muralCanvas');
  if (cv) drawMuralDraft();
  const pal = $('#muralPalette');
  if (pal) {
    const cols = muralPalette();
    pal.innerHTML = cols.map(p => `<button type="button" class="mu-color ${S.muralSel === p.i ? 'on' : ''}" data-mc="${p.i}" style="background:${p.hex}" title="${escapeHtml(p.name || '')}" aria-label="${escapeHtml(p.name || '')}"></button>`).join('')
      + `<button type="button" class="mu-color mu-eraser ${S.muralSel === -1 ? 'on' : ''}" data-mc="-1" title="지우개">🧽</button>`;
    $$('#muralPalette .mu-color').forEach(b => b.onclick = () => { S.muralSel = Number(b.dataset.mc); renderMural(); sfxPlay('click'); });
  }
  const alb = $('#muralAlbum');
  if (alb) {
    const list = m.album || [];
    alb.innerHTML = `<div class="mu-alb-head"><b>🖼 벽화 앨범 ${list.length}점</b><small class="muted">완성/저장할 때마다 앨범과 방명록에 남아요</small></div>` + (list.length ? `<div class="mu-alb-list">${list.map(e => `<div class="mu-alb-item"><canvas class="mu-alb-thumb" data-entry="${e.id}" width="64" height="40"></canvas><div><b>${escapeHtml(e.theme?.emoji || '🎨')} ${escapeHtml(e.theme?.title || '')}</b><small>${escapeHtml(e.date || '')}${e.completed ? ' · 🎉 완성' : ' · 💾 저장'}</small><small>${escapeHtml((e.painters || []).map(x => x.nick).join(' · '))}</small></div></div>`).join('')}</div>` : '<p class="muted">아직 저장된 벽화가 없어요. 함께 색칠하고 💾 벽화 저장을 눌러 보세요!</p>');
    $$('#muralAlbum .mu-alb-thumb').forEach(cv2 => {
      const e = list.find(x => x.id === cv2.dataset.entry);
      if (e) drawMiniMural(cv2, e.cells);
    });
  }
  const foot = $('#muralFoot');
  if (foot) foot.textContent = `오늘의 주제: ${theme.emoji || ''} ${theme.title || ''} · 색을 고르고 벽화판을 끌어서 칠해요 (실시간 공동) · ${m.completed ? '🎉 완성!' : ''}`;
}
function drawMiniMural(cv, cells) {
  const g = cv.getContext('2d');
  const cols = muralPalette();
  const W = cv.width, H = cv.height, cw = W / 16, ch = H / 10;
  g.clearRect(0, 0, W, H);
  for (let r = 0; r < 10; r++) for (let c = 0; c < 16; c++) {
    const chv = (cells || '')[r * 16 + c] || '.';
    const pi = cols.findIndex(p => p.c === chv);
    g.fillStyle = chv === '.' || pi < 0 ? '#fff8e6' : cols[pi].hex;
    g.fillRect(c * cw, r * ch, cw, ch);
  }
}
function muralCellAt(ev) {
  const cv = $('#muralCanvas');
  if (!cv) return -1;
  const r = cv.getBoundingClientRect();
  const x = (ev.clientX - r.left) / Math.max(1, r.width);
  const y = (ev.clientY - r.top) / Math.max(1, r.height);
  if (x < 0 || x >= 1 || y < 0 || y >= 1) return -1;
  const c = Math.min(15, Math.floor(x * 16)), rw = Math.min(9, Math.floor(y * 10));
  return rw * 16 + c;
}
function muralPaintCell(i) {
  if (i < 0 || !S.muralDraft) return;
  const cols = muralPalette();
  const ch = S.muralSel === -1 ? '.' : (cols[S.muralSel]?.c || '.');
  const arr = S.muralDraft.split('');
  if (arr[i] === ch) return;
  arr[i] = ch;
  S.muralDraft = arr.join('');
  const exist = S.muralPending.findIndex(p => p.i === i);
  if (exist >= 0) S.muralPending[exist].c = S.muralSel === -1 ? -1 : S.muralSel;
  else S.muralPending.push({ i, c: S.muralSel === -1 ? -1 : S.muralSel });
  drawMuralDraft();
  scheduleMuralFlush();
}
function drawMuralDraft() {
  const cv = $('#muralCanvas');
  if (!cv || !S.muralDraft) return;
  const g = cv.getContext('2d');
  const cols = muralPalette();
  const W = cv.width, H = cv.height, cwid = W / 16, chei = H / 10;
  g.clearRect(0, 0, W, H);
  for (let r = 0; r < 10; r++) for (let c = 0; c < 16; c++) {
    const ch = S.muralDraft[r * 16 + c];
    const pi = cols.findIndex(p => p.c === ch);
    g.fillStyle = ch === '.' || pi < 0 ? '#fffaf0' : cols[pi].hex;
    g.fillRect(c * cwid, r * chei, cwid, chei);
    g.strokeStyle = 'rgba(120,96,64,.18)'; g.lineWidth = 1; g.strokeRect(c * cwid + 0.5, r * chei + 0.5, cwid - 1, chei - 1);
  }
}
let muralFlushTimer = 0;
function scheduleMuralFlush() {
  if (muralFlushTimer) return;
  muralFlushTimer = setTimeout(() => { muralFlushTimer = 0; flushMuralPaint(); }, 110);
}
function flushMuralPaint() {
  if (!S.muralPending || !S.muralPending.length) return;
  const batch = S.muralPending.splice(0, 48);
  send({ t: 'mural_paint', cells: batch });
  if (S.muralPending.length) scheduleMuralFlush();
}

/* ---------- 🎵 포롱 가든 비트 — 모달·캔버스·판정 ---------- */
function openBeat() {
  loadFeatureMeta();
  renderBeat();
  openModal('#mBeat');
  send({ t: 'beat_state' });
  sfxPlay('click');
}
function renderBeat() {
  const body = $('#beatBody');
  if (!body) return;
  const meta = S.meta?.beat;
  if (!meta) { body.innerHTML = '<p class="muted empty-note">가든 비트를 불러오는 중이에요…</p>'; return; }
  const bv = S.beatView || { status: 'idle', players: [], results: null };
  const myRec = S.me?.beatRec || { bestCombo: 0, bestScore: 0, plays: 0 };
  const sub = $('#beatSub');
  if (sub) sub.textContent = `${meta.durationSec}초 · ${meta.minPlayers}명 이상 협동 리듬 · 주간 최고 콤보 ${myRec.bestCombo || 0}`;
  const solo = coopOccupants().length < meta.minPlayers;
  const activeOrCountdown = bv.status === 'active' && bv.startedAt && serverNow() < bv.endsAt;
  if (activeOrCountdown) {
    if (body.dataset.beatGame !== bv.id) {
      body.dataset.beatGame = bv.id;
      body.innerHTML = `
        <div class="beat-wrap">
          <div class="beat-hud"><span class="bh-score">점수 <b id="beatScore">0</b></span><span class="bh-combo">콤보 <b id="beatCombo">0</b></span><span class="bh-time" id="beatTime">0.0초</span></div>
          <div class="beat-stage"><canvas id="beatCanvas" width="420" height="300"></canvas>
            <div class="beat-feedback" id="beatFeedback"></div>
            <div class="beat-countdown" id="beatCountdown"></div>
          </div>
          <div class="beat-lanes" id="beatLanes">${[0,1,2,3].map(i => `<button type="button" class="beat-lane-btn" data-lane="${i}"><span>${meta.laneIcons[i]}</span><small>${i + 1} / ${['A','S','D','F'][i]}</small></button>`).join('')}</div>
          <div class="beat-players" id="beatPlayers"></div>
        </div>`;
      $$('#beatLanes .beat-lane-btn').forEach(b => {
        const lane = Number(b.dataset.lane);
        b.addEventListener('pointerdown', ev => { ev.preventDefault(); beatTap(lane); });
      });
    }
    updateBeatHud();
    return;
  }
  body.dataset.beatGame = '';
  const res = bv.results || bv.lastResult;
  if (res) {
    body.innerHTML = `<div class="beat-result">
      <div class="br-grade g-${res.grade}"><span class="br-emoji">${res.gradeEmoji}</span><b>${res.grade}</b><small>합산 등급</small></div>
      <div class="br-info"><h3>🎵 포롱 가든 비트 완주!</h3><p class="muted">정확도 ${res.accuracy}% · 합산 점수 ${res.totalScore}점 · ${res.playerCount}명 협동 · 전원 보상 <b>${escapeHtml(res.rewardText)}</b></p>
        <div class="br-players">${res.players.map(pl => `<div class="br-row ${pl.id === S.me?.id ? 'me' : ''}"><b>${escapeHtml(pl.nick)}</b><span>${pl.score}점</span><span>최고 콤보 ${pl.maxCombo}${pl.newBestCombo ? ' 🏅주간 갱신!' : ''}</span><small>PERFECT ${pl.perfect} · GREAT ${pl.great} · GOOD ${pl.good} · MISS ${pl.missed}</small></div>`).join('')}</div>
      </div>
    </div>
    <div class="beat-again"><button type="button" class="btn green" id="beatStartBtn" ${solo ? 'disabled' : ''}>🎵 한 판 더!</button>${solo ? '<small class="muted">2명 이상 모이면 다시 시작할 수 있어요</small>' : ''}</div>`;
  } else {
    body.innerHTML = `<div class="beat-intro">
      <div class="bi-head"><span class="bi-emoji">🎵🌷</span><div><b>포롱 가든 비트</b><small class="muted">${meta.durationSec}초 동안 꽃밭 4레인으로 내려오는 노트를 박자에 맞춰 탭! 2명 이상 모이면 시작 · 점수를 합산해 S/A/B 등급 보상</small></div></div>
      <div class="bi-info"><span>🏅 주간 최고 콤보 <b>${myRec.bestCombo || 0}</b></span><span>⭐ 주간 최고 점수 <b>${myRec.bestScore || 0}</b></span><span>🎮 플레이 <b>${myRec.plays || 0}회</b></span></div>
      <div class="bi-lanes">${meta.laneIcons.map((ic, i) => `<span class="bi-lane"><b>${ic}</b><small>${i + 1} / ${['A','S','D','F'][i]}</small></span>`).join('')}</div>
      <button type="button" class="btn green big" id="beatStartBtn" ${solo ? 'disabled' : ''}>🎵 가든 비트 시작!</button>
      <p class="muted">${solo ? '같은 마을에 2명 이상 모이면 시작할 수 있어요! (참여자 드로어에서 함께 있는 친구를 확인해 보세요)' : '지금 함께 있는 친구들과 함께 박자를 맞춰요!'}</p>
    </div>`;
  }
  const sb = $('#beatStartBtn');
  if (sb) sb.onclick = () => { if (sb.disabled) return; send({ t: 'beat_start' }); sfxPlay('click'); };
  const foot = $('#beatFoot');
  if (foot) foot.textContent = '🌸🌼🌷🌻 꽃밭 4레인 · 키보드 1 2 3 4 (또는 A S D F) / 화면 레인 버튼 탭!';
}
function startBeatPlay(bv) {
  if (!bv || !bv.chart) return;
  stopBeatPlay();
  S.beatPlay = { id: bv.id, chart: bv.chart, startedAt: bv.startedAt, endsAt: bv.endsAt, score: 0, combo: 0, maxCombo: 0, localHit: new Set(), feedback: null, others: null };
  renderBeat();
  const loop = () => {
    const bp = S.beatPlay;
    if (!bp || bp.id !== S.beatView?.id) return;
    drawBeatCanvas();
    updateBeatHud();
    if (serverNow() > bp.endsAt + 800) return;
    S.beatRaf = requestAnimationFrame(loop);
  };
  S.beatRaf = requestAnimationFrame(loop);
}
function stopBeatPlay() {
  if (S.beatRaf) cancelAnimationFrame(S.beatRaf);
  S.beatRaf = 0;
  S.beatPlay = null;
}
function beatTap(lane) {
  const bp = S.beatPlay;
  if (!bp || !S.beatView || S.beatView.status !== 'active') return;
  const el = serverNow() - bp.startedAt;
  if (el < -200 || el > bp.chart.durationMs + 300) return;
  let best = null, bestD = 1e9;
  for (const n of bp.chart.notes) {
    if (n.lane !== lane || bp.localHit.has(n.i)) continue;
    const d = Math.abs(el - n.t);
    if (d <= 260 && d < bestD) { best = n; bestD = d; }
  }
  if (best) bp.localHit.add(best.i);
  sfxPlay('click');
  send({ t: 'beat_hit', id: bp.id, lane });
}
function updateBeatHud() {
  const bp = S.beatPlay;
  const bv = S.beatView;
  if (!bp || !bv) return;
  const sc = $('#beatScore'), cb = $('#beatCombo'), tm = $('#beatTime'), cd = $('#beatCountdown'), fb = $('#beatFeedback'), pls = $('#beatPlayers');
  if (sc) sc.textContent = bp.score;
  if (cb) cb.textContent = bp.combo;
  const el = serverNow() - bp.startedAt;
  if (tm) tm.textContent = el < 0 ? '준비…' : `${Math.max(0, (bp.chart.durationMs - el) / 1000).toFixed(1)}초`;
  if (cd) {
    if (el < 0) { cd.textContent = `${Math.ceil(-el / 1000)}`; cd.classList.add('on'); }
    else if (el < 600) { cd.textContent = 'GO!'; cd.classList.add('on'); }
    else { cd.textContent = ''; cd.classList.remove('on'); }
  }
  if (fb) {
    const now = performance.now();
    S.beatFlash = S.beatFlash.filter(f => now - f.at < 500);
    const last = S.beatFlash[S.beatFlash.length - 1];
    if (last) {
      fb.textContent = last.judge === 'perfect' ? 'PERFECT!' : last.judge === 'great' ? 'GREAT!' : 'GOOD';
      fb.className = 'beat-feedback on j-' + last.judge;
    } else { fb.textContent = ''; fb.className = 'beat-feedback'; }
  }
  if (pls) {
    pls.innerHTML = (bv.players || []).map(pl => {
      const live = pl.id === S.me?.id ? { score: bp.score, combo: bp.combo, maxCombo: bp.maxCombo } : pl;
      return `<div class="bp-row ${pl.id === S.me?.id ? 'me' : ''}"><b>${escapeHtml(pl.nick || '')}</b><span>${live.score || 0}점</span><span>${live.combo || 0} 콤보</span></div>`;
    }).join('');
  }
}
function drawBeatCanvas() {
  const bp = S.beatPlay;
  const cv = $('#beatCanvas');
  if (!bp || !cv) return;
  const g = cv.getContext('2d');
  const W = cv.width, H = cv.height;
  const lanes = bp.chart.lanes || 4;
  const laneW = W / lanes;
  const judgeY = H - 34, topY = 0;
  const travel = (S.meta?.beat?.noteTravelMs) || 1600;
  const el = serverNow() - bp.startedAt;
  const cart = isCartoon();
  g.clearRect(0, 0, W, H);
  const bg = g.createLinearGradient(0, 0, 0, H);
  if (cart) { bg.addColorStop(0, '#dff3f9'); bg.addColorStop(1, '#fff0cc'); }
  else { bg.addColorStop(0, '#2f3f52'); bg.addColorStop(1, '#1d2a38'); }
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < lanes; i++) {
    g.fillStyle = i % 2 === 0 ? (cart ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.06)') : (cart ? 'rgba(255,248,230,.5)' : 'rgba(255,255,255,.03)');
    g.fillRect(i * laneW, 0, laneW, H);
    g.strokeStyle = cart ? 'rgba(29,22,15,.35)' : 'rgba(255,255,255,.14)'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(i * laneW, 0); g.lineTo(i * laneW, H); g.stroke();
  }
  g.strokeStyle = cart ? '#1d160f' : '#ffe28a'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, judgeY); g.lineTo(W, judgeY); g.stroke();
  g.font = '18px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < lanes; i++) g.fillText(S.meta?.beat?.laneIcons?.[i] || '🌸', i * laneW + laneW / 2, judgeY + 16);
  for (const n of bp.chart.notes) {
    const dt = n.t - el;
    if (dt > travel || dt < -180) continue;
    const y = judgeY - (dt / travel) * (judgeY - topY);
    const x = n.lane * laneW + 6;
    const w = laneW - 12, h = 18;
    const hit = bp.localHit.has(n.i);
    g.save();
    g.globalAlpha = hit ? 0.28 : 1;
    g.beginPath(); if (g.roundRect) g.roundRect(x, y - h / 2, w, h, 9); else g.rect(x, y - h / 2, w, h);
    g.fillStyle = ['#f08fb4', '#f3d36b', '#b07cd8', '#7fc86a'][n.lane % 4];
    g.fill();
    g.strokeStyle = cart ? '#1d160f' : 'rgba(255,255,255,.8)'; g.lineWidth = cart ? 2 : 1.5; g.stroke();
    g.restore();
  }
  g.font = '900 11px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'top';
  g.fillStyle = cart ? '#221810' : '#fff6d8';
  g.fillText(el < 0 ? '준비…' : `남은 시간 ${Math.max(0, (bp.chart.durationMs - el) / 1000).toFixed(1)}s`, 8, 8);
}

/* ---------- 🎉 색종이 (랜드마크 완성 연출) ---------- */
function addConfetti(tx, ty, n = 60) {
  const z = T.heights[idxOf(tx, ty)] || 0;
  const { sx, sy } = tileScreen(tx, ty, z);
  const colors = ['#f3d36b', '#f08fb4', '#7fc86a', '#5fc4d8', '#b07cd8', '#f2a65a'];
  for (let i = 0; i < n; i++) {
    S.confetti.push({
      x: sx + (Math.random() - 0.5) * 44, y: sy - 24 - Math.random() * 30,
      vx: (Math.random() - 0.5) * 100, vy: -80 - Math.random() * 100,
      color: colors[i % colors.length], size: 2.4 + Math.random() * 3, rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9,
      life: 0, ttl: 1.7 + Math.random() * 1.4
    });
  }
  if (S.confetti.length > 400) S.confetti.splice(0, S.confetti.length - 400);
}
function updateConfetti(dt) {
  if (!S.confetti.length) return;
  const dts = Math.min(0.05, dt / 1000);
  for (const c of S.confetti) {
    c.life += dts; c.vy += 230 * dts; c.x += c.vx * dts; c.y += c.vy * dts; c.rot += c.vr * dts; c.vx *= 0.99;
  }
  S.confetti = S.confetti.filter(c => c.life < c.ttl);
}
function drawConfetti(ts) {
  if (!S.confetti.length) return;
  for (const c of S.confetti) {
    const a = Math.max(0, 1 - c.life / c.ttl);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(c.x, c.y); ctx.rotate(c.rot);
    ctx.fillStyle = c.color;
    ctx.fillRect(-c.size, -c.size * 0.55, c.size * 2, c.size * 1.1);
    ctx.restore();
  }
}

/* =========================================================
   Phase 9 추가 — 🧺 오늘의 시세·친구 가판대 · 🎆 주말 축제 불꽃놀이 · 🐾 따라다니는 펫
   ========================================================= */
/* ---------- 🎆 주말 축제 상태 (클라이언트도 KST 주말 저녁을 직접 계산해 즉시 반영) ---------- */
let festCooldownUntil = 0;
function festCooldownLeft() { return Math.max(0, festCooldownUntil - Date.now()); }
function kstClientClock(d = new Date()) {
  const ds = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const [y, m, dd] = ds.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
  const tf = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const hh = Number(tf.find(p => p.type === 'hour').value), mm = Number(tf.find(p => p.type === 'minute').value);
  return { date: ds, dow, mins: hh * 60 + mm };
}
function festivalNow() {
  const f = S.village?.festival || {};
  const c = kstClientClock(new Date());
  const auto = FESTIVAL_CLIENT.weekendDays.includes(c.dow) && c.mins >= FESTIVAL_CLIENT.startMin && c.mins < FESTIVAL_CLIENT.endMin;
  const manual = Number(f.manualUntil || 0) > serverNow();
  const remainingMs = manual ? Math.max(0, Number(f.manualUntil) - serverNow()) : 0;
  return {
    ...f, auto, manual, active: auto || manual, remainingMs,
    windowText: f.windowText || FESTIVAL_CLIENT.windowText,
    loopSec: f.loopSec || FESTIVAL_CLIENT.loopSec, shots: f.shots || FESTIVAL_CLIENT.shots
  };
}
function festivalIsActive() { return !!festivalNow().active; }
function syncFestivalUi() {
  const f = festivalNow();
  const card = $('#thFest');
  if (card) {
    card.classList.toggle('active', !!f.active);
    const sub = $('#thFestSub');
    if (sub) sub.textContent = f.active ? `진행 중! ${f.windowText} · 28초 47발 불꽃놀이` : `${f.windowText} · 주말 저녁 자동 · 28초 47발 불꽃놀이`;
    const badge = $('#thFestBadge');
    if (badge) badge.textContent = f.active ? '🎆 진행 중' : '준비 중';
    const startBtn = $('#thFestStartBtn');
    if (startBtn) {
      const owner = !!(S.me && isMyVillage());
      startBtn.classList.toggle('hidden', !owner);
      startBtn.disabled = !!f.active || festCooldownLeft() > 0;
      startBtn.textContent = f.active ? '🎆 축제 진행 중' : (festCooldownLeft() > 0 ? `⏳ ${Math.ceil(festCooldownLeft() / 1000)}초 뒤` : '🎉 지금 축제 시작');
    }
  }
  // 축제가 진행 중이면 마을 위 상공 불꽃놀이를 자동으로 띄운다 (사용자가 끄기 버튼을 누르면 그 축제 동안은 다시 강제로 띄우지 않음)
  if (typeof FW !== 'undefined' && FW) {
    if (!f.active) FW.autoSuppressed = false;
    else if (S.me && !FW.open && !FW.autoSuppressed && !$('#game')?.classList.contains('hidden')) openFireworks({ silent: true });
  }
  if (typeof syncFireworksToggle === 'function') syncFireworksToggle();
}
/** 상단 왼쪽 불꽃놀이 버튼 하나로 보기 ↔ 끄기 토글 (시간·소리·닫기 팝업 없음) */
function syncFireworksToggle() {
  const f = festivalNow();
  const pill = $('#festivalPill');
  if (pill) {
    pill.classList.toggle('hidden', !f.active && !FW.open);
    pill.classList.toggle('on', !!FW.open);
    pill.setAttribute('aria-pressed', FW.open ? 'true' : 'false');
    pill.setAttribute('aria-label', FW.open ? '불꽃놀이 끄기' : '주말 축제 불꽃놀이 보기');
    pill.title = FW.open ? '불꽃놀이 끄기' : '주말 축제 불꽃놀이 보기';
    const txt = $('#festivalPillText');
    if (txt) txt.textContent = FW.open ? '불꽃놀이 끄기' : '주말 축제 · 불꽃놀이 보기';
  }
  const viewBtn = $('#thFestViewBtn');
  if (viewBtn) viewBtn.textContent = FW.open ? '🎆 불꽃놀이 보는 중' : (f.active ? '🎆 불꽃놀이 보기' : '🎆 불꽃놀이 미리보기');
}
function toggleFireworks() {
  if (FW.open) closeFireworks();
  else openFireworks();
}

/* ---------- 🎆 28초 47발 불꽃놀이 루프 오버레이 (PorongFireworks) ---------- */
const FW = { engine: null, sfx: null, raf: 0, last: 0, open: false, audioOn: false, audioOnWanted: true, paused: false, suppressNpcReact: false, lastBurstInfo: null };
function handleFireworkBurst(info) {
  FW.lastBurstInfo = info;
  S.lastBurstInfo = info;
  if (FW.suppressNpcReact) return;
  triggerNpcFireworkReaction(info);
}
function ensureFireworks() {
  if (FW.engine) return true;
  if (!window.PorongFireworks) return false;
  try {
    // backdrop:false → 살아 있는 마을 위에 투명 오버레이로만 그린다 (별도 밤 배경 없음)
    FW.engine = window.PorongFireworks.createEngine({ backdrop: false, water: false, seed: 20261219, onBurst: handleFireworkBurst });
    FW.sfx = window.PorongFireworks.createSfx({ volume: 0.72 });
  } catch (e) { FW.engine = null; FW.sfx = null; return false; }
  return true;
}
function resizeFireworksCanvas() {
  const c = $('#fireworksCanvas');
  if (!c) return null;
  const r = c.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(320, Math.round((r.width || 320) * dpr));
  const h = Math.max(180, Math.round((r.height || 180) * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}
function drawFireworksFrame() {
  const c = $('#fireworksCanvas');
  if (!c || !FW.engine) return;
  const g = c.getContext('2d');
  FW.engine.drawFireworksOnly(g, c.width, c.height);
}
function fwFrame(ts) {
  if (!FW.open) { FW.raf = 0; return; }
  const now = ts / 1000;
  let dt = FW.last ? now - FW.last : 1 / 60;
  FW.last = now;
  if (dt > 0.05) dt = 0.05;
  const c = resizeFireworksCanvas();
  if (c) {
    if (!FW.paused) {
      FW.engine.step(dt);
      if (FW.audioOn && FW.sfx && !AUDIO.cfg.muted && AUDIO.cfg.sfxOn) { try { FW.sfx.update(FW.engine.time, dt); } catch (e) { /* ignore */ } }
    }
    drawFireworksFrame();
  }
  FW.raf = requestAnimationFrame(fwFrame);
}
function openFireworks(opts = {}) {
  if (!ensureFireworks()) { toast('불꽃놀이 모듈을 불러오지 못했어요.', 'bad'); return false; }
  const layer = $('#fireworksLayer');
  if (!layer) return false;
  layer.classList.remove('hidden');
  layer.setAttribute('aria-hidden', 'false');
  FW.open = true; FW.paused = false; FW.last = 0;
  resizeFireworksCanvas();
  FW.engine.reset(true);
  if (opts.seek !== undefined && opts.seek !== null) {
    FW.suppressNpcReact = true;
    FW.engine.seek(Math.max(0, Math.min(27.999, Number(opts.seek) || 0)));
    FW.suppressNpcReact = false;
    if (opts.pause) FW.paused = true;
  }
  // 소리: 메인 음소거(#btnMute)·효과음 설정과 그대로 연동 (따로 켜고 끄는 팝업 없음)
  FW.audioOnWanted = opts.silent !== true;
  syncFireworksSound();
  drawFireworksFrame();
  syncFireworksToggle();
  if (!FW.raf) FW.raf = requestAnimationFrame(fwFrame);
  return true;
}
/** 불꽃놀이 소리를 메인 사운드 설정(음소거·효과음 ON/OFF)에 맞춘다 */
function syncFireworksSound() {
  if (FW.sfx) {
    const allowed = !AUDIO.cfg.muted && AUDIO.cfg.sfxOn && FW.audioOnWanted !== false;
    if (FW.open && allowed) {
      try { if (FW.sfx.unlock()) { FW.audioOn = true; FW.sfx.setEnabled(true); FW.sfx.sync(FW.engine.time); } } catch (e) { FW.audioOn = false; }
    } else {
      FW.audioOn = false;
      try { FW.sfx.setEnabled(false); } catch (e) { /* ignore */ }
    }
  }
}
function closeFireworks() {
  FW.open = false; FW.paused = false;
  FW.autoSuppressed = festivalIsActive(); // 이 축제 동안은 자동으로 다시 뜨지 않게 (pill로 언제든 다시 보기 가능)
  const layer = $('#fireworksLayer');
  if (layer) { layer.classList.add('hidden'); layer.setAttribute('aria-hidden', 'true'); }
  if (FW.raf) { cancelAnimationFrame(FW.raf); FW.raf = 0; }
  if (FW.sfx) { try { FW.sfx.setEnabled(false); } catch (e) { /* ignore */ } }
  FW.audioOn = false;
  syncFireworksToggle();
}
function seekFireworks(t, pause = true) {
  if (!ensureFireworks()) return false;
  if (!FW.open) return openFireworks({ seek: t, pause, silent: true });
  FW.suppressNpcReact = true;
  FW.engine.seek(Math.max(0, Math.min(27.999, Number(t) || 0)));
  FW.suppressNpcReact = false;
  FW.paused = !!pause;
  drawFireworksFrame();
  return true;
}
function toggleFwSound() {
  if (!ensureFireworks()) return;
  FW.audioOnWanted = !(FW.audioOn && FW.audioOnWanted);
  syncFireworksSound();
}
/* 🎆 밤 색조 위로도 등불이 또렷하게 빛나도록 화면 공간 빛망울 추가 */
function drawFestivalLights(ts, rect, dpr) {
  const g = screenCtx;
  const vw = rect.width / S.zoom, vh = rect.height / S.zoom;
  const left = S.cam.x - vw / 2, top = S.cam.y - vh / 2;
  g.save();
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < FESTIVAL_LANTERNS.length; i++) {
    const [lx, ly] = FESTIVAL_LANTERNS[i];
    const z = T.heights[idxOf(lx, ly)] || 0;
    const { sx, sy } = tileScreen(lx, ly, z);
    const px = (sx - left) * S.zoom, py = (sy + 12 - 34 - top) * S.zoom;
    if (px < -60 || py < -60 || px > rect.width + 60 || py > rect.height + 60) continue;
    const r = 42 * S.zoom * (0.9 + Math.sin(ts / 240 + i * 1.7) * 0.1);
    const gr = g.createRadialGradient(px, py, 1, px, py, Math.max(8, r));
    gr.addColorStop(0, 'rgba(255,214,120,0.34)');
    gr.addColorStop(0.5, 'rgba(255,150,80,0.13)');
    gr.addColorStop(1, 'rgba(255,120,60,0)');
    g.fillStyle = gr;
    g.beginPath(); g.arc(px, py, Math.max(8, r), 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

/* ---------- 🐾 따라다니는 펫 (부드러운 뒤따오기 + 3D/카툰 양 화풍) ---------- */
function updatePetFollow(dt, ts) {
  const dts = Math.min(0.05, Math.max(0, dt) / 1000);
  if (!S.me) { S.petFollow.clear(); return; }
  const seen = new Set();
  const here = [];
  here.push({ key: 'me', x: S.pos.x, y: S.pos.y, dir: S.dir, moving: S.moving, pet: S.me.pets?.equipped || null });
  for (const pr of S.presence) {
    if (pr.id === S.me.id || presenceKey(pr) !== curVillageKey()) continue;
    const pl = S.players.find(x => x.id === pr.id) || pr;
    const rm = S.remotes.get(pr.id) || { x: pr.x, y: pr.y };
    here.push({ key: pr.id, x: rm.x, y: rm.y, dir: pr.dir || 'down', moving: !!rm.moving, pet: pl.pet ?? pr.pet ?? null });
  }
  for (const p of here) {
    if (!p.pet) { S.petFollow.delete(p.key); continue; }
    seen.add(p.key);
    // 아이소메트릭 타일 한 칸은 화면에서 18px 남짓이라, 캐릭터 뒤로 또렷이 보이도록 1.35타일 뒤에 둔다
    const dv = p.dir === 'up' ? [0, 1] : p.dir === 'down' ? [0, -1] : p.dir === 'left' ? [1, 0] : [-1, 0];
    const tx = p.x + dv[0] * 1.35, ty = p.y + dv[1] * 1.35;
    let st = S.petFollow.get(p.key);
    if (!st) { st = { x: tx, y: ty, facing: 1, pet: p.pet, phase: Math.random() * 6.28, moving: false }; S.petFollow.set(p.key, st); }
    const dx = tx - st.x, dy = ty - st.y, dist = Math.hypot(dx, dy);
    if (dist > 3.5) { st.x = tx; st.y = ty; }
    else if (dist > 0.004) {
      const k = 1 - Math.exp(-dts * 5.5);
      const nx = st.x + dx * k, ny = st.y + dy * k;
      const scrDx = (nx - st.x) - (ny - st.y);
      if (Math.abs(scrDx) > 0.0006) st.facing = scrDx < 0 ? -1 : 1;
      st.x = nx; st.y = ny;
    }
    st.pet = p.pet;
    st.moving = !!(p.moving || dist > 0.06);
  }
  for (const k of [...S.petFollow.keys()]) if (!seen.has(k)) S.petFollow.delete(k);
}
function drawPetSprite(key, sx, sy, lift = 0, scale = 1, flip = false) {
  const info = artDrawInfo(key, scale);
  if (!info) return false;
  if (flip) {
    ctx.save(); ctx.translate(sx, 0); ctx.scale(-1, 1); ctx.translate(-sx, 0);
    ctx.drawImage(info.src, sx - info.w / 2, sy - info.h + info.baseDy + lift, info.w, info.h);
    ctx.restore();
  } else {
    ctx.drawImage(info.src, sx - info.w / 2, sy - info.h + info.baseDy + lift, info.w, info.h);
  }
  return true;
}

/* ---------- 🧺 오늘의 시세 & 친구 가판대 ---------- */
function marketCatalog() {
  const cat = S.meta?.market?.catalog || [];
  if (cat.length) return cat;
  return (S.market?.items || []).map(i => ({ kind: i.kind, key: i.key, name: i.name, emoji: i.emoji, base: i.base }));
}
function marketPriceInfo(kind, key) {
  const it = (S.market?.items || []).find(i => i.kind === kind && i.key === key);
  if (it) return it;
  const cat = marketCatalog().find(i => i.kind === kind && i.key === key);
  if (!cat) return null;
  const b = (S.market?.boosted || []).find(x => x.kind === kind && x.key === key);
  const mult = b ? b.mult : 1;
  return { ...cat, mult, price: Math.round(cat.base * mult), boosted: !!b };
}
function inventoryCountOf(kind, key) {
  const me = S.me;
  if (!me) return 0;
  if (kind === 'crop') return (me.garden?.crops?.[key]) || 0;
  if (kind === 'fish') return (me.fishing?.bag?.[key]?.count) || 0;
  if (kind === 'gift') return (me.gifts?.[key]) || 0;
  return 0;
}
function openMarketModal(tab) {
  S.marketTab = (tab === 'stall') ? 'stall' : 'prices';
  renderMarket();
  openModal('#mMarket');
  loadFeatureMeta().then(() => { if ($('#mMarket')?.classList.contains('open')) renderMarket(); });
  send({ t: 'stall' });
}
function setMarketTab(tab) {
  S.marketTab = (tab === 'stall') ? 'stall' : 'prices';
  renderMarket();
}
function stallInventoryList() {
  const out = [];
  for (const c of marketCatalog()) {
    const have = inventoryCountOf(c.kind, c.key);
    if (have > 0) out.push({ ...c, have });
  }
  return out;
}
function renderMarket() {
  if (!$('#mMarket')) return;
  $$('#marketTabs .tab').forEach(x => x.classList.toggle('on', x.dataset.mtab === S.marketTab));
  $('#marketPricesPane')?.classList.toggle('hidden', S.marketTab !== 'prices');
  $('#marketStallPane')?.classList.toggle('hidden', S.marketTab !== 'stall');
  const md = S.me?.marketDaily || {};
  const sub = $('#marketSub');
  if (sub) sub.textContent = S.market?.date ? `${S.market.date} KST 시세 · 매일 자정에 새로 뽑혀요` : '매일 KST 자정에 새 시세 · 가판대에서 사고팔기';
  const foot = $('#marketFoot');
  if (foot) foot.textContent = `오늘 시세 판매 ${md.sellUsed || 0}/${md.sellLimit || 20} · 가판대 등록 ${md.listUsed || 0}/${md.listLimit || 5} · 내일 다시 채워져요`;
  const trendEl = $('#marketTrend');
  if (trendEl) {
    const boosted = S.market?.boosted || [];
    trendEl.innerHTML = boosted.length ? boosted.map(b => `<div class="mt-card" data-boost="${b.kind}:${b.key}"><span class="mt-em">${b.emoji}</span><div class="mt-txt"><b>${escapeHtml(b.name)}</b><small>기본 🪙${b.base} → 오늘 🪙${b.price}</small></div><span class="mt-mult">×${b.mult}</span></div>`).join('')
      : '<p class="muted market-empty">오늘의 시세를 불러오는 중이에요…</p>';
  }
  const pane = $('#marketPricesPane');
  if (pane) {
    const all = S.market?.items || [];
    if (!all.length) pane.innerHTML = '<p class="muted market-empty">시세를 불러오는 중이에요…</p>';
    else {
      const groups = [['crop', '🌱 작물'], ['fish', '🐟 물고기'], ['gift', '🎁 선물']];
      let html = '';
      for (const [kind, label] of groups) {
        const items = all.filter(i => i.kind === kind).sort((a, b) => (b.boosted ? 1 : 0) - (a.boosted ? 1 : 0) || b.price - a.price);
        if (!items.length) continue;
        html += `<div class="mk-sec">${label}</div><div class="market-grid">`;
        for (const it of items) {
          const have = inventoryCountOf(it.kind, it.key);
          html += `<div class="mk-item${it.boosted ? ' boosted' : ''}" data-item="${it.kind}:${it.key}">
            <span class="mk-em">${it.emoji}</span>
            <span class="mk-txt"><b>${escapeHtml(it.name)}</b><small>${it.boosted ? `오늘 ×${it.mult} · 기본 🪙${it.base}` : `기본 시세 · 보유 ${have}개`}</small></span>
            <span class="mk-price">🪙${it.price}</span>
            ${have > 0 ? `<button type="button" class="btn tiny green mk-sell" data-sell="${it.kind}:${it.key}">팔기</button>` : ''}
          </div>`;
        }
        html += '</div>';
      }
      pane.innerHTML = html;
      pane.querySelectorAll('.mk-sell').forEach(b => {
        b.onclick = () => {
          const [kind, key] = b.dataset.sell.split(':');
          send({ t: 'market_sell', kind, key, qty: 1 });
          sfxPlay('coin');
        };
      });
    }
  }
  renderMarketStall();
}
function renderMarketStall() {
  const pane = $('#marketStallPane');
  if (!pane) return;
  const me = S.me;
  const st = S.village?.stall;
  if (!st) { pane.innerHTML = '<p class="muted market-empty">가판대 정보를 불러오는 중이에요…</p>'; return; }
  const mine = !!(me && (st.ownerId === me.id || (isMyVillage() && S.village?.ownerPlayerId === me.id)));
  const md = me?.marketDaily || {};
  const maxActive = st.limit?.active || md.maxActive || 5;
  const maxQty = st.limit?.maxQty || md.maxQty || 10;
  const buyLimit = md.buyLimit || st.limit?.buyDaily || 10;
  const buyLeft = Math.max(0, buyLimit - (md.buyUsed || 0));
  let html = '';
  html += `<div class="stall-box"><div class="stall-head"><b>🧺 ${escapeHtml(st.ownerNick || '친구')}님의 가판대</b>
    <span class="muted">진열 ${st.activeCount ?? (st.listings || []).length}/${maxActive} · 누적 판매 🪙${st.incomeTotal || 0}</span>
    ${mine ? `<span class="muted">오늘 등록 ${md.listUsed || 0}/${md.listLimit || 5}</span>` : `<span class="muted">내 오늘 구매 ${md.buyUsed || 0}/${buyLimit} (남은 ${buyLeft}개)</span>`}
    </div>`;
  const listings = st.listings || [];
  if (!listings.length) {
    html += `<p class="muted market-empty">${mine ? '가판대가 비어 있어요. 아래에서 물건을 올려 보세요! 친구가 놀러 와서 오늘 시세로 사 가요.' : '아직 진열된 물건이 없어요. 주인이 물건을 올리면 여기에서 살 수 있어요!'}</p>`;
  } else {
    html += '<div class="stall-list">';
    for (const l of listings) {
      if (mine) {
        html += `<div class="stall-row${l.boosted ? ' boosted' : ''}" data-listing="${l.id}">
          <span class="st-em">${l.emoji}</span>
          <span class="st-info"><b>${escapeHtml(l.name)} ×${l.qty}</b><small>오늘 시세 🪙${l.unit}${l.boosted ? ` (×${l.mult})` : ''} · 전부 🪙${l.total}</small></span>
          <button type="button" class="btn tiny" data-unlist="${l.id}">내리기</button>
        </div>`;
      } else {
        const canQty = Math.min(l.qty, Math.max(1, buyLeft));
        const disabled1 = buyLeft < 1 || (me?.coins || 0) < l.unit;
        const disabledAll = buyLeft < 1 || (me?.coins || 0) < l.unit * canQty;
        html += `<div class="stall-row${l.boosted ? ' boosted' : ''}" data-listing="${l.id}">
          <span class="st-em">${l.emoji}</span>
          <span class="st-info"><b>${escapeHtml(l.name)} ×${l.qty}</b><small>오늘 시세 🪙${l.unit}${l.boosted ? ` (×${l.mult})` : ''}</small></span>
          <button type="button" class="btn tiny green" data-buy="${l.id}" data-qty="1" ${disabled1 ? 'disabled' : ''}>🪙${l.unit} 사기</button>
          ${l.qty > 1 ? `<button type="button" class="btn tiny" data-buy="${l.id}" data-qty="${canQty}" ${disabledAll ? 'disabled' : ''}>전부(${canQty})</button>` : ''}
        </div>`;
      }
    }
    html += '</div>';
  }
  if (!mine) html += `<p class="muted stall-note">🧺 친구 마을에 놀러 왔을 때만 구매할 수 있어요. 가격은 언제나 오늘의 시세로 계산되고, 내 가판대는 내 마을에서 진열해요!</p>`;
  html += '</div>';
  if (mine) {
    const inv = stallInventoryList();
    html += `<div class="stall-box"><div class="stall-head"><b>🧺 내 물건 올리기</b><span class="muted">한 번에 1~${maxQty}개 · 하루 ${md.listLimit || 5}번 등록</span></div>`;
    if (!inv.length) {
      html += '<p class="muted market-empty">올릴 수 있는 작물·물고기·선물이 없어요. 밭·온실·낚시로 모아 보세요!</p>';
    } else {
      html += '<div class="stall-inv-grid">';
      for (const it of inv) {
        const key = `${it.kind}:${it.key}`;
        const pr = marketPriceInfo(it.kind, it.key);
        html += `<button type="button" class="stall-inv-btn${S.marketPick === key ? ' on' : ''}" data-pick="${key}"><span>${it.emoji}</span><span>${escapeHtml(it.name)}</span><small>보유 ${it.have} · 🪙${pr ? pr.price : it.base}</small></button>`;
      }
      html += '</div>';
      const pick = S.marketPick ? inv.find(x => `${x.kind}:${x.key}` === S.marketPick) : null;
      const maxQ = pick ? Math.min(maxQty, pick.have) : maxQty;
      const qty = Math.max(1, Math.min(maxQ, Number(S.stallQty) || 1));
      const unit = pick ? (marketPriceInfo(pick.kind, pick.key)?.price || pick.base) : 0;
      html += `<div class="qty-row"><span class="muted">수량</span>${[1, 3, 5, 10].filter(n => n <= maxQ).map(n => `<button type="button" class="qty-chip${qty === n ? ' on' : ''}" data-sqty="${n}">${n}개</button>`).join('')}
        <span class="muted">${pick ? `${pick.emoji} ${escapeHtml(pick.name)} ×${qty} → 오늘 시세 🪙${unit * qty}` : '물건을 골라 주세요'}</span></div>`;
      const activeN = md.activeListings ?? listings.length;
      const blocked = !pick || activeN >= maxActive || (md.listUsed || 0) >= (md.listLimit || 5);
      html += `<button type="button" class="btn small green block" id="stallListBtn" ${blocked ? 'disabled' : ''}>🧺 가판대에 올리기</button>`;
    }
    html += '</div>';
    if ((st.soldLog || []).length) {
      html += `<div class="stall-box"><div class="stall-head"><b>💰 최근 판매</b><span class="muted">가판대 누적 🪙${st.incomeTotal || 0}</span></div><div class="stall-list">${st.soldLog.slice(0, 4).map(s => `<div class="stall-row"><span class="st-em">${s.emoji}</span><span class="st-info"><b>${escapeHtml(s.buyerNick || '친구')} 님 · ${escapeHtml(s.name)} ×${s.qty}</b><small>🪙+${s.total}</small></span></div>`).join('')}</div></div>`;
    }
  } else {
    html += `<div class="stall-box"><div class="stall-head"><b>🧺 내 가판대는?</b></div><p class="muted market-empty" style="text-align:left">내 마을로 돌아가면 내 가판대에 물건을 진열할 수 있어요. ⚙️ 설정의 친구 코드를 공유해 친구를 초대해 보세요!</p></div>`;
  }
  pane.innerHTML = html;
  pane.querySelectorAll('[data-unlist]').forEach(b => { b.onclick = () => { send({ t: 'stall_unlist', id: b.dataset.unlist }); sfxPlay('click'); }; });
  pane.querySelectorAll('[data-buy]').forEach(b => { b.onclick = () => { send({ t: 'stall_buy', id: b.dataset.buy, qty: Number(b.dataset.qty) || 1 }); sfxPlay('coin'); }; });
  pane.querySelectorAll('[data-pick]').forEach(b => { b.onclick = () => { S.marketPick = b.dataset.pick; S.stallQty = 1; renderMarketStall(); }; });
  pane.querySelectorAll('[data-sqty]').forEach(b => { b.onclick = () => { S.stallQty = Number(b.dataset.sqty) || 1; renderMarketStall(); }; });
  const lb = $('#stallListBtn');
  if (lb) lb.onclick = () => {
    if (!S.marketPick) return;
    const [kind, key] = S.marketPick.split(':');
    const pick = stallInventoryList().find(x => `${x.kind}:${x.key}` === S.marketPick);
    const qty = Math.max(1, Math.min(pick ? Math.min(maxQty, pick.have) : maxQty, Number(S.stallQty) || 1));
    send({ t: 'stall_list', kind, key, qty });
    sfxPlay('click');
  };
}
function tapStall() {
  if (!S.me) return;
  walkNear(STALL_SITE.x, STALL_SITE.y - 1, () => openMarketModal('stall'));
}

/* ---------- 👤 내 캐릭터 카드 (맵에서 내 캐릭터를 탭하면 열림 · 🐾 따라다니는 펫 장착/해제) ---------- */
function myCharHit(px, py) {
  if (!S.me) return false;
  const { sx, sy } = tileScreen(S.pos.x, S.pos.y, 0);
  const H = CHAR_SIZE[S.me.style] || 40;
  const base = sy + 14;
  /* 가로 ±14px 이내 — 아이소 한 칸(→ 타일 중심 간격 가로 16px)보다 좁게 잡아
     옆·앞뒤 타일을 탭할 때 캐릭터 탭으로 가로채지 않도록 한다. */
  const halfW = Math.max(10, H * 0.3);
  return Math.abs(px - sx) <= halfW && py >= base - H - 6 && py <= base + 6;
}
function openMePopup() {
  if (!S.me) return;
  renderMeCard();
  openModal('#mMe');
  sfxPlay('click');
}
function renderMeCard() {
  if (!S.me) return;
  const me = S.me;
  const style = me.style || 'gardener';
  const sName = STYLE_LABEL[style] || RARE_STYLE_LABEL[style] || style;
  const glyph = (typeof STYLE_GLYPH !== 'undefined' && STYLE_GLYPH[style]) || '🌿';
  if ($('#meNick')) $('#meNick').textContent = me.nick || '';
  if ($('#meJob')) $('#meJob').innerHTML = `직업 · <b>${escapeHtml(me.job || JOBS[0])}</b>`;
  if ($('#meStyle')) $('#meStyle').textContent = `${glyph} ${sName}`;
  const meJb = $('#meJobBuff');
  if (meJb) {
    const J = window.PorongJobBuffs;
    meJb.innerHTML = J ? J.linesHtml(me.job || JOBS[0], style) : '';
    meJb.classList.toggle('has-rare', !!(J && J.isRare(style)));
  }
  const rep = me.rep;
  if ($('#meRep')) $('#meRep').textContent = rep ? `🏅 Lv.${rep.level} ${rep.title || ''}` : '🏅 Lv.1';
  const cv = $('#mePreview');
  if (cv) drawCharInto(cv, style, { ...(me.avatar || {}) });
  const grid = $('#mePetGrid');
  if (!grid) return;
  const list = me.pets?.pets || [];
  grid.innerHTML = '';
  const note = $('#mePetNote');
  if (!list.length) { grid.innerHTML = '<p class="muted">펫 정보를 불러오는 중이에요…</p>'; return; }
  for (const p of list) {
    const d = document.createElement('div');
    d.className = 'pet-card' + (p.equipped ? ' on' : '') + (!p.owned ? ' locked' : '');
    d.dataset.pet = p.id;
    d.innerHTML = `<img src="/assets/${escapeHtml(p.sprite)}.png" alt="${escapeHtml(p.name)}"><b>${p.emoji} ${escapeHtml(p.name)}</b><small>${p.equipped ? '🐾 함께 걷는 중' : p.owned ? '쉬는 중 · 보유 중' : '🛒 상점 펫 탭에서 입양'}</small>`;
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.mePetAct = p.owned ? (p.equipped ? 'unequip' : 'equip') : 'shop';
    if (!p.owned) {
      b.className = 'btn tiny ghost';
      b.textContent = '🛒 상점';
      b.onclick = () => { closeModal('#mMe'); openShopModal('pet'); };
    } else if (p.equipped) {
      b.className = 'btn tiny ghost';
      b.textContent = '🐾 쉬게 하기';
      b.onclick = () => { send({ t: 'pet_equip', pet: null }); sfxPlay('click'); };
    } else {
      b.className = 'btn tiny green';
      b.textContent = '🐾 함께 걷기';
      b.onclick = () => { send({ t: 'pet_equip', pet: p.id }); sfxPlay('click'); };
    }
    d.appendChild(b);
    grid.appendChild(d);
  }
  const owned = list.filter(p => p.owned).length;
  if (note) note.textContent = owned
    ? '🐾 함께 걷는 펫은 마을을 걸어 다닐 때 뒤를 따라와요. 아래에서 언제든 바꿔 끼우거나 쉬게 할 수 있어요!'
    : '🐾 아직 입양한 펫이 없어요. 상점의 🐾 펫 탭에서 먼저 친구를 입양해 보세요!';
}

/* (구) 설정 펫 옷장 — 설정에서 펫 섹션을 빼고 내 캐릭터 카드로 옮겼다. 남은 호출은 내 캐릭터 카드로 연결(널 안전). */
function renderPetWardrobe() {
  renderMeCard();
}

function initPhase9ExtraUi() {
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
  on('#festivalPill', 'click', () => { toggleFireworks(); sfxPlay('click'); });
  on('#thFestViewBtn', 'click', () => { closeModal('#mTownhall'); if (!FW.open) openFireworks(); else { syncFireworksSound(); syncFireworksToggle(); } });
  on('#thFestStartBtn', 'click', () => {
    if (festCooldownLeft() > 0) { toast(`⏳ 축제는 ${Math.ceil(festCooldownLeft() / 1000)}초 뒤에 다시 시작할 수 있어요.`, ''); return; }
    send({ t: 'festival_start' });
    sfxPlay('click');
  });
  on('#thMarketBtn', 'click', () => { closeModal('#mTownhall'); openMarketModal('prices'); });
  $$('#marketTabs .tab').forEach(b => b.addEventListener('click', () => setMarketTab(b.dataset.mtab)));
  window.addEventListener('resize', () => { if (FW.open) resizeFireworksCanvas(); });
}

/* ---------- Phase 9 UI 이벤트 배선 ---------- */
function initNewFeatureUi() {
  const on = (sel, ev, fn) => { const el = $(sel); if (el) el.addEventListener(ev, fn); };
  $$('#natureTabs .tab').forEach(t => t.addEventListener('click', () => setNatureTab(t.dataset.ntab)));
  on('#fishReelBtn', 'click', fishReelNow);
  on('#fishTrack', 'click', fishReelNow);
  on('#decorPillCancel', 'click', cancelDecorMode);
  on('#decorPillRotate', 'click', rotateDecorMode);
  on('#muralSaveBtn', 'click', () => { flushMuralPaint(); send({ t: 'mural_save' }); sfxPlay('click'); });
  const mcv = $('#muralCanvas');
  if (mcv) {
    let down = false;
    const paintEv = ev => { const i = muralCellAt(ev); if (i >= 0) muralPaintCell(i); };
    mcv.addEventListener('pointerdown', ev => { ev.preventDefault(); down = true; try { mcv.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ } paintEv(ev); });
    mcv.addEventListener('pointermove', ev => { if (down) paintEv(ev); });
    const up = () => { if (down) { down = false; flushMuralPaint(); } };
    mcv.addEventListener('pointerup', up);
    mcv.addEventListener('pointercancel', up);
    mcv.addEventListener('pointerleave', up);
  }
  document.addEventListener('keydown', ev => {
    if (!S.beatPlay) return;
    if (document.querySelector('.modal.open') && !$('#mBeat')?.classList.contains('open')) return;
    const k = String(ev.key || '').toLowerCase();
    const map = { '1': 0, '2': 1, '3': 2, '4': 3, 'a': 0, 's': 1, 'd': 2, 'f': 3 };
    if (k in map) { ev.preventDefault(); beatTap(map[k]); }
  });
}

/* ---------- 부팅 ---------- */
function boot() {
  // 화풍(비주얼 스타일)을 먼저 복원 — 타일 팔레트·벡터 스프라이트가 이 값으로 만들어진다
  let savedArt = 'diorama';
  try { savedArt = localStorage.getItem(STORAGE.artStyle) || 'diorama'; } catch (e) { savedArt = 'diorama'; }
  S.artStyle = ART_STYLES[savedArt] ? savedArt : 'diorama';
  document.body.dataset.artStyle = S.artStyle;
  loadArt();
  const savedTheme = localStorage.getItem(STORAGE.theme) || 'default';
  setTheme(savedTheme, false);
  let savedUi = 'warm';
  try { savedUi = localStorage.getItem(STORAGE.uiTheme) || 'warm'; } catch (e) { savedUi = 'warm'; }
  setUiTheme(savedUi, false);
  try { S.showConnBar = localStorage.getItem(STORAGE.connBar) !== '0'; } catch (e) { S.showConnBar = true; }
  applyConnBarPref();
  dockCloseButtons();
  buildToolbar();
  initOrientation();
  initRoomParam();
  initVisitParam();
  initJoinScreen();
  initSplash();
  initGame();
  envLoad();
  initEnvUi();
  audioInit();
  envApply();
  setInterval(envTick, 20000);
  if (ENV.optIn === 'granted') setTimeout(() => { refreshRealWeatherIfPermitted(); }, 2500);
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
      room: room || undefined,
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
  ART_DEF, ART_SIZE, CHAR_SIZE, CHAR_STYLE, artHeight, artTopTrim, npcVisualPos,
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
  setGhTab, openFarmPick, openRequests, renderRequests, renderGhLetters,
  get ghTab() { return ghTab; },
  get ghSlots() { return ghSlots; },
  get ghLetterOpen() { return ghLetterOpen; },
  set ghLetterOpen(v) { ghLetterOpen = v; },
  get ghLetterSel() { return ghLetterSel; },
  get requests() { return S.me?.requests || null; },
  get letters() { return S.me?.letters || null; },
  sendMsg(obj) { send(obj); },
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
  setUiTheme, setTheme, setArtStyle, isCartoon,
  get artStyle() { return S.artStyle; },
  get vecReady() { return Object.keys(ART).filter(k => ART[k] && ART[k].vec && ART[k].vec.ready).length; },
  vectorizeImage, syncVectorSprites,
  get uiTheme() { return S.uiTheme; },
  openShopModal, openTownHall, openMailbox, renderShop, renderTownhall, renderMailbox, setSettingsTab,
  get settingsTab() { return settingsTab; },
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
  labelGeometry,
  get worldScale() { return RS; },
  get spriteSizes() { return Object.fromEntries(Object.entries(ART).filter(([, a]) => a.ready).map(([k, a]) => [k, [a.img.naturalWidth, a.img.naturalHeight]])); },
  get missionTab() { return missionTab; },
  set missionTab(v) { missionTab = v; renderMission(); },
  rollLobbyCharacter, get lobbyJob() { return lobbyJob; },
  get lobbyStyle() { return lobbyStyle; },
  get lobbyRare() { return isRareStyle(lobbyStyle); },
  isRareStyle, RARE_STYLE_ORDER,
  invitePayload, copyInvite, updateVisitBar, setThTab, renderVisitPane, normalizeFriendCode,
  /* 🤝 Phase 8 검수 훅 — 협동 · 튜토리얼 · NPC 선제 접근 */
  get coop() { return coopViewNow(); },
  get coopPeers() { return coopPeers(); },
  get coopOccupants() { return coopOccupants(); },
  get tutorialOpen() { return isTutorialOpen(); },
  get tutorialStep() { return S.tutorialStep; },
  get npcAsk() { return S.npcAsk; },
  get npcEmotions() { return S.npcEmotions; },
  labelHitboxList, triggerNpcFireworkReaction, npcExpress, activateNpcBubble,
  get npcApproach() { return S.npcApproach; },
  get lastGiftIn() { return S.lastGiftIn; },
  get lastPhoto() { return S.lastPhoto; },
  get tutorialDoneLocal() { return tutorialDoneLocally(); },
  villageKeyOf, curVillageKey, isMyVillage, presenceKey, msgOwnerIsHere,
  maybeStartTutorial, tutorialNext, tutorialSkip, renderCoopBar, renderCoopHere, renderGuestbook,
  openGiftModal, renderGiftModal, sendGift, openCoopWater, renderCoopWater, waterPlot,
  startCoopTreasure, takeGroupPhoto, buildPhotoPostcard, downloadPhoto, openNpcAsk, renderTutorial,
  treasureCooldownLeft, updateCoopTreasureCool,
  buildPhotoPostcardUrl() { try { return buildPhotoPostcard().toDataURL('image/png'); } catch (e) { return null; } },
  /* 🌦️ 날씨·시간대 & 🎵 오디오 검수 훅 */
  get fences() { return FENCE_INFO; },
  drawWalkSprite, charSprite, drawCharAt, groundShadow, charAnimFrames, CHAR_ANIM,
  get charAnimHits() { return CHAR_ANIM_HITS; },
  get charAnimCacheSize() { return CHAR_ANIM_CACHE.size; },
  get terrain() { return terrainCanvas; },
  get RS() { return RS; },
  get env() { return ENV; },
  get audio() { return AUDIO; },
  get sfxNames() { return Object.keys(SFX); },
  setWeatherMode, setTimeMode, envApply, envSyncUi, envBadgeInfo, weatherOptInFlow, weatherOptOutFlow, envEffective,
  fetchRealWeather, refreshRealWeatherIfPermitted, openSettings, toggleMute,
  setBgmTrack, setBgmOn, setSfxOn, setBgmVol, setSfxVol, sfxPlay, audioResolveTrack,
  setConnBarVisible, applyConnBarPref,
  get connBarVisible() { return S.showConnBar; },
  get bgmKey() { return AUDIO.current; },
  get bgmUrl() { return AUDIO.el ? AUDIO.el.src : null; },
  /* 🌿 Phase 9 검수 훅 — 🎣 낚시 · 🏡 명성/꾸미기 · 🦋 생물 · 🏗️ 랜드마크 · 🎨 벽화 · 🎵 가든 비트 */
  openNature, setNatureTab, openLandmark, openMural, openBeat, startDecorMode, cancelDecorMode, handleDecorTap,
  fishReelNow, stopFishBar, loadFeatureMeta, regenerateCreatures, maybeRefreshCreatures, addConfetti, updateRepBadge,
  muralPaintCell, flushMuralPaint, beatTap, stopBeatPlay, startBeatPlay, renderDecorDrawer, renderNature, renderBeat,
  get meta() { return S.meta; },
  get fishCast() { return S.fishCast; },
  get creatures() { return S.creatures; },
  get decorMode() { return S.decorMode; }, decorGhostInfo: () => { const t = decorGhostTileOf(); return S.decorMode ? { item: S.decorMode.item, rot: S.decorMode.rot || 0, tile: t, ok: t ? decorGhostTileFree(t.x, t.y) : false } : null; },
  get decorSel() { return S.decorSel; },
  get muralDraft() { return S.muralDraft; },
  get muralPending() { return S.muralPending; },
  get muralSel() { return S.muralSel; },
  set muralSel(v) { S.muralSel = v; },
  get beatView() { return S.beatView; },
  get beatPlay() { return S.beatPlay; },
  get observeFx() { return S.observeFx; },
  get confetti() { return S.confetti; },
  get natureTab() { return S.natureTab; },
  decorPoint(x, y) {
    const z = T.heights[idxOf(x, y)] || 0;
    const { sx, sy } = tileScreen(x, y, z);
    const p = worldToClient(sx, sy + 12);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y };
  },
  landmarkPoint() {
    const s = S.village?.landmark?.site || { x: 20, y: 26 };
    const { sx, sy } = tileScreen(s.x, s.y, T.heights[idxOf(s.x, s.y)] || 0);
    const p = worldToClient(sx, sy - 28);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y };
  },
  muralPoint() {
    const { sx, sy } = tileScreen(27, 20, T.heights[idxOf(27, 20)] || 0);
    const p = worldToClient(sx, sy - 24);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y };
  },
  creaturePoint(c) {
    const z = T.heights[idxOf(c.x, c.y)] || 0;
    const { sx, sy } = tileScreen(c.x + 0.5, c.y + 0.5, z);
    const p = worldToClient(sx, sy - 4);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y };
  },
  /* 🧺 시세·가판대 · 🎆 주말 축제 불꽃놀이 · 🐾 따라다니는 펫 검수 훅 */
  STALL_SITE, FESTIVAL_LANTERNS,
  openFireworks, closeFireworks, seekFireworks, toggleFwSound, toggleFireworks, syncFireworksToggle, festivalNow, festivalIsActive, syncFestivalUi,
  openReputation, renderReputationModal, showLevelUpBanner,
  openMarketModal, setMarketTab, renderMarket, renderMarketStall, tapStall, renderPetWardrobe, openMePopup, renderMeCard, myCharHit, drawPetSprite, updatePetFollow,
  get market() { return S.market; },
  get marketTab() { return S.marketTab; },
  get marketPick() { return S.marketPick; },
  set marketPick(v) { S.marketPick = v; },
  get stallQty() { return S.stallQty; },
  set stallQty(v) { S.stallQty = v; },
  get stall() { return S.village?.stall || null; },
  get festival() { return festivalNow(); },
  get pets() { return S.me?.pets || null; },
  get petFollow() { return S.petFollow; },
  get fireworksOpen() { return FW.open; },
  get fireworksPaused() { return FW.paused; },
  get fireworksTime() { return FW.engine ? FW.engine.time : 0; },
  get fireworksAudioOn() { return FW.audioOn; },
  get lastBurstInfo() { return S.lastBurstInfo; },
  get fireworksShots() { return window.PorongFireworks ? window.PorongFireworks.getShow().length : 0; },
  get fireworksLoopSec() { return window.PorongFireworks ? window.PorongFireworks.LOOP_SECONDS : 0; },
  stallPoint() {
    const z = T.heights[idxOf(STALL_SITE.x, STALL_SITE.y)] || 0;
    const { sx, sy } = tileScreen(STALL_SITE.x, STALL_SITE.y, z);
    const p = worldToClient(sx, sy + 12 - 26);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y };
  },
  petPoint(key = 'me') {
    const st = S.petFollow.get(key);
    if (!st) return null;
    const { sx, sy } = tileScreen(st.x, st.y, 0);
    const p = worldToClient(sx, sy + 4);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y };
  },
  myCharPoint() {
    if (!S.me) return null;
    const { sx, sy } = tileScreen(S.pos.x, S.pos.y, 0);
    const H = CHAR_SIZE[S.me.style] || 40;
    const p = worldToClient(sx, sy + 14 - H * 0.55);
    const v = localToViewport(p.x, p.y);
    return { x: v.x, y: v.y };
  },
  /* ---------- Phase 10.5 검수용 훅: NPC 일상 상태 스냅샷·강제 행동, 온실 단계 미리보기 ---------- */
  npcLifeSnapshot() {
    return S.npcs.map(n => {
      const r = S.npcRoam.get(n.id);
      return { id: n.id, name: n.name, templateId: n.templateId, x: r ? +r.x.toFixed(2) : null, y: r ? +r.y.toFixed(2) : null,
        act: r && r.act ? { kind: r.act.kind, phase: r.act.phase, sit: !!r.act.sit, emoji: r.act.emoji || '' } : null };
    });
  },
  npcForceAct(kind, npcIdx = 0, decorIdx = null) {
    const n = S.npcs[npcIdx % Math.max(1, S.npcs.length)];
    const rp = n && S.npcRoam.get(n.id);
    if (!n || !rp) return null;
    const ts = performance.now();
    const spots = npcSpots();
    const setDo = (r2, pt, act) => {
      r2.x = pt.x; r2.y = pt.y; r2.tx = pt.x; r2.ty = pt.y; r2.npcPath = null; r2.moving = false; r2.dashing = false;
      r2.act = Object.assign({ phase: 'do', startedAt: ts, until: ts + 22000 }, act);
      if (act.face !== undefined) r2.facing = act.face;
    };
    npcCancelAct(rp);
    if (kind === 'chat_npc') {
      const o = S.npcs[(npcIdx + 1) % S.npcs.length];
      const op = o && S.npcRoam.get(o.id);
      if (!o || !op || o.id === n.id) return null;
      npcCancelAct(op);
      // 광장(또는 가판대 앞)에서 서로 마주 설 두 자리를 찾는다
      let pa = null, pb = null;
      for (const pool of [spots.stall, spots.plaza, spots.gh]) {
        for (const p of pool) { for (const q of pool) { if (p === q) continue; const d = Math.hypot(p.x - q.x, p.y - q.y); if (d >= 0.9 && d <= 1.25) { pa = p; pb = q; break; } } if (pa) break; }
        if (pa) break;
      }
      if (!pa) return null;
      setDo(rp, pa, { kind, partnerId: o.id, face: (((pb.x - pa.x) - (pb.y - pa.y)) >= 0) ? 1 : -1, startedAt: ts, until: ts + 22000 });
      setDo(op, pb, { kind, partnerId: n.id, face: (((pa.x - pb.x) - (pa.y - pb.y)) >= 0) ? 1 : -1, startedAt: ts, until: ts + 22000 });
      npcExpress(n.id, '💬', '수다수다~', 2400);
      npcExpress(o.id, '😄', '맞아맞아!', 2400, { startAt: ts + 1000 });
      return { kind, a: n.id, b: o.id, x: pa.x, y: pa.y };
    }
    if (kind === 'inspect_crop' || kind === 'water_garden') {
      const pt = spots.gh[(npcIdx % Math.max(1, spots.gh.length))];
      if (!pt) return null;
      const act = kind === 'inspect_crop'
        ? { kind, emoji: '🔍', text: '잎이 싱싱하다!', lean: 0.12 }
        : { kind, emoji: '💧', text: '물 한 모금~', lean: 0.16 };
      setDo(rp, pt, act); npcExpress(n.id, act.emoji, act.text, 2600);
      return { kind, npc: n.id };
    }
    if (kind === 'fish_watch') {
      const wt = spots.water[0]; if (!wt) return null;
      setDo(rp, wt, { kind, emoji: '🎣', text: '물결이 잔잔하네~', lean: 0.05 });
      npcExpress(n.id, '🎣', '물결이 잔잔하네~', 2600);
      return { kind, npc: n.id };
    }
    if (kind === 'browse_stall') {
      const pt = spots.stall[0]; if (!pt) return null;
      setDo(rp, pt, { kind, emoji: '🧺', text: '뭐가 있나~', lean: 0.04 });
      npcExpress(n.id, '🧺', '뭐가 있나~', 2600);
      return { kind, npc: n.id };
    }
    if (kind === 'use_decor') {
      const decor = (T.decor || []).filter(d => d && d.active !== false);
      const d = decor[(decorIdx == null ? npcIdx : decorIdx) % Math.max(1, decor.length)];
      if (!d) return null;
      const near = [[d.x + 1, d.y], [d.x - 1, d.y], [d.x, d.y + 1], [d.x, d.y - 1], [d.x, d.y]].filter(([x, y]) => x >= 0 && y >= 0 && x < MAP_N && y < MAP_N && walkable(x, y));
      if (!near.length) return null;
      const [nx, ny] = near[0];
      const info = npcDecorAct(d);
      const face = (((d.x - nx) - (d.y - ny)) >= 0) ? 1 : -1;
      setDo(rp, { x: nx + 0.5, y: ny + 0.5 }, { kind, sit: info.sit, emoji: info.emoji, face, decorItem: d.item });
      npcExpress(n.id, info.emoji, info.texts[0], 2600);
      return { kind, npc: n.id, item: d.item, x: nx + 0.5, y: ny + 0.5 };
    }
    if (kind === 'sprint') {
      const pt = spots.plaza[0] || spots.gh[0]; if (!pt) return null;
      setDo(rp, pt, { kind, emoji: '💨', text: '빠샤—!', sprint: true });
      return { kind, npc: n.id };
    }
    return null;
  },
  setGhPreviewLevel(lv) {
    if (!S.me || !S.me.garden) return false;
    const n = Math.max(1, Math.min(5, Math.floor(Number(lv) || 1)));
    const g = S.me.garden;
    g.level = n;
    g.slots = [6, 9, 12, 16, 20][n - 1];
    g.levelName = ['새싹 온실', '햇살 온실', '별빛 온실', '달빛 온실', '오로라 온실'][n - 1];
    g.levelBadge = '🌿'.repeat(n);
    g.xpNext = [80, 160, 300, 500, null][n - 1];
    if (!(Number(g.xp) >= 0)) g.xp = 0;
    if (!Array.isArray(g.plots)) g.plots = [];
    while (g.plots.length < g.slots) g.plots.push(null);
    if (g.plots.length > g.slots) g.plots.length = g.slots;
    if ($('#mGreenhouse')?.classList.contains('open')) renderGreenhouse();
    updateHarvest();
    return n;
  },
};

document.addEventListener('DOMContentLoaded', boot);
