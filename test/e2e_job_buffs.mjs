/* 포롱 온실 마을 — 12종 직업 · 히든 레어 캐릭터(3종) 전용 패시브 버프 E2E 검증
   ① 순수 모듈(src/job_buffs.js): 12종 직업 · 레어 3종 매핑/수치 · 중첩(곱연산) · 확률/기준 계산
      + JOB_BUFFS=0 중립 스위치 + 클라이언트 모듈(public/porong_job_buffs.js) 문구 일치 · 이동속도/요리판매가
      + 교배 확률(greenhouse.breedChance) · 물물교환(연금술사) · 요리 판매(cooking.sellDish)
   ② 실제 서버 + WebSocket: 직업/레어 외형을 지정해 입장한 플레이어로
      밭 성장(정원사) · 온실 수확/희귀 씨앗(온실 관리인) · 물주기 코인(꽃지기) · 교배 확률(새싹 돌보미)
      · 벌목/채석 자재(나무꾼) · 낚시 성공 구간(물길지기) · 요리 판매(허브 요리사) · 선물 제작(연금술사)
      · 오늘의 매입/시세/가판대 판매(씨앗 상인) · 미션/출석(별빛 채집가) · 탐험 명성(탐험가)
      · 주민 파티 호감도(바람 손님)
      · 히든 레어 단독(별빛 기사·달빛 요정·황금 드래곤) + 일반 직업 버프와의 중첩
   실행: node test/e2e_job_buffs.mjs */

import { spawn, execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { WebSocket } from 'ws';

import * as jb from '../src/job_buffs.js';
import { JOB_POOL, RARE_STYLE_ORDER, RARE_STYLE_INFO } from '../src/world.js';
import { RARE_BREEDS, breedChance } from '../src/greenhouse.js';
import { COOK_BY_ID, COOK_SELL_BASE, sellDish } from '../src/cooking.js';
import { barterList, barterExchange } from '../src/flea.js';
import { ROD_LEVELS, FISH_RARITIES } from '../src/fishing.js';
import { GH, GH_CENTER } from '../src/terrain.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const PORT = Number(process.env.JOB_E2E_PORT || 4391);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'porong-job-buffs-'));
let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail) {
  if (ok) { pass++; results.push(`  ✓ ${name}`); }
  else { fail++; results.push(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

/* =====================================================================
   ① 순수 모듈 검증
   ===================================================================== */
function unitChecks() {
  /* --- 매핑 --- */
  check('직업 버프 12종이 JOB_POOL 의 12종 직업 이름과 1:1 매핑',
    jb.JOB_BUFF_ORDER.length === 12 && JOB_POOL.length === 12
    && JOB_POOL.every(j => jb.JOB_BUFF_ORDER.includes(j) && jb.jobBuffInfo(j) && jb.jobBuffInfo(j).line)
    && jb.JOB_BUFF_ORDER.every(j => JOB_POOL.includes(j)),
    JSON.stringify({ pool: JOB_POOL, order: jb.JOB_BUFF_ORDER }));
  check('히든 레어 버프 3종이 RARE_STYLE_ORDER 키와 1:1 매핑(별빛 기사·달빛 요정·황금 드래곤)',
    JSON.stringify(jb.RARE_BUFF_ORDER) === JSON.stringify(RARE_STYLE_ORDER)
    && jb.RARE_BUFF_ORDER.every(k => jb.rareBuffInfo(k) && RARE_STYLE_INFO[k] && jb.RARE_BUFF_INFO[k].label === RARE_STYLE_INFO[k].label),
    JSON.stringify({ order: jb.RARE_BUFF_ORDER, rare: RARE_STYLE_ORDER }));
  check('레어 버프 1줄 문구가 상향 수치(+25% / +25% / +30%) — 별빛 기사 별빛·미션·탐험 +25% · 달빛 요정 밭·온실 수확량·희귀 씨앗 +25% · 황금 드래곤 코인·요리·플리마켓 +30%',
    /\+25%/.test(jb.RARE_BUFF_INFO.starlight_knight.line) && /별빛·미션·탐험/.test(jb.RARE_BUFF_INFO.starlight_knight.line)
    && /\+25%/.test(jb.RARE_BUFF_INFO.moon_fairy.line) && /수확량/.test(jb.RARE_BUFF_INFO.moon_fairy.line) && /희귀 씨앗/.test(jb.RARE_BUFF_INFO.moon_fairy.line)
    && /\+30%/.test(jb.RARE_BUFF_INFO.golden_dragon.line) && /코인/.test(jb.RARE_BUFF_INFO.golden_dragon.line) && /플리마켓/.test(jb.RARE_BUFF_INFO.golden_dragon.line),
    JSON.stringify(jb.RARE_BUFF_INFO));

  const P = (job, style) => ({ id: 'u', job, style });
  const normal = { id: 'u', job: '', style: 'traveler' };

  /* --- 1 정원사 --- */
  check('정원사: 밭 성장 시간 ÷1.15 (100,000ms → 86,957ms) · 다른 직업은 그대로',
    jb.farmGrowMsFor(P('정원사'), 100000) === Math.round(100000 / 1.15)
    && jb.farmGrowMsFor(P('정원사'), 100000) === 86957 && jb.farmGrowMsFor(normal, 100000) === 100000,
    String(jb.farmGrowMsFor(P('정원사'), 100000)));

  /* --- 2 온실 관리인 --- */
  check('온실 관리인: 온실 수확 +1 · 희귀 씨앗 확률 기본 8% → 18% (+10%p)',
    jb.greenhouseHarvestBonus(P('온실 관리인')) === 1 && jb.greenhouseHarvestBonus(normal) === 0
    && jb.greenhouseRareSeedChance(normal) === 8 && jb.greenhouseRareSeedChance(P('온실 관리인')) === 18
    && jb.rollRareSeed(P('온실 관리인'), 17.9) === true && jb.rollRareSeed(P('온실 관리인'), 18) === false,
    JSON.stringify({ base: jb.greenhouseRareSeedChance(normal), keeper: jb.greenhouseRareSeedChance(P('온실 관리인')) }));

  /* --- 3 꽃지기 --- */
  check('꽃지기: 물주기 코인 보상 +20% (10 → 12) · 다른 직업 10',
    jb.waterCoinReward(P('꽃지기'), 10) === 12 && jb.waterCoinReward(normal, 10) === 10 && jb.waterCoinMul(P('꽃지기')) === 1.2,
    String(jb.waterCoinReward(P('꽃지기'), 10)));

  /* --- 4 새싹 돌보미 --- */
  const breed = RARE_BREEDS.find(b => b.key === 'rainbowcrown'); // chance 65 · preferred star
  const pBreed = (job) => ({ id: 'b', job, style: 'traveler', garden: { level: 1, breedCount: 1, preset: 'sun', plots: [], crops: {}, discovered: [] } });
  check('새싹 돌보미: 온실 교배 성공률 +10%p (기본 65% → 75%, 프리셋·분위기 보너스와 합산 · 최대 100%)',
    breedChance(pBreed('새싹 돌보미'), breed, {}) === 75 && breedChance(pBreed('연금술사'), breed, {}) === 65
    && breedChance(pBreed('새싹 돌보미'), breed, {}) === breedChance(pBreed('연금술사'), breed, {}) + 10
    && breedChance(pBreed('새싹 돌보미'), { key: 'x', chance: 90, preferred: 'star' }, { weather: 'rain' }) <= 100,
    JSON.stringify({ sprout: breedChance(pBreed('새싹 돌보미'), breed, {}), other: breedChance(pBreed('연금술사'), breed, {}) }));

  /* --- 5 나무꾼 --- */
  check('나무꾼: 벌목·채석 자재 +1 (wood·stone +1 · seed 0) · 나무(벌목) +1',
    jb.gatherMatBonus(P('나무꾼'), 'wood') === 1 && jb.gatherMatBonus(P('나무꾼'), 'stone') === 1
    && jb.gatherMatBonus(P('나무꾼'), 'seed') === 0 && jb.gatherMatBonus(normal, 'wood') === 0 && jb.treeWoodBonus(P('나무꾼')) === 1 && jb.treeWoodBonus(normal) === 0);

  /* --- 6 물길지기 --- */
  {
    const baseT = 0.88, bt = jb.trophyThreshold(P('물길지기')), nt = jb.trophyThreshold(normal);
    const baseProb = 1 - Math.pow(baseT, 1 / 1.5), buffProb = 1 - Math.pow(bt, 1 / 1.5);
    check('물길지기: 낚시 성공 구간 ×1.15 · 대물(트로피) 기준 완화로 대물 확률 정확히 ×1.15 (기준 0.88 → 0.8625)',
      jb.fishingSuccessMul(P('물길지기')) === 1.15 && jb.fishingSuccessMul(normal) === 1
      && nt === 0.88 && Math.abs(bt - 0.8625) < 0.001 && Math.abs(buffProb / baseProb - 1.15) < 1e-6,
      JSON.stringify({ bt, ratio: buffProb / baseProb }));
  }

  /* --- 7 허브 요리사 --- */
  check('허브 요리사: 요리 판매가 +15% (기본 120 → 138) · 황금 드래곤 중첩 시 ×1.15×1.30 (→ 179) · 황금 드래곤 단독 +30% (→ 156)',
    jb.dishSellPrice(P('허브 요리사'), 120) === 138 && jb.dishSellPrice(normal, 120) === 120
    && jb.dishSellPrice(P('허브 요리사', 'golden_dragon'), 120) === 179 && jb.dishSellPrice(P('연금술사', 'golden_dragon'), 120) === 156,
    JSON.stringify([jb.dishSellPrice(P('허브 요리사'), 120), jb.dishSellPrice(P('허브 요리사', 'golden_dragon'), 120), jb.dishSellPrice(P('연금술사', 'golden_dragon'), 120)]));
  check('요리 판매 기본가(등급별 120/260/420/820) · cooking.sellDish 가 버프 가격으로 코인 지급',
    COOK_SELL_BASE[1] === 120 && COOK_SELL_BASE[2] === 260 && COOK_SELL_BASE[3] === 420 && COOK_SELL_BASE[4] === 820
    && (() => {
      const p1 = { id: 's1', job: '허브 요리사', style: 'traveler', coins: 0, cooking: { dishes: { strawberry_smoothie: 1 } } };
      const r1 = sellDish(p1, 'strawberry_smoothie');
      const p2 = { id: 's2', job: '연금술사', style: 'golden_dragon', coins: 0, cooking: { dishes: { strawberry_smoothie: 1 } } };
      const r2 = sellDish(p2, 'strawberry_smoothie');
      return r1.ok && r1.coins === 138 && p1.coins === 138 && r1.dishes.strawberry_smoothie === undefined
        && r2.ok && r2.coins === 156 && p2.coins === 156;
    })(), JSON.stringify({ a: jb.dishSellPrice(P('허브 요리사'), COOK_SELL_BASE[1]) }));

  /* --- 8 연금술사 --- */
  check('연금술사: 선물 제작 완성품 +1 · 물물교환 받는 수량 +20%(올림: 5 → 6, 1 → 2)',
    jb.craftBonusQty(P('연금술사')) === 1 && jb.craftBonusQty(normal) === 0
    && jb.barterGainQty(P('연금술사'), 5) === 6 && jb.barterGainQty(normal, 5) === 5 && jb.barterGainQty(P('연금술사'), 1) === 2,
    JSON.stringify([jb.barterGainQty(P('연금술사'), 5), jb.barterGainQty(P('연금술사'), 1)]));
  {
    /* 실제 물물교환 모듈 — 연금술사가 받는 쪽일 때 +20% */
    const mk = (id, job, style) => ({ id, nick: id, job, style, mats: {}, coins: 100, garden: { level: 1, plots: [], crops: { basil: 10, strawberry: 10 }, discovered: [], breedCount: 0, preset: 'sun', xp: 0 }, flea: null, cooking: null });
    const seller = mk('sel_alch', '연금술사', 'traveler');
    const buyer = mk('buy_norm', '탐험가', 'traveler');
    const L = barterList(seller, 'crop', 'basil', 5, 'crop', 'strawberry', 5);
    const ex = barterExchange(seller, buyer, L.listing.id);
    check('연금술사 물물교환(판매자): 연금술사가 받는 수량 5 → 6 (+20% 올림) · 상대는 5 그대로',
      L.ok && ex.ok && seller.garden.crops.strawberry === 16 && buyer.garden.crops.basil === 15 && ex.ownerGotQty === 6 && ex.ownerBonusQty === 1,
      JSON.stringify({ ok: ex.ok, ownerGot: ex.ownerGotQty, buyerBasil: buyer.garden.crops.basil, selStraw: seller.garden.crops.strawberry }));
    const seller2 = mk('sel_norm', '탐험가', 'traveler');
    const buyer2 = mk('buy_alch', '연금술사', 'traveler');
    const L2 = barterList(seller2, 'crop', 'basil', 5, 'crop', 'strawberry', 5);
    const ex2 = barterExchange(seller2, buyer2, L2.listing.id);
    check('연금술사 물물교환(구매자): 연금술사가 받는 수량 5 → 6 · 판매자는 요청한 5를 그대로 받음',
      L2.ok && ex2.ok && buyer2.garden.crops.basil === 16 && seller2.garden.crops.strawberry === 15 && ex2.buyerBonusQty === 1,
      JSON.stringify({ buyerBasil: buyer2.garden.crops.basil, selStraw: seller2.garden.crops.strawberry }));
  }

  /* --- 9 씨앗 상인 --- */
  check('씨앗 상인: 판매가 ×1.10 (100 → 110) · 황금 드래곤 중첩 시 ×1.10×1.30 = 143',
    jb.saleCoins(P('씨앗 상인'), 100) === 110 && jb.saleCoins(normal, 100) === 100
    && jb.saleCoins(P('씨앗 상인', 'golden_dragon'), 100) === 143 && jb.saleCoins(P('연금술사', 'golden_dragon'), 100) === 130,
    JSON.stringify([jb.saleCoins(P('씨앗 상인'), 100), jb.saleCoins(P('씨앗 상인', 'golden_dragon'), 100)]));

  /* --- 10 별빛 채집가 / 별빛 기사 --- */
  {
    const r = jb.scaleMissionReward(P('별빛 채집가'), { coins: 40, mats: { seed: 4 } });
    const r2 = jb.scaleMissionReward(P('별빛 채집가', 'starlight_knight'), { coins: 40, mats: { seed: 4 } });
    const r3 = jb.scaleMissionReward(P('연금술사', 'starlight_knight'), { coins: 40, mats: { seed: 4 } });
    check('별빛 채집가: 별빛·미션 보상 ×1.15 (40→46, 4→5) · 별빛 기사 중첩 시 ×1.15×1.25=×1.4375 (40→58, 4→6) · 별빛 기사 단독 ×1.25 (40→50, 4→5)',
      r.coins === 46 && r.mats.seed === 5 && r2.coins === 58 && r2.mats.seed === 6 && r3.coins === 50 && r3.mats.seed === 5
      && jb.starMissionMul(P('별빛 채집가')) === 1.15 && Math.abs(jb.starMissionMul(P('별빛 채집가', 'starlight_knight')) - 1.15 * 1.25) < 1e-9
      && Math.abs(jb.gemGainMul(P('연금술사', 'starlight_knight')) - 1.25) < 1e-9,
      JSON.stringify({ r, r2, r3 }));
  }

  /* --- 11 탐험가 / 별빛 기사 --- */
  check('탐험가: 이동 속도 ×1.12 · 탐험 보상 ×1.15 (3 → 4) · 별빛 기사 중첩 ×1.15×1.25=×1.4375 (3 → 5) · 별빛 기사 단독 ×1.25 (3 → 4)',
    jb.moveSpeedMul(P('탐험가')) === 1.12 && jb.moveSpeedMul(normal) === 1
    && jb.exploreReward(P('탐험가'), 3) === 4 && jb.exploreReward(normal, 3) === 3
    && jb.exploreReward(P('탐험가', 'starlight_knight'), 3) === 5 && jb.exploreReward(P('연금술사', 'starlight_knight'), 3) === 4
    && Math.abs(jb.exploreRewardMul(P('탐험가', 'starlight_knight')) - 1.15 * 1.25) < 1e-9,
    JSON.stringify([jb.moveSpeedMul(P('탐험가')), jb.exploreReward(P('탐험가'), 3), jb.exploreReward(P('탐험가', 'starlight_knight'), 3)]));

  /* --- 12 바람 손님 --- */
  check('바람 손님: 주민 호감도 획득 ×1.20 (12 → 14, 10 → 12) · 감소는 그대로 · 음수/0 불변',
    jb.affinityGain(P('바람 손님'), 12) === 14 && jb.affinityGain(P('바람 손님'), 10) === 12 && jb.affinityGain(normal, 12) === 12
    && jb.affinityGain(P('바람 손님'), -12) === -12 && jb.affinityGain(P('바람 손님'), 0) === 0,
    JSON.stringify([jb.affinityGain(P('바람 손님'), 12), jb.affinityGain(P('바람 손님'), -12)]));

  /* --- 히든 레어: 달빛 요정(밭·온실 수확량 +25%, 분수 누적 · 희귀 씨앗 확률 ×1.25) --- */
  {
    const mf = { job: '정원사', style: 'moon_fairy' };
    const seq = [];
    for (let i = 0; i < 4; i++) seq.push(jb.harvestGainFor(mf, 1).count);
    const mf4 = { job: '정원사', style: 'moon_fairy' };
    const big = jb.harvestGainFor(mf4, 4);
    check('달빛 요정: 수확량 +25% — 1개씩 4회 → [1,1,1,2](합 5, +1) · 한 번에 4개 → 5개(+1) · 일반은 그대로 [1,1,1,1]',
      JSON.stringify(seq) === JSON.stringify([1, 1, 1, 2]) && big.count === 5 && big.bonus === 1
      && jb.harvestGainFor({ job: '정원사', style: 'traveler' }, 4).count === 4,
      JSON.stringify({ seq, big }));
    check('달빛 요정: 희귀 씨앗 확률 ×1.25 — 기본 8 → 10 · 온실 관리인 18 → 22.5 · 관리인+달빛 22.5 · 기본+달빛 10 (곱연산 중첩)',
      jb.greenhouseRareSeedChance(P('연금술사', 'moon_fairy')) === 10
      && jb.greenhouseRareSeedChance(P('온실 관리인', 'moon_fairy')) === 22.5
      && jb.greenhouseRareSeedChance(P('온실 관리인', 'traveler')) === 18
      && jb.greenhouseHarvestBonus(P('온실 관리인', 'moon_fairy')) === 1,
      JSON.stringify([jb.greenhouseRareSeedChance(P('연금술사', 'moon_fairy')), jb.greenhouseRareSeedChance(P('온실 관리인', 'moon_fairy'))]));
  }

  /* --- 히든 레어: 황금 드래곤(코인 획득 +30%) --- */
  check('황금 드래곤: 코인 획득 ×1.30 (100 → 130) · 다른 직업·레어는 ×1 · 꽃지기 물주기와 중첩 10 → 16 (10×1.2×1.3)',
    jb.coinGain(P('연금술사', 'golden_dragon'), 100) === 130 && jb.coinGain(normal, 100) === 100
    && jb.waterCoinReward(P('꽃지기', 'golden_dragon'), 10) === 16 && jb.waterCoinReward(P('꽃지기'), 10) === 12,
    JSON.stringify([jb.coinGain(P('연금술사', 'golden_dragon'), 100), jb.waterCoinReward(P('꽃지기', 'golden_dragon'), 10)]));

  /* --- 1줄 설명 목록(직업 + 레어) --- */
  {
    const lines = jb.jobBuffLinesFor('별빛 채집가', 'starlight_knight');
    const one = jb.jobBuffLinesFor('연금술사', 'traveler');
    check('jobBuffLinesFor: 직업 버프 1줄 + 레어 외형이면 레어 버프 1줄(별빛 채집가+별빛 기사 = 2줄) · 일반 외형은 직업 1줄만',
      lines.length === 2 && lines[0].kind === 'job' && lines[1].kind === 'rare' && one.length === 1 && one[0].kind === 'job',
      JSON.stringify({ lines: lines.map(x => x.text), one: one.map(x => x.text) }));
  }

  /* --- JOB_BUFFS=0 중립 스위치 --- */
  {
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import * as j from './src/job_buffs.js';
      const p = { job: '별빛 채집가', style: 'starlight_knight' };
      console.log(JSON.stringify({
        enabled: j.JOB_BUFFS_ENABLED,
        farm: j.farmGrowMsFor({ job: '정원사' }, 100000),
        keeper: j.greenhouseHarvestBonus({ job: '온실 관리인' }),
        seed: j.greenhouseRareSeedChance({ job: '온실 관리인', style: 'moon_fairy' }),
        water: j.waterCoinReward({ job: '꽃지기' }, 10),
        breed: j.breedChanceBonusPct({ job: '새싹 돌보미' }),
        gather: j.gatherMatBonus({ job: '나무꾼' }, 'wood'),
        fish: j.fishingSuccessMul({ job: '물길지기' }),
        trophy: j.trophyThreshold({ job: '물길지기' }),
        dish: j.dishSellPrice({ job: '허브 요리사', style: 'golden_dragon' }, 120),
        craft: j.craftBonusQty({ job: '연금술사' }),
        barter: j.barterGainQty({ job: '연금술사' }, 5),
        sale: j.saleCoins({ job: '씨앗 상인', style: 'golden_dragon' }, 100),
        mission: j.scaleMissionReward(p, { coins: 40, mats: { seed: 4 } }),
        move: j.moveSpeedMul(p), explore: j.exploreReward(p, 3),
        aff: j.affinityGain({ job: '바람 손님' }, 12),
        harvest: j.harvestGainFor({ style: 'moon_fairy' }, 4).count,
        coin: j.coinGain(p, 100)
      }));
    `], { cwd: ROOT, env: { ...process.env, JOB_BUFFS: '0' } }).toString();
    const r = JSON.parse(out);
    check('JOB_BUFFS=0: 모든 패시브가 중립(×1 / +0) — 기존 회귀 테스트용 스위치',
      r.enabled === false && r.farm === 100000 && r.keeper === 0 && r.seed === 0 && r.water === 10 && r.breed === 0
      && r.gather === 0 && r.fish === 1 && r.trophy === 0.88 && r.dish === 120 && r.craft === 0 && r.barter === 5
      && r.sale === 100 && r.mission.coins === 40 && r.mission.mats.seed === 4 && r.move === 1 && r.explore === 3
      && r.aff === 12 && r.harvest === 4 && r.coin === 100, JSON.stringify(r));
  }

  /* --- 클라이언트 모듈(public/porong_job_buffs.js) — 문구/계산 일치 --- */
  {
    const src = fs.readFileSync(path.join(ROOT, 'public', 'porong_job_buffs.js'), 'utf8');
    const win = {};
    vm.runInNewContext(src, { window: win });
    const J = win.PorongJobBuffs;
    const jobOk = jb.JOB_BUFF_ORDER.every(j => J.jobInfo(j) && J.jobInfo(j).line === jb.JOB_BUFF_INFO[j].line && J.jobInfo(j).emoji === jb.JOB_BUFF_INFO[j].emoji);
    const rareOk = jb.RARE_BUFF_ORDER.every(k => J.rareInfo(k) && J.rareInfo(k).line === jb.RARE_BUFF_INFO[k].line && J.rareInfo(k).emoji === jb.RARE_BUFF_INFO[k].emoji);
    check('클라이언트 모듈 문구가 서버 job_buffs.js 와 12종+3종 모두 일치 (로비/내 캐릭터/설정 1줄 설명)',
      !!J && jobOk && rareOk && J.buffLines('별빛 채집가', 'starlight_knight').length === 2 && J.buffLines('정원사', 'fox').length === 1,
      JSON.stringify({ jobOk, rareOk }));
    check('클라이언트 계산: 탐험가 이동속도 ×1.12 · 요리 판매가(허브 요리사+황금 드래곤) 120 → 179 · 황금 드래곤 코인 ×1.30 · 직업만 138',
      J.moveSpeedMul({ job: '탐험가', style: 'traveler' }) === 1.12 && J.moveSpeedMul({ job: '정원사', style: 'traveler' }) === 1
      && J.dishSellPrice({ job: '허브 요리사', style: 'golden_dragon' }, 120) === 179
      && J.dishSellPrice({ job: '허브 요리사', style: 'traveler' }, 120) === 138
      && J.dishSellPrice({ job: '정원사', style: 'golden_dragon' }, 120) === 156
      && J.coinGainMul({ style: 'golden_dragon' }) === 1.3 && J.coinGainMul({ style: 'traveler' }) === 1,
      JSON.stringify({ move: J.moveSpeedMul({ job: '탐험가' }), dish: J.dishSellPrice({ job: '허브 요리사', style: 'golden_dragon' }, 120) }));
    /* 클라이언트 실제 배선: index.html 로드 · 걷기 이동 updateWalk 배율 · 로비/내 캐릭터/설정 렌더 · 요리 판매 버튼 */
    const html = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const appJs = fs.readFileSync(path.join(ROOT, 'public', 'app.js'), 'utf8');
    const v3ui = fs.readFileSync(path.join(ROOT, 'public', 'porong_v3_ui.js'), 'utf8');
    check('클라이언트 배선: porong_job_buffs.js/css 로드 · 로비(#lobbyJobBuff)/내 캐릭터(#meJobBuff)/설정(#setJobBuff) 컨테이너 · updateWalk 가 moveSpeedMul 적용 · 보관함 판매 버튼(cook_sell)',
      html.includes('<script src="/porong_job_buffs.js"></script>') && html.includes('/porong_job_buffs.css')
      && html.includes('id="lobbyJobBuff"') && html.includes('id="meJobBuff"') && html.includes('id="setJobBuff"')
      && appJs.includes('PorongJobBuffs.moveSpeedMul(S.me)') && appJs.includes('syncLobbyJobBuff') && appJs.includes('syncSettingsJobBuff')
      && v3ui.includes('rc-sell') && v3ui.includes("cook_sell") && v3ui.includes('dishSellPrice'));
  }
}

/* =====================================================================
   ② 서버 + WebSocket E2E
   ===================================================================== */
const srv = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    PORT: String(PORT), DATA_DIR,
    JOB_RARE_SEED_BASE_PCT: '100',     // 고정 드롭으로 희귀 씨앗 지급 경로 검증 (확률 수치는 ①에서 검증)
    HARVEST_COOLDOWN_SEC: '0', TREE_COOLDOWN_SEC: '0', NODE_RESPAWN_SEC: '1',
    NPC_TEST_HOOKS: '1', NPC_PROACTIVE_SEC: '99999', NPC_APPROACH_SEC: '99999', NPC_FIRST_APPROACH_SEC: '99999',
    FLEA_FORCE_OPEN: '1', CAPSULE_OPEN_SEC: '2', PHASE11_ENABLED: '1'
  },
  stdio: ['ignore', 'pipe', 'pipe']
});
srv.stdout.on('data', d => process.stdout.write('[server] ' + d));
srv.stderr.on('data', d => process.stderr.write('[server!] ' + d));

async function waitHealth(maxMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return await r.json(); } catch (e) { /* retry */ }
    await sleep(200);
  }
  throw new Error('health timeout');
}

class Client {
  constructor(name, token, room) { this.name = name; this.token = token; this.room = room; this.msgs = []; this.waiters = []; this.welcome = null; this._me = null; this.playerId = null; }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${this.token}&room=${this.room}`);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', raw => {
        let m; try { m = JSON.parse(raw.toString()); } catch (e) { return; }
        if (m.t === 'welcome') { this.welcome = m.welcome; this._me = m.welcome.me; }
        if (m.t === 'you' && m.me) this._me = m.me;
        this.msgs.push(m);
        for (const w of [...this.waiters]) if (w.pred(m)) { this.waiters.splice(this.waiters.indexOf(w), 1); clearTimeout(w.timer); w.resolve(m); }
      });
    });
  }
  mark() { return this.msgs.length; }
  send(o) {
    this._q = (this._q || Promise.resolve()).then(async () => {
      const now = Date.now();
      if (!this._win || now - this._win > 1000) { this._win = now; this._cnt = 0; }
      if (++this._cnt > 30) { await sleep(Math.max(1, 1000 - (now - this._win) + 10)); this._win = Date.now(); this._cnt = 1; }
      try { this.ws.send(JSON.stringify(o)); } catch (e) { /* ignore */ }
    });
  }
  waitFor(type, timeout = 5000, pred, from = 0) {
    const p = m => (Array.isArray(type) ? type.includes(m.t) : m.t === type) && (!pred || pred(m));
    for (let i = Math.max(0, from || 0); i < this.msgs.length; i++) if (p(this.msgs[i])) return Promise.resolve(this.msgs[i]);
    return new Promise(resolve => {
      const w = { pred: p, resolve };
      w.timer = setTimeout(() => { this.waiters.splice(this.waiters.indexOf(w), 1); resolve(null); }, timeout);
      this.waiters.push(w);
    });
  }
  close() { try { this.ws.close(); } catch (e) { /* ignore */ } }
  async sync() {
    const mk = this.mark();
    this.send({ t: 'sync' });
    const w = await this.waitFor('welcome', 4000, null, mk);
    if (w) { this.welcome = w.welcome; this._me = w.welcome.me; return w.welcome; }
    return this.welcome;
  }
  async me() { await this.sync(); return this._me; }
  async moveTo(x, y) {
    this.send({ t: 'move', x, y, dir: 'down', moving: false });
    await sleep(70);
  }
}

async function joinRaw(body) {
  const r = await fetch(`${BASE}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return await r.json();
}
async function joinSolo(nick, job, style) {
  const j = await joinRaw({ nick, job, style });
  if (!j.ok) throw new Error('join failed ' + JSON.stringify(j));
  const c = new Client(nick, j.token, j.room.code);
  c.playerId = j.playerId;
  await c.connect();
  await c.waitFor('welcome', 4000);
  return c;
}
async function joinRoom(room, nick, job, style) {
  const j = await joinRaw({ room, nick, job, style });
  if (!j.ok) throw new Error('join failed ' + JSON.stringify(j));
  const c = new Client(nick, j.token, room);
  c.playerId = j.playerId;
  await c.connect();
  await c.waitFor('welcome', 4000);
  return c;
}

/* ---------- 온실 화분 한 번 심고→빠른완료→수확 (관리인/달빛 요정/일반 공용) ---------- */
async function greenhouseHarvestOnce(c, plot = 0, crop = 'basil') {
  const before = (await c.me()).garden.crops[crop] || 0;
  let mk = c.mark();
  c.send({ t: 'plant', plot, crop });
  const g1 = await c.waitFor('garden', 4000, m => m.garden.plots[plot] && m.garden.plots[plot].crop === crop, mk);
  if (!g1) return null;
  mk = c.mark();
  c.send({ t: 'speedup_crop', plot });
  const g2 = await c.waitFor('garden', 4000, m => m.garden.plots[plot] && m.garden.plots[plot].ready === true, mk);
  if (!g2) return null;
  mk = c.mark();
  c.send({ t: 'crop', plot });
  const g3 = await c.waitFor('garden', 4000, m => m.garden.plots[plot] && m.garden.plots[plot].crop == null, mk);
  const toast = await c.waitFor('toast', 4000, m => /수확!/.test(m.text || ''), mk);
  const after = await c.me();
  const rareBefore = before > -1 ? null : null;
  if (!g3 || !toast) return null;
  return {
    count: (after.garden.crops[crop] || 0) - before,
    toast: toast.text || '',
    rareSeeds: after.rareSeeds,
    me: after, g3
  };
}

/* ---------- 밭(야외) 빈 흙칸 찾기 ---------- */
function findEmptyFarmIdx(map) {
  const farm = map.farm || {};
  for (let i = 0; i < map.tiles.length; i++) {
    if (map.tiles[i] === 'd' && !(farm[i] && farm[i].crop)) return i;
  }
  return -1;
}
function isGreenhouseTile(x, y) { return GH.some(([gx, gy]) => gx === x && gy === y); }

async function serverChecks() {
  await waitHealth();

  /* ---------- /api/meta jobBuffs ---------- */
  const meta = await (await fetch(`${BASE}/api/meta`)).json();
  const JB = meta.jobBuffs;
  check('/api/meta: jobBuffs 12종 직업 + 3종 레어(수치·1줄 문구) · enabled true · rareSeedBasePct(기본 8, 테스트 env 로 설정)',
    JB && JB.enabled === true && JB.jobs.length === 12 && JB.rare.length === 3
    && JB.jobs.every(j => j.key && j.line && j.text) && JB.rare.every(r => r.key && r.label && r.line && r.text)
    && JB.rare.find(r => r.key === 'starlight_knight').line.includes('+25%')
    && JB.rare.find(r => r.key === 'moon_fairy').line.includes('+25%')
    && JB.rare.find(r => r.key === 'golden_dragon').line.includes('+30%')
    && JB.rareSeedBasePct === 100 && JB.numbers.moonHarvestPct === 25 && JB.numbers.knightRewardPct === 25 && JB.numbers.dragonCoinPct === 30,
    JSON.stringify({ n: JB && JB.jobs.length, rare: JB && JB.rare, base: JB && JB.rareSeedBasePct }));
  check('요리 메타: 레시피마다 sellBase(등급별 120/260/420/820) 추가',
    meta.cooking.recipes.every(r => r.sellBase === ({ 1: 120, 2: 260, 3: 420, 4: 820 }[r.tier])));

  /* =========================================================
     1. 정원사 — 밭 작물 성장 속도 +15% (+ 밭 수확 regrow)
     ========================================================= */
  {
    const A = await joinSolo('정원사A', '정원사', 'gardener');
    const B = await joinSolo('비교B', '탐험가', 'traveler');
    const out = {};
    for (const [key, c] of [['A', A], ['B', B]]) {
      const map = c.welcome.village.map;
      const idx = findEmptyFarmIdx(map);
      const x = idx % 48, y = Math.floor(idx / 48);
      await c.moveTo(x + 0.5, y + 0.5);
      let mk = c.mark();
      c.send({ t: 'farm_plant', idx, crop: 'basil' });
      const farmMsg = await c.waitFor('farm', 4000, m => m.farm && m.farm[idx] && m.farm[idx].crop === 'basil', mk);
      const planted = farmMsg ? farmMsg.farm[idx] : null;
      mk = c.mark();
      c.send({ t: 'speedup_farm', idx });
      await c.waitFor('farm', 4000, m => m.farm && m.farm[idx] && m.farm[idx].readyAt <= Date.now() + 5, mk);
      mk = c.mark();
      c.send({ t: 'farm_harvest', idx, weather: 'clear' });
      const toast = await c.waitFor('toast', 4000, m => /밭 바질 수확/.test(m.text || ''), mk);
      const regrowMsg = await c.waitFor('farm', 4000, m => m.farm && m.farm[idx] && m.farm[idx].regrow === true, mk);
      out[key] = { growMs: planted && planted.growMs, regrowMs: regrowMsg && regrowMsg.farm[idx].growMs, toast: toast && toast.text, coins: (await c.me()).coins };
    }
    const baseGrow = 60000, baseRegrow = 15000;
    check('정원사: 밭에 심은 작물 성장 시간이 ÷1.15 (60,000 → 52,174ms) · 비교(탐험가)는 60,000ms',
      out.A.growMs === Math.round(baseGrow / 1.15) && out.B.growMs === baseGrow,
      JSON.stringify({ A: out.A.growMs, B: out.B.growMs }));
    check('정원사: 수확 후 다시 자라는 시간(regrow)도 ÷1.15 (15,000 → 13,043ms) · 비교는 15,000ms',
      out.A.regrowMs === Math.round(baseRegrow / 1.15) && out.B.regrowMs === baseRegrow,
      JSON.stringify({ A: out.A.regrowMs, B: out.B.regrowMs }));
    check('정원사: 밭 수확 보상(코인 15)은 그대로 · 토스트 표시 정상', /🪙\+15/.test(out.A.toast || '') && /🪙\+15/.test(out.B.toast || ''), out.A.toast);
    A.close(); B.close();
  }

  /* =========================================================
     2. 온실 관리인 — 온실 수확량 +1 · 희귀 씨앗 확률(+10%p → 고정 드롭 검증)
     ========================================================= */
  {
    const K = await joinSolo('관리인K', '온실 관리인', 'gardener');
    const N = await joinSolo('비교N', '연금술사', 'gardener');
    await K.moveTo(GH_CENTER.x, GH_CENTER.y + 2); await N.moveTo(GH_CENTER.x, GH_CENTER.y + 2);
    const rk = await greenhouseHarvestOnce(K, 0, 'basil');
    const rn = await greenhouseHarvestOnce(N, 0, 'basil');
    check('온실 관리인: 온실 화분 수확량 +1 (기본 2 → 3개: 프리셋 보너스+1 에 관리인 +1) · 토스트에 "온실 관리인 +1"',
      rk && rn && rn.count === 2 && rk.count === 3 && /온실 관리인 \+1/.test(rk.toast),
      JSON.stringify({ keeper: rk && rk.count, normal: rn && rn.count, toast: rk && rk.toast }));
    check('온실 관리인: 온실 수확 시 희귀 씨앗 +1 지급 경로(🌰, 고정 100% env) · 토스트 표시',
      rk && /희귀 씨앗 \+1/.test(rk.toast) && rn && /희귀 씨앗 \+1/.test(rn.toast),
      JSON.stringify({ kToast: rk && rk.toast }));
    K.close(); N.close();
  }

  /* =========================================================
     3. 꽃지기 — 물주기·돌봄 코인 보상 +20% (품앗이 물주기)
     ========================================================= */
  {
    const ROOM = 'JB-WATER';
    const H = await joinRoom(ROOM, '집주인', '연금술사', 'traveler');
    const V1 = await joinRoom(ROOM, '꽃지기손님', '꽃지기', 'florist');
    const V2 = await joinRoom(ROOM, '일반손님', '연금술사', 'traveler');
    // 집주인 온실에 자라는 작물 2칸
    await H.moveTo(GH_CENTER.x, GH_CENTER.y + 2);
    for (const plot of [0, 1]) {
      const mk = H.mark();
      H.send({ t: 'plant', plot, crop: 'lavender' });
      await H.waitFor('garden', 4000, m => m.garden.plots[plot] && m.garden.plots[plot].crop === 'lavender', mk);
    }
    for (const [V, plot, expCoins] of [[V1, 0, 12], [V2, 1, 10]]) {
      let mk = V.mark();
      V.send({ t: 'goto', place: H.playerId });
      await V.waitFor('place', 4000, null, mk);
      await V.moveTo(GH_CENTER.x, GH_CENTER.y + 2);
      const before = (await V.me()).coins;
      mk = V.mark();
      V.send({ t: 'coop_water', plotKind: 'garden', idx: plot });
      const toast = await V.waitFor('toast', 4000, m => /품앗이 물주기/.test(m.text || ''), mk);
      const after = (await V.me()).coins;
      check(`꽃지기: 품앗이 물주기 코인 보상 ${expCoins === 12 ? '+20% (10 → 12)' : '일반 10 그대로'} · 토스트 🪙+${expCoins}`,
        after - before === expCoins && new RegExp(`🪙\\+${expCoins}`).test(toast && toast.text || ''),
        JSON.stringify({ delta: after - before, toast: toast && toast.text }));
    }
    H.close(); V1.close(); V2.close();
  }

  /* =========================================================
     4. 새싹 돌보미 — 온실 교배 성공률 +10%
     ========================================================= */
  {
    const S = await joinSolo('돌보미S', '새싹 돌보미', 'gardener');
    const T = await joinSolo('비교T', '탐험가', 'gardener');
    const res = {};
    for (const [key, c] of [['S', S], ['T', T]]) {
      await c.moveTo(GH_CENTER.x, GH_CENTER.y + 2);
      // 첫 교배(100%) → basil×strawberry = 이슬딸기
      let mk = c.mark();
      c.send({ t: 'breed', a: 'basil', b: 'strawberry' });
      const b1 = await c.waitFor('breed-result', 4000, m => m.a === 'basil' && m.b === 'strawberry', mk);
      // 두 번째 교배: lavender×basil = 달빛 라벤더(기본 90%)
      mk = c.mark();
      c.send({ t: 'breed', a: 'lavender', b: 'basil' });
      const b2 = await c.waitFor('breed-result', 4000, m => m.a === 'lavender' && m.b === 'basil', mk);
      res[key] = { first: b1 && b1.chance, second: b2 && b2.chance };
    }
    check('새싹 돌보미: 온실 교배 성공률 +10%p (달빛 라벤더 90% → 100%) · 비교는 90%',
      res.S.first === 100 && res.T.first === 100 && res.S.second === 100 && res.T.second === 90,
      JSON.stringify(res));
    S.close(); T.close();
  }

  /* =========================================================
     5. 나무꾼 — 벌목·채석 자재 획득 +1개
     ========================================================= */
  {
    const W = await joinSolo('나무꾼W', '나무꾼', 'gardener');
    const O = await joinSolo('비교O', '탐험가', 'gardener');
    async function gatherNodes(c, limit = 40) {
      const map = c.welcome.village.map;
      const out = { wood: [], stone: [], seed: [] };
      for (const [idxStr, kind] of Object.entries(map.nodes || {})) {
        if (out[kind].length >= limit) continue;
        if (!['wood', 'stone', 'seed'].includes(kind)) continue;
        const idx = Number(idxStr), x = idx % 48, y = Math.floor(idx / 48);
        if (isGreenhouseTile(x, y)) continue;
        await c.moveTo(x + 0.5, y + 0.5);
        const mk = c.mark();
        c.send({ t: 'gather', idx });
        const toast = await c.waitFor('toast', 2500, m => /\+\d+/.test(m.text || '') || m.kind === 'bad', mk);
        if (!toast || toast.kind === 'bad') continue;
        const mm = /\+(\d+)/.exec(toast.text || '');
        if (mm) out[kind].push(Number(mm[1]));
      }
      return out;
    }
    const gw = await gatherNodes(W), go = await gatherNodes(O);
    const all = arr => arr.length && arr.every(n => n >= 2 && n <= 4);
    const allO = arr => arr.length && arr.every(n => n >= 1 && n <= 3);
    check('나무꾼: 목재·돌 채집 자재 +1 (모든 획득 2~4개 · 비교 1~3개) — 목재/돌 노드에서만',
      gw.wood.length >= 5 && gw.stone.length >= 4 && go.wood.length >= 5 && go.stone.length >= 4
      && all(gw.wood) && all(gw.stone) && allO(go.wood) && allO(go.stone)
      && (Math.max(...gw.wood) === 4 || Math.max(...gw.stone) === 4)
      && (Math.min(...go.wood) === 1 || Math.min(...go.stone) === 1),
      JSON.stringify({ wW: gw.wood, wS: gw.stone, oW: go.wood, oS: go.stone }));
    check('나무꾼: 꽃씨(seed) 채집에는 +1 미적용 (1~3개 그대로)',
      gw.seed.length >= 1 && gw.seed.every(n => n >= 1 && n <= 3), JSON.stringify(gw.seed));

    /* 나무(벌목) — 같은 나무를 12번 흔들어 목재 범위 확인 (쿨다운 0 env) */
    async function treeSamples(c, n = 12) {
      const map = c.welcome.village.map;
      const tree = (map.decs || []).find(d => d.type === 'tree');
      const idx = tree.y * 48 + tree.x;
      await c.moveTo(tree.x + 0.5, tree.y + 0.5);
      const wood = [], coins = [];
      for (let i = 0; i < n; i++) {
        const mk = c.mark();
        c.send({ t: 'tree', idx });
        const toast = await c.waitFor('toast', 2500, m => /수확!/.test(m.text || '') || m.kind === 'bad', mk);
        if (!toast || toast.kind === 'bad') { await sleep(30); continue; }
        const mw = /🪵\+(\d+)/.exec(toast.text || '');
        const mc = /🪙\+(\d+)/.exec(toast.text || '');
        if (mw) wood.push(Number(mw[1]));
        if (mc) coins.push(Number(mc[1]));
        await sleep(25);
      }
      return { wood, coins };
    }
    const tw = await treeSamples(W), to = await treeSamples(O);
    check('나무꾼: 나무 흔들기(벌목) 목재 +1 (모든 획득 3~5개 · 비교 2~4개 · 최대 5 / 최소 2 확인)',
      tw.wood.length >= 10 && to.wood.length >= 10
      && tw.wood.every(n => n >= 3 && n <= 5) && to.wood.every(n => n >= 2 && n <= 4)
      && Math.max(...tw.wood) === 5 && Math.min(...to.wood) === 2,
      JSON.stringify({ w: tw.wood, o: to.wood }));
    W.close(); O.close();
  }

  /* =========================================================
     6. 물길지기 — 낚시 성공률(성공 구간) +15% · 대물 확률 +15%(①)
     ========================================================= */
  {
    const F = await joinSolo('물길지기F', '물길지기', 'traveler');
    const C = await joinSolo('비교C', '탐험가', 'traveler');
    function findWaterStand(map) {
      const tiles = map.tiles;
      const blocked = new Set();
      for (const b of map.buildings || []) {
        blocked.add(b.y * 48 + b.x);
        if (b.door) blocked.add(b.door.y * 48 + b.door.x);
      }
      for (let y = 1; y < 47; y++) for (let x = 1; x < 47; x++) {
        const i = y * 48 + x;
        if (tiles[i] !== 'g' && tiles[i] !== 's' && tiles[i] !== 'p') continue;
        if (isGreenhouseTile(x, y) || blocked.has(i)) continue;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const j = (y + dy) * 48 + (x + dx);
          if (tiles[j] === 'w') return [x, y];
        }
      }
      return null;
    }
    async function castRatios(c) {
      const map = c.welcome.village.map;
      const stand = findWaterStand(map);
      if (!stand) return null;
      await c.moveTo(stand[0] + 0.5, stand[1] + 0.5);
      let mk = c.mark();
      c.send({ t: 'rod', action: 'buy' });
      await c.waitFor('toast', 4000, m => /낚싯대/.test(m.text || ''), mk).catch(() => null);
      const rarityByLabel = Object.fromEntries(Object.values(FISH_RARITIES).map(r => [r.label, r.key]));
      const base = ROD_LEVELS[0].zoneHalf;
      const ratios = [];
      for (let i = 0; i < 6; i++) {
        mk = c.mark();
        c.send({ t: 'fish_cast', phase: 'day', weather: 'clear', season: 'spring' });
        const fc = await c.waitFor('fish-cast', 4000, null, mk);
        if (!fc) continue;
        const cast = fc.cast;
        const rk = rarityByLabel[cast.rarityHint] || 'common';
        const factor = rk === 'legendary' ? 0.8 : rk === 'rare' ? 0.9 : 1;
        ratios.push(cast.zoneHalf / (base * factor));
        c.send({ t: 'fish_reel', castId: cast.id, pos: 0 });
        await sleep(90);
      }
      return ratios;
    }
    const rf = await castRatios(F), rc = await castRatios(C);
    check('물길지기: 낚시 성공 구간(zoneHalf) ×1.15 · 비교(탐험가)는 기본값 ×1.0',
      rf && rc && rf.length >= 5 && rc.length >= 5
      && rf.every(r => r > 1.11 && r < 1.19) && rc.every(r => r > 0.97 && r < 1.03),
      JSON.stringify({ f: rf, c: rc }));
    F.close(); C.close();
  }

  /* =========================================================
     7. 허브 요리사 — 요리 판매가 +15% (+ 황금 드래곤 +30% 중첩)
     ========================================================= */
  {
    const H = await joinSolo('요리사H', '허브 요리사', 'traveler');
    const N = await joinSolo('비교N2', '탐험가', 'traveler');
    const D = await joinSolo('요리사드래곤', '허브 요리사', 'golden_dragon');
    const E = await joinSolo('드래곤만', '탐험가', 'golden_dragon');
    const out = {};
    for (const [key, c] of [['H', H], ['N', N], ['D', D], ['E', E]]) {
      let mk = c.mark();
      c.send({ t: 'cook', id: 'strawberry_smoothie' });
      const ck = await c.waitFor('cooking', 4000, m => m.cooking && (m.cooking.dishes || {}).strawberry_smoothie >= 1, mk);
      if (!ck) { out[key] = null; continue; }
      const before = (await c.me()).coins;
      mk = c.mark();
      c.send({ t: 'cook_sell', id: 'strawberry_smoothie' });
      const toast = await c.waitFor('toast', 4000, m => /판매!/.test(m.text || ''), mk);
      const afterMe = await c.me();
      out[key] = { delta: afterMe.coins - before, toast: toast && toast.text, dishes: (afterMe.cooking.dishes || {}).strawberry_smoothie || 0 };
    }
    check('허브 요리사: 요리 판매가 +15% (딸기 스무디 기본 120 → 138 코인) · 비교는 120',
      out.H && out.N && out.N.delta === 120 && out.H.delta === 138 && /판매가 \+15%/.test(out.H.toast || '') && out.H.dishes === 0,
      JSON.stringify({ H: out.H, N: out.N }));
    check('황금 드래곤: 요리 판매가 +30% (기본 120 → 156) · 허브 요리사와 중첩 ×1.15×1.30 (→ 179)',
      out.E && out.E.delta === 156 && out.D && out.D.delta === 179,
      JSON.stringify({ D: out.D, E: out.E }));
    H.close(); N.close(); D.close(); E.close();
  }

  /* =========================================================
     8. 연금술사 — 선물 제작 완성품 +1
     ========================================================= */
  {
    const A = await joinSolo('연금A', '연금술사', 'traveler');
    const B = await joinSolo('비교B2', '탐험가', 'traveler');
    const out = {};
    for (const [key, c] of [['A', A], ['B', B]]) {
      await c.moveTo(GH_CENTER.x, GH_CENTER.y + 2);
      let mk = c.mark();
      c.send({ t: 'breed', a: 'basil', b: 'strawberry' });   // 첫 교배 100% → 이슬딸기
      await c.waitFor('breed-result', 4000, m => m.a === 'basil' && m.b === 'strawberry', mk);
      mk = c.mark();
      c.send({ t: 'craft', id: 'dewberry_jam' });
      const toast = await c.waitFor('toast', 4000, m => /완성!/.test(m.text || '') || m.kind === 'bad', mk);
      const me = await c.me();
      out[key] = { jam: (me.gifts && me.gifts.dewberry_jam) || 0, toast: toast && toast.text };
    }
    check('연금술사: 선물 제작 완성품 +1 (이슬딸기 잼 2개 완성) · 비교는 1개 · 토스트에 "연금술사 제작 +1"',
      out.A.jam === 2 && out.B.jam === 1 && /연금술사 제작 \+1/.test(out.A.toast || '') && !/연금술사 제작/.test(out.B.toast || ''),
      JSON.stringify(out));
    A.close(); B.close();
  }

  /* =========================================================
     9. 씨앗 상인 — 플리마켓·오늘의 매입 판매가 +10%
     ========================================================= */
  {
    const SM = await joinSolo('상인S', '씨앗 상인', 'traveler');
    const CM = await joinSolo('비교C2', '탐험가', 'traveler');
    const priceRow = async (c) => (await c.me()).shopBuyback;
    const r1 = await priceRow(SM), r2 = await priceRow(CM);
    check('씨앗 상인: 오늘의 매입(상점 매입) 판매가 +10% — 상인 price = round(기본가×1.10) · 비교는 기본가 그대로',
      r1 && r2 && r1.preJobPrice > 0 && r2.preJobPrice > 0
      && r1.price === Math.round(r1.preJobPrice * 1.1) && r2.price === r2.preJobPrice && r1.jobBonusPct === 10 && r2.jobBonusPct === 0,
      JSON.stringify({ sm: r1 && [r1.preJobPrice, r1.price], cm: r2 && [r2.preJobPrice, r2.price], pct: r1 && r1.jobBonusPct }));

    /* 오늘의 시세 직접 판매(market_sell) */
    const mprice = CM.welcome.market.items.find(it => it.kind === 'crop' && it.key === 'basil').price;
    const sellDelta = async (c) => {
      const before = (await c.me()).coins;
      const mk = c.mark();
      c.send({ t: 'market_sell', kind: 'crop', key: 'basil', qty: 1 });
      const toast = await c.waitFor('toast', 4000, m => /시세 판매!/.test(m.text || '') || m.kind === 'bad', mk);
      const after = await c.me();
      return { delta: after.coins - before, toast: toast && toast.text };
    };
    const s1 = await sellDelta(SM), s2 = await sellDelta(CM);
    check('씨앗 상인: 오늘의 시세 판매 +10% (시세가 basil ' + mprice + ' → 상인 +round(×1.1))',
      s1 && s2 && s2.delta === mprice && s1.delta === Math.round(mprice * 1.1),
      JSON.stringify({ sm: s1, cm: s2 }));

    /* 씨앗 상인 + 황금 드래곤 중첩: 시세 판매 ×1.10×1.30 */
    const SMG = await joinSolo('상인드래곤', '씨앗 상인', 'golden_dragon');
    const mg = SMG.welcome.market.items.find(it => it.kind === 'crop' && it.key === 'basil').price;
    const s3 = await sellDelta(SMG);
    check('씨앗 상인 + 황금 드래곤 중첩: 시세 판매가 ×1.10×1.30 (round(' + mg + '×1.43) = ' + Math.round(mg * 1.1 * 1.3) + ')',
      s3 && s3.delta === Math.round(mg * 1.1 * 1.3), JSON.stringify(s3));

    /* 플리마켓/친구 가판대 판매: 가판대 주인(씨앗 상인)이 받는 코인 +10% · 황금 드래곤 +30% */
    const ROOM = 'JB-STALL';
    const O = await joinRoom(ROOM, '상인주인', '씨앗 상인', 'traveler');
    const B1 = await joinRoom(ROOM, '구매자1', '탐험가', 'traveler');
    const O2 = await joinRoom(ROOM, '일반주인', '탐험가', 'traveler');
    const B2 = await joinRoom(ROOM, '구매자2', '탐험가', 'traveler');
    const stallPrice = O.welcome.market.items.find(it => it.kind === 'crop' && it.key === 'basil').price;
    async function stallSale(seller, buyer) {
      let mk = seller.mark();
      seller.send({ t: 'stall_list', kind: 'crop', key: 'basil', qty: 1 });
      const st = await seller.waitFor('stall', 4000, m => m.stall && m.stall.listings && m.stall.listings.length >= 1, mk);
      if (!st) return null;
      const id = st.stall.listings[0].id;
      mk = buyer.mark();
      buyer.send({ t: 'goto', place: seller.playerId });
      await buyer.waitFor('place', 4000, null, mk);
      const sb = (await seller.me()).coins, bb = (await buyer.me()).coins;
      mk = buyer.mark();
      buyer.send({ t: 'stall_buy', id, qty: 1 });
      await buyer.waitFor('toast', 4000, m => /가판대에서/.test(m.text || '') || m.kind === 'bad', mk);
      const sa = (await seller.me()).coins, ba = (await buyer.me()).coins;
      return { sellerDelta: sa - sb, buyerDelta: ba - bb, id };
    }
    const r = await stallSale(O, B1);
    const r0 = await stallSale(O2, B2);
    check('씨앗 상인: 플리마켓 가판대 판매가 +10% (시세 ' + stallPrice + ' → round(×1.1)=' + Math.round(stallPrice * 1.1) + ') · 구매자 지불은 시세 그대로 · 비교 주인은 시세 그대로',
      r && r0 && r0.sellerDelta === stallPrice && r0.buyerDelta === -stallPrice && r.sellerDelta === Math.round(stallPrice * 1.1) && r.buyerDelta === -stallPrice,
      JSON.stringify({ r, r0, stallPrice }));
    SM.close(); CM.close(); SMG.close(); O.close(); B1.close(); O2.close(); B2.close();
  }

  /* =========================================================
     10. 별빛 채집가 — 별빛·미션 보상 +15% (+ 별빛 기사 +25% 중첩)
     ========================================================= */
  {
    const S = await joinSolo('채집가S', '별빛 채집가', 'traveler');
    const C = await joinSolo('비교C3', '탐험가', 'traveler');
    const K0 = await joinSolo('기사단독', '연금술사', 'starlight_knight');
    const K = await joinSolo('채집가기사', '별빛 채집가', 'starlight_knight');
    const out = {};
    for (const [key, c] of [['S', S], ['C', C], ['K0', K0], ['K', K]]) {
      // 데일리 미션 'social'(감정 표현 1회) → 보상 coins 30
      c.send({ t: 'emote', emoji: '😊' });
      await sleep(120);
      const before = await c.me();
      let mk = c.mark();
      c.send({ t: 'claim', kind: 'daily', id: 'social' });
      const m = await c.waitFor('missions', 4000, mm => mm.missions && mm.missions.daily.items.find(i => i.id === 'social').claimed === true, mk);
      const afterClaim = await c.me();
      // 출석 1일차 → coins 40 · 꽃씨 4
      mk = c.mark();
      c.send({ t: 'checkin' });
      const att = await c.waitFor('missions', 4000, mm => mm.missions && mm.missions.attend.count === 1, mk);
      const afterAtt = await c.me();
      out[key] = {
        mCoins: afterClaim.coins - before.coins,
        attCoins: afterAtt.coins - afterClaim.coins,
        attSeed: (afterAtt.mats.seed || 0) - (afterClaim.mats.seed || 0),
        claimOk: !!m, attOk: !!att
      };
    }
    check('별빛 채집가: 데일리 미션 보상 +15% (30 → 35 코인) · 출석 1일차 +15% (40 → 46 코인, 꽃씨 4 → 5) · 비교는 30 / 40·4',
      out.C.mCoins === 30 && out.S.mCoins === 35 && out.C.attCoins === 40 && out.C.attSeed === 4 && out.S.attCoins === 46 && out.S.attSeed === 5,
      JSON.stringify(out));
    check('별빛 기사 단독: 별빛·미션 보상 +25% (미션 30 → 38 · 출석 40 → 50, 꽃씨 4 → 5)',
      out.K0.mCoins === 38 && out.K0.attCoins === 50 && out.K0.attSeed === 5, JSON.stringify(out.K0));
    check('별빛 채집가 + 별빛 기사 중첩: ×1.15×1.25=×1.4375 (미션 30 → 43 · 출석 40 → 58, 꽃씨 4 → 6)',
      out.K.mCoins === 43 && out.K.attCoins === 58 && out.K.attSeed === 6,
      JSON.stringify({ expect: { m: Math.round(30 * 1.15 * 1.25), c: Math.round(40 * 1.15 * 1.25), s: Math.round(4 * 1.15 * 1.25) }, got: out.K }));
    const meS = await S.me(), meK = await K.me();
    check('meView.jobBuff: 별빛 채집가(1줄) / 별빛 기사 외형이면 직업+레어 2줄 설명',
      meS.jobBuff && meS.jobBuff.lines.length === 1 && meS.jobBuff.lines[0].kind === 'job'
      && meK.jobBuff && meK.jobBuff.lines.length === 2 && meK.jobBuff.rare && meK.jobBuff.rare.key === 'starlight_knight'
      && /\+25%/.test(meK.jobBuff.rare.line),
      JSON.stringify({ s: meS.jobBuff && meS.jobBuff.lines.length, k: meK.jobBuff && meK.jobBuff.lines.map(x => x.text) }));
    S.close(); C.close(); K0.close(); K.close();
  }

  /* =========================================================
     11. 탐험가 — 탐험 보상(방문 명성) +15% (+ 별빛 기사 +25% 중첩) · 이동속도는 클라이언트(①)
     ========================================================= */
  {
    const ROOM = 'JB-VISIT';
    const H = await joinRoom(ROOM, '집주인V', '연금술사', 'traveler');
    const V0 = await joinRoom(ROOM, '방문일반', '연금술사', 'traveler');
    const V1 = await joinRoom(ROOM, '방문탐험가', '탐험가', 'traveler');
    const V2 = await joinRoom(ROOM, '방문기사', '연금술사', 'starlight_knight');
    const V3 = await joinRoom(ROOM, '방문탐험기사', '탐험가', 'starlight_knight');
    const out = {};
    for (const [key, c] of [['V0', V0], ['V1', V1], ['V2', V2], ['V3', V3]]) {
      const before = (await c.me()).rep.score;
      const mk = c.mark();
      c.send({ t: 'goto', place: H.playerId });
      await c.waitFor('place', 4000, null, mk);
      const after = (await c.me()).rep.score;
      out[key] = after - before;
    }
    check('탐험가: 이웃 마을 방문(탐험) 명성 보상 +15% (3 → 4) · 비교는 3',
      out.V0 === 3 && out.V1 === 4, JSON.stringify(out));
    check('별빛 기사 단독: 탐험 보상 +25% (3 → 4) · 탐험가+별빛 기사 중첩 ×1.15×1.25=×1.4375 (3 → 5)',
      out.V2 === 4 && out.V3 === 5, JSON.stringify(out));
    H.close(); V0.close(); V1.close(); V2.close(); V3.close();
  }

  /* =========================================================
     12. 바람 손님 — 주민 호감도 획득 +20% (마을회관 파티 +12 → +14)
     ========================================================= */
  {
    const W = await joinSolo('바람W', '바람 손님', 'traveler');
    const C = await joinSolo('비교C4', '탐험가', 'traveler');
    for (const [key, c, exp] of [['W', W, 14], ['C', C, 12]]) {
      const before = c.welcome.village.npcs.map(n => n.affinity);
      const mk = c.mark();
      c.send({ t: 'party' });
      const pv = await c.waitFor('npc-party', 5000, null, mk);
      const v = await c.sync();
      const after = v.village.npcs.map(n => n.affinity);
      const deltas = after.map((a, i) => a - before[i]);
      check(`바람 손님: 주민 호감도 획득 +20% — 파티 호감도 +${exp}${key === 'W' ? ' (12 × 1.2 = 14)' : ' (일반 12)'} · 모든 주민에게 동일`,
        !!pv && pv.boost === exp && deltas.length >= 3 && deltas.every(d => d === exp),
        JSON.stringify({ boost: pv && pv.boost, deltas }));
    }
    W.close(); C.close();
  }

  /* =========================================================
     13. 히든 레어 3종 단독 + 일반 직업 버프와의 중첩 (달빛 요정 · 황금 드래곤)
     ========================================================= */
  {
    /* 달빛 요정: 온실 수확량 +25% (분수 누적) — 단독 / 온실 관리인과 중첩 */
    const MF = await joinSolo('달요정', '정원사', 'moon_fairy');
    const CM = await joinSolo('비교M', '정원사', 'traveler');
    const MK = await joinSolo('달요정관리인', '온실 관리인', 'moon_fairy');
    for (const c of [MF, CM, MK]) await c.moveTo(GH_CENTER.x, GH_CENTER.y + 2);
    async function rounds(c, n = 4) {
      const arr = [];
      for (let i = 0; i < n; i++) {
        const r = await greenhouseHarvestOnce(c, 0, 'basil');
        arr.push(r ? r.count : null);
        if (r && /달빛 요정 \+1/.test(r.toast)) arr.hasMoonToast = (arr.hasMoonToast || 0) + 1;
      }
      return arr;
    }
    const cm = await rounds(CM), mf = await rounds(MF), mk = await rounds(MK);
    check('달빛 요정 단독: 온실 수확량 +25% — 4회 수확 [2,3,2,3] 합 10 (비교 [2,2,2,2] 합 8) · 토스트 "달빛 요정 +1"',
      JSON.stringify(cm) === JSON.stringify([2, 2, 2, 2]) && JSON.stringify(mf) === JSON.stringify([2, 3, 2, 3]) && mf.hasMoonToast === 2,
      JSON.stringify({ cm, mf }));
    check('온실 관리인 + 달빛 요정 중첩: 수확 +1(관리인) 뒤 +25%(달빛 요정) — 4회 [3,4,4,4] 합 15 (관리인 단독이면 12)',
      JSON.stringify(mk) === JSON.stringify([3, 4, 4, 4]) && mk.hasMoonToast === 3,
      JSON.stringify({ mk }));
    MF.close(); CM.close(); MK.close();

    /* 달빛 요정: 밭 수확량 +25% (분수 누적) — 밭 4회 수확 [1,1,1,2] 합 6? (plant 후 harvest: 밭 수확 1 → 1.25) */
    const MFF = await joinSolo('달요정밭', '정원사', 'moon_fairy');
    const idx = findEmptyFarmIdx(MFF.welcome.village.map);
    const fx = idx % 48, fy = Math.floor(idx / 48);
    await MFF.moveTo(fx + 0.5, fy + 0.5);
    let mkp = MFF.mark();
    MFF.send({ t: 'farm_plant', idx, crop: 'basil' });
    await MFF.waitFor('farm', 4000, m => m.farm && m.farm[idx] && m.farm[idx].crop === 'basil', mkp);
    const farmCounts = [];
    for (let i = 0; i < 4; i++) {
      let mk = MFF.mark();
      MFF.send({ t: 'speedup_farm', idx });
      await MFF.waitFor('farm', 4000, m => m.farm && m.farm[idx] && m.farm[idx].readyAt <= Date.now() + 5, mk);
      mk = MFF.mark();
      MFF.send({ t: 'farm_harvest', idx, weather: 'clear' });
      const toast = await MFF.waitFor('toast', 4000, m => /밭 바질 수확!/.test(m.text || ''), mk);
      const mm = toast ? /바질 수확! 🌿\+(\d+)/.exec(toast.text) : null;
      farmCounts.push(mm ? Number(mm[1]) : null);
    }
    check('달빛 요정: 밭 수확량 +25% — 4회 [1,1,1,2] 합 5 (달빛 요정 없으면 4)',
      JSON.stringify(farmCounts) === JSON.stringify([1, 1, 1, 2]),
      JSON.stringify(farmCounts));
    MFF.close();

    /* 황금 드래곤: 코인 획득 +30% — 온실 대수확(🪙40 → 52) */
    const DG = await joinSolo('드래곤', '연금술사', 'golden_dragon');
    const CD = await joinSolo('비교D', '연금술사', 'traveler');
    for (const [key, c, exp] of [['DG', DG, 52], ['C', CD, 40]]) {
      await c.moveTo(GH_CENTER.x, GH_CENTER.y + 2);
      const before = (await c.me()).coins;
      const mk = c.mark();
      c.send({ t: 'harvest' });
      const toast = await c.waitFor('toast', 4000, m => /온실 수확!/.test(m.text || '') || m.kind === 'bad', mk);
      const after = (await c.me()).coins;
      check(`황금 드래곤: 코인 획득 +30% — 온실 대수확 🪙40 → ${exp} (코인 증가 ${exp})`,
        toast && toast.kind !== 'bad' && after - before === exp && new RegExp(`🪙${exp}`).test(toast.text || ''),
        JSON.stringify({ delta: after - before, toast: toast && toast.text }));
    }
    DG.close(); CD.close();
  }
}

try {
  unitChecks();
  await serverChecks();
} catch (e) {
  fail++;
  results.push(`  ✗ 예외: ${e && e.stack ? e.stack : e}`);
  console.error(e);
} finally {
  try { srv.kill(); } catch (e) { /* ignore */ }
}
console.log('\n' + results.join('\n'));
console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail ? 1 : 0);
