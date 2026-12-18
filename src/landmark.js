/* 포롱 온실 마을 — 🏗️ 함께 짓는 마을 랜드마크 (협동 C1)
   - 마을 주인이 3종(포롱 종탑·꽃분수·해바라기 아치) 중 하나를 골라 공사 시작
   - 광장 한쪽(LANDMARK_SITE)에 기초 → 뼈대 → 완성 3단계 공동 건설
   - 주인·방문객 누구나 목재·돌·코인을 보탠다 · 마지막 10%는 2명 이상 참여 필요
   - 완성 시 색종이 연출 + 마을회관 소식 + 참여자 칭호/미니 기념품 */
import crypto from 'node:crypto';

/* 광장 북서쪽 모서리 꽃밭 자리 — 랜드마크가 서는 곳 (drawScene 깊이 정렬용) */
// 광장 남서쪽 꽃밭 모서리 — 온실(23,23) 바로 뒤(20,20)에 두면 온실 스프라이트에 가려지므로,
// 온실 앞왼쪽의 광장 꽃밭(20,26)을 부지로 쓴다 (광장을 바라보는 화면에서 누구나 잘 보인다).
export const LANDMARK_SITE = { x: 20, y: 26 };
export const LANDMARK_GOAL = 100;

export const LANDMARKS = {
  belltower: {
    id: 'belltower', name: '포롱 종탑', emoji: '🔔', title: '종탑지기',
    souvenir: { id: 'souvenir_belltower', name: '작은 종탑 기념품', emoji: '🔔' },
    desc: '마을의 시간을 알려 주는 하늘빛 지붕의 종탑', accent: '#d9a441', accent2: '#7fb8d8'
  },
  fountain: {
    id: 'fountain', name: '꽃분수', emoji: '⛲', title: '분수지기',
    souvenir: { id: 'souvenir_fountain', name: '꽃분수 미니어처', emoji: '⛲' },
    desc: '꽃잎이 흩날리는 광장 한가운데 분수', accent: '#6fc3d6', accent2: '#f48fb1'
  },
  sunflower_arch: {
    id: 'sunflower_arch', name: '해바라기 아치', emoji: '🌻', title: '아치지기',
    souvenir: { id: 'souvenir_sunflower_arch', name: '해바라기 아치 엽서', emoji: '🌻' },
    desc: '해바라기와 덩굴이 어우러진 축제 입구 아치', accent: '#f2c13d', accent2: '#6da343'
  }
};
export const LANDMARK_ORDER = ['belltower', 'fountain', 'sunflower_arch'];

/* 한 번에 보태는 묶음 — 누르면 아래 재료를 내고 건설 포인트 +10 */
export const LANDMARK_BUNDLES = {
  wood: { kind: 'wood', amount: 10, pts: 10, icon: '🪵', label: '목재 10개' },
  stone: { kind: 'stone', amount: 5, pts: 10, icon: '🪨', label: '돌 5개' },
  coins: { kind: 'coins', amount: 40, pts: 10, icon: '🪙', label: '코인 40' }
};
export const LANDMARK_BUNDLE_ORDER = ['wood', 'stone', 'coins'];

export function freshLandmarkState() {
  return { type: null, status: 'none', progress: 0, contributors: {}, startedAt: 0, doneAt: 0, completedByNick: null, rewarded: [] };
}
export function ensureLandmark(p) {
  if (!p.landmark || typeof p.landmark !== 'object') p.landmark = freshLandmarkState();
  const l = p.landmark;
  if (!l.type) { l.status = 'none'; l.progress = 0; l.contributors = {}; }
  if (!LANDMARKS[l.type]) { p.landmark = freshLandmarkState(); return p.landmark; }
  if (!l.contributors || typeof l.contributors !== 'object' || Array.isArray(l.contributors)) l.contributors = {};
  l.progress = Math.max(0, Math.min(LANDMARK_GOAL, Math.round(Number(l.progress) || 0)));
  if (!Array.isArray(l.rewarded)) l.rewarded = [];
  if (!Number.isFinite(l.startedAt)) l.startedAt = 0;
  if (!Number.isFinite(l.doneAt)) l.doneAt = 0;
  if (l.status !== 'done' && l.progress >= LANDMARK_GOAL) { l.status = 'done'; l.doneAt = l.doneAt || Date.now(); }
  return l;
}

export function landmarkStage(progress, status) {
  if (status === 'done' || progress >= 100) return 3;   // 완성
  if (progress >= 67) return 2;                          // 뼈대(거의 완성)
  if (progress >= 1) return 1;                           // 기초
  return 0;
}
export function landmarkStageText(progress, status) {
  return ['공사 시작 전', '① 기초 공사', '② 뼈대 세우기', '③ 완성! 🎉'][landmarkStage(progress, status)];
}

export function landmarkView(p) {
  const l = ensureLandmark(p);
  const def = l.type ? LANDMARKS[l.type] : null;
  const contributors = Object.entries(l.contributors || {}).map(([id, v]) => ({ id, nick: v.nick, pts: v.pts || 0 })).sort((a, b) => b.pts - a.pts);
  const contributorCount = contributors.length;
  const lastLocked = !!def && l.status === 'building' && l.progress >= 90 && contributorCount < 2;
  return {
    active: !!def && l.status === 'building',
    status: l.status,
    type: l.type,
    def: def ? { ...def } : null,
    progress: l.progress, goal: LANDMARK_GOAL, stage: landmarkStage(l.progress, l.status), stageText: landmarkStageText(l.progress, l.status),
    contributors, contributorCount,
    lastLocked, needTwoForLast: true,
    startedAt: l.startedAt, doneAt: l.doneAt, completedByNick: l.completedByNick,
    site: LANDMARK_SITE,
    bundles: LANDMARK_BUNDLE_ORDER.map(k => LANDMARK_BUNDLES[k])
  };
}

export function landmarkMeta() {
  return {
    site: LANDMARK_SITE, goal: LANDMARK_GOAL, maxStage: 3,
    landmarks: LANDMARK_ORDER.map(k => LANDMARKS[k]),
    bundles: LANDMARK_BUNDLE_ORDER.map(k => LANDMARK_BUNDLES[k])
  };
}

export function landmarkStart(p, type, now = Date.now()) {
  const l = ensureLandmark(p);
  const def = LANDMARKS[String(type || '')];
  if (!def) return { ok: false, code: 'bad-type', error: '알 수 없는 랜드마크예요.' };
  if (l.type && l.status === 'building') return { ok: false, code: 'already', error: `이미 ${LANDMARKS[l.type].name} 공사가 진행 중이에요! 함께 재료를 보태 주세요.` };
  if (l.type && l.status === 'done') return { ok: false, code: 'done', error: `이 마을에는 이미 ${LANDMARKS[l.type].name} 완성 랜드마크가 있어요!` };
  p.landmark = { type: def.id, status: 'building', progress: 0, contributors: {}, startedAt: now, doneAt: 0, completedByNick: null, rewarded: [] };
  return { ok: true, def, view: landmarkView(p) };
}

/** 재료를 보태 진행도를 올린다 — 마지막 10%(90→100)는 2명 이상 참여해야 통과 */
export function landmarkContribute(p, actor, kind, now = Date.now()) {
  const l = ensureLandmark(p);
  if (!l.type || l.status !== 'building') {
    return { ok: false, code: l.status === 'done' ? 'done' : 'not-started', error: l.status === 'done' ? '랜드마크는 이미 완성됐어요! 🎉' : '아직 랜드마크 공사가 시작되지 않았어요.' };
  }
  const bundle = LANDMARK_BUNDLES[String(kind || '')];
  if (!bundle) return { ok: false, code: 'bad-kind', error: '보탤 재료를 골라 주세요.' };
  if (l.progress >= LANDMARK_GOAL) return { ok: false, code: 'done', error: '랜드마크는 이미 완성됐어요! 🎉' };
  const contributorIds = new Set(Object.keys(l.contributors || {}));
  contributorIds.add(actor.id);
  // 마지막 10% 구간: 2명 이상이 함께해야 완성할 수 있다
  if (l.progress >= 90 && contributorIds.size < 2) {
    return { ok: false, code: 'need-two', error: '🤝 마지막 10%는 2명 이상이 함께해야 완성할 수 있어요! 친구를 불러 주세요.' };
  }
  // 재료 확인
  if (bundle.kind === 'coins') {
    if ((actor.coins || 0) < bundle.amount) return { ok: false, code: 'no-mat', error: `온실 코인이 부족해요. (필요 🪙${bundle.amount})` };
  } else {
    if (((actor.mats || {})[bundle.kind] || 0) < bundle.amount) {
      const nm = bundle.kind === 'wood' ? '목재' : '돌';
      return { ok: false, code: 'no-mat', error: `${nm}이(가) 부족해요. (필요 ${bundle.icon}${bundle.amount})` };
    }
  }
  // 재료 소모
  if (bundle.kind === 'coins') actor.coins -= bundle.amount;
  else actor.mats[bundle.kind] -= bundle.amount;

  const before = l.progress;
  let next = Math.min(LANDMARK_GOAL, before + bundle.pts);
  let capped = false;
  if (before < 90 && next > 90 && contributorIds.size < 2) {
    // 2명이 안 모였으면 90%에서 잠시 멈춘다 (마지막 10%는 함께!)
    next = 90;
    capped = true;
  }
  l.progress = next;
  const c = l.contributors[actor.id] || (l.contributors[actor.id] = { nick: actor.nick, pts: 0 });
  c.nick = actor.nick;
  c.pts += bundle.pts;
  const def = LANDMARKS[l.type];
  let completed = false;
  if (l.progress >= LANDMARK_GOAL) {
    l.progress = LANDMARK_GOAL;
    l.status = 'done';
    l.doneAt = now;
    l.completedByNick = actor.nick;
    completed = true;
  }
  return {
    ok: true, bundle, pts: bundle.pts, before, progress: l.progress, capped, completed,
    lastLocked: !completed && l.progress >= 90 && contributorIds.size < 2,
    contributorCount: contributorIds.size, def, view: landmarkView(p)
  };
}

/** 완성 시 참여자에게 줄 칭호·기념품 정보 */
export function landmarkRewardFor(p, playerId) {
  const l = ensureLandmark(p);
  const def = l.type ? LANDMARKS[l.type] : null;
  if (!def || l.status !== 'done') return null;
  return { title: def.title, souvenir: { ...def.souvenir }, landmark: def.name, emoji: def.emoji, site: LANDMARK_SITE };
}
