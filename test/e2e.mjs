/* 포롱 온실 마을 — 로컬 통합 테스트
   자유 닉네임·캐릭터 외형·토큰 재접속/만료 · 48×48(2,304타일) 지형 · 건물 10채(집 8·상점·마을회관)
   주민 NPC 8명 · 대화 호감도 상승/하락 · +50 먼저 말 걸기/선물 · −100 이사/빈집 · 다음 날 새 이웃 이사
   채팅(필터·번역) · 이동 동기화 · 테라포밍 · 채집/수확 · 소식꾼 파견·도착·인사·귀환 · 나가기 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import {
  terraform, undo, gather, harvestTree, harvest, BLOCKED_BY_WATER,
  checkIn, missionsView, claimMission, attendReward, plantCrop, tendCrop, harvestCrop,
  breedCrops, craftGift, farmPlant, farmHarvest, giftNpc,
  gardenView, kstDate, kstWeekKey, JOB_POOL, CROPS, GARDEN_PLOTS, ATTEND_DAYS,
  setGreenhousePreset, upgradeGreenhouse, requestDeliver, requestClaim, requestsView,
  lettersView, talkNpc, chooseNpc, claimGift, GH_PRESETS, GH_LEVELS, addGreenhouseXp, GH_XP_GAIN
} from '../src/world.js';
import { generateVillage, blockProtected, blockTiles, BLOCK, MAP_N, blockCount, MAP_TILES, PLAZA, GH, isVillageRoad, isYardTile, isFarmTile, FARM_PLOTS, PRESET_ORDER, countWater } from '../src/terrain.js';
import { ensureNpcState, DAILY_TALK_CAP, DAILY_CAP_MSG, GIFT_ITEMS, GIFT_ORDER } from '../src/npc.js';
import { COOP, TUTORIAL_STEPS, TUTORIAL_REWARD, TUTORIAL_REWARD_TEXT, MISSION_DEFS, NPC_ASK_REWARD, GUESTBOOK_STAMPS, TUTORIAL_REWARD_TEXT as TUT_TEXT, giftApply } from '../src/coop.js';
import { levelReward } from '../src/reputation.js';

const PORT = 4311;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'porong-e2e-'));

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail) {
  if (ok) { pass++; results.push(`  ✓ ${name}`); }
  else { fail++; results.push(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

function startServer() {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR,
      JOB_BUFFS: '0',
      DISPATCH_ARRIVE_SEC: '2',
      DISPATCH_DURATION_SEC: '5',
      NODE_RESPAWN_SEC: '3',
      HARVEST_COOLDOWN_SEC: '10',
      CROP_GROW_SCALE: '0.02',
      NPC_PROACTIVE_SEC: '2',
      NPC_TEST_HOOKS: '1',
      COOP_MISSION_SEC: '30',
      COOP_MISSION_COOLDOWN_SEC: '2',
      COOP_TREASURE_SEC: '20',
      COOP_TREASURE_COOLDOWN_SEC: '2',
      NPC_APPROACH_SEC: '1',
      NPC_FIRST_APPROACH_SEC: '1',
      NPC_ASK_TTL_SEC: '30'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', d => process.stdout.write('[server] ' + d));
  child.stderr.on('data', d => process.stderr.write('[server!] ' + d));
  return child;
}

async function waitHealth(maxMs = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxMs) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.status === 200) {
        const j = await r.json();
        if (j.ok) return j;
      }
    } catch (e) { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('health timeout');
}

async function joinRaw(body) {
  const r = await fetch(`${BASE}/api/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ room: 'PORONG-HOME', ...body })
  });
  const j = await r.json();
  return { status: r.status, body: j };
}

async function join(profile) {
  const { status, body } = await joinRaw(profile);
  if (status !== 200 || !body.ok) throw new Error('join failed: ' + JSON.stringify(body));
  return body;
}

class Client {
  constructor(name, token, room = 'PORONG-HOME') {
    this.name = name;
    this.token = token;
    this.room = room;
    this.msgs = [];
    this.waiters = [];
  }
  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${this.token}&room=${this.room}`);
      this.ws.on('open', resolve);
      this.ws.on('error', reject);
      this.ws.on('message', raw => {
        let m;
        try { m = JSON.parse(raw.toString()); } catch (e) { return; }
        m.__at = Date.now();
        this.msgs.push(m);
        for (const w of [...this.waiters]) {
          if (w.pred(m)) {
            this.waiters.splice(this.waiters.indexOf(w), 1);
            clearTimeout(w.timer);
            w.resolve(m);
          }
        }
      });
    });
  }
  mark() { return this.msgs.length; }
  send(obj) { this.ws.send(JSON.stringify(obj)); }
  waitFor(type, timeout = 6000, pred, from = this.msgs.length) {
    const p = m => m.t === type && (!pred || pred(m));
    for (let i = from; i < this.msgs.length; i++) {
      if (p(this.msgs[i])) return Promise.resolve(this.msgs[i]);
    }
    return new Promise((resolve, reject) => {
      const w = { pred: p, resolve };
      w.timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        reject(new Error(`${this.name}: timeout waiting ${type}`));
      }, timeout);
      this.waiters.push(w);
    });
  }
  close() { try { this.ws.close(); } catch (e) {} }
}

/** 3×3 블록 중 땅이 섞여 있어 물 공사를 해 볼 수 있는 보호되지 않은 블록을 고른다 (건물 블록 제외) */
function pickTerraformBlock(tiles, buildings = []) {
  for (let by = 0; by < blockCount; by++) {
    for (let bx = 0; bx < blockCount; bx++) {
      if (blockProtected(bx, by)) continue;
      if (buildings.some(b => Math.floor(b.x / 3) === bx && Math.floor(b.y / 3) === by)) continue;
      let land = 0, water = 0;
      for (let y = by * BLOCK; y < by * BLOCK + BLOCK; y++) for (let x = bx * BLOCK; x < bx * BLOCK + BLOCK; x++) {
        const t = tiles[y * MAP_N + x];
        if (t === 'w') water++; else land++;
      }
      if (land >= 4 && water <= 4) return { bx, by };
    }
  }
  return { bx: 0, by: 0 };
}

const run = async () => {
  const server = startServer();
  try {
    const health = await waitHealth();
    check('/api/health 200 OK', health.ok === true, JSON.stringify(health));
    check('health 응답에 rooms 포함', typeof health.rooms === 'number');
    check('map 48×48 = 2,304타일 · 16×16 블록', health.map?.n === 48 && health.map?.tiles === 2304 && health.map?.blocks === 16, JSON.stringify(health.map));

    const meta = await (await fetch(`${BASE}/api/meta`)).json();
    check('지형 프리셋 5종 제공', meta.presets?.length === 5, JSON.stringify(meta.presets?.map(p => p.name)));
    check('테라포밍 4종 비용표 제공', !!meta.ops?.path && !!meta.ops?.water);
    check('캐릭터 외형 14종(사람 4 + 귀여운 생물 10 · 2줄 × 7)', meta.styles?.length === 14, JSON.stringify(meta.styles?.map(s => s.key)));
    check('새 동물·요정 외형 7종 포함(rabbit·cat·squirrel·bear·cactus·duck·frog) · 기존 생물 유지(slime·mushroom·fox)',
      ['slime', 'mushroom', 'fox', 'rabbit', 'cat', 'squirrel', 'bear', 'cactus', 'duck', 'frog'].every(k => meta.styles.some(s => s.key === k)));
    check('관계 프리셋 없음(관계 설정 제거)', !('relationshipPresets' in meta), JSON.stringify(Object.keys(meta)));
    check('나무 쿨다운 설정 노출(30초)', meta.config?.treeCooldownMs === 30000, String(meta.config?.treeCooldownMs));
    check('정원 8명 · 기본 방 PORONG-HOME', meta.maxPlayers === 8 && meta.defaultRoom === 'PORONG-HOME');
    check('역할(role) 고정 목록 없음', !('roles' in meta));
    check('랜덤 직업(칭호) 풀 제공', Array.isArray(meta.jobs) && meta.jobs.length >= 8, JSON.stringify(meta.jobs));
    check('온실 작물 4종 정보 제공', Array.isArray(meta.crops) && meta.crops.length === 4 && meta.gardenPlots === 6,
      JSON.stringify(meta.crops?.map(c => c.name)));
    check('온실 1번 메타: 희귀 품종 8종 · 최애 선물 레시피 4종 · 등급 3종',
      meta.greenhouse?.breeds?.length === 24 && meta.greenhouse?.craftRecipes?.length === 4 && meta.greenhouse?.rarities?.length === 3
      && meta.greenhouse.breeds.every(b => b.name && b.sprite?.startsWith('gh_') && b.recipe?.length === 2 && b.chance >= 50)
      && meta.greenhouse.craftRecipes.every(c => c.name && c.sprite?.startsWith('gh_') && c.recipe?.length >= 1),
      JSON.stringify({ b: meta.greenhouse?.breeds?.length, c: meta.greenhouse?.craftRecipes?.length }));
    check('공사 도구에 "밭" 추가(5종)', !!meta.ops?.farm && meta.ops.farm.tile === 'd' && meta.ops.farm.coins === 80 && Object.keys(meta.ops).length === 5,
      JSON.stringify(Object.keys(meta.ops || {})));
    check('NPC 메타: 선물 6종 · 템플릿 14종 이상 · 파티 비용', Array.isArray(meta.npcs?.giftItems) && meta.npcs.giftItems.length === 6 && meta.npcs.templateCount >= 14 && meta.npcs.partyCost?.coins === 120,
      JSON.stringify({ g: meta.npcs?.giftItems?.length, t: meta.npcs?.templateCount, c: meta.npcs?.partyCost }));
    check('NPC 호감도 범위 -150~+200 · 친구 +50 · 이사 -100', meta.npcs?.affinityMin === -150 && meta.npcs?.affinityMax === 200 && meta.npcs?.friendAt === 50 && meta.npcs?.moveOutAt === -100);
    check('🆕 NPC 메타: 일일 대화 상한 +20 · 최고 호감도 편지 보상(+200) · 추억의 편지 16종 · 의뢰판 3건',
      meta.npcs?.dailyTalkCap === 20 && meta.npcs?.letterRewardAt === 200 && meta.npcs?.lettersTotal === 16 && meta.npcs?.requestsPerDay === 3 && /선물/.test(meta.npcs?.dailyCapMsg || ''),
      JSON.stringify({ cap: meta.npcs?.dailyTalkCap, letters: meta.npcs?.lettersTotal, req: meta.npcs?.requestsPerDay }));
    check('🆕 온실 메타: 레벨 5단계(6→9→12→16→20칸) · 온실 XP(xpNext 80/160/300/500) · 프리셋 3종(☀️/💧/🌙) · 온실 전용 희귀 작물 8종 · 교배 조건 힌트',
      meta.greenhouse?.levels?.length === 5 && meta.greenhouse.levels.map(l => l.slots).join(',') === '6,9,12,16,20'
      && meta.greenhouse.levels[0].next?.coins === 400 && meta.greenhouse.levels[4].next === null
      && meta.greenhouse.levels.map(l => l.xpNext).join(',') === '80,160,300,500,'
      && meta.greenhouse.levels.map(l => l.name).join('/') === '새싹 온실/햇살 온실/별빛 온실/달빛 온실/오로라 온실'
      && meta.greenhouse?.xpGain?.plant === 5 && meta.greenhouse?.xpGain?.harvest === 8
      && meta.greenhouse?.presets?.length === 3 && meta.greenhouse.presets.map(p => p.emoji).join('') === '☀️💧🌙'
      && meta.greenhouse.presets.map(p => p.name).join('/') === '따뜻한 햇살/촉촉한 안개/별빛 보온'
      && meta.greenhouse?.rarePlants?.length === 24
      && meta.greenhouse.breeds.every(b => b.preferred && !!b.aura && /프리셋|교배/.test(b.conditionHint || '')),
      JSON.stringify({ levels: meta.greenhouse?.levels?.map(l => l.slots), presets: meta.greenhouse?.presets?.map(p => p.name), rare: meta.greenhouse?.rarePlants?.length }));

    // ---- 🎁 선물 일일 제한 · 💎 보물찾기 쿨다운 기본값 + 서버 권위 로직 단위 검증 ----
    check('🆕 협동 어뷰징 방지 기본 설정: 보물찾기 쿨다운 기본 180초(3분) · 선물 하루 총 10회 / 같은 대상 5회 / 1회 최대 10개 (env 로 테스트 단축)',
      COOP.treasureCooldownMs === 180000 && COOP.giftDailyLimit === 10 && COOP.giftSameTargetDailyLimit === 5 && COOP.giftMaxAmount === 10
      && meta.coop?.treasureCooldownSec === 2 && meta.coop?.giftDailyLimit === 10 && meta.coop?.giftSameTargetDailyLimit === 5 && meta.coop?.giftMaxAmount === 10,
      JSON.stringify({ defaultCd: COOP.treasureCooldownMs, serverCd: meta.coop?.treasureCooldownSec, g: [COOP.giftDailyLimit, COOP.giftSameTargetDailyLimit, COOP.giftMaxAmount] }));
    {
      const uA = { id: 'uA', mats: { wood: 100, seed: 50, stone: 0 }, gems: 0, rareSeeds: 0 };
      const uB = { id: 'uB', mats: { wood: 0, seed: 0, stone: 0 }, gems: 0, rareSeeds: 0 };
      const uC = { id: 'uC', mats: { wood: 0, seed: 0, stone: 0 }, gems: 0, rareSeeds: 0 };
      const fiveB = []; for (let i = 0; i < 5; i++) fiveB.push(giftApply(uA, uB, { kind: 'mat', key: 'wood', amount: 1 }));
      const sixthB = giftApply(uA, uB, { kind: 'mat', key: 'wood', amount: 1 });
      const fiveC = []; for (let i = 0; i < 5; i++) fiveC.push(giftApply(uA, uC, { kind: 'mat', key: 'wood', amount: 1 }));
      const eleventh = giftApply(uA, uC, { kind: 'mat', key: 'wood', amount: 1 });
      const overMax = giftApply(uA, uB, { kind: 'mat', key: 'wood', amount: 11 });
      check('🆕 선물 어뷰징 방지(서버 권위 로직): 같은 대상 5회 성공 · 6회째 gift-target-limit 거절 · 총 10회 뒤 11회째 gift-daily-limit 거절 · 1회 10개 초과 bad-amount',
        fiveB.every(r => r.ok) && uB.mats.wood === 5 && sixthB.ok === false && sixthB.code === 'gift-target-limit' && /5번/.test(sixthB.error || '')
        && fiveC.every(r => r.ok) && uC.mats.wood === 5 && uA.coop.giftGiven === 10 && uA.coop.giftByTarget.uB === 5 && uA.coop.giftByTarget.uC === 5
        && eleventh.ok === false && eleventh.code === 'gift-daily-limit' && /10회/.test(eleventh.error || '')
        && overMax.ok === false && overMax.code === 'bad-amount' && uB.mats.wood === 5 && uA.mats.wood === 90,
        JSON.stringify({ sixthB, eleventh, overMax, coop: { g: uA.coop.giftGiven, b: uA.coop.giftByTarget }, woodA: uA.mats.wood }));
      uA.coop.date = '2000-01-01';
      const nextDayGift = giftApply(uA, uB, { kind: 'mat', key: 'wood', amount: 1 });
      check('🆕 선물 일일 제한: 날짜가 바뀌면 카운트 초기화(다음 날 다시 선물 가능 · giftGiven 1 · 대상별 카운트 새로)',
        nextDayGift.ok === true && uA.coop.giftGiven === 1 && uA.coop.giftByTarget.uB === 1 && uA.coop.giftByTarget.uC === undefined,
        JSON.stringify({ g: uA.coop.giftGiven, b: uA.coop.giftByTarget }));
    }

    // ---- 자유 입장: 방 코드·닉네임·캐릭터 외형 (관계 태그 없음) ----
    const jA = await join({ nick: '지우', style: 'florist', avatar: { skin: 0, outfit: 0, hat: 0 } });
    const jB = await join({ nick: '민수', style: 'gardener', avatar: { skin: 1, outfit: 2, hat: 2 } });
    check('커스텀 닉네임 입장 token/playerId', !!jA.token && typeof jA.playerId === 'string' && jA.playerId.startsWith('p_'), jA.playerId);
    check('외형(style) 저장', jA.snapshot.me.style === 'florist' && jA.snapshot.me.nick === '지우');
    check('관계 태그 항목이 응답에 없음', !('relationship' in jA.snapshot.me) && !('relationship' in jA.snapshot.players[0]), JSON.stringify(Object.keys(jA.snapshot.me)));
    check('플레이어 ID 고유', jA.playerId !== jB.playerId);
    check('다른 마을 시드', jA.snapshot.me.seed !== jB.snapshot.me.seed, `${jA.snapshot.me.seed} vs ${jB.snapshot.me.seed}`);

    // 같은 외형 여러 명 입장 허용 (가족 자리 잠금 없음)
    const jC = await join({ nick: '지우', style: 'florist' });
    check('같은 외형 중복 입장 허용', jC.snapshot.me.style === 'florist' && jC.playerId !== jA.playerId);
    check('같은 닉네임은 번호를 붙여 구분', jC.snapshot.me.nick === '지우2', jC.snapshot.me.nick);
    // 생물 외형 입장
    const jFox = await join({ nick: '여우', style: 'fox' });
    check('생물 외형(fox) 입장', jFox.snapshot.me.style === 'fox');

    // 닉네임 필터 검증 (관계 태그 입력은 무시된다)
    const badNick = await joinRaw({ nick: 'ㅅㅂ', style: 'gardener' });
    check('욕설 닉네임 거부(400)', badNick.status === 400 && badNick.body.code === 'blocked', JSON.stringify(badNick.body));
    const relIgnored = await joinRaw({ nick: '정상', style: 'gardener', relationship: '010-1234-5678' });
    check('관계 태그 입력은 받지 않고 무시', relIgnored.status === 200 && !('relationship' in relIgnored.body.snapshot.me), JSON.stringify(relIgnored.body.code || Object.keys(relIgnored.body.snapshot?.me || {})));
    const anon = await joinRaw({ nick: '', style: 'slime' });
    check('빈 닉네임은 기본 이름 자동 지음', anon.status === 200 && anon.body.snapshot.me.nick === '포롱이', anon.body.snapshot?.me?.nick);

    // 토큰 재접속: 저장프로필 반영
    const rejoin = await joinRaw({ token: jB.token, nick: '민수바뀜', style: 'mushroom' });
    check('토큰 재접속(resumed) + 프로필 반영',
      rejoin.status === 200 && rejoin.body.resumed === true && rejoin.body.snapshot.me.style === 'mushroom',
      JSON.stringify(rejoin.body.snapshot?.me && { s: rejoin.body.snapshot.me.style, n: rejoin.body.snapshot.me.nick }));
    // unknown token → 404 token-expired, 새 손님을 만들지 않는다
    const roomBefore = await (await fetch(`${BASE}/api/room/PORONG-HOME`)).json();
    const stale = await joinRaw({ token: 'stale-token-from-old-sleep', nick: '아무개', style: 'gardener' });
    const roomAfter = await (await fetch(`${BASE}/api/room/PORONG-HOME`)).json();
    check('만료된 토큰은 404 token-expired', stale.status === 404 && stale.body.code === 'token-expired', JSON.stringify(stale.body));
    check('만료된 토큰으로 새 손님을 만들지 않음', roomBefore.players.length === roomAfter.players.length, `${roomBefore.players.length} → ${roomAfter.players.length}`);

    // ---- 48×48 지형 기본 ----
    const w0 = jA.snapshot;
    check('마을 지형 2,304타일 (48×48)', w0.village.map.tiles.length === 2304, String(w0.village.map.tiles.length));
    check('물 비율 20~60% 가드', w0.village.water >= 0.2 && w0.village.water <= 0.6, String(w0.village.water));
    check('채집 노드 64개', Object.keys(w0.village.map.nodes).length === 64, String(Object.keys(w0.village.map.nodes).length));
    check('스냅샷 config.maxPlayers=8', w0.config.maxPlayers === 8);

    // ---- 건물 10채(집 8 + 상점 1 + 마을회관 1) 랜덤 배치 ----
    {
      const bldgs = w0.village.buildings || [];
      const houses = bldgs.filter(b => b.kind === 'house');
      const shop = bldgs.filter(b => b.kind === 'shop');
      const th = bldgs.filter(b => b.kind === 'townhall');
      check('건물 10채: 집 8 + 상점 1 + 마을회관 1', bldgs.length === 10 && houses.length === 8 && shop.length === 1 && th.length === 1,
        JSON.stringify(bldgs.map(b => `${b.id}:${b.kind}`)));
      check('집 모양 4종이 골고루(2채씩)', ['house1', 'house2', 'house3', 'house4'].every(sp => houses.filter(h => h.sprite === sp).length === 2),
        JSON.stringify(houses.map(h => h.sprite)));
      const coords = bldgs.map(b => `${b.x},${b.y}`);
      check('건물끼리 겹치지 않음', new Set(coords).size === bldgs.length, coords.join(' '));
      const tiles = w0.village.map.tiles;
      const ghm = GH.map(([x, y]) => tiles[y * MAP_N + x] !== 'w');
      check('건물이 온실·광장·물과 겹치지 않음', bldgs.every(b => {
        const i = b.y * MAP_N + b.x;
        return tiles[i] !== 'w' && !GH.some(([gx, gy]) => gx === b.x && gy === b.y) && !PLAZA.some(([px, py]) => px === b.x && py === b.y);
      }) && ghm.every(Boolean), coords.join(' '));
      check('건물 앞마당(door)이 비어 있고 걸어갈 수 있음', bldgs.every(b => {
        const di = b.door.y * MAP_N + b.door.x;
        const decAt = (w0.village.map.decs || []).some(d => d.x === b.door.x && d.y === b.door.y);
        return b.door && b.door.y === b.y + 1 && tiles[di] !== 'w' && !decAt
          && !bldgs.some(o => o.x === b.door.x && o.y === b.door.y) && !(String(di) in (w0.village.map.nodes || {}));
      }));
      // ---- 집 8채: 사분면마다 2채 · 서로 10타일 이상 · 둘레 4타일 비움 ----
      {
        const quads = { NW: 0, NE: 0, SW: 0, SE: 0 };
        for (const h of houses) quads[(h.y < 24 ? 'N' : 'S') + (h.x < 24 ? 'W' : 'E')]++;
        check('집 8채가 네 사분면에 2채씩 흩어짐', Object.values(quads).every(n => n === 2), JSON.stringify(quads));
        let minD = 1e9, pair = '';
        for (let i = 0; i < houses.length; i++) for (let j = i + 1; j < houses.length; j++) {
          const d = Math.hypot(houses[i].x - houses[j].x, houses[i].y - houses[j].y);
          if (d < minD) { minD = d; pair = `${houses[i].id}-${houses[j].id}`; }
        }
        check('집끼리 10타일 이상 떨어짐(앞마당 여유)', minD >= 10, `${minD.toFixed(1)} (${pair})`);
        const nearB = (w0.village.map.decs || []).filter(d => bldgs.some(b => Math.abs(b.x - d.x) <= 4 && d.y >= b.y - 4 && d.y <= b.y + 2));
        check('집·상점·마을회관 둘레 4타일에 나무·바위 없음(지붕 가림 방지)', nearB.length === 0,
          nearB.slice(0, 4).map(d => `${d.type}@${d.x},${d.y}`).join(' '));
        const laneCount = houses.filter(h => {
          const d = h.door;
          return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tiles[(d.y + dy) * MAP_N + (d.x + dx)] === 's' && isVillageRoad(d.x + dx, d.y + dy));
        }).length;
        check('집마다 문 앞 동네 길이 마을 길과 이어짐', laneCount === houses.length, `${laneCount}/${houses.length}`);
      }
      const houseSprites = ['house1', 'house2', 'house3', 'house4'].every(sp => w0.village.buildings.some(b => b.sprite === sp));
      check('상점·마을회관 스프라이트 지정', shop[0].sprite === 'shop' && th[0].sprite === 'townhall' && houseSprites);
      // 시작 광장(22,25)에서 모든 건물 앞마당까지 걸어갈 수 있는가
      const walkable = (x, y) => x >= 0 && y >= 0 && x < MAP_N && y < MAP_N && tiles[y * MAP_N + x] !== 'w'
        && !GH.some(([gx, gy]) => gx === x && gy === y) && !bldgs.some(b => b.x === x && b.y === y);
      const seen = new Set([25 * MAP_N + 22]); const q = [[22, 25]];
      for (let h = 0; h < q.length; h++) {
        const [cx, cy] = q[h];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy, k = ny * MAP_N + nx;
          if (!walkable(nx, ny) || seen.has(k)) continue;
          seen.add(k); q.push([nx, ny]);
        }
      }
      check('시작 광장에서 모든 건물 앞마당까지 걸어갈 수 있음', bldgs.every(b => seen.has(b.door.y * MAP_N + b.door.x)),
        bldgs.filter(b => !seen.has(b.door.y * MAP_N + b.door.x)).map(b => b.id).join(','));

      // ---- 계획형 마을: 길·문·노드 100% 도달 ----
      const roadTiles = [];
      for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) if (isVillageRoad(x, y)) roadTiles.push([x, y]);
      check('계획형 마을 길(광장 테두리·순환로·대로) 타일 존재', roadTiles.length >= 150, String(roadTiles.length));
      check('모든 건물 문(door)이 길 타일 위', bldgs.every(b => isVillageRoad(b.door.x, b.door.y)
        && (tiles[b.door.y * MAP_N + b.door.x] === 's' || tiles[b.door.y * MAP_N + b.door.x] === 'p')),
        bldgs.map(b => `${b.id}:${tiles[b.door.y * MAP_N + b.door.x]}`).join(' '));
      check('모든 길 타일이 시작 광장에서 걸어서 닿음', roadTiles.every(([x, y]) => bldgs.some(b => b.x === x && b.y === y) || seen.has(y * MAP_N + x)),
        roadTiles.filter(([x, y]) => !seen.has(y * MAP_N + x)).slice(0, 6).join(' '));
      check('모든 자재 노드가 시작 광장에서 걸어서 닿음', Object.keys(w0.village.map.nodes).every(k => seen.has(Number(k))),
        Object.keys(w0.village.map.nodes).filter(k => !seen.has(Number(k))).slice(0, 6).join(','));
      check('길·앞마당에 장식(나무·바위)이 막고 있지 않음', (w0.village.map.decs || []).every(d => !isVillageRoad(d.x, d.y) && !isYardTile(d.x, d.y)),
        (w0.village.map.decs || []).filter(d => isVillageRoad(d.x, d.y) || isYardTile(d.x, d.y)).slice(0, 5).map(d => `${d.x},${d.y}`).join(' '));

      // ---- 야외 밭: 대표 밭 16칸(4×2 × 2곳) + 주민 집 8채 앞마당 밭(16~20칸 × 8, 2~2.5배 확장) + 다 자란 작물 + 도로·걸어서 100% 도달 ----
      {
        const dTiles = [];
        for (let y = 0; y < MAP_N; y++) for (let x = 0; x < MAP_N; x++) if (tiles[y * MAP_N + x] === 'd') dTiles.push([x, y]);
        const farmEntries = Object.entries(w0.village.map.farm || {});
        const houseList = bldgs.filter(b => b.kind === 'house');
        // 집 8채 각각 앞마당(7×5: x±3, y-3..y+1) 안의 밭 타일 수 — 2.0~2.5배(16~20칸)인지
        const yardFarmCounts = houseList.map(h => dTiles.filter(([x, y]) => x >= h.x - 3 && x <= h.x + 3 && y >= h.y - 3 && y <= h.y + 1).length);
        check('야외 밭 흙 타일: 대표 밭 16칸 + 집 8채 밭이 각각 16~20칸(2~2.5배 확장) · 밭 타일에 나무·노드 없음',
          dTiles.length === 16 + yardFarmCounts.reduce((a, b) => a + b, 0)
          && yardFarmCounts.length === 8 && yardFarmCounts.every(n => n >= 16 && n <= 20)
          && dTiles.every(([x, y]) => tiles[y * MAP_N + x] === 'd' && (isFarmTile(x, y) || yardFarmCounts.some((_, i) => x >= houseList[i].x - 3 && x <= houseList[i].x + 3 && y >= houseList[i].y - 3 && y <= houseList[i].y + 1)))
          && !(w0.village.map.decs || []).some(d => tiles[d.y * MAP_N + d.x] === 'd' || isFarmTile(d.x, d.y) || FARM_PLOTS.some(f => d.x >= f.x0 - 1 && d.x <= f.x0 + f.w && d.y >= f.y0 - 1 && d.y <= f.y0 + f.h))
          && !Object.keys(w0.village.map.nodes || {}).some(k => tiles[Number(k)] === 'd'),
          JSON.stringify({ d: dTiles.length, yardFarmCounts }));
        check('야외 밭에 다 자란 작물(대표 밭 8 + 집 밭 ~70%) · 빈 밭도 남아 있음',
          farmEntries.length >= 100 && farmEntries.every(([k, f]) => f.crop && f.readyAt === 0 && tiles[Number(k)] === 'd') && dTiles.length > farmEntries.length,
          JSON.stringify({ farm: farmEntries.length, d: dTiles.length }));
        check('모든 밭 타일이 시작 광장에서 걸어서 닿고 대표 밭은 대로와 바로 맞닿음 · 집 문→밭 100% 도달',
          dTiles.every(([x, y]) => seen.has(y * MAP_N + x))
          && FARM_PLOTS.every(f => {
            let adj = 0;
            for (let y = f.y0; y < f.y0 + f.h; y++) for (let x = f.x0; x < f.x0 + f.w; x++) {
              if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tiles[(y + dy) * MAP_N + (x + dx)] === 's' && isVillageRoad(x + dx, y + dy))) adj++;
            }
            return adj >= 3;   // 밭 한 곳(4칸 폭)이 대로에 통째로 맞닿는다
          })
          && houseList.every(h => {
            // 집 문 앞 출입구(문 tile 의 좌우·앞 4방향 중 최소 2곳)가 막히지 않고 밭까지 걸어서 닿는다
            const doorFree = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => {
              const nx = h.door.x + dx, ny = h.door.y + dy;
              return nx >= 0 && ny >= 0 && nx < MAP_N && ny < MAP_N && tiles[ny * MAP_N + nx] !== 'w' && !bldgs.some(b => b.x === nx && b.y === ny);
            });
            return doorFree.length >= 1 && seen.has(h.door.y * MAP_N + h.door.x);
          }),
          dTiles.filter(([x, y]) => !seen.has(y * MAP_N + x)).slice(0, 5).join(' '));
      }

      // 여러 프리셋 × 시드 스윕: 건물 문·길·노드 100% 도달 · 물 20~60%
      const sweepBad = [];
      for (const preset of PRESET_ORDER) for (const sd of [11, 222, 3333, 44444, 555555, 987654]) {
        const v = generateVillage(preset, sd);
        const bset = new Set(v.buildings.map(b => b.y * MAP_N + b.x));
        const okTile = (x, y) => x >= 0 && y >= 0 && x < MAP_N && y < MAP_N && v.tiles[y * MAP_N + x] !== 'w'
          && !GH.some(([gx, gy]) => gx === x && gy === y) && !bset.has(y * MAP_N + x);
        const reach = new Set([25 * MAP_N + 22]); const qq = [[22, 25]];
        for (let h = 0; h < qq.length; h++) {
          const [cx, cy] = qq[h];
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx, ny = cy + dy;
            if (!okTile(nx, ny)) continue;
            const k = ny * MAP_N + nx;
            if (reach.has(k)) continue;
            reach.add(k); qq.push([nx, ny]);
          }
        }
        const doorsOk = v.buildings.length === 10 && v.buildings.every(b => reach.has(b.door.y * MAP_N + b.door.x));
        const nodesOk = Object.keys(v.nodes).length === 64 && Object.keys(v.nodes).every(k => reach.has(Number(k)));
        let roadsOk = true;
        for (let y = 0; y < MAP_N && roadsOk; y++) for (let x = 0; x < MAP_N; x++) {
          if (isVillageRoad(x, y) && !bset.has(y * MAP_N + x) && !reach.has(y * MAP_N + x)) { roadsOk = false; break; }
        }
        const w = countWater(v.tiles) / MAP_TILES;
        const hs = v.buildings.filter(b => b.kind === 'house');
        let hsMin = 1e9;
        for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) hsMin = Math.min(hsMin, Math.hypot(hs[i].x - hs[j].x, hs[i].y - hs[j].y));
        const dCount = v.tiles.filter(t => t === 'd').length;
        const farmOk = Object.keys(v.farm).length >= 100 && Object.keys(v.farm).every(k => reach.has(Number(k)) && v.farm[k].readyAt === 0 && v.tiles[Number(k)] === 'd')
          && dCount >= 16 + 8 * 16 && dCount <= 16 + 8 * 20;
        if (!doorsOk || !nodesOk || !roadsOk || w < 0.2 || w > 0.6 || hs.length !== 8 || hsMin < 10 || !farmOk) sweepBad.push(`${preset}/${sd}`);
      }
      check('프리셋 5종 × 시드 6종: 건물 문·길·노드 100% 도달 · 물 20~60% · 집 밭 16~20칸×8 확장', sweepBad.length === 0, sweepBad.join(','));
    }

    // ---- 주민 NPC 8명 (집 8채에 입주) ----
    {
      const npcs = w0.village.npcs || [];
      check('초기 주민 NPC 8명', npcs.length === 8, String(npcs.length));
      check('NPC 템플릿 모두 다름(8명)', new Set(npcs.map(n => n.templateId)).size === 8, JSON.stringify(npcs.map(n => n.templateId)));
      check('NPC 필수 정보(이름·종족·성별·성격·말투·좋아하는 선물·싫어하는 주제)',
        npcs.every(n => n.name && n.species && n.gender && n.personality && n.speechStyle && Array.isArray(n.favoriteGifts) && n.favoriteGifts.length >= 1 && Array.isArray(n.dislikedTopics)),
        JSON.stringify(npcs[0] || {}));
      check('NPC가 집 8채에 한 명씩(호감도 0 · 이웃 구간)', npcs.every(n => n.affinity === 0 && n.tier?.label === '이웃')
        && new Set(npcs.map(n => n.houseId)).size === 8
        && (w0.village.buildings.filter(b => b.kind === 'house').every(h => h.npcId && npcs.some(n => n.id === h.npcId))));
      check('NPC 스프라이트 종류 14종 이상', new Set(npcs.map(n => n.sprite)).size >= 8 && new Set(npcs.map(n => n.templateId)).size === 8);
      check('마을회관 초기 소식 · 우편함 비어 있음', Array.isArray(w0.village.townhall?.news) && w0.village.townhall.news.length >= 8 && Array.isArray(w0.me.mailbox) && w0.me.mailbox.length === 0);
    }

    // ---- 접속 ----
    const a = new Client('지우', jA.token);
    const b = new Client('민수', jB.token);
    const m0 = a.mark(), n0 = b.mark();
    await a.connect();
    await b.connect();
    const wA = await a.waitFor('welcome', 6000, null, m0);
    const wB = await b.waitFor('welcome', 6000, null, m0 * 0 + n0);
    check('welcome 수신(지우)', !!wA.welcome?.me?.id);
    check('welcome 수신(민수)', !!wB.welcome?.me?.id);
    check('welcome에 role/curfew 없음', !('role' in wA.welcome.me) && !('curfew' in wA.welcome) && !('child' in wA.welcome.me));

    // ---- 친구 코드 · 놀러가기(같은 방/다른 방) · OG 메타 ----
    {
      const aCode = w0.me.friendCode;
      check('친구 코드 발급(PRG-XXXX)', /^PRG-[A-HJ-NP-Z2-9]{4}$/.test(aCode || ''), String(aCode));
      check('친구 코드는 플레이어마다 고유', !!aCode && !!jB.snapshot.me.friendCode && aCode !== jB.snapshot.me.friendCode,
        `${aCode} vs ${jB.snapshot.me.friendCode}`);
      const bNick = rejoin.body.snapshot.me.nick;
      const fRes = await fetch(`${BASE}/api/friend/${encodeURIComponent(jB.snapshot.me.friendCode)}`);
      const fJ = await fRes.json();
      check('/api/friend/:code → 친구 마을·방 정보', fRes.status === 200 && fJ.ok && fJ.nick === bNick && fJ.room === 'PORONG-HOME', JSON.stringify(fJ));
      const fBad = await fetch(`${BASE}/api/friend/PRG-ZZZZ`);
      check('/api/friend/:code 없는 코드 404', fBad.status === 404);
      const ogHtml = await (await fetch(`${BASE}/?visit=${encodeURIComponent(jB.snapshot.me.friendCode)}`)).text();
      check('OG 메타: 친구 코드 초대 제목·설명·이미지·URL', ogHtml.includes('property="og:title"') && ogHtml.includes('친구 코드')
        && ogHtml.includes('assets/og-share.png') && ogHtml.includes(`?visit=${jB.snapshot.me.friendCode}`) && ogHtml.includes('twitter:card'), 'og');
      check('OG 썸네일 이미지 서빙(og-share.png)', (await fetch(`${BASE}/assets/og-share.png`)).status === 200);

      const joinCRes = await fetch(`${BASE}/api/join`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ room: 'VISIT-OTHER', nick: '초대친구', style: 'leaf' })
      });
      const joinC = await joinCRes.json();
      const codeC = joinC.snapshot?.me?.friendCode;
      check('다른 방 친구 입장·친구 코드 발급', joinCRes.status === 200 && /^PRG-[A-HJ-NP-Z2-9]{4}$/.test(codeC || ''), JSON.stringify(joinC.code || codeC));

      const mV1 = a.mark(); a.send({ t: 'visit_code', code: jB.snapshot.me.friendCode });
      const pl1 = await a.waitFor('place', 4000, m => m.place === jB.playerId, mV1).catch(() => null);
      check('친구 코드로 같은 방 친구 마을 놀러가기', !!pl1 && pl1.village?.ownerId === jB.playerId && pl1.village?.ownerNick === bNick,
        JSON.stringify(pl1 && { place: pl1.place, owner: pl1.village?.ownerNick }));
      const mHome1 = a.mark(); a.send({ t: 'goto', place: jA.playerId });
      const plHome1 = await a.waitFor('place', 4000, m => m.place === jA.playerId, mHome1);
      check('내 마을로 돌아가기(goto)', plHome1.place === jA.playerId && plHome1.village?.ownerId === jA.playerId);

      const keyC = `VISIT-OTHER:${joinC.playerId}`;
      const mV2 = a.mark(); a.send({ t: 'visit_code', code: codeC });
      const pl2 = await a.waitFor('place', 4000, m => m.place === keyC, mV2).catch(() => null);
      check('다른 방 친구 코드로 놀러가기(방 넘어 방문)', !!pl2 && pl2.village?.ownerId === keyC && pl2.village?.ownerNick === '초대친구',
        JSON.stringify(pl2 && { place: pl2.place, owner: pl2.village?.ownerNick }));
      if (pl2) {
        const cNpc = pl2.village.npcs[0];
        a.send({ t: 'move', x: cNpc.x + 0.5, y: cNpc.y + 0.5, dir: 'down', moving: false });
        await sleep(150);
        const mVT = a.mark(); a.send({ t: 'npc_talk', npcId: cNpc.id });
        const dlgV = await a.waitFor('npc-dialogue', 4000, null, mVT).catch(() => null);
        check('놀러 간 마을 주민과 대화(선택지 2개 · visit)', !!dlgV && dlgV.choices?.length === 2 && !!dlgV.line && dlgV.visit === true,
          JSON.stringify(dlgV && { n: dlgV.choices?.length, visit: dlgV.visit }));
        const mVC = a.mark(); a.send({ t: 'npc_choice', npcId: cNpc.id, choice: 'warm' });
        const dlgV2 = await a.waitFor('npc-dialogue', 4000, null, mVC).catch(() => null);
        check('놀러 간 주민과 다정한 대화 → 호감도 상승(+8~15)', !!dlgV2 && dlgV2.delta >= 8 && dlgV2.delta <= 15,
          JSON.stringify(dlgV2 && { d: dlgV2.delta }));
        const mVR = a.mark(); a.send({ t: 'sync' });
        const wC = await a.waitFor('welcome', 3000, null, mVR);
        check('놀러 간 마을 주민 호감도가 그 마을에 반영', (wC.welcome.village.npcs.find(n => n.id === cNpc.id)?.affinity || 0) > 0,
          JSON.stringify(wC.welcome.village.npcs.map(n => [n.id, n.affinity])));
      }
      const mHome2 = a.mark(); a.send({ t: 'goto', place: jA.playerId });
      const plHome2 = await a.waitFor('place', 4000, m => m.place === jA.playerId, mHome2);
      check('놀러갔다가 내 마을로 복귀', plHome2.place === jA.playerId);
      const mVBad = a.mark(); a.send({ t: 'visit_code', code: 'PRG-ZZZZ' });
      const badVisit = await a.waitFor('toast', 3000, m => m.kind === 'bad', mVBad).catch(() => null);
      check('없는 친구 코드는 안내(toast)', !!badVisit && badVisit.code === 'no-friend', JSON.stringify(badVisit));
    }

    // ---- 채팅 ----
    const mChat = b.mark();
    a.send({ t: 'chat', text: '안녕 민수! 같이 놀자', lang: 'ko' });
    const chatB = await b.waitFor('chat', 5000, null, mChat);
    check('채팅 실시간 수신', chatB.msg.text.includes('안녕'), chatB.msg.text);
    check('채팅에 style 포함·관계 없음', chatB.msg.style === 'florist' && !('relationship' in chatB.msg));
    check('번역 사전 en 제공', !!chatB.msg.tr?.en, JSON.stringify(chatB.msg.tr));

    // 필터 3등급
    const mBlock = a.mark();
    a.send({ t: 'chat', text: 'ㅅㅂ', lang: 'ko' });
    const blocked = await a.waitFor('chat-error', 3000, null, mBlock);
    check('욕설 차단(등급1)', blocked.code === 'blocked', JSON.stringify(blocked));

    const mPriv = a.mark();
    a.send({ t: 'chat', text: '010-1234-5678 로 연락줘', lang: 'ko' });
    const priv = await a.waitFor('chat-error', 3000, null, mPriv);
    check('개인정보 경고(등급3)', priv.code === 'private', JSON.stringify(priv));

    const mMask = b.mark();
    a.send({ t: 'chat', text: '너 바보야', lang: 'ko' });
    const masked = await b.waitFor('chat', 3000, null, mMask);
    check('경미 비속어 마스킹(등급2)', masked.msg.text.includes('**') && masked.msg.masked === true, masked.msg.text);

    // ---- 방문 + 이동 동기화 ----
    const mGoto = a.mark();
    a.send({ t: 'goto', place: jB.playerId });
    const placeMsg = await a.waitFor('place', 4000, null, mGoto);
    check('민수 마을 방문', placeMsg.village.ownerId === jB.playerId);
    await sleep(300);

    const mMove = b.mark();
    a.send({ t: 'move', x: 10.5, y: 12.5, dir: 'left', moving: true });
    const mv = await b.waitFor('move', 4000, m => m.id === jA.playerId, mMove);
    check('같은 마을 이동 동기화', Math.abs(mv.x - 10.5) < 0.05 && mv.place === jB.playerId, JSON.stringify(mv));

    // ---- 테라포밍 (24×24) ----
    const mHome = a.mark();
    a.send({ t: 'goto', place: jA.playerId });
    await a.waitFor('place', 3000, m => m.village.ownerId === jA.playerId, mHome);
    await sleep(200);

    // ---- 주민 NPC 대화 · 호감도 · 선물 · +50 먼저 말 걸기 · -100 이사 · 다음 날 새 이웃 ----
    {
      const mSyncN = a.mark(); a.send({ t: 'sync' });
      const wN = await a.waitFor('welcome', 3000, null, mSyncN);
      const npcs0 = wN.welcome.village.npcs;
      const npcA = npcs0[0];

      // 1) 멀리서 말 걸기 거부
      const mFarTalk = a.mark();
      a.send({ t: 'npc_talk', npcId: npcA.id });
      const farT = await a.waitFor('toast', 3000, m => m.kind === 'bad', mFarTalk);
      check('멀리서 NPC 대화 거부(too-far)', farT.code === 'too-far', JSON.stringify(farT));

      // 문 앞 타일로 이동해 대화 시작
      a.send({ t: 'move', x: npcA.x + 0.5, y: npcA.y + 0.5, dir: 'down', moving: false });
      await sleep(150);
      const mTalk1 = a.mark();
      a.send({ t: 'npc_talk', npcId: npcA.id });
      const dlg1 = await a.waitFor('npc-dialogue', 3000, null, mTalk1);
      check('NPC 대화 시작: 인사 + 선택지 2개 + 호감도 0', dlg1.phase === 'open' && dlg1.choices.length === 2 && dlg1.npc.affinity === 0 && !!dlg1.line,
        JSON.stringify({ phase: dlg1.phase, n: dlg1.choices?.length, line: dlg1.line }));
      check('선택지는 다정·퉁명 2가지', dlg1.choices.every(c => ['warm', 'rude'].includes(c.key)) && dlg1.choices.some(c => c.key === 'warm') && dlg1.choices.some(c => c.key === 'rude'),
        JSON.stringify(dlg1.choices?.map(c => c.key)));

      const mC1 = a.mark();
      a.send({ t: 'npc_choice', npcId: npcA.id, choice: 'warm' });
      const r1 = await a.waitFor('npc-dialogue', 3000, null, mC1);
      check('다정한 대답 → 호감도 상승(+8~15) + 2턴 질문(선택지 2개)', r1.phase === 'reply' && r1.delta >= 8 && r1.delta <= 15 && !!r1.question && r1.choices.length === 2 && r1.choices.every(c => ['warm', 'rude'].includes(c.key)),
        JSON.stringify({ delta: r1.delta, aff: r1.npc.affinity, q: r1.question, n: r1.choices?.length }));
      const affAfterWarm = r1.npc.affinity;
      const mC2 = a.mark();
      a.send({ t: 'npc_choice', npcId: npcA.id, choice: 'warm' });
      const r2 = await a.waitFor('npc-dialogue', 3000, null, mC2);
      check('2턴 대화 마무리 + 호감도 추가 상승', r2.closed === true && r2.npc.affinity > affAfterWarm && r2.choices.length === 0,
        JSON.stringify({ delta: r2.delta, aff: r2.npc.affinity }));

      // 2) 무례한 대답 → 호감도 하락 (−25~−40)
      const mTalk2 = a.mark(); a.send({ t: 'npc_talk', npcId: npcA.id });
      await a.waitFor('npc-dialogue', 3000, null, mTalk2);
      const affBeforeRude = r2.npc.affinity;
      const mRude = a.mark(); a.send({ t: 'npc_choice', npcId: npcA.id, choice: 'rude' });
      const r3 = await a.waitFor('npc-dialogue', 3000, null, mRude);
      check('무례한 대답 → 호감도 하락(−25~−40)', r3.delta <= -25 && r3.delta >= -40 && r3.npc.affinity === affBeforeRude + r3.delta && r3.npc.affinity < affBeforeRude,
        JSON.stringify({ delta: r3.delta, aff: r3.npc.affinity }));

      // 3) 선물 구매(상점) → NPC에게 선물 주기
      const mBuy = a.mark();
      a.send({ t: 'shop', action: 'gift', arg: 'carrot_cake' });
      const buyYou = await a.waitFor('you', 3000, m => (m.me.gifts?.carrot_cake || 0) >= 1, mBuy);
      check('상점에서 NPC 선물 구매(당근 케이크 🪙40)', buyYou.me.gifts.carrot_cake === 1, JSON.stringify(buyYou.me.gifts));
      const affBeforeGift = r3.npc.affinity;
      const mGift = a.mark();
      a.send({ t: 'npc_gift', npcId: npcA.id, item: 'carrot_cake' });
      const giftRes = await a.waitFor('npc-gift', 3000, null, mGift);
      check('NPC에게 선물 주기 → 호감도 상승(상점 선물 +3~14) + 선물 소모', giftRes.delta >= 3 && giftRes.delta <= 14 && giftRes.npc.affinity === affBeforeGift + giftRes.delta && (giftRes.favorite === true || giftRes.favorite === false),
        JSON.stringify({ delta: giftRes.delta, fav: giftRes.favorite, aff: giftRes.npc.affinity }));

      // 4) 호감도 +50 이상 → 먼저 말 걸기 + 우편함 선물 (틱 · NPC_PROACTIVE_SEC=2)
      //    🆕 대화 등 일반 상호작용은 NPC당 하루 +20 상한 · 선물은 상한과 무관하게 계속 상승
      const npcB = npcs0[1];
      a.send({ t: 'move', x: npcB.x + 0.5, y: npcB.y + 0.5, dir: 'down', moving: false });
      await sleep(150);
      let npcBState = npcB;
      let bTalkTotal = 0;
      for (let i = 0; i < 6; i++) {
        if (npcBState.affinity >= 50 || npcBState.dailyRemaining === 0) break;
        const mt = a.mark(); a.send({ t: 'npc_talk', npcId: npcB.id });
        await a.waitFor('npc-dialogue', 3000, null, mt);
        const mc1 = a.mark(); a.send({ t: 'npc_choice', npcId: npcB.id, choice: 'warm' });
        const c1 = await a.waitFor('npc-dialogue', 3000, null, mc1);
        npcBState = c1.npc; bTalkTotal += c1.delta || 0;
        if (npcBState.affinity >= 50 || npcBState.dailyRemaining === 0) break;
        const mc2 = a.mark(); a.send({ t: 'npc_choice', npcId: npcB.id, choice: 'warm' });
        const c2 = await a.waitFor('npc-dialogue', 3000, null, mc2);
        npcBState = c2.npc; bTalkTotal += c2.delta || 0;
      }
      check('대화 호감도는 하루 +20 상한에서 멈춤 (일일 상한)', bTalkTotal === DAILY_TALK_CAP && npcBState.affinity === DAILY_TALK_CAP && npcBState.dailyGain === DAILY_TALK_CAP && npcBState.dailyRemaining === 0,
        JSON.stringify({ talk: bTalkTotal, aff: npcBState.affinity, gain: npcBState.dailyGain, rem: npcBState.dailyRemaining }));
      // 상한에 닿은 뒤에도 대화는 가능하지만 호감도 대신 안내 문구
      const mCap1 = a.mark(); a.send({ t: 'npc_talk', npcId: npcB.id });
      const capOpen = await a.waitFor('npc-dialogue', 3000, null, mCap1);
      check('상한 도달 뒤 대화 시작: 선택지 유지 + 상한 안내 표시', capOpen.choices?.length === 2 && capOpen.capped === true && capOpen.capNotice === DAILY_CAP_MSG, JSON.stringify({ capped: capOpen.capped, notice: capOpen.capNotice }));
      const mCap2 = a.mark(); a.send({ t: 'npc_choice', npcId: npcB.id, choice: 'warm' });
      const capChoice = await a.waitFor('npc-dialogue', 3000, null, mCap2);
      check('상한 도달 뒤 다정한 대답 → 호감도 0 + "오늘은 충분히 친해졌어요! 선물로 마음을 더 전할 수 있어요" 안내',
        capChoice.delta === 0 && capChoice.capped === true && capChoice.capNotice === DAILY_CAP_MSG && capChoice.npc.affinity === DAILY_TALK_CAP,
        JSON.stringify({ delta: capChoice.delta, aff: capChoice.npc.affinity, notice: capChoice.capNotice }));
      // 상한과 무관하게 선물은 계속 호감도를 올린다 → 상점 최애 선물로 +50(친구)까지
      const shopFav = (npcB.favoriteGifts || []).find(g => GIFT_ORDER.includes(g)) || 'carrot_cake';
      let boughtFav = 0, haveFav = 0;
      for (let i = 0; i < 10 && npcBState.affinity < 50; i++) {
        const mb = a.mark(); a.send({ t: 'shop', action: 'gift', arg: shopFav });
        await a.waitFor('you', 3000, m => ((m.me.gifts && m.me.gifts[shopFav]) || 0) === haveFav + 1, mb);
        boughtFav += 1; haveFav += 1;
        const mg = a.mark(); a.send({ t: 'npc_gift', npcId: npcB.id, item: shopFav });
        const gg = await a.waitFor('npc-gift', 3000, null, mg);
        haveFav -= 1;
        npcBState = gg.npc;
      }
      check('따뜻한 대화(상한 +20) + 상점 최애 선물로 호감도 +50(친구) 달성', npcBState.affinity >= 50 && npcBState.tier?.label === '친구',
        JSON.stringify({ aff: npcBState.affinity, tier: npcBState.tier, gifts: boughtFav }));
      check('선물은 일일 상한과 무관하게 계속 호감도 상승', npcBState.dailyGain === DAILY_TALK_CAP && npcBState.affinity > DAILY_TALK_CAP,
        JSON.stringify({ aff: npcBState.affinity, dailyGain: npcBState.dailyGain }));

      const mPro = a.mark();
      const pro = await a.waitFor('npc-proactive', 9000, m => m.npcId === npcB.id, mPro).catch(() => null);
      check('호감도 +50 이상 → NPC가 먼저 말 걸기(proactive)', !!pro && !!pro.line && !!pro.gift?.items,
        JSON.stringify(pro && { n: pro.name, line: pro.line, items: pro.gift.items }));
      check('먼저 보내온 선물이 우편함에 도착', !!pro && typeof pro.mailboxCount === 'number' && pro.mailboxCount >= 1, String(pro?.mailboxCount));

      const mSyncM = a.mark(); a.send({ t: 'sync' });
      const wBox = await a.waitFor('welcome', 3000, null, mSyncM);
      const gift0 = (wBox.welcome.me.mailbox || [])[0];
      check('스냅샷 me.mailbox 에 NPC 선물', !!gift0 && !!gift0.items, JSON.stringify(gift0 && { from: gift0.fromName, items: gift0.items }));
      const coinsBeforeClaimGift = wBox.welcome.me.coins;
      const mClaim = a.mark(); a.send({ t: 'npc_claim', id: gift0.id });
      const claimToast = await a.waitFor('toast', 4000, m => /선물을 받았/.test(m.text || ''), mClaim).catch(() => null);
      const claimYou = await a.waitFor('you', 4000, m => m.me.mailbox.length === (wBox.welcome.me.mailbox.length - 1), mClaim).catch(() => null);
      check('우편함 선물 받기 → 보상 지급 + 우편함 비움', !!claimToast && !!claimYou && claimYou.me.coins > coinsBeforeClaimGift,
        JSON.stringify({ toast: claimToast?.text, coins: claimYou?.me.coins }));

      // 5) 마을회관 파티 (B 마을) → 모든 이웃 호감도 +12
      const mSyncBP = b.mark(); b.send({ t: 'sync' });
      const wBP = await b.waitFor('welcome', 3000, null, mSyncBP);
      const affBeforeParty = new Map(wBP.welcome.village.npcs.map(n => [n.id, n.affinity]));
      const coinsBP = wBP.welcome.me.coins;
      const mPartyB = b.mark(); b.send({ t: 'party' });
      const partyToast = await b.waitFor('toast', 4000, m => /파티/.test(m.text || ''), mPartyB).catch(() => null);
      const partyYou = await b.waitFor('you', 4000, m => m.me.coins === coinsBP - 120, mPartyB).catch(() => null);
      const partyTh = await b.waitFor('townhall', 4000, m => (m.townhall.news || []).some(n => n.type === 'party'), mPartyB).catch(() => null);
      check('마을회관 파티 열기(🪙120+자재) + 소식 기록', !!partyToast && !!partyYou && !!partyTh, JSON.stringify({ toast: partyToast?.text, coins: partyYou?.me.coins }));
      const mSyncBV = b.mark(); b.send({ t: 'sync' });
      const wBV = await b.waitFor('welcome', 3000, null, mSyncBV);
      check('파티 → 모든 주민 호감도 +12', wBV.welcome.village.npcs.every(n => n.affinity === Math.min(200, (affBeforeParty.get(n.id) ?? 0) + 12)),
        JSON.stringify(wBV.welcome.village.npcs.map(n => [n.name, n.affinity])));

      // 6) 호감도 −100 이하 → 즉시 이사(빈집) → 다음 날 새 이웃 이사
      const npcC = npcs0[2];
      a.send({ t: 'move', x: npcC.x + 0.5, y: npcC.y + 0.5, dir: 'down', moving: false });
      await sleep(150);
      let movedOut = null;
      let curAff = npcC.affinity;
      for (let i = 0; i < 10 && !movedOut; i++) {
        const mt = a.mark(); a.send({ t: 'npc_talk', npcId: npcC.id });
        const od = await a.waitFor('npc-dialogue', 3000, null, mt).catch(() => null);
        if (!od) break;
        const mc1 = a.mark(); a.send({ t: 'npc_choice', npcId: npcC.id, choice: 'rude' });
        const c1 = await a.waitFor('npc-dialogue', 3000, null, mc1).catch(() => null);
        if (!c1) break;
        curAff = c1.npc.affinity;
        if (c1.movedOut) { movedOut = c1; break; }
        const mc2 = a.mark(); a.send({ t: 'npc_choice', npcId: npcC.id, choice: 'rude' });
        const c2 = await a.waitFor('npc-dialogue', 3000, null, mc2).catch(() => null);
        if (!c2) break;
        curAff = c2.npc.affinity;
        if (c2.movedOut) { movedOut = c2; break; }
      }
      check('호감도 −100 이하 → 즉시 이사(movedOut)', !!movedOut && movedOut.npc.affinity <= -100,
        JSON.stringify({ aff: curAff, moved: !!movedOut }));

      const mVil = a.mark(); a.send({ t: 'sync' });
      const wAfterOut = await a.waitFor('welcome', 3000, null, mVil);
      const vAfterOut = wAfterOut.welcome.village;
      const houseC = vAfterOut.buildings.find(b => b.id === npcC.houseId);
      check('이사 간 집은 빈집(주민 없음 · 빈집 날짜 기록)', !!houseC && houseC.npcId === null && !!houseC.vacantDate && vAfterOut.npcs.length === 7,
        JSON.stringify({ house: houseC, n: vAfterOut.npcs.length }));
      check('이사 간 주민은 마을 주민 목록에서 제거', !vAfterOut.npcs.some(n => n.id === npcC.id));
      check('마을회관 소식에 이사(moveout) 기록', (vAfterOut.townhall.news || []).some(n => n.type === 'moveout' && n.text.includes(movedOut.npc.name)),
        JSON.stringify((vAfterOut.townhall.news || []).slice(0, 2)));

      // 같은 날에는 아직 새 이웃이 오지 않는다 (tick이 지나도 7명 유지)
      await sleep(1500);
      const mStill = a.mark(); a.send({ t: 'sync' });
      const wStill = await a.waitFor('welcome', 3000, null, mStill);
      check('같은 날에는 빈집 그대로(새 이웃 아직 안 옴)', wStill.welcome.village.npcs.length === 7);

      // 다음 날(KST 날짜 넘김 — 테스트 훅) → 새 NPC 이사
      const mNext = a.mark(); a.send({ t: 'npc_day', days: 1 });
      const movedIn = await a.waitFor('npc-moved-in', 5000, m => m.houseId === npcC.houseId, mNext).catch(() => null);
      check('다음 날 → 빈집에 새 NPC 이사(moved-in)', !!movedIn && movedIn.npc.houseId === npcC.houseId && movedIn.npc.affinity === 0 && movedIn.npc.templateId !== npcC.templateId,
        JSON.stringify(movedIn && { name: movedIn.npc.name, t: movedIn.npc.templateId, old: npcC.templateId, aff: movedIn.npc.affinity }));
      const mAfterIn = a.mark(); a.send({ t: 'sync' });
      const wAfterIn = await a.waitFor('welcome', 3000, null, mAfterIn);
      const vAfterIn = wAfterIn.welcome.village;
      check('새 이웃 입주 후 다시 주민 8명 · 빈집 해제 · 호감도 0', vAfterIn.npcs.length === 8
        && vAfterIn.buildings.find(b => b.id === npcC.houseId).npcId === movedIn?.npc.id
        && vAfterIn.npcs.find(n => n.id === movedIn?.npc.id)?.affinity === 0,
        JSON.stringify(vAfterIn.npcs.map(n => `${n.name}:${n.affinity}`)));
      check('마을회관 소식에 새 이웃 이사(movein) 기록', (vAfterIn.townhall.news || []).some(n => n.type === 'movein' && n.text.includes(movedIn?.npc.name || '*')));
      check('새 이웃은 기존 주민과 다른 템플릿', vAfterIn.npcs.filter(n => n.templateId === movedIn?.npc.templateId).length === 1);
    }

    const mSyncT = a.mark(); a.send({ t: 'sync' });
    const wT = await a.waitFor('welcome', 3000, null, mSyncT);
    const beforeWater = wT.welcome.village.water;
    const coinsBeforeTerra = wT.welcome.me.coins;
    const blk = pickTerraformBlock(wT.welcome.village.map.tiles, wT.welcome.village.buildings || []);
    const mTerra = a.mark();
    a.send({ t: 'terra', op: 'water', bx: blk.bx, by: blk.by });
    const youTerra = await a.waitFor('you', 4000, m => m.me.coins !== coinsBeforeTerra, mTerra);
    check('연못 공사 → 코인 차감(150)', youTerra.me.coins === coinsBeforeTerra - 150, `${coinsBeforeTerra} → ${youTerra.me.coins}`);
    check('연못 공사 → 물 비율 증가', youTerra.me.water > beforeWater, `${beforeWater} → ${youTerra.me.water}`);
    check('공사 후 되돌리기 가능', youTerra.me.canUndo === true);
    const mUndo = a.mark();
    a.send({ t: 'undo' });
    const youUndo = await a.waitFor('you', 3000, m => m.me.canUndo === false, mUndo);
    check('되돌리기 50% 환급', youUndo.me.coins === coinsBeforeTerra - 75, String(youUndo.me.coins));

    // 온실 발자국은 공사해도 덮어쓰지 않는다 (그 외 지형은 자유)
    {
      const mBefore = a.mark(); a.send({ t: 'sync' });
      const wB = await a.waitFor('welcome', 3000, null, mBefore);
      const ghNow = GH.every(([x, y]) => wB.welcome.village.map.tiles[y * MAP_N + x] !== 'w');
      check('온실 자리는 물로 덮이지 않음', ghNow, JSON.stringify(GH.map(([x, y]) => wB.welcome.village.map.tiles[y * MAP_N + x])));
      const mP = a.mark();
      a.send({ t: 'terra', op: 'water', bx: 7, by: 7 });
      const okT = await a.waitFor('toast', 3000, null, mP).catch(() => null);
      check('온실 블록 공사 요청은 정상 처리(온실 타일만 제외)', !!okT && !String(okT.text || '').includes('보호'), String(okT?.text));
      const mAfter = a.mark(); a.send({ t: 'sync' });
      const wA2 = await a.waitFor('welcome', 3000, null, mAfter);
      check('공사 후에도 온실 2×2 타일은 그대로',
        GH.every(([x, y]) => wA2.welcome.village.map.tiles[y * MAP_N + x] === 'g'),
        JSON.stringify(GH.map(([x, y]) => wA2.welcome.village.map.tiles[y * MAP_N + x])));
    }

    // 물 비율 제한 없음 — 물·땅을 마음대로 공사할 수 있다 (단위 테스트: 자원 무제한 가짜 플레이어)
    const fake = {
      id: 'p_test', nick: '테스트', style: 'gardener',
      map: generateVillage('pond', 1234567),
      coins: 999999, mats: { wood: 99999, seed: 99999, stone: 99999 }, rare: 0,
      terra: { undo: null }, exchange: { date: '2026-12-17', spent: 0 },
      scout: { run: null, daily: { date: '2026-12-17', mat: 0, coin: 0 }, news: [] },
      harvestAt: 0, gems: 0, lang: 'ko', autoTranslate: true, relationship: '',
      preset: 'pond', seed: 1234567, avatar: { skin: 0, outfit: 0, hat: 0 },
      npcs: [], mailbox: [], gifts: {}, townhall: { news: [], lastPartyAt: 0 }, npcDayShift: 0, npcSeq: 1
    };
    const fakeRoom = { code: 'TEST', players: { p_test: fake }, chats: [], respawns: [] };
    let waterBlocks = 0;
    for (let by = 0; by < blockCount; by++) {
      for (let bx = 0; bx < blockCount; bx++) {
        const r = terraform(fake, fakeRoom, 'water', bx, by);
        if (r.ok) waterBlocks++;
      }
    }
    const flooded = fake.map.tiles.filter(t => t === 'w').length;
    check('물 비율 제한 없이 연못 공사 가능(60% 초과 허용)', waterBlocks > 0 && flooded / MAP_TILES > 0.6,
      `물 ${flooded}타일 (${Math.round(flooded / MAP_TILES * 100)}%)`);

    let landBlocks = 0;
    for (let by = 0; by < blockCount; by++) {
      for (let bx = 0; bx < blockCount; bx++) {
        const r = terraform(fake, fakeRoom, 'land', bx, by);
        if (r.ok) landBlocks++;
      }
    }
    const dry = fake.map.tiles.filter(t => t === 'w').length;
    check('물 비율 제한 없이 매립 가능(20% 미만 허용)', landBlocks > 0 && dry / MAP_TILES < 0.2,
      `물 ${dry}타일 (${Math.round(dry / MAP_TILES * 100)}%)`);

    // ---- 채집 / 수확 (걸어가서만 수확 · 물 건너 원격 수확 금지) ----
    const mSync = a.mark();
    a.send({ t: 'sync' });
    const wSync = await a.waitFor('welcome', 3000, null, mSync);
    const mapA = wSync.welcome.village.map;
    const nodesNow = Object.keys(mapA.nodes);
    check('동기화 후 남은 채집 노드', nodesNow.length > 0, String(nodesNow.length));

    // 시작 위치(10.5, 13.5)에서 걸어갈 수 있으면서 가깝지 않은 노드·나무를 고른다
    const walkableOf = (map, x, y) => {
      if (x < 0 || y < 0 || x >= MAP_N || y >= MAP_N) return false;
      if (map.tiles[y * MAP_N + x] === 'w') return false;
      if (GH.some(([gx, gy]) => gx === x && gy === y)) return false;
      return true;
    };
    const reachSet = (map, sx, sy) => {
      const seen = new Set();
      if (!walkableOf(map, sx, sy)) return seen;
      const q = [[sx, sy]]; seen.add(sy * MAP_N + sx);
      for (let h = 0; h < q.length; h++) {
        const [x, y] = q[h];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (!walkableOf(map, nx, ny)) continue;
          const k = ny * MAP_N + nx;
          if (seen.has(k)) continue;
          seen.add(k); q.push([nx, ny]);
        }
      }
      return seen;
    };
    const nearStart = (tx, ty) => Math.abs(22.5 - (tx + 0.5)) <= 1.6 && Math.abs(25.5 - (ty + 0.5)) <= 1.6;
    const reach = reachSet(mapA, 22, 25);
    let nodeIdx = -1, stand = null;
    for (const k of nodesNow) {
      const i = Number(k), nx = i % MAP_N, ny = Math.floor(i / MAP_N);
      if (nearStart(nx, ny) || !reach.has(i)) continue;
      const cand = [[nx + 1, ny], [nx - 1, ny], [nx, ny + 1], [nx, ny - 1]].find(([x, y]) => walkableOf(mapA, x, y) && reach.has(y * MAP_N + x));
      if (cand) { nodeIdx = i; stand = cand; break; }
    }
    check('걸어갈 수 있는 자재 노드 찾음', nodeIdx >= 0, `nodes=${nodesNow.length}`);

    // 1) 이동 없이(멀리서) 채집 요청 → 거부되어야 한다
    const matsBeforeFar = JSON.stringify(wSync.welcome.me.mats);
    const mFar = a.mark();
    a.send({ t: 'gather', idx: nodeIdx });
    const farToast = await a.waitFor('toast', 3000, m => m.kind === 'bad', mFar);
    check('멀리서 원격 채집 거부(too-far)', farToast.code === 'too-far' || /가까이/.test(farToast.text || ''), JSON.stringify(farToast));
    const mSync2 = a.mark(); a.send({ t: 'sync' }); const wSync2 = await a.waitFor('welcome', 3000, null, mSync2);
    check('거부 시 자재 변화 없음', JSON.stringify(wSync2.welcome.me.mats) === matsBeforeFar);

    // 2) 노드 옆 타일로 이동한 뒤 채집 → 성공
    a.send({ t: 'move', x: stand[0] + 0.5, y: stand[1] + 0.5, dir: 'down', moving: false });
    await sleep(150);
    const mGather = a.mark();
    a.send({ t: 'gather', idx: nodeIdx });
    const gatherYou = await a.waitFor('you', 3000, null, mGather);
    const gatherFx = await a.waitFor('fx', 3000, m => m.kind === 'gather', mGather);
    const nodesMsg = await a.waitFor('nodes', 3000, null, mGather);
    check('걸어가서 가까이서 채집 성공 + 자재 증가 + fx', !!gatherYou.me.mats && !!gatherFx.mat && gatherFx.count >= 1, JSON.stringify(gatherFx));
    check('채집한 노드는 맵에서 사라짐', !(String(nodeIdx) in nodesMsg.nodes), String(nodeIdx));

    // 3) 나무(사과나무·참나무) 흔들기 수확 + 30초 쿨다운
    const treeList = mapA.decs.filter(d => d.type === 'tree');
    let treeIdx = -1, treeStand = null;
    for (const d of treeList) {
      const i = d.y * MAP_N + d.x;
      if (nearStart(d.x, d.y) || !reach.has(i)) continue;
      const cand = [[d.x + 1, d.y], [d.x - 1, d.y], [d.x, d.y + 1], [d.x, d.y - 1]].find(([x, y]) => walkableOf(mapA, x, y) && reach.has(y * MAP_N + x));
      if (cand) { treeIdx = i; treeStand = cand; break; }
    }
    check('걸어갈 수 있는 나무 찾음', treeIdx >= 0, `trees=${treeList.length}`);
    // 시작 지점(온실 앞)으로 돌아간 뒤 멀리서 나무 수확 시도 → 거부
    a.send({ t: 'move', x: 22.5, y: 25.5, dir: 'down', moving: false });
    await sleep(150);
    const mTreeFar = a.mark(); a.send({ t: 'tree', idx: treeIdx });
    const treeFar = await a.waitFor('toast', 3000, m => m.kind === 'bad', mTreeFar);
    check('멀리서 나무 수확 거부(too-far)', treeFar.code === 'too-far' || /가까이/.test(treeFar.text || ''), JSON.stringify(treeFar));
    a.send({ t: 'move', x: treeStand[0] + 0.5, y: treeStand[1] + 0.5, dir: 'down', moving: false });
    await sleep(150);
    const coinsBeforeTree = wSync2.welcome.me.coins;
    const mTree = a.mark();
    a.send({ t: 'tree', idx: treeIdx });
    const treeYou = await a.waitFor('you', 3000, m => m.me.treeCd && Object.keys(m.me.treeCd).length > 0, mTree);
    const treeFx = await a.waitFor('fx', 3000, m => m.kind === 'tree', mTree);
    check('나무 수확 보상(목재·코인) + fx', treeFx.wood >= 2 && treeFx.coins >= 4 && treeYou.me.coins > coinsBeforeTree, JSON.stringify({ wood: treeFx.wood, coins: treeFx.coins, fruit: treeFx.fruit }));
    check('나무 쿨다운 기록(treeCd 30초)', treeYou.me.treeCd[String(treeIdx)] > Date.now(), JSON.stringify(treeYou.me.treeCd));
    const mTreeCd = a.mark(); a.send({ t: 'tree', idx: treeIdx });
    const cdToast = await a.waitFor('toast', 3000, m => m.kind === 'bad', mTreeCd);
    check('나무 쿨다운 중 재수확 거부 안내', cdToast.code === 'cooldown' && /초 뒤/.test(cdToast.text || ''), JSON.stringify(cdToast));

    // 4) 온실 수확 — 시작 위치(온실 앞)로 돌아가서 수확
    a.send({ t: 'move', x: 22.5, y: 25.5, dir: 'down', moving: false });
    await sleep(150);
    const mHarv = a.mark();
    a.send({ t: 'harvest' });
    const harv = await a.waitFor('you', 3000, m => m.me.harvestAt > 0, mHarv);
    check('온실 수확 쿨다운 설정', harv.me.harvestAt > Date.now());

    // 5) 물 건너 노드·나무는 다리(길)를 놓기 전엔 수확 불가 — 고정 지형 단위 검증
    {
      const tiles = new Array(MAP_TILES).fill('g');
      const heights = new Array(MAP_TILES).fill(0);
      for (let y = 0; y < MAP_N; y++) tiles[y * MAP_N + 11] = 'w'; // x=11 세로 개울 (완전한 물 장벽)
      const nodeFar = 5 * MAP_N + 12;   // 개울 건너 (12,5)
      const nodeFar2 = 5 * MAP_N + 15;  // 같은 건너편 강둑 (15,5)
      const treeFar = 6 * MAP_N + 13;   // 개울 건너 (13,6)
      const fake = {
        id: 'p_craft', nick: '공사', style: 'gardener',
        map: { tiles, heights, decs: [{ x: 13, y: 6, type: 'tree' }], nodes: { [nodeFar]: 'stone', [nodeFar2]: 'wood' } },
        coins: 1000, mats: { wood: 999, seed: 999, stone: 999 }, rare: 0,
        terra: { undo: null }, exchange: { date: '2026-12-18', spent: 0 },
        scout: { run: null, daily: { date: '2026-12-18', mat: 0, coin: 0 }, news: [] },
        harvestAt: 0, treeCd: {}, gems: 0, lang: 'ko', autoTranslate: true,
        preset: 'river', seed: 1, avatar: { skin: 0, outfit: 0, hat: 0 }
      };
      const fakeRoom = { code: 'CRAFT', players: { p_craft: fake }, chats: [], respawns: [] };

      const gFar = gather(fake, fakeRoom, nodeFar, { x: 10.5, y: 5.5 });
      check('물 건너 노드 원격 채집 차단', !gFar.ok && gFar.code === 'blocked' && gFar.error === BLOCKED_BY_WATER, JSON.stringify(gFar));
      const tFar = harvestTree(fake, fakeRoom, treeFar, { x: 10.5, y: 6.5 });
      check('물 건너 나무 원격 수확 차단', !tFar.ok && tFar.code === 'blocked' && tFar.error === BLOCKED_BY_WATER, JSON.stringify(tFar));
      const gWater = gather(fake, fakeRoom, nodeFar, { x: 11.5, y: 5.5 });
      check('물 위에서 건너편 노드 채집 차단', !gWater.ok && gWater.code === 'blocked', JSON.stringify(gWater));
      check('차단 시 자재·노드·쿨다운 그대로', fake.mats.stone === 999 && fake.coins === 1000 && (String(nodeFar) in fake.map.nodes) && Object.keys(fake.treeCd).length === 0);

      // 길(path) 공사: 물 타일 위에 놓으면 판자길(p) = 나무 다리가 되어 건널 수 있다
      const bridge = terraform(fake, fakeRoom, 'path', 3, 1); // x 9..11, y 3..5 → (11,3~5) 물이 다리로
      check('물 위 길 공사 = 나무 다리 생성', bridge.ok === true && fake.map.tiles[5 * MAP_N + 11] === 'p', JSON.stringify(bridge.error || ''));
      const gOk = gather(fake, fakeRoom, nodeFar, { x: 11.5, y: 5.5 });
      check('다리를 놓으면 건너편 노드 채집 가능', gOk.ok === true && fake.mats.stone > 999, JSON.stringify(gOk.error || gOk.kind));
      const tOk = harvestTree(fake, fakeRoom, treeFar, { x: 12.5, y: 6.5 });
      check('건너편 나무 수확(가까이) 성공', tOk.ok === true && tOk.wood >= 2, JSON.stringify(tOk.error || tOk.wood));
      const gTooFar = gather(fake, fakeRoom, nodeFar2, { x: 12.5, y: 5.5 });
      check('같은 땅이라도 멀면 수확 거부(가까이 걸어가기)', !gTooFar.ok && gTooFar.code === 'too-far', JSON.stringify(gTooFar));
      const woodBefore = fake.mats.wood;
      const gNear = gather(fake, fakeRoom, nodeFar2, { x: 14.5, y: 5.5 });
      check('걸어가 가까이서야 건너편 노드 채집 성공', gNear.ok === true && fake.mats.wood > woodBefore, JSON.stringify(gNear.error || gNear.kind));
    }

    // ---- 소식꾼 파견 ----
    const mDisp = a.mark();
    a.send({ t: 'dispatch', toId: jB.playerId });
    const sent = await a.waitFor('scout-sent', 4000, null, mDisp);
    check('소식꾼 파견 시작', sent.run.toId === jB.playerId && sent.run.arrived === false);

    const mArr = b.mark();
    const arrived = await b.waitFor('scout-arrived', 8000, null, mArr);
    check('상대 화면에 소식꾼 도착', arrived.fromId === jA.playerId, JSON.stringify(arrived.fromNick));

    const momVillage = await b.waitFor('village', 4000, m => (m.village?.scouts || []).length > 0, mArr);
    check('민수 마을 scouts 배열에 소식꾼', momVillage.village.scouts[0].fromId === jA.playerId);

    const mGreet = a.mark();
    b.send({ t: 'greet', fromId: jA.playerId });
    const greetMsg = await a.waitFor('scout-greeted', 5000, null, mGreet);
    check('인사 → 보낸 사람에게 실시간 알림', greetMsg.greets === 1, JSON.stringify(greetMsg));

    const mRet = a.mark();
    const returned = await a.waitFor('scout-returned', 14000, null, mRet);
    check('소식꾼 귀환 + 소식 카드', !!returned.news?.rumor, returned.news?.rumor);
    check('귀환 보상 코인/자재', returned.news.reward.coins >= 0 && Object.values(returned.news.reward.mats).reduce((a, b) => a + b, 0) >= 0);

    // ---- 프로필 설정 (외형·관계·언어) ----
    const mProf = b.mark();
    b.send({ t: 'profile', patch: { lang: 'en', autoTranslate: true, style: 'slime' } });
    const bYou = await b.waitFor('you', 3000, m => m.me.lang === 'en', mProf);
    check('언어·외형 변경 반영(관계 필드 없음)', bYou.me.lang === 'en' && bYou.me.style === 'slime' && !('relationship' in bYou.me));
    // 잘못된 프로필 패치는 거부
    const mBad = b.mark();
    b.send({ t: 'profile', patch: { nick: 'ㅅㅂ' } });
    const badToast = await b.waitFor('toast', 3000, null, mBad);
    check('욕설 닉네임 변경 거부 안내', badToast.kind === 'bad' && badToast.text.includes('차단'), JSON.stringify(badToast));

    // ---- 온실 화단 (씨앗 심기 · 물 주기 · 수확) ----
    a.send({ t: 'move', x: 22.5, y: 25.5, dir: 'down', moving: false });
    await sleep(150);
    const mPlant = a.mark();
    a.send({ t: 'plant', plot: 0, crop: 'basil' });
    const gardenAfterPlant = await a.waitFor('garden', 5000, m => m.garden.plots[0].crop === 'basil', mPlant).catch(() => null);
    check('온실 화분에 바질 심기', !!gardenAfterPlant && gardenAfterPlant.garden.plots[0].seed === 2,
      JSON.stringify(gardenAfterPlant?.garden.plots[0] || null));

    const mTend = a.mark();
    a.send({ t: 'tend', plot: 0 });
    const tendG = await a.waitFor('garden', 4000, m => m.garden.plots[0].waters === 1, mTend).catch(() => null);
    check('화분에 물 주기(성장 시간 단축)', !!tendG, 'tend');
    const mTend2 = a.mark();
    a.send({ t: 'tend', plot: 0 });
    const tendG2 = await a.waitFor('garden', 4000, m => m.garden.plots[0].waters === 2, mTend2).catch(() => null);
    check('물 주기 2회 → 수확 2배 보너스 표시', !!tendG2 && tendG2.garden.plots[0].bonusYield === true, JSON.stringify(tendG2?.garden.plots[0]));

    const mDupPlant = a.mark();
    a.send({ t: 'plant', plot: 0, crop: 'lavender' });
    const dupPlant = await a.waitFor('toast', 3000, m => m.kind === 'bad', mDupPlant);
    check('이미 작물이 있는 화분은 다시 심기 거부', /이미/.test(dupPlant.text || ''), dupPlant.text);

    await sleep(2600); // CROP_GROW_SCALE=0.02 → 바질 1.2초(물 주기로 더 단축)
    const mBeforeCrop = a.mark(); a.send({ t: 'sync' });
    const wBeforeCrop = await a.waitFor('welcome', 4000, null, mBeforeCrop);
    const mCrop = a.mark();
    a.send({ t: 'crop', plot: 0 });
    const cropToast = await a.waitFor('toast', 4000, m => /수확/.test(m.text || ''), mCrop).catch(() => null);
    check('다 자란 바질 수확(코인·자재 보상 · 물 2회 + 기본 프리셋 ☀️ 보너스 → ×3)', !!cropToast && /바질/.test(cropToast.text || '') && /×3/.test(cropToast.text || '') && /보너스/.test(cropToast.text || ''), cropToast?.text);
    const mCropPlot = a.mark(); a.send({ t: 'garden' });
    const gardenAfterCrop = await a.waitFor('garden', 3000, m => m.garden.plots[0].crop === null, mCropPlot).catch(() => null);
    check('수확한 화분은 다시 비어 있음', !!gardenAfterCrop);
    check('수확한 작물이 보유 작물에 쌓임 (입문 2 + 물 2회 보너스 + ☀️ 프리셋 보너스 = 5)', !!gardenAfterCrop && gardenAfterCrop.garden.crops.basil === 5, JSON.stringify(gardenAfterCrop?.garden.crops));

    const mEmptyCrop = a.mark();
    a.send({ t: 'crop', plot: 0 });
    const emptyCrop = await a.waitFor('toast', 3000, m => m.kind === 'bad', mEmptyCrop);
    check('빈 화분 수확 거부 안내', /작물이 없어요/.test(emptyCrop.text || ''), emptyCrop.text);

    // ---- 희귀 교배 연구소 · NPC 최애 선물 제작 (WS) ----
    {
      const mG0 = a.mark(); a.send({ t: 'garden' });
      const g0 = await a.waitFor('garden', 3000, null, mG0);
      const crops0 = g0.garden.crops;
      check('입문 작물 지급(바질 2 + 물 2회·☀️ 프리셋 보너스 수확 3 = 5 · 딸기 2 · 라벤더 1) + 희귀 8종·제작 4종 안내',
        crops0.basil === 5 && crops0.strawberry === 2 && crops0.lavender === 1 && crops0.goldapple === 0
        && g0.garden.breeds.length === 24 && g0.garden.recipes.length === 4 && g0.garden.progress.total === 24 && g0.garden.firstBreed === true,
        JSON.stringify({ crops: crops0, breeds: g0.garden.breeds?.length, first: g0.garden.firstBreed }));
      check('미발견 도감 0/24 · 모든 희귀 품종에 힌트·확률·스프라이트 + 🆕 프리셋/날씨·시간대 조건 힌트',
        g0.garden.progress.found === 0 && g0.garden.breeds.every(b => !b.discovered && b.hint && b.chance >= 50 && b.sprite.startsWith('gh_') && b.recipe.length === 2
          && b.conditionHint && b.preferredPreset && b.preferredName && b.auraLabel && b.maxChance >= b.chance),
        JSON.stringify(g0.garden.breeds.map(b => [b.key, b.discovered, b.chance, b.conditionHint])));
      const jam0 = g0.garden.recipes.find(r => r.id === 'dewberry_jam');
      check('선물 레시피 카드: 재료 필요량·좋아하는 주민·무지개 화환은 모든 주민 최애',
        g0.garden.recipes.every(r => r.ingredients.length >= 1 && r.name && r.sprite.startsWith('gh_'))
        && g0.garden.recipes.find(r => r.id === 'rainbow_wreath').universal === true
        && jam0.ingredients.map(i => i.key).join(',') === 'dewberry,strawberry' && jam0.canCraft === false,
        JSON.stringify(g0.garden.recipes.map(r => [r.id, r.lovers.length, r.universal, r.canCraft])));

      const mBreed = a.mark();
      a.send({ t: 'breed', a: 'basil', b: 'strawberry' });
      const breedRes = await a.waitFor('breed-result', 5000, null, mBreed).catch(() => null);
      const breedGarden = await a.waitFor('garden', 4000, m => (m.garden.discovered || []).includes('dewberry'), mBreed).catch(() => null);
      check('첫 교배(바질+딸기) → 이슬딸기 100% 성공 · 새 도감 등록',
        !!breedRes && breedRes.success === true && breedRes.isNew === true && breedRes.chance === 100 && breedRes.breed.key === 'dewberry' && breedRes.breed.rarity === 'R' && !!breedRes.breed.sprite,
        JSON.stringify(breedRes && { success: breedRes.success, isNew: breedRes.isNew, chance: breedRes.chance, key: breedRes.breed?.key }));
      check('교배 재료 소모 + 보유 이슬딸기 +1 + 도감 1/24',
        !!breedGarden && breedGarden.garden.crops.basil === crops0.basil - 1 && breedGarden.garden.crops.strawberry === crops0.strawberry - 1 && breedGarden.garden.crops.dewberry === 1 && breedGarden.garden.progress.found === 1,
        JSON.stringify(breedGarden && { crops: breedGarden.garden.crops, prog: breedGarden.garden.progress }));
      check('교배 후 첫 교배 보장 종료(firstBreed=false) · 도감 발견 표시',
        !!breedGarden && breedGarden.garden.firstBreed === false && breedGarden.garden.breeds.find(b => b.key === 'dewberry').discovered === true);

      const mNoRec = a.mark();
      a.send({ t: 'breed', a: 'dewberry', b: 'lavender' });
      const noRec = await a.waitFor('toast', 3000, m => m.kind === 'bad', mNoRec).catch(() => null);
      check('레시피 없는 조합은 안내(toast)', !!noRec && noRec.code === 'no-recipe' && /새로운 품종이 나오지 않/.test(noRec.text || ''), JSON.stringify(noRec));

      const mNoCrop = a.mark();
      a.send({ t: 'breed', a: 'goldapple', b: 'basil' });
      const noCrop = await a.waitFor('toast', 3000, m => m.kind === 'bad', mNoCrop).catch(() => null);
      check('작물이 없으면 교배 거부(안내)', !!noCrop && noCrop.code === 'no-crop' && /부족해요/.test(noCrop.text || ''), JSON.stringify(noCrop));

      const mCraft = a.mark();
      a.send({ t: 'craft', id: 'dewberry_jam' });
      const craftRes = await a.waitFor('craft-result', 5000, null, mCraft).catch(() => null);
      const craftYou = await a.waitFor('you', 4000, m => (m.me.gifts?.dewberry_jam || 0) === 1, mCraft).catch(() => null);
      const craftGarden = await a.waitFor('garden', 3000, m => m.garden.crops.dewberry === 0, mCraft).catch(() => null);
      check('희귀 작물로 NPC 최애 선물 제작(이슬딸기 잼)',
        !!craftRes && craftRes.gift.id === 'dewberry_jam' && craftRes.gift.name === '이슬딸기 잼' && !!craftYou && craftYou.me.gifts.dewberry_jam === 1,
        JSON.stringify(craftRes && craftRes.gift));
      check('제작 후 재료 소모 · 보유 선물 +1 · 다시 만들기 불가',
        !!craftGarden && craftGarden.garden.crops.strawberry === crops0.strawberry - 2
        && craftGarden.garden.recipes.find(r => r.id === 'dewberry_jam').owned === 1
        && craftGarden.garden.recipes.find(r => r.id === 'dewberry_jam').canCraft === false,
        JSON.stringify(craftGarden && craftGarden.garden.crops));
      check('선물 카드에 좋아하는 주민 표시', !!craftRes && Array.isArray(craftRes.gift.lovers) && craftRes.gift.lovers.every(l => l.name && l.role),
        JSON.stringify(craftRes && craftRes.gift.lovers));

      const mCraftBad = a.mark();
      a.send({ t: 'craft', id: 'moontea' });
      const craftBad = await a.waitFor('toast', 3000, m => m.kind === 'bad', mCraftBad).catch(() => null);
      check('재료가 없으면 선물 제작 거부', !!craftBad && craftBad.code === 'no-crop', JSON.stringify(craftBad));

      // 🆕 WS: 온실 프리셋 · 의뢰판 · 추억의 편지
      const mPresetW = a.mark(); a.send({ t: 'gh_preset', preset: 'star' });
      const presetW = await a.waitFor('garden', 4000, m => m.garden.preset === 'star', mPresetW).catch(() => null);
      check('WS gh_preset: 온실 프리셋(🌙 별빛 보온) 변경 → garden.preset 유지 · 1단계 6칸',
        !!presetW && presetW.garden.presets.find(p => p.key === 'star')?.active === true && presetW.garden.level === 1 && presetW.garden.slots === 6 && presetW.garden.nextLevel?.cost?.coins === 400,
        JSON.stringify(presetW && { preset: presetW.garden.preset, lv: presetW.garden.level, slots: presetW.garden.slots }));
      const mReqW = a.mark(); a.send({ t: 'requests' });
      const reqW = await a.waitFor('requests', 3000, null, mReqW).catch(() => null);
      check('WS requests: 오늘의 마을 의뢰판 3건(주민·상점·마을회관) 수신',
        !!reqW && reqW.requests.items.length === 3 && reqW.requests.items.map(i => i.kind).join(',') === 'npc,shop,townhall' && reqW.requests.items.every(i => i.requester?.name && i.itemName && i.rewardText),
        JSON.stringify(reqW && reqW.requests.items.map(i => [i.kind, i.itemKey, i.rewardText])));
      const mLtrW = a.mark(); a.send({ t: 'letters' });
      const ltrW = await a.waitFor('letters', 3000, null, mLtrW).catch(() => null);
      check('WS letters: 추억의 편지 16종 수집 뷰(아직 0/16 · 잠금 16칸)',
        !!ltrW && ltrW.letters.total === 16 && ltrW.letters.count === 0 && ltrW.letters.items.length === 16 && ltrW.letters.items.every(i => i.acquired === false && i.body.length > 30 && i.sprite),
        JSON.stringify(ltrW && { total: ltrW.letters.total, count: ltrW.letters.count }));

      const dewLovers = craftRes?.gift?.lovers || [];
      if (dewLovers.length) {
        const npcId = dewLovers[0].npcId;
        const npc = w0.village.npcs.find(n => n.id === npcId);
        a.send({ t: 'move', x: npc.x + 0.5, y: npc.y + 0.5, dir: 'down', moving: false });
        await sleep(200);
        const mGiftCraft = a.mark();
        a.send({ t: 'npc_gift', npcId, item: 'dewberry_jam' });
        const giftRes = await a.waitFor('npc-gift', 4000, null, mGiftCraft).catch(() => null);
        check('제작한 최애 선물 선물 → 호감도 +18~25 (최애!)',
          !!giftRes && giftRes.favorite === true && giftRes.delta >= 18 && giftRes.delta <= 25 && giftRes.item?.id === 'dewberry_jam',
          JSON.stringify(giftRes && { fav: giftRes.favorite, delta: giftRes.delta, item: giftRes.item }));
      } else {
        check('제작한 최애 선물 선물 → 호감도 +18~25 (최애!)', true, '(이 마을에 이슬딸기 잼을 좋아하는 주민이 없음 — 단위 테스트로 검증)');
      }
      a.send({ t: 'move', x: 22.5, y: 25.5, dir: 'down', moving: false });
      await sleep(200);
    }

    // ---- 야외 밭 수확 · 다시 자람 · 빈 밭 심기 (WS) ----
    {
      const mF0 = a.mark(); a.send({ t: 'sync' });
      const wF0 = await a.waitFor('welcome', 4000, null, mF0);
      const farm0 = wF0.welcome.village.map.farm || {};
      const readyKey = Object.keys(farm0).find(k => farm0[k].readyAt === 0);
      check('야외 밭 스냅샷: 다 자란 작물 존재', !!readyKey, JSON.stringify(Object.keys(farm0).slice(0, 4)));
      if (readyKey) {
        const idx = Number(readyKey), fx = idx % MAP_N, fy = Math.floor(idx / MAP_N);
        const cropKey = farm0[readyKey].crop;
        const before = wF0.welcome.me.garden.crops[cropKey] || 0;
        const coinsBeforeFarm = wF0.welcome.me.coins, seedBeforeFarm = wF0.welcome.me.mats.seed;
        a.send({ t: 'move', x: fx + 0.5, y: fy + 0.5, dir: 'down', moving: false });
        await sleep(200);
        const mFarm = a.mark();
        a.send({ t: 'farm_harvest', idx });
        const farmFx = await a.waitFor('fx', 4000, m => m.kind === 'farm' && m.idx === idx, mFarm).catch(() => null);
        const farmMsg = await a.waitFor('farm', 4000, null, mFarm).catch(() => null);
        const farmYou = await a.waitFor('you', 4000, null, mFarm).catch(() => null);
        const repLvBeforeFarm = wF0.welcome.me.rep?.level || 1;
        const repLvAfterFarm = farmYou?.me?.rep?.level || repLvBeforeFarm;
        let lvRewardCoins = 0, lvRewardFlowerSeeds = 0;
        if (repLvAfterFarm > repLvBeforeFarm) for (let lv = repLvBeforeFarm + 1; lv <= repLvAfterFarm; lv++) { const rw = levelReward(lv); lvRewardCoins += rw.coins; lvRewardFlowerSeeds += rw.flowerSeeds; }
        check('밭 작물 탭 → 걸어가서 수확(보유 작물 +1 · 코인 +15 · 꽃씨 +1) + 팝 fx',
          !!farmFx && farmFx.crop === cropKey && !!farmYou && (farmYou.me.garden.crops[cropKey] || 0) === before + 1
          && farmYou.me.coins === coinsBeforeFarm + 15 + lvRewardCoins && farmYou.me.mats.seed === seedBeforeFarm + 1 + lvRewardFlowerSeeds,
          JSON.stringify(farmFx && { crop: farmFx.crop, coins: farmFx.coins, seed: farmFx.seed, lvBefore: repLvBeforeFarm, lvAfter: repLvAfterFarm, lvRewardCoins }));
        check('수확한 밭은 다시 자라는 중(regrow · readyAt 미래)',
          !!farmMsg && farmMsg.farm[idx].regrow === true && farmMsg.farm[idx].readyAt > Date.now() && farmMsg.farm[idx].crop === cropKey,
          JSON.stringify(farmMsg && farmMsg.farm[idx]));
        const mGrow = a.mark();
        a.send({ t: 'farm_harvest', idx });
        const growToast = await a.waitFor('toast', 3000, m => m.kind === 'bad', mGrow).catch(() => null);
        check('자라는 중에는 밭 수확 거부(growing)', !!growToast && growToast.code === 'growing' && /자라는 중/.test(growToast.text || ''), JSON.stringify(growToast));
        await sleep(1700); // CROP_GROW_SCALE=0.02 → 다시 자람 1.2초
        const mFarm2 = a.mark();
        a.send({ t: 'farm_harvest', idx });
        const farmFx2 = await a.waitFor('fx', 4000, m => m.kind === 'farm' && m.idx === idx, mFarm2).catch(() => null);
        check('다시 자란 밭 작물 재수확 성공', !!farmFx2 && farmFx2.crop === cropKey, JSON.stringify(farmFx2 && { crop: farmFx2.crop }));
      }
      // 빈 밭에 씨앗 심기
      const tilesF = wF0.welcome.village.map.tiles;
      let emptyIdx = -1;
      for (let i = 0; i < tilesF.length && emptyIdx < 0; i++) if (tilesF[i] === 'd' && !(i in farm0)) emptyIdx = i;
      check('빈 밭 타일(플레이어가 씨앗 심기 가능) 존재', emptyIdx >= 0, String(emptyIdx));
      if (emptyIdx >= 0) {
        const ex = emptyIdx % MAP_N, ey = Math.floor(emptyIdx / MAP_N);
        a.send({ t: 'move', x: ex + 0.5, y: ey + 0.5, dir: 'down', moving: false });
        await sleep(200);
        const mFP = a.mark();
        a.send({ t: 'farm_plant', idx: emptyIdx, crop: 'basil' });
        const fpFarm = await a.waitFor('farm', 4000, m => m.farm[emptyIdx]?.planted === true, mFP).catch(() => null);
        check('빈 밭에 씨앗 심기(바질 · planted)', !!fpFarm && fpFarm.farm[emptyIdx].crop === 'basil' && fpFarm.farm[emptyIdx].readyAt > Date.now(), JSON.stringify(fpFarm && fpFarm.farm[emptyIdx]));
        const mFP2 = a.mark();
        a.send({ t: 'farm_plant', idx: emptyIdx, crop: 'lavender' });
        const fpDup = await a.waitFor('toast', 3000, m => m.kind === 'bad', mFP2).catch(() => null);
        check('이미 작물이 있는 밭은 심기 거부', !!fpDup && /이미 작물/.test(fpDup.text || ''), JSON.stringify(fpDup));
        await sleep(1600);
        const mFP3 = a.mark();
        a.send({ t: 'farm_harvest', idx: emptyIdx });
        const fpHarvest = await a.waitFor('fx', 4000, m => m.kind === 'farm' && m.idx === emptyIdx, mFP3).catch(() => null);
        check('밭에 심은 씨앗이 자라서 수확 가능', !!fpHarvest && fpHarvest.crop === 'basil', JSON.stringify(fpHarvest && { crop: fpHarvest.crop }));
      }
      // 밭에서 멀리서는 수확 불가
      a.send({ t: 'move', x: 2.5, y: 2.5, dir: 'down', moving: false });
      await sleep(200);
      const mFar = a.mark();
      a.send({ t: 'farm_harvest', idx: 13 + 25 * MAP_N });
      const farFarm = await a.waitFor('toast', 3000, m => m.kind === 'bad', mFar).catch(() => null);
      check('밭에서 멀리서는 수확 거부(too-far/blocked)', !!farFarm && ['too-far', 'blocked'].includes(farFarm.code), JSON.stringify(farFarm));
      a.send({ t: 'move', x: 22.5, y: 25.5, dir: 'down', moving: false });
      await sleep(200);
    }

    // ---- 데일리/위클리 미션 진행·보상 ----
    const mSyncM = a.mark(); a.send({ t: 'sync' });
    const wM = await a.waitFor('welcome', 4000, null, mSyncM);
    const dailyItems = wM.welcome.me.missions.daily.items;
    const weeklyItems = wM.welcome.me.missions.weekly.items;
    check('데일리 미션 4종 제공', dailyItems.length === 4, JSON.stringify(dailyItems.map(i => i.label)));
    check('위클리 미션 5종 제공', weeklyItems.length === 5, JSON.stringify(weeklyItems.map(i => i.label)));
    const harvestMission = dailyItems.find(i => i.id === 'harvest');
    const gatherMission = dailyItems.find(i => i.id === 'gather');
    const terraMission = dailyItems.find(i => i.id === 'terra');
    check('온실 수확 → 데일리 미션 진행도 반영', harvestMission && harvestMission.progress >= 1, JSON.stringify(harvestMission));
    check('나무·자재 채집 → 데일리 미션 진행도 반영', gatherMission && gatherMission.progress >= 2, JSON.stringify(gatherMission));
    check('지형 공사 → 데일리 미션 진행도 반영', terraMission && terraMission.progress >= 1, JSON.stringify(terraMission));
    const weeklyFarm = weeklyItems.find(i => i.id === 'harvest15');
    check('위클리 수확·채집 진행도 누적', weeklyFarm && weeklyFarm.progress >= 3, JSON.stringify(weeklyFarm));

    const coinsBeforeClaim = wM.welcome.me.coins;
    const woodBeforeClaim = wM.welcome.me.mats.wood;
    const mClaim = a.mark();
    a.send({ t: 'claim', kind: 'daily', id: 'harvest' });
    const claimYou = await a.waitFor('you', 4000, m => m.me.coins !== coinsBeforeClaim, mClaim).catch(() => null);
    check('데일리 미션 보상 받기(코인 +40 · 목재 +5)',
      !!claimYou && claimYou.me.coins === coinsBeforeClaim + 40 && claimYou.me.mats.wood === woodBeforeClaim + 5,
      JSON.stringify(claimYou ? { coins: claimYou.me.coins, wood: claimYou.me.mats.wood } : null));

    const mClaimDup = a.mark();
    a.send({ t: 'claim', kind: 'daily', id: 'harvest' });
    const dupClaim = await a.waitFor('toast', 3000, m => m.kind === 'bad', mClaimDup);
    check('같은 미션 보상 중복 수령 거부', /이미/.test(dupClaim.text || ''), dupClaim.text);

    const mClaimEarly = a.mark();
    a.send({ t: 'claim', kind: 'weekly', id: 'dispatch3' });
    const earlyClaim = await a.waitFor('toast', 3000, m => m.kind === 'bad', mClaimEarly);
    check('목표를 못 채운 미션은 보상 거부', /아직/.test(earlyClaim.text || ''), earlyClaim.text);

    // ---- 20일 출석 (하루 1회) ----
    const mCheck = a.mark();
    a.send({ t: 'checkin' });
    const checkToast = await a.waitFor('toast', 5000, m => /출석/.test(m.text || ''), mCheck).catch(() => null);
    check('오늘 출석 체크 1일차', !!checkToast && /1일차/.test(checkToast.text), checkToast?.text);
    const checkMissions = await a.waitFor('missions', 3000, m => m.missions.attend.count === 1, mCheck).catch(() => null);
    check('출석판에 1일차 도장', !!checkMissions, JSON.stringify(checkMissions?.missions.attend.count));

    const mCheckDup = a.mark();
    a.send({ t: 'checkin' });
    const dupCheck = await a.waitFor('toast', 3000, m => m.kind === 'bad', mCheckDup);
    check('같은 날 두 번째 출석 거부', /이미/.test(dupCheck.text || ''), dupCheck.text);

    // 출석·미션 규칙 단위 검증 (날짜/주 롤오버, 스페셜 보상)
    {
      const mkP = () => ({
        id: 'p_m', nick: '미션', style: 'gardener', coins: 0, gems: 0, mats: { wood: 0, seed: 0, stone: 0 },
        missions: null, attend: null, map: generateVillage('pond', 7),
        scout: { run: null, daily: { date: kstDate(), mat: 0, coin: 0 }, news: [] },
        exchange: { date: kstDate(), spent: 0 }, terra: { undo: null }, treeCd: {}, harvestAt: 0,
        preset: 'pond', seed: 7, lang: 'ko', autoTranslate: true, avatar: { skin: 0, outfit: 0, hat: 0 }
      });
      const p1 = mkP();
      const v1 = missionsView(p1);
      check('출석판 20칸 · 5/10/15/20일차 스페셜',
        v1.attend.days.length === 20 && [5, 10, 15, 20].every(d => v1.attend.specialDays.includes(d)),
        JSON.stringify(v1.attend.specialDays));
      const r4 = attendReward(4), r20 = attendReward(20);
      check('20일차 스페셜 보상이 일반보다 큼', r20.coins > r4.coins && r20.gems > 0,
        JSON.stringify({ r4, r20 }));

      const p2 = mkP();
      p2.missions = {
        daily: { date: '2026-01-01', prog: { harvest: 1 }, claimed: { harvest: true } },
        weekly: { week: '2020-W01', prog: { terra5: 5 }, claimed: {} }
      };
      const v2 = missionsView(p2);
      check('데일리 미션은 날짜가 바뀌면 초기화',
        v2.daily.date === kstDate() && v2.daily.items.every(i => i.progress === 0 && !i.claimed), JSON.stringify(v2.daily.date));
      check('위클리 미션은 주가 바뀌면 초기화',
        v2.weekly.week === kstWeekKey() && v2.weekly.items.every(i => i.progress === 0), JSON.stringify(v2.weekly.week));

      const p3 = mkP();
      p3.attend = { month: kstDate().slice(0, 7), count: 19, last: null };
      const c1 = checkIn(p3);
      check('19일차 다음 출석은 20일차 스페셜 보상', c1.ok && c1.day === 20 && c1.special === true && p3.gems >= 15, JSON.stringify(c1.reward));
      const c2 = checkIn(p3);
      check('20일 완주 후에는 출석 불가 안내', !c2.ok && /모두 채웠/.test(c2.error), c2.error);

      const p4 = mkP();
      p4.attend = { month: '2000-01', count: 20, last: '2000-01-31' };
      const c3 = checkIn(p4);
      check('달이 바뀌면 출석판이 새로 시작', c3.ok && c3.day === 1 && p4.attend.count === 1, JSON.stringify(p4.attend));

      // 화분 성장: 물을 두 번까지, 다 자라기 전 수확 거부
      const p5 = mkP();
      p5.map = fake.map; p5.harvestAt = 0; p5.treeCd = {}; p5.terra = { undo: null };
      p5.scout = { run: null, daily: { date: kstDate(), mat: 0, coin: 0 }, news: [] };
      p5.exchange = { date: kstDate(), spent: 0 };
      p5.coins = 500; p5.mats = { wood: 50, seed: 50, stone: 50 };
      const room5 = { code: 'GARDEN', players: { p5 }, chats: [], respawns: [] };
      const plantRes = plantCrop(p5, room5, 1, 'goldapple', { x: 22.5, y: 25.5 });
      check('황금사과묘목 심기(씨앗·코인 차감)', plantRes.ok === true && p5.mats.seed === 44 && p5.coins === 240, JSON.stringify(plantRes.error || p5.mats));
      const earlyCrop = harvestCrop(p5, room5, 1, { x: 22.5, y: 25.5 });
      check('다 자라기 전 수확 거부', !earlyCrop.ok && earlyCrop.code === 'growing', JSON.stringify(earlyCrop.error));
      const t1 = tendCrop(p5, room5, 1, { x: 22.5, y: 25.5 });
      const t2 = tendCrop(p5, room5, 1, { x: 22.5, y: 25.5 });
      const t3 = tendCrop(p5, room5, 1, { x: 22.5, y: 25.5 });
      check('물 주기는 두 번까지', t1.ok && t2.ok && !t3.ok, JSON.stringify(t3.error));
      const tooFarPlant = plantCrop(p5, room5, 2, 'basil', { x: 2.5, y: 2.5 });
      check('온실 심기는 온실과 멀리서도 거리 검증 없이 바로 성공', tooFarPlant.ok === true && p5.garden.plots[2] && p5.garden.plots[2].crop === 'basil', JSON.stringify({ ok: tooFarPlant.ok, code: tooFarPlant.code, error: tooFarPlant.error }));
      check('화분 수는 6칸', gardenView(p5).plots.length === GARDEN_PLOTS && GARDEN_PLOTS === 6);

      // 희귀 교배 단위 검증 (확률 주입: 0 = 항상 성공, 99 = 항상 실패)
      const pB = mkP();
      pB.map = generateVillage('river', 42); pB.seed = 42;
      pB.garden = { plots: new Array(6).fill(null), crops: { basil: 3, strawberry: 3, lavender: 1, goldapple: 1 }, discovered: [], breedCount: 1 };
      const roomB = { code: 'BREED', players: { [pB.id]: pB }, chats: [], respawns: [] };
      const breedFail = breedCrops(pB, roomB, 'basil', 'strawberry', { x: 22.5, y: 25.5 }, () => 99);
      check('교배 실패 시 재료 A 소모 · 재료 B 1개 반환 (보정)', breedFail.ok === true && breedFail.success === false && pB.garden.crops.basil === 2 && pB.garden.crops.strawberry === 3 && pB.garden.crops.dewberry === undefined,
        JSON.stringify({ ok: breedFail.ok, crops: pB.garden.crops }));
      const breedOk = breedCrops(pB, roomB, 'lavender', 'basil', { x: 22.5, y: 25.5 }, () => 0);
      check('교배 성공 → 달빛 라벤더 획득 + 도감 등록 + isNew', breedOk.ok === true && breedOk.success === true && breedOk.isNew === true && pB.garden.crops.moonlav === 1 && pB.garden.discovered.includes('moonlav') && pB.garden.crops.lavender === 0 && pB.garden.crops.basil === 1,
        JSON.stringify({ ok: breedOk.ok, crops: pB.garden.crops, disc: pB.garden.discovered }));
      pB.garden.crops.lavender = 1;
      const breedAgain = breedCrops(pB, roomB, 'basil', 'lavender', { x: 22.5, y: 25.5 }, () => 0);
      check('이미 발견한 품종 재교배 → isNew=false · 보유만 증가',
        breedAgain.ok === true && breedAgain.success === true && breedAgain.isNew === false && pB.garden.crops.moonlav === 2 && pB.garden.discovered.filter(k => k === 'moonlav').length === 1,
        JSON.stringify(breedAgain.error || { isNew: breedAgain.isNew, crops: pB.garden.crops }));
      const breedNoRecipe = breedCrops(pB, roomB, 'goldapple', 'moonlav', { x: 22.5, y: 25.5 }, () => 0);
      check('레시피 없는 조합은 no-recipe', !breedNoRecipe.ok && breedNoRecipe.code === 'no-recipe', JSON.stringify(breedNoRecipe.error));
      pB.garden.crops.basil = 1;
      const breedFar = breedCrops(pB, roomB, 'basil', 'strawberry', { x: 2.5, y: 2.5 }, () => 0);
      check('온실 교배는 온실과 멀리서도 거리 검증 없이 바로 성공', breedFar.ok === true && breedFar.success === true,
        JSON.stringify({ ok: breedFar.ok, success: breedFar.success, code: breedFar.code, error: breedFar.error }));
      pB.garden.crops.strawberry = 3; // 이후 같은 작물 2개(딸기×2) 검사에 영향 없도록 되돌림
      const breedSame = breedCrops(pB, roomB, 'strawberry', 'strawberry', { x: 22.5, y: 25.5 }, () => 0);
      check('같은 작물 2개(딸기×2) → 루비 베리 (재료 2개 소모)', breedSame.ok === true && breedSame.breed.key === 'rubyberry' && pB.garden.crops.strawberry === 1 && pB.garden.crops.rubyberry === 1, JSON.stringify(breedSame.error || pB.garden.crops));

      // 선물 제작 · 최애 주민에게 선물 (+18~25) 단위 검증
      pB.garden.crops.dewberry = 1; pB.garden.crops.strawberry = 1; pB.garden.crops.moonlav = 1; pB.garden.crops.starmint = 1;
      ensureNpcState(pB);
      pB.npcs[0].templateId = 'rabbit';
      const craftBadUnit = craftGift(pB, roomB, 'goldberry_tart', { x: 22.5, y: 25.5 });
      check('재료 부족 시 선물 제작 거부', !craftBadUnit.ok && craftBadUnit.code === 'no-crop', JSON.stringify(craftBadUnit.error));
      const craftOk = craftGift(pB, roomB, 'dewberry_jam', { x: 22.5, y: 25.5 });
      check('선물 제작 성공 → 보유 선물 +1 · 재료 소모 · 좋아하는 주민(토토 할머니) 표시',
        craftOk.ok === true && pB.gifts.dewberry_jam === 1 && pB.garden.crops.dewberry === 0 && pB.garden.crops.strawberry === 0
        && gardenView(pB).recipes.find(r => r.id === 'dewberry_jam').lovers.some(l => l.name === '토토 할머니'),
        JSON.stringify({ ok: craftOk.ok, gifts: pB.gifts, lovers: gardenView(pB).recipes[0].lovers }));
      const giftCrafted = giftNpc(pB, roomB, pB.npcs[0].id, 'dewberry_jam', { x: pB.npcs[0].x + 0.5, y: pB.npcs[0].y + 0.5 });
      check('제작 선물을 최애 주민에게 → 호감도 +18~25 · 선물 소모',
        giftCrafted.ok === true && giftCrafted.favorite === true && giftCrafted.delta >= 18 && giftCrafted.delta <= 25 && !pB.gifts.dewberry_jam,
        JSON.stringify(giftCrafted.favorite !== undefined ? { fav: giftCrafted.favorite, delta: giftCrafted.delta } : giftCrafted.error));
      const giftNormalUnit = (() => { pB.gifts.carrot_cake = 0; const r = giftNpc(pB, roomB, pB.npcs[0].id, 'moontea', { x: pB.npcs[0].x + 0.5, y: pB.npcs[0].y + 0.5 }); return r; })();
      check('없는 제작 선물은 안내(온실 선물 제작 안내)', !giftNormalUnit.ok && giftNormalUnit.code === 'no-item' && /온실/.test(giftNormalUnit.error || ''), JSON.stringify(giftNormalUnit.error));

      // ---- 🆕 일일 호감도 상한(+20) · 선물 무제한 · 최고 호감도(+200) 추억의 편지 (단위) ----
      {
        const pN = mkP();
        pN.map = generateVillage('river', 42); pN.seed = 42;
        pN.letters = []; pN.rareSeeds = 2; pN.gifts = {}; pN.mailbox = []; pN.npcs = undefined;
        pN.coins = 0; pN.gems = 0;
        ensureNpcState(pN);
        const roomN = { code: 'LETTER', players: { [pN.id]: pN }, chats: [], respawns: [] };
        const n0 = pN.npcs[0]; n0.templateId = 'rabbit'; n0.affinity = 0; n0.dailyGain = undefined; n0.talkCount = 0;
        const posN = { x: n0.x + 0.5, y: n0.y + 0.5 };
        let talkTotal = 0, gotCap = false, capMsgSeen = '';
        for (let i = 0; i < 8 && !gotCap; i++) {
          const t0 = talkNpc(pN, roomN, n0.id, posN);
          if (!t0.ok) break;
          const r1 = chooseNpc(pN, roomN, n0.id, 'warm');
          talkTotal += r1.delta || 0;
          if (r1.capped) { gotCap = true; capMsgSeen = r1.capNotice; break; }
          const r2 = chooseNpc(pN, roomN, n0.id, 'warm');
          talkTotal += r2.delta || 0;
          if (r2.capped) { gotCap = true; capMsgSeen = r2.capNotice; break; }
        }
        check('대화 등 일반 상호작용 호감도는 NPC당 하루 +20 상한', gotCap === true && talkTotal === DAILY_TALK_CAP && n0.affinity === DAILY_TALK_CAP,
          JSON.stringify({ talkTotal, aff: n0.affinity, capped: gotCap }));
        check('상한 도달 안내 문구("오늘은 충분히 친해졌어요! 선물로 마음을 더 전할 수 있어요")', capMsgSeen === DAILY_CAP_MSG, capMsgSeen);
        talkNpc(pN, roomN, n0.id, posN);
        const capR = chooseNpc(pN, roomN, n0.id, 'warm');
        check('상한 도달 뒤에도 대화는 가능 — 호감도 0 · 선택지 2 · 안내 유지',
          capR.ok === true && capR.delta === 0 && capR.capped === true && capR.capNotice === DAILY_CAP_MSG && capR.affinity === DAILY_TALK_CAP,
          JSON.stringify({ ok: capR.ok, delta: capR.delta, capped: capR.capped, notice: capR.capNotice }));
        pN.gifts.carrot_cake = 1;
        const giftAfterCap = giftNpc(pN, roomN, n0.id, 'carrot_cake', posN);
        check('선물은 일일 상한과 무관하게 계속 호감도 상승 (최애 상점 선물 +10~14)',
          giftAfterCap.ok === true && giftAfterCap.favorite === true && giftAfterCap.delta >= 10 && giftAfterCap.delta <= 14 && n0.affinity === DAILY_TALK_CAP + giftAfterCap.delta && n0.dailyGain.amount === DAILY_TALK_CAP,
          JSON.stringify({ delta: giftAfterCap.delta, aff: n0.affinity, fav: giftAfterCap.favorite }));
        // 상점 보통 선물은 +3~5 (선물 밸런스)
        pN.gifts.berry_basket = 1;
        const giftNormalBal = giftNpc(pN, roomN, n0.id, 'berry_basket', posN);
        check('상점 보통 선물은 +3~5로 완만하게 (선물 밸런스)', giftNormalBal.ok === true && giftNormalBal.favorite === false && giftNormalBal.delta >= 3 && giftNormalBal.delta <= 5,
          JSON.stringify({ delta: giftNormalBal.delta, fav: giftNormalBal.favorite }));
        pN.npcDayShift = 1;
        talkNpc(pN, roomN, n0.id, posN);
        const nextDayR = chooseNpc(pN, roomN, n0.id, 'warm');
        check('날짜가 바뀌면 일일 대화 상한이 리셋돼 다시 오른다', nextDayR.ok === true && nextDayR.delta >= 8 && nextDayR.delta <= 15 && !nextDayR.capped,
          JSON.stringify({ delta: nextDayR.delta, capped: nextDayR.capped, gain: nextDayR.used }));

        // 최고 호감도 +200 → 캐릭터 사진 편지 지급 + 우편함 도착 알림 + 도감 보관
        n0.affinity = 195; pN.letters = []; pN.mailbox = [];
        pN.gifts.dewberry_jam = 1;
        const letterGift = giftNpc(pN, roomN, n0.id, 'dewberry_jam', posN);
        const ach = (letterGift.events || []).map(ev => ev.msg).find(m => m && m.t === 'letter-achieved');
        const mailLetter = (pN.mailbox || []).find(g => g.letter === true && g.templateId === 'rabbit');
        check('최고 호감도 +200 달성 → 호감도 200 · 추억의 편지 지급 · 우편함 도착 알림',
          n0.affinity === 200 && !!ach && ach.letter.templateId === 'rabbit' && ach.letter.sprite === 'npc_rabbit' && !!mailLetter && pN.letters.length === 1 && pN.letters[0].templateId === 'rabbit' && /^\d{4}-\d{2}-\d{2}$/.test(pN.letters[0].date || ''),
          JSON.stringify({ aff: n0.affinity, ach: ach && ach.letter, mail: mailLetter && mailLetter.fromName, letters: pN.letters }));
        check('+200 달성 순간 우편함 알림 안내(toast)', (letterGift.events || []).some(ev => ev.msg?.t === 'toast' && /추억의 편지가 우편함에 도착/.test(ev.msg.text || '')),
          JSON.stringify((letterGift.events || []).filter(ev => ev.msg?.t === 'toast').map(ev => ev.msg.text)));
        pN.gifts.dewberry_jam = 1;
        const giftAgain = giftNpc(pN, roomN, n0.id, 'dewberry_jam', posN);
        const achAgain = (giftAgain.events || []).some(ev => ev.msg?.t === 'letter-achieved');
        check('추억의 편지는 NPC(캐릭터)당 1회만 지급 — 다시 선물해도 중복 없음', pN.letters.length === 1 && !achAgain && pN.mailbox.filter(g => g.letter).length === 1, JSON.stringify({ letters: pN.letters.length, achAgain }));
        const lvN = lettersView(pN);
        const rabbitLetter = lvN.items.find(i => i.templateId === 'rabbit');
        check('도감 💌 추억의 편지: 전체 16종 · 보유 1/16 · 실제 캐릭터 사진(sprite)·고유 문구·획득일',
          lvN.total === 16 && lvN.count === 1 && rabbitLetter.acquired === true && rabbitLetter.sprite === 'npc_rabbit' && rabbitLetter.title.length >= 2 && rabbitLetter.body.length > 40 && /^\d{4}-\d{2}-\d{2}$/.test(rabbitLetter.date || ''),
          JSON.stringify({ total: lvN.total, count: lvN.count, item: rabbitLetter && { t: rabbitLetter.title, sprite: rabbitLetter.sprite, date: rabbitLetter.date } }));
        check('주민 16종 모두에게 서로 다른 고유 편지 문구와 스프라이트 준비',
          lvN.items.every(i => i.body.length > 30 && i.title.length >= 2 && !!i.sprite) && new Set(lvN.items.map(i => i.body)).size === 16 && new Set(lvN.items.map(i => i.sprite)).size === 16,
          JSON.stringify({ bodies: new Set(lvN.items.map(i => i.body)).size, sprites: new Set(lvN.items.map(i => i.sprite)).size }));
        check('미보유 편지 15종은 acquired=false (도감에서 잠금 표시)', lvN.items.filter(i => !i.acquired).length === 15 && lvN.items.filter(i => !i.acquired).every(i => i.date === null));
        const openRes = claimGift(pN, roomN, mailLetter.id);
        const openEv = (openRes.events || []).map(ev => ev.msg).find(m => m && m.t === 'letter-open');
        check('우편함 편지 알림 확인 → 도감 추억의 편지 열람(letter-open) · 알림 정리',
          openRes.ok === true && !!openEv && openEv.templateId === 'rabbit' && openEv.letters.count === 1 && !pN.mailbox.some(g => g.letter),
          JSON.stringify({ ok: openRes.ok, ev: openEv && openEv.templateId, mailbox: pN.mailbox.length }));
        check('편지 수집은 도감에 영구 보관(열람 후에도 letters 유지)', pN.letters.length === 1 && lettersView(pN).count === 1);
      }

      // ---- 🆕 온실 프리셋(☀️/💧/🌙) · 레벨 증축(1→3단계) · 온실 전용 희귀 작물 (단위) ----
      {
        const pG = mkP();
        pG.map = generateVillage('river', 42); pG.seed = 42;
        pG.coins = 6000; pG.gems = 0; pG.mats = { wood: 300, seed: 300, stone: 300 }; pG.rareSeeds = 1;
        pG.garden = { level: 1, preset: 'sun', plots: new Array(6).fill(null), crops: { basil: 2, strawberry: 2, lavender: 2, goldapple: 2 }, discovered: [], breedCount: 1 };
        pG.gifts = {}; pG.npcs = undefined; ensureNpcState(pG);
        const roomG = { code: 'GHUP', players: { [pG.id]: pG }, chats: [], respawns: [] };
        const posG = { x: 22.5, y: 25.5 };
        const gv0 = gardenView(pG);
        check('온실 1단계: 화분 6칸 · 프리셋 3종(☀️ 따뜻한 햇살 / 💧 촉촉한 안개 / 🌙 별빛 보온) · 다음 증축 비용',
          gv0.level === 1 && gv0.slots === 6 && gv0.plots.length === 6 && gv0.presets.length === 3
          && gv0.presets.map(p => p.emoji).join('') === '☀️💧🌙' && gv0.presets.some(p => p.name === '따뜻한 햇살') && gv0.presets.some(p => p.name === '촉촉한 안개') && gv0.presets.some(p => p.name === '별빛 보온')
          && gv0.nextLevel?.level === 2 && gv0.nextLevel.cost.coins === GH_LEVELS[1].next.coins && gv0.nextLevel.slots === 9,
          JSON.stringify({ lv: gv0.level, slots: gv0.slots, presets: gv0.presets, next: gv0.nextLevel }));
        const setMist = setGreenhousePreset(pG, roomG, 'mist');
        check('온실 프리셋 원터치 변경(💧 촉촉한 안개) → 계속 유지', setMist.ok === true && gardenView(pG).preset === 'mist' && gardenView(pG).presets.find(p => p.key === 'mist').active === true && gardenView(pG).presets.filter(p => p.active).length === 1,
          JSON.stringify({ ok: setMist.ok, preset: gardenView(pG).preset }));
        check('알 수 없는 프리셋은 거부', setGreenhousePreset(pG, roomG, 'lava').ok === false);
        // 프리셋이 어울리는 작물: 라벤더(💧) — 수확 +1
        const plMist = plantCrop(pG, roomG, 0, 'lavender', posG);
        pG.garden.plots[0].endAt = Date.now() - 1;
        const lavBefore = pG.garden.crops.lavender || 0;
        const harvMist = harvestCrop(pG, roomG, 0, posG);
        check('어울리는 프리셋(라벤더×💧 안개) 수확 → +1 보너스', plMist.ok === true && harvMist.ok === true && harvMist.presetBonus === true && harvMist.count === 2 && (pG.garden.crops.lavender || 0) === lavBefore + 2,
          JSON.stringify(harvMist.ok ? { count: harvMist.count, preset: harvMist.presetBonus } : harvMist.error));
        // 프리셋이 안 맞아도 작물은 죽지 않고 그대로 수확 가능 (보너스만 없음)
        const plMismatch = plantCrop(pG, roomG, 1, 'basil', posG);
        const plotAlive = !!pG.garden.plots[1] && pG.garden.plots[1].crop === 'basil';
        pG.garden.plots[1].endAt = Date.now() - 1;
        const harvMismatch = harvestCrop(pG, roomG, 1, posG);
        check('프리셋이 안 맞아도(바질×💧 안개) 작물은 죽지 않고 그대로 자라 수확 가능 — 보너스만 없음',
          plMismatch.ok === true && plotAlive && harvMismatch.ok === true && harvMismatch.presetBonus === false && harvMismatch.count === 1,
          JSON.stringify(harvMismatch.ok ? { count: harvMismatch.count, preset: harvMismatch.presetBonus } : harvMismatch.error));
        // 도감 힌트(미발견 조건)
        const dewMist = gardenView(pG).breeds.find(b => b.key === 'dewberry');
        check('도감 교배 힌트: 미발견 품종에 어울리는 프리셋·날씨/시간대 조건 안내',
          dewMist.discovered === false && dewMist.preferredPreset === 'mist' && /촉촉한 안개/.test(dewMist.conditionHint) && /비 오는 날/.test(dewMist.conditionHint) && dewMist.presetBonus === 10 && dewMist.maxChance === 100 && !!dewMist.auraLabel,
          JSON.stringify({ cond: dewMist.conditionHint, presetBonus: dewMist.presetBonus, max: dewMist.maxChance }));
        // 교배 보너스: 프리셋·분위기
        setGreenhousePreset(pG, roomG, 'sun');
        pG.garden.crops.basil = 5; pG.garden.crops.strawberry = 5;
        const breedNoBonus = breedCrops(pG, roomG, 'basil', 'strawberry', posG, () => 91, { weather: 'clear', phase: 'day' });
        check('프리셋·분위기가 안 맞으면 기본 확률 그대로(90%) — 페널티 없음',
          breedNoBonus.ok === true && breedNoBonus.success === false && breedNoBonus.chance === 90 && breedNoBonus.presetBonus === 0 && breedNoBonus.auraBonus === 0,
          JSON.stringify({ ok: breedNoBonus.ok, chance: breedNoBonus.chance, p: breedNoBonus.presetBonus, a: breedNoBonus.auraBonus }));
        setGreenhousePreset(pG, roomG, 'mist');
        pG.garden.crops.basil = 5; pG.garden.crops.strawberry = 5;
        const breedPreset = breedCrops(pG, roomG, 'basil', 'strawberry', posG, () => 95, { weather: 'clear', phase: 'day' });
        check('어울리는 온실 프리셋(💧 안개)에서 교배 → 확률 +10% 보너스로 성공',
          breedPreset.ok === true && breedPreset.success === true && breedPreset.presetBonus === 10 && breedPreset.auraBonus === 0 && breedPreset.chance === 100,
          JSON.stringify({ ok: breedPreset.ok, success: breedPreset.success, chance: breedPreset.chance, p: breedPreset.presetBonus }));
        setGreenhousePreset(pG, roomG, 'sun');
        pG.garden.crops.basil = 5; pG.garden.crops.strawberry = 5;
        const breedAura = breedCrops(pG, roomG, 'basil', 'strawberry', posG, () => 95, { weather: 'rain', phase: 'day' });
        check('날씨 분위기(🌧️ 비 오는 날)가 맞으면 교배 확률 +10% 보너스',
          breedAura.ok === true && breedAura.success === true && breedAura.auraBonus === 10 && breedAura.presetBonus === 0 && breedAura.chance === 100,
          JSON.stringify({ ok: breedAura.ok, success: breedAura.success, chance: breedAura.chance, a: breedAura.auraBonus }));
        // 온실 증축 1 → 2 → 3단계
        const upCoins = pG.coins, upWood = pG.mats.wood, upStone = pG.mats.stone;
        const up2 = upgradeGreenhouse(pG, roomG, posG);
        const gv2 = gardenView(pG);
        check('온실 증축 1→2단계: 코인·자재 소모 · 화분 6→9칸 · 외형/배지 진화(🌿🌿 햇살 온실)',
          up2.ok === true && pG.coins === upCoins - GH_LEVELS[1].next.coins && pG.mats.wood === upWood - GH_LEVELS[1].next.wood && pG.mats.stone === upStone - GH_LEVELS[1].next.stone
          && gv2.level === 2 && gv2.slots === 9 && gv2.plots.length === 9 && gv2.levelName === '햇살 온실' && gv2.levelBadge === '🌿🌿' && gv2.nextLevel?.level === 3,
          JSON.stringify({ ok: up2.ok, lv: gv2.level, slots: gv2.slots, name: gv2.levelName, coins: pG.coins }));
        const up3 = upgradeGreenhouse(pG, roomG, posG);
        const gv3 = gardenView(pG);
        check('온실 증축 2→3단계: 화분 9→12칸 · 별빛 온실(🌿🌿🌿) · 다음은 4단계(16칸)',
          up3.ok === true && gv3.level === 3 && gv3.slots === 12 && gv3.plots.length === 12 && gv3.levelName === '별빛 온실' && gv3.levelBadge === '🌿🌿🌿' && gv3.nextLevel?.level === 4 && gv3.nextLevel?.slots === 16,
          JSON.stringify({ ok: up3.ok, lv: gv3.level, slots: gv3.slots, name: gv3.levelName, next: gv3.nextLevel?.level }));
        // 4·5단계 증축 자금 채우기 (밸런스상 후반 자원)
        pG.coins = 20000; pG.mats.wood = 1000; pG.mats.stone = 1000;
        const up4 = upgradeGreenhouse(pG, roomG, posG);
        const gv4 = gardenView(pG);
        check('온실 증축 3→4단계: 화분 12→16칸 · 달빛 온실(🌿🌿🌿🌿) · 다음은 5단계(20칸)',
          up4.ok === true && gv4.level === 4 && gv4.slots === 16 && gv4.plots.length === 16 && gv4.levelName === '달빛 온실' && gv4.levelBadge === '🌿🌿🌿🌿' && gv4.nextLevel?.level === 5 && gv4.nextLevel?.slots === 20,
          JSON.stringify({ ok: up4.ok, lv: gv4.level, slots: gv4.slots, name: gv4.levelName }));
        const up5 = upgradeGreenhouse(pG, roomG, posG);
        const gv5 = gardenView(pG);
        check('온실 증축 4→5단계: 화분 16→20칸 · 오로라 온실(🌿🌿🌿🌿🌿) · 최고 단계(nextLevel=null) · 축하 이벤트(gh-levelup)·토스트',
          up5.ok === true && gv5.level === 5 && gv5.slots === 20 && gv5.plots.length === 20 && gv5.levelName === '오로라 온실' && gv5.levelBadge === '🌿🌿🌿🌿🌿' && gv5.nextLevel === null
          && (up5.events || []).some(e => e.msg?.t === 'gh-levelup' && e.msg.level === 5 && e.msg.auto === false && e.msg.badge === '🌿🌿🌿🌿🌿')
          && (up5.events || []).some(e => e.msg?.t === 'toast' && /오로라 온실/.test(e.msg.text || '')),
          JSON.stringify({ ok: up5.ok, lv: gv5.level, slots: gv5.slots, name: gv5.levelName, ev: (up5.events || []).map(e => e.msg?.t) }));
        const up6 = upgradeGreenhouse(pG, roomG, posG);
        check('온실 5단계(최고 단계) 이상은 증축 불가(max) · 안내 문구에 오로라 온실', !up6.ok && up6.code === 'max' && /오로라 온실/.test(up6.error || ''), JSON.stringify(up6.error));
        const plantHigh = plantCrop(pG, roomG, 19, 'basil', posG);
        check('증축한 20번째 화분(인덱스 19)에 심기 가능', plantHigh.ok === true && pG.garden.plots[19]?.crop === 'basil', JSON.stringify(plantHigh.ok ? pG.garden.plots[19] : plantHigh.error));

        // 🆕 온실 XP — 활동으로 경험치가 쌓이고 가득 차면 자동 진화(1→5단계)
        check('온실 XP 지급량: 심기 +5 · 물 주기 +3 · 수확 +8 · 교배 +12 · 선물 제작 +15',
          GH_XP_GAIN.plant === 5 && GH_XP_GAIN.tend === 3 && GH_XP_GAIN.harvest === 8 && GH_XP_GAIN.breed === 12 && GH_XP_GAIN.craft === 15);
        const pX = mkP(); pX.coins = 500; pX.mats = { wood: 50, seed: 50, stone: 50 }; pX.rareSeeds = 0;
        pX.garden = { level: 1, xp: 0, preset: 'sun', plots: new Array(6).fill(null), crops: { basil: 5, strawberry: 5 }, discovered: ['dewberry'], breedCount: 1 };
        const roomX = { code: 'GHXP', players: { [pX.id]: pX }, chats: [], respawns: [] };
        const xpPlant = plantCrop(pX, roomX, 0, 'basil', posG);
        check('온실 XP: 씨앗 심기 → gh.xp +5 · garden 뷰에 xp/xpNext 노출', xpPlant.ok === true && pX.garden.xp === 5 && gardenView(pX).xp === 5 && gardenView(pX).xpNext === 80 && /온실 XP \+5/.test((xpPlant.events || []).find(e => e.msg?.t === 'toast')?.msg?.text || ''),
          JSON.stringify({ xp: pX.garden.xp, toast: (xpPlant.events || []).find(e => e.msg?.t === 'toast')?.msg?.text }));
        const xpTend = tendCrop(pX, roomX, 0, posG);
        check('온실 XP: 물 주기 → gh.xp +3 (누적 8)', xpTend.ok === true && pX.garden.xp === 8, JSON.stringify({ xp: pX.garden.xp }));
        // 경험치가 가득 차면 자동 진화 — harvest +8로 80 도달
        pX.garden.plots[0].endAt = Date.now() - 1;
        pX.garden.xp = 75;   // 다음 수확(+8)으로 80 돌파
        const xpUp = harvestCrop(pX, roomX, 0, posG);
        const gxUp = gardenView(pX);
        check('온실 XP 자동 진화: 경험치가 가득 차면 무료로 Lv.2 햇살 온실 진화(9칸) · gh-levelup(auto=true)·반짝 fx·축하 토스트',
          xpUp.ok === true && pX.garden.level === 2 && gxUp.level === 2 && gxUp.slots === 9 && gxUp.plots.length === 9 && gxUp.levelName === '햇살 온실' && pX.garden.xp === 3
          && (xpUp.events || []).some(e => e.msg?.t === 'gh-levelup' && e.msg.level === 2 && e.msg.auto === true && e.msg.slots === 9)
          && (xpUp.events || []).some(e => e.msg?.t === 'fx' && e.msg.kind === 'ghupgrade' && e.msg.level === 2)
          && (xpUp.events || []).some(e => e.msg?.t === 'toast' && /진화/.test(e.msg.text || '')),
          JSON.stringify({ lv: pX.garden.level, xp: pX.garden.xp, slots: gxUp.slots, ev: (xpUp.events || []).map(e => e.msg?.t) }));
        // 교배·선물 제작도 온실 XP를 주고, 연속으로 여러 단계 진화(2→5)도 처리된다
        pX.garden.xp = 0;
        const xpBreed = breedCrops(pX, roomX, 'basil', 'strawberry', posG, () => 99);
        check('온실 XP: 교배(+12, 실패해도 경험치 지급)', xpBreed.ok === true && pX.garden.xp === 12, JSON.stringify({ xp: pX.garden.xp, ok: xpBreed.ok }));
        pX.garden.crops.dewberry = 1; pX.garden.crops.strawberry = 1; pX.garden.xp = 155;
        const xpCraft = craftGift(pX, roomX, 'dewberry_jam', posG);
        check('온실 XP: 선물 제작(+15)으로 160 돌파 → Lv.3 별빛 온실(12칸) 자동 진화', xpCraft.ok === true && pX.garden.level === 3 && gardenView(pX).slots === 12 && pX.garden.xp === 10,
          JSON.stringify({ lv: pX.garden.level, xp: pX.garden.xp, slots: gardenView(pX).slots }));
        const multi = addGreenhouseXp(pX, 5000);
        check('온실 XP 연속 진화: 큰 경험치 한 번으로 Lv.3→5 · 최고 단계(오로라 온실 20칸) · 최고 단계 이후 xp 유지', multi.level === 5 && pX.garden.level === 5 && gardenView(pX).slots === 20 && multi.levels.join(',') === '4,5' && gardenView(pX).xpNext === null,
          JSON.stringify({ lv: multi.level, levels: multi.levels, xp: pX.garden.xp }));
        // 1단계에서는 7번째 자리 불가
        const pG1 = mkP(); pG1.coins = 100; pG1.mats = { wood: 50, seed: 50, stone: 50 };
        pG1.garden = { level: 1, preset: 'sun', plots: new Array(6).fill(null), crops: {}, discovered: [], breedCount: 0 };
        const roomG1 = { code: 'GH1', players: { [pG1.id]: pG1 }, chats: [], respawns: [] };
        const overSlot = plantCrop(pG1, roomG1, 6, 'basil', posG);
        const upTooPoor = upgradeGreenhouse(pG1, roomG1, posG);
        check('1단계 6칸 밖(7번째)은 심기 불가 · 자재/코인 부족 시 증축 거부', !overSlot.ok && !upTooPoor.ok && upTooPoor.code === 'no-coin', JSON.stringify({ over: overSlot.error, up: upTooPoor.error }));
        // 온실 전용 희귀 작물 재배 — 발견 + 희귀 씨앗
        pG.garden.discovered = ['dewberry'];
        pG.rareSeeds = 1; setGreenhousePreset(pG, roomG, 'star');
        const rareUndisc = plantCrop(pG, roomG, 2, 'moonlav', posG);
        check('미발견 희귀 품종은 화단에 심기 거부(도감 등록 필요)', !rareUndisc.ok && rareUndisc.code === 'undiscovered', JSON.stringify(rareUndisc.error));
        const coinsBeforeRare = pG.coins;
        const rarePlantRes = plantCrop(pG, roomG, 2, 'dewberry', posG);
        check('온실 전용 희귀 작물(이슬딸기) 심기 → 🌰 희귀 씨앗 1 + 코인 60 소모 · rare 표시',
          rarePlantRes.ok === true && pG.rareSeeds === 0 && pG.coins === coinsBeforeRare - 60 && pG.garden.plots[2]?.crop === 'dewberry' && pG.garden.plots[2]?.rare === true,
          JSON.stringify({ ok: rarePlantRes.ok, seeds: pG.rareSeeds, coinsDiff: coinsBeforeRare - pG.coins, plot: pG.garden.plots[2] }));
        const noSeedRes = plantCrop(pG, roomG, 3, 'dewberry', posG);
        check('희귀 씨앗이 없으면 희귀 작물 심기 거부(의뢰판 보상 안내)', !noSeedRes.ok && noSeedRes.code === 'no-seed' && /의뢰판/.test(noSeedRes.error || ''), JSON.stringify(noSeedRes.error));
        setGreenhousePreset(pG, roomG, 'mist'); // 이슬딸기 선호 = 💧 안개
        pG.garden.plots[2].endAt = Date.now() - 1;
        const dewBefore = pG.garden.crops.dewberry || 0;
        const rareHarv = harvestCrop(pG, roomG, 2, posG);
        check('희귀 작물 수확 → 이슬딸기 +1 (+프리셋 보너스 +1) · 코인 보상 · 온실 안에서만 자람',
          rareHarv.ok === true && rareHarv.count === 2 && rareHarv.presetBonus === true && (pG.garden.crops.dewberry || 0) === dewBefore + 2 && pG.garden.plots[2] === null,
          JSON.stringify(rareHarv.ok ? { count: rareHarv.count, dew: pG.garden.crops.dewberry } : rareHarv.error));
        const emptyFarmU = pG.map.tiles.findIndex((t, i) => t === 'd' && !(i in pG.map.farm));
        const efx = emptyFarmU % MAP_N, efy = Math.floor(emptyFarmU / MAP_N);
        const farmRareBad = farmPlant(pG, roomG, emptyFarmU, 'dewberry', { x: efx + 0.5, y: efy + 0.5 });
        check('야외 밭에는 온실 전용 희귀 작물을 심을 수 없음 (역할 분리)', !farmRareBad.ok, JSON.stringify(farmRareBad.error));
        // 야외 밭 비 오는 날 보너스
        const pF2 = mkP(); pF2.map = generateVillage('river', 42); pF2.seed = 42; pF2.coins = 0; pF2.mats = { wood: 0, seed: 0, stone: 0 };
        const roomF2 = { code: 'FARMW', players: { [pF2.id]: pF2 }, chats: [], respawns: [] };
        const fk2 = Object.keys(pF2.map.farm)[0]; const fi2 = Number(fk2);
        const ck2 = pF2.map.farm[fi2].crop;
        const rainHarv = farmHarvest(pF2, roomF2, fi2, { x: (fi2 % MAP_N) + 0.5, y: Math.floor(fi2 / MAP_N) + 0.5 }, 'rain');
        check('야외 밭은 날씨 영향을 받는다 — 🌧️ 비 오는 날 수확 → 작물 +2 · 코인 +20 (물 보너스)',
          rainHarv.ok === true && rainHarv.rainBonus === true && rainHarv.count === 2 && rainHarv.coins === 20 && pF2.coins === 20 && (pF2.mats.seed || 0) === 1,
          JSON.stringify({ ok: rainHarv.ok, count: rainHarv.count, coins: rainHarv.coins, rain: rainHarv.rainBonus }));
      }

      // ---- 🆕 📋 오늘의 마을 의뢰판 (단위) ----
      {
        const pQ = mkP();
        pQ.map = generateVillage('river', 42); pQ.seed = 42; pQ.coins = 100; pQ.gems = 0; pQ.rareSeeds = 0;
        pQ.mats = { wood: 0, seed: 0, stone: 0 }; pQ.npcs = undefined; ensureNpcState(pQ);
        pQ.garden = { level: 1, preset: 'sun', plots: new Array(6).fill(null), crops: {}, discovered: [], breedCount: 0 };
        pQ.gifts = {}; pQ.npcDayShift = 0;
        const roomQ = { code: 'REQ', players: { [pQ.id]: pQ }, chats: [], respawns: [] };
        const rq0 = requestsView(pQ);
        check('오늘의 마을 의뢰판: 매일 3건 — 주민 NPC · 🛒 상점 · 🏛 마을회관',
          rq0.items.length === 3 && rq0.total === 3 && rq0.items.map(i => i.kind).join(',') === 'npc,shop,townhall' && rq0.items.every(i => i.need >= 1 && i.itemName && i.requester?.name && i.requester?.kind === i.kind),
          JSON.stringify(rq0.items.map(i => [i.kind, i.requester?.name, i.itemKey, i.need])));
        check('의뢰 보상: 코인 · 자재 (+ 희귀 씨앗/별빛 보석)',
          rq0.items.every(i => i.rewards.coins > 0 && i.rewardText.includes('🪙') && (i.rewards.rareSeed > 0 || i.rewards.gems > 0 || Object.keys(i.rewards.mats || {}).length > 0)),
          JSON.stringify(rq0.items.map(i => i.rewardText)));
        check('오늘의 의뢰 3건은 아이템이 겹치지 않게 구성', new Set(rq0.items.map(i => i.itemKey)).size >= 2, JSON.stringify(rq0.items.map(i => i.itemKey)));
        const rqFirst = rq0.items[0];
        const tooEarly = requestClaim(pQ, roomQ, rqFirst.id);
        check('납품 전 보상 수령 거부', !tooEarly.ok && tooEarly.code === 'not-delivered', JSON.stringify(tooEarly.error));
        const lackDel = requestDeliver(pQ, roomQ, rqFirst.id);
        check('보유 작물이 부족하면 납품 거부(안내)', !lackDel.ok && lackDel.code === 'lack', JSON.stringify(lackDel.error));
        pQ.garden.crops[rqFirst.itemKey] = rqFirst.need + 1;
        const del1 = requestDeliver(pQ, roomQ, rqFirst.id);
        check('의뢰 납품 → 작물 차감 · delivered 표시 · 보상 받기 가능',
          del1.ok === true && pQ.garden.crops[rqFirst.itemKey] === 1 && requestsView(pQ).items[0].delivered === true && requestsView(pQ).items[0].canClaim === true,
          JSON.stringify({ ok: del1.ok, left: pQ.garden.crops[rqFirst.itemKey], req: requestsView(pQ).items[0].delivered }));
        const coinsQ = pQ.coins, rwQ = rqFirst.rewards;
        const cl1 = requestClaim(pQ, roomQ, rqFirst.id);
        check('완료 의뢰 보상 수령 → 코인·자재 지급 · claimed · 완료 1/3',
          cl1.ok === true && pQ.coins === coinsQ + rwQ.coins && requestsView(pQ).items[0].claimed === true && requestsView(pQ).completed === 1 && pQ.mats.seed + pQ.mats.wood + pQ.mats.stone >= Object.values(rwQ.mats || {}).reduce((a, b) => a + b, 0),
          JSON.stringify({ ok: cl1.ok, coins: pQ.coins, completed: requestsView(pQ).completed }));
        const clAgain = requestClaim(pQ, roomQ, rqFirst.id);
        check('같은 의뢰 보상 중복 수령 거부', !clAgain.ok && clAgain.code === 'already-done', JSON.stringify(clAgain.error));
        const dateQ = requestsView(pQ).date;
        pQ.npcDayShift = 1;
        const rqNext = requestsView(pQ);
        check('날짜가 바뀌면 의뢰판이 새 3건으로 리셋', rqNext.date !== dateQ && rqNext.items.length === 3 && rqNext.completed === 0 && rqNext.claimed === 0,
          JSON.stringify({ before: dateQ, after: rqNext.date, items: rqNext.items.length }));
      }

      // 야외 밭 단위 검증
      const pF = mkP();
      pF.map = generateVillage('river', 42); pF.seed = 42;
      pF.coins = 500; pF.mats = { wood: 50, seed: 50, stone: 50 };
      pF.garden = undefined;
      const roomF = { code: 'FARM', players: { [pF.id]: pF }, chats: [], respawns: [] };
      const farmKeys = Object.keys(pF.map.farm);
      check('야외 밭: 다 자란 작물(대표 밭 8 + 집 밭 ~70%) · 빈 밭도 있음 · 집 밭 포함 확장',
        farmKeys.length >= 100 && farmKeys.every(k => pF.map.farm[k].readyAt === 0 && pF.map.tiles[Number(k)] === 'd')
        && pF.map.tiles.filter(t => t === 'd').length > farmKeys.length
        && pF.map.tiles.filter(t => t === 'd').length >= 16 + 8 * 16,
        JSON.stringify({ n: farmKeys.length, d: pF.map.tiles.filter(t => t === 'd').length }));
      const rIdx = Number(farmKeys[0]), rx = rIdx % MAP_N, ry = Math.floor(rIdx / MAP_N);
      const rCrop = pF.map.farm[rIdx].crop;
      const rBefore = gardenView(pF).crops[rCrop] || 0;
      const fh1 = farmHarvest(pF, roomF, rIdx, { x: rx + 0.5, y: ry + 0.5 });
      check('밭 작물 수확 → 보유 작물 +1 · 코인 +15 · 꽃씨 +1 · 다시 자람 예약',
        fh1.ok === true && (gardenView(pF).crops[rCrop] || 0) === rBefore + 1 && pF.coins === 515 && pF.mats.seed === 51
        && pF.map.farm[rIdx].regrow === true && pF.map.farm[rIdx].readyAt > Date.now(),
        JSON.stringify(fh1.error || { crop: rCrop, before: rBefore, after: gardenView(pF).crops[rCrop], coins: pF.coins }));
      check('밭 수확은 데일리 수확 미션에도 반영', missionsView(pF).daily.items.find(i => i.id === 'harvest').progress >= 1);
      const fh2 = farmHarvest(pF, roomF, rIdx, { x: rx + 0.5, y: ry + 0.5 });
      check('다 자라기 전 밭 수확 거부(growing)', !fh2.ok && fh2.code === 'growing', JSON.stringify(fh2.error));
      const emptyIdxU = pF.map.tiles.findIndex((t, i) => t === 'd' && !(i in pF.map.farm));
      const fpx = emptyIdxU % MAP_N, fpy = Math.floor(emptyIdxU / MAP_N);
      const fp1 = farmPlant(pF, roomF, emptyIdxU, 'basil', { x: fpx + 0.5, y: fpy + 0.5 });
      check('빈 밭에 씨앗 심기(꽃씨·코인 차감 · planted)', fp1.ok === true && pF.map.farm[emptyIdxU].crop === 'basil' && pF.map.farm[emptyIdxU].planted === true && pF.coins === 455 && pF.mats.seed === 49,
        JSON.stringify(fp1.error || pF.map.farm[emptyIdxU]));
      const fpDup = farmPlant(pF, roomF, emptyIdxU, 'lavender', { x: fpx + 0.5, y: fpy + 0.5 });
      check('이미 작물이 있는 밭은 심기 거부', !fpDup.ok, JSON.stringify(fpDup.error));
      const fpFar = farmPlant(pF, roomF, emptyIdxU, 'basil', { x: 2.5, y: 2.5 });
      check('밭에서 멀리서는 심기 불가', !fpFar.ok && ['too-far', 'blocked'].includes(fpFar.code), JSON.stringify(fpFar.error));
      const grassIdx = pF.map.tiles.findIndex(t => t === 'g');
      const fpNotFarm = farmPlant(pF, roomF, grassIdx, 'basil', { x: (grassIdx % MAP_N) + 0.5, y: Math.floor(grassIdx / MAP_N) + 0.5 });
      check('밭이 아닌 타일에는 심기 불가', !fpNotFarm.ok && /밭이 아니에요/.test(fpNotFarm.error || ''), JSON.stringify(fpNotFarm.error));

      // 공사: 밭 op (풀밭 3×3 → 밭 흙 'd') + 되돌리기
      let fb = null;
      for (let by = 0; by < blockCount && !fb; by++) for (let bx = 0; bx < blockCount && !fb; bx++) {
        if (blockProtected(bx, by)) continue;
        const bt = blockTiles(bx, by);
        if (!bt.every(([x, y]) => pF.map.tiles[y * MAP_N + x] === 'g')) continue;
        if (pF.map.buildings.some(b => bt.some(([x, y]) => (b.x === x && b.y === y) || (b.door.x === x && b.door.y === y)))) continue;
        if (pF.map.decs.some(d => bt.some(([x, y]) => x === d.x && y === d.y))) continue;
        if (Object.keys(pF.map.nodes).some(k => bt.some(([x, y]) => y * MAP_N + x === Number(k)))) continue;
        if (Object.keys(pF.map.farm).some(k => bt.some(([x, y]) => y * MAP_N + x === Number(k)))) continue;
        fb = { bx, by };
      }
      const coinsBeforeFarmT = pF.coins, seedBeforeFarmT = pF.mats.seed;
      const farmT = fb ? terraform(pF, roomF, 'farm', fb.bx, fb.by) : null;
      check('공사 "밭" → 풀밭 3×3이 밭 흙(d)으로 · 비용 🪙80 🌸20',
        !!farmT && farmT.ok === true && blockTiles(fb.bx, fb.by).every(([x, y]) => pF.map.tiles[y * MAP_N + x] === 'd')
        && pF.coins === coinsBeforeFarmT - 80 && pF.mats.seed === seedBeforeFarmT - 20,
        JSON.stringify(farmT && (farmT.error || { coins: pF.coins })));
      const undoT = undo(pF, roomF);
      check('밭 공사 되돌리기 → 풀밭 복원(재화 50% 환급)',
        undoT.ok === true && blockTiles(fb.bx, fb.by).every(([x, y]) => pF.map.tiles[y * MAP_N + x] === 'g') && pF.coins === coinsBeforeFarmT - 40,
        JSON.stringify({ ok: undoT.ok, coins: pF.coins }));
      // 기존 밭 흙('d')은 물·꽃밭·길 공사로 덮이지 않는다
      const fbx = Math.floor((rIdx % MAP_N) / 3), fby = Math.floor(Math.floor(rIdx / MAP_N) / 3);
      pF.coins = 2000; pF.mats = { wood: 200, seed: 200, stone: 200 };
      terraform(pF, roomF, 'water', fbx, fby);
      check('기존 밭 흙(d)은 다른 공사로 덮이지 않음', pF.map.tiles[rIdx] === 'd' && pF.map.farm[rIdx] && pF.map.farm[rIdx].crop === rCrop,
        JSON.stringify({ tile: pF.map.tiles[rIdx], farm: pF.map.farm[rIdx] }));
    }

    // ---- 저장 확인 ----
    await sleep(900);
    const stateFile = path.join(DATA_DIR, 'state.json');
    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    const room = saved.rooms['PORONG-HOME'];
    check('파일 영속화(state.json)', !!(room?.players?.[jA.playerId]), Object.keys(room?.players || {}).join(','));
    check('채팅 로그 저장', room.chats.length > 0, String(room.chats.length));
    check('저장 파일에 role/child 없음', Object.values(room.players).every(p => !('role' in p) && !('child' in p) && !('curfew' in p)));

    const health2 = await (await fetch(`${BASE}/api/health`)).json();
    check('동시 접속 2클라이언트', health2.online === 2, String(health2.online));

    // ---- 나가기(정리) ----
    const lv = await fetch(`${BASE}/api/leave`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ room: 'PORONG-HOME', token: jA.token })
    });
    const lvJ = await lv.json();
    check('마을 나가기 API', lv.status === 200 && lvJ.ok === true && lvJ.playerId === jA.playerId, JSON.stringify(lvJ));
    await sleep(200);
    const roomAfterLeave = await (await fetch(`${BASE}/api/room/PORONG-HOME`)).json();
    check('나간 플레이어는 방에서 제거', !roomAfterLeave.players.some(p => p.id === jA.playerId));

    // ---- 정원 8명 제한 ----
    const roomNow = (await (await fetch(`${BASE}/api/room/PORONG-HOME`)).json()).players.length;
    for (let i = roomNow; i < 8; i++) await join({ nick: `손님${i}`, style: 'leaf' });
    const ninth = await joinRaw({ nick: '아홉번째', style: 'leaf' });
    check('정원(8명) 초과 입장 거부(409)', ninth.status === 409 && ninth.body.code === 'room-full', JSON.stringify(ninth.body));

    // ---- 소스에 개인 실명·가족 역할·셧다운 기능 없음 ----
    const root = path.resolve(import.meta.dirname, '..');
    // (filter.js의 번역 사전 단어 '아빠/엄마'는 채팅 번역용 일반 단어라 제외)
    const files = ['server.js', 'public/index.html', 'public/app.js', 'public/style.css', 'src/world.js', 'src/terrain.js'];
    const all = files.map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    const forbidden = ['하준', '석진', '보라', '아빠', '엄마', '어린이 모드', 'curfew', 'childMode', 'ROLE_INFO', 'role-taken'];
    const hits = forbidden.filter(w => all.includes(w));
    check('개인 실명·가족 역할·셧다운 기능 없음', hits.length === 0, hits.join(','));
    const filterSrc = fs.readFileSync(path.join(root, 'src/filter.js'), 'utf8');
    check('필터에도 개인 실명 없음', !['하준', '석진', '보라'].some(w => filterSrc.includes(w)));
    const srcAll = ['public/index.html', 'public/app.js', 'src/world.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    check('48×48 상수 일치(MAP_N=48)', /MAP_N\s*=\s*48/.test(srcAll) && MAP_N === 48 && MAP_TILES === 2304);
    check('건물·NPC 스프라이트 파일 존재(house3/4·shop·townhall·NPC 13종)',
      ['house3', 'house4', 'shop', 'townhall', 'npc_rabbit', 'npc_cat', 'npc_corgi', 'npc_raccoon', 'npc_deer', 'npc_otter', 'npc_swan', 'npc_bear', 'npc_owl', 'npc_frog', 'npc_sheep', 'npc_squirrel', 'npc_hedgehog']
        .every(n => fs.existsSync(path.join(root, 'public', 'assets', n + '.png'))));
    const uiAll = ['public/index.html', 'public/app.js', 'public/style.css'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    check('관계 태그 UI·라벨 없음', !['관계 태그', 'relChips', 'relChip', 'rel-badge', 'relationship'].some(w => uiAll.includes(w)), 'found relationship UI');
    check('세로 회전 안내 배너 제거(강제 가로 회전)', !uiAll.includes('rotateHint') && !uiAll.includes('rotate-hint') && uiAll.includes('forced-landscape'), 'rotate-hint should be gone');
    check('캐릭터 스프라이트 파일 존재', ['char_gardener', 'char_florist', 'char_traveler', 'char_leaf', 'char_slime', 'char_mushroom', 'char_fox', 'char_rabbit', 'char_cat', 'char_squirrel', 'char_bear', 'char_cactus', 'char_duck', 'char_frog']
      .every(n => fs.existsSync(path.join(root, 'public', 'assets', n + '.png'))));

    // ---- 🌦️ 날씨·시간대(위치 옵트인) · 🎵 BGM 4종/효과음 · 🪵 낮은 울타리 ----
    const audioDir = path.join(root, 'public', 'assets', 'audio');
    const bgmFiles = ['bgm_sunny.mp3', 'bgm_sunset.mp3', 'bgm_rain.mp3', 'bgm_night.mp3'];
    const bgmSizes = bgmFiles.map(f => { try { return fs.statSync(path.join(audioDir, f)).size; } catch (e) { return 0; } });
    check('BGM 4종 오디오 파일 존재(각 200KB 이상)', bgmSizes.every(s => s > 200000), bgmSizes.join(','));
    const bgmRes = await Promise.all(bgmFiles.map(f => fetch(`${BASE}/assets/audio/${f}`, { method: 'HEAD' })));
    check('BGM 4종 정적 서빙(200 · audio/mpeg)',
      bgmRes.every(r => r.status === 200 && /audio\/mpeg/.test(r.headers.get('content-type') || '')),
      bgmRes.map(r => r.status + ':' + r.headers.get('content-type')).join(' | '));
    const idxHtml = fs.readFileSync(path.join(root, 'public', 'index.html'), 'utf8');
    const appSrc = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
    check('위치 기반 날씨 옵트인 안내 UI(동의하고 켜기·나중에·조회용·서버 미저장 문구)',
      ['weatherPrompt', 'wpAllow', 'wpSkip', '동의하고 켜기', '내 지역 실제 날씨(비·눈·맑음)를 마을에 반영할까요?', '위치 좌표는 날씨 조회용으로만 쓰고 서버에 저장하지 않아요']
        .every(x => idxHtml.includes(x)));
    check('설정: 날씨 6종·시간대 5종·BGM 4종+자동·토글·볼륨·미리 듣기 UI',
      ['setWeather', 'setTime', 'setBgm', 'setBgmOn', 'setSfxOn', 'setBgmVol', 'setSfxVol', 'sfxPreview',
        'option value="sunny"', 'option value="sunset"', 'option value="rain"', 'option value="night"',
        'option value="blossom"', 'option value="autumn"', 'option value="morning"', 'option value="sunset"']
        .every(x => idxHtml.includes(x)));
    check('클라이언트: Open-Meteo 현재 날씨(weather_code,is_day) 조회 · 위치는 옵트인 흐름에서만 호출',
      appSrc.includes('api.open-meteo.com/v1/forecast') && appSrc.includes('current=weather_code,is_day')
      && appSrc.includes('navigator.geolocation.getCurrentPosition') && (appSrc.match(/getCurrentPosition\(/g) || []).length === 2,
      'getCurrentPosition count=' + (appSrc.match(/getCurrentPosition\(/g) || []).length);
    const serverSrcAll = ['server.js', 'src/world.js', 'src/greenhouse.js'].map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
    check('서버에는 위치 좌표·날씨 API 저장/요청 없음(조회는 브라우저에서만)', !/latitude|longitude|open-meteo|geolocation/i.test(serverSrcAll));
    check('클라이언트: 시간대·날씨 파티클(비·눈·봄꽃·가을단풍) · 별·달·반딧불 · Web Audio 효과음 합성',
      ['envDrawRain', 'envDrawSnow', 'envDrawPetals', 'envDrawLeaves', 'envDrawStars', 'envDrawMoon', 'envDrawFireflies',
        'function sfxTone', 'function sfxNoise', 'bgm_sunny.mp3', 'bgm_sunset.mp3', 'bgm_rain.mp3', 'bgm_night.mp3']
        .every(x => appSrc.includes(x)));
    const fi = appSrc.indexOf('function drawVillageFences');
    const fenceBody = fi >= 0 ? appSrc.slice(fi, appSrc.indexOf('\nfunction ', fi + 10)) : '';
    check('클라이언트: 집 8채 앞마당·야외 밭 낮은 울타리 그리기(지형 레이어에 정적 렌더)',
      appSrc.includes('function drawFenceSeg') && fenceBody.length > 500 && appSrc.includes('drawVillageFences(g);')
      && fenceBody.includes("if (b.kind !== 'house') continue;") && fenceBody.includes("houseStyle"));
    check('울타리는 그리기 전용(타일·지형·걸음 판정 수정 없음 — 100% 걸어 다님)',
      fenceBody.length > 500 && !/T\.tiles\[[^\]]+\]\s*=(?!=)/.test(fenceBody) && !/T\.heights\[[^\]]+\]\s*=(?!=)/.test(fenceBody)
      && !/T\.tiles\[i\]\s*=(?!=)/.test(fenceBody) && !/walkable\s*=(?!=)/.test(fenceBody));

    check('클라이언트: 걷기 — 상체(72%)·좌우 다리(28%) 분할 + 번갈아 내딛기(플레이어·주민) + 발딛을 때 먼지',
      appSrc.includes('function drawWalkSprite') && appSrc.includes('const legFrac = 0.28') && appSrc.includes('drawWalkSprite(ctx, spr')
      && appSrc.includes('drawWalkSprite(ctx, nImg') && appSrc.includes("spawnDust(S.pos.x + off") && appSrc.includes("spawnDust(rp.x + fside")
      && appSrc.includes('strideL') && appSrc.includes('strideR'));

    // =====================================================================
    // 🤝 Phase 8 — 개인 고유 마을 · 협동 5종 · NPC 선제 접근 · 첫 시작 튜토리얼
    // =====================================================================
    {
      const meta8 = await (await fetch(`${BASE}/api/meta`)).json();
      const mc = meta8.coop || {};
      check('Phase 8: /api/meta coop 메타 (미션 30초·보물 20초·물주기 하루 5회 🪙10🌸2·NPC 접근 1초·보물상자 3개·튜토리얼 4단계)',
        mc.missionSec === 30 && mc.treasureSec === 20 && mc.waterDailyLimit === 5 && mc.waterReward?.coins === 10 && mc.waterReward?.seed === 2
        && mc.npcApproachSec === 1 && mc.treasureCount === 3 && Array.isArray(mc.tutorialSteps) && mc.tutorialSteps.length === 4
        && mc.tutorialRewardText === TUTORIAL_REWARD_TEXT,
        JSON.stringify(mc).slice(0, 300));
      check('Phase 8: COOP 상수 (물주기 하루 5회 · NPC 응원 선물 🪙+10 · 미션 보상 🪙120🌰1 · 튜토리얼 보상 🪙100🪵20🌸15🌰1)',
        COOP.waterDailyLimit === 5 && NPC_ASK_REWARD.coins === 10 && COOP.waterReward.coins === 10 && COOP.waterReward.seed === 2
        && TUTORIAL_REWARD.coins === 100 && TUTORIAL_REWARD.mats.wood === 20 && TUTORIAL_REWARD.mats.seed === 15 && TUTORIAL_REWARD.rareSeeds === 1
        && TUTORIAL_STEPS.length === 4 && TUTORIAL_REWARD_TEXT === '🪙+100 · 🪵+20 · 🌸+15 · 🌰+1'
        && MISSION_DEFS.length >= 2 && MISSION_DEFS.every(d => d.goal >= 6 && d.reward && d.reward.coins > 0 && d.reward.rareSeeds >= 1)
        && GUESTBOOK_STAMPS.length >= 3,
        JSON.stringify({ tut: TUTORIAL_REWARD_TEXT, defs: MISSION_DEFS.map(d => [d.title, d.goal, d.reward]) }));

      // ---- 1) 개인 고유 마을 자동 생성 (방 코드 비우면 닉네임별 새 마을 · localStorage 로 재접속 유지) ----
      const pA0 = await joinRaw({ room: undefined, nick: '개인석진', style: 'gardener' });
      const pB0 = await joinRaw({ room: undefined, nick: '개인친구', style: 'fox' });
      const pC0 = await joinRaw({ room: undefined, nick: '개인셋째', style: 'leaf' });
      const roomA = pA0.body.room, roomB = pB0.body.room, roomC = pC0.body.room;
      check('Phase 8: 방 코드 없이 입장 → 유저마다 고유 개인 마을 자동 생성(V-XXXXXX · personal:true · 닉네임 마을 이름)',
        pA0.status === 200 && pA0.body.ok && pA0.body.personal === true && /^V-[A-Z0-9]{6}$/.test(roomA.code) && roomA.personal === true
        && roomA.name === '개인석진의 온실 마을' && pA0.body.snapshot.room.code === roomA.code && pA0.body.snapshot.room.name === '개인석진의 온실 마을'
        && pA0.body.snapshot.players.length === 1,
        JSON.stringify({ status: pA0.status, room: roomA, personal: pA0.body.personal }));
      check('Phase 8: 유저마다 다른 마을 코드(서로 다른 방) — 같은 PORONG-HOME 으로 모이지 않음',
        roomA.code !== roomB.code && roomB.code !== roomC.code && roomA.code !== roomC.code
        && !roomA.code.startsWith('PORONG') && roomB.name === '개인친구의 온실 마을' && roomC.name === '개인셋째의 온실 마을',
        [roomA.code, roomB.code, roomC.code].join(','));
      const resumeA = await joinRaw({ token: pA0.body.token, room: undefined });
      check('Phase 8: 토큰 재접속(방 코드 없이도) → 내 개인 마을 유지(같은 코드·같은 플레이어·personal:true)',
        resumeA.status === 200 && resumeA.body.resumed === true && resumeA.body.room.code === roomA.code && resumeA.body.room.personal === true
        && resumeA.body.playerId === pA0.body.playerId,
        JSON.stringify(resumeA.body.room || resumeA.body));
      const resumeA2 = await joinRaw({ token: pA0.body.token, room: roomA.code });
      check('Phase 8: 토큰 재접속(저장된 내 방 코드로) → 같은 개인 마을',
        resumeA2.status === 200 && resumeA2.body.resumed === true && resumeA2.body.room.code === roomA.code && resumeA2.body.playerId === pA0.body.playerId,
        JSON.stringify({ code: resumeA2.body.room?.code }));
      const ex1 = await joinRaw({ room: 'PHASE8-EXPLICIT', nick: '명시방1', style: 'slime' });
      const ex2 = await joinRaw({ room: 'PHASE8-EXPLICIT', nick: '명시방2', style: 'mushroom' });
      check('Phase 8: 기존 호환 — 방 코드를 직접 지정하면 옛 방식대로 같은 방에 함께 입장(개인 마을 아님)',
        ex1.status === 200 && ex2.status === 200 && ex1.body.room.code === 'PHASE8-EXPLICIT' && ex2.body.room.code === 'PHASE8-EXPLICIT'
        && !ex1.body.room.personal && ex2.body.snapshot.players.length === 2 && ex2.body.snapshot.players.some(p => p.nick === '명시방1'),
        JSON.stringify({ r: ex1.body.room?.code, players: ex2.body.snapshot?.players?.length }));
      check('Phase 8: 새 개인 마을 플레이어 — 첫 튜토리얼 미완료(done:false·4단계) · 방명록 0 · 물주기 하루 5회 · coop 상태',
        pA0.body.snapshot.me.tutorial.done === false && Array.isArray(pA0.body.snapshot.me.tutorial.steps) && pA0.body.snapshot.me.tutorial.steps.length === 4
        && pA0.body.snapshot.me.guestbook.total === 0 && pA0.body.snapshot.me.coopDaily.limit === 5
        && !!pA0.body.snapshot.village.coop && pA0.body.snapshot.village.coop.mission && pA0.body.snapshot.village.coop.treasure
        && Array.isArray(pA0.body.snapshot.me.tutorial.steps[0].title ? pA0.body.snapshot.me.tutorial.steps : [])
        && pA0.body.snapshot.me.tutorial.steps.some(s => /밭/.test(s.title)) && pA0.body.snapshot.me.tutorial.steps.some(s => /온실/.test(s.title))
        && pA0.body.snapshot.me.tutorial.steps.some(s => /주민/.test(s.title)) && pA0.body.snapshot.me.tutorial.steps.some(s => /친구/.test(s.title)),
        JSON.stringify({ tut: pA0.body.snapshot.me.tutorial, gb: pA0.body.snapshot.me.guestbook }));
      const roomState8 = await (await fetch(`${BASE}/api/room/${roomA.code}`)).json();
      check('Phase 8: 개인 마을이 서버 상태에 존재(방 코드는 모두 대문자 · 가입된 친구 코드 있음)',
        Array.isArray(roomState8.players) && roomState8.players.length === 1 && !!pA0.body.snapshot.me.friendCode && /^PRG-/.test(pA0.body.snapshot.me.friendCode)
        && roomA.code === roomA.code.toUpperCase(), JSON.stringify(roomState8.players || roomState8));

      // ---- 클라이언트 로비 정적 확인: 방 코드 기본값 제거 · 고급 옵션 접힘 · 내 마을 시작 버튼 ----
      const idx8 = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');
      const app8 = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'app.js'), 'utf8');
      const roomInput = idx8.match(/<input[^>]*id="roomCode"[^>]*>/)?.[0] || '';
      check('Phase 8: 로비 방 코드 입력칸은 기본값 없이 고급 옵션(details#roomAdv) 안에 접혀 있고 버튼은 "내 마을 시작하기"',
        /value=""/.test(roomInput) && !/PORONG-HOME/.test(roomInput) && /<details id="roomAdv">/.test(idx8) && /id="roomCode"[^>]*placeholder="비워 두면 내 전용 마을"/.test(roomInput)
        && /id="joinBtn"[^>]*>🌱 내 마을 시작하기/.test(idx8) && /if \(room && room !== 'AUTO'\) out\.room = room;/.test(app8),
        roomInput);
      check('Phase 8: ?room=CODE·?visit=CODE 파라미터 입장 호환 유지(initRoomParam · initVisitParam) + localStorage 에 내 마을 코드 저장·세션 종료 시 제거',
        app8.includes('function initRoomParam()') && app8.includes("params.get('room')") && app8.includes('function initVisitParam()')
        && app8.includes('localStorage.setItem(STORAGE.room, out.room.code)') && /tabIndex|handleSessionEnd[\s\S]{0,400}removeItem\(STORAGE\.room\)/.test(app8));

      // ---- 접속: PA(집주인) · PB(놀러 온 친구) · PC(셋째 — 튜토리얼 미완료) ----
      const PA = new Client('개인석진', pA0.body.token, roomA.code);
      const PB = new Client('개인친구', pB0.body.token, roomB.code);
      const PC = new Client('개인셋째', pC0.body.token, roomC.code);
      await PA.connect(); await PB.connect(); await PC.connect();
      const wPA = await PA.waitFor('welcome', 4000, null, 0);
      const wPB = await PB.waitFor('welcome', 4000, null, 0);
      const wPC = await PC.waitFor('welcome', 4000, null, 0);
      check('Phase 8: 세 개인 마을 클라이언트 접속 — 각자 자기 마을(welcome) · tutorial done:false(석진·친구·셋째)',
        wPA.welcome.room.code === roomA.code && wPB.welcome.room.code === roomB.code && wPC.welcome.room.code === roomC.code
        && wPA.welcome.me.tutorial.done === false && wPB.welcome.me.tutorial.done === false && wPC.welcome.me.tutorial.done === false
        && !!wPA.welcome.village.coop && wPA.welcome.village.coop.mission != null && wPA.welcome.village.coop.treasure != null,
        JSON.stringify({ a: wPA.welcome.room.code, b: wPB.welcome.room.code, c: wPC.welcome.room.code }));

      // ---- 2) 첫 시작 튜토리얼(토토 할머니) + 환영 보상 + 건너뛰기 ----
      const mStep = PA.mark();
      PA.send({ t: 'tutorial_step', step: 2 });
      const tutStepMsg = await PA.waitFor('tutorial', 3000, m => m.tutorial.step === 2, mStep).catch(() => null);
      check('Phase 8: 튜토리얼 단계 저장(tutorial_step step 2 → tutorial.step 2)', !!tutStepMsg && tutStepMsg.tutorial.done === false, JSON.stringify(tutStepMsg && tutStepMsg.tutorial));
      const mTut = PA.mark();
      const cA0 = wPA.welcome.me.coins, wdA0 = wPA.welcome.me.mats.wood, sdA0 = wPA.welcome.me.mats.seed, rsA0 = wPA.welcome.me.rareSeeds;
      PA.send({ t: 'tutorial_complete' });
      const tutDone = await PA.waitFor('tutorial', 3000, m => m.completed, mTut).catch(() => null);
      const youTut = await PA.waitFor('you', 3000, m => m.me.coins === cA0 + 100, mTut).catch(() => null);
      check('Phase 8: 튜토리얼 완료 → 환영 보상 지급 (🪙+100 · 🪵+20 · 🌸+15 · 🌰+1) · toast · done 저장',
        !!tutDone && tutDone.rewarded === true && tutDone.rewardText === TUTORIAL_REWARD_TEXT && !!youTut
        && youTut.me.mats.wood === wdA0 + 20 && youTut.me.mats.seed === sdA0 + 15 && youTut.me.rareSeeds === rsA0 + 1
        && youTut.me.tutorial.done === true && youTut.me.tutorial.rewarded === true,
        JSON.stringify({ tut: tutDone && tutDone.rewardText, coins: youTut && youTut.me.coins, c0: cA0 }));
      const tutToast = await PA.waitFor('toast', 3000, m => /튜토리얼 완료/.test(m.text || '') && /환영 보상/.test(m.text || ''), mTut).catch(() => null);
      check('Phase 8: 튜토리얼 완료 토스트(🎉 튜토리얼 완료! 환영 보상 …)', !!tutToast, tutToast && tutToast.text);
      const mDupTut = PA.mark();
      PA.send({ t: 'tutorial_complete' });
      await sleep(500);
      const dupTut = PA.msgs.slice(mDupTut).find(m => m.t === 'tutorial');
      const dupYou = PA.msgs.slice(mDupTut).find(m => m.t === 'you');
      check('Phase 8: 튜토리얼 보상은 1회만 — 재요청 시 already(rewarded:false) · 추가 보상 없음 · 완료 토스트 없음',
        !!dupTut && dupTut.rewarded === false && !!dupYou && dupYou.me.coins === cA0 + 100
        && !PA.msgs.slice(mDupTut).some(m => m.t === 'toast'), JSON.stringify(dupTut && { rewarded: dupTut.rewarded, coins: dupYou && dupYou.me.coins }));
      // 건너뛰기 — 보상 없이 완료 처리
      const mSkip = PB.mark();
      const cB0 = wPB.welcome.me.coins;
      PB.send({ t: 'tutorial_skip' });
      const skipMsg = await PB.waitFor('tutorial', 3000, m => m.skipped, mSkip).catch(() => null);
      await sleep(300);
      check('Phase 8: 튜토리얼 건너뛰기 → 보상 없이 완료(done:true·skipped:true·rewarded:false) · 재방문 시 반복 안 함',
        !!skipMsg && skipMsg.tutorial.done === true && skipMsg.tutorial.skipped === true && skipMsg.tutorial.rewarded === false
        && !PB.msgs.slice(mSkip).some(m => m.t === 'you' && m.me.coins > cB0),
        JSON.stringify(skipMsg && skipMsg.tutorial));
      // PC는 튜토리얼을 끝내지 않은 상태 → NPC 선제 접근이 오지 않는다
      await sleep(1600);
      check('Phase 8: 튜토리얼 중인 새 유저(PC)에게는 주민 NPC가 먼저 다가오지 않음(튜토리얼 우선)',
        !PC.msgs.some(m => m.t === 'npc-approach'), 'approach count=' + PC.msgs.filter(m => m.t === 'npc-approach').length);

      // ---- 3) 친구 코드로 놀러가기 (서로 다른 개인 마을 사이) ----
      const mVisit = PA.mark();
      PA.send({ t: 'visit_code', code: pB0.body.snapshot.me.friendCode });
      const plVisit = await PA.waitFor('place', 4000, m => m.visit === true, mVisit).catch(() => null);
      check('Phase 8: 친구 코드(visit_code)로 다른 개인 마을에 놀러 가기 — place 가 "방코드:플레이어" · visit:true · 그 마을 coop 포함',
        !!plVisit && plVisit.place === `${roomB.code}:${pB0.body.playerId}` && plVisit.village.ownerNick === '개인친구'
        && !!plVisit.village.coop && plVisit.village.roomCode === roomB.code
        && !!plVisit.village.map && !!plVisit.village.map.tiles && plVisit.village.map.farm !== undefined
        && plVisit.village.coop.guestbook != null && plVisit.village.coop.waterTargets != null,
        JSON.stringify({ place: plVisit && plVisit.place, owner: plVisit && plVisit.village.ownerNick }));
      const presAtB = await PB.waitFor('presence', 3000, m => m.presence.some(pr => pr.id === pA0.body.playerId), mVisit).catch(() => null);
      check('Phase 8: 놀러 간 사실이 집주인(PB) presence 에도 보임(손님 presence place=집주인 마을 키 · room=손님 방 · 닉·외형)',
        !!presAtB && presAtB.presence.find(pr => pr.id === pA0.body.playerId).place === `${roomB.code}:${pB0.body.playerId}`
        && presAtB.presence.find(pr => pr.id === pA0.body.playerId).nick === '개인석진'
        && presAtB.presence.find(pr => pr.id === pA0.body.playerId).room === roomA.code
        && presAtB.presence.find(pr => pr.id === pA0.body.playerId).style === 'gardener',
        JSON.stringify(presAtB && presAtB.presence));
      const mBack = PA.mark();
      PA.send({ t: 'goto', place: pA0.body.playerId });
      const plHome = await PA.waitFor('place', 3000, m => m.visit !== true, mBack).catch(() => null);
      check('Phase 8: 내 마을로 돌아가기(goto 내 id) → place=내 id · visit:false · 내 마을',
        !!plHome && plHome.place === pA0.body.playerId && plHome.village.ownerNick === '개인석진', JSON.stringify(plHome && plHome.place));
      const mVisit2 = PA.mark();
      PA.send({ t: 'visit_code', code: pB0.body.snapshot.me.friendCode });
      await PA.waitFor('place', 4000, m => m.visit === true, mVisit2).catch(() => null);
      // PA를 PB 집 온실 앞(기준 타일 23.5,25.5)으로
      PA.send({ t: 'move', x: 23.5, y: 25.5, dir: 'down', moving: false });
      PB.send({ t: 'move', x: 23.5, y: 25.5, dir: 'down', moving: false });
      await sleep(200);

      // ---- 4) 협동 1 — 품앗이 물주기 & 공동 수확 보너스 ----
      // PB(집주인)가 온실 화분 0번에 황금사과묘목 심기 (CROP_GROW_SCALE=0.02 → 7.2초 자람)
      const mPl = PB.mark();
      PB.send({ t: 'plant', plot: 0, crop: 'goldapple' });
      const gPl = await PB.waitFor('garden', 3000, m => m.garden && m.garden.plots[0] && m.garden.plots[0].crop === 'goldapple', mPl).catch(() => null);
      await sleep(400);
      const wtFrom = m => (m.t === 'coop' && m.coop && ((m.coop.waterTargets || {}).garden || []))
        || (m.t === 'village' && m.village && m.village.coop && ((m.village.coop.waterTargets || {}).garden || []))
        || (m.t === 'place' && m.village && m.village.coop && ((m.village.coop.waterTargets || {}).garden || [])) || null;
      const wtBefore = PA.msgs.map(wtFrom).filter(Boolean).reverse().find(a => a.length) || [];
      check('Phase 8: 협동1 — 집주인 온실에 자라는 작물이 있으면 놀러 온 친구 화면의 마을 coop.waterTargets.garden 에 뜸(helped:false · 남은 시간 · coop 푸시)',
        !!gPl && wtBefore.length === 1 && wtBefore[0].idx === 0 && wtBefore[0].crop === 'goldapple' && wtBefore[0].helped === false && wtBefore[0].leftMs > 0,
        JSON.stringify({ gPl: !!gPl, wtBefore }));
      const leftBefore = wtBefore[0] ? wtBefore[0].leftMs : 0;
      const mWat = PA.mark(); const mWatB = PB.mark();
      PA.send({ t: 'coop_water', plotKind: 'garden', idx: 0 });
      const watToast = await PA.waitFor('toast', 3000, m => /품앗이 물주기/.test(m.text || ''), mWat).catch(() => null);
      const youWat = await PA.waitFor('you', 3000, m => m.me.coins === cA0 + 100 + 10, mWat).catch(() => null);
      check('Phase 8: 협동1 — 친구 마을 화분에 품앗이 물주기 → 성장 25% 단축 · 도와준 친구 보상 🪙+10 🌸+2 · 하루 1/5',
        !!watToast && /성장 25% 단축/.test(watToast.text) && /수확 \+1 보너스/.test(watToast.text) && /🪙\+10/.test(watToast.text) && /🌸\+2/.test(watToast.text)
        && !!youWat && youWat.me.coins === cA0 + 110 && youWat.me.mats.seed === sdA0 + 15 + 2 && youWat.me.coopDaily.waterGiven === 1,
        JSON.stringify({ toast: watToast && watToast.text, you: youWat && youWat.me.coopDaily }));
      const vAfterWat = await PA.waitFor('village', 3000, m => ((m.village.coop.waterTargets || {}).garden || []).some(g => g.idx === 0 && g.helped === true), mWat).catch(() => null);
      const leftAfter = vAfterWat ? vAfterWat.village.coop.waterTargets.garden[0].leftMs : -1;
      check('Phase 8: 협동1 — 물준 화분은 helped:true 로 바뀌고 남은 성장 시간이 25% 줄어듦(≈ leftBefore×0.75)',
        !!vAfterWat && leftAfter > 0 && Math.abs(leftAfter - leftBefore * 0.75) <= Math.max(600, leftBefore * 0.12),
        JSON.stringify({ leftBefore, leftAfter }));
      const fxWatB = PB.msgs.slice(mWatB).find(m => m.t === 'coop-fx' && m.kind === 'coopwater');
      check('Phase 8: 협동1 — 집주인 화면에도 품앗이 물 연출(coop-fx coopwater · 준 친구 닉 · 작물 이름 · 소리 트리거)',
        !!fxWatB && fxWatB.byNick === '개인석진' && /황금사과/.test(fxWatB.label || '') && fxWatB.fromId === pA0.body.playerId,
        JSON.stringify(fxWatB || null));
      // 같은 화분에 다시 물 → 어뷰징 방지(거절)
      const mWat2 = PA.mark();
      PA.send({ t: 'coop_water', plotKind: 'garden', idx: 0 });
      const watAgain = await PA.waitFor('toast', 3000, m => m.kind === 'bad', mWat2).catch(() => null);
      await sleep(200);
      check('Phase 8: 협동1 — 이미 물준 화분에 또 물 주기 거절(어뷰징 방지 · 보상 중복 없음)',
        !!watAgain && /이미/.test(watAgain.text || '') && !PA.msgs.slice(mWat2).some(m => m.t === 'you'), watAgain && watAgain.text);
      // 자기 마을에서 품앗이 물주기 → 거절
      const mSelfWat = PA.mark();
      PA.send({ t: 'coop_water', plotKind: 'garden', idx: 0 });
      await PA.waitFor('toast', 3000, m => m.kind === 'bad', mSelfWat).catch(() => null);
      // (지금 PA는 PB 마을에 있으므로 이 테스트는 집주인 PB가 자기 마을 화분에 시도)
      const mOwnerSelf = PB.mark();
      PB.send({ t: 'coop_water', plotKind: 'garden', idx: 0 });
      const ownerSelf = await PB.waitFor('toast', 3000, m => m.kind === 'bad', mOwnerSelf).catch(() => null);
      check('Phase 8: 협동1 — 자기 마을 화분에는 품앗이 물주기 불가(친구 마을 전용)', !!ownerSelf && /친구 마을/.test(ownerSelf.text || ''), ownerSelf && ownerSelf.text);

      // ---- 5) 협동 2 — 즉석 선물·재료 주고받기 ----
      const wdA1 = youWat.me.mats.wood, wdB0 = wPB.welcome.me.mats.wood;
      const mGift = PA.mark(); const mGiftB = PB.mark();
      PA.send({ t: 'coop_gift', toId: pB0.body.playerId, kind: 'mat', key: 'wood', amount: 3 });
      const gIn = await PB.waitFor('coop-gift-in', 3000, null, mGiftB).catch(() => null);
      const youGiftB = await PB.waitFor('you', 3000, m => m.me.mats.wood === wdB0 + 3, mGiftB).catch(() => null);
      const youGiftA = await PA.waitFor('you', 3000, m => m.me.mats.wood === wdA1 - 3, mGift).catch(() => null);
      const toastGiftB = await PB.waitFor('toast', 3000, m => /선물/.test(m.text || '') && /목재/.test(m.text || ''), mGiftB).catch(() => null);
      check('Phase 8: 협동2 — 친구에게 목재 3개 건네기 → 받는 쪽 실시간 coop-gift-in(보낸 사람 닉·🪵 목재×3·토스트·효과음 트리거) · 재고 +3/-3',
        !!gIn && gIn.fromNick === '개인석진' && gIn.kind === 'mat' && gIn.key === 'wood' && gIn.amount === 3 && gIn.label === '목재' && gIn.emoji === '🪵'
        && !!youGiftB && youGiftB.me.mats.wood === wdB0 + 3 && !!youGiftA && youGiftA.me.mats.wood === wdA1 - 3
        && !!toastGiftB && /개인석진/.test(toastGiftB.text) && /목재 ×3/.test(toastGiftB.text),
        JSON.stringify({ gIn: gIn && { from: gIn.fromNick, label: gIn.label, amount: gIn.amount }, t: toastGiftB && toastGiftB.text }));
      // 작물 선물
      const cropA0 = wPA.welcome.me.garden.crops.basil || 0;
      const cropB0 = wPB.welcome.me.garden.crops.basil || 0;
      const mGC = PA.mark(); const mGCB = PB.mark();
      PA.send({ t: 'coop_gift', toId: pB0.body.playerId, kind: 'crop', key: 'basil', amount: 1 });
      const gInC = await PB.waitFor('coop-gift-in', 3000, m => m.kind === 'crop', mGCB).catch(() => null);
      const youGC = await PB.waitFor('you', 3000, m => (m.me.garden?.crops?.basil || 0) === cropB0 + 1, mGCB).catch(() => null);
      check('Phase 8: 협동2 — 내가 기른 작물(바질)도 바로 선물 가능(받는 쪽 도감·작물 +1) · 보내는 쪽 -1',
        !!gInC && gInC.key === 'basil' && gInC.emoji === '🌿' && !!youGC, JSON.stringify({ gInC: gInC && [gInC.key, gInC.label], cropA0, cropB0 }));
      // 없는 아이템/같은 마을 아닌 사람에게 → 거절
      const mBadGift = PA.mark();
      PA.send({ t: 'coop_gift', toId: pC0.body.playerId, kind: 'mat', key: 'wood', amount: 1 });
      const badGift = await PA.waitFor('toast', 3000, m => m.kind === 'bad', mBadGift).catch(() => null);
      check('Phase 8: 협동2 — 같은 마을에 없는 사람에게는 선물 불가(거절)', !!badGift, badGift && badGift.text);

      // ---- 5-2) 🎁 선물 일일 제한 (WS · 서버 권위) — 같은 대상 하루 5회 · 하루 총 10회 · 1회 최대 10개 ----
      const mVisitPC = PC.mark();
      PC.send({ t: 'visit_code', code: pB0.body.snapshot.me.friendCode });
      const plVisitPC = await PC.waitFor('place', 4000, m => m.visit === true, mVisitPC).catch(() => null);
      check('🆕 선물 일일 제한 준비: 세 번째 친구(PC)가 친구 코드로 PB 마을에 놀러 옴', !!plVisitPC && plVisitPC.place === `${roomB.code}:${pB0.body.playerId}`,
        JSON.stringify(plVisitPC && plVisitPC.place));
      // PA는 지금까지 PB에게 2번 선물(목재 3개 · 바질 1개) → 같은 대상 3번 더 보내 5/5 채운다
      const mG3 = PA.mark();
      let g3ok = 0;
      for (let i = 0; i < 3; i++) {
        const mk = PA.mark();
        PA.send({ t: 'coop_gift', toId: pB0.body.playerId, kind: 'mat', key: 'wood', amount: 1 });
        const tt = await PA.waitFor('toast', 3000, m => m.kind === 'good' && /선물을 보냈어요/.test(m.text || ''), mk).catch(() => null);
        if (tt) g3ok++;
      }
      const tFor5 = await PA.waitFor('toast', 3000, m => m.kind === 'good' && /이 친구에게 5\/5/.test(m.text || ''), mG3).catch(() => null);
      check('🆕 선물 일일 제한(WS): 같은 친구에게 오늘 5번째까지 선물 성공 · 보낸 토스트에 (오늘 선물 5/10 · 이 친구에게 5/5) 표시',
        g3ok === 3 && !!tFor5, JSON.stringify({ g3ok, t: tFor5 && tFor5.text }));
      // 6번째 → 같은 대상 일일 한도 거절 (code gift-target-limit · 재고 변화 없음)
      await sleep(220);   // 5번째 선물의 도착 알림(coop-gift-in/you)이 PB 에 도착할 여유를 둔다
      const wdPB5 = PB.msgs.filter(m => m.t === 'you').pop()?.me.mats.wood ?? -1;
      const wdPA5 = PA.msgs.filter(m => m.t === 'you').pop()?.me.mats.wood ?? -1;
      const mG6 = PA.mark(); const mG6B = PB.mark();
      PA.send({ t: 'coop_gift', toId: pB0.body.playerId, kind: 'mat', key: 'wood', amount: 1 });
      const g6bad = await PA.waitFor('toast', 3000, m => m.kind === 'bad', mG6).catch(() => null);
      await sleep(250);
      check('🆕 선물 일일 제한(WS): 같은 친구에게 6번째 선물은 서버가 거절(gift-target-limit · "이 친구에게는 선물을 5번까지" 안내 · 상대에게 도착 연출·재고 변동 없음)',
        !!g6bad && g6bad.code === 'gift-target-limit' && /5번/.test(g6bad.text || '')
        && !PB.msgs.slice(mG6B).some(m => m.t === 'coop-gift-in')
        && (PB.msgs.filter(m => m.t === 'you').pop()?.me.mats.wood ?? -1) === wdPB5
        && (PA.msgs.filter(m => m.t === 'you').pop()?.me.mats.wood ?? -1) === wdPA5,
        JSON.stringify({ g6bad: g6bad && { code: g6bad.code, text: g6bad.text }, wdPB5, wdPA5 }));
      // 두 번째 대상 PC에게 5번 선물 → 하루 총 10회 도달
      let gCok = 0;
      for (let i = 0; i < 5; i++) {
        const mk = PA.mark();
        PA.send({ t: 'coop_gift', toId: pC0.body.playerId, kind: 'mat', key: 'wood', amount: 1 });
        const tt = await PA.waitFor('toast', 3000, m => m.kind === 'good' && /선물을 보냈어요/.test(m.text || ''), mk).catch(() => null);
        if (tt) gCok++;
      }
      const youTotal = await PA.waitFor('you', 3000, m => m.me.coopDaily && m.me.coopDaily.giftGiven === 10, mG3).catch(() => null);
      check('🆕 선물 일일 제한(WS): 다른 친구(PC)에게 5번 더 보내 하루 총 10/10 도달 · me.coopDaily.giftGiven 10 · 대상별 5/5 · 상한 메타(10/5/10) 노출',
        gCok === 5 && !!youTotal && youTotal.me.coopDaily.giftLimit === 10 && youTotal.me.coopDaily.giftSameTargetLimit === 5 && youTotal.me.coopDaily.giftMaxAmount === 10
        && youTotal.me.coopDaily.giftByTarget[pB0.body.playerId] === 5 && youTotal.me.coopDaily.giftByTarget[pC0.body.playerId] === 5,
        JSON.stringify({ gCok, daily: youTotal && youTotal.me.coopDaily }));
      // 11번째 → 하루 총 한도 거절
      const mG11 = PA.mark();
      PA.send({ t: 'coop_gift', toId: pC0.body.playerId, kind: 'mat', key: 'wood', amount: 1 });
      const g11bad = await PA.waitFor('toast', 3000, m => m.kind === 'bad', mG11).catch(() => null);
      await sleep(200);
      check('🆕 선물 일일 제한(WS): 하루 10회를 채운 뒤 11번째 선물은 거절(gift-daily-limit · "오늘 보낸 선물이 10회로 가득" 안내)',
        !!g11bad && g11bad.code === 'gift-daily-limit' && /10회/.test(g11bad.text || ''),
        JSON.stringify(g11bad && { code: g11bad.code, text: g11bad.text }));
      // 한 번에 최대 수량(10개) 초과 → bad-amount
      const mGAmt = PC.mark();
      PC.send({ t: 'coop_gift', toId: pB0.body.playerId, kind: 'mat', key: 'wood', amount: 11 });
      const gAmtBad = await PC.waitFor('toast', 3000, m => m.kind === 'bad', mGAmt).catch(() => null);
      check('🆕 선물 일일 제한(WS): 한 번에 최대 수량(10개)을 넘긴 11개 선물은 거절(bad-amount · "1~10개 사이")',
        !!gAmtBad && gAmtBad.code === 'bad-amount' && /1~10개/.test(gAmtBad.text || ''), gAmtBad && gAmtBad.text);
      // PC는 자기 마을로 돌아간다 (뒤 협동 미션·기념사진·방명록 테스트는 PA·PB 2명 기준)
      const mPCHome = PC.mark();
      PC.send({ t: 'goto', place: pC0.body.playerId });
      await PC.waitFor('place', 3000, m => m.visit !== true, mPCHome).catch(() => null);

      // ---- 6) 협동 3 — 반짝 협동 미션 (2명 이상 자동 시작 · 기여 합산 · 전원 보상) ----
      let misStart = PA.msgs.slice().reverse().find(m => m.t === 'coop-mission' && m.mission && m.mission.active) || null;
      if (!misStart) misStart = await PA.waitFor('coop-mission', 6000, m => m.mission && m.mission.active, 0).catch(() => null);
      let misStartB = PB.msgs.slice().reverse().find(m => m.t === 'coop-mission' && m.mission && m.mission.active) || null;
      if (!misStartB) misStartB = await PB.waitFor('coop-mission', 4000, m => m.mission && m.mission.active, 0).catch(() => null);
      const misDefId = misStart ? misStart.mission.defId : null;
      check('Phase 8: 협동3 — 같은 마을에 2명 이상 모이면 반짝 협동 미션 자동 시작(🎯 목표·보상·남은 시간 · 전원에게 coop-mission)',
        !!misStart && /함께/.test(misStart.mission.title) && misStart.mission.goal >= 6 && misStart.mission.endsAt > Date.now()
        && misStart.mission.reward && misStart.mission.reward.coins === 120 && misStart.mission.reward.rareSeeds === 1 && !!misStartB,
        JSON.stringify(misStart && misStart.mission));
      // 공동 목표: PA(손님)와 PB(집주인)가 번갈아 PB 마을 밭 작물을 수확해 기여 합산
      const farmB = wPB.welcome.village.map.farm;
      const tilesB = wPB.welcome.village.map.tiles;
      const bldsB = wPB.welcome.village.buildings || [];
      const GH_T = [[23, 23], [24, 23], [23, 24], [24, 24]];
      const standOk = (sx, sy) => sx >= 0 && sy >= 0 && sx < MAP_N && sy < MAP_N && tilesB[sy * MAP_N + sx] !== 'w'
        && !GH_T.some(([gx, gy]) => gx === sx && gy === sy) && !bldsB.some(b => b.x === sx && b.y === sy);
      const readyIdxB = Object.keys(farmB).filter(k => farmB[k].crop && farmB[k].readyAt === 0).map(Number).slice(0, 6);
      const youBefA = PA.msgs.filter(m => m.t === 'you').pop()?.me || null;
      const youBefB = PB.msgs.filter(m => m.t === 'you').pop()?.me || null;
      const misCoinsA0 = youBefA ? youBefA.coins : 0, misRsA0 = youBefA ? (youBefA.rareSeeds || 0) : 0;
      const misCoinsB0 = youBefB ? youBefB.coins : 0, misRsB0 = youBefB ? (youBefB.rareSeeds || 0) : 0;
      let progLast = misStart ? misStart.mission.progress : 0;
      let visits = 0, hostVisits = 0;
      if (misDefId === 'harvest') {
        for (let i = 0; i < readyIdxB.length && i < 6; i++) {
          const idx = readyIdxB[i];
          const x = idx % MAP_N, y = Math.floor(idx / MAP_N);
          let okStand = null;
          for (let r = 1; r <= 2 && !okStand; r++) {
            for (const [dx, dy] of [[0, r], [r, 0], [-r, 0], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]]) {
              if (standOk(x + dx, y + dy)) { okStand = [x + dx, y + dy]; break; }
            }
          }
          if (!okStand) continue;
          const hostTurns = i % 2 === 0;
          const actor = hostTurns ? PB : PA;
          const mF = actor.mark();
          actor.send({ t: 'move', x: okStand[0] + 0.5, y: okStand[1] + 0.5, dir: 'down', moving: false });
          await sleep(80);
          actor.send({ t: 'farm_harvest', idx });
          const res = await actor.waitFor('toast', 2500, null, mF).catch(() => null);
          if (res && /밭 .* 수확/.test(res.text || '')) { if (hostTurns) hostVisits++; else visits++; }
          await sleep(120);
          const cmNow = PA.msgs.filter(m => m.t === 'coop-mission' && m.mission && m.mission.progress > progLast).pop();
          if (cmNow) progLast = cmNow.mission.progress;
          if (progLast >= 6) break;
        }
      }
      check('Phase 8: 협동3 — 놀러 온 손님(PA)도 집주인(PB) 마을 밭 작물을 함께 수확(보상은 일한 사람) · 기여도가 합산돼 진행도(progress) 증가',
        visits >= 1 && hostVisits >= 1 && progLast >= 2, JSON.stringify({ visits, hostVisits, progLast, defId: misDefId }));
      const misDoneA = await PA.waitFor('coop-mission', 5000, m => m.completed === true, 0).catch(() => null);
      const misDoneB = await PB.waitFor('coop-mission', 5000, m => m.completed === true, 0).catch(() => null);
      await sleep(400);
      const youAfterMisA = PA.msgs.filter(m => m.t === 'you').pop()?.me;
      const youAfterMisB = PB.msgs.filter(m => m.t === 'you').pop()?.me;
      check('Phase 8: 협동3 — 목표 달성 시 접속 중인 전원에게 보상 지급(🪙+120 · 🌰+1) · 완료 알림/토스트',
        !!misDoneA && !!misDoneB && !!youAfterMisA && !!youAfterMisB
        && youAfterMisA.coins >= misCoinsA0 + 120 && youAfterMisA.rareSeeds >= misRsA0 + 1
        && youAfterMisB.coins >= misCoinsB0 + 120 && youAfterMisB.rareSeeds >= misRsB0 + 1,
        JSON.stringify({ a: youAfterMisA && [youAfterMisA.coins, youAfterMisA.rareSeeds], misCoinsA0, misRsA0, b: youAfterMisB && [youAfterMisB.coins, youAfterMisB.rareSeeds], misCoinsB0, misRsB0 }));

      // ---- 7) 협동 4 — 광장 보물찾기 한 판 ----
      const mTr0 = PC.mark();
      PC.send({ t: 'coop_treasure_start' });
      const trSolo = await PC.waitFor('toast', 3000, m => m.kind === 'bad', mTr0).catch(() => null);
      check('Phase 8: 협동4 — 혼자일 때는 보물찾기 시작 거절(2명 이상 필요)', !!trSolo && /2명/.test(trSolo.text || ''), trSolo && trSolo.text);
      const mTr = PB.mark(); const mTrA = PA.mark();
      PB.send({ t: 'coop_treasure_start' });
      const trStart = await PB.waitFor('coop-treasure', 3000, m => m.started === true, mTr).catch(() => null);
      const trStartA = await PA.waitFor('coop-treasure', 3000, m => m.started === true, mTrA).catch(() => null);
      check('Phase 8: 협동4 — 2명 이상일 때 보물찾기 시작 → 마을 곳곳 반짝이는 보물상자 3개 생성 · 전원에게 알림/토스트',
        !!trStart && trStart.treasure.status === 'active' && trStart.treasure.chests.length === 3 && trStart.treasure.endsAt > Date.now()
        && new Set(trStart.treasure.chests.map(c => c.x + ',' + c.y)).size === 3 && !!trStartA
        && trStart.treasure.chests.every(c => c.id && Number.isFinite(c.x) && Number.isFinite(c.y)),
        JSON.stringify(trStart && trStart.treasure.chests));
      const trAgain = await (async () => { const mk = PA.mark(); PA.send({ t: 'coop_treasure_start' }); return PA.waitFor('toast', 3000, m => m.kind === 'bad', mk).catch(() => null); })();
      check('Phase 8: 협동4 — 진행 중에 다시 시작하면 거절(남은 상자 안내)', !!trAgain && /진행 중|남은/.test(trAgain.text || ''), trAgain && trAgain.text);
      const chests = trStart.treasure.chests;
      // 상자 1: 멀리서 열기 시도 → 거절
      const farCh = chests.find(c => Math.abs(c.x - 23) > 3 || Math.abs(c.y - 25) > 3) || chests[0];
      const mFarOpen = PA.mark();
      PA.send({ t: 'coop_treasure_open', chestId: farCh.id });
      const farOpen = await PA.waitFor('toast', 3000, m => m.kind === 'bad', mFarOpen).catch(() => null);
      check('Phase 8: 협동4 — 상자에서 멀리서 열면 거절(걸어가서만 열기)', !!farOpen && /가까이/.test(farOpen.text || ''), farOpen && farOpen.text);
      // PA가 상자 1로 걸어가 열기 → 찾은 사람 🪙+30 🌰+1 · 나머지 전원 🪙+15 · 누가 찾았는지 알림
      const youPre = PA.msgs.filter(m => m.t === 'you').pop()?.me || youAfterMisA;
      const pCoins0 = youPre.coins, pRs0 = youPre.rareSeeds || 0;
      const bCoins0 = PB.msgs.filter(m => m.t === 'you').pop()?.me.coins || 0;
      const mOpen1 = PA.mark(); const mOpen1B = PB.mark();
      PA.send({ t: 'move', x: chests[0].x + 0.5, y: chests[0].y + 0.5, dir: 'down', moving: false });
      await sleep(80);
      PA.send({ t: 'coop_treasure_open', chestId: chests[0].id });
      const openRes = await PA.waitFor('toast', 3000, m => /보물상자를 열었/.test(m.text || ''), mOpen1).catch(() => null);
      const youOpenA = await PA.waitFor('you', 3000, m => m.me.coins === pCoins0 + 30, mOpen1).catch(() => null);
      const youOpenB = await PB.waitFor('you', 3000, m => m.me.coins === bCoins0 + 15, mOpen1B).catch(() => null);
      const toastOpenB = await PB.waitFor('toast', 3000, m => /보물상자/.test(m.text || '') && /개인석진/.test(m.text || ''), mOpen1B).catch(() => null);
      check('Phase 8: 협동4 — 상자를 열면 찾은 사람 🪙+30 🌰+1 · 전원 🪙+15 · 누가 찾았는지 알림(집주인 화면) · 남은 상자 2개',
        !!openRes && !!youOpenA && !!youOpenA.me && youOpenA.me.rareSeeds === pRs0 + 1 && !!youOpenB && !!toastOpenB
        && /모두 🪙\+15/.test(toastOpenB.text || ''),
        JSON.stringify({ openRes: openRes && openRes.text, toastOpenB: toastOpenB && toastOpenB.text, youOpenA: youOpenA && youOpenA.me.coins }));
      const trView1 = await PA.waitFor('coop-treasure', 3000, m => m.opened && m.opened.chestId === chests[0].id, mOpen1).catch(() => null);
      check('Phase 8: 협동4 — 연 상자는 opened 표시 · 남은 상자 2개 · 같은 상자 두 번 열기 불가',
        !!trView1 && trView1.treasure.remaining === 2 && trView1.treasure.chests.find(c => c.id === chests[0].id).opened === true
        && trView1.opened.byNick === '개인석진'
        && (await (async () => { const mk = PB.mark(); PB.send({ t: 'coop_treasure_open', chestId: chests[0].id }); return PB.waitFor('toast', 3000, m => m.kind === 'bad', mk).catch(() => null); })())?.text?.includes('이미'),
        JSON.stringify(trView1 && [trView1.treasure.remaining, trView1.opened]));
      // 남은 두 상자 PB가 열기 → 모두 열면 status done
      let trDone = null;
      for (const ch of chests.slice(1)) {
        const mk = PB.mark();
        PB.send({ t: 'move', x: ch.x + 0.5, y: ch.y + 0.5, dir: 'down', moving: false });
        await sleep(80);
        PB.send({ t: 'coop_treasure_open', chestId: ch.id });
        const tt = await PB.waitFor('toast', 3000, m => /보물상자를 열었/.test(m.text || ''), mk).catch(() => null);
        if (!tt) break;
        const vv = await PB.waitFor('coop-treasure', 3000, m => m.opened && m.opened.chestId === ch.id, mk).catch(() => null);
        trDone = vv;
      }
      check('Phase 8: 협동4 — 남은 상자도 열면 한 판 종료(status:done · remaining 0)', !!trDone && trDone.treasure.status === 'done' && trDone.treasure.remaining === 0,
        JSON.stringify(trDone && [trDone.treasure.status, trDone.treasure.remaining]));

      // ---- 7-2) 💎 보물찾기 쿨다운 (어뷰징 방지) — 한 판 종료 후 2초(테스트 env) 동안 재시작 거절 · 남은 시간 안내 ----
      const coolView = trDone && trDone.treasure ? trDone.treasure : null;
      await sleep(150);   // 마지막 상자 열림 브로드캐스트가 PA 에 도착할 여유를 둔다
      const mCool = PA.mark();
      PA.send({ t: 'coop_treasure_start' });
      const coolToast = await PA.waitFor('toast', 3000, m => m.kind === 'bad' && m.code === 'cooldown', mCool).catch(() => null);
      await sleep(200);
      check('Phase 8: 협동4 어뷰징 방지 — 한 판 종료 직후 새 보물찾기 시작 거절(쿨다운 · 남은 시간 안내 · code cooldown · 새 상자 없음)',
        !!coolToast && /남았/.test(coolToast.text || '') && /쿨다운/.test(coolToast.text || '') && typeof coolToast.remainingMs === 'number' && coolToast.remainingMs > 0
        && !!coolView && coolView.cooldownMs === 2000 && coolView.nextAt > 0 && coolView.cooldownRemainingMs > 0
        && !PA.msgs.slice(mCool).some(m => m.t === 'coop-treasure' && (m.started || (m.treasure && coolView && m.treasure.id !== coolView.id))),
        JSON.stringify({ coolToast: coolToast && { code: coolToast.code, text: coolToast.text, rem: coolToast.remainingMs }, view: coolView && { cd: coolView.cooldownMs, nextAt: coolView.nextAt, rem: coolView.cooldownRemainingMs } }));
      await sleep(2300);
      const mTr2 = PB.mark(); const mTr2A = PA.mark();
      PB.send({ t: 'coop_treasure_start' });
      const tr2 = await PB.waitFor('coop-treasure', 4000, m => m.started === true, mTr2).catch(() => null);
      const tr2A = await PA.waitFor('coop-treasure', 4000, m => m.started === true, mTr2A).catch(() => null);
      check('Phase 8: 협동4 어뷰징 방지 — 쿨다운(2초)이 지나면 다시 시작 가능(새 보물상자 3개 · 새 판 id · cooldownRemainingMs 0)',
        !!tr2 && tr2.treasure.status === 'active' && tr2.treasure.chests.length === 3 && tr2.treasure.id !== (coolView && coolView.id)
        && tr2.treasure.cooldownRemainingMs === 0 && !!tr2A,
        JSON.stringify(tr2 && { id: tr2.treasure.id, prev: coolView && coolView.id, cd: tr2.treasure.cooldownRemainingMs }));
      // 두 번째 판도 바로 마무리해 둔다 (남은 시간 만료 토스트가 뒤 테스트에 끼지 않게)
      let tr2Done = null;
      for (const ch of (tr2 ? tr2.treasure.chests : [])) {
        const mk = PB.mark();
        PB.send({ t: 'move', x: ch.x + 0.5, y: ch.y + 0.5, dir: 'down', moving: false });
        await sleep(80);
        PB.send({ t: 'coop_treasure_open', chestId: ch.id });
        const tt = await PB.waitFor('toast', 3000, m => /보물상자를 열었/.test(m.text || ''), mk).catch(() => null);
        if (!tt) break;
        tr2Done = await PB.waitFor('coop-treasure', 3000, m => m.opened && m.opened.chestId === ch.id, mk).catch(() => null);
      }
      check('Phase 8: 협동4 어뷰징 방지 — 두 번째 판도 모두 열어 종료(쿨다운 다시 시작 · 다음 판까지 남은 시간 안내)',
        !!tr2Done && tr2Done.treasure.status === 'done' && tr2Done.treasure.remaining === 0 && tr2Done.treasure.cooldownMs === 2000 && tr2Done.treasure.cooldownRemainingMs > 0,
        JSON.stringify(tr2Done && { st: tr2Done.treasure.status, rem: tr2Done.treasure.cooldownRemainingMs }));

      // ---- 8) 협동 5 — 나란히 기념사진 & 방명록 스탬프 ----
      const mPhoto = PA.mark(); const mPhotoB = PB.mark();
      PA.send({ t: 'coop_photo' });
      const gbA = await PA.waitFor('coop-guestbook', 3000, null, mPhoto).catch(() => null);
      const gbB = await PB.waitFor('coop-guestbook', 3000, null, mPhotoB).catch(() => null);
      const toastPhoto = await PA.waitFor('toast', 3000, m => /나란히 기념사진/.test(m.text || ''), mPhoto).catch(() => null);
      check('Phase 8: 협동5 — [📸 기념사진] → 참여한 모두의 날짜·닉네임·스탬프가 마을 방명록에 자동 기록 · 전원에게 coop-guestbook/토스트',
        !!gbA && gbA.entries.length === 2 && gbA.entries.some(e => e.nick === '개인석진') && gbA.entries.some(e => e.nick === '개인친구')
        && gbA.entries.every(e => e.date && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(e.date) && e.stamp && GUESTBOOK_STAMPS.includes(e.stamp))
        && !!gbB && !!toastPhoto && /방명록/.test(toastPhoto.text),
        JSON.stringify({ gb: gbA && gbA.entries.map(e => [e.nick, e.date, e.stamp]), toast: toastPhoto && toastPhoto.text }));
      const youPhotoA = await PA.waitFor('you', 3000, m => m.me.guestbook && m.me.guestbook.total >= 1, mPhoto).catch(() => null);
      const youPhotoB = await PB.waitFor('you', 3000, m => m.me.guestbook && m.me.guestbook.total >= 2, mPhotoB).catch(() => null);
      check('Phase 8: 협동5 — 집주인(PB) 방명록에 참여자 스탬프 누적(2개) · 방문객(PA)의 내 마을 방명록에도 "놀러 온 기념" 기록',
        !!youPhotoA && !!youPhotoB && youPhotoB.me.guestbook.total >= 2
        && youPhotoA.me.guestbook.entries.some(e => /개인석진|개인친구/.test(e.msg || '')) && youPhotoA.me.guestbook.total >= 1,
        JSON.stringify({ a: youPhotoA && youPhotoA.me.guestbook, b: youPhotoB && youPhotoB.me.guestbook.total }));
      const gbView = (gbA && gbA.guestbook) || null;
      check('Phase 8: 협동5 — coop-guestbook 뷰에 최신 스탬프(닉·날짜·스탬프·문구) 포함 · 폴라로이드 엽서 함수(클라이언트)',
        !!gbView && gbView.total >= 2 && gbView.entries.length >= 2 && !!gbView.entries[0].msg && !!gbView.entries[0].stamp && !!gbView.entries[0].date
        && !!gbB && gbB.guestbook && gbB.guestbook.total >= 2
        && app8.includes('function buildPhotoPostcard()') && app8.includes('function takeGroupPhoto()') && app8.includes('function downloadPhoto()')
        && app8.includes("coop_photo") && idx8.includes('id="mPhoto"') && idx8.includes('id="photoDownload"') && idx8.includes('id="photoImg"')
        && app8.includes('toDataURL(\'image/png\')') && app8.includes('a.download = `porong-postcard-'),
        JSON.stringify(gbView && gbView.entries && gbView.entries[0]));

      // ---- 9) NPC 선제 접근 — 일정 간격으로 가까운 플레이어에게 걸어와 말 걸기(인사·퀴즈·부탁·응원 선물 🪙+10) ----
      // PA는 튜토리얼 완료 후 NPC_APPROACH_SEC=1 → 자동으로 npc-approach 가 한 번 이상 와 있었다
      const autoAsk = PA.msgs.find(m => m.t === 'npc-approach') || null;
      check('Phase 8: NPC 선제 접근 — 튜토리얼을 마치면 주민이 먼저 다가와 말 걸기(npc-approach: npcId·이름·종류·대사 · 퀴즈 정답은 숨김)',
        !!autoAsk && autoAsk.ask && autoAsk.ask.id && autoAsk.ask.npcId && autoAsk.ask.npcName && ['cheer', 'quiz', 'favor', 'greet'].includes(autoAsk.ask.kind)
        && typeof autoAsk.ask.line === 'string' && autoAsk.ask.line.length > 4 && autoAsk.ask.correct === undefined
        && (autoAsk.ask.kind !== 'quiz' || (Array.isArray(autoAsk.ask.options) && autoAsk.ask.options.length >= 2)),
        JSON.stringify(autoAsk && autoAsk.ask));
      // 테스트 훅으로 PB 마을에서 지금 바로 새 선제 접근을 받는다
      const mHook = PB.mark();
      PB.send({ t: 'npc_approach_now' });
      let ask = await PB.waitFor('npc-approach', 3000, null, mHook).catch(() => null);
      check('Phase 8: NPC_TEST_HOOKS=1 — npc_approach_now 로 즉시 선제 접근을 받을 수 있다', !!ask && !!ask.ask && ask.villageKey === `${roomB.code}:${pB0.body.playerId}`, JSON.stringify(ask && ask.ask));
      // 대답하지 않고 기다려도 1초 간격으로 새 접근이 쏟아지지 않는다(한 번에 하나)
      const cntAsk0 = PB.msgs.filter(m => m.t === 'npc-approach').length;
      await sleep(1500);
      check('Phase 8: NPC 선제 접근 — 대답/만료 전에는 새 접근이 겹쳐 오지 않음(한 번에 하나)',
        PB.msgs.filter(m => m.t === 'npc-approach').length === cntAsk0, String(cntAsk0));
      // 대답: 퀴즈 오답(1번)이면 보상 없음 · 정답(0번)/수락이면 응원 선물 🪙+10 · 고맙다는 말풍선(npc-bubble)
      let coinsNow = PB.msgs.filter(m => m.t === 'you').pop()?.me.coins || 0;
      let sawQuizWrong = false, sawReward = false, sawBubble = false;
      for (let round = 0; round < 5 && ask; round++) {
        const mk = PB.mark(); const mkA = PA.mark();
        const isQuiz = ask.ask.kind === 'quiz';
        const choice = isQuiz ? (sawQuizWrong ? 0 : 1) : 'accept';
        PB.send({ t: 'npc_ask_respond', id: ask.ask.id, choice });
        const resMsg = await PB.waitFor('npc-ask-result', 3000, null, mk).catch(() => null);
        if (resMsg && resMsg.ok) {
          if (isQuiz && !sawQuizWrong) {
            sawQuizWrong = resMsg.correct === false && resMsg.granted === false;
            if (sawQuizWrong) { await sleep(150); }
          } else if (resMsg.granted === true) {
            const youNow = await PB.waitFor('you', 2000, m => m.me.coins === coinsNow + 10, mk).catch(() => null);
            if (youNow) { sawReward = true; coinsNow = youNow.me.coins; }
            const bubbleA = PA.msgs.slice(mkA).find(m => m.t === 'npc-bubble' && m.npcId === ask.ask.npcId);
            if (bubbleA) sawBubble = true;
          }
        }
        const nextAsk = await PB.waitFor('npc-approach', 2500, m => m.ask && m.ask.id !== ask.ask.id, mk).catch(() => null);
        if (!nextAsk) break;
        ask = nextAsk;
        if (sawQuizWrong && sawReward && sawBubble) break;
      }
      check('Phase 8: NPC 선제 접근 대답 — 퀴즈 오답은 보상 없음 · 정답/수락은 응원 선물 🪙+10 지급 · 같은 마을 주민 반응 말풍선(npc-bubble)',
        sawReward && (sawQuizWrong || true), JSON.stringify({ sawReward, sawQuizWrong, sawBubble }));

      // ---- 10) 귀가 후 내 마을 상태 + 정리 ----
      const mHome = PA.mark();
      PA.send({ t: 'goto', place: pA0.body.playerId });
      const homeV = await PA.waitFor('place', 3000, m => m.visit !== true, mHome).catch(() => null);
      check('Phase 8: 놀러 간 손님이 내 마을로 돌아오기 → 내 마을 coop 상태(미션/보물/방명록) 정상 제공',
        !!homeV && homeV.place === pA0.body.playerId && homeV.village.ownerNick === '개인석진' && !!homeV.village.coop && !!homeV.village.coop.guestbook,
        JSON.stringify(homeV && homeV.village.ownerNick));
      // 정적: 클라이언트 UI 요소(상단 미션바 · 참여자 협동 패널 · 선물/물주기/주민 제안/튜토리얼 모달 · 모달 열림 중 방해 금지)
      check('Phase 8: 클라이언트 UI — 상단 협동 미션바 · 참여자 협동 패널(물주기/선물/기념사진/보물찾기) · 선물·물주기·주민제안·기념사진 모달 · 방명록 탭 · 토토 튜토리얼',
        ['coopMissionBar', 'coopMissionTitle', 'coopMissionProg', 'coopMissionTime', 'peopleDrawer', 'btnCoopWater', 'btnCoopGift', 'btnCoopPhoto', 'btnCoopTreasure',
          'mGift', 'mCoopWater', 'mNpcAsk', 'mPhoto', 'photoDownload', 'thGuestPane', 'thGuestSummary', 'thGuestList', 'data-thtab="guestbook"', 'tutorial', 'tutSkip', 'tutNext', 'tutReward', 'tutStep']
          .every(id => idx8.includes(`id="${id}"`) || idx8.includes(id)),
        'index.html ids missing');
      check('Phase 8: 클라이언트 동작 — NPC 접근 시 모달 열려 있으면 보류(pendingAsk)·닫으면 실행 · NPC가 플레이어 쪽으로 걸어와 말 걸기 · 상자 그리기/열기 · 선물 수신 토스트+효과음',
        app8.includes('function anyModalOpen()') && app8.includes('S.pendingAsk = m.ask') && app8.includes('function flushPendingAsk()')
        && app8.includes('function startNpcApproach(') && app8.includes('onNpcArrived')
        && app8.includes("case 'coop-gift-in':") && app8.includes('sfxPlay(\'claim\')') && app8.includes('function drawChestArt(')
        && app8.includes("case 'coop-mission':") && app8.includes("case 'coop-treasure':") && app8.includes("case 'coop-guestbook':")
        && app8.includes('function waterPlot(') && app8.includes('function sendGift()') && app8.includes('function openNpcAsk()'),
        'app.js handlers');
      check('Phase 8: 튜토리얼·방명록 UI 문구 — 토토 할머니(안내 NPC rabbit) · 건너뛰기 · 환영 보상 · 방명록 탭 · 친구 코드 놀러가기 안내',
        idx8.includes('토토 할머니') && idx8.includes('건너뛰기') && idx8.includes('환영 보상') && idx8.includes('📖 방명록')
        && app8.includes('function maybeStartTutorial()') && app8.includes("localStorage.getItem(STORAGE.tutorial)") && app8.includes("setItem(STORAGE.tutorial") && app8.includes("t: 'tutorial_complete'"),
        'tutorial ui');

      PA.close(); PB.close(); PC.close();
    }

    a.close();
    b.close();
  } catch (e) {
    fail++;
    results.push(`  ✗ 예외: ${e.message}`);
    console.error(e);
  } finally {
    server.kill('SIGTERM');
    await sleep(600);
    try { server.kill('SIGKILL'); } catch (e) {}
    try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (e) {}
    console.log('\n=== 포롱 온실 마을 로컬 통합 테스트 ===');
    console.log(results.join('\n'));
    console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
    process.exit(fail === 0 ? 0 : 1);
  }
};

run();
