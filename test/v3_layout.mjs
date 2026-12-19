/* 포롱 온실 마을 — Phase 11 시설 독립 구역(참탑·우체국·플리마켓) 배치 · 충돌 없음 검증
   60개 맵(presets × seeds)에서 시설 타일·바닥(court)·레인(lane)이 잔디/길이고 도달 가능하며
   나무·자재·건물·밭·꾸미기 소품이 시설 구역을 침범하지 않는지 확인한다. */
import fs from 'node:fs';
import { generateVillage, V3_LOTS, isV3CourtTile, isV3YardTile, isV3LaneTile, reachableTiles, MAP_VERSION, idxOf, countWater, MAP_TILES } from '../src/terrain.js';

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); } };

console.log('\n=== Phase 11 시설 독립 구역 배치 검증 ===');
const presets = ['river', 'pond', 'twins', 'terrace', 'forest'];
const L = V3_LOTS;
ok('MAP_VERSION 5 · 시설 3곳(찻집·우체국·플리마켓) 좌표 정의', MAP_VERSION === 5 && !!L.teahouse && !!L.post && !!L.flea && !!L.flea.owner && !!L.flea.sign && L.flea.guests.length === 3,
  JSON.stringify({ v: MAP_VERSION, L }));

// 거리: 서로 충분히 떨어진 독립 구역
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const GH = { x: 23.5, y: 23.5 };
ok('시설 간 거리 분리: 찻집↔우체국 ≥ 14타일 · 찻집↔플리마켓 ≥ 12 · 우체국↔플리마켓 ≥ 16',
  dist(L.teahouse, L.post) >= 14 && dist(L.teahouse, L.flea.owner) >= 12 && dist(L.post, L.flea.owner) >= 16,
  JSON.stringify({ tp: dist(L.teahouse, L.post), tf: dist(L.teahouse, L.flea.owner), pf: dist(L.post, L.flea.owner) }));
ok('시설이 온실·광장 중심에서 ≥ 8타일 떨어짐(다닥다닥 붙지 않음)',
  dist(L.teahouse, GH) >= 8 && dist(L.post, GH) >= 8 && dist(L.flea.owner, GH) >= 8,
  JSON.stringify({ tea: dist(L.teahouse, GH), post: dist(L.post, GH), flea: dist(L.flea.owner, GH) }));
ok('플리마켓 슬롯 4자리(주인+손님3) 모두 court 안 · 서로 다른 타일',
  [L.flea.owner, ...L.flea.guests].every(g => g.x >= L.flea.court.x0 && g.x <= L.flea.court.x1 && g.y >= L.flea.court.y0 && g.y <= L.flea.court.y1)
  && new Set([L.flea.owner, ...L.flea.guests].map(g => g.x + ',' + g.y)).size === 4);
ok('독립 구역 바닥(court) 정의: 찻집 29..33×17..21 · 우체국 13..17×17..21 · 플리마켓 29..34×28..33',
  L.teahouse.court.x0 === 29 && L.teahouse.court.y0 === 17 && L.teahouse.court.x1 === 33 && L.teahouse.court.y1 === 21
  && L.post.court.x0 === 13 && L.post.court.y0 === 17 && L.post.court.x1 === 17 && L.post.court.y1 === 21
  && L.flea.court.x0 === 29 && L.flea.court.y0 === 28 && L.flea.court.x1 === 34 && L.flea.court.y1 === 33);

let badGrass = 0, badReach = 0, badCourt = 0, badLane = 0, badDec = 0, badNode = 0, badBld = 0, badWater = 0, badYardDec = 0, maps = 0;
for (const p of presets) for (let seed = 1; seed <= 12; seed++) {
  const v = generateVillage(p, seed); maps++;
  const t = v.tiles, reach = reachableTiles(t);
  const sites = [['찻집', L.teahouse], ['우체국', L.post], ['플리마켓 주인', L.flea.owner], ['플리마켓 간판', L.flea.sign], ['타임캡슐', { x: 13, y: 20 }], ...L.flea.guests.map((g, i) => ['손님' + i, g])];
  for (const [name, s] of sites) {
    const i = idxOf(s.x, s.y);
    if (t[i] !== 'g') badGrass++;
    if (!reach.has(i)) badReach++;
  }
  for (const lot of [L.teahouse, L.post, L.flea]) {
    const c = lot.court;
    for (let y = c.y0; y <= c.y1; y++) for (let x = c.x0; x <= c.x1; x++) {
      const tt = t[idxOf(x, y)];
      if (tt === 'w') badCourt++;
      if (!reach.has(idxOf(x, y))) badCourt++;
    }
  }
  for (const ln of L.teahouse.lane.concat(L.post.lane, L.flea.lane)) if (t[idxOf(ln[0], ln[1])] !== 's') badLane++;
  for (const d of v.decs) { if (isV3CourtTile(d.x, d.y)) badDec++; if (isV3YardTile(d.x, d.y) && !isV3CourtTile(d.x, d.y)) badYardDec++; }
  for (const k of Object.keys(v.nodes)) { const i = +k, x = i % 48, y = Math.floor(i / 48); if (isV3CourtTile(x, y) || isV3YardTile(x, y)) badNode++; }
  for (const b of v.buildings) if (isV3CourtTile(b.x, b.y) || isV3YardTile(b.x, b.y)) badBld++;
  const w = countWater(t) / MAP_TILES;
  if (w < 0.2 || w > 0.6) badWater++;
}
ok(`${maps}개 맵: 시설·간판·캡슐·손님 슬롯 타일 모두 잔디('g')`, badGrass === 0, 'bad=' + badGrass);
ok(`${maps}개 맵: 시설 타일 모두 시작점에서 도달 가능(물에 고립되지 않음)`, badReach === 0, 'bad=' + badReach);
ok(`${maps}개 맵: court 바닥에 물 없음 · 모든 court 타일 도달 가능`, badCourt === 0, 'bad=' + badCourt);
ok(`${maps}개 맵: 시설 진입 레인(lane)은 길('s')`, badLane === 0, 'bad=' + badLane);
ok(`${maps}개 맵: court·yard 에 나무/바위 등 장식(decs) 없음`, badDec === 0 && badYardDec === 0, `court=${badDec} yard=${badYardDec}`);
ok(`${maps}개 맵: court·yard 에 자재 노드(nodes) 없음`, badNode === 0, 'bad=' + badNode);
ok(`${maps}개 맵: court·yard 에 건물(집·상점 등) 없음`, badBld === 0, 'bad=' + badBld);
ok(`${maps}개 맵: 물 비율 20~60% 유지(지형 생성 규칙 보존)`, badWater === 0, 'bad=' + badWater);

// 바닥 술어 일관성
ok('isV3CourtTile / isV3YardTile / isV3LaneTile 술어 동작', isV3CourtTile(L.flea.owner.x, L.flea.owner.y) && !isV3CourtTile(22, 25) && isV3YardTile(34, 30) && isV3LaneTile(34, 19) && isV3LaneTile(31, 34) && !isV3LaneTile(31, 30));

// 아트 소스: 새 시설 3종 아이소메트릭 렌더 + 온실 진화 오브제가 모두 존재
const art = fs.readFileSync(new URL('../public/porong_v3_art.js', import.meta.url), 'utf8');
ok('porong_v3_art.js: 아이소 접지 리그(isoRig·isoBox·isoPlatform) + 찻집/우체국/플리마켓 부스·간판·캡슐 함수 존재',
  /function isoRig\(/.test(art) && /function isoBox\(/.test(art) && /function isoPlatform\(/.test(art)
  && /function drawTeahouse\(/.test(art) && /function drawPostOffice\(/.test(art) && /function drawFleaBooth\(/.test(art) && /function drawFleaSign\(/.test(art) && /function drawCapsuleBox\(/.test(art));
ok('porong_v3_art.js: 시설 이름표(nameTag)로 역할 표시(🍵 찻집 · ✉️ 우체국 · 🛍️ 플리마켓)', art.includes("'🍵 찻집'") && art.includes("'✉️ 우체국'") && art.includes("'🛍️ 플리마켓'"));
const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const decor3d = fs.readFileSync(new URL('../public/porong_decor3d.js', import.meta.url), 'utf8');
ok('app.js: 꾸미기 3D 아이소메트릭 렌더러 위임(PorongDecor3D.draw · 회전 0/1/2/3 기하 회전) + 온실 진화 오브제(ghIso) 구현',
  /drawDecorItem/.test(app) && /PorongDecor3D\.draw/.test(app) && /porong_decor3d\.js/.test(fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'))
  && /function makeRig\(/.test(decor3d) && /function box\(/.test(decor3d) && /DRAW\.bench = function/.test(decor3d)
  && /function ghIso\(/.test(app) && /function drawGreenhouseEvolution\(/.test(app));
ok('app.js: 내 캐릭터 탭 판정(myCharHit) · 내 캐릭터 카드(renderMeCard) 구현',
  /function myCharHit\(/.test(app) && /function renderMeCard\(/.test(app) && /if \(myCharHit\(x, y\)\) \{ openMePopup\(\); return; \}/.test(app));

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
