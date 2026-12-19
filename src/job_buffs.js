/* 포롱 온실 마을 — 12종 직업 · 히든 레어 캐릭터(3종) 전용 패시브 버프 (서버 권위 순수 모듈)
   - 다른 src 모듈을 import 하지 않는 잎(leaf) 모듈 — 어느 시스템에서든 안전하게 읽는다.
   - 각 시스템(밭 성장 · 온실 수확/교배 · 물주기/돌봄 · 벌목/채석 · 낚시 · 요리 판매 ·
     제작/교환 · 플리마켓/오늘의 매입 · 별빛/미션/탐험 · 이동 속도 · 주민 호감도)의
     실제 계산이 이 모듈의 배율/가산 값을 곱한다.
   - 일반 직업 버프와 히든 레어 캐릭터 버프는 곱연산으로 중첩된다
     (예: 별빛 채집가 +15% × 별빛 기사 +25% → ×1.15×1.25 = ×1.4375).
   - JOB_BUFFS=0 이면 모든 패시브가 중립(×1 / +0)이 된다 (기존 회귀 테스트·검수용 스위치). */

const numEnv = (key, def, min, max) => {
  const n = Number(process.env[key]);
  if (!Number.isFinite(n)) return def;
  return Math.max(min, Math.min(max, n));
};

export const JOB_BUFFS_ENABLED = process.env.JOB_BUFFS !== '0';

/* ---------- 12종 직업 (JOB_POOL 과 동일한 한글 이름으로 매핑) ---------- */
export const JOB_BUFF_ORDER = ['정원사', '꽃지기', '나무꾼', '연금술사', '탐험가', '온실 관리인', '새싹 돌보미', '별빛 채집가', '씨앗 상인', '허브 요리사', '물길지기', '바람 손님'];
export const JOB_BUFF_INFO = {
  '정원사':     { emoji: '🌿', line: '밭 작물 성장 속도 +15%' },
  '꽃지기':     { emoji: '🌸', line: '물주기·돌봄 코인 보상 +20%' },
  '나무꾼':     { emoji: '🪓', line: '벌목·채석 자재 획득 +1개' },
  '연금술사':   { emoji: '⚗️', line: '선물 제작 +1개 · 물물교환 수령 +20%' },
  '탐험가':     { emoji: '🧭', line: '이동 속도 +12% · 탐험 보상 +15%' },
  '온실 관리인': { emoji: '🪴', line: '온실 수확량 +1 · 희귀 씨앗 확률 +10%p' },
  '새싹 돌보미': { emoji: '🌱', line: '온실 교배 성공률 +10%' },
  '별빛 채집가': { emoji: '✨', line: '별빛·미션 보상 +15%' },
  '씨앗 상인':   { emoji: '🌰', line: '플리마켓·오늘의 매입 판매가 +10%' },
  '허브 요리사': { emoji: '🍳', line: '요리 판매가 +15%' },
  '물길지기':   { emoji: '🎣', line: '낚시 성공률·대물 확률 +15%' },
  '바람 손님':   { emoji: '🍃', line: '주민 호감도 획득 +20%' }
};

/* ---------- 히든 레어 캐릭터 3종 (RARE_STYLE_ORDER 와 동일한 스타일 키) ---------- */
export const RARE_BUFF_ORDER = ['starlight_knight', 'moon_fairy', 'golden_dragon'];
export const RARE_BUFF_INFO = {
  starlight_knight: { emoji: '✨', label: '별빛 기사', line: '별빛·미션·탐험 보상 +25%' },
  moon_fairy:       { emoji: '🌙', label: '달빛 요정', line: '밭·온실 수확량·희귀 씨앗 확률 +25%' },
  golden_dragon:    { emoji: '👑', label: '황금 드래곤', line: '코인 획득·요리·플리마켓 판매가 +30%' }
};

/* ---------- 버프 수치 (한 곳에서 관리) ---------- */
export const JOB_BUFF_NUM = {
  gardenerFarmSpeedPct: 15,       // 정원사: 밭 성장 속도 +15% (성장 시간 ÷ 1.15)
  floristWaterCoinPct: 20,        // 꽃지기: 물주기·돌봄 코인 +20%
  woodcutterMatBonus: 1,          // 나무꾼: 벌목·채석 자재 +1
  alchemistCraftBonus: 1,         // 연금술사: 선물 제작 완성품 +1
  alchemistBarterPct: 20,         // 연금술사: 물물교환 받는 수량 +20% (올림)
  explorerMovePct: 12,            // 탐험가: 이동 속도 +12%
  explorerRewardPct: 15,          // 탐험가: 탐험 보상 +15%
  keeperHarvestBonus: 1,          // 온실 관리인: 온실 수확량 +1
  keeperRareSeedAddPct: 10,       // 온실 관리인: 희귀 씨앗 확률 +10%p
  sproutBreedBonusPct: 10,        // 새싹 돌보미: 교배 성공률 +10%p
  starlightMissionPct: 15,        // 별빛 채집가: 별빛·미션 보상 +15%
  seedMerchantSalePct: 10,        // 씨앗 상인: 플리마켓·오늘의 매입 판매가 +10%
  herbChefDishPct: 15,            // 허브 요리사: 요리 판매가 +15%
  fisherChancePct: 15,            // 물길지기: 낚시 성공률·대물 확률 +15%
  windGuestAffinityPct: 20,       // 바람 손님: 주민 호감도 +20%
  // 히든 레어 캐릭터
  knightRewardPct: 25,            // 별빛 기사: 별빛·미션·탐험 보상 +25%
  moonHarvestPct: 25,             // 달빛 요정: 밭·온실 수확량·희귀 씨앗 확률 +25%
  dragonCoinPct: 30               // 황금 드래곤: 코인 획득·요리·플리마켓 판매가 +30%
};

/* 온실 수확 시 기본 희귀 씨앗 확률(%p) — 직업/레어 버프가 이 위에 더해지거나 곱해진다 */
export const RARE_SEED_BASE_PCT = numEnv('JOB_RARE_SEED_BASE_PCT', 8, 0, 100);

/* ---------- 조회 ---------- */
export function jobBuffInfo(job) {
  const key = String(job || '');
  const b = JOB_BUFF_INFO[key];
  if (!b) return null;
  return { kind: 'job', key, name: key, emoji: b.emoji, line: b.line, text: `${b.emoji} ${key} 버프 · ${b.line}` };
}
export function rareBuffInfo(style) {
  const key = String(style || '');
  const b = RARE_BUFF_INFO[key];
  if (!b) return null;
  return { kind: 'rare', key, name: b.label, emoji: b.emoji, line: b.line, text: `${b.emoji} ${b.label} 버프 · ${b.line}` };
}
/** 지금 적용 중인 패시브 1줄 설명 목록 — [직업 버프, (있으면) 레어 캐릭터 버프] */
export function jobBuffLinesFor(job, style) {
  return [jobBuffInfo(job), rareBuffInfo(style)].filter(Boolean);
}
/** 클라이언트 뷰(meView)에 실어 보내는 요약 */
export function jobBuffView(p) {
  const lines = jobBuffLinesFor(p && p.job, p && p.style);
  return {
    enabled: JOB_BUFFS_ENABLED,
    lines,
    job: lines.find(x => x.kind === 'job') || null,
    rare: lines.find(x => x.kind === 'rare') || null
  };
}
/** /api/meta 용 메타 */
export function jobBuffsMeta() {
  return {
    enabled: JOB_BUFFS_ENABLED,
    order: JOB_BUFF_ORDER,
    jobs: JOB_BUFF_ORDER.map(k => ({ key: k, ...JOB_BUFF_INFO[k], text: jobBuffInfo(k).text })),
    rareOrder: RARE_BUFF_ORDER,
    rare: RARE_BUFF_ORDER.map(k => ({ key: k, style: k, ...RARE_BUFF_INFO[k], text: rareBuffInfo(k).text })),
    rareSeedBasePct: RARE_SEED_BASE_PCT,
    numbers: { ...JOB_BUFF_NUM }
  };
}

export function isJob(p, name) { return JOB_BUFFS_ENABLED && !!p && p.job === name; }
export function isRareBuff(p, style) { return JOB_BUFFS_ENABLED && !!p && p.style === style; }
function pctMul(pct) { return 1 + (Number(pct) || 0) / 100; }

/* ---------- 1. 정원사 — 밭 작물 성장 속도 +15% ---------- */
/** 밭 성장 시간(ms)에 정원사 버프 적용 (성장 시간 ÷ 1.15) */
export function farmGrowMsFor(p, baseMs) {
  const ms = Math.max(0, Number(baseMs) || 0);
  if (!isJob(p, '정원사')) return Math.round(ms);
  return Math.max(1200, Math.round(ms / pctMul(JOB_BUFF_NUM.gardenerFarmSpeedPct)));
}

/* ---------- 2. 온실 관리인 — 온실 수확량 +1 · 희귀 씨앗 확률 +10%p ---------- */
export function greenhouseHarvestBonus(p) {
  return isJob(p, '온실 관리인') ? JOB_BUFF_NUM.keeperHarvestBonus : 0;
}
/** 온실 수확 1회의 희귀 씨앗 획득 확률(%p): (기본 + 관리인 +10%p) × (달빛 요정 ×1.25) */
export function greenhouseRareSeedChance(p) {
  if (!JOB_BUFFS_ENABLED) return 0;
  let c = RARE_SEED_BASE_PCT + (isJob(p, '온실 관리인') ? JOB_BUFF_NUM.keeperRareSeedAddPct : 0);
  if (isRareBuff(p, 'moon_fairy')) c *= pctMul(JOB_BUFF_NUM.moonHarvestPct);
  return Math.max(0, Math.min(100, c));
}
/** 주어진 난수(0~100)로 희귀 씨앗 드롭 여부 판정 (테스트에서 주입 가능) */
export function rollRareSeed(p, rollPct) {
  const chance = greenhouseRareSeedChance(p);
  if (!(chance > 0)) return false;
  return Number(rollPct) < chance;
}

/* ---------- 3. 꽃지기 — 물주기·돌봄 코인 보상 +20% ---------- */
export function waterCoinMul(p) {
  return isJob(p, '꽃지기') ? pctMul(JOB_BUFF_NUM.floristWaterCoinPct) : 1;
}
/** 물주기·돌봄 코인 보상 (꽃지기 +20%, 황금 드래곤 코인 획득 +30% 곱연산) */
export function waterCoinReward(p, baseCoins) {
  return Math.max(0, Math.round((Number(baseCoins) || 0) * waterCoinMul(p) * coinGainMul(p)));
}

/* ---------- 4. 새싹 돌보미 — 온실 교배 성공률 +10% ---------- */
export function breedChanceBonusPct(p) {
  return isJob(p, '새싹 돌보미') ? JOB_BUFF_NUM.sproutBreedBonusPct : 0;
}

/* ---------- 5. 나무꾼 — 벌목·채석 자재 획득 +1개 ---------- */
export function gatherMatBonus(p, kind) {
  if (!isJob(p, '나무꾼')) return 0;
  if (kind && kind !== 'wood' && kind !== 'stone') return 0;
  return JOB_BUFF_NUM.woodcutterMatBonus;
}
export function treeWoodBonus(p) {
  return isJob(p, '나무꾼') ? JOB_BUFF_NUM.woodcutterMatBonus : 0;
}

/* ---------- 6. 물길지기 — 낚시 성공률·대물 확률 +15% ---------- */
export function fishingSuccessMul(p) {
  return isJob(p, '물길지기') ? pctMul(JOB_BUFF_NUM.fisherChancePct) : 1;
}
/** 대물(트로피) 판정 기준 크기 비율 — 물길지기는 대물 확률이 ×1.15 되도록 기준을 낮춘다.
    크기 분포: t = r^1.5 (r 균등) → P(t ≥ x) = 1 - x^(2/3) */
export function trophyThreshold(p, base = 0.88) {
  const b = Number(base) || 0.88;
  if (!isJob(p, '물길지기')) return b;
  const baseProb = Math.max(0, 1 - Math.pow(b, 1 / 1.5));
  const target = Math.min(1, baseProb * pctMul(JOB_BUFF_NUM.fisherChancePct));
  return Math.max(0, Math.pow(1 - target, 1.5));
}

/* ---------- 7. 허브 요리사 — 요리 판매가 +15% (황금 드래곤 +30% 중첩) ---------- */
export function dishSellMul(p) {
  let mul = isJob(p, '허브 요리사') ? pctMul(JOB_BUFF_NUM.herbChefDishPct) : 1;
  if (isRareBuff(p, 'golden_dragon')) mul *= pctMul(JOB_BUFF_NUM.dragonCoinPct);
  return mul;
}
export function dishSellPrice(p, baseCoins) {
  return Math.max(0, Math.round((Number(baseCoins) || 0) * dishSellMul(p)));
}

/* ---------- 8. 연금술사 — 제작·교환 효율 보너스 ---------- */
export function craftBonusQty(p) {
  return isJob(p, '연금술사') ? JOB_BUFF_NUM.alchemistCraftBonus : 0;
}
/** 물물교환으로 받는 수량 — 연금술사는 +20% (올림) */
export function barterGainQty(p, qty) {
  const n = Math.max(1, Math.floor(Number(qty) || 1));
  if (!isJob(p, '연금술사')) return n;
  return Math.max(n, Math.ceil(n * pctMul(JOB_BUFF_NUM.alchemistBarterPct) - 1e-9));
}

/* ---------- 9. 씨앗 상인 — 플리마켓·오늘의 매입 판매가 +10% ---------- */
export function saleMul(p) {
  return isJob(p, '씨앗 상인') ? pctMul(JOB_BUFF_NUM.seedMerchantSalePct) : 1;
}

/* ---------- 10. 별빛 채집가 — 별빛·미션 보상 +15% (별빛 기사 +25% 중첩) ---------- */
export function starMissionMul(p) {
  let mul = isJob(p, '별빛 채집가') ? pctMul(JOB_BUFF_NUM.starlightMissionPct) : 1;
  if (isRareBuff(p, 'starlight_knight')) mul *= pctMul(JOB_BUFF_NUM.knightRewardPct);
  return mul;
}
/** 별빛(보석 ✦) 획득 배율 — 별빛 채집가·별빛 기사 */
export function gemGainMul(p) { return starMissionMul(p); }

/* ---------- 11. 탐험가 — 이동 속도 +12% · 탐험 보상 +15% (별빛 기사 탐험 +25% 중첩) ---------- */
export function moveSpeedMul(p) {
  return isJob(p, '탐험가') ? pctMul(JOB_BUFF_NUM.explorerMovePct) : 1;
}
export function exploreRewardMul(p) {
  let mul = isJob(p, '탐험가') ? pctMul(JOB_BUFF_NUM.explorerRewardPct) : 1;
  if (isRareBuff(p, 'starlight_knight')) mul *= pctMul(JOB_BUFF_NUM.knightRewardPct);
  return mul;
}

/* ---------- 12. 바람 손님 — 주민 호감도 획득 +20% ---------- */
export function affinityGainMul(p) {
  return isJob(p, '바람 손님') ? pctMul(JOB_BUFF_NUM.windGuestAffinityPct) : 1;
}
/** 호감도 증가분에 바람 손님 버프 적용 (감소는 그대로) */
export function affinityGain(p, delta) {
  const d = Number(delta) || 0;
  if (!(d > 0)) return d;
  return Math.max(1, Math.round(d * affinityGainMul(p)));
}

/* ---------- 히든 레어 캐릭터: 달빛 요정 — 밭·온실 수확량 +25% (분수 누적) ---------- */
/** 수확량 n개에 달빛 요정 +25% 적용 — 소수점은 다음 수확으로 이월(누적 4회에 +1, n=4면 그 자리에서 +1) */
export function harvestGainFor(p, count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  if (!isRareBuff(p, 'moon_fairy')) return { count: n, bonus: 0 };
  const rate = JOB_BUFF_NUM.moonHarvestPct / 100;
  const carry0 = Math.max(0, Number(p.jobBuffHarvestCarry) || 0);
  const total = n * (1 + rate) + carry0;
  const out = Math.floor(total + 1e-9);
  p.jobBuffHarvestCarry = Math.round((total - out) * 10000) / 10000;
  return { count: Math.max(n, out), bonus: Math.max(0, out - n) };
}

/* ---------- 히든 레어 캐릭터: 황금 드래곤 — 코인 획득 +30% ---------- */
export function coinGainMul(p) {
  return isRareBuff(p, 'golden_dragon') ? pctMul(JOB_BUFF_NUM.dragonCoinPct) : 1;
}
/** 코인 획득 보정 (황금 드래곤 +30%) */
export function coinGain(p, n) {
  const v = Math.max(0, Number(n) || 0);
  const mul = coinGainMul(p);
  return mul === 1 ? Math.round(v) : Math.round(v * mul);
}
/** 판매(씨앗 상인·허브 요리사 등) + 코인 획득(황금 드래곤)이 함께 붙는 코인 계산 */
export function saleCoins(p, baseCoins, { sale = true, coin = true } = {}) {
  let v = Math.max(0, Number(baseCoins) || 0);
  if (sale) v *= saleMul(p);
  if (coin) v *= coinGainMul(p);
  return Math.round(v);
}

/** 미션·출석 보상 스케일 (별빛 채집가·별빛 기사 → coins/gems/mats +%, 황금 드래곤 → coins +30%(grantReward에서)) */
export function scaleMissionReward(p, reward) {
  if (!reward || typeof reward !== 'object') return reward;
  const mul = starMissionMul(p);
  if (!(mul > 1)) return reward;
  const out = { ...reward };
  if (reward.coins) out.coins = Math.round(reward.coins * mul);
  if (reward.gems) out.gems = Math.round(reward.gems * mul);
  if (reward.mats && typeof reward.mats === 'object') {
    out.mats = { ...reward.mats };
    for (const k of Object.keys(out.mats)) out.mats[k] = Math.round(out.mats[k] * mul);
  }
  if (reward.rareSeeds) out.rareSeeds = Math.round(reward.rareSeeds * mul);
  return out;
}

/** 탐험 보상(생물 관찰: 꽃씨·희귀 씨앗, 다른 마을 방문 명성) 스케일 — 소액도 체감되도록 올림 */
export function exploreReward(p, n) {
  const v = Math.max(0, Number(n) || 0);
  if (!(v > 0)) return 0;
  const mul = exploreRewardMul(p);
  return mul === 1 ? Math.round(v) : Math.max(Math.round(v), Math.ceil(v * mul - 1e-9));
}
