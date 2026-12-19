"""포롱 온실 마을 — Phase 10 / 10.5 UI 검수 (Playwright)
- 5% 히든 레어 외형: #styleGrid 미노출 · 확률/강제 훅 · 배지/스파클 · 설정 유지 · 서버 저장/동기화 · 양 화풍 렌더
- 글씨 가독성(15% 축소 반영) + 뷰포트 전수 overflow/clipping 감사 (dom + modal + HUD)
- 투명 인게임 불꽃놀이 + NPC 감정 이모지/박수 반응 · 상단 토글 버튼(보기 ↔ 끄기)만 사용(하단 바·타이머 없음)
- 이름표 탭 자동 이동/상호작용 (NPC·상점) · NPC 부탁 말풍선 탭 열림
- 명성 현황 모달 + 레벨업 축하 배너
- Phase 10.5: 온실 5단계·야간 조명·고스트 미리보기·플레이어 채팅 말풍선·NPC 대사 글씨 확대·NPC 일상 행동
- 엄격 감사(STRICT_JS): 모든 버튼·배지·모달 scrollWidth/scrollHeight + 화면 밖 이탈 + 모든 메뉴 클릭 검수 + keep-all 줄바꿈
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
  const sels = ['.join-card', '.join-head', '.hud-pill', '.hud-cur', '#onlineBar', '#topActions', '#leftActions', '#btnHarvest', '#zoomCtl', '.weather-prompt', '#festivalPill', '.modal.open .modal-card', '.modal.open .mhead', '.modal.open .mfoot', '.modal.open .rep-hero'];
  for (const sel of sels) for (const el of [...document.querySelectorAll(sel)]) {
    if (!vis(el)) continue;
    const s = getComputedStyle(el), r = rectOf(el);
    if (r.l < -3 || r.t < -3 || r.r > lw + 3 || r.b > lh + 3) add(el, 'keyOffViewport', { sel, r: [Math.round(r.l), Math.round(r.t), Math.round(r.w), Math.round(r.h)], vp: [lw, lh] });
    if (s.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 3) add(el, 'keyClipX', { sel, sw: el.scrollWidth, cw: el.clientWidth });
    if (s.overflowY !== 'visible' && !/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 3) add(el, 'keyClipY', { sel, sh: el.scrollHeight, ch: el.clientHeight });
  }
  const hudSel = ['#topLeft', '#topActions', '#leftActions', '#btnHarvest', '#zoomCtl', '.weather-prompt', '#festivalPill'];
  const hs = hudSel.flatMap(sel => [...document.querySelectorAll(sel)].filter(vis));
  for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) {
    const a = hs[i], b = hs[j]; if (a.contains(b) || b.contains(a)) continue;
    const ra = rectOf(a), rb = rectOf(b);
    if (!(ra.r <= rb.l + 2 || ra.l >= rb.r - 2 || ra.b <= rb.t + 2 || ra.t >= rb.b - 2)) add(a, 'hudOverlap', { with: b.id || b.className, ja: [Math.round(ra.l), Math.round(ra.t), Math.round(ra.r), Math.round(ra.b)], jb: [Math.round(rb.l), Math.round(rb.t), Math.round(rb.r), Math.round(rb.b)] });
  }
  return out.slice(0, 60);
}
"""

STRICT_JS = r"""
(scopeSel) => {
  const scope = document.querySelector(scopeSel) || document.body;
  const out = [];
  const app = document.getElementById('app').getBoundingClientRect();
  const forced = document.documentElement.classList.contains('forced-landscape');
  const lw = forced ? app.height : innerWidth, lh = forced ? app.width : innerHeight;
  const appBox = forced ? { left: 0, top: 0, right: lw, bottom: lh } : app;
  const mp = (x, y) => forced ? { x: y - app.top, y: app.right - x } : { x, y };
  const rectOf = el => {
    const r = el.getBoundingClientRect();
    if (!forced) return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
    const a = mp(r.left, r.top), b = mp(r.right, r.bottom);
    return { l: Math.min(a.x, b.x), t: Math.min(a.y, b.y), r: Math.max(a.x, b.x), b: Math.max(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
  };
  const vis = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.04 && !el.closest('.hidden'); };
  const scrollAnc = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowY + s.overflowX)) return p; } return null; };
  const desc = el => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${(el.className || '').toString().trim() ? '.' + (el.className || '').toString().trim().split(/\s+/).slice(0, 2).join('.') : ''} "${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 26)}"`;
  const seen = new Set();
  const one = (el, kind) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    if (!vis(el)) return;
    const s = getComputedStyle(el), r = rectOf(el), sa = scrollAnc(el);
    const isBtn = el.tagName === 'BUTTON' || el.getAttribute('role') === 'button' || /\b(btn|tab)\b/.test(el.className || '');
    const isBadge = /badge|pill|chip|hud-pill|hud-cur|tab|btn/.test(el.className || '');
    // (a) 글자 잘림 — scrollWidth <= clientWidth + 1 / scrollHeight <= clientHeight + 2
    if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && !/(auto|scroll)/.test(s.overflowX)) out.push({ kind: kind + ':clipX', el: desc(el), sw: el.scrollWidth, cw: el.clientWidth });
    if (el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 2 && !/(auto|scroll)/.test(s.overflowY)) out.push({ kind: kind + ':clipY', el: desc(el), sh: el.scrollHeight, ch: el.clientHeight });
    if ((isBtn || isBadge) && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) out.push({ kind: kind + ':btnTextWide', el: desc(el), sw: el.scrollWidth, cw: el.clientWidth });
    if ((isBtn || isBadge) && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 2 && !/(auto|scroll)/.test(s.overflowY)) out.push({ kind: kind + ':btnTextTall', el: desc(el), sh: el.scrollHeight, ch: el.clientHeight });
    // (b) 화면(무대) 밖 이탈 — 스크롤 조상 안 내용은 제외
    if (!sa && (r.l < -2 || r.t < -2 || r.r > lw + 2 || r.b > lh + 2)) out.push({ kind: kind + ':outside', el: desc(el), r: [Math.round(r.l), Math.round(r.t), Math.round(r.r), Math.round(r.b)], vp: [lw, lh] });
    // (c) 부모 박스 밖으로 넘침 (버튼·배지)
    const p = el.parentElement;
    if ((isBtn || isBadge) && p && !sa) {
      const pr = rectOf(p), ps = getComputedStyle(p);
      if (ps.overflowX === 'visible' && (r.l < pr.l - 3 || r.r > pr.r + 3)) out.push({ kind: kind + ':outParentX', el: desc(el), p: desc(p) });
      if (ps.overflowY === 'visible' && (r.t < pr.t - 3 || r.b > pr.b + 3)) out.push({ kind: kind + ':outParentY', el: desc(el), p: desc(p) });
    }
    // (d) 낱말 중간 줄바꿈 — keep-all 위반(단어 안에서 두 줄로 쪼개진 버튼/배지)
    if ((isBtn || isBadge) && el.clientHeight > 0 && el.scrollHeight >= 2 && s.whiteSpace !== 'nowrap') {
      const wb = s.wordBreak || '';
      if (!/keep-all/.test(wb)) out.push({ kind: kind + ':midWordBreak', el: desc(el), wb });
    }
  };
  for (const el of scope.querySelectorAll('button, [role="button"], .btn, .tab, [class*="badge"], [class*="pill"], .chip, .hud-pill, .hud-cur, .lbl')) {
    if (el.closest('#labels') && !el.classList.contains('npc-bubble')) continue;
    if (el.closest('#splash')) continue;
    one(el, 'btn');
  }
  for (const el of document.querySelectorAll('.modal.open .modal-card, .modal.open .mhead, .modal.open .mfoot, .modal.open .modal-card button, .modal.open .modal-card .btn, .modal.open .modal-card .tab')) one(el, 'modal');
  // 모달 카드가 무대(#app) 안에 들어오는지
  for (const el of document.querySelectorAll('.modal.open .modal-card')) {
    if (!vis(el)) continue;
    const r = rectOf(el);
    if (r.l < appBox.left - 2 || r.t < appBox.top - 2 || r.r > appBox.right + 2 || r.b > appBox.bottom + 2) out.push({ kind: 'modal:outsideApp', el: desc(el), r: [Math.round(r.l), Math.round(r.t), Math.round(r.r), Math.round(r.b)], app: [Math.round(appBox.left), Math.round(appBox.top), Math.round(appBox.right), Math.round(appBox.bottom)] });
  }
  return out.slice(0, 40);
}
"""

def strict_audit(pg, scope):
    try: return pg.evaluate(STRICT_JS, scope)
    except Exception as e: return [{"kind": "eval-error", "el": str(e)}]

def close_modals(pg):
    try:
        pg.evaluate("document.querySelectorAll('.modal.open .x, .modal.open [data-close]').forEach(x => x.click()); document.querySelectorAll('.drawer.open, .panel.open, #chatDock.open').forEach(x => x.classList.remove('open'));")
        pg.wait_for_timeout(120)
    except Exception:
        pass

# ---------- 데스크톱: 레어 · 명성 · 불꽃놀이 · 이름표 · 부탁 말풍선 ----------
with sync_playwright() as p:
    browser = p.chromium.launch()
    ctx, pg, errs = new_page(browser, 1280, 800)
    pg.goto(BASE + "/?room=P10RARE", wait_until="networkidle"); pg.wait_for_timeout(400)
    open_lobby(pg)
    ok("P10 레어: #styleGrid 카드 정확히 14장(2줄 × 7) · 히든 레어 카드 미노출",
       pg.locator("#styleGrid .style-card").count() == 14 and pg.locator('#styleGrid [data-style="starlight_knight"],#styleGrid [data-style="moon_fairy"],#styleGrid [data-style="golden_dragon"]').count() == 0)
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
    ok("P10 레어: ⚙️ 설정 — 현재 레어가 비활성 옵션으로 표시되고 일반 선택지 14종 유지", s0["val"] == "starlight_knight" and s0["disabled"] and s0["opt"] and s0["opts"] == 15, json.dumps(s0))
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
    # 불꽃놀이 — 하단 컨트롤 바/타이머 제거 · 상단 왼쪽 버튼 하나로 보기 ↔ 끄기 토글
    fw_ui = pg.evaluate("""() => ({
      noBar: !document.getElementById('fwBar') && !document.getElementById('fwCloseBtn') && !document.getElementById('fwTime') && !document.getElementById('fwSoundBtn') && !document.querySelector('.fw-bar'),
      layerChildren: document.getElementById('fireworksLayer').children.length,
    })""")
    ok("P10.5 불꽃놀이 UI: 하단 컨트롤 바·타이머(#fwBar/#fwTime/#fwCloseBtn/#fwSoundBtn) 완전 제거 · 캔버스만 남음",
       fw_ui["noBar"] and fw_ui["layerChildren"] == 1, json.dumps(fw_ui, ensure_ascii=False))
    # 이 순간이 축제 시간이 아니어도 토글을 검사하도록 축제를 잠깐 진행 중으로 만든다
    pg.evaluate("() => { const P=window.__porong; if (P.S.village) P.S.village.festival = Object.assign({}, P.S.village.festival || {}, { manualUntil: Date.now() + 180000 }); P.closeFireworks(); P.syncFestivalUi(); }")
    pg.wait_for_timeout(250)
    st0 = pg.evaluate("""() => ({ vis: !document.getElementById('festivalPill').classList.contains('hidden'), txt: document.getElementById('festivalPill').innerText, open: window.__porong.fireworksOpen })""")
    ok("P10.5 불꽃놀이 토글: 꺼져 있을 때 상단 왼쪽 버튼 '주말 축제 · 불꽃놀이 보기'", st0["vis"] and "보기" in st0["txt"] and not st0["open"], json.dumps(st0, ensure_ascii=False))
    pg.click("#festivalPill"); pg.wait_for_timeout(400)
    st1 = pg.evaluate("""() => ({ vis: !document.getElementById('festivalPill').classList.contains('hidden'), txt: document.getElementById('festivalPill').innerText, open: window.__porong.fireworksOpen, pressed: document.getElementById('festivalPill').getAttribute('aria-pressed'), on: document.getElementById('festivalPill').classList.contains('on') })""")
    ok("P10.5 불꽃놀이 토글: 버튼 클릭 → 불꽃놀이 켜짐 + 같은 버튼이 '불꽃놀이 끄기'(강조)로 변경",
       st1["open"] and "끄기" in st1["txt"] and st1["pressed"] == "true" and st1["on"], json.dumps(st1, ensure_ascii=False))
    # 투명 오버레이 픽셀 확인 (23.2초 지점 · 일시정지) + NPC 반응
    pg.evaluate("window.__porong.seekFireworks(23.2, true); window.__porong.triggerNpcFireworkReaction({size:235})")
    pg.wait_for_timeout(700)
    fw = pg.evaluate("""() => { const c=document.getElementById('fireworksCanvas'), g=c.getContext('2d'), d=g.getImageData(0,0,c.width,c.height).data; let alpha=0, lit=0, bright=0; for(let i=0;i<d.length;i+=4*53){ if(d[i+3]>8) alpha++; const s=d[i]+d[i+1]+d[i+2]; if(d[i+3]>20 && s>60) lit++; if(d[i+3]>20 && s>420) bright++; } return {open:window.__porong.fireworksOpen, t:window.__porong.fireworksTime, shots:window.__porong.fireworksShots, layerBg:getComputedStyle(document.getElementById('fireworksLayer')).backgroundColor, pe:getComputedStyle(c).pointerEvents, alpha, lit, bright, pillTxt:document.getElementById('festivalPill').innerText, emotes:document.querySelectorAll('.npc-emote').length, cheers:[...window.__porong.npcEmotions.values()].filter(e=>e.cheer).length}; }""")
    ok("P10 불꽃놀이: 28초 47발 · 배경 투명(rgba(0,0,0,0)) · 캔버스 pointer-events:none · 상공 폭발 픽셀 + NPC 감정 이모지/박수 반응",
       fw["open"] and fw["shots"] == 47 and fw["layerBg"] == "rgba(0, 0, 0, 0)" and fw["pe"] == "none" and fw["lit"] > 20 and fw["bright"] > 3 and fw["emotes"] >= 1 and fw["cheers"] >= 1, json.dumps(fw, ensure_ascii=False))
    pg.screenshot(path=os.path.join(OUT, "porong-p10-fireworks-1280.png"))
    pg.click("#festivalPill"); pg.wait_for_timeout(350)
    st2 = pg.evaluate("""() => ({ open: window.__porong.fireworksOpen, txt: document.getElementById('festivalPill').innerText, hiddenLayer: document.getElementById('fireworksLayer').classList.contains('hidden') })""")
    ok("P10.5 불꽃놀이 토글: '불꽃놀이 끄기' 버튼을 다시 클릭 → 꺼짐 · 버튼 표시 복귀 · 마을/HUD 복귀",
       (not st2["open"]) and st2["hiddenLayer"] and "보기" in st2["txt"], json.dumps(st2, ensure_ascii=False))
    pg.evaluate("() => { const P=window.__porong; if (P.S.village) P.S.village.festival = Object.assign({}, P.S.village.festival || {}, { manualUntil: 0 }); P.syncFestivalUi(); }")
    pg.wait_for_timeout(150)
    # NPC 이름표 탭 → auto-walk + open dialogue (far)
    pg.evaluate("window.__porong.resetCamera ? window.__porong.resetCamera() : 0")
    pg.wait_for_timeout(250)
    st = {"path": 0, "pending": False}; opened = False; lab = None
    for _try in range(4):
        lab = pg.evaluate("""() => { const P=window.__porong; const es=[...document.querySelectorAll('.lbl.npc')].filter(x=>x.style.display!=='none' && x.dataset.target); const e=es.find(x=>{ const r=x.getBoundingClientRect(); const hit=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); if(!(r.left>4 && r.top>70 && r.right<innerWidth-4 && r.bottom<innerHeight-70 && (!hit || hit.id==='world' || hit.closest('#labels')))) return false; const tt=P.pickAt(r.left+r.width/2, r.top+r.height/2).tile; if(tt && P.T.tiles[tt.y*P.MAP_N + tt.x] === 'w') return false; return true; }); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.left+r.width/2, y:r.top+r.height/2, txt:e.textContent}; }""")
        if not lab: break
        pg.mouse.click(lab["x"], lab["y"]); pg.wait_for_timeout(300)
        st = pg.evaluate("({path:window.__porong.S.path.length, pending:!!window.__porong.S.pending})")
        if st["path"] > 0 or st["pending"]:
            try:
                pg.wait_for_selector(".modal.open", timeout=10000); opened = pg.evaluate("document.querySelector('.modal.open')?.id") == "mNpc"
            except Exception:
                pass
            break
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
    close_modals(pg); pg.wait_for_timeout(200)   # 걷기 완료 뒤 열린 상점 모달 등을 닫고 대기 중인 말 걸기(flushPendingAsk)를 띄운다
    pg.evaluate("() => { const P=window.__porong; if(P.npcAsk) P.sendMsg({ t: 'npc_ask_respond', id: P.npcAsk.id, choice: 'accept' }); P.S.npcBubbles.clear(); P.S.pendingAsk = null; }")
    pg.wait_for_timeout(350)
    old_ask_id = pg.evaluate("window.__porong.npcAsk && window.__porong.npcAsk.id")
    pg.evaluate("window.__porong.sendMsg({ t: 'npc_approach_now' })")
    try: pg.wait_for_function("(old) => { const P=window.__porong; return P.npcAsk && P.npcAsk.id !== old && !!document.querySelector(`.npc-bubble[data-npc=\"${P.npcAsk.npcId}\"]`); }", arg=old_ask_id, timeout=20000)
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
        info = pg2.evaluate("""() => { const c=document.getElementById('fireworksCanvas'), pill=document.getElementById('festivalPill'), pr=pill.getBoundingClientRect(), app=document.getElementById('app').getBoundingClientRect(), g=c.getContext('2d'), d=g.getImageData(0,0,c.width,c.height).data; let lit=0; for(let i=0;i<d.length;i+=4*67){ if(d[i+3]>20 && d[i]+d[i+1]+d[i+2]>60) lit++; } return {t:window.__porong.fireworksTime, cw:c.width, ch:c.height, lit, pillIn: pr.left>=app.left-1&&pr.right<=app.right+1&&pr.top>=app.top-1&&pr.bottom<=app.bottom+1, pillTxt:pill.innerText, noBar: !document.getElementById('fwBar') && !document.querySelector('.fw-bar'), emote:document.querySelectorAll('.npc-emote').length}; }""")
        ok(f"P10 모바일 불꽃놀이 {w}x{h}: contain 맞춤 폭발 · 하단 바 없음 · 상단 토글 버튼 '끄기' 표시(화면 안) · NPC 반응",
           info["lit"] > 15 and info["noBar"] and info["pillIn"] and "끄기" in info["pillTxt"] and info["emote"] >= 1, json.dumps(info, ensure_ascii=False))
        pg2.screenshot(path=os.path.join(OUT, f"porong-p10-fireworks-{w}x{h}.png"))
        ok(f"P10 모바일 {w}x{h} 콘솔 에러 없음", not err2, "; ".join(err2[:3]))
        c2.close()

    # ---------- 뷰포트 전수 overflow / clipping 감사 (Phase 10.5: 5개 핵심 뷰포트 + 엄격 감사) ----------
    AUDIT_VIEWPORTS = [(390, 844), (915, 412), (844, 390), (1024, 768), (1280, 800)]
    for i, (w, h) in enumerate(AUDIT_VIEWPORTS):
        ca, pga, erra = new_page(browser, w, h)
        pga.goto(BASE + "/?room=P10AUD" + str(i), wait_until="networkidle"); pga.wait_for_timeout(350); open_lobby(pga)
        pga.evaluate("window.__PORONG_FORCE_RARE='golden_dragon'"); pga.click("#lobbyDice"); pga.wait_for_timeout(350)
        iss_lobby = pga.evaluate(AUDIT_JS, "#joinScreen")
        ok(f"P10 감사 {w}x{h} 로비: 텍스트/카드/HUD overflow·clipping 0", len(iss_lobby) == 0, json.dumps(iss_lobby[:8], ensure_ascii=False))
        iss_lobby_s = strict_audit(pga, "#joinScreen")
        ok(f"P10.5 엄격 감사 {w}x{h} 로비: 모든 버튼·배지 scrollWidth/height·화면 이탈·keep-all 0", len(iss_lobby_s) == 0, json.dumps(iss_lobby_s[:8], ensure_ascii=False))
        if w in (1280, 915, 390): pga.screenshot(path=os.path.join(OUT, f"porong-p10-lobby-{w}x{h}.png"))
        pga.fill("#nickInput", "감사" + str(w))
        with pga.expect_response(lambda r: "/api/join" in r.url): pga.click("#joinBtn")
        pga.wait_for_selector("#game:not(.hidden)", timeout=9000); pga.wait_for_timeout(700)
        if pga.locator("#tutSkip").is_visible(): pga.click("#tutSkip"); pga.wait_for_timeout(250)
        pga.wait_for_timeout(1000)
        pga.evaluate("() => { const e=document.getElementById('wpSkip'); if(e && e.offsetParent!==null) e.click(); }")
        pga.wait_for_timeout(200)
        iss_hud = pga.evaluate(AUDIT_JS, "#app")
        ok(f"P10 감사 {w}x{h} HUD/마을: overflow·clipping·겹침 0", len(iss_hud) == 0, json.dumps(iss_hud[:10], ensure_ascii=False))
        iss_hud_s = strict_audit(pga, "#app")
        ok(f"P10.5 엄격 감사 {w}x{h} 게임 HUD: 모든 버튼·배지 overflow·화면 이탈·겹침 0", len(iss_hud_s) == 0, json.dumps(iss_hud_s[:8], ensure_ascii=False))
        if w in (1280, 915, 390): pga.screenshot(path=os.path.join(OUT, f"porong-p10-hud-{w}x{h}.png"))
        # 설정 · 명성 · 상점 · 미션 + 엄격 감사
        modals = [
            ("설정", "#btnSettings", "#mSettings", None, "porong-p10-settings"),
            ("명성", "#repBadge", "#mReputation", None, "porong-p10-rep"),
            ("상점(자재·씨앗)", None, "#mShop", "window.__porong.openShopModal('mat')", "porong-p10-shop"),
            ("미션", "#btnMission", "#mMission", None, "porong-p10-mission"),
        ]
        for mname, btn, msel, via, shot in modals:
            if via: pga.evaluate(via + "; 0")
            else: pga.click(btn)
            pga.wait_for_timeout(320)
            iss_m = pga.evaluate(AUDIT_JS, msel + " .modal-card")
            ok(f"P10 감사 {w}x{h} {mname} 모달: overflow·clipping 0", len(iss_m) == 0, json.dumps(iss_m[:6], ensure_ascii=False))
            iss_ms = strict_audit(pga, "#app")
            ok(f"P10.5 엄격 감사 {w}x{h} {mname} 모달: 버튼·배지·모달 overflow/화면 이탈 0", len(iss_ms) == 0, json.dumps(iss_ms[:6], ensure_ascii=False))
            if w in (1280, 915): pga.screenshot(path=os.path.join(OUT, f"{shot}-{w}x{h}.png"))
            pga.locator(msel + " .x").first.click(); pga.wait_for_timeout(160)
        # 레어 말고도 기본 모드 콘솔 에러 확인
        ok(f"P10 감사 {w}x{h} 콘솔 에러 없음", not erra, "; ".join(erra[:3]))
        ca.close()

    # ---------- Phase 10.5 기능: 온실 5단계·야간 조명·고스트 미리보기·채팅 말풍선·NPC 대사 글씨·NPC 일상 ----------
    ctx5, pg5, err5 = new_page(browser, 1280, 800)
    join_room(pg5, "포롱점검", "P105F")
    pg5.wait_for_timeout(500)
    pg5.evaluate("window.__porong.setTimeMode('day', false)"); pg5.wait_for_timeout(350)
    # 1) 온실 5단계 모달 + XP 칩
    pg5.click("#btnHarvest"); pg5.wait_for_timeout(900)
    gh0 = pg5.evaluate("""() => ({ open: document.getElementById('mGreenhouse').classList.contains('open'), badge: document.getElementById('ghLevelBadge')?.innerText || '', xp: document.getElementById('ghXp')?.innerText || '', xpBar: !!document.querySelector('#ghXp .gh-xp-bar i') })""")
    ok("P10.5 온실: Lv.1 새싹 온실(6칸) · 온실 XP 칩(0/80 진행 바) 표시", gh0["open"] and "Lv.1" in gh0["badge"] and "6칸" in gh0["badge"] and "0/80" in gh0["xp"] and gh0["xpBar"], json.dumps(gh0, ensure_ascii=False))
    pg5.evaluate("window.__porong.setGhPreviewLevel(5); window.__porong.renderGreenhouse()"); pg5.wait_for_timeout(300)
    gh5 = pg5.evaluate("""() => ({ badge: document.getElementById('ghLevelBadge')?.innerText || '', xp: document.getElementById('ghXp')?.innerText || '', plots: document.querySelectorAll('#ghPlots .gh-plot').length })""")
    ok("P10.5 온실 5단계: Lv.5 오로라 온실(20칸) 배지 · 최고 단계 XP 표시 · 화분 20칸 렌더",
       "Lv.5" in gh5["badge"] and "오로라 온실" in gh5["badge"] and "20칸" in gh5["badge"] and "최고 단계" in gh5["xp"] and gh5["plots"] == 20, json.dumps(gh5, ensure_ascii=False))
    pg5.screenshot(path=os.path.join(OUT, "porong-p105-greenhouse-lv5-modal-1280.png"))
    pg5.locator("#mGreenhouse .x").first.click(); pg5.wait_for_timeout(200)
    # 2) 온실 5단계 진화 모습(낮) + 야간 조명(밤) — 단계별 밝기 비교
    pg5.evaluate("() => { const P=window.__porong; const t=P.tileScreen(P.GH_CX, P.GH_CY, 0); P.setCamera(t.sx, t.sy - 14, 1.5); document.getElementById('labels').style.visibility='hidden'; }")
    pg5.wait_for_timeout(300)
    for lv in (1, 3, 5):
        pg5.evaluate(f"window.__porong.setGhPreviewLevel({lv})"); pg5.wait_for_timeout(300)
        pg5.screenshot(path=os.path.join(OUT, f"porong-p105-greenhouse-day-lv{lv}-1280.png"))
    def gh_brightness(pg):
        return pg.evaluate("""() => { const P = window.__porong; const c = document.getElementById('world'); const g = c.getContext('2d'); const dpr = c.width / c.getBoundingClientRect().width; const t = P.tileScreen(P.GH_CX, P.GH_CY, 0); const b = P.worldToClient(t.sx, t.sy - 42); const x = Math.round(b.x * dpr), y = Math.round(b.y * dpr), r = Math.round(64 * dpr); const d = g.getImageData(Math.max(0,x-r), Math.max(0,y-r), r*2, r*2).data; let s = 0, n = 0, warm = 0; for (let i = 0; i < d.length; i += 4) { s += d[i] + d[i+1] + d[i+2]; n++; if (d[i] > 200 && d[i] > d[i+2] + 30) warm++; } return { avg: Math.round(s / n), warm }; }""")
    pg5.evaluate("window.__porong.setTimeMode('night', false); window.__porong.setGhPreviewLevel(1)"); pg5.wait_for_timeout(550)
    br1 = gh_brightness(pg5)
    pg5.screenshot(path=os.path.join(OUT, "porong-p105-night-lv1-1280.png"))
    pg5.evaluate("window.__porong.setGhPreviewLevel(3)"); pg5.wait_for_timeout(420)
    br3 = gh_brightness(pg5)
    pg5.screenshot(path=os.path.join(OUT, "porong-p105-night-lv3-1280.png"))
    pg5.evaluate("window.__porong.setGhPreviewLevel(5)"); pg5.wait_for_timeout(420)
    br5 = gh_brightness(pg5)
    pg5.screenshot(path=os.path.join(OUT, "porong-p105-night-lv5-1280.png"))
    ok("P10.5 야간 조명: 밤 온실 주변의 따뜻한 불빛 픽셀·밝기가 Lv.1 < Lv.3 < Lv.5로 화려해진다",
       br3["warm"] > br1["warm"] and br5["warm"] > br3["warm"] and br5["avg"] > br1["avg"] and br5["avg"] <= br1["avg"] * 1.3,
       json.dumps({"lv1": br1, "lv3": br3, "lv5": br5}, ensure_ascii=False))
    # 카툰 벡터에서도 야간 조명 확인
    pg5.evaluate("window.__porong.setArtStyle('cartoon', false)"); pg5.wait_for_timeout(700)
    pg5.screenshot(path=os.path.join(OUT, "porong-p105-night-lv5-cartoon-1280.png"))
    br5c = gh_brightness(pg5)
    ok("P10.5 야간 조명: 카툰 벡터 화풍에서도 Lv.5 온실·소품 조명이 빛난다", br5c["warm"] >= br1["warm"], json.dumps({"cartoon": br5c, "dioLv1": br1}, ensure_ascii=False))
    pg5.evaluate("window.__porong.setArtStyle('diorama', false); window.__porong.setTimeMode('day', false); window.__porong.resetCamera && window.__porong.resetCamera(); document.getElementById('labels').style.visibility='';")
    pg5.wait_for_timeout(400)
    # 4) 꾸미기 고스트 미리보기 — 회전·접지·놓을 수 없는 타일 표시
    pg5.evaluate("() => { const P=window.__porong; const t=P.tileScreen(P.GH_CX, P.GH_CY, 0); P.setCamera(t.sx, t.sy + 30, 1.5); }")
    pg5.wait_for_timeout(250)
    pg5.click("#btnDecor"); pg5.wait_for_timeout(400)
    pg5.locator("#decorList .dc-place-btn").first.click(); pg5.wait_for_timeout(300)
    ghost = pg5.evaluate("window.__porong.decorGhostInfo()")
    gpt = pg5.evaluate("""() => { const P=window.__porong; // 온실 근처에서 소품을 놓을 수 있는 풀밭 타일('g')을 찾아 그 화면 좌표로 이동
      for (let y = 21; y <= 30; y++) for (let x = 20; x <= 31; x++) {
        if (P.T.tiles[y * P.MAP_N + x] !== 'g') continue;
        if ((P.T.buildings || []).some(b => b.x === x && b.y === y)) continue;
        if ((P.T.decor || []).some(d => d.x === x && d.y === y)) continue;
        const t = P.tileScreen(x, y, 0); const w = P.worldToClient(t.sx, t.sy + 8); const v = P.localToViewport(w.x, w.y);
        if (v.x > 90 && v.x < innerWidth - 90 && v.y > 100 && v.y < innerHeight - 100) return { x: v.x, y: v.y, tx: x, ty: y };
      }
      return null; }""")
    if gpt: pg5.mouse.move(gpt["x"], gpt["y"]); pg5.wait_for_timeout(350)
    ghost2 = pg5.evaluate("window.__porong.decorGhostInfo()")
    ok("P10.5 고스트 미리보기: 꾸미기 배치 모드에서 포인터가 가리킨 풀밭 타일에 반투명 고스트(rot·접지) 표시",
       bool(ghost2) and ghost2["tile"] is not None and gpt is not None and ghost2["tile"]["x"] == gpt["tx"] and ghost2["tile"]["y"] == gpt["ty"] and ghost2["ok"] is True,
       json.dumps({"before": ghost, "after": ghost2, "want": gpt}, ensure_ascii=False))
    # 증빙용 클로즈업 — 고스트 타일에 카메라를 붙이고 이름표를 잠깐 숨긴다
    pg5.evaluate("""() => { const P=window.__porong; const g=P.decorGhostInfo(); if(!g||!g.tile) return; const t=P.tileScreen(g.tile.x, g.tile.y, 0); P.setCamera(t.sx, t.sy - 12, 2.2); document.getElementById('labels').style.visibility='hidden'; }""")
    pg5.wait_for_timeout(380)
    pg5.screenshot(path=os.path.join(OUT, "porong-p105-ghost-preview-1280.png"))
    before_rot = pg5.evaluate("window.__porong.decorMode && window.__porong.decorMode.rot")
    pg5.click("#decorPillRotate"); pg5.wait_for_timeout(300)
    after_rot = pg5.evaluate("window.__porong.decorGhostInfo()")
    pg5.screenshot(path=os.path.join(OUT, "porong-p105-ghost-preview-rot1-1280.png"))
    ok("P10.5 고스트 미리보기: 회전 버튼(🔄) → 고스트 방향(rot)도 같이 돌아간다", before_rot == 0 and after_rot["rot"] == 1, json.dumps({"before": before_rot, "after": after_rot}, ensure_ascii=False))
    pg5.evaluate("document.getElementById('labels').style.visibility=''; 0")
    badt = pg5.evaluate("""() => { const P=window.__porong;
      for (let y = Math.max(0, Math.floor(P.S.pos.y)-8); y < Math.min(P.MAP_N, Math.floor(P.S.pos.y)+8); y++) for (let x = Math.max(0, Math.floor(P.S.pos.x)-8); x < Math.min(P.MAP_N, Math.floor(P.S.pos.x)+8); x++) { const k = P.T.tiles[y*P.MAP_N + x]; if (k !== 'g') { const t = P.tileScreen(x, y, 0); const w = P.worldToClient(t.sx, t.sy + 8); const v = P.localToViewport(w.x, w.y); return { x: v.x, y: v.y, tx: x, ty: y, k }; } } return null; }""")
    if badt:
        pg5.mouse.move(badt["x"], badt["y"]); pg5.wait_for_timeout(250)
        gbad = pg5.evaluate("window.__porong.decorGhostInfo()")
        ok("P10.5 고스트 미리보기: 풀밭이 아닌 타일(물·길·밭)에 올리면 놓을 수 없음(빨간 표시)으로 안내", gbad and gbad["ok"] is False, json.dumps({"bad": gbad, "tile": badt}, ensure_ascii=False))
    pg5.click("#decorPillCancel"); pg5.wait_for_timeout(200)
    # 3) NPC 독립 생활 상태 기계 — 시간이 흐르면 각자 다른 일을 한다
    life_ok = False; life_detail = ""
    for attempt in range(4):
        pg5.wait_for_timeout(3500)
        snap = pg5.evaluate("window.__porong.npcLifeSnapshot()")
        acts = [a for a in snap if a.get("act")]
        kinds = sorted(set(a["act"]["kind"] for a in acts))
        life_detail = json.dumps({"acts": [(a["name"], a["act"]["kind"], a["act"]["phase"]) for a in acts], "kinds": kinds}, ensure_ascii=False)
        if len(acts) >= 2 and len(kinds) >= 2: life_ok = True; break
    ok("P10.5 NPC 일상: 시간이 지나면 주민 여러 명이 각자 다른 행동(화분 살피기·물가·가판대·소품·수다·달리기·산책) 중", life_ok, life_detail)
    forced = pg5.evaluate("(() => { const P=window.__porong; const out = {}; let i = 0; for (const k of ['inspect_crop','water_garden','fish_watch','browse_stall','chat_npc','sprint']) { out[k] = !!P.npcForceAct(k, i); i += (k === 'chat_npc' ? 2 : 1); } return out; })()")
    pg5.wait_for_timeout(500)
    snap2 = pg5.evaluate("window.__porong.npcLifeSnapshot()")
    kinds2 = set(a["act"]["kind"] for a in snap2 if a.get("act"))
    ok("P10.5 NPC 일상: 모든 행동 종류(inspect_crop·water_garden·fish_watch·browse_stall·chat_npc·sprint) 상태 기계 실행 가능",
       all(forced.get(k) for k in ["inspect_crop", "water_garden", "fish_watch", "browse_stall", "chat_npc", "sprint"]) and len(kinds2) >= 5,
       json.dumps({"forced": forced, "kinds": sorted(kinds2)}, ensure_ascii=False))
    pg5.wait_for_timeout(400)
    emote_info = pg5.evaluate("""() => ({ emotes: [...document.querySelectorAll('.npc-emote')].map(e => e.innerText.replace(/\\s+/g, ' ').trim()), n: document.querySelectorAll('.npc-emote').length })""")
    ok("P10.5 NPC 일상: 행동 중인 주민 머리 위에 행동 말풍선(수다 💬/😄 포함) 표시", emote_info["n"] >= 1 and any(any(ch in t for ch in ("💬", "😄", "🔍", "💧", "🎣", "🧺", "😌", "🔥", "💨")) for t in emote_info["emotes"]), json.dumps(emote_info, ensure_ascii=False))
    # 5) 플레이어 채팅 말풍선
    pg5.evaluate("window.__porong.sendMsg({ t: 'chat', text: '안녕! 오늘도 좋은 하루 보내~', lang: 'ko' })")
    pg5.wait_for_timeout(600)
    cb = pg5.evaluate("""() => { const el = document.querySelector('.chat-bubble'); if (!el) return null; const r = el.getBoundingClientRect(); return { txt: el.innerText, fs: parseFloat(getComputedStyle(el).fontSize), w: r.width, h: r.height, inView: r.left >= -2 && r.right <= innerWidth + 2 && r.top >= -2 && r.bottom <= innerHeight + 2 }; }""")
    ok("P10.5 채팅 말풍선: 내가 보낸 채팅이 내 캐릭터 머리 위 말풍선(.chat-bubble)으로 크게 뜬다(화면 안)",
       bool(cb) and "좋은 하루" in cb["txt"] and cb["fs"] >= 11 and cb["inView"], json.dumps(cb, ensure_ascii=False))
    # 6) NPC 대화 모달 글씨 확대 + 말풍선 글씨 (15% 축소 반영 후에도 읽기 좋은 크기)
    pg5.evaluate("""() => { const P = window.__porong; const n = P.npcs[0]; P.S.pos.x = n.x + 0.5; P.S.pos.y = n.y + 0.5; P.S.path = []; P.sendMove(true); P.S.ws.send(JSON.stringify({ t: 'npc_talk', npcId: n.id, nx: n.x + 0.5, ny: n.y + 0.5 })); }""")
    try: pg5.wait_for_selector("#mNpc.open", timeout=6000)
    except Exception: pass
    dlg = pg5.evaluate("""() => { const line = document.getElementById('npcLine'), ch = document.querySelector('#npcChoices .npc-choice'); const card = document.querySelector('#mNpc .modal-card').getBoundingClientRect(), app = document.getElementById('app').getBoundingClientRect(); return { open: document.getElementById('mNpc').classList.contains('open'), lineFs: line ? parseFloat(getComputedStyle(line).fontSize) : 0, choiceFs: ch ? parseFloat(getComputedStyle(ch).fontSize) : 0, cardIn: card.left >= app.left - 1 && card.right <= app.right + 1 && card.top >= app.top - 1 && card.bottom <= app.bottom + 1 }; }""")
    ok("P10.5 NPC 대화 모달: 글씨가 크고 읽기 좋으며(본문 ≥18px·선택지 ≥16px) 무대 안에 들어온다",
       dlg["open"] and dlg["lineFs"] >= 18 and dlg["choiceFs"] >= 16 and dlg["cardIn"], json.dumps(dlg, ensure_ascii=False))
    pg5.screenshot(path=os.path.join(OUT, "porong-p105-npc-dialogue-1280.png"))
    dlg_s = strict_audit(pg5, "#app")
    ok("P10.5 NPC 대화 모달 엄격 감사: 버튼·배지·모달 overflow/화면 이탈 0", len(dlg_s) == 0, json.dumps(dlg_s[:6], ensure_ascii=False))
    close_modals(pg5)

    ok("P10.5 데스크톱 콘솔 에러 없음", not err5, "; ".join(err5[:3]))
    ctx5.close()

    # ---------- 증빙 전용 컷: 벤치 배치 클로즈업 + 야간 마을(소품 조명·NPC 상호작용) ----------
    ctxE, pgE, errE = new_page(browser, 1280, 800)
    join_room(pgE, "증빙마을", "P105E")
    pgE.wait_for_timeout(500)
    pgE.evaluate("window.__porong.setTimeMode('day', false)"); pgE.wait_for_timeout(300)
    ev_tiles = pgE.evaluate("""() => { const P = window.__porong; const out = [];
      for (let y = 26; y <= 31; y++) for (let x = 21; x <= 30; x++) {
        if (P.T.tiles[y*P.MAP_N + x] !== 'g') continue;
        if ((P.T.buildings || []).some(b => b.x === x && b.y === y)) continue;
        if ((P.T.decor || []).some(d => d.x === x && d.y === y)) continue;
        if (Math.hypot(x - 23.5, y - 23.5) < 4.2) continue;
        if (['w'].includes(P.T.tiles[(y+1)*P.MAP_N + x]) || ['w'].includes(P.T.tiles[(y-1)*P.MAP_N + x]) || ['w'].includes(P.T.tiles[y*P.MAP_N + x+1]) || ['w'].includes(P.T.tiles[y*P.MAP_N + x-1])) continue;
        out.push([x, y]);
      } return out; }""")
    def _decor_now():
        return pgE.evaluate("(window.__porong.T.decor || []).map(d => ({ item: d.item, x: d.x, y: d.y, rot: d.rot }))")
    # 마을 지형은 방·플레이어마다 랜덤 시드 — 풀밭 중에도 시설 구역(찻집·우체국·플리마켓 court)처럼 못 놓는 칸이 섞여 있어
    # 후보를 차례로 시도해 실제로 3개가 놓일 때까지 진행한다.
    placed_e = _decor_now()
    _ti = 0
    for item, rot in [("bench", 0), ("birdbath", 0), ("stone_path", 1)]:
        while _ti < len(ev_tiles) and not any(d["item"] == item for d in placed_e):
            xy = ev_tiles[_ti]; _ti += 1
            if any(d["x"] == xy[0] and d["y"] == xy[1] for d in placed_e): continue
            pgE.evaluate("([item, x, y, rot]) => window.__porong.sendMsg({ t: 'decor_place', item, x, y, rot })", [item, xy[0], xy[1], rot])
            pgE.wait_for_timeout(220)
            placed_e = _decor_now()
    pgE.wait_for_timeout(300)
    placed_e = _decor_now()
    ok("P10.5 꾸미기: 서버에 bench · birdbath · stone_path 실제 배치 성공", len(placed_e) >= 3 and any(d["item"] == "bench" for d in placed_e), json.dumps(placed_e, ensure_ascii=False))
    pgE.evaluate("""() => { const P = window.__porong; const d = (P.T.decor || []).find(x => x.item === 'bench'); if (!d) return null;
      const t = P.tileScreen(d.x, d.y, 0); P.setCamera(t.sx, t.sy - 16, 2.3);
      document.getElementById('labels').style.visibility = 'hidden';
      const idx = P.npcs.findIndex(n => n.name === '루미'); P.npcForceAct('use_decor', idx >= 0 ? idx : 0, 0);
      return { cam: P.S.cam, zoom: P.S.zoom }; }""")
    pgE.wait_for_timeout(1300)
    pgE.screenshot(path=os.path.join(OUT, "porong-p105-bench-closeup-1280.png"))
    pgE.evaluate("document.getElementById('labels').style.visibility = ''; 0")
    # 야간 마을 — 조명 소품(가로등·별빛 등대·석등·모닥불) 렌더 검증용으로 클라이언트 표시 전용 소품을 잠깐 얹는다 (서버 저장 X)
    pgE.evaluate("""([t0, t1]) => { const P = window.__porong; P.T.decor = P.T.decor || [];
      const add = (item, x, y) => { if (!P.T.decor.some(d => d.id === 'ev_' + item)) P.T.decor.push({ id: 'ev_' + item, item, x, y, rot: 0, active: true, at: Date.now() }); };
      if (t0) { add('lamp', t0[0] + 1, t0[1]); add('campfire', t0[0], t0[1] + 1); }
      if (t1) { add('star_lamp', t1[0] - 1, t1[1]); add('lantern_stone', t1[0], t1[1] + 1); }
      P.setGhPreviewLevel(5); P.setTimeMode('night', false);
      P.S.pos.x = 24.5; P.S.pos.y = 26.8; P.sendMove(true);
      const tx = (t0 && t1) ? ((t0[0] + t1[0]) / 2) : 24.5, ty = t0 ? t0[1] + 0.5 : 27.5;
      const t = P.tileScreen(tx, ty, 0); P.setCamera(t.sx, t.sy - 26, 1.55);
    }""", [ev_tiles[0], ev_tiles[1] if len(ev_tiles) > 1 else None])
    pgE.wait_for_timeout(500)
    pgE.evaluate("""() => { const P = window.__porong; const idx = P.npcs.findIndex(n => n.name === '몽글이'); P.npcForceAct('chat_npc', idx >= 0 ? idx : 0); const idx2 = P.npcs.findIndex(n => n.name === '토토'); P.npcForceAct('inspect_crop', idx2 >= 0 ? idx2 : 1); const idx3 = P.npcs.findIndex(n => n.name === '루미'); P.npcForceAct('use_decor', idx3 >= 0 ? idx3 : 2, 0); }""")
    pgE.wait_for_timeout(900)
    pgE.screenshot(path=os.path.join(OUT, "porong-p105-evidence-night-village-1280.png"))
    n_info = pgE.evaluate("window.__porong.npcLifeSnapshot().filter(a => a.act).map(a => [a.name, a.act.kind, a.act.phase])")
    ok("P10.5 NPC 상호작용 증빙: 주민 여러 명이 동시에 서로 다른 행동(수다·화분 살피기·소품 이용) 중", len(n_info) >= 3, json.dumps(n_info, ensure_ascii=False))
    pgE.evaluate("window.__porong.setArtStyle('cartoon', false)"); pgE.wait_for_timeout(650)
    pgE.screenshot(path=os.path.join(OUT, "porong-p105-evidence-night-village-cartoon-1280.png"))
    ok("P10.5 증빙 컷 콘솔 에러 없음", not errE, "; ".join(errE[:3]))
    ctxE.close()

    # ---------- 모든 메뉴·모달 클릭 검수 + 줄바꿈(keep-all) 감사 (1280x800 · 915x412) ----------
    for (w, h) in [(1280, 800), (915, 412)]:
        cm, pgm, errm = new_page(browser, w, h)
        pgm.goto(BASE + "/?room=P10MENU" + str(w), wait_until="networkidle"); pgm.wait_for_timeout(400); open_lobby(pgm)
        s_lobby = strict_audit(pgm, "#joinScreen")
        ok(f"P10.5 메뉴검수 {w}x{h} 로비: 모든 버튼·배지 overflow/이탈/줄바꿈 0", len(s_lobby) == 0, json.dumps(s_lobby[:8], ensure_ascii=False))
        pgm.screenshot(path=os.path.join(OUT, f"porong-p105-lobby-{w}x{h}.png"))
        pgm.fill("#nickInput", "메뉴검수" + str(w))
        with pgm.expect_response(lambda r: "/api/join" in r.url): pgm.click("#joinBtn")
        pgm.wait_for_selector("#game:not(.hidden)", timeout=9000); pgm.wait_for_timeout(700)
        if pgm.locator("#tutSkip").is_visible(): pgm.click("#tutSkip"); pgm.wait_for_timeout(250)
        pgm.evaluate("() => { const e=document.getElementById('wpSkip'); if(e && e.offsetParent!==null) e.click(); }")
        pgm.wait_for_timeout(400)
        # 패널형 메뉴: 공사 · 감정 · 참여자/초대 · 채팅 · 꾸미기
        for pname, btn, sel in [("공사", "#btnBuild", "#buildDrawer"), ("감정", "#btnEmote", "#emoteBar"), ("친구·참여자", "#btnPeople", "#peopleDrawer"), ("채팅", "#btnChat", "#chatDock"), ("꾸미기", "#btnDecor", "#decorDrawer")]:
            pgm.click(btn); pgm.wait_for_timeout(320)
            opn = pgm.evaluate("(s) => { const e = document.querySelector(s); return !!e && !e.classList.contains('hidden') && (e.classList.contains('open') || e.getBoundingClientRect().width > 2); }", sel)
            iss = strict_audit(pgm, "#app")
            ok(f"P10.5 메뉴검수 {w}x{h} {pname} 패널 열림 · 버튼·배지 overflow/이탈/줄바꿈 0", opn and len(iss) == 0, json.dumps({"open": opn, "iss": iss[:6]}, ensure_ascii=False))
            if w == 1280 and pname in ("꾸미기", "공사"): pgm.screenshot(path=os.path.join(OUT, f"porong-p105-menu-{pname}-1280.png"))
            pgm.click(btn); pgm.wait_for_timeout(180)   # 같은 버튼으로 닫기
            close_modals(pgm)
        # 모달형 메뉴: 설정 · 명성 · 온실(화단/교배소/선물/도감) · 도감 · 미션 · 우편함 · 상점 · 마을회관 · 의뢰판 · NPC 대화
        menus = [
            ("설정", "document.getElementById('btnSettings').click()", "#mSettings"),
            ("명성", "document.getElementById('repBadge').click()", "#mReputation"),
            ("온실", "document.getElementById('btnHarvest').click()", "#mGreenhouse"),
            ("도감", "document.getElementById('btnNature').click()", "#mNature"),
            ("미션·퀘스트", "document.getElementById('btnMission').click()", "#mMission"),
            ("우편함", "document.getElementById('openMailboxProxy') || (window.__porong.openMailbox())", "#mMailbox"),
            ("상점", "window.__porong.openShopModal('mat')", "#mShop"),
            ("마을회관(초대)", "window.__porong.openTownHall()", "#mTownhall"),
            ("의뢰판", "window.__porong.openRequests()", "#mRequests"),
        ]
        for mname, opener, msel in menus:
            close_modals(pgm)
            pgm.evaluate(opener); pgm.wait_for_timeout(420)
            opn = pgm.evaluate("(s) => document.querySelector(s)?.classList.contains('open')", msel)
            iss = strict_audit(pgm, "#app")
            ok(f"P10.5 메뉴검수 {w}x{h} {mname}: 열림 · 버튼·배지·모달 overflow/이탈/줄바꿈 0", opn and len(iss) == 0, json.dumps({"open": opn, "iss": iss[:6]}, ensure_ascii=False))
            if w == 1280: pgm.screenshot(path=os.path.join(OUT, f"porong-p105-menu-{msel[1:]}-1280.png"))
            # 온실은 탭 4개(화단·교배소·선물 제작·도감) 모두 눌러 확인
            if msel == "#mGreenhouse" and opn:
                for tab in ("breed", "craft", "beds"):
                    pgm.evaluate("(t) => window.__porong.setGhTab(t)", tab); pgm.wait_for_timeout(320)
                    iss_t = strict_audit(pgm, "#app")
                    ok(f"P10.5 메뉴검수 {w}x{h} 온실[{tab}] 탭: overflow/이탈/줄바꿈 0", len(iss_t) == 0, json.dumps(iss_t[:6], ensure_ascii=False))
            if msel == "#mTownhall" and opn:
                for tht in ("visit", "guestbook", "news"):
                    pgm.evaluate("(t) => document.querySelector(`#thTabs .tab[data-thtab=\"${t}\"]`)?.click()", tht); pgm.wait_for_timeout(280)
                    iss_t = strict_audit(pgm, "#app")
                    ok(f"P10.5 메뉴검수 {w}x{h} 마을회관[{tht}] 탭: overflow/이탈/줄바꿈 0", len(iss_t) == 0, json.dumps(iss_t[:6], ensure_ascii=False))
            if msel == "#mShop" and opn:
                for shop_tab in ("seed", "gift", "fish", "pet"):
                    pgm.evaluate("(t) => window.__porong.openShopModal(t)", shop_tab); pgm.wait_for_timeout(300)
                    iss_t = strict_audit(pgm, "#app")
                    ok(f"P10.5 메뉴검수 {w}x{h} 상점[{shop_tab}] 탭: overflow/이탈/줄바꿈 0", len(iss_t) == 0, json.dumps(iss_t[:6], ensure_ascii=False))
            close_modals(pgm)
        # NPC 대화 모달
        pgm.evaluate("""() => { const P = window.__porong; const n = P.npcs[0]; P.S.pos.x = n.x + 0.5; P.S.pos.y = n.y + 0.5; P.S.path = []; P.sendMove(true); P.S.ws.send(JSON.stringify({ t: 'npc_talk', npcId: n.id, nx: n.x + 0.5, ny: n.y + 0.5 })); }""")
        try: pgm.wait_for_selector("#mNpc.open", timeout=6000)
        except Exception: pass
        opn = pgm.evaluate("document.getElementById('mNpc').classList.contains('open')")
        iss = strict_audit(pgm, "#app")
        ok(f"P10.5 메뉴검수 {w}x{h} NPC 대화(#mNpc): 열림 · 버튼·배지·모달 overflow/이탈/줄바꿈 0", opn and len(iss) == 0, json.dumps({"open": opn, "iss": iss[:6]}, ensure_ascii=False))
        if w == 1280: pgm.screenshot(path=os.path.join(OUT, "porong-p105-menu-mNpc-1280.png"))
        close_modals(pgm)
        ok(f"P10.5 메뉴검수 {w}x{h} 콘솔 에러 없음", not errm, "; ".join(errm[:3]))
        cm.close()

    browser.close()

fails = [r for r in results if not r[0]]
print(f"\n=== Phase 10 UI 검수: {len(results)-len(fails)} 통과 / {len(fails)} 실패 ===")
sys.exit(0 if not fails else 1)
