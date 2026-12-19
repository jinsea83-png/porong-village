/* 포롱 온실 마을 — 12종 직업 · 히든 레어 캐릭터(3종) 전용 패시브 버프 (클라이언트 표시·이동속도·판매가)
   - 서버 src/job_buffs.js 와 같은 이름·같은 1줄 설명을 쓴다 (로비는 /api/meta 를 받기 전에 그려지므로 정적 정의).
   - 로비(#lobbyJobChip 주변) · 내 캐릭터(#mMe) · 설정 프로필 탭(#mSettings) 1줄 설명과
     이동 속도(탐험가 +12%), 요리 판매가 표시(허브 요리사 +15% · 황금 드래곤 +30%)에 쓴다. */
(function () {
  'use strict';
  const JOB_BUFFS = {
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
  const RARE_BUFFS = {
    starlight_knight: { emoji: '✨', label: '별빛 기사', line: '별빛·미션·탐험 보상 +25%' },
    moon_fairy:       { emoji: '🌙', label: '달빛 요정', line: '밭·온실 수확량·희귀 씨앗 확률 +25%' },
    golden_dragon:    { emoji: '👑', label: '황금 드래곤', line: '코인 획득·요리·플리마켓 판매가 +30%' }
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function jobInfo(job) {
    const key = String(job || '');
    const b = JOB_BUFFS[key];
    if (!b) return null;
    return { kind: 'job', key, name: key, emoji: b.emoji, line: b.line, text: `${b.emoji} ${key} 버프 · ${b.line}` };
  }
  function rareInfo(style) {
    const key = String(style || '');
    const b = RARE_BUFFS[key];
    if (!b) return null;
    return { kind: 'rare', key, name: b.label, emoji: b.emoji, line: b.line, text: `${b.emoji} ${b.label} 버프 · ${b.line}` };
  }
  function buffLines(job, style) { return [jobInfo(job), rareInfo(style)].filter(Boolean); }
  function linesHtml(job, style, cls) {
    return buffLines(job, style).map(x => `<span class="jb-line ${x.kind === 'rare' ? 'rare' : 'job'}${cls ? ' ' + cls : ''}" data-kind="${x.kind}" data-key="${esc(x.key)}">${esc(x.text)}</span>`).join('');
  }
  function isRare(style) { return !!RARE_BUFFS[style]; }
  function moveSpeedMul(me) { return me && me.job === '탐험가' ? 1.12 : 1; }
  function dishSellMul(me) {
    let m = 1;
    if (me && me.job === '허브 요리사') m *= 1.15;
    if (me && me.style === 'golden_dragon') m *= 1.30;
    return m;
  }
  function dishSellPrice(me, base) { return Math.round(Math.max(0, Number(base) || 0) * dishSellMul(me)); }
  function coinGainMul(me) { return me && me.style === 'golden_dragon' ? 1.30 : 1; }

  window.PorongJobBuffs = {
    JOB_BUFFS, RARE_BUFFS,
    jobInfo, rareInfo, buffLines, linesHtml, isRare,
    moveSpeedMul, dishSellMul, dishSellPrice, coinGainMul
  };
})();
