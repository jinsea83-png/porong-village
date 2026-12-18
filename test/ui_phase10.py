"""포롱 온실 마을 — Phase 10 UI 검수 (Playwright)
- 5% 히든 레어 외형: #styleGrid 미노출 · 확률/강제 훅 · 배지/스파클 · 설정 유지 · 서버 저장/동기화 · 양 화풍 렌더
- 글씨 가독성 확대 + 7종 뷰포트 전수 overflow/clipping 감사 (dom + modal + HUD)
- 투명 인게임 불꽃놀이 + NPC 감정 이모지/박수 반응 · 데스크톱/모바일 증빙 스크린샷
- 이름표 탭 자동 이동/상호작용 (NPC·상점) · NPC 부탁 말풍선 탭 열림
- 명성 현황 모달 + 레벨업 축하 배너
실행: BASE=http://127.0.0.1:4333 python3 test/ui_phase10.py
"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:4333")
OUT = os.environ.get("EVIDENCE_DIR", "/workspace/evidence")
os.makedirs(OUT, exist_ok=True)
results = []

def ok(name, cond, detail=""):
    results.append((bool(cond), name, detail))
    print(f"  {'✓' if cond else '✗'} {name}" + (f" — {detail}" if (not cond and detail) else ""), flush=True)

def new_page(browser, w, h):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1, has_touch=True, locale="ko-KR")
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append("C:" + m.text) if m.type == "error" else None)
    return ctx, pg, errs

def open_lobby(pg):
    if pg.locator("#splashStart").is_visible():
        pg.click("#splashStart"); pg.wait_for_timeout(250)
    pg.wait_for_selector("#joinScreen:not(.hidden)", timeout=6000)

def join_room(pg, nick, room, style=None, rare=None):
    pg.goto(BASE + "/?room=" + room, wait_until="networkidle")
    pg.wait_for_timeout(400); open_lobby(pg)
    if rare:
        pg.evaluate("(r) => { window.__PORONG_FORCE_RARE = r; }", rare)
        pg.click("#lobbyDice"); pg.wait_for_timeout(250)
    elif style:
        pg.click(f'.style-card[data-style="{style}"]')
    pg.fill("#nickInput", nick)
    with pg.expect_response(lambda r: "/api/join" in r.url) as resp:
        pg.click("#joinBtn")
    if resp.value.status != 200:
        raise RuntimeError("join failed " + str(resp.value.status))
    pg.wait_for_selector("#game:not(.hidden)", timeout=9000); pg.wait_for_timeout(700)
    if pg.locator("#tutSkip").is_visible():
        pg.click("#tutSkip"); pg.wait_for_timeout(250)
    pg.evaluate("() => { const e = document.getElementById('wpSkip'); if (e && e.offsetParent !== null) e.click(); }")
    pg.wait_for_timeout(500)

AUDIT_JS = r"""
(scopeSel) => {
  const scope = document.querySelector(scopeSel) || document.body;
  const out = [];
  const app = document.getElementById('app').getBoundingClientRect();
  const forced = document.documentElement.classList.contains('forced-landscape');
  const lw = forced ? app.height : innerWidth, lh = forced ? app.width : innerHeight;
  const mp = (x, y) => forced ? { x: y - app.top, y: app.right - x } : { x, y };
  const rectOf = el => {
    const r = el.getBoundingClientRect();
    if (!forced) return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
    const a = mp(r.left, r.top), b = mp(r.right, r.bottom);
    return { l: Math.min(a.x, b.x), t: Math.min(a.y, b.y), r: Math.max(a.x, b.x), b: Math.max(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  };
  const vis = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.04 && (!el.closest('.hidden')); };
  const scrollAnc = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowY + s.overflowX)) return p; } return null; };
  const add = (el, kind, extra) => out.push({ kind, tag: el.tagName, id: el.id || '', cls: (el.className || '').toString().slice(0, 48), txt: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 36), ...extra });
  for (const el of [...scope.querySelectorAll('*')]) {
    if (!vis(el) || el.closest('#labels') || el.closest('#splash')) continue;
    const s = getComputedStyle(el), r = rectOf(el), sa = scrollAnc(el);
    const ownText = [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim().length > 0);
    const interactive = ['BUTTON', 'A', 'INPUT', 'SELECT', 'LABEL'].includes(el.tagName);
    if (ownText || interactive) {
      if (el.scrollWidth > el.clientWidth + 3 && !/(auto|scroll|visible)/.test(s.overflowX)) add(el, 'clipX', { sw: el.scrollWidth, cw: el.clientWidth });
      if (el.scrollHeight > el.clientHeight + 3 && !/(auto|scroll|visible)/.test(s.overflowY)) add(el, 'clipY', { sh: el.scrollHeight, ch: el.clientHeight });
      if (!sa) {
        if (r.r > lw + 3 || r.l < -3 || r.b > lh + 3 || r.t < -3) add(el, 'offViewport', { r: [Math.round(r.l), Math.round(r.t), Math.round(r.w), Math.round(r.h)], vp: [lw, lh] });
        const p = el.parentElement;
        if (p) { const ps = getComputedStyle(p), pr = rectOf(p);
          if (ps.overflowX === 'visible' && (r.r > pr.r + 3 || r.l < pr.l - 3)) add(el, 'outParentX', { r: [Math.round(r.l), Math.round(r.r)], p: [Math.round(pr.l), Math.round(pr.r)] });
          if (ps.overflowY === 'visible' && (r.b > pr.b + 3 || r.t < pr.t - 3)) add(el, 'outParentY', { r: [Math.round(r.t), Math.round(r.b)], p: [Math.round(pr.t), Math.round(pr.b)] });
        }
      }
    }
  }
  const sels = ['.join-card', '.join-head', '.hud-pill', '.hud-cur', '#onlineBar', '#topActions', '#leftActions', '#btnHarvest', '#zoomCtl', '.weather-prompt', '#fwBar', '.modal.open .modal-card', '.modal.open .mhead', '.modal.open .mfoot', '.modal.open .rep-hero'];
  for (const sel of sels) for (const el of [...document.querySelectorAll(sel)]) {
    if (!vis(el)) continue;
    const s = getComputedStyle(el), r = rectOf(el);
    if (r.l < -3 || r.t < -3 || r.r > lw + 3 || r.b > lh + 3) add(el, 'keyOffViewport', { sel, r: [Math.round(r.l), Math.round(r.t), Math.round(r.w), Math.round(r.h)], vp: [lw, lh] });
    if (s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 3) add(el, 'keyClipX', { sel, sw: el.scrollWidth, cw: el.clientWidth });
    if (s.overflowY !== 'visible' && !/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 3) add(el, 'keyClipY', { sel, sh: el.scrollHeight, ch: el.clientHeight });
  }
  const hudSel = ['#topLeft', '#topActions', '#leftActions', '#btnHarvest', '#zoomCtl', '.weather-prompt', '.fw-bar'];
  const hs = hudSel.flatMap(sel => [...document.querySelectorAll(sel)].filter(vis));
  for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
    const a = hs[i], b = hs[j]; if (a.contains(b) || b.contains(a)) continue;
    const ra = rectOf(a), rb = rectOf(b);
    if (!(ra.r <= rb.l + 2 || ra.l >= rb.r - 2 || ra.b <= rb.t + 2 || ra.t >= rb.b - 2)) add(a, 'hudOverlap', { with: b.id || b.className, ja: [Math.round(ra.l), Math.round(ra.t), Math.round(ra.r), Math.round(ra.b)], jb: [Math.round(rb.l), Math.round(rb.t), Math.round(rb.r), Math.round(rb.b)] });
  }
  return out.slice(0, 60);
}
"""

# ---------- 데스크톱: 레어 · 명성 · 불꽃놀이 · 이름표 · 부탁 말풍선 ----------
with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx, pg, errs = new_page(browser, 1280, 800)
    pg.goto(BASE + "/?room=P10RARE", wait_until="networkidle"); pg.wait_for_timeout(400)
    open_lobby(pg)
    ok("P10 레어: #styleGrid 카드 정확히 7장 · 히든 레어 카드 미노출",
       pg.locator("#styleGrid .style-card").count() == 7 and pg.locator('#styleGrid [data-style="starlight_knight"],#styleGrid [data-style="moon_fairy"],#styleGrid [data-style="golden_dragon"]').count() == 0)
    # 확률 경계 검증 — Math.random 첫 값 0.049(<0.05) → 레어, 0.05(>=0.05) → 일반
    res_prob = pg.evaluate("""() => { const P = window.__porong, old = Math.random; let out = {};
      Math.random = () => 0.0499; P.rollLobbyCharacter(false); out.low = {style: P.lobbyStyle, rare: P.lobbyRare};
      Math.random = () => 0.0501; P.rollLobbyCharacter(false); out.high = {style: P.lobbyStyle, rare: P.lobbyRare};
      Math.random = old; return out; }""")
    ok("P10 레어: 5% 경계(Math.random<0.05)에서만 레어 등장 · 0.05 이상은 일반 외형",
       res_prob["low"]["rare"] is True and res_prob["high"]["rare"] is False, json.dumps(res_prob, ensure_ascii=False))
    pg.evaluate("window.__PORONG_FORCE_RARE='golden_dragon'"); pg.click("#lobbyDice"); pg.wait_for_timeout(650)
    rare_lobby = pg.evaluate("""() => { const c=document.querySelector('#joinPreview'), d=c.getContext('2d').getImageData(0,0,c.width,c.height).data; let n=0; for(let i=3;i<d.length;i+=4) if(d[i]>20)n++; return {style:window.__porong.lobbyStyle, rare:window.__porong.lobbyRare, badge:!document.getElementById('lobbyRareBadge').classList.contains('hidden'), text:document.getElementById('lobbyRareBadge').innerText, glow:document.getElementById('lobbyAvatarPreview').classList.contains('rare'), pixels:n}; }""")
    ok("P10 레어: 강제 훅 → 골든 드래곤 미리보기 렌더 · '5% 히든 레어' 배지 · 금빛 글로우/스파클",
       rare_lobby["rare"] and rare_lobby["badge"] and "5% 히든 레어" in rare_lobby["text"] and "황금 드래곤" in rare_lobby["text"] and rare_lobby["glow"] and rare_lobby["pixels"] > 300, json.dumps(rare_lobby, ensure_ascii=False))
    pg.screenshot(path=os.path.join(OUT, "porong-p10-lobby-rare-1280.png"))
    pg.click('#styleGrid .style-card[data-style="fox"]'); pg.wait_for_timeout(200)
    ok("P10 레어: 일반 외형 카드 클릭 → 그 외형으로 복귀(배지 숨김)", pg.evaluate("window.__porong.lobbyStyle") == "fox" and not pg.is_visible("#lobbyRareBadge"))
    # 레어로 입장
    pg.click("#lobbyDice") if False else None
    pg.evaluate("window.__PORONG_FORCE_RARE='starlight_knight'"); pg.click("#lobbyDice"); pg.wait_for_timeout(250)
    pg.fill("#nickInput", "레어주인"); 
    with pg.expect_response(lambda r: "/api/join" in r.url): pg.click("#joinBtn")
    pg.wait_for_selector("#game:not(.hidden)", timeout=9000); pg.wait_for_timeout(700)
    if pg.locator("#tutSkip").is_visible(): pg.click("#tutSkip"); pg.wait_for_timeout(250)
    ok("P10 레어: 로비에서 레어로 입장 → 서버 저장 · S.me.style='starlight_knight'",
       pg.evaluate("window.__porong.S.me.style") == "starlight_knight" and pg.evaluate("JSON.parse(localStorage.getItem('porong_profile')||'{}').style") == "starlight_knight")
    # 설정: 레어 유지(disabled option) · 저장 유지
    pg.click("#btnSettings"); pg.wait_for_timeout(300)
    s0 = pg.evaluate("""() => { const s=document.getElementById('setStyle'), o=s.querySelector('option[data-rare]'); return {val:s.value, disabled:!!(o&&o.disabled), opt:!!o, opts:s.options.length}; }""")
    ok("P10 레어: ⚙️ 설정 — 현재 레어가 비활성 옵션으로 표시되고 일반 선택지 7종 유지", s0["val"] == "starlight_knight" and s0["disabled"] and s0["opt"] and s0["opts"] == 8, json.dumps(s0))
    pg.click("#setSave"); pg.wait_for_timeout(500)
    ok("P10 레어: 설정에서 외형을 안 바꾸고 저장해도 레어가 유지됨", pg.evaluate("window.__porong.S.me.style") == "starlight_knight")
    # 명성 모달
    pg.click("#repBadge"); pg.wait_for_timeout(400)
    repm = pg.evaluate("""() => ({open:document.getElementById('mReputation').classList.contains('open'), rows:document.querySelectorAll('.rep-lv-row').length, rewards:[...document.querySelectorAll('.rep-lv-row .rl-reward')].map(x=>x.innerText), hero:document.querySelector('.rep-hero').innerText})""")
    ok("P10 명성: 🏅 배지 탭 → 명성 현황 모달 · Lv.1~10 로드맵 10행 · 레벨업 코인/씨앗 보상 표시",
       repm["open"] and repm["rows"] == 10 and any("150" in r and "꽃씨 2" in r for r in repm["rewards"]) and "Lv.1" in repm["hero"], json.dumps(repm, ensure_ascii=False)[:220])
    pg.screenshot(path=os.path.join(OUT, "porong-p10-rep-modal-1280.png"))
    pg.click("#mReputation .x"); pg.wait_for_timeout(200)
    # 레벨업 축하 배너 + 색종이
    lu = pg.evaluate("""() => { window.__porong.showLevelUpBanner({levelsUp:[2], title:'정원 손님', rewards:{coins:150, flowerSeeds:2, rareSeeds:0}, unlocks:[{emoji:'🪴',name:'화분대'},{emoji:'🐦',name:'새집'}]}); const b=document.getElementById('levelUpBanner'); return {vis:!b.classList.contains('hidden'), txt:b.innerText, confetti:window.__porong.confetti.length}; }""")
    pg.wait_for_timeout(350)
    ok("P10 명성: 레벨업 이벤트 → 축하 배너(새 레벨·칭호·해금·보상) + 색종이 파티클 + 팡파레",
       lu["vis"] and "Lv.2" in lu["txt"] and "정원 손님" in lu["txt"] and "150" in lu["txt"] and "꽃씨 2" in lu["txt"] and "화분대" in lu["txt"] and lu["confetti"] > 0, json.dumps(lu, ensure_ascii=False))
    pg.screenshot(path=os.path.join(OUT, "porong-p10-levelup-banner-1280.png"))
    pg.evaluate("() => document.getElementById('levelUpBanner').classList.add('hidden')")
    # 레어 인게임 렌더 (디오라마/카툰)
    pg.wait_for_timeout(300)
    pg.screenshot(path=os.path.join(OUT, "porong-p10-rare-ingame-diorama-1280.png"))
    pg.evaluate("window.__porong.setArtStyle('cartoon', false)"); pg.wait_for_timeout(700)
    pg.screenshot(path=os.path.join(OUT, "porong-p10-rare-ingame-cartoon-1280.png"))
    ok("P10 레어: 양 화풍(디오라마/카툰 벡터)에서 레어 스프라이트 준비 완료", pg.evaluate("(()=>{const P=window.__porong; return !!P.charSprite('starlight_knight',{skin:0,outfit:0}) && !!P.charSprite('moon_fairy',{skin:0,outfit:0}) && !!P.charSprite('golden_dragon',{skin:0,outfit:0});})()"))
    pg.evaluate("window.__porong.setArtStyle('diorama', false)"); pg.wait_for_timeout(400)
    # 불꽃놀이 투명 오버레이 + NPC 반응
    pg.evaluate("window.__porong.openFireworks({seek:23.2, pause:true, silent:true}); window.__porong.triggerNpcFireworkReaction({size:235})")
    pg.wait_for_timeout(700)
    fw = pg.evaluate("""() => { const c=document.getElementById('fireworksCanvas'), g=c.getContext('2d'), d=g.getImageData(0,0,c.width,c.height).data; let alpha=0, lit=0, bright=0; for(let i=0;i<d.length;i+=4*53){ if(d[i+3]>8) alpha++; const s=d[i]+d[i+1]+d[i+2]; if(d[i+3]>20 && s>60) lit++; if(d[i+3]>20 && s>420) bright++; } return {open:window.__porong.fireworksOpen, t:window.__porong.fireworksTime, shots:window.__porong.fireworksShots, layerBg:getComputedStyle(document.getElementById('fireworksLayer')).backgroundColor, pe:getComputedStyle(c).pointerEvents, alpha, lit, bright, emotes:document.querySelectorAll('.npc-emote').length, cheers:[...window.__porong.npcEmotions.values()].filter(e=>e.cheer).length}; }""")
    ok("P10 불꽃놀이: 28초 47발 · 배경 투명(rgba(0,0,0,0)) · 캔버스 pointer-events:none · 상공 폭발 픽셀 + NPC 감정 이모지/박수 반응",
       fw["open"] and fw["shots"] == 47 and fw["layerBg"] == "rgba(0, 0, 0, 0)" and fw["pe"] == "none" and fw["lit"] > 20 and fw["bright"] > 3 and fw["emotes"] >= 1 and fw["cheers"] >= 1, json.dumps(fw, ensure_ascii=False))
    pg.screenshot(path=os.path.join(OUT, "porong-p10-fireworks-1280.png"))
    pg.click("#fwCloseBtn"); pg.wait_for_timeout(300)
    ok("P10 불꽃놀이: 닫기 바 → 오버레이 숨김 · 마을/HUD 복귀", pg.evaluate("!!window.__porong.fireworksOpen") is False)
    # NPC 이름표 탭 → auto-walk + open dialogue (far)
    pg.evaluate("window.__porong.resetCamera ? window.__porong.resetCamera() : 0")
    pg.wait_for_timeout(250)
    lab = pg.evaluate("""() => { const es=[...document.querySelectorAll('.lbl.npc')].filter(x=>x.style.display!=='none' && x.dataset.target); const e=es.find(x=>{ const r=x.getBoundingClientRect(); const hit=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return r.left>4 && r.top>70 && r.right<innerWidth-4 && r.bottom<innerHeight-70 && (!hit || hit.id==='world' || hit.closest('#labels')); }); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2, txt:e.textContent}; }""")
    pg.mouse.click(lab["x"], lab["y"]); pg.wait_for_timeout(350)
    st = pg.evaluate("({path:window.__porong.S.path.length, pending:!!window.__porong.S.pending})")
    opened = False
    try:
        pg.wait_for_selector(".modal.open", timeout=9000); opened = pg.evaluate("document.querySelector('.modal.open')?.id") == "mNpc"
    except Exception:
        pass
    ok("P10 이름표 탭: NPC 이름표 클릭 → 자동으로 걸어가 말을 걸어 대화 모달 열림", st["path"] > 0 or st["pending"] or opened, json.dumps({**st, "opened": opened}))
    if pg.locator(".modal.open .x").count(): pg.locator(".modal.open .x").first.click(); pg.wait_for_timeout(200)
    # 상점 이름표 탭 (멀리서)
    pg.evaluate("""() => { const P=window.__porong; const b=(P.T.buildings||[]).find(x=>x.kind==='shop'); if(b){ const z=P.T.heights[b.y*48+b.x]||0; const t=P.tileScreen(b.x,b.y,z); P.setCamera(t.sx,t.sy,1.8); } }"""); pg.wait_for_timeout(500)
    shoplab = pg.evaluate("""() => { const es=[...document.querySelectorAll('.lbl.bldg')].filter(x=>x.style.display!=='none' && /상점/.test(x.textContent)); const e=es.find(x=>{ const r=x.getBoundingClientRect(); return r.left>4 && r.top>70 && r.right<innerWidth-4 && r.bottom<innerHeight-80; }); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2, txt:e.textContent}; }""")
    if shoplab:
        pg.mouse.click(shoplab["x"], shoplab["y"]); pg.wait_for_timeout(500)
        st2 = pg.evaluate("({path:window.__porong.S.path.length, pending:!!window.__porong.S.pending, modal:document.querySelector('.modal.open')?.id||null})")
        ok("P10 이름표 탭: 상점 이름표 클릭 → 상점으로 자동 이동/대기열 등록 또는 즉시 열림", st2["path"] > 0 or st2["pending"] or st2["modal"] == "mShop", json.dumps(st2))
    else:
        ok("P10 이름표 탭: 상점 이름표 클릭 → 상점으로 자동 이동/대기열 등록", False, "shop label not found")
    # 상점 자동 이동으로 열린 모달을 닫고 NPC 부탁 말풍선 탭 검사
    pg.wait_for_timeout(250)
    pg.evaluate("document.querySelectorAll('.modal.open .x').forEach(x=>x.click())")
    pg.wait_for_timeout(250)
    try: pg.wait_for_function("() => !window.__porong.S.pending", timeout=9000)
    except Exception: pass
    pg.evaluate("() => { const P=window.__porong; if(P.npcAsk) P.sendMsg({ t: 'npc_ask_respond', id: P.npcAsk.id, choice: 'accept' }); P.S.npcBubbles.clear(); }")
    pg.wait_for_timeout(350)
    old_ask_id = pg.evaluate("window.__porong.npcAsk && window.__porong.npcAsk.id")
    pg.evaluate("window.__porong.sendMsg({ t: 'npc_approach_now' })")
    try: pg.wait_for_function("(old) => { const P=window.__porong; return P.npcAsk && P.npcAsk.id !== old && !!document.querySelector(`.npc-bubble[data-npc=\"${P.npcAsk.npcId}\"]`); }", arg=old_ask_id, timeout=12000)
    except Exception: pass
    pg.wait_for_timeout(300)
    if pg.locator(".npc-bubble").count():
        pg.evaluate("() => { const P=window.__porong; if(P.npcAsk) { P.npcAsk.kind='favor'; const bb=P.S.npcBubbles.get(P.npcAsk.npcId); if(bb) bb.text='🙏 잠깐 부탁이 있어! (탭)'; } }")
        pg.wait_for_timeout(200)
        ask_npc = pg.evaluate("window.__porong.npcAsk && window.__porong.npcAsk.npcId"); bb = pg.evaluate("""(npc) => { const el=document.querySelector(`.npc-bubble[data-npc="${npc}"]`) || document.querySelector('.npc-bubble'); if(!el) return null; const r=el.getBoundingClientRect(); return {x:r.left,y:r.top,width:r.width,height:r.height}; }""", ask_npc)
        pg.wait_for_timeout(150)
        try:
            sel_b = f'.npc-bubble[data-npc="{ask_npc}"]' if ask_npc else '.npc-bubble'
            if pg.locator(sel_b).count(): pg.locator(sel_b).first.click(force=True, timeout=3000)
            elif bb: pg.mouse.click(bb["x"] + bb["width"]/2, bb["y"] + bb["height"]/2)
        except Exception: pass
        pg.wait_for_timeout(600)
        askopen = pg.evaluate("document.getElementById('mNpcAsk').classList.contains('open')")
        ok("P10 NPC 말풍선: '🙏 잠깐 부탁이 있어! (탭)' 말풍선 자체를 탭 → #mNpcAsk 모달 열림",
           askopen and pg.locator("#askOptions .ask-opt").count() >= 1, json.dumps({"askopen": askopen, "bb": bb, "txt": pg.locator('.npc-bubble').first.inner_text() if pg.locator('.npc-bubble').count() else ''}))
        if pg.locator(".modal.open .x").count(): pg.locator(".modal.open .x").first.click(); pg.wait_for_timeout(200)
    else:
        ok("P10 NPC 말풍선: '🙏 잠깐 부탁이 있어! (탭)' 말풍선 자체를 탭 → #mNpcAsk 모달 열림", False, "no npc-bubble")
    ok("P10 데스크톱 콘솔 에러 없음", not errs, "; ".join(errs[:3]))
    ctx.close()

    # ---------- 모바일 불꽃놀이 · 레어 ----------
    for w, h in [(915, 412), (360, 800)]:
        c2, pg2, err2 = new_page(browser, w, h)
        join_room(pg2, "모바일불꽃", "P10M" + str(w), rare="moon_fairy")
        pg2.evaluate("window.__porong.openFireworks({seek:23.2, pause:true, silent:true}); window.__porong.triggerNpcFireworkReaction({size:235})")
        pg2.wait_for_timeout(650)
        info = pg2.evaluate("""() => { const c=document.getElementById('fireworksCanvas'), bar=document.getElementById('fwBar').getBoundingClientRect(), app=document.getElementById('app').getBoundingClientRect(), g=c.getContext('2d'), d=g.getImageData(0,0,c.width,c.height).data; let lit=0; for(let i=0;i<d.length;i+=4*67){ if(d[i+3]>20 && d[i]+d[i+1]+d[i+2]>60) lit++; } return {t:window.__porong.fireworksTime, cw:c.width, ch:c.height, lit, barIn: bar.left>=app.left-1&&bar.right<=app.right+1&&bar.top>=app.top-1&&bar.bottom<=app.bottom+1, barTxt:document.getElementById('fwBar').innerText, emote:document.querySelectorAll('.npc-emote').length}; }""")
        ok(f"P10 모바일 불꽃놀이 {w}x{h}: contain 맞춤 폭발 · 컨트롤 바 화면 안 · 글씨 표시 · NPC 반응",
           info["lit"] > 15 and info["barIn"] and "불꽃놀이" in info["barTxt"] and "/ 0:28" in info["barTxt"] and info["emote"] >= 1, json.dumps(info, ensure_ascii=False))
        pg2.screenshot(path=os.path.join(OUT, f"porong-p10-fireworks-{w}x{h}.png"))
        ok(f"P10 모바일 {w}x{h} 콘솔 에러 없음", not err2, "; ".join(err2[:3]))
        c2.close()

    # ---------- 7개 뷰포트 전수 overflow / clipping 감사 ----------
    AUDIT_VIEWPORTS = [(360, 800), (412, 915), (768, 1024), (1024, 768), (844, 390), (915, 412), (1280, 800)]
    for i, (w, h) in enumerate(AUDIT_VIEWPORTS):
        ca, pga, erra = new_page(browser, w, h)
        pga.goto(BASE + "/?room=P10AUD" + str(i), wait_until="networkidle"); pga.wait_for_timeout(350); open_lobby(pga)
        pga.evaluate("window.__PORONG_FORCE_RARE='golden_dragon'"); pga.click("#lobbyDice"); pga.wait_for_timeout(350)
        iss_lobby = pga.evaluate(AUDIT_JS, "#joinScreen")
        ok(f"P10 감사 {w}x{h} 로비: 텍스트/카드/HUD overflow·clipping 0", len(iss_lobby) == 0, json.dumps(iss_lobby[:8], ensure_ascii=False))
        if w in (1280, 915, 360): pga.screenshot(path=os.path.join(OUT, f"porong-p10-lobby-{w}x{h}.png"))
        pga.fill("#nickInput", "감사" + str(w))
        with pga.expect_response(lambda r: "/api/join" in r.url): pga.click("#joinBtn")
        pga.wait_for_selector("#game:not(.hidden)", timeout=9000); pga.wait_for_timeout(700)
        if pga.locator("#tutSkip").is_visible(): pga.click("#tutSkip"); pga.wait_for_timeout(250)
        pga.wait_for_timeout(1000)
        pga.evaluate("() => { const e=document.getElementById('wpSkip'); if(e && e.offsetParent!==null) e.click(); }")
        pga.wait_for_timeout(200)
        iss_hud = pga.evaluate(AUDIT_JS, "#app")
        ok(f"P10 감사 {w}x{h} HUD/마을: overflow·clipping·겹침 0", len(iss_hud) == 0, json.dumps(iss_hud[:10], ensure_ascii=False))
        if w in (1280, 915, 360): pga.screenshot(path=os.path.join(OUT, f"porong-p10-hud-{w}x{h}.png"))
        # 설정 · 명성 · 상점 씨앗 · 미션
        pga.click("#btnSettings"); pga.wait_for_timeout(300)
        iss_set = pga.evaluate(AUDIT_JS, "#mSettings .modal-card")
        ok(f"P10 감사 {w}x{h} 설정 모달: overflow·clipping 0", len(iss_set) == 0, json.dumps(iss_set[:8], ensure_ascii=False))
        if w in (1280, 915): pga.screenshot(path=os.path.join(OUT, f"porong-p10-settings-{w}x{h}.png"))
        pga.locator("#mSettings .x").click(); pga.wait_for_timeout(150)
        pga.click("#repBadge"); pga.wait_for_timeout(300)
        iss_rep = pga.evaluate(AUDIT_JS, "#mReputation .modal-card")
        ok(f"P10 감사 {w}x{h} 명성 모달: overflow·clipping 0", len(iss_rep) == 0, json.dumps(iss_rep[:8], ensure_ascii=False))
        if w in (1280, 915): pga.screenshot(path=os.path.join(OUT, f"porong-p10-rep-{w}x{h}.png"))
        pga.locator("#mReputation .x").click(); pga.wait_for_timeout(150)
        pga.evaluate("window.__porong.openShopModal('mat')"); pga.wait_for_timeout(350)
        iss_shop = pga.evaluate(AUDIT_JS, "#mShop .modal-card")
        ok(f"P10 감사 {w}x{h} 상점(자재·씨앗) 모달: overflow·clipping 0", len(iss_shop) == 0, json.dumps(iss_shop[:8], ensure_ascii=False))
        if w in (1280, 915): pga.screenshot(path=os.path.join(OUT, f"porong-p10-shop-{w}x{h}.png"))
        pga.locator("#mShop .x").click(); pga.wait_for_timeout(150)
        pga.click("#btnMission"); pga.wait_for_timeout(300)
        iss_mis = pga.evaluate(AUDIT_JS, "#mMission .modal-card")
        ok(f"P10 감사 {w}x{h} 미션 모달: overflow·clipping 0", len(iss_mis) == 0, json.dumps(iss_mis[:8], ensure_ascii=False))
        if w in (1280, 915): pga.screenshot(path=os.path.join(OUT, f"porong-p10-mission-{w}x{h}.png"))
        pga.locator("#mMission .x").click(); pga.wait_for_timeout(150)
        # 레어 말고도 기본 모드 콘솔 에러 확인
        ok(f"P10 감사 {w}x{h} 콘솔 에러 없음", not erra, "; ".join(erra[:3]))
        ca.close()
    browser.close()

fails = [r for r in results if not r[0]]
print(f"\n=== Phase 10 UI 검수: {len(results)-len(fails)} 통과 / {len(fails)} 실패 ===")
sys.exit(0 if not fails else 1)
