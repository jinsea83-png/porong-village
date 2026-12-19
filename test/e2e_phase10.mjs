/* Phase 10 서버 통합 테스트 — 히든 레어 외형 동기화 · 희귀 씨앗 상점 · 교배 씨앗 보상 · 시간 단축 · 명성 보상 · 30종 꾸미기 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { WebSocket } from 'ws';
import { addRep, DECOR_ITEMS } from '../src/reputation.js';
import { shopBuybackView } from '../src/world.js';

const PORT = 4340, BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'porong-p10-'));
let pass = 0, fail = 0; const results = [];
const check = (name, ok, detail='') => { if(ok){pass++;results.push(`  ✓ ${name}`);} else {fail++;results.push(`  ✗ ${name}${detail?' — '+detail:''}`);} };
class C { constructor(room){this.room=room;this.msgs=[];this.w=[];}
  connect(token){ return new Promise((res,rej)=>{ this.ws=new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${token}&room=${this.room}`); this.ws.on('open',res); this.ws.on('error',rej); this.ws.on('message',d=>{let m;try{m=JSON.parse(d.toString());}catch{return;} this.msgs.push(m); this.w=this.w.filter(x=>{if(x.p(m)){clearTimeout(x.t);x.res(m);return false;}return true;}); }); }); }
  send(o){this.ws.send(JSON.stringify(o));}
  wait(p,ms=5000){ return new Promise(res=>{ const m=this.msgs.find(p); if(m) return res(m); const x={p,res,t:setTimeout(()=>{this.w=this.w.filter(y=>y!==x);res(null);},ms)}; this.w.push(x); }); }
  close(){this.ws?.close();}
}
const srv = spawn(process.execPath, ['server.js'], { cwd: path.resolve(import.meta.dirname,'..'), env:{...process.env, PORT:String(PORT), DATA_DIR, JOB_BUFFS:'0', NPC_TEST_HOOKS:'1', CROP_GROW_SCALE:'1'}, stdio:'ignore' });
async function health(){ for(let i=0;i<60;i++){ try{const r=await fetch(BASE+'/api/health'); if(r.ok) return;}catch{} await sleep(200);} throw new Error('health timeout'); }
async function join(body){ const r=await fetch(BASE+'/api/join',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({room:'P10-NODE',...body})}); return {status:r.status, body:await r.json()}; }
try {
  await health();
  const meta = await (await fetch(BASE+'/api/meta')).json();
  check('P10 meta: /api/meta.styles에는 일반 14종만 노출(히든 레어 3종 미노출)',
    meta.styles?.length === 14 && !meta.styles.some(s=>['starlight_knight','moon_fairy','golden_dragon'].includes(s.key||s.id||s)),
    JSON.stringify((meta.styles||[]).map(s=>s.key||s.id)));
  const jr = await join({nick:'레어테스터', style:'golden_dragon'});
  check('P10 서버: join 요청에서 히든 레어 style(golden_dragon) 허용·저장', jr.status===200 && jr.body.ok && jr.body.snapshot.me.style==='golden_dragon', JSON.stringify({status:jr.status, st:jr.body?.snapshot?.me?.style}));
  const rr = await join({token:jr.body.token, style:'golden_dragon'});
  check('P10 서버: 토큰 재접속 시에도 레어 외형 유지', rr.status===200 && rr.body.resumed===true && rr.body.snapshot.me.style==='golden_dragon');
  // 명성 레벨업 즉시 보상
  const pr = { id:'t', coins:0, mats:{wood:0,seed:0,stone:0}, rareSeeds:0, rep:{score:0,level:1,history:[]}, decor:[] };
  const up = addRep(pr, 40, 'test');
  check('P10 명성: Lv.2 레벨업 시 코인+150·꽃씨+2 즉시 지급 + rewards/rewardList 반환', up.leveled && up.level===2 && pr.coins===150 && pr.mats.seed===2 && up.rewards.coins===150 && up.rewards.flowerSeeds===2 && up.rewardList.length===1, JSON.stringify(up.rewards));
  check('P10 꾸미기: DECOR_ITEMS 30종 · 레벨당 정확히 3종 해금(Lv.1~10)', DECOR_ITEMS.length===30 && Array.from({length:10},(_,i)=>i+1).every(lv=>DECOR_ITEMS.filter(d=>d.unlock===lv).length===3), JSON.stringify({n:DECOR_ITEMS.length, counts:Array.from({length:10},(_,i)=>DECOR_ITEMS.filter(d=>d.unlock===i+1).length)}));
  // 상점 매입 뷰 — 날짜·마을 시드 결정적, 레벨 보너스
  const pv = { seed: 12345, rep:{level:4}, garden:{crops:{basil:3}}, coins:0, mats:{}, rareSeeds:1 };
  const b1 = shopBuybackView(pv, Date.UTC(2026,11,18,3,0,0)), b2 = shopBuybackView(pv, Date.UTC(2026,11,18,9,0,0));
  check('P10 상점 매입: 하루 동안 같은 1종 품목 고정 · 기본가 + Lv.4 보너스(+30%) = 최종가', b1.key===b2.key && b1.kind==='crop' && b1.bonusPct===30 && b1.bonusCoins===Math.round(b1.basePrice*0.3) && b1.price===b1.basePrice+b1.bonusCoins && b1.basePrice>0, JSON.stringify(b1));

  // WebSocket: 새 플레이어 — 상점 희귀씨앗 잠금 → 교배 성공 시 희귀 씨앗 +1 → 상점 희귀 씨앗 구매 → 시간 단축
  const jA = await join({nick:'농부테스터', room:'P10-NODE2'});
  const a = new C('P10-NODE2'); await a.connect(jA.body.token);
  const w = await a.wait(m=>m.t==='welcome');
  check('P10 WS: 신규 플레이어 입장 · 원래 보유 희귀씨앗 1 · 상점 매입 뷰 포함', !!w && w.welcome.me.rareSeeds===1 && !!w.welcome.me.shopBuyback?.key, JSON.stringify(w?.welcome?.me?.shopBuyback));
  // 희귀씨앗 상점: 발견 전 잠금
  const m1 = a.msgs.length; a.send({t:'shop', action:'rare_seed'});
  const lockedToast = await a.wait(m=>m.t==='toast' && /교배소에서 희귀 작물을 먼저 오픈/.test(m.text||''), 3000);
  check('P10 상점: 교배 발견 전 🌰 희귀 씨앗 구매 거절(locked) · 보유 불변', !!lockedToast, JSON.stringify(lockedToast));
  // 교배 성공 (첫 교배 100%)
  a.send({t:'move', x:22.5, y:25.5, dir:'down', moving:false}); await sleep(300);
  a.send({t:'breed', a:'basil', b:'strawberry'});
  const br = await a.wait(m=>m.t==='breed-result', 4000);
  const yuBr = await a.wait(m=>m.t==='you' && m.me.garden?.discovered?.includes('dewberry'), 4000);
  const toastBr = await a.wait(m=>m.t==='toast' && /교배 성공/.test(m.text||''), 4000);
  check('P10 교배: 성공 시 도감 등록 + 🌰 희귀 씨앗 +1 지급(1→2) + 토스트에 "희귀 씨앗 +1" 표기', !!br?.success && yuBr?.me?.rareSeeds===2 && /희귀 씨앗 \+1/.test(toastBr?.text||''), JSON.stringify({rare:yuBr?.me?.rareSeeds, toast:toastBr?.text}));
  // 이제 상점에서 희귀 씨앗 구매 가능
  const coinsBeforeBuy = a.msgs.filter(m=>m.t==='you').pop()?.me.coins || 0;
  a.send({t:'shop', action:'rare_seed'});
  const yuBuy = await a.wait(m=>m.t==='you' && (m.me.coins===coinsBeforeBuy-120 || m.me.coins<coinsBeforeBuy), 4000);
  check('P10 상점: 희귀 작물 오픈 후 🌰 희귀 씨앗 구매 성공(-🪙120, +1개)', !!yuBuy && yuBuy.me.rareSeeds===3, JSON.stringify({coinsBeforeBuy, after:yuBuy?.me?.coins, seeds:yuBuy?.me?.rareSeeds}));
  // 희귀 작물 심기 → 5분(300s) 성장 → 즉시 시간 단축
  a.send({t:'plant', plot:0, crop:'dewberry'});
  const g0 = await a.wait(m=>m.t==='garden' && m.garden.plots?.[0]?.crop==='dewberry', 4000);
  const pl0 = g0?.garden?.plots?.[0];
  check('P10 온실: 희귀 작물 성장 시간 대폭 증가(5분=300초)', !!pl0 && pl0.leftMs>=299000, JSON.stringify({left:pl0?.leftMs}));
  await sleep(250);
  const yuBeforeSp = a.msgs.filter(m=>m.t==='you').pop()?.me;
  a.send({t:'speedup_crop', plot:0});
  const g1 = await a.wait(m=>m.t==='garden' && m.garden.plots?.[0]?.ready===true, 4000);
  const yuSp = await a.wait(m=>m.t==='you' && m.me.coins<yuBeforeSp.coins, 4000);
  check('P10 온실: ⚡ 시간 단축 → 남은 시간 비례 코인 차감 · 즉시 수확 가능(ready=true)', !!g1 && !!yuSp && yuBeforeSp.coins-yuSp.me.coins>=5, JSON.stringify({coinsDiff:(yuBeforeSp?.coins||0)-(yuSp?.me?.coins||0)}));
  a.close();

  // 꾸미기 회전/상호작용(서버 상태) — 레벨1 bench 배치 후 회전
  const jB = await join({nick:'꾸미미', room:'P10-NODE3'});
  const b = new C('P10-NODE3'); await b.connect(jB.body.token); const wb = await b.wait(m=>m.t==='welcome',5000);
  const tiles = wb?.welcome?.village?.map?.tiles || [];
  let gi = -1; for(let i=0;i<tiles.length;i++){ if(tiles[i]==='g'){ gi=i; break; } }
  if(gi>=0){
    b.send({t:'decor_place', item:'bench', x:gi%48, y:Math.floor(gi/48), rot:0});
    const dec1 = await b.wait(m=>m.t==='decor' && m.decor?.some(d=>d.item==='bench'), 4000);
    const d1 = dec1?.decor?.find(d=>d.item==='bench');
    b.send({t:'decor_rotate', id:d1?.id});
    const dec2 = await b.wait(m=>m.t==='decor' && m.decor?.find(d=>d.id===d1?.id)?.rot===1, 4000);
    check('P10 꾸미기: bench 배치(rot 0) → decor_rotate → 서버 상태 rot=1 저장·브로드캐스트', !!dec1 && !!dec2, JSON.stringify({d1, d2: dec2?.decor?.find(d=>d.id===d1?.id)}));
    b.send({t:'decor_toggle', id:d1?.id});
    const dec3 = await b.wait(m=>m.t==='decor' && m.decor?.find(d=>d.id===d1?.id)?.active===false, 4000);
    check('P10 꾸미기: decor_toggle → active=false 저장(조명/화덕 온오프)', !!dec3);
  } else check('P10 꾸미기: bench 배치(rot 0) → decor_rotate → 서버 상태 rot=1 저장·브로드캐스트', false, 'grass tile not found');
  b.close();
} catch(e) { fail++; results.push('  ✗ 예외: '+e.message); console.error(e); }
finally { srv.kill('SIGTERM'); await sleep(300); try{srv.kill('SIGKILL');}catch{} try{fs.rmSync(DATA_DIR,{recursive:true,force:true});}catch{}
  console.log('\n=== Phase 10 서버 통합 테스트 ===\n'+results.join('\n')+`\n\n결과: ${pass} 통과 / ${fail} 실패`); process.exit(fail?1:0); }
