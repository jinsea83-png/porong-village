/* 포롱 온실 마을 — 지형 생성 (서버/테스트 공용)
   24×24 타일 (576타일) · 시드 반랜덤 프리셋 5종 · 물 비율 20~60% 가드
   프로토타입 v1(downloads/_porong_main.js)의 생성기를 24×24로 확장했습니다. */

export const MAP_N = 24;
export const MAP_TILES = MAP_N * MAP_N;
export const BLOCK = 3;
export const WATER_MIN = 0.2;
export const WATER_MAX = 0.6;

/* 유리 온실(고정 랜드마크) — 24×24 한가운데 2×2 네 칸 */
export const GH = [[11, 11], [12, 11], [11, 12], [12, 12]];
export const GH_CENTER = { x: 11.5, y: 11.5 };
export const PLAZA = [
  [10, 11], [13, 11], [10, 12], [13, 12],
  [11, 10], [12, 10], [11, 13], [12, 13]
];
/* 플레이어 시작 타일 (온실 남쪽 광장 앞) */
export const START_POS = { x: 10.5, y: 13.5 };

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
  path: { name: '길', icon: '🛤️', coins: 60, mat: 'wood', matN: 15, tile: 'p', hint: '풀·모래 → 흙길' },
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

function fixWater(t, z, seed) {
  const min = Math.ceil(WATER_MIN * MAP_TILES);
  const max = Math.floor(WATER_MAX * MAP_TILES);
  const rnd = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  let guard = 0;
  while (countWater(t) < min && guard++ < 2000) {
    const cand = [];
    for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
      if (t[idxOf(x, y)] === 'w') continue;
      if (GH.some(([gx, gy]) => gx === x && gy === y)) continue;
      if (PLAZA.some(([gx, gy]) => gx === x && gy === y)) continue;
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const nx = x + dx, ny = y + dy;
        return inMap(nx, ny) && t[idxOf(nx, ny)] === 'w';
      });
      if (near) cand.push([x, y]);
    }
    if (!cand.length) break;
    const [x, y] = cand[Math.floor(rnd() * cand.length)];
    t[idxOf(x, y)] = 'w'; z[idxOf(x, y)] = 0;
  }
  guard = 0;
  while (countWater(t) > max && guard++ < 2000) {
    const cand = [];
    for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
      if (t[idxOf(x, y)] !== 'w') continue;
      const land = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const nx = x + dx, ny = y + dy;
        return inMap(nx, ny) && t[idxOf(nx, ny)] !== 'w';
      });
      if (land) cand.push([x, y]);
    }
    if (!cand.length) break;
    const [x, y] = cand[Math.floor(rnd() * cand.length)];
    t[idxOf(x, y)] = 's';
  }
}

export function genMap(presetKey, seed) {
  const N = MAP_N;
  const t = new Array(MAP_TILES).fill('g');
  const z = new Array(MAP_TILES).fill(0);
  const rnd = mulberry32(seed >>> 0);
  const set = (x, y, c) => { if (inMap(x, y)) t[idxOf(x, y)] = c; };
  const get = (x, y) => (inMap(x, y) ? t[idxOf(x, y)] : null);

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
      if (d < r) { set(x, y, 'w'); z[idxOf(x, y)] = 0; continue; }
      z[idxOf(x, y)] = Math.max(0, Math.min(2, Math.floor((d - r) / 3.1)));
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
      z[idxOf(x, y)] = Math.max(0, Math.min(2, Math.floor((x + y) / 12) - 1));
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
    if (t[idxOf(x, y)] !== 'g') continue;
    const nearW = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => get(x + dx, y + dy) === 'w');
    if (nearW && hash2(x, y, seed) > 0.45) set(x, y, 's');
  }

  // 랜드마크 고정 (온실·광장은 항상 땅 위에)
  GH.forEach(([x, y]) => { set(x, y, 'g'); z[idxOf(x, y)] = 0; });
  PLAZA.forEach(([x, y]) => { set(x, y, 'p'); z[idxOf(x, y)] = 0; });

  fixWater(t, z, seed);

  PLAZA.concat(GH).forEach(([x, y]) => { z[idxOf(x, y)] = 0; });

  return { tiles: t, heights: z };
}

export function genDecs(tiles, z, presetKey, seed) {
  const rnd = mulberry32((seed * 7917 + 13) >>> 0);
  const decs = [];
  const taken = new Set();
  GH.concat(PLAZA).forEach(([x, y]) => taken.add(idxOf(x, y)));

  const forest = presetKey === 'forest';
  for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
    const i = idxOf(x, y);
    if (tiles[i] !== 'g' || taken.has(i)) continue;
    const r = hash2(x, y, seed + 7);
    if (r < (forest ? 0.26 : 0.11)) { decs.push({ x, y, type: 'tree' }); taken.add(i); }
    else if (r < (forest ? 0.36 : 0.17)) { decs.push({ x, y, type: 'rock' }); taken.add(i); }
    else if (r < (forest ? 0.42 : 0.23)) { decs.push({ x, y, type: 'bush' }); taken.add(i); }
    else if (r < (forest ? 0.45 : 0.27)) { decs.push({ x, y, type: 'flowers' }); taken.add(i); }
  }

  const candHouses = [];
  for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
    const i = idxOf(x, y);
    if (tiles[i] === 'w' || taken.has(i)) continue;
    const d = Math.hypot(x - GH_CENTER.x, y - GH_CENTER.y);
    if (d > 3.2 && d < 9.5) candHouses.push([x, y]);
  }
  for (let k = 0; k < 2 && candHouses.length; k++) {
    const p = Math.floor(rnd() * candHouses.length);
    const [x, y] = candHouses.splice(p, 1)[0];
    decs.push({ x, y, type: k === 0 ? 'house1' : 'house2' });
    taken.add(idxOf(x, y));
  }
  return decs;
}

export function genNodes(tiles, decs, seed) {
  const rnd = mulberry32((seed * 104729 + 7) >>> 0);
  const node = {};
  const blocked = new Set(GH.concat(PLAZA).map(([x, y]) => idxOf(x, y)));
  decs.forEach(d => blocked.add(idxOf(d.x, d.y)));
  const cand = [];
  for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) {
    const i = idxOf(x, y);
    if (blocked.has(i) || tiles[i] === 'w') continue;
    cand.push([x, y]);
  }
  const mats = ['wood', 'seed', 'stone'];
  for (let k = 0; k < 16 && cand.length; k++) {
    const p = Math.floor(rnd() * cand.length);
    const [x, y] = cand.splice(p, 1)[0];
    node[idxOf(x, y)] = mats[Math.floor(rnd() * 3)];
  }
  return node;
}

export function generateVillage(presetKey, seed) {
  const key = PRESETS[presetKey] ? presetKey : 'river';
  const { tiles, heights } = genMap(key, seed);
  const decs = genDecs(tiles, heights, key, seed);
  const nodes = genNodes(tiles, decs, seed);
  return { tiles, heights, decs, nodes };
}

export const blockTiles = (bx, by) => {
  const out = [];
  for (let y = by * BLOCK; y < by * BLOCK + BLOCK; y++)
    for (let x = bx * BLOCK; x < bx * BLOCK + BLOCK; x++)
      if (inMap(x, y)) out.push([x, y]);
  return out;
};

export const blockCount = MAP_N / BLOCK; // 24 ÷ 3 = 8 → 8 × 8 = 64블록

export function isLandmarkTile(x, y) {
  return GH.concat(PLAZA).some(([gx, gy]) => gx === x && gy === y);
}

export function blockProtected(bx, by) {
  return blockTiles(bx, by).some(([x, y]) => isLandmarkTile(x, y));
}
