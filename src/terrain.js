/* 포롱 온실 마을 — 지형 생성 (서버/테스트 공용)
   48×48 타일 (2,304타일) · 24×24 쿼드런트 4장을 이어 붙인 정사각형 섬
   · 쿼드런트마다 다른 프리셋(강변·연못·쌍둥이섬·계단식·숲속)이 시드로 랜덤 배치
   · 중앙 (23,23) 2×2 유리 온실 + 10×10 중앙 광장
   · 계획형 마을: 광장 테두리 길 + 순환로(20×20) + 네 방향 대로 + 건물 10채 터
     (마을회관·상점·집 8채). 길은 땅에서는 조약돌('s'), 물에서는 나무 다리('p')로 이어져
     시작 광장에서 모든 건물 앞마당·자재 노드까지 물에 막히지 않고 걸어갈 수 있다.
   · 물 비율 20~60% 가드 · 시작 광장에서 모든 땅이 이어지도록 다리 연결 */

export const MAP_N = 48;
export const MAP_TILES = MAP_N * MAP_N;
export const BLOCK = 3;
export const WATER_MIN = 0.2;
export const WATER_MAX = 0.6;

/* 유리 온실(고정 랜드마크) — 48×48 한가운데 2×2 네 칸 */
export const GH = [[23, 23], [24, 23], [23, 24], [24, 24]];
export const GH_CENTER = { x: 23.5, y: 23.5 };
export const PLAZA = [
  [22, 23], [25, 23], [22, 24], [25, 24],
  [23, 22], [24, 22], [23, 25], [24, 25]
];
/* 플레이어 시작 타일 (온실 남쪽 광장 앞) */
export const START_POS = { x: 22.5, y: 25.5 };
/* 중앙 광장 평탄 구역 (온실·광장 포함 10×10) */
export const CENTER_CLEAR = { x0: 19, y0: 19, x1: 28, y1: 28 };

/* ---------- 계획형 마을 구역 ----------
   중앙 광장(10×10) 바깥으로 순환로(12..35 테두리)와 네 방향 대로를 깔고,
   집 8채는 순환로 바깥 사분면마다 2채씩 넓게 흩어 놓는다. 문 앞 짧은 동네 길(lane)이
   순환로에 닿는다. 길은 땅이면 조약돌('s'), 물이면 나무 다리('p'). */
export const RING_RECT = { x0: 12, y0: 12, x1: 35, y1: 35 };
export const AVENUES = [
  { x0: 23, x1: 24, y0: 9, y1: 18 },    // 북쪽 대로 — 마을회관 앞
  { x0: 23, x1: 24, y0: 29, y1: 38 },   // 남쪽 대로 — 상점 앞
  { x0: 8, x1: 18, y0: 23, y1: 24 },    // 서쪽 대로
  { x0: 29, x1: 39, y0: 23, y1: 24 }    // 동쪽 대로
];
/* 건물 터 — x,y 는 건물 발자리, 문(door)은 항상 (x, y+1) 로 남쪽을 향한다.
   집 8채는 사분면(NW·NE·SW·SE)마다 2채씩, 서로 10타일 이상 떨어져 자기 앞마당을 갖는다.
   lane 은 문 앞에서 순환로까지 이어지는 동네 길 타일 (문 타일은 따로 길로 깔린다). */
export const PLOTS = [
  { kind: 'townhall', x: 23, y: 8 },    // door (23,9) 북쪽 대로
  { kind: 'shop', x: 23, y: 37 },       // door (23,38) 남쪽 대로
  // ── NW 사분면
  { kind: 'house', x: 13, y: 8, lane: [[13, 10], [13, 11]] },            // door (13,9) → 순환로 (13,12)
  { kind: 'house', x: 8, y: 18, lane: [[9, 19], [10, 19], [11, 19]] },    // door (8,19) → 순환로 (12,19)
  // ── NE 사분면
  { kind: 'house', x: 34, y: 8, lane: [[34, 10], [34, 11]] },            // door (34,9) → 순환로 (34,12)
  { kind: 'house', x: 39, y: 18, lane: [[38, 19], [37, 19], [36, 19]] },  // door (39,19) → 순환로 (35,19)
  // ── SW 사분면
  { kind: 'house', x: 8, y: 29, lane: [[9, 30], [10, 30], [11, 30]] },    // door (8,30) → 순환로 (12,30)
  { kind: 'house', x: 13, y: 39, lane: [[14, 40], [15, 40], [15, 39], [15, 38], [15, 37], [15, 36]] }, // door (13,40) → 순환로 (15,35)
  // ── SE 사분면
  { kind: 'house', x: 39, y: 29, lane: [[38, 30], [37, 30], [36, 30]] },  // door (39,30) → 순환로 (35,30)
  { kind: 'house', x: 34, y: 39, lane: [[33, 40], [32, 40], [32, 39], [32, 38], [32, 37], [32, 36]] } // door (34,40) → 순환로 (32,35)
];
/* ---------- Phase 11 시설 3곳 — 서로 멀리 떨어진 독립 구역 ----------
   🍳 찻집(북동) · ✉️ 우체국(북서) · 🛍️ 플리마켓 광장(남서).
   광장·온실 다락다락 붙지 않도록 사분면 안쪽에 각자의 마당(yard)·바닥(court)을 갖고
   순환로·대로에 바로 닿는 입구 길(lane)로 이어진다. court 타일은 공사로 덮지 않는다. */
export const V3_LOTS = {
  teahouse: {
    x: 31, y: 19,
    court: { x0: 29, y0: 17, x1: 33, y1: 21 },
    yard: { x0: 28, y0: 17, x1: 34, y1: 22 },
    lane: [[34, 19]]                       // → 순환로 (35,19)
  },
  post: {
    x: 15, y: 19,
    court: { x0: 13, y0: 17, x1: 17, y1: 21 },
    yard: { x0: 12, y0: 17, x1: 18, y1: 22 },
    lane: [[15, 22]]                       // → 서쪽 대로 (15,23)
  },
  flea: {
    owner: { x: 32, y: 32 },               // 🧺 가판대(STALL_SITE) 자리 · 플리마켓 주인 가판대 (남동 구역 광장)
    guests: [{ x: 29, y: 29 }, { x: 32, y: 29 }, { x: 29, y: 32 }],
    sign: { x: 34, y: 27 },                // 플리마켓 현수막 간판 (광장 북동 모서리)
    court: { x0: 29, y0: 28, x1: 34, y1: 33 },
    yard: { x0: 28, y0: 27, x1: 35, y1: 33 },
    lane: [[31, 34]]                       // → 남쪽 순환로(y=35) · 직진으로 동쪽 순환로(x=35)에 닿는다
  }
};
/** 시설 구역(yard) 안인가 — 물을 잔디로 펴고 장식·노드를 두지 않는다 */
export function isV3YardTile(x, y) {
  return Object.values(V3_LOTS).some(l => inRect(l.yard, x, y));
}
/** 시설 바닥(court)·건물·간판·가판대 자리인가 — 공사 보호 + 장식 제외 */
export function isV3CourtTile(x, y) {
  for (const l of Object.values(V3_LOTS)) {
    if (inRect(l.court, x, y)) return true;
  }
  const f = V3_LOTS.flea;
  if (f.sign.x === x && f.sign.y === y) return true;
  if (f.owner.x === x && f.owner.y === y) return true;
  if (f.guests.some(g => g.x === x && g.y === y)) return true;
  return false;
}
/** 시설 입구 길(lane) 타일인가 */
export function isV3LaneTile(x, y) {
  return Object.values(V3_LOTS).some(l => (l.lane || []).some(([lx, ly]) => lx === x && ly === y));
}

/* 야외 밭 — 중앙 광장 좌우 대로(서쪽 y=23..24 · 동쪽 y=23..24)에 바로 닿은 흙밭 구역.
   타일 'd'(밭 흙) 위에 작물은 map.farm{idx:{crop,readyAt,growMs,planted,regrow}} 로 자란다. */
export const FARM_PLOTS = [
  { x0: 13, y0: 25, w: 4, h: 2 },    // 서쪽 밭 — 서쪽 대로·순환로(x=12) 바로 옆
  { x0: 31, y0: 25, w: 4, h: 2 }     // 동쪽 밭 — 동쪽 대로 바로 옆
];
export function isFarmTile(x, y) {
  return FARM_PLOTS.some(f => x >= f.x0 && x < f.x0 + f.w && y >= f.y0 && y < f.y0 + f.h);
}
/** 밭 둘레 1칸까지 포함한 정리 구역 (나무·바위·자재 노드를 두지 않는다) */
export function isFarmArea(x, y) {
  return FARM_PLOTS.some(f => x >= f.x0 - 1 && x <= f.x0 + f.w && y >= f.y0 - 1 && y <= f.y0 + f.h);
}
/** 야외 밭 기본 작물 패턴(이미 다 자란 상태로 배치) */
export const FARM_BASE_CROPS = ['strawberry', 'basil', 'lavender', 'goldapple'];

/* ---------- 주민 집 8채별 밭 — 집마다 랜덤한 모양·배치로 2~2.5배 확장 ----------
   기존 대표 밭 한 곳(4×2 = 8칸)의 2.0~2.5배 = 16~20칸을, 주민 집 8채의 앞마당(7×5) 안에
   집마다 다른 모양·크기·위치로 넓혀 둔다. 문·동네 길·집·문 앞 4칸은 절대 밭으로 덮지 않아
   울타리 출입구(문·길 쪽 틈)와 도보 동선(BFS)이 그대로 열려 있다. */
export const HOUSE_FARM_BASE = 8;      // 기존 대표 밭 한 곳 크기

export const HOUSE_FARM_MIN = 16;      // 2.0×
export const HOUSE_FARM_MAX = 20;      // 2.5×

/** 집 앞마당에서 밭으로 쓸 수 있는 후보 칸 (집·문·동네 길·문 앞 4칸 제외) */
export function houseYardFarmCandidates(plot) {
  const out = [];
  const x0 = plot.x - 3, x1 = plot.x + 3, y0 = plot.y - 3, y1 = plot.y + 1;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!inMap(x, y)) continue;
      if (x === plot.x && y === plot.y) continue;                       // 집 발자리
      if (x === plot.x && y === plot.y + 1) continue;                   // 문
      if (isLaneTile(x, y) || isDoorTile(x, y) || isVillageRoad(x, y)) continue;  // 길·동네 길
      if (Math.abs(x - plot.x) + Math.abs(y - plot.y) <= 1) continue;            // 집 바로 옆 4칸
      if (Math.abs(x - plot.x) + Math.abs(y - (plot.y + 1)) <= 1) continue;      // 문 바로 옆 4칸
      out.push([x, y]);
    }
  }
  return out;
}

/** 집 8채별 밭 타일 목록 — 시드로 집마다 다른 모양(무작위 성장 덩어리)과 크기(16~20칸)를 만든다 */
export function genHouseFarms(seed) {
  const houses = PLOTS.filter(p => p.kind === 'house');
  const rnd = mulberry32((((seed >>> 0) ^ 0x7f4a7c15) >>> 0));
  const out = [];
  const seenShapes = new Set();
  for (const p of houses) {
    const cand = houseYardFarmCandidates(p);
    const candSet = new Set(cand.map(([x, y]) => idxOf(x, y)));
    if (!cand.length) { out.push([]); continue; }
    let cells = null;
    // 집 8채가 서로 다른 모양이 되록 최대 6번까지 다시 뽑는다 (집 상대 좌표 집합 기준)
    for (let attempt = 0; attempt < 6; attempt++) {
      const target = Math.min(cand.length, HOUSE_FARM_MIN + Math.floor(rnd() * (HOUSE_FARM_MAX - HOUSE_FARM_MIN + 1)));
      const chosen = new Set();
      const start = cand[Math.floor(rnd() * cand.length)];
      chosen.add(idxOf(start[0], start[1]));
      let guard = 0;
      while (chosen.size < target && guard++ < 600) {
        const frontier = [];
        for (const k of chosen) {
          const x = k % MAP_N, y = Math.floor(k / MAP_N);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ni = idxOf(x + dx, y + dy);
            if (candSet.has(ni) && !chosen.has(ni)) frontier.push(ni);
          }
        }
        if (!frontier.length) break;
        // 살짝 덩어리진 모양이 되도록 무작위로 한 칸씩 — 집마다 모양이 달라진다
        chosen.add(frontier[Math.floor(rnd() * frontier.length)]);
      }
      if (chosen.size < target) {
        const rest = cand.map(([x, y]) => idxOf(x, y)).filter(k => !chosen.has(k));
        while (chosen.size < target && rest.length) {
          const j = Math.floor(rnd() * rest.length);
          chosen.add(rest.splice(j, 1)[0]);
        }
      }
      const candCells = [...chosen].map(k => [k % MAP_N, Math.floor(k / MAP_N)]);
      candCells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      const sig = candCells.map(([x, y]) => `${x - p.x},${y - p.y}`).join('|');
      cells = candCells;
      if (!seenShapes.has(sig) || attempt === 5) { seenShapes.add(sig); break; }
    }
    out.push(cells);
  }
  return out;
}

/* 마을 구역(평탄·깔끔하게 비워 두는 구역) — 이 안에는 랜덤 나무·바위를 뿌리지 않는다 */
export const VILLAGE_ZONE = { x0: 10, y0: 10, x1: 37, y1: 37 };
/* 집·상점·마을회관 둘레를 나무에서 비워 두는 반경 — 지붕과 문이 가려지지 않게 */
export const HOUSE_CLEAR = 4;
/* 지도 배치 판(집 위치·길)이 바뀌면 올린다 — 저장된 마을을 새 배치로 다시 만든다 */
export const MAP_VERSION = 5;   // v5: Phase 11 시설(찻집·우체국·플리마켓) 독립 구역 배치

const inRect = (r, x, y) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;

/** 집 문 앞 동네 길 타일인가 (문 → 순환로) */
export function isLaneTile(x, y) {
  return PLOTS.some(p => (p.lane || []).some(([lx, ly]) => lx === x && ly === y));
}

/** 건물 문 앞 자리(항상 길로 깔리는 타일)인가 */
export function isDoorTile(x, y) {
  return PLOTS.some(p => p.x === x && p.y + 1 === y);
}

/** 계획형 마을 길 타일인가 (광장 테두리 · 온실 둘레 · 순환로 · 네 방향 대로 · 동네 길) */
export function isVillageRoad(x, y) {
  if (!inMap(x, y)) return false;
  const c = CENTER_CLEAR;
  if (inRect(c, x, y) && (x === c.x0 || x === c.x1 || y === c.y0 || y === c.y1)) return true;
  if (PLAZA.some(([px, py]) => px === x && py === y)) return true;
  if (x === Math.floor(START_POS.x) && y === Math.floor(START_POS.y)) return true;
  const rg = RING_RECT;
  if (inRect(rg, x, y) && (x === rg.x0 || x === rg.x1 || y === rg.y0 || y === rg.y1)) return true;
  for (const a of AVENUES) if (inRect(a, x, y)) return true;
  if (isLaneTile(x, y) || isDoorTile(x, y) || isV3LaneTile(x, y)) return true;
  return false;
}

/** 건물 발자리 타일인가 */
export function isPlotTile(x, y) {
  return PLOTS.some(p => p.x === x && p.y === y);
}

/** 건물 앞마당·터 주변 정리 구역 (물→땅으로 펴고 장식·노드를 두지 않는다) */
export function isYardTile(x, y) {
  return PLOTS.some(p => x >= p.x - 3 && x <= p.x + 3 && y >= p.y - 3 && y <= p.y + 1);
}

/** 마을 구역 안인가 */
export function isVillageZone(x, y) {
  return inRect(VILLAGE_ZONE, x, y);
}

/** 길 바로 옆(4방향) 한 칸 — 길이 잘 보이도록 장식을 비워 둔다 */
export function isRoadVerge(x, y) {
  return isVillageRoad(x - 1, y) || isVillageRoad(x + 1, y) || isVillageRoad(x, y - 1) || isVillageRoad(x, y + 1);
}

/** 마을에서 장식·노드를 두지 않는 타일 (길·마을 구역·건물 터·광장) */
export function isVillageGround(x, y) {
  return isVillageRoad(x, y) || isRoadVerge(x, y) || isYardTile(x, y) || isPlotTile(x, y)
    || isFarmArea(x, y) || isVillageZone(x, y) || inRect(CENTER_CLEAR, x, y) || isLandmarkTile(x, y)
    || isV3YardTile(x, y) || isV3CourtTile(x, y);
}

export const PRESETS = {
  river: {
    name: '강변 온실', emoji: '🌊', water: 0.24, hills: 0,
    desc: 'S자 개울이 중앙을 가로지르는 기본형. 다리와 물길.'
  },
  pond: {
    name: '언덕 연못', emoji: '⛰️', water: 0.26, hills: 2,
    desc: '구릉 위 큰 연못. 전망 좋은 3단 언덕.'
  },
  twins: {
    name: '쌍둥이 섬', emoji: '🏝️', water: 0.5, hills: 0,
    desc: '물에 둘러싸인 두 섬. 부두로 이어진 마을.'
  },
  terrace: {
    name: '계단식 정원', emoji: '🪜', water: 0.22, hills: 2,
    desc: '3단 계단밭과 가장자리 물길.'
  },
  forest: {
    name: '숲속 샛강', emoji: '🌳', water: 0.24, hills: 1,
    desc: '나무가 우거진 샛강 마을. 그늘과 이끼.'
  }
};
export const PRESET_ORDER = ['river', 'pond', 'twins', 'terrace', 'forest'];

/* 지형 공사 4종 (비용은 3×3 블록 단위) */
export const OPS = {
  path: { name: '길', icon: '🛤️', coins: 60, mat: 'wood', matN: 15, tile: 'p', hint: '풀·모래 → 흙길 / 물 → 나무 다리' },
  flower: { name: '꽃밭', icon: '🌸', coins: 120, mat: 'seed', matN: 30, tile: 'f', hint: '풀밭 → 꽃밭' },
  water: { name: '연못', icon: '💧', coins: 150, mat: 'stone', matN: 40, tile: 'w', hint: '땅 → 물' },
  land: { name: '매립', icon: '🪨', coins: 180, mat: 'stone', matN: 50, tile: 'g', hint: '물 → 땅' },
  farm: { name: '밭', icon: '🌾', coins: 80, mat: 'seed', matN: 20, tile: 'd', hint: '풀밭 → 밭 (씨앗을 심어요)' }
};

export const MAT_INFO = {
  wood: { name: '목재', icon: '🪵' },
  seed: { name: '꽃씨', icon: '🌸' },
  stone: { name: '돌', icon: '🪨' },
  rare: { name: '희귀 자재', icon: '💠' }
};

/* 건물 스프라이트 — 집 4가지 모양(2채씩 8채) + 상점 + 마을회관 */
export const HOUSE_SPRITES = ['house1', 'house2', 'house3', 'house4'];
export const NODE_COUNT = 64;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2654435761) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export const idxOf = (x, y) => y * MAP_N + x;
export const inMap = (x, y) => x >= 0 && y >= 0 && x < MAP_N && y < MAP_N;

export function countWater(tiles) {
  let n = 0;
  for (const t of tiles) if (t === 'w') n++;
  return n;
}
export const waterRatio = tiles => countWater(tiles) / MAP_TILES;

/* ---------- 24×24 쿼드런트 하나 (기존 지형 모양 생성기) ---------- */
function genPatch24(presetKey, seed) {
  const N = 24;
  const t = new Array(N * N).fill('g');
  const z = new Array(N * N).fill(0);
  const rnd = mulberry32(seed >>> 0);
  const set = (x, y, c) => { if (x >= 0 && y >= 0 && x < N && y < N) t[y * N + x] = c; };
  const get = (x, y) => (x >= 0 && y >= 0 && x < N && y < N ? t[y * N + x] : null);

  if (presetKey === 'river') {
    const phase = rnd() * 6.283, amp = 2.0 + rnd() * 1.8, wid = 4.6 + rnd() * 1.8;
    for (let y = 0; y < N; y++) {
      const cx = 11.0 + Math.sin(y * 0.27 + phase) * amp;
      for (let x = 0; x < N; x++) if (Math.abs(x + 0.5 - cx) < wid / 2) set(x, y, 'w');
    }
  } else if (presetKey === 'pond') {
    const cx = 8.5 + rnd() * 7.0, cy = 8.5 + rnd() * 7.0, r = 6.3 + rnd() * 1.3;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d < r) { set(x, y, 'w'); z[y * N + x] = 0; continue; }
      z[y * N + x] = Math.max(0, Math.min(2, Math.floor((d - r) / 3.1)));
    }
  } else if (presetKey === 'twins') {
    t.fill('w');
    const c1 = [5.8 + rnd() * 2.4, 5.8 + rnd() * 2.4], r1 = 5.9 + rnd() * 1.2;
    const c2 = [16.4 + rnd() * 2.2, 16.0 + rnd() * 2.2], r2 = 6.4 + rnd() * 1.4;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (Math.hypot(x - c1[0], y - c1[1]) < r1) set(x, y, 'g');
      if (Math.hypot(x - c2[0], y - c2[1]) < r2) set(x, y, 'g');
    }
    for (let x = 8; x <= 15; x++) if (get(x, 12) === 'w') set(x, 12, 's');
    for (let x = 8; x <= 15; x++) if (get(x, 11) === 'w') set(x, 11, 's');
  } else if (presetKey === 'terrace') {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      z[y * N + x] = Math.max(0, Math.min(2, Math.floor((x + y) / 12) - 1));
    }
    const phase = rnd() * 6.283;
    for (let y = 0; y < N; y++) {
      const cx = 19.0 + Math.sin(y * 0.32 + phase) * 2.2;
      for (let x = 0; x < N; x++) if (Math.abs(x + 0.5 - cx) < 1.5) set(x, y, 'w');
    }
    const pcx = 5.4 + rnd() * 2.4, pcy = 17.4 + rnd() * 2.4;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (Math.hypot(x - pcx, y - pcy) < 4.3) set(x, y, 'w');
    }
  } else { // forest
    const phase = rnd() * 6.283;
    for (let y = 0; y < N; y++) {
      const cx = 3.0 + y * 0.76 + Math.sin(y * 0.42 + phase) * 1.9;
      for (let x = 0; x < N; x++) if (Math.abs(x + 0.5 - cx) < 1.25) set(x, y, 'w');
    }
    const pcx = 18.2 + rnd() * 2.2, pcy = 4.6 + rnd() * 2.2;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (Math.hypot(x - pcx, y - pcy) < 4.2) set(x, y, 'w');
    }
  }

  return { tiles: t, heights: z };
}

const isCenterClear = (x, y) => x >= CENTER_CLEAR.x0 && x <= CENTER_CLEAR.x1 && y >= CENTER_CLEAR.y0 && y <= CENTER_CLEAR.y1;
const isLandmark = (x, y) => GH.some(([gx, gy]) => gx === x && gy === y)
  || PLAZA.some(([gx, gy]) => gx === x && gy === y)
  || (x === Math.floor(START_POS.x) && y === Math.floor(START_POS.y));

/** 물 비율 가드 — 중앙 광장·온실·길·건물 터는 물로 덮지 않는다 */
function fixWater(t, z, seed) {
  const min = Math.ceil(WATER_MIN * MAP_TILES);
  const max = Math.floor(WATER_MAX * MAP_TILES);
  const rnd = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const blocked = (x, y) => isLandmark(x, y) || isCenterClear(x, y) || isVillageRoad(x, y) || isYardTile(x, y) || isPlotTile(x, y) || isFarmArea(x, y) || isV3YardTile(x, y);
  let guard = 0;
  while (countWater(t) < min && guard++ < 12000) {
    const x = Math.floor(rnd() * MAP_N), y = Math.floor(rnd() * MAP_N);
    const i = idxOf(x, y);
    if (t[i] === 'w' || blocked(x, y)) continue;
    const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => inMap(x + dx, y + dy) && t[idxOf(x + dx, y + dy)] === 'w');
    if (!near) continue;
    t[i] = 'w'; z[i] = 0;
  }
  guard = 0;
  while (countWater(t) > max && guard++ < 12000) {
    const x = Math.floor(rnd() * MAP_N), y = Math.floor(rnd() * MAP_N);
    const i = idxOf(x, y);
    if (t[i] !== 'w' || blocked(x, y)) continue;
    const land = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => inMap(x + dx, y + dy) && t[idxOf(x + dx, y + dy)] !== 'w');
    if (!land) continue;
    t[i] = 's';
  }
}

/** 시작 광장에서 걸어갈 수 있는 모든 땅 덩어리를 물 위 나무 다리('p')로 이어 준다 */
function connectIsland(t, z) {
  const N = MAP_N;
  const isGh = i => { const x = i % N, y = Math.floor(i / N); return GH.some(([gx, gy]) => gx === x && gy === y); };
  const walkable = i => t[i] !== 'w' && !isGh(i);
  const startI = idxOf(Math.floor(START_POS.x), Math.floor(START_POS.y));
  for (let round = 0; round < 32; round++) {
    const comp = new Int32Array(MAP_TILES).fill(-1);
    const comps = [];
    for (let i = 0; i < MAP_TILES; i++) {
      if (!walkable(i) || comp[i] >= 0) continue;
      const cid = comps.length;
      const q = [i]; comp[i] = cid;
      for (let h = 0; h < q.length; h++) {
        const cur = q[h];
        const x = cur % N, y = Math.floor(cur / N);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (!inMap(nx, ny)) continue;
          const ni = idxOf(nx, ny);
          if (!walkable(ni) || comp[ni] >= 0) continue;
          comp[ni] = cid; q.push(ni);
        }
      }
      comps.push({ cid, cells: q });
    }
    if (comps.length <= 1) return;
    const startCid = comp[startI];
    if (startCid < 0) return;
    // 시작 덩어리에서 여러 곳으로 동시에 BFS — 가장 가까운 다른 덩어리를 만나면 그 길을 다리로 놓는다
    const prev = new Int32Array(MAP_TILES).fill(-2);
    const q = [];
    for (const i of comps[startCid].cells) { prev[i] = -1; q.push(i); }
    let found = -1;
    for (let h = 0; h < q.length && found < 0; h++) {
      const cur = q[h];
      const x = cur % N, y = Math.floor(cur / N);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (!inMap(nx, ny)) continue;
        const ni = idxOf(nx, ny);
        if (prev[ni] !== -2 || isGh(ni)) continue;
        prev[ni] = cur;
        if (comp[ni] >= 0 && comp[ni] !== startCid) { found = ni; break; }
        q.push(ni);
      }
    }
    if (found < 0) return;
    for (let cur = found; cur !== -1 && prev[cur] !== -1; cur = prev[cur]) {
      if (t[cur] === 'w') { t[cur] = 'p'; z[cur] = 0; }
    }
  }
}

/** 계획형 마을 배치를 지형에 새긴다 — 광장·길(조약돌/나무다리)·건물 터·앞마당 */
function applyVillageLayout(t, z, seed = 1) {
  const setRoad = (x, y) => {
    const i = idxOf(x, y);
    t[i] = t[i] === 'w' ? 'p' : 's';     // 물 위 길은 나무 다리('p')
    z[i] = 0;
  };
  // 1) 마을 구역(순환로 안쪽)은 평탄하게
  for (let y = RING_RECT.y0; y <= RING_RECT.y1; y++) {
    for (let x = RING_RECT.x0; x <= RING_RECT.x1; x++) z[idxOf(x, y)] = 0;
  }
  // 2) 중앙 10×10 광장 — 테두리는 조약돌 길, 안쪽 네 모서리는 꽃밭
  const c = CENTER_CLEAR;
  for (let y = c.y0; y <= c.y1; y++) {
    for (let x = c.x0; x <= c.x1; x++) {
      const i = idxOf(x, y);
      if (t[i] === 'w') t[i] = 'g';
      z[i] = 0;
      if (x === c.x0 || x === c.x1 || y === c.y0 || y === c.y1) { t[i] = 's'; continue; }
      const corner = (x <= c.x0 + 2 || x >= c.x1 - 2) && (y <= c.y0 + 2 || y >= c.y1 - 2);
      if (corner) t[i] = 'f';                // 광장 꽃밭 (온실 둘레 8타일·꽃밭 제외)
    }
  }
  // 광장 꽃밭 정확히 네 모서리 2×2 — 온실 둘레 길(PLAZA)과 겹치지 않게 다시 정리
  for (let y = c.y0 + 1; y <= c.y1 - 1; y++) {
    for (let x = c.x0 + 1; x <= c.x1 - 1; x++) {
      const i = idxOf(x, y);
      if (isLandmarkTile(x, y) || (x >= 23 && x <= 24 && y >= 23 && y <= 24)) continue;
      const corner = (x <= c.x0 + 2 || x >= c.x1 - 2) && (y <= c.y0 + 2 || y >= c.y1 - 2);
      t[i] = corner ? 'f' : 'g';
    }
  }
  // 3) 순환로 테두리 + 네 방향 대로 + 광장 둘레 길 + 시작 타일 → 길
  const rg = RING_RECT;
  for (let y = rg.y0; y <= rg.y1; y++) {
    for (let x = rg.x0; x <= rg.x1; x++) {
      if (x === rg.x0 || x === rg.x1 || y === rg.y0 || y === rg.y1) setRoad(x, y);
    }
  }
  for (const a of AVENUES) {
    for (let y = a.y0; y <= a.y1; y++) for (let x = a.x0; x <= a.x1; x++) setRoad(x, y);
  }
  for (let y = c.y0; y <= c.y1; y++) {
    for (let x = c.x0; x <= c.x1; x++) {
      if (x === c.x0 || x === c.x1 || y === c.y0 || y === c.y1) { t[idxOf(x, y)] = 's'; z[idxOf(x, y)] = 0; }
    }
  }
  PLAZA.forEach(([x, y]) => { t[idxOf(x, y)] = 's'; z[idxOf(x, y)] = 0; });
  const stx = Math.floor(START_POS.x), sty = Math.floor(START_POS.y);
  t[idxOf(stx, sty)] = 's'; z[idxOf(stx, sty)] = 0;
  // 4) 건물 터·앞마당 — 물을 땅으로 펴고, 발자리는 잔디, 문과 동네 길은 길 위
  for (const p of PLOTS) {
    for (let y = p.y - 3; y <= p.y + 1; y++) {
      for (let x = p.x - 3; x <= p.x + 3; x++) {
        if (!inMap(x, y)) continue;
        const i = idxOf(x, y);
        if (t[i] === 'w' && !isVillageRoad(x, y)) t[i] = 'g';
        if (t[i] === 'w') t[i] = 'g';
        z[i] = 0;
      }
    }
    const pi = idxOf(p.x, p.y);
    t[pi] = 'g'; z[pi] = 0;
    const di = idxOf(p.x, p.y + 1);
    t[di] = t[di] === 'p' || t[di] === 'w' ? 'p' : 's'; z[di] = 0;
    // 집 앞마당에서 순환로까지 이어지는 동네 길
    for (const [lx, ly] of (p.lane || [])) if (inMap(lx, ly)) setRoad(lx, ly);
  }
  // 4-1) 야외 밭 터 — 둘레 물은 잔디로 펴고, 밭 타일은 흙밭('d')으로
  for (const f of FARM_PLOTS) {
    for (let y = f.y0 - 1; y <= f.y0 + f.h; y++) {
      for (let x = f.x0 - 1; x <= f.x0 + f.w; x++) {
        if (!inMap(x, y)) continue;
        if (isVillageRoad(x, y)) continue;          // 길은 그대로 둔다 (밭 북쪽은 대로)
        const i = idxOf(x, y);
        if (t[i] === 'w') t[i] = 'g';
        z[i] = 0;
      }
    }
    for (let y = f.y0; y < f.y0 + f.h; y++) {
      for (let x = f.x0; x < f.x0 + f.w; x++) {
        t[idxOf(x, y)] = 'd';
        z[idxOf(x, y)] = 0;
      }
    }
  }
  // 4-2) 주민 집 8채별 밭 — 집 앞마당 안에 랜덤한 모양·배치로 넓힌 밭 흙('d')
  //      문·동네 길·집·문 앞 4칸은 후보에서 빠져 있어 울타리 출입구와 동선이 열려 있다
  for (const cells of genHouseFarms(seed)) {
    for (const [x, y] of cells) {
      if (!inMap(x, y)) continue;
      if (isVillageRoad(x, y) || isDoorTile(x, y) || isLaneTile(x, y) || isPlotTile(x, y)) continue;
      t[idxOf(x, y)] = 'd';
      z[idxOf(x, y)] = 0;
    }
  }
  // 4-3) Phase 11 시설 3곳(찻집·우체국·플리마켓) — 마당의 물을 잔디로 펴고 입구 길을 낸 뒤, 바닥(court)은 잔디로 비워 둔다
  for (const lot of Object.values(V3_LOTS)) {
    const yd = lot.yard;
    for (let y = yd.y0; y <= yd.y1; y++) {
      for (let x = yd.x0; x <= yd.x1; x++) {
        if (!inMap(x, y)) continue;
        if (isVillageRoad(x, y)) continue;            // 기존 길·순환로·대로는 그대로 둔다
        const i = idxOf(x, y);
        if (t[i] === 'w') t[i] = 'g';
        z[i] = 0;
      }
    }
    for (const [lx, ly] of (lot.lane || [])) if (inMap(lx, ly)) setRoad(lx, ly);
  }
  for (const lot of Object.values(V3_LOTS)) {
    const c2 = lot.court;
    for (let y = c2.y0; y <= c2.y1; y++) {
      for (let x = c2.x0; x <= c2.x1; x++) {
        if (!inMap(x, y) || isVillageRoad(x, y)) continue;
        const i = idxOf(x, y);
        if (t[i] === 'w') t[i] = 'g';
        z[i] = 0;
      }
    }
  }
  // 5) 온실 자리
  GH.forEach(([x, y]) => { t[idxOf(x, y)] = 'g'; z[idxOf(x, y)] = 0; });
}

export function genMap(presetKey, seed) {
  const N = MAP_N;
  const key = PRESETS[presetKey] ? presetKey : 'river';
  const t = new Array(MAP_TILES).fill('g');
  const z = new Array(MAP_TILES).fill(0);
  const rnd = mulberry32(((seed >>> 0) ^ 0x51ed2701) >>> 0);
  const others = PRESET_ORDER.filter(k => k !== key);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [others[i], others[j]] = [others[j], others[i]];
  }
  const picks = [key, others[0], others[1], others[2]]; // NW, NE, SW, SE
  for (let q = 0; q < 4; q++) {
    const qx = (q % 2) * 24, qy = Math.floor(q / 2) * 24;
    const patch = genPatch24(picks[q], (seed ^ Math.imul(q + 1, 0x9e3779b1)) >>> 0);
    for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
      t[(qy + y) * N + (qx + x)] = patch.tiles[y * 24 + x];
      z[(qy + y) * N + (qx + x)] = patch.heights[y * 24 + x];
    }
  }

  // 중앙 광장 구역은 평탄한 땅으로 (온실이 어느 쿼드런트 경계에 걸쳐도 안전)
  for (let y = CENTER_CLEAR.y0; y <= CENTER_CLEAR.y1; y++) {
    for (let x = CENTER_CLEAR.x0; x <= CENTER_CLEAR.x1; x++) {
      const i = idxOf(x, y);
      if (t[i] === 'w') t[i] = 'g';
      z[i] = 0;
    }
  }

  // 계획형 마을 배치 — 길·광장·건물 터·앞마당 (물 위 길은 다리로)
  const wMin = Math.ceil(WATER_MIN * MAP_TILES), wMax = Math.floor(WATER_MAX * MAP_TILES);
  for (let k = 0; k < 12; k++) {
    applyVillageLayout(t, z, seed);
    connectIsland(t, z);
    const cw = countWater(t);
    if (cw >= wMin && cw <= wMax) break;
    fixWater(t, z, seed);
  }
  applyVillageLayout(t, z, seed);

  return { tiles: t, heights: z, quadrants: picks };
}

/** 시작 타일에서 걸어갈 수 있는 타일 집합 (물·온실·건물 발자리 제외, 4방향) */
export function reachableTiles(tiles, sx = Math.floor(START_POS.x), sy = Math.floor(START_POS.y), blockedIdx = null) {
  const seen = new Set();
  const ok = i => tiles[i] !== 'w' && !GH.some(([gx, gy]) => idxOf(gx, gy) === i) && !(blockedIdx && blockedIdx.has(i));
  const s = idxOf(sx, sy);
  if (!ok(s)) return seen;
  seen.add(s);
  const q = [s];
  for (let h = 0; h < q.length; h++) {
    const i = q[h];
    const x = i % MAP_N, y = Math.floor(i / MAP_N);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inMap(nx, ny)) continue;
      const ni = idxOf(nx, ny);
      if (!ok(ni) || seen.has(ni)) continue;
      seen.add(ni); q.push(ni);
    }
  }
  return seen;
}

/* ---------- 건물 10채: 마을회관 1 + 상점 1 + 집 8채(4가지 모양 × 2) ----------
   계획형 마을의 정해진 터(PLOTS)에 세우고, 집 모양만 시드로 섞어 배정한다.
   모든 문은 길(광장 테두리·순환로·대로)에 바로 닿아 물에 막히지 않는다. */
export function genBuildings(tiles, heights, seed) {
  const rnd = mulberry32((seed * 9137 + 7717) >>> 0);
  const sprites = HOUSE_SPRITES.concat(HOUSE_SPRITES); // 2채씩 8채
  for (let i = sprites.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [sprites[i], sprites[j]] = [sprites[j], sprites[i]];
  }
  let hi = 0;
  return PLOTS.map(pl => {
    const isHouse = pl.kind === 'house';
    const b = {
      id: pl.kind === 'townhall' ? 'townhall' : pl.kind === 'shop' ? 'shop' : `h${hi + 1}`,
      kind: pl.kind,
      sprite: isHouse ? sprites[hi] : pl.kind,
      x: pl.x, y: pl.y,
      door: { x: pl.x, y: pl.y + 1 },   // 건물 앞마당(출입구) — 항상 길 위
      npcId: null
    };
    if (isHouse) { b.houseIndex = hi; hi += 1; }
    return b;
  });
}

/** 마을 구역 안의 작은 정원 코너(순환로 — 광장 사이 네 모서리). 시작 광장 반경 8 안쪽 */
export function isParkCorner(x, y) {
  return x >= 13 && x <= 34 && y >= 13 && y <= 34
    && (x <= 17 || x >= 30) && (y <= 17 || y >= 30);
}

export function genDecs(tiles, z, presetKey, seed, buildings = [], quadrants = null) {
  const decs = [];
  const taken = new Set();
  GH.concat(PLAZA).forEach(([x, y]) => taken.add(idxOf(x, y)));
  const forestAt = (x, y) => {
    if (!quadrants) return presetKey === 'forest';
    const q = (y < 24 ? 0 : 2) + (x < 24 ? 0 : 1);
    return quadrants[q] === 'forest';
  };
  const keepClear = (x, y) => {
    if (isVillageGround(x, y)) return true;             // 길·마을 구역·건물 터 — 장식 없음
    if (isYardTile(x, y)) return true;
    // 집·상점·마을회관 둘레 넓은 반경은 나무·바위를 두지 않는다 (지붕·문이 가려지지 않게)
    if (buildings.some(b => Math.abs(b.x - x) <= HOUSE_CLEAR && y >= b.y - HOUSE_CLEAR && y <= b.y + 2)) return true;
    return false;
  };
  // 1) 마을 안 작은 정원 코너(네 모서리) — 꽃·덤불을 정성껏 몇 개만
  for (const [cx, cy] of [[15, 15], [32, 15], [15, 32], [32, 32]]) {
    const spots = [[cx, cy, 'bush'], [cx + 1, cy, 'flowers'], [cx, cy + 1, 'flowers']];
    for (const [x, y, type] of spots) {
      const i = idxOf(x, y);
      if (tiles[i] !== 'g' || taken.has(i) || isVillageGround(x, y)) continue;
      decs.push({ x, y, type }); taken.add(i);
    }
  }
  // 2) 바깥 들판·숲 — 숲 덩어리(3×3 그루터기 노이즈)로 뭉친 듯 드문드문, 밀도는 예전보다 훨씬 낮게
  for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
    const i = idxOf(x, y);
    if (tiles[i] !== 'g' || taken.has(i) || keepClear(x, y)) continue;
    if (isRoadVerge(x, y)) continue;
    const forest = forestAt(x, y);
    const grove = hash2(Math.floor(x / 3), Math.floor(y / 3), seed + 31);
    if (grove < 0.42) continue;                          // 빈 들판(클리어링)
    const r = hash2(x, y, seed + 7);
    const tP = forest ? 0.13 : 0.055;
    const rP = forest ? 0.035 : 0.016;
    const bP = forest ? 0.03 : 0.014;
    const fP = forest ? 0.025 : 0.012;
    if (r < tP) { decs.push({ x, y, type: 'tree' }); taken.add(i); }
    else if (r < tP + rP) { decs.push({ x, y, type: 'rock' }); taken.add(i); }
    else if (r < tP + rP + bP) { decs.push({ x, y, type: 'bush' }); taken.add(i); }
    else if (r < tP + rP + bP + fP) { decs.push({ x, y, type: 'flowers' }); taken.add(i); }
  }
  return decs;
}

export function genNodes(tiles, decs, seed, buildings = []) {
  const rnd = mulberry32((seed * 104729 + 7) >>> 0);
  const node = {};
  const blocked = new Set(GH.concat(PLAZA).map(([x, y]) => idxOf(x, y)));
  decs.forEach(d => blocked.add(idxOf(d.x, d.y)));
  const bIdx = new Set();
  for (const b of buildings) {
    bIdx.add(idxOf(b.x, b.y));
    // 집 둘레 넓은 반경에는 자재 노드를 두지 않는다 (앞마당이 깨끗하게)
    for (let dy = -HOUSE_CLEAR; dy <= 2; dy++) for (let dx = -HOUSE_CLEAR; dx <= HOUSE_CLEAR; dx++) {
      if (inMap(b.x + dx, b.y + dy)) blocked.add(idxOf(b.x + dx, b.y + dy));
    }
    blocked.add(idxOf(b.door.x, b.door.y));
  }
  const reach = reachableTiles(tiles, undefined, undefined, bIdx);
  const cand = [];
  for (const i of reach) {
    const x = i % MAP_N, y = Math.floor(i / MAP_N);
    if (blocked.has(i) || tiles[i] === 'w') continue;
    if (isVillageGround(x, y)) continue;                 // 길·마을 안에는 자재 노드를 두지 않는다
    cand.push([x, y]);
  }
  const mats = ['wood', 'seed', 'stone'];
  const count = Math.min(NODE_COUNT, cand.length);
  for (let k = 0; k < count && cand.length; k++) {
    const p = Math.floor(rnd() * cand.length);
    const [x, y] = cand.splice(p, 1)[0];
    node[idxOf(x, y)] = mats[Math.floor(rnd() * 3)];
  }
  return node;
}

/* 야외 밭에 이미 다 자란(바로 수확 가능한) 작물을 정갈하게 심어 둔다.
   4×2 밭마다 6칸에 작물, 2칸은 빈 밭(플레이어가 씨앗을 심을 수 있음). */
export function genFarm(tiles, seed) {
  const farm = {};
  const pattern = ['strawberry', 'basil', 'lavender', 'goldapple', 'strawberry', 'lavender', 'basil', 'goldapple'];
  const empties = [
    [[3, 1], [1, 1]],   // 서쪽 밭: 빈 칸 2개
    [[0, 0], [3, 1]]    // 동쪽 밭: 빈 칸 2개
  ];
  FARM_PLOTS.forEach((f, fi) => {
    let k = fi * 3;
    for (let y = f.y0; y < f.y0 + f.h; y++) {
      for (let x = f.x0; x < f.x0 + f.w; x++) {
        const i = idxOf(x, y);
        if (tiles[i] !== 'd') continue;
        const lx = x - f.x0, ly = y - f.y0;
        if ((empties[fi] || []).some(([ex, ey]) => ex === lx && ey === ly)) continue;
        const crop = pattern[(k + lx + ly * 2 + (seed % 3)) % pattern.length];
        k++;
        farm[i] = { crop, at: 0, growMs: 0, readyAt: 0, planted: false, regrow: false };
      }
    }
  });
  // 주민 집 8채별 밭 — 집마다 70% 남짓에 다 자란 작물을 심어 두고, 2~4칸은 빈 밭으로 남긴다
  const rnd = mulberry32((((seed >>> 0) ^ 0x2c1b3c6d) >>> 0));
  for (const cells of genHouseFarms(seed)) {
    const keys = cells.map(([x, y]) => idxOf(x, y)).filter(i => tiles[i] === 'd' && !(i in farm));
    if (!keys.length) continue;
    const emptyN = Math.max(1, Math.min(keys.length - 1, 2 + Math.floor(rnd() * 3)));   // 2~4칸 빈 밭
    for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
    const emptySet = new Set(keys.slice(0, emptyN));
    for (const i of keys) {
      if (emptySet.has(i)) continue;
      const crop = pattern[Math.floor(rnd() * pattern.length)];
      farm[i] = { crop, at: 0, growMs: 0, readyAt: 0, planted: false, regrow: false };
    }
  }
  return farm;
}

export function generateVillage(presetKey, seed) {
  const key = PRESETS[presetKey] ? presetKey : 'river';
  const { tiles, heights, quadrants } = genMap(key, seed);
  const buildings = genBuildings(tiles, heights, seed);
  const decs = genDecs(tiles, heights, key, seed, buildings, quadrants);
  const nodes = genNodes(tiles, decs, seed, buildings);
  ensureStarterGatherables(tiles, decs, nodes, seed, buildings);
  const farm = genFarm(tiles, seed);
  return { tiles, heights, decs, nodes, buildings, farm, quadrants, v: MAP_VERSION };
}

/** 시작 광장 근처(정원 코너)에 걸어갈 수 있는 나무 2그루·자재 노드 3개는 반드시 있도록 보장한다 */
function ensureStarterGatherables(tiles, decs, nodes, seed, buildings = []) {
  const rnd = mulberry32((seed * 2654435761 + 77) >>> 0);
  const bIdx = new Set(buildings.map(b => idxOf(b.x, b.y)));
  const reach = reachableTiles(tiles, undefined, undefined, bIdx);
  const decAt = new Map(decs.map(d => [idxOf(d.x, d.y), d]));
  const stx = Math.floor(START_POS.x), sty = Math.floor(START_POS.y);
  const freeReach = [];
  for (const i of reach) {
    const x = i % MAP_N, y = Math.floor(i / MAP_N);
    if (Math.max(Math.abs(x - stx), Math.abs(y - sty)) > 8) continue;
    if (decAt.has(i) || (i in nodes)) continue;
    if (tiles[i] !== 'g') continue;                       // 잔디 빈터에만 (길·꽃밭·물 제외)
    if (isV3YardTile(x, y) || isV3CourtTile(x, y)) continue;   // Phase 11 시설 마당·바닥엔 나무·자재를 두지 않는다 (정원 코너 예외에서 제외)
    if (isVillageGround(x, y) && !isParkCorner(x, y)) continue;
    if (isRoadVerge(x, y)) continue;
    if (buildings.some(b => Math.abs(b.x - x) <= HOUSE_CLEAR && y >= b.y - HOUSE_CLEAR && y <= b.y + 2)) continue;
    freeReach.push(i);
  }
  const pickFree = () => {
    if (!freeReach.length) return -1;
    const k = Math.floor(rnd() * freeReach.length);
    return freeReach.splice(k, 1)[0];
  };
  const nearStart = d => Math.max(Math.abs(d.x - stx), Math.abs(d.y - sty)) <= 8 && reach.has(idxOf(d.x, d.y));
  const treesIn = () => decs.filter(d => d.type === 'tree' && nearStart(d));
  let guard = 0;
  while (treesIn().length < 2 && guard++ < 40) {
    const i = pickFree();
    if (i < 0) break;
    const x = i % MAP_N, y = Math.floor(i / MAP_N);
    const d = { x, y, type: 'tree' };
    decs.push(d); decAt.set(i, d);
  }
  const nodesNear = () => Object.keys(nodes).filter(k => {
    const i = Number(k); const x = i % MAP_N, y = Math.floor(i / MAP_N);
    return Math.max(Math.abs(x - stx), Math.abs(y - sty)) <= 8 && reach.has(i);
  });
  guard = 0;
  while (nodesNear().length < 3 && guard++ < 40) {
    const i = pickFree();
    if (i < 0) break;
    const outside = Object.keys(nodes).find(k => {
      const ii = Number(k); const x = ii % MAP_N, y = Math.floor(ii / MAP_N);
      return Math.max(Math.abs(x - stx), Math.abs(y - sty)) > 12;
    });
    const kind = outside != null ? nodes[outside] : ['wood', 'seed', 'stone'][Math.floor(rnd() * 3)];
    if (outside != null) delete nodes[outside];
    nodes[i] = kind;
  }
}

export const blockTiles = (bx, by) => {
  const out = [];
  for (let y = by * BLOCK; y < by * BLOCK + BLOCK; y++)
    for (let x = bx * BLOCK; x < bx * BLOCK + BLOCK; x++)
      if (inMap(x, y)) out.push([x, y]);
  return out;
};

export const blockCount = MAP_N / BLOCK; // 48 ÷ 3 = 16 → 16 × 16 = 256블록

export function isLandmarkTile(x, y) {
  return GH.concat(PLAZA).some(([gx, gy]) => gx === x && gy === y);
}

export function blockProtected(bx, by) {
  return blockTiles(bx, by).some(([x, y]) => isLandmarkTile(x, y));
}
