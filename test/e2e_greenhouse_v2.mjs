/* 포롱 온실 마을 — 온실 확장 3종 + 상단 접속 표시 서버 검증
   🌾 일괄 수확(harvest_all) · 🧬 교배 조합 확장(24종) · 📈 뷰포트 계측은 UI 테스트(test/ui_greenhouse_v2.py)에서
   ① 순수 모듈: 확장 교배 데이터(24종 · 기본 4종 조합 10/10 · 중급/희귀 조합 · 스프라이트 파일) · 시세/요리 연계
      - harvestAllCrops 가 개별 harvestCrop 과 보상·도감·XP·명성·미션까지 똑같이 반영하는지(쌍둥이 플레이어 비교)
      - 수확 가능한 화분 없음(none-ready) · 온실과 멀리서도 거리 제한 없이 즉시 성공(원격 심기·물 주기·시간 단축·수확·일괄 수확·교배·제작·증축·온실 수확) · 희귀 작물 수확
      - 확장 교배 실행: 기본×기본(숲속 바질 · 보랏빛 라벤더 · 은빛 사과) · 기본×희귀(달빛 딸기) · 2차 유전(달빛 백합) · 전설 조합(은하 왕관)
   ② 실제 서버 + WebSocket: 일괄 수확(준비된 화분만 · 자라는 화분 유지 · 중복 호출 안전) · 확장 도감 24칸 진행
   실행: node test/e2e_greenhouse_v2.mjs */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import {
  RARE_BREEDS, RARE_BY_KEY, RARE_PLANTS, RARE_PLANT_SPEC, CROPS, CROP_ORDER, ITEM_INFO, RARITIES,
  findBreed, breedChance, gardenView, greenhouseMeta, GH_XP_GAIN, RARE_PLANT_ORDER
} from '../src/greenhouse.js';
import { plantCrop, tendCrop, speedUpCrop, harvestCrop, harvestAllCrops, breedCrops, craftGift, upgradeGreenhouse, harvest, farmPlant, missionsView } from '../src/world.js';
import { generateVillage } from '../src/terrain.js';
import { COOK_RECIPES, COOK_BY_ID } from '../src/cooking.js';
import { MARKET_ITEMS, MARKET_BY_ID } from '../src/market.js';
import { kstDate } from '../src/dates.js';

const PORT = 4342;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'porong-ghv2-'));
let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail) {
  if (ok) { pass++; results.push(`  ✓ ${name}`); }
  else { fail++; results.push(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

const BASE_KEYS = new Set(CROP_ORDER);
const NEW_KEYS = RARE_BREEDS.slice(8).map(b => b.key);
const POS_G = { x: 22.5, y: 25.5 };

const mkP = (over = {}) => ({
  id: 'p_ghv2', nick: '온실검수', style: 'gardener', coins: 1000, gems: 0,
  mats: { wood: 50, seed: 50, stone: 50 }, rareSeeds: 3,
  missions: null, attend: null, map: generateVillage('pond', 7),
  scout: { run: null, daily: { date: kstDate(), mat: 0, coin: 0 }, news: [] },
  exchange: { date: kstDate(), spent: 0 }, terra: { undo: null }, treeCd: {}, harvestAt: 0,
  preset: 'pond', seed: 7, lang: 'ko', autoTranslate: true, avatar: { skin: 0, outfit: 0, hat: 0 },
  garden: { level: 1, xp: 0, preset: 'sun', plots: new Array(6).fill(null), crops: {}, discovered: [], breedCount: 1 },
  npcs: [], gifts: {}, rep: { score: 0, level: 1, history: [] },
  ...over
});

/* ---------- ① 순수 모듈 ---------- */
function unitChecks() {
  /* 교배 데이터 확장 */
  const rarCount = RARE_BREEDS.reduce((a, b) => { a[b.rarity] = (a[b.rarity] || 0) + 1; return a; }, {});
  check('교배 도감 24종 확장(기존 8 + 신규 16) · 등급 분포 R8 / SR11 / UR5 · key·조합 중복 0',
    RARE_BREEDS.length === 24 && rarCount.R === 8 && rarCount.SR === 11 && rarCount.UR === 5
    && new Set(RARE_BREEDS.map(b => b.key)).size === 24
    && new Set(RARE_BREEDS.map(b => b.recipe.slice().sort().join('+'))).size === 24,
    JSON.stringify({ n: RARE_BREEDS.length, rarCount }));
  check('기존 8종(이슬딸기·달빛 라벤더·노을꽃·별빛 민트·황금딸기·유리 라벤더·루비 베리·무지개 왕관) 보존',
    ['dewberry', 'moonlav', 'sunsetbloom', 'starmint', 'goldberry', 'glasslav', 'rubyberry', 'rainbowcrown'].every(k => RARE_BY_KEY[k]));
  /* 기본 4종의 모든 짝(같은 작물 포함 10가지)이 교배 조합으로 채워졌다 */
  const basePairs = [];
  for (let i = 0; i < CROP_ORDER.length; i++) for (let j = i; j < CROP_ORDER.length; j++) basePairs.push([CROP_ORDER[i], CROP_ORDER[j]]);
  const missingBase = basePairs.filter(([a, b]) => !findBreed(a, b));
  check('기본 4종 조합 10/10 전부 교배 가능(같은 작물 2개 조합 포함)', missingBase.length === 0, JSON.stringify(missingBase));
  const rareCombos = RARE_BREEDS.filter(b => !BASE_KEYS.has(b.recipe[0]) && !BASE_KEYS.has(b.recipe[1]));
  const mixedCombos = RARE_BREEDS.filter(b => (BASE_KEYS.has(b.recipe[0]) !== BASE_KEYS.has(b.recipe[1])));
  const midCombos = RARE_BREEDS.filter(b => b.recipe.some(k => !BASE_KEYS.has(k)));
  check('중급/희귀 작물 조합 확장 — 기본×희귀 6종 · 희귀×희귀 8종 · 희귀가 들어가는 조합 14종(기존 1종 → 14종)',
    rareCombos.length === 8 && mixedCombos.length === 6 && midCombos.length === 14,
    JSON.stringify({ rare: rareCombos.length, mixed: mixedCombos.length, mid: midCombos.length }));
  check('신규 품종 16종 모두 이름·설명·이모지·스프라이트·확률·프리셋·분위기 조건을 갖추고 스프라이트 파일이 존재',
    NEW_KEYS.length === 16 && RARE_BREEDS.slice(8).every(b => b.name && b.desc && b.desc.length >= 8 && b.emoji && b.sprite.startsWith('gh_')
      && b.chance >= 50 && b.chance < 100 && b.preferred && b.aura && ['R', 'SR', 'UR'].includes(b.rarity)
      && fs.existsSync(path.resolve(import.meta.dirname, '..', 'public', 'assets', `${b.sprite}.png`))),
    JSON.stringify(RARE_BREEDS.slice(8).filter(b => !fs.existsSync(path.resolve(import.meta.dirname, '..', 'public', 'assets', `${b.sprite}.png`))).map(b => b.sprite)));
  check('신규 품종 모두 희귀도 정책대로 성장 시간 부여(R 5분 · SR 10분 · UR 15분 — SR·UR은 기본 작물보다 길다) · 희귀 씨앗 1개',
    NEW_KEYS.every(k => {
      const rp = RARE_PLANTS[k];
      const pol = RARE_PLANT_SPEC[RARE_BY_KEY[k].rarity];
      return rp.growMs === pol.growMs && rp.growMs >= 300000 && rp.needRareSeed === 1 && rp.coins === pol.coins && rp.rewardCoins === pol.rewardCoins
        && (RARE_BY_KEY[k].rarity === 'R' ? rp.growMs >= 300000 : rp.growMs > Math.max(...Object.values(CROPS).map(c => c.growMs)));
    }),
    JSON.stringify(NEW_KEYS.map(k => [k, RARE_PLANTS[k].growMs])));
  check('신규 품종 모두 시세(판매가) 등록 — 시세 카탈로그 66종(작물 28) · 기본가 40원 폴백 아님',
    MARKET_ITEMS.length === 66 && MARKET_ITEMS.filter(i => i.kind === 'crop').length === 28
    && NEW_KEYS.every(k => MARKET_BY_ID[`crop:${k}`] && MARKET_BY_ID[`crop:${k}`].base > 40),
    JSON.stringify(NEW_KEYS.filter(k => !MARKET_BY_ID[`crop:${k}`] || MARKET_BY_ID[`crop:${k}`].base <= 40)));
  const cookUsed = new Map();
  for (const r of COOK_RECIPES) for (const [k, n] of Object.entries(r.need.crops || {})) cookUsed.set(k, (cookUsed.get(k) || 0) + n);
  const noCook = NEW_KEYS.filter(k => !cookUsed.has(k));
  check('신규 작물 16종 모두 요리 레시피에 쓰임 · 요리 34종(차·음료 10 · 요리 15 · 디저트 9) · 모든 요리 재료가 작물 메타에 존재',
    noCook.length === 0 && COOK_RECIPES.length === 34
    && COOK_RECIPES.filter(r => r.cat === 'drink').length === 10 && COOK_RECIPES.filter(r => r.cat === 'dish').length === 15 && COOK_RECIPES.filter(r => r.cat === 'dessert').length === 9
    && COOK_RECIPES.every(r => Object.keys(r.need.crops || {}).every(k => !!ITEM_INFO[k]) && r.name && r.desc && r.buff && r.art),
    JSON.stringify({ n: COOK_RECIPES.length, noCook }));
  const newRecipes = COOK_RECIPES.filter(r => Object.keys(r.need.crops || {}).some(k => NEW_KEYS.includes(k)));
  check('확장 요리 레시피 12종(신규 작물 사용) · 문구·설명 포함', newRecipes.length === 12, String(newRecipes.length));
  check('gardenView·greenhouseMeta 도감 총합 24 반영 · breeds 24 · rarePlants 24',
    (() => { const p = mkP(); const gv = gardenView(p); const meta = greenhouseMeta(); return gv.progress.total === 24 && gv.breeds.length === 24 && meta.breeds.length === 24 && meta.rarePlants.length === 24 && meta.rareCount === 24 && RARE_PLANT_ORDER.length === 24; })());
  check('확장 조합 미리보기 뷰: 신규 품종도 hint·recipeNames·conditionHint·maxChance 제공',
    (() => { const p = mkP(); const gv = gardenView(p); return gv.breeds.every(b => b.hint && b.recipeNames.length === 2 && b.recipeNames.every(n => n !== undefined) && b.conditionHint.includes('교배하면') && b.maxChance >= b.chance); })());
  check('findBreed: basil+basil → 숲속 바질 · moonlav+strawberry → 달빛 딸기 · moonberry+glasslav → 달빛 백합 · rubyberry+sunsetbloom → 불사조꽃',
    findBreed('basil', 'basil')?.key === 'forestbasil' && findBreed('strawberry', 'lavender')?.key === 'sunsetbloom'
    && findBreed('moonlav', 'strawberry')?.key === 'moonberry' && findBreed('glasslav', 'moonberry')?.key === 'moonlightlily'
    && findBreed('sunsetbloom', 'rubyberry')?.key === 'phoenixbloom' && findBreed('starmint', 'rainbowcrown')?.key === 'galaxycrown');
  check('기존 레시피 없는 조합(이슬딸기+라벤더)은 여전히 새 품종 없음(기존 E2E 계약 유지)', findBreed('dewberry', 'lavender') === null);

  /* 확장 교배 실행 — 실제 breedCrops 로 새 조합들을 성공·실패까지 돌려 본다 */
  {
    const cases = [
      { a: 'basil', b: 'basil', out: 'forestbasil', rarity: 'R' },
      { a: 'lavender', b: 'lavender', out: 'violetlav', rarity: 'R' },
      { a: 'goldapple', b: 'goldapple', out: 'silverapple', rarity: 'R' },
      { a: 'moonlav', b: 'strawberry', out: 'moonberry', rarity: 'R' },
      { a: 'forestbasil', b: 'strawberry', out: 'forestberry', rarity: 'SR' },
      { a: 'dewberry', b: 'starmint', out: 'dewmint', rarity: 'SR' },
      { a: 'moonberry', b: 'glasslav', out: 'moonlightlily', rarity: 'UR' },
      { a: 'rainbowcrown', b: 'starmint', out: 'galaxycrown', rarity: 'UR' },
      { a: 'rubyberry', b: 'sunsetbloom', out: 'phoenixbloom', rarity: 'UR' }
    ];
    const p = mkP();
    p.garden.discovered = [];
    let okAll = true, detail = [];
    for (const c of cases) {
      const need = c.a === c.b ? 2 : 1;
      p.garden.crops[c.a] = (p.garden.crops[c.a] || 0) + need;
      if (c.a !== c.b) p.garden.crops[c.b] = (p.garden.crops[c.b] || 0) + 1;
      const rareBefore = p.rareSeeds, xpBefore = p.garden.xp;
      const res = breedCrops(p, null, c.a, c.b, POS_G, () => 0);
      const breedRes = (res.events || []).find(e => e.msg?.t === 'breed-result')?.msg;
      const ok = res.ok === true && res.success === true && res.isNew === true && res.breed?.key === c.out && res.breed?.rarity === c.rarity
        && res.breed?.rarity === c.rarity && res.rareSeedsAwarded === 1 && p.rareSeeds === rareBefore + 1
        && (p.garden.crops[c.out] || 0) === 1 && p.garden.discovered.includes(c.out) && breedRes?.breed?.key === c.out
        && res.xp?.gain === GH_XP_GAIN.breed;
      if (!ok) { okAll = false; detail.push(`${c.a}+${c.b}→${c.out}: ${JSON.stringify(res.ok ? { key: res.breed?.key, success: res.success, isNew: res.isNew } : res.error)}`); }
    }
    check('확장 교배 실행(9종): 기본×기본 3 · 기본×희귀 1 · 2차 유전(신규 R×SR) 2 · 전설 조합 3 — 성공 시 도감·보유·희귀 씨앗·XP(+12) 반영', okAll, detail.join(' | '));
    /* 실패 시에도 재료 B 반환 · 도감 미등록 (기존 규칙 유지) */
    p.garden.crops.forestbasil = 1; p.garden.crops.strawberry = 1;
    const discBefore = p.garden.discovered.length;
    const failRes = breedCrops(p, null, 'forestbasil', 'strawberry', POS_G, () => 99);
    check('확장 조합 실패(roll 99): 실패 결과·재료 B 반환·도감 미등록 유지',
      failRes.ok === true && failRes.success === false && p.garden.crops.strawberry === 1 && p.garden.crops.forestbasil === 0 && p.garden.discovered.length === discBefore,
      JSON.stringify({ success: failRes.success, sb: p.garden.crops.strawberry, fb: p.garden.crops.forestbasil }));
  }

  /* 일괄 수확 — 개별 수확과 완전히 같은 결과 */
  {
    const setup = () => {
      const p = mkP();
      p.garden.plots = [
        { crop: 'basil', at: Date.now() - 90000, growMs: 60000, endAt: Date.now() - 1000, waters: 2, rare: false, helped: true },
        { crop: 'strawberry', at: Date.now() - 90000, growMs: 60000, endAt: Date.now() - 500, waters: 1, rare: false },
        { crop: 'lavender', at: Date.now() - 90000, growMs: 60000, endAt: Date.now() - 10, waters: 0, rare: false },
        { crop: 'goldapple', at: Date.now(), growMs: 60000, endAt: Date.now() + 60000, waters: 0, rare: false }, // 아직 자라는 중
        null, null
      ];
      p.garden.xp = 10;
      p.garden.preset = 'sun';
      return p;
    };
    const pSingle = setup(), pAll = setup();
    for (const idx of [0, 1, 2]) { const r = harvestCrop(pSingle, null, idx, POS_G); if (!r.ok) throw new Error(r.error); }
    const res = harvestAllCrops(pAll, null, POS_G);
    const harvRes = (res.events || []).find(e => e.msg?.t === 'harvest-all-result')?.msg;
    check('일괄 수확: 준비된 3칸을 한 번에 · 자라는 화분(3번)은 유지 · count=3 · harvest-all-result 이벤트',
      res.ok === true && res.count === 3 && pAll.garden.plots[0] === null && pAll.garden.plots[1] === null && pAll.garden.plots[2] === null
      && pAll.garden.plots[3]?.crop === 'goldapple' && harvRes?.count === 3 && harvRes.harvested.length === 3,
      JSON.stringify({ ok: res.ok, count: res.count, plots: pAll.garden.plots.map(x => x && x.crop) }));
    check('일괄 수확 = 개별 수확과 동일 결과 (코인·자재·보유 작물·온실 XP·명성 점수·미션 진행·풍년 게이지)',
      pAll.coins === pSingle.coins && JSON.stringify(pAll.mats) === JSON.stringify(pSingle.mats)
      && JSON.stringify(pAll.garden.crops) === JSON.stringify(pSingle.garden.crops)
      && pAll.garden.xp === pSingle.garden.xp && pAll.garden.level === pSingle.garden.level
      && pAll.rep.score === pSingle.rep.score && pAll.rep.level === pSingle.rep.level && pAll.rep.history.length === pSingle.rep.history.length
      && JSON.stringify(missionsView(pAll).daily.items.map(i => [i.id, i.progress])) === JSON.stringify(missionsView(pSingle).daily.items.map(i => [i.id, i.progress]))
      && JSON.stringify(pAll.cooking?.harvestCharge ?? null) === JSON.stringify(pSingle.cooking?.harvestCharge ?? null),
      JSON.stringify({ coins: [pAll.coins, pSingle.coins], mats: [pAll.mats, pSingle.mats], crops: [pAll.garden.crops, pSingle.garden.crops], xp: [pAll.garden.xp, pSingle.garden.xp], rep: [pAll.rep.score, pSingle.rep.score], mis: [missionsView(pAll).daily.items.map(i => i.progress), missionsView(pSingle).daily.items.map(i => i.progress)] }));
    check('일괄 수확 토스트·fx: 수확한 화분마다 crop fx · 합산 보상 문구(🪙·🌸)·온실 XP 문구',
      (() => { const fxs = (res.events || []).filter(e => e.msg?.t === 'fx' && e.msg.kind === 'crop'); const toast = (res.events || []).find(e => e.msg?.t === 'toast'); return fxs.length === 3 && fxs.map(e => e.msg.plot).join(',') === '0,1,2' && /일괄 수확/.test(toast?.msg?.text || '') && /온실 XP \+24/.test(toast?.msg?.text || '') && /🪙/.test(toast?.msg?.text || ''); })());
    const again = harvestAllCrops(pAll, null, POS_G);
    check('일괄 수확 중복 호출 안전: 수확 가능한 화분이 없으면 none-ready 거부 · 상태 변화 없음',
      again.ok === false && again.code === 'none-ready' && pAll.coins === pSingle.coins && pAll.garden.plots[3]?.crop === 'goldapple', JSON.stringify(again.error));
    /* 온실 돌보기는 거리 제한 없음 — 온실과 멀리(서쪽 밭 14.5,26.5)에서도 걷기 없이 즉시 성공 */
    const FAR_FARM_POS = { x: 14.5, y: 26.5 }; // 서쪽 야외 밭 — 온실(23~24)과 멀지만 걸어갈 수 있는 자리
    {
      const pFar = setup();
      const farAll = harvestAllCrops(pFar, null, FAR_FARM_POS);
      check('일괄 수확은 온실과 멀리서도 거리 검증 없이 즉시 성공(준비된 3칸 · 화분 3 유지)',
        farAll.ok === true && farAll.count === 3 && pFar.garden.plots[3]?.crop === 'goldapple' && pFar.garden.plots[0] === null,
        JSON.stringify({ ok: farAll.ok, count: farAll.count, code: farAll.code, error: farAll.error }));
      const pMsg = mkP(); pMsg.garden.plots = new Array(6).fill(null); pMsg.mats = { wood: 0, seed: 20, stone: 0 }; pMsg.coins = 500;
      const farPlant = plantCrop(pMsg, null, 0, 'basil', FAR_FARM_POS);
      check('온실 심기는 온실과 멀리서도 거리 검증 없이 즉시 성공',
        farPlant.ok === true && pMsg.garden.plots[0]?.crop === 'basil', JSON.stringify(farPlant));
      const farTend = tendCrop(pMsg, null, 0, FAR_FARM_POS);
      const farSpeed = speedUpCrop(pMsg, null, 0, FAR_FARM_POS);
      const farHarv = harvestCrop(pMsg, null, 0, FAR_FARM_POS);
      check('온실 물 주기·시간 단축·개별 수확도 멀리서 바로 성공',
        farTend.ok === true && farSpeed.ok === true && farHarv.ok === true && pMsg.garden.plots[0] === null,
        JSON.stringify({ tend: farTend.ok, tendE: farTend.error, speed: farSpeed.ok, speedE: farSpeed.error, harv: farHarv.ok, harvE: farHarv.error }));
      const pGhFar = mkP(); pGhFar.harvestAt = 0; const coinsGh = pGhFar.coins;
      const farGh = harvest(pGhFar, null, FAR_FARM_POS);
      check('온실 건물 수확(harvest)도 멀리서 바로 성공(코인·자재 지급)', farGh.ok === true && pGhFar.coins > coinsGh, JSON.stringify({ ok: farGh.ok, code: farGh.code, error: farGh.error }));
      const pBf = mkP(); pBf.garden.crops = { basil: 1, strawberry: 1 };
      const farBreed = breedCrops(pBf, null, 'basil', 'strawberry', FAR_FARM_POS, () => 0);
      check('온실 교배도 멀리서 바로 성공(교배 결과·도감 등록)', farBreed.ok === true && farBreed.success === true && !!farBreed.isNew, JSON.stringify({ ok: farBreed.ok, success: farBreed.success, code: farBreed.code, error: farBreed.error }));
      const pCraftFar = mkP(); pCraftFar.garden.crops = { dewberry: 1, strawberry: 1 };
      const farCraft = craftGift(pCraftFar, null, 'dewberry_jam', FAR_FARM_POS);
      check('온실 선물 제작(craftGift)도 멀리서 바로 성공(보유 선물 +1)', farCraft.ok === true && pCraftFar.gifts?.dewberry_jam === 1, JSON.stringify({ ok: farCraft.ok, code: farCraft.code, error: farCraft.error }));
      const pUpFar = mkP();
      const farUp = upgradeGreenhouse(pUpFar, null, FAR_FARM_POS);
      check('온실 증축(upgradeGreenhouse)도 멀리서 바로 성공(Lv.2 · 9칸)', farUp.ok === true && pUpFar.garden.level === 2 && gardenView(pUpFar).slots === 9, JSON.stringify({ ok: farUp.ok, code: farUp.code, error: farUp.error }));
      const dIdx = pMsg.map.tiles.findIndex((t, i) => t === 'd' && (Math.abs((i % 48) + 0.5 - POS_G.x) > 1.6 || Math.abs(Math.floor(i / 48) + 0.5 - POS_G.y) > 1.6));
      const farFarm = dIdx >= 0 ? farmPlant(pMsg, null, dIdx, 'basil', POS_G) : null;
      check("야외 밭 멀리서 거부 문구 = '가까이 걸어가야 밭을 돌볼 수 있어요.' (code too-far 유지)",
        farFarm && farFarm.ok === false && farFarm.code === 'too-far' && farFarm.error === '가까이 걸어가야 밭을 돌볼 수 있어요.',
        JSON.stringify(farFarm));
    }
    /* 희귀 작물이 섞인 일괄 수확 — 코인 보상·희귀 수량·도감 유지 */
    const pR = mkP();
    pR.garden.discovered = ['dewberry'];
    pR.garden.preset = 'mist'; // 이슬딸기 선호 프리셋 → +1
    pR.garden.plots = [
      { crop: 'dewberry', at: Date.now() - 400000, growMs: 300000, endAt: Date.now() - 1000, waters: 2, rare: true },
      { crop: 'basil', at: Date.now() - 90000, growMs: 60000, endAt: Date.now() - 1000, waters: 0, rare: false },
      null, null, null, null
    ];
    const coinsR = pR.coins;
    const rAll = harvestAllCrops(pR, null, POS_G);
    check('희귀 작물 섞인 일괄 수확: 이슬딸기 ×3(기본+물2회+안개) · 코인 +80 · 바질 수확 · 보유 작물 반영',
      rAll.ok === true && rAll.count === 2 && pR.garden.crops.dewberry === 3 && pR.garden.crops.basil >= 1 && pR.coins === coinsR + 80 + CROPS.basil.reward.coins,
      JSON.stringify({ ok: rAll.ok, crops: pR.garden.crops, coins: pR.coins - coinsR, err: rAll.error }));
    /* 온실 XP 자동 진화도 그대로 (일괄 수확 중 80 돌파) */
    const pLv = setup(); pLv.garden.xp = 70; // +8*3 = 94 → 80 넘어 Lv.2
    const rLv = harvestAllCrops(pLv, null, POS_G);
    check('일괄 수확 중 온실 XP 가득 → 자동 진화 이벤트(gh-levelup · auto=true) 포함',
      rLv.ok === true && pLv.garden.level === 2 && gardenView(pLv).slots === 9
      && (rLv.events || []).some(e => e.msg?.t === 'gh-levelup' && e.msg.level === 2 && e.msg.auto === true),
      JSON.stringify({ lv: pLv.garden.level, xp: pLv.garden.xp }));
    /* 심기 → 물 → 성장 → 일괄 수확 흐름(실제 plantCrop 사용) */
    const pFlow = mkP();
    pFlow.garden.plots = new Array(6).fill(null);
    pFlow.mats = { wood: 0, seed: 20, stone: 0 }; pFlow.coins = 500;
    const pl1 = plantCrop(pFlow, null, 0, 'basil', POS_G);
    const pl2 = plantCrop(pFlow, null, 1, 'basil', POS_G);
    if (pl1.ok && pl2.ok) { pFlow.garden.plots[0].endAt = Date.now() - 1; pFlow.garden.plots[1].endAt = Date.now() - 1; }
    const rFlow = harvestAllCrops(pFlow, null, POS_G);
    check('심기(plantCrop) 후 일괄 수확까지 실제 흐름: 바질 2칸(☀️ 프리셋 보너스로 각 ×2) → 보유 바질 4·꽃씨 회수·XP(+5×2+8×2=26)',
      pl1.ok && pl2.ok && rFlow.ok === true && rFlow.count === 2 && pFlow.garden.crops.basil === 4 && pFlow.garden.plots[0] === null && pFlow.garden.plots[1] === null && pFlow.garden.xp === 5 * 2 + 8 * 2,
      JSON.stringify({ plant: [pl1.ok, pl2.ok], res: rFlow.ok, crops: pFlow.garden.crops, xp: pFlow.garden.xp }));
  }
}

/* ---------- ② 서버 + WS ---------- */
async function wsChecks(meta) {
  const p11 = meta.features?.phase11 === true;
  check('API meta: /api/meta greenhouse.breeds 24종 · rareCount 24 · cooking 34종(Phase 11 켜짐 시) · market 66종',
    meta.greenhouse?.breeds?.length === 24 && meta.greenhouse?.rareCount === 24 && meta.greenhouse?.rarePlants?.length === 24
    && (p11 ? meta.cooking?.recipes?.length === 34 : meta.cooking === null) && meta.market?.catalog?.length === 66,
    JSON.stringify({ b: meta.greenhouse?.breeds?.length, c: meta.cooking?.recipes?.length, p11, m: meta.market?.catalog?.length }));

  const jr = await fetch(`${BASE}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: 'GHV2-WS', nick: '일괄수확', style: 'gardener' }) });
  const jb = await jr.json();
  check('WS 테스트 입장 성공', jr.status === 200 && jb.ok === true && !!jb.token);
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${jb.token}&room=GHV2-WS`);
  const msgs = [];
  await new Promise((res, rej) => { ws.on('open', res); ws.on('error', rej); ws.on('message', raw => { try { msgs.push(JSON.parse(raw.toString())); } catch (e) { /* ignore */ } }); });
  const mark = () => msgs.length;
  const waitFor = async (type, pred, timeout = 5000, from = 0) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      for (let i = from; i < msgs.length; i++) if (msgs[i].t === type && (!pred || pred(msgs[i]))) return msgs[i];
      await sleep(40);
    }
    return null;
  };
  const send = o => ws.send(JSON.stringify(o));
  const lastMe = () => msgs.filter(m => m.t === 'you').pop()?.me || msgs.find(m => m.t === 'welcome')?.welcome?.me || null;

  const w = await waitFor('welcome', null, 4000);
  check('WS welcome: 도감 24칸 · 체험용 입문 작물', !!w && w.welcome.me.garden.progress.total === 24 && w.welcome.me.garden.breeds.length === 24);
  send({ t: 'move', x: POS_G.x, y: POS_G.y, dir: 'down', moving: false });
  await sleep(250);

  /* 심기: 바질 2칸 + 딸기 1칸 + 라벤더 1칸(자라는 화분으로 남겨 둠) */
  let mk = mark();
  send({ t: 'plant', plot: 0, crop: 'basil' });
  send({ t: 'plant', plot: 1, crop: 'basil' });
  send({ t: 'plant', plot: 2, crop: 'strawberry' });
  await sleep(120);
  // 라벤더는 조금 뒤에 심어 아직 자라는 상태로 둔다
  send({ t: 'plant', plot: 3, crop: 'lavender' });
  const gPlant = await waitFor('garden', m => m.garden.plots.filter(p => p && p.crop).length === 4, 5000, mk);
  check('화분 4칸에 심기(바질2·딸기1·라벤더1) · 온실 XP +5씩 누적', !!gPlant && gPlant.garden.xp === 20, JSON.stringify(gPlant && { plots: gPlant.garden.plots.map(p => p && p.crop), xp: gPlant.garden.xp }));
  const me0 = await (async () => { const mk2 = mark(); send({ t: 'sync' }); const ww = await waitFor('welcome', null, 3000, mk2); return ww?.welcome?.me || lastMe(); })();
  const before = { coins: me0.coins, mats: { ...me0.mats }, crops: { ...me0.garden.crops }, rep: me0.rep?.score || 0, xp: me0.garden.xp };

  // 바질(1.2s)·딸기(3s)가 다 자랄 때까지, 라벤더(4.8s)는 아직 자라는 중이 되도록 3.3초 대기
  await sleep(3300);
  mk = mark();
  send({ t: 'crop_all' });
  const allRes = await waitFor('harvest-all-result', null, 5000, mk);
  const toastAll = await waitFor('toast', m => /일괄 수확/.test(m.text || ''), 3000, mk);
  const gardenAll = await waitFor('garden', m => m.garden.plots.every((p, i) => i === 3 ? (p && p.crop === 'lavender') : true) && m.garden.plots.slice(0, 3).every(p => p === null || p.crop === null), 5000, mk);
  check('WS crop_all: 준비된 바질 2 · 딸기 1 일괄 수확 · 아직 자라는 라벤더는 그대로 · harvest-all-result.count=3',
    !!allRes && allRes.count === 3 && allRes.harvested.length === 3 && !!toastAll && !!gardenAll,
    JSON.stringify({ res: allRes && { count: allRes.count, crops: allRes.harvested.map(x => x.crop) }, plots: gardenAll && gardenAll.garden.plots.map(p => p && p.crop) }));
  const me1 = await (async () => { const mk2 = mark(); send({ t: 'sync' }); const ww = await waitFor('welcome', null, 3000, mk2); return ww?.welcome?.me || lastMe(); })();
  const basilGain = (allRes?.harvested || []).filter(x => x.crop === 'basil').reduce((a, x) => a + x.count, 0);
  const strawGain = (allRes?.harvested || []).filter(x => x.crop === 'strawberry').reduce((a, x) => a + x.count, 0);
  check('WS 일괄 수확 보상: 보유 바질 +' + basilGain + ' · 딸기 +' + strawGain + ' · 코인·자재 지급 · 명성·XP 상승 · 미션 harvest 반영',
    me1.garden.crops.basil === (before.crops.basil || 0) + basilGain && me1.garden.crops.strawberry === (before.crops.strawberry || 0) + strawGain
    && basilGain >= 2 && strawGain >= 1 && me1.coins > before.coins && (me1.rep?.score || 0) > before.rep && me1.garden.xp === before.xp + 24
    && me1.mats.seed >= before.mats.seed,
    JSON.stringify({ before: before.crops, after: { b: me1.garden.crops.basil, s: me1.garden.crops.strawberry }, coins: [before.coins, me1.coins], xp: [before.xp, me1.garden.xp] }));
  /* 두 번째 호출: 수확 가능한 화분 없음 → 안전 거부(토스트 bad · none-ready) */
  mk = mark();
  send({ t: 'crop_all' });
  const noneToast = await waitFor('toast', m => m.kind === 'bad', 3000, mk);
  const me2 = await (async () => { const mk2 = mark(); send({ t: 'sync' }); const ww = await waitFor('welcome', null, 3000, mk2); return ww?.welcome?.me || lastMe(); })();
  check('WS crop_all 재호출: 수확 가능한 화분 없음 → bad 토스트(none-ready) · 보유·코인 변화 없음',
    !!noneToast && noneToast.code === 'none-ready' && me2.coins === me1.coins && JSON.stringify(me2.garden.crops) === JSON.stringify(me1.garden.crops),
    JSON.stringify(noneToast));
  /* 멀리서 호출 → 거리 제한 없이 바로 수확 (자라 있던 라벤더가 다 자란 뒤 멀리서 호출) */
  send({ t: 'move', x: 2.5, y: 2.5, dir: 'down', moving: false });
  await sleep(1900);
  mk = mark();
  send({ t: 'crop_all' });
  const oneRes = await waitFor('harvest-all-result', null, 4000, mk);
  check('WS crop_all: 온실에서 멀리(2.5,2.5)서 호출해도 거리 검증 없이 바로 수확 — 다 자란 라벤더 1칸(count=1)',
    !!oneRes && oneRes.count === 1 && oneRes.harvested[0].crop === 'lavender',
    JSON.stringify({ res: oneRes && { count: oneRes.count, harvested: oneRes.harvested } }));
  /* 같은 자리에서 한 번 더 → 수확 가능한 화분 없음(none-ready) — 멀리 있다는 이유로 막히지 않는다 */
  mk = mark();
  send({ t: 'crop_all' });
  const farAgain = await waitFor('toast', m => m.kind === 'bad', 3000, mk);
  check('WS crop_all: 멀리서 재호출 → none-ready(too-far 아님)', !!farAgain && farAgain.code === 'none-ready', JSON.stringify(farAgain));
  try { ws.close(); } catch (e) { /* ignore */ }
}

let srv;
try {
  unitChecks();
  srv = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(PORT), DATA_DIR, JOB_BUFFS: '0', CROP_GROW_SCALE: '0.02', NPC_TEST_HOOKS: '1', NPC_PROACTIVE_SEC: '99999', NPC_APPROACH_SEC: '99999', NPC_FIRST_APPROACH_SEC: '99999' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  srv.stdout.on('data', d => process.stdout.write('[server] ' + d));
  srv.stderr.on('data', d => process.stderr.write('[server!] ' + d));
  let meta = null;
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) { meta = await (await fetch(`${BASE}/api/meta`)).json(); break; } } catch (e) { /* retry */ }
    await sleep(200);
  }
  if (!meta) throw new Error('health timeout');
  await wsChecks(meta);
} catch (e) {
  fail++;
  results.push('  ✗ 예외: ' + (e && e.stack || e));
} finally {
  try { srv && srv.kill(); } catch (e) { /* ignore */ }
}
console.log(results.join('\n'));
console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
