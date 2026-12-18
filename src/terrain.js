/* 포롱 온실 마을 — 지형 생성 (서버/테스트 공용)
   48×48 타일 (2,304타일) · 24×24 쿼드런트 4장을 이어 붙인 정사각형 섬
   · 쿼드런트마다 다른 프리셋(강변·연못·쌍둥이섬·계단식·숲속)이 시드로 랜덤 배치
   · 중앙 (23,23) 2×2 유리 온실 + 광장 · 건물 10채(집 8 + 상점 + 마을회관) 랜덤 배치
   · 물 비율 20~60% 가드 · 시작 광장에서 모든 땅이 이어지도록 다리/모래톱 연결 */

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
  land: { name: '매립', icon: '🪨', coins: 180, mat: 'stone', matN: 50, tile: 'g', hint: '물 → 땅' }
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

  // 물가 모래
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (t[y * N + x] !== 'g') continue;
    const nearW = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => get(x + dx, y + dy) === 'w');
    if (nearW && hash2(x, y, seed) > 0.45) set(x, y, 's');
  }
  return { tiles: t, heights: z };
}

const isCenterClear = (x, y) => x >= CENTER_CLEAR.x0 && x <= CENTER_CLEAR.x1 && y >= CENTER_CLEAR.y0 && y <= CENTER_CLEAR.y1;
const isLandmark = (x, y) => GH.some(([gx, gy]) => gx === x && gy === y)
  || PLAZA.some(([gx, gy]) => gx === x && gy === y)
  || (x === Math.floor(START_POS.x) && y === Math.floor(START_POS.y));

/** 물 비율 가드 — 중앙 광장·온실·시작 타일은 물로 덮지 않는다 */
function fixWater(t, z, seed) {
  const min = Math.ceil(WATER_MIN * MAP_TILES);
  const max = Math.floor(WATER_MAX * MAP_TILES);
  const rnd = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const blocked = (x, y) => isLandmark(x, y) || isCenterClear(x, y);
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

  fixWater(t, z, seed);

  // 랜드마크 고정 (온실·광장·시작 타일은 항상 땅 위에)
  GH.forEach(([x, y]) => { t[idxOf(x, y)] = 'g'; z[idxOf(x, y)] = 0; });
  PLAZA.forEach(([x, y]) => { t[idxOf(x, y)] = 'p'; z[idxOf(x, y)] = 0; });
  const stx = Math.floor(START_POS.x), sty = Math.floor(START_POS.y);
  t[idxOf(stx, sty)] = 'p'; z[idxOf(stx, sty)] = 0;

  // 물가 모래 (중앙 광장 제외)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = idxOf(x, y);
    if (t[i] !== 'g' || isCenterClear(x, y)) continue;
    const nearW = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => inMap(x + dx, y + dy) && t[idxOf(x + dx, y + dy)] === 'w');
    if (nearW && hash2(x, y, seed + 5) > 0.45) t[i] = 's';
  }

  connectIsland(t, z);
  if (countWater(t) < Math.ceil(WATER_MIN * MAP_TILES)) {
    fixWater(t, z, seed);
    connectIsland(t, z);
  }

  // 마지막으로 랜드마크·시작 타일 재고정
  GH.forEach(([x, y]) => { t[idxOf(x, y)] = 'g'; z[idxOf(x, y)] = 0; });
  PLAZA.forEach(([x, y]) => { t[idxOf(x, y)] = 'p'; z[idxOf(x, y)] = 0; });
  t[idxOf(stx, sty)] = 'p'; z[idxOf(stx, sty)] = 0;

  return { tiles: t, heights: z, quadrants: picks };
}

/** 시작 타일에서 걸어갈 수 있는 타일 집합 (물·온실 제외, 4방향) */
export function reachableTiles(tiles, sx = Math.floor(START_POS.x), sy = Math.floor(START_POS.y)) {
  const seen = new Set();
  const ok = i => tiles[i] !== 'w' && !GH.some(([gx, gy]) => idxOf(gx, gy) === i);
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

/* ---------- 건물 10채: 마을회관 1 + 상점 1 + 집 8채(4가지 모양 × 2) ---------- */
export function genBuildings(tiles, heights, seed) {
  const N = MAP_N;
  const rnd = mulberry32((seed * 9137 + 7717) >>> 0);
  const reach = reachableTiles(tiles);
  const distCenter = (x, y) => Math.hypot(x - GH_CENTER.x, y - GH_CENTER.y);
  const landmark = new Set(GH.concat(PLAZA).map(([x, y]) => idxOf(x, y)));
  const sx = Math.floor(START_POS.x), sy = Math.floor(START_POS.y);
  const used = new Set();
  const buildings = [];
  const cellOk = (x, y) => {
    if (x < 1 || y < 1 || x >= N - 1 || y >= N - 2) return false;
    const i = idxOf(x, y), j = idxOf(x, y + 1);
    if (landmark.has(i) || landmark.has(j)) return false;
    if (!reach.has(i) || !reach.has(j)) return false;
    if (tiles[i] === 'w' || tiles[j] === 'w') return false;
    if (distCenter(x, y) < 6.5) return false;                        // 온실·광장과 겹치지 않게
    if (Math.abs(x - sx) <= 3 && Math.abs(y - sy) <= 3) return false; // 시작 지점 주변은 비워 둔다
    if (used.has(i) || used.has(j)) return false;                     // 다른 건물·그 앞마당과 겹치지 않게
    return true;
  };
  const candidates = (minD, filter) => {
    const out = [];
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      if (!cellOk(x, y)) continue;
      if (filter && !filter(x, y)) continue;
      if (!buildings.every(b => Math.max(Math.abs(b.x - x), Math.abs(b.y - y)) >= minD)) continue;
      out.push([x, y]);
    }
    return out;
  };
  const place = (kind, sprite, minD, filter) => {
    let cands = candidates(minD, filter);
    if (!cands.length) cands = candidates(Math.max(4, minD - 1), filter);
    if (!cands.length) cands = candidates(Math.max(3, minD - 2), null);
    if (!cands.length) return null;
    const [x, y] = cands[Math.floor(rnd() * cands.length)];
    const houseCount = buildings.filter(q => q.kind === 'house').length;
    const b = {
      id: kind === 'townhall' ? 'townhall' : kind === 'shop' ? 'shop' : `h${houseCount + 1}`,
      kind, sprite, x, y,
      door: { x, y: y + 1 },   // 건물 앞마당(출입구) — 항상 걸어갈 수 있는 땅
      npcId: null
    };
    if (kind === 'house') b.houseIndex = houseCount;
    buildings.push(b);
    used.add(idxOf(x, y)); used.add(idxOf(x, y + 1));
    return b;
  };

  // 마을회관·상점은 광장 가까이에, 집 8채는 섬 전체에 흩어지게
  place('townhall', 'townhall', 6, (x, y) => { const d = distCenter(x, y); return d >= 6.5 && d <= 13; });
  place('shop', 'shop', 5, (x, y) => { const d = distCenter(x, y); return d >= 6.5 && d <= 14; });
  const sprites = HOUSE_SPRITES.concat(HOUSE_SPRITES); // 2채씩 8채
  for (let i = sprites.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [sprites[i], sprites[j]] = [sprites[j], sprites[i]];
  }
  for (let i = 0; i < 8; i++) {
    if (!place('house', sprites[i], 5, null)) break;
  }
  // 혹시라도 10채를 다 못 채웠다면 제약을 풀어가며 나머지 집을 채운다
  while (buildings.filter(b => b.kind === 'house').length < 8) {
    if (!place('house', HOUSE_SPRITES[buildings.length % 4], 3, null)) break;
  }
  return buildings;
}

export function genDecs(tiles, z, presetKey, seed, buildings = [], quadrants = null) {
  const decs = [];
  const taken = new Set();
  GH.concat(PLAZA).forEach(([x, y]) => taken.add(idxOf(x, y)));
  // 건물 발자리 + 앞마당 + 앞뒤 한 칸은 비워 둔다 (문이 가리지 않게)
  const clearZone = new Set();
  for (const b of buildings) {
    for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (inMap(b.x + dx, b.y + dy)) clearZone.add(idxOf(b.x + dx, b.y + dy));
    }
  }
  const stx = Math.floor(START_POS.x), sty = Math.floor(START_POS.y);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (inMap(stx + dx, sty + dy)) clearZone.add(idxOf(stx + dx, sty + dy));
  }
  const forestAt = (x, y) => {
    if (!quadrants) return presetKey === 'forest';
    const q = (y < 24 ? 0 : 2) + (x < 24 ? 0 : 1);
    return quadrants[q] === 'forest';
  };
  for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
    const i = idxOf(x, y);
    if (tiles[i] !== 'g' || taken.has(i) || clearZone.has(i)) continue;
    const forest = forestAt(x, y);
    const r = hash2(x, y, seed + 7);
    if (r < (forest ? 0.26 : 0.11)) { decs.push({ x, y, type: 'tree' }); taken.add(i); }
    else if (r < (forest ? 0.36 : 0.17)) { decs.push({ x, y, type: 'rock' }); taken.add(i); }
    else if (r < (forest ? 0.42 : 0.23)) { decs.push({ x, y, type: 'bush' }); taken.add(i); }
    else if (r < (forest ? 0.45 : 0.27)) { decs.push({ x, y, type: 'flowers' }); taken.add(i); }
  }
  return decs;
}

export function genNodes(tiles, decs, seed, buildings = []) {
  const rnd = mulberry32((seed * 104729 + 7) >>> 0);
  const node = {};
  const blocked = new Set(GH.concat(PLAZA).map(([x, y]) => idxOf(x, y)));
  decs.forEach(d => blocked.add(idxOf(d.x, d.y)));
  for (const b of buildings) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (inMap(b.x + dx, b.y + dy)) blocked.add(idxOf(b.x + dx, b.y + dy));
    }
    blocked.add(idxOf(b.door.x, b.door.y));
  }
  const cand = [];
  for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
    const i = idxOf(x, y);
    if (blocked.has(i) || tiles[i] === 'w') continue;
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

export function generateVillage(presetKey, seed) {
  const key = PRESETS[presetKey] ? presetKey : 'river';
  const { tiles, heights, quadrants } = genMap(key, seed);
  const buildings = genBuildings(tiles, heights, seed);
  const decs = genDecs(tiles, heights, key, seed, buildings, quadrants);
  const nodes = genNodes(tiles, decs, seed, buildings);
  ensureStarterGatherables(tiles, decs, nodes, seed, buildings);
  return { tiles, heights, decs, nodes, buildings, quadrants };
}

/** 시작 광장에서 걸어갈 수 있는 곳에 나무 2그루·자재 노드 3개는 반드시 있도록 보장한다 */
function ensureStarterGatherables(tiles, decs, nodes, seed, buildings = []) {
  const rnd = mulberry32((seed * 2654435761 + 77) >>> 0);
  const reach = reachableTiles(tiles);
  const plazaSet = new Set(PLAZA.concat(GH).map(([x, y]) => idxOf(x, y)));
  const decAt = new Map(decs.map(d => [idxOf(d.x, d.y), d]));
  const clearZone = new Set();
  for (const b of buildings) {
    for (let dy = -1; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (inMap(b.x + dx, b.y + dy)) clearZone.add(idxOf(b.x + dx, b.y + dy));
    }
  }
  // 시작 지점 반경 8타일 안의 걸어갈 수 있는 빈터
  const stx = Math.floor(START_POS.x), sty = Math.floor(START_POS.y);
  const freeReach = [];
  for (const i of reach) {
    const x = i % MAP_N, y = Math.floor(i / MAP_N);
    if (Math.max(Math.abs(x - stx), Math.abs(y - sty)) > 8) continue;
    if (plazaSet.has(i) || decAt.has(i) || clearZone.has(i) || (i in nodes)) continue;
    if (tiles[i] !== 'g' && tiles[i] !== 's') continue;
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
    const swap = decs.find(d => (d.type === 'rock' || d.type === 'bush' || d.type === 'flowers') && nearStart(d));
    if (swap) { swap.type = 'tree'; continue; }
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
