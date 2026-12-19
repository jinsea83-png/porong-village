#!/usr/bin/env python3
"""포롱 온실 마을 — 배포된 원격 서버 스모크 테스트 (HTTPS + WSS)
방 코드·닉네임·캐릭터 외형(관계 태그 없음) · 48×48(2,304타일) · 건물 10채 · 주민 NPC 8명 · 만료 토큰 거부 · 나가기 정리
강제 가로모드(회전 무대·스플래시·PWA manifest) · 나무 수확 · 걸어가서만 수확(물 건너 금지)
사용법: python3 test/remote_smoke.py https://porong-village.onrender.com
"""
import asyncio, json, sys, time, re
import requests
import websockets

BASE = sys.argv[1] if len(sys.argv) > 1 else "https://porong-village.onrender.com"
WS = BASE.replace("http", "ws", 1) + "/ws"
ROOM = "PORONG-HOME"
N = 48
GH = {(23, 23), (24, 23), (23, 24), (24, 24)}
EXTRA_BLOCKED = set()  # 건물 발자리 (스냅샷에서 채움)

results = []
passed = failed = 0


def check(name, ok, detail=""):
    global passed, failed
    if ok:
        passed += 1
        results.append(f"  OK   {name}")
    else:
        failed += 1
        results.append(f"  FAIL {name}" + (f" — {detail}" if detail else ""))


def join(nick, style, token=None, avatar=None):
    # 🎖 직업 패시브 버프(2026-12-19) — 코인·자재·성장·호감도 보상이 직업에 따라 달라진다.
    #    이 스모크는 그 수치를 정확히 비교하므로, 원격에서 검수하지 않는 낚시에만 걸리는
    #    '물길지기'로 직업을 고정해 결정적으로 만든다(직업 버프 자체는 e2e_job_buffs.mjs 가 검수).
    body = {"room": ROOM, "nick": nick, "style": style, "job": "물길지기", "avatar": avatar or {"skin": 0, "outfit": 0, "hat": 0}}
    if token is not None:
        body["token"] = token
    r = requests.post(f"{BASE}/api/join", json=body, timeout=60)
    try:
        j = r.json()
    except Exception:
        j = {}
    return r.status_code, j


def leave(token):
    return requests.post(f"{BASE}/api/leave", json={"room": ROOM, "token": token}, timeout=60)


def leave_room(room, token):
    return requests.post(f"{BASE}/api/leave", json={"room": room, "token": token}, timeout=60)


def join_personal(nick, style):
    """방 코드 없이 입장 → 개인 고유 마을 자동 생성 (Phase 8)"""
    body = {"nick": nick, "style": style, "job": "물길지기", "avatar": {"skin": 0, "outfit": 0, "hat": 0}}
    r = requests.post(f"{BASE}/api/join", json=body, timeout=60)
    try:
        j = r.json()
    except Exception:
        j = {}
    return r.status_code, j


P8_CLEANUP = []  # (roomCode, token) — 테스트가 중간에 실패해도 finally 에서 정리


class BufferedWS:
    """수신 메시지를 모두 버퍼에 쌓고 원하는 것만 꺼내 기다리는 WS 헬퍼 (Phase 8 원격 스모크)"""
    def __init__(self, ws):
        self.ws = ws
        self.msgs = []
        self._ev = asyncio.Event()
        self._task = asyncio.create_task(self._reader())

    async def _reader(self):
        try:
            async for raw in self.ws:
                try:
                    self.msgs.append(json.loads(raw))
                except Exception:
                    pass
                self._ev.set()
        except Exception:
            pass

    async def send(self, obj):
        await self.ws.send(json.dumps(obj))

    async def wait(self, want, pred=None, timeout=15.0, frm=0):
        end = time.time() + timeout
        while True:
            for i in range(frm, len(self.msgs)):
                m = self.msgs[i]
                if m.get("t") == want and (pred is None or pred(m)):
                    return m
            if time.time() >= end:
                raise TimeoutError(want)
            self._ev.clear()
            try:
                await asyncio.wait_for(self._ev.wait(), timeout=max(0.05, end - time.time()))
            except asyncio.TimeoutError:
                pass

    def mark(self):
        return len(self.msgs)

    def find(self, want, pred=None):
        for m in self.msgs:
            if m.get("t") == want and (pred is None or pred(m)):
                return m
        return None

    def last(self, want):
        for m in reversed(self.msgs):
            if m.get("t") == want:
                return m
        return None

    async def close(self):
        try:
            await self.ws.close()
        except Exception:
            pass
        self._task.cancel()


async def wait_for(ws, want, pred=None, timeout=15.0):
    end = time.time() + timeout
    while time.time() < end:
        raw = await asyncio.wait_for(ws.recv(), timeout=max(0.1, end - time.time()))
        m = json.loads(raw)
        if m.get("t") == want and (pred is None or pred(m)):
            return m
    raise TimeoutError(want)


def walkable(tiles, x, y):
    if x < 0 or y < 0 or x >= N or y >= N:
        return False
    if tiles[y * N + x] == "w":
        return False
    if (x, y) in GH or (x, y) in EXTRA_BLOCKED:
        return False
    return True


def reachable(tiles, sx, sy, tx, ty):
    if not walkable(tiles, sx, sy) or not walkable(tiles, tx, ty):
        return False
    if (sx, sy) == (tx, ty):
        return True
    seen = {(sx, sy)}
    q = [(sx, sy)]
    head = 0
    while head < len(q):
        x, y = q[head]; head += 1
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if not walkable(tiles, nx, ny) or (nx, ny) in seen:
                continue
            if (nx, ny) == (tx, ty):
                return True
            seen.add((nx, ny)); q.append((nx, ny))
    return False


def near(pos, tx, ty, r=1.6):
    return abs(pos[0] - (tx + 0.5)) <= r and abs(pos[1] - (ty + 0.5)) <= r


async def main():
    t0 = time.time()
    r = requests.get(f"{BASE}/api/health", timeout=90)
    h = r.json()
    check("/api/health 200 OK", r.status_code == 200 and h.get("ok") is True, json.dumps(h, ensure_ascii=False))
    results.append(f"       (health {int((time.time()-t0)*1000)}ms, online={h.get('online')}, rooms={h.get('rooms')})")
    m = h.get("map") or {}
    check("48×48 = 2,304타일 · 16×16 블록", m.get("n") == 48 and m.get("tiles") == 2304 and m.get("blocks") == 16, str(m))

    meta = requests.get(f"{BASE}/api/meta", timeout=60).json()
    check("지형 프리셋 5종", len(meta.get("presets", [])) == 5, str([p["name"] for p in meta.get("presets", [])]))
    ops = meta.get("ops", {})
    check("테라포밍 4종", all(k in ops for k in ("path", "flower", "water", "land")), str(list(ops)))
    styles = [s.get("key") for s in meta.get("styles", [])]
    check("캐릭터 외형 14종(사람 4 + 생물 10)", len(styles) == 14 and all(k in styles for k in ("slime", "mushroom", "fox", "rabbit", "cat", "squirrel", "bear", "cactus", "duck", "frog")), str(styles))
    check("관계 태그 설정 제거(relationshipPresets 없음)", "relationshipPresets" not in meta, str(list(meta.keys())))
    check("역할(role)·정원 8명", "roles" not in meta and meta.get("maxPlayers") == 8)
    check("나무 쿨다운 30초 설정 노출", (meta.get("config") or {}).get("treeCooldownMs") == 30000, str((meta.get("config") or {}).get("treeCooldownMs")))
    check("랜덤 직업(칭호) 풀", isinstance(meta.get("jobs"), list) and len(meta["jobs"]) >= 8, str(meta.get("jobs")))
    check("온실 작물 4종 · 화분 6칸 · 출석 20일", len(meta.get("crops") or []) == 4 and meta.get("gardenPlots") == 6 and meta.get("attendDays") == 20,
          json.dumps({k: meta.get(k) for k in ("gardenPlots", "attendDays")}, ensure_ascii=False))
    gh_meta = meta.get("greenhouse") or {}
    check("온실 1번 메타: 희귀 품종 24종 · 최애 선물 레시피 4종 · 등급 3종",
          len(gh_meta.get("breeds") or []) == 24 and len(gh_meta.get("craftRecipes") or []) == 4 and len(gh_meta.get("rarities") or []) == 3,
          json.dumps({"breeds": len(gh_meta.get("breeds") or []), "craft": len(gh_meta.get("craftRecipes") or [])}))
    check("공사 도구에 밭(farm) 추가 — 5종", "farm" in ops and (ops.get("farm") or {}).get("tile") == "d" and len(ops) == 5, str(list(ops)))
    npcs_meta = meta.get("npcs") or {}
    check("NPC 메타: 선물 6종 · 템플릿 14종 이상 · 파티 비용 · 호감도 범위", len(npcs_meta.get("giftItems") or []) == 6 and npcs_meta.get("templateCount", 0) >= 14
          and (npcs_meta.get("partyCost") or {}).get("coins") == 120 and npcs_meta.get("affinityMin") == -150 and npcs_meta.get("affinityMax") == 200,
          json.dumps({k: npcs_meta.get(k) for k in ("templateCount", "affinityMin", "affinityMax")}, ensure_ascii=False))
    check("NPC 메타에 제작 선물 4종", len(npcs_meta.get("craftGiftItems") or []) == 4, str([g.get("id") for g in (npcs_meta.get("craftGiftItems") or [])]))
    check("🆕 온실 강화 메타: 레벨 5단계(6→9→12→16→20칸) · 온실 XP · 프리셋 3종(☀️/💧/🌙) · 온실 전용 희귀 작물 24종 · 교배 조건 힌트",
          [l.get("slots") for l in (gh_meta.get("levels") or [])] == [6, 9, 12, 16, 20]
          and [l.get("name") for l in (gh_meta.get("levels") or [])] == ["새싹 온실", "햇살 온실", "별빛 온실", "달빛 온실", "오로라 온실"]
          and [l.get("xpNext") for l in (gh_meta.get("levels") or [])] == [80, 160, 300, 500, None]
          and (gh_meta.get("xpGain") or {}).get("plant") == 5
          and [p.get("name") for p in (gh_meta.get("presets") or [])] == ["따뜻한 햇살", "촉촉한 안개", "별빛 보온"]
          and len(gh_meta.get("rarePlants") or []) == 24
          and all(b.get("conditionHint") and b.get("preferred") for b in (gh_meta.get("breeds") or [])),
          json.dumps({"levels": [l.get("slots") for l in (gh_meta.get("levels") or [])], "presets": [p.get("name") for p in (gh_meta.get("presets") or [])]}, ensure_ascii=False))
    check("🆕 NPC 메타: 일일 대화 상한 +20 · 최고 호감도 편지 보상 +200 · 편지 16종 · 의뢰판 3건",
          npcs_meta.get("dailyTalkCap") == 20 and npcs_meta.get("letterRewardAt") == 200
          and npcs_meta.get("lettersTotal") == 16 and npcs_meta.get("requestsPerDay") == 3
          and "선물" in (npcs_meta.get("dailyCapMsg") or ""),
          json.dumps({k: npcs_meta.get(k) for k in ("dailyTalkCap", "letterRewardAt", "lettersTotal", "requestsPerDay")}, ensure_ascii=False))

    # 강제 가로모드·스플래시·PWA manifest 서빙
    html = requests.get(BASE + "/", timeout=60).text
    check("index.html: 강제 가로 회전 스크립트(forced-landscape)", "forced-landscape" in html and "rotate(90deg)" in requests.get(BASE + "/style.css", timeout=60).text)
    check("index.html: 스플래시/타이틀 + '터치하여 시작'", 'id="splash"' in html and "터치하여 시작" in html and "포롱 온실 마을" in html)
    check("index.html: 회전 안내 배너 없음", "rotateHint" not in html)
    check("index.html: 관계 태그 UI 없음", ("관계 태그" not in html) and ("relChips" not in html) and ("relCustom" not in html))
    check("index.html: manifest 링크 + mobile-web-app-capable", 'rel="manifest" href="/manifest.json"' in html and 'name="mobile-web-app-capable" content="yes"' in html)
    _appjs = requests.get(BASE + "/app.js", timeout=60).text
    check("🆕 클라이언트: 추억의 편지 탭·도감 · 의뢰판 모달 · 온실 프리셋/증축 UI",
          all(k in html for k in ("ghPaneLetters", "mRequests", "ghReqBtn", "ghEnv", "추억의 편지"))
          and all(k in _appjs for k in ("renderGhLetters", "openRequests", "gh_preset", "gh_upgrade", "request_deliver", "letter-open")),
          json.dumps([k for k in ("ghPaneLetters", "mRequests", "ghEnv") if k not in html]))
    man_r = requests.get(BASE + "/manifest.json", timeout=60)
    try:
        man = man_r.json()
    except Exception:
        man = {}
    check("manifest.json: orientation=landscape · display=fullscreen/standalone",
          man_r.status_code == 200 and man.get("orientation") == "landscape" and man.get("display") in ("fullscreen", "standalone"),
          json.dumps({k: man.get(k) for k in ("orientation", "display")}, ensure_ascii=False))
    check("manifest.json: 이름·아이콘", man.get("name") == "포롱 온실 마을" and len(man.get("icons", [])) >= 2, str(man.get("icons")))
    for asset in ("/assets/splash-bg.png", "/assets/icon-192.png", "/assets/icon-512.png", "/assets/og-share.png"):
        rr = requests.get(BASE + asset, timeout=60)
        check(f"에셋 서빙 {asset}", rr.status_code == 200 and len(rr.content) > 1000, f"{rr.status_code} {len(rr.content)}")
    ui_assets = ["ui_coin", "ui_gem", "ui_seed", "ui_wood", "ui_stone", "ui_water", "ui_chest", "ui_mission", "ui_mail",
                 "ui_people", "ui_chat", "ui_fullscreen", "ui_settings", "ui_build", "ui_emote", "ui_greenhouse",
                 "ui_shop", "ui_townhall", "ui_gift", "ui_badge_shovel", "ui_badge_axe", "ui_badge_chat",
                 "ui_badge_greenhouse", "ui_stamp"]
    ui_bad = []
    for u in ui_assets:
        rr = requests.get(f"{BASE}/assets/{u}.png", timeout=60)
        if rr.status_code != 200 or len(rr.content) < 3000:
            ui_bad.append((u, rr.status_code, len(rr.content)))
    check("3D UI 아이콘 24종 서빙(ui_*.png)", not ui_bad, json.dumps(ui_bad))
    sprites = ["/assets/greenhouse.png", "/assets/house1.png", "/assets/house2.png", "/assets/house3.png", "/assets/house4.png",
               "/assets/shop.png", "/assets/townhall.png", "/assets/tree-apple.png",
               "/assets/tree-oak.png", "/assets/bush-flower.png", "/assets/rock.png", "/assets/log.png", "/assets/seeds.png",
               "/assets/char_gardener.png", "/assets/char_florist.png", "/assets/char_traveler.png", "/assets/char_leaf.png",
               "/assets/char_slime.png", "/assets/char_mushroom.png", "/assets/char_fox.png",
               "/assets/npc_rabbit.png", "/assets/npc_cat.png", "/assets/npc_corgi.png", "/assets/npc_raccoon.png",
               "/assets/npc_deer.png", "/assets/npc_otter.png", "/assets/npc_swan.png", "/assets/npc_bear.png",
               "/assets/npc_owl.png", "/assets/npc_frog.png", "/assets/npc_sheep.png", "/assets/npc_squirrel.png", "/assets/npc_hedgehog.png",
               "/assets/gh_dewberry.png", "/assets/gh_moonlav.png", "/assets/gh_sunsetbloom.png", "/assets/gh_starmint.png",
               "/assets/gh_goldberry.png", "/assets/gh_glasslav.png", "/assets/gh_rubyberry.png", "/assets/gh_rainbowcrown.png",
               "/assets/gh_gift_jam.png", "/assets/gh_gift_moontea.png", "/assets/gh_gift_tart.png", "/assets/gh_gift_wreath.png",
               "/assets/crop_sprout.png", "/assets/crop_strawberry.png", "/assets/crop_basil.png", "/assets/crop_lavender.png", "/assets/crop_goldapple.png"]
    small = []
    for asset in sprites:
        rr = requests.get(BASE + asset, timeout=60)
        if rr.status_code != 200 or len(rr.content) < 8000:
            small.append((asset, rr.status_code, len(rr.content)))
    check("3D 미니어처 스프라이트 50종 서빙(고해상도 PNG · 건물 10채·NPC 13종·희귀 8종·선물 4종·밭작물 5종)", not small, json.dumps(small))

    before = requests.get(f"{BASE}/api/room/{ROOM}", timeout=30).json()
    n_before = len(before.get("players", []))

    # 만료된 토큰: 새 손님을 만들지 않고 404 token-expired
    st_x, x = join("아무개", "gardener", token="stale-token-remote-smoke")
    after = requests.get(f"{BASE}/api/room/{ROOM}", timeout=30).json()
    check("만료 토큰 404 token-expired", st_x == 404 and x.get("code") == "token-expired", json.dumps(x, ensure_ascii=False)[:160])
    check("만료 토큰으로 인원 증가 없음", len(after.get("players", [])) == n_before, f"{n_before} → {len(after.get('players', []))}")

    st_a, a = join("스모크지우", "slime")
    check("슬라임 입장", st_a == 200 and a.get("ok") and a.get("token"), json.dumps(a, ensure_ascii=False)[:160])
    st_b, b = join("스모크민수", "fox")
    check("여우 입장", st_b == 200 and b.get("ok") and b.get("token"))
    st_c, c = join("스모크온실", "leaf")
    check("🆕 새싹 입장(온실 증축·의뢰판 검증용)", st_c == 200 and c.get("ok") and c.get("token"))
    me_a = (a.get("snapshot") or {}).get("me", {})
    me_b = (b.get("snapshot") or {}).get("me", {})
    check("닉네임·외형 저장 · 관계 필드 없음", me_a.get("nick") == "스모크지우" and me_a.get("style") == "slime" and "relationship" not in me_a and "relationship" not in me_b)
    check("플레이어 ID 고유", a.get("playerId") != b.get("playerId") and str(a.get("playerId", "")).startswith("p_"))
    check("친구 코드 발급(PRG-XXXX) · 플레이어마다 고유", bool(__import__("re").match(r"^PRG-[A-HJ-NP-Z2-9]{4}$", me_a.get("friendCode") or ""))
          and me_a.get("friendCode") != me_b.get("friendCode"), f"{me_a.get('friendCode')} / {me_b.get('friendCode')}")
    check("스냅샷에 role/child/curfew 없음", all(k not in me_a for k in ("role", "child", "curfew")))
    check("랜덤 직업(칭호) 보유", me_a.get("job") in (meta.get("jobs") or []), str(me_a.get("job")))
    ms = me_a.get("missions") or {}
    check("스냅샷에 미션·출석 정보", len((ms.get("daily") or {}).get("items") or []) == 4
          and len((ms.get("weekly") or {}).get("items") or []) == 5
          and (ms.get("attend") or {}).get("total") == 20,
          json.dumps({k: (list(v) if isinstance(v, dict) else v) for k, v in ms.items()}, ensure_ascii=False)[:200])
    check("스냅샷에 온실 화단(6칸)", len((me_a.get("garden") or {}).get("plots") or []) == 6)
    _g_a = me_a.get("garden") or {}
    _req_a = (me_a.get("requests") or {})
    check("🆕 스냅샷: 추억의 편지 16종(0/16) · 오늘의 의뢰판 3건(주민·상점·마을회관) · 온실 Lv.1 6칸·프리셋 3종",
          (me_a.get("letters") or {}).get("total") == 16 and (me_a.get("letters") or {}).get("count") == 0
          and len(_req_a.get("items") or []) == 3 and [i.get("kind") for i in (_req_a.get("items") or [])] == ["npc", "shop", "townhall"]
          and _g_a.get("level") == 1 and _g_a.get("slots") == 6 and len(_g_a.get("presets") or []) == 3
          and (me_a.get("letters") or {}).get("items", [{}])[0].get("sprite", "").startswith("npc_") and me_a.get("rareSeeds") == 1,
          json.dumps({"letters": (me_a.get("letters") or {}).get("total"), "req": len(_req_a.get("items") or []), "lv": _g_a.get("level")}, ensure_ascii=False))
    village_a = (a.get("snapshot") or {}).get("village", {})
    map_a = village_a.get("map", {})
    tiles = map_a.get("tiles", [])
    water = village_a.get("water", 0)
    nodes = map_a.get("nodes", {})
    decs = map_a.get("decs", [])
    trees = [d for d in decs if isinstance(d, dict) and d.get("type") == "tree"]
    check("마을 2,304타일 · 물 20~60% · 노드 64개", len(tiles) == 2304 and 0.2 <= water <= 0.6 and len(nodes) == 64,
          f"tiles={len(tiles)} water={water} nodes={len(nodes)}")
    check("마을에 나무(수확 가능한 tree dec) 존재", len(trees) > 0, str(len(trees)))
    bldgs = village_a.get("buildings") or []
    houses = [b for b in bldgs if b.get("kind") == "house"]
    check("건물 10채: 집 8 + 상점 1 + 마을회관 1 (겹침 없음 · 집 모양 4종)",
          len(bldgs) == 10 and len(houses) == 8 and len([b for b in bldgs if b.get("kind") == "shop"]) == 1
          and len([b for b in bldgs if b.get("kind") == "townhall"]) == 1
          and len({(b["x"], b["y"]) for b in bldgs}) == 10
          and all(any(h.get("sprite") == sp for h in houses) for sp in ("house1", "house2", "house3", "house4")),
          json.dumps([(b.get("id"), b.get("kind")) for b in bldgs], ensure_ascii=False))
    check("건물 앞마당(door) 비어 있음", all(tiles[b["door"]["y"] * N + b["door"]["x"]] != "w" for b in bldgs))
    for bl in bldgs:
        EXTRA_BLOCKED.add((bl["x"], bl["y"]))
    door_reach = all(reachable(tiles, 22, 25, b["door"]["x"], b["door"]["y"]) for b in bldgs)
    check("시작 광장에서 모든 건물 문(door)까지 물에 막히지 않고 도달", door_reach,
          str([(b.get("id"), b["door"]) for b in bldgs if not reachable(tiles, 22, 25, b["door"]["x"], b["door"]["y"])]))
    nodes_unreach = [k for k in nodes if not reachable(tiles, 22, 25, int(k) % N, int(k) // N)]
    check("모든 자재 노드 100% 도달 가능", len(nodes_unreach) == 0, str(nodes_unreach[:6]))
    npcs_a = village_a.get("npcs") or []
    check("초기 주민 NPC 8명 (집 8채 · 템플릿 8종 · 호감도 0 이웃)",
          len(npcs_a) == 8 and len({n.get("templateId") for n in npcs_a}) == 8
          and all(n.get("name") and n.get("species") and n.get("personality") and n.get("speechStyle") and n.get("favoriteGifts") for n in npcs_a)
          and all(n.get("affinity") == 0 and (n.get("tier") or {}).get("label") == "이웃" for n in npcs_a),
          json.dumps([n.get("name") for n in npcs_a], ensure_ascii=False))

    try:
        async with websockets.connect(f"{WS}?token={a['token']}&room={ROOM}", max_size=None) as w1, \
                   websockets.connect(f"{WS}?token={b['token']}&room={ROOM}", max_size=None) as w2:
            ww1 = await wait_for(w1, "welcome")
            ww2 = await wait_for(w2, "welcome")
            check("WSS welcome(1)", bool(ww1.get("welcome", {}).get("me", {}).get("id")), str(ww1.get("welcome", {}).get("me", {}).get("id")))
            check("WSS welcome(2)", bool(ww2.get("welcome", {}).get("me", {}).get("id")))
            check("welcome에 곡물/역할 없음", "curfew" not in ww1 and "role" not in ww1["welcome"]["me"])

            await asyncio.sleep(0.5)
            h2 = requests.get(f"{BASE}/api/health", timeout=30).json()
            check("동시 접속 2명 이상(online>=2)", h2.get("online", 0) >= 2, str(h2.get("online")))

            await w1.send(json.dumps({"t": "chat", "text": "스모크 테스트 인사", "lang": "ko"}))
            ch = await wait_for(w2, "chat")
            check("채팅 실시간 동기화", "스모크" in ch.get("msg", {}).get("text", ""), ch.get("msg", {}).get("text", ""))
            check("채팅 메시지에 style · 관계 없음", ch.get("msg", {}).get("style") == "slime" and "relationship" not in ch.get("msg", {}))

            # ---- 친구 코드 · 놀러가기 · OG 메타 ----
            code_b = me_b.get("friendCode")
            fr = requests.get(f"{BASE}/api/friend/{code_b}", timeout=30)
            fj = fr.json()
            check("/api/friend/:code → 친구 마을 정보", fr.status_code == 200 and fj.get("ok") and fj.get("nick") == "스모크민수", json.dumps(fj, ensure_ascii=False)[:160])
            og = requests.get(f"{BASE}/?visit={code_b}", timeout=60).text
            check("OG 메타(?visit=): 친구 코드 초대 제목·og:image·og:url·twitter:card",
                  'property="og:title"' in og and "친구 코드" in og and "/assets/og-share.png" in og
                  and f"?visit={code_b}" in og and "twitter:card" in og, "og tags")
            await w1.send(json.dumps({"t": "visit_code", "code": code_b}))
            vp = await wait_for(w1, "place", lambda m: m.get("place") == b["playerId"], timeout=15)
            check("친구 코드로 놀러가기(place 전환)", vp.get("village", {}).get("ownerId") == b["playerId"]
                  and vp.get("village", {}).get("ownerNick") == "스모크민수", json.dumps(vp.get("place")))
            # 놀러 간 마을 주민과 대화 (호스트 스모크민수의 주민)
            nb = (b.get("snapshot") or {}).get("village", {}).get("npcs") or []
            if nb:
                h_npc = nb[0]
                await w1.send(json.dumps({"t": "move", "x": h_npc["x"] + 0.5, "y": h_npc["y"] + 0.5, "dir": "down", "moving": False}))
                await asyncio.sleep(0.2)
                await w1.send(json.dumps({"t": "npc_talk", "npcId": h_npc["id"]}))
                vd = await wait_for(w1, "npc-dialogue", timeout=10)
                check("놀러 간 마을 주민 대화(선택지 2 · visit)", vd.get("visit") is True and len(vd.get("choices") or []) == 2,
                      json.dumps({"n": len(vd.get("choices") or []), "visit": vd.get("visit")}))
                await w1.send(json.dumps({"t": "npc_choice", "npcId": h_npc["id"], "choice": "warm"}))
                vd2 = await wait_for(w1, "npc-dialogue", timeout=10)
                check("놀러 간 주민 다정 대화 → 호감도 상승(+8~15)", 8 <= vd2.get("delta", 0) <= 15, str(vd2.get("delta")))
            hm = None
            await w1.send(json.dumps({"t": "goto", "place": a["playerId"]}))
            hm = await wait_for(w1, "place", lambda m: m.get("place") == a["playerId"], timeout=10)
            check("놀러갔다가 내 마을로 돌아가기", hm.get("village", {}).get("ownerId") == a["playerId"])

            await w2.send(json.dumps({"t": "goto", "place": a["playerId"]}))
            pl = await wait_for(w2, "place")
            check("마을 방문(goto)", pl.get("village", {}).get("ownerId") == a["playerId"],
                  str(pl.get("village", {}).get("ownerId")))
            await asyncio.sleep(0.3)
            await w1.send(json.dumps({"t": "move", "x": 22.5, "y": 24.5, "dir": "right", "moving": True}))
            mv = await wait_for(w2, "move", lambda m: m.get("id") == a["playerId"])
            check("이동 동기화(48×48 좌표)", abs(mv.get("x", 0) - 22.5) < 0.05, json.dumps(mv, ensure_ascii=False))

            # ---- 주민 NPC 대화 · 호감도 · 선물 · 마을회관 파티 (원격) ----
            await w2.send(json.dumps({"t": "goto", "place": b["playerId"]}))
            await wait_for(w2, "place")
            await w1.send(json.dumps({"t": "goto", "place": a["playerId"]}))
            await wait_for(w1, "place")
            await asyncio.sleep(0.3)
            npc0 = npcs_a[0]
            await w1.send(json.dumps({"t": "move", "x": npc0["x"] + 0.5, "y": npc0["y"] + 0.5, "dir": "down", "moving": False}))
            await asyncio.sleep(0.2)
            await w1.send(json.dumps({"t": "npc_talk", "npcId": npc0["id"]}))
            dlg = await wait_for(w1, "npc-dialogue")
            check("NPC 대화 시작(인사 + 선택지 2 · 호감도 0)",
                  dlg.get("phase") == "open" and len(dlg.get("choices") or []) == 2 and dlg.get("npc", {}).get("affinity") == 0
                  and all(c.get("key") in ("warm", "rude") for c in (dlg.get("choices") or [])),
                  json.dumps(dlg.get("npc", {}).get("name"), ensure_ascii=False))
            await w1.send(json.dumps({"t": "npc_choice", "npcId": npc0["id"], "choice": "warm"}))
            dlg2 = await wait_for(w1, "npc-dialogue")
            check("다정한 대답 → 호감도 상승(+8~15) + 2턴 질문(선택지 2)", 8 <= dlg2.get("delta", 0) <= 15 and dlg2.get("question") and len(dlg2.get("choices") or []) == 2,
                  json.dumps({"delta": dlg2.get("delta"), "aff": dlg2.get("npc", {}).get("affinity")}))
            await w1.send(json.dumps({"t": "npc_choice", "npcId": npc0["id"], "choice": "warm"}))
            dlg3 = await wait_for(w1, "npc-dialogue")
            check("2턴 대화 마무리(closed) + 호감도 추가 상승", dlg3.get("closed") is True and dlg3.get("npc", {}).get("affinity", 0) > dlg2.get("npc", {}).get("affinity", 0),
                  json.dumps({"aff": dlg3.get("npc", {}).get("affinity")}))
            await w1.send(json.dumps({"t": "shop", "action": "gift", "arg": "carrot_cake"}))
            buy = await wait_for(w1, "you", lambda m: (m.get("me", {}).get("gifts", {}) or {}).get("carrot_cake", 0) >= 1, timeout=10)
            check("상점에서 NPC 선물 구매(당근 케이크)", buy["me"]["gifts"]["carrot_cake"] == 1)
            await w1.send(json.dumps({"t": "npc_gift", "npcId": npc0["id"], "item": "carrot_cake"}))
            gf = await wait_for(w1, "npc-gift")
            check("NPC에게 선물 주기 → 호감도 상승", 3 <= gf.get("delta", 0) <= 14, json.dumps({"delta": gf.get("delta"), "fav": gf.get("favorite")}))
            # 🆕 일일 대화 상한(+20) — 대화 반복 시 상한에서 멈추고 안내, 선물은 상한 무관하게 계속 상승
            capped_msg = None
            for _i in range(6):
                await w1.send(json.dumps({"t": "npc_talk", "npcId": npc0["id"]}))
                await wait_for(w1, "npc-dialogue", timeout=10)
                await w1.send(json.dumps({"t": "npc_choice", "npcId": npc0["id"], "choice": "warm"}))
                d1 = await wait_for(w1, "npc-dialogue", timeout=10)
                if d1.get("capped"):
                    capped_msg = d1; break
                if d1.get("choices"):
                    await w1.send(json.dumps({"t": "npc_choice", "npcId": npc0["id"], "choice": "warm"}))
                    d2 = await wait_for(w1, "npc-dialogue", timeout=10)
                    if d2.get("capped"):
                        capped_msg = d2; break
            check("🆕 대화 호감도 일일 상한(+20) — 상한 도달 시 안내 문구 · 호감도 증가 0(상한에서 멈춤)",
                  bool(capped_msg) and capped_msg.get("capped") is True
                  and "오늘은 충분히 친해졌어요! 선물로 마음을 더 전할 수 있어요" in (capped_msg.get("capNotice") or "")
                  and capped_msg.get("npc", {}).get("dailyGain") == 20
                  and capped_msg.get("npc", {}).get("dailyRemaining") == 0 and 0 <= capped_msg.get("delta", -1) <= 8,
                  json.dumps({"delta": (capped_msg or {}).get("delta"), "notice": (capped_msg or {}).get("capNotice"), "gain": (capped_msg or {}).get("npc", {}).get("dailyGain"), "aff": (capped_msg or {}).get("npc", {}).get("affinity")}, ensure_ascii=False))
            aff_cap = (capped_msg or {}).get("npc", {}).get("affinity", 0)
            await w1.send(json.dumps({"t": "shop", "action": "gift", "arg": "carrot_cake"}))
            await wait_for(w1, "you", lambda m: (m.get("me", {}).get("gifts", {}) or {}).get("carrot_cake", 0) >= 1, timeout=10)
            await w1.send(json.dumps({"t": "npc_gift", "npcId": npc0["id"], "item": "carrot_cake"}))
            gf2 = await wait_for(w1, "npc-gift", timeout=10)
            check("🆕 상한 도달 뒤에도 선물은 계속 호감도 상승(일일 상한 예외)",
                  gf2.get("delta", 0) >= 3 and gf2.get("npc", {}).get("affinity", 0) == aff_cap + gf2.get("delta", 0)
                  and gf2.get("npc", {}).get("dailyGain") == 20,
                  json.dumps({"delta": gf2.get("delta"), "aff": gf2.get("npc", {}).get("affinity"), "gain": gf2.get("npc", {}).get("dailyGain")}, ensure_ascii=False))
            # 🆕 온실 프리셋 원터치 변경 → 계속 유지
            await w1.send(json.dumps({"t": "gh_preset", "preset": "mist"}))
            gpw = await wait_for(w1, "garden", lambda m: m.get("garden", {}).get("preset") == "mist", timeout=15)
            check("🆕 온실 프리셋 원터치 변경(💧 촉촉한 안개) → garden.preset 유지 · 3종",
                  gpw["garden"].get("preset") == "mist" and len(gpw["garden"].get("presets") or []) == 3
                  and gpw["garden"].get("level") == 1 and gpw["garden"].get("slots") == 6,
                  json.dumps({"preset": gpw["garden"].get("preset"), "lv": gpw["garden"].get("level")}, ensure_ascii=False))
            await w2.send(json.dumps({"t": "party"}))
            pty = await wait_for(w2, "townhall", lambda m: any(n.get("type") == "party" for n in (m.get("townhall", {}).get("news") or [])), timeout=10)
            check("마을회관 파티 열기 → 소식 기록", any(n.get("type") == "party" for n in pty["townhall"]["news"]))
            await asyncio.sleep(0.2)

            # ---- 데일리 미션 · 출석 · 온실 화단 (원격) ----
            await w1.send(json.dumps({"t": "missions"}))
            mv2 = await wait_for(w1, "missions")
            daily = mv2["missions"]["daily"]["items"]
            check("미션 메시지: 데일리 4 · 위클리 5 · 출석 20",
                  len(daily) == 4 and len(mv2["missions"]["weekly"]["items"]) == 5 and mv2["missions"]["attend"]["total"] == 20,
                  json.dumps([i["id"] for i in daily]))
            social = next((i for i in daily if i["id"] == "social"), None)
            check("채팅 → '감정·채팅 1회' 미션 달성", bool(social) and social.get("progress", 0) >= 1 and social.get("claimable") is True,
                  json.dumps(social, ensure_ascii=False))
            await w1.send(json.dumps({"t": "claim", "kind": "daily", "id": "social"}))
            done = await wait_for(w1, "toast", lambda m: "완료" in m.get("text", ""), timeout=10)
            check("데일리 미션 보상 수령", done.get("kind") == "good", done.get("text", ""))
            await w1.send(json.dumps({"t": "claim", "kind": "daily", "id": "social"}))
            dup = await wait_for(w1, "toast", lambda m: m.get("kind") == "bad", timeout=10)
            check("같은 미션 중복 수령 거부", "이미" in dup.get("text", ""), dup.get("text", ""))

            await w1.send(json.dumps({"t": "checkin"}))
            ci = await wait_for(w1, "toast", lambda m: "출석" in m.get("text", ""), timeout=10)
            check("오늘 출석 체크", "출석" in ci.get("text", "") and ci.get("kind") == "good", ci.get("text", ""))
            await w1.send(json.dumps({"t": "checkin"}))
            ci2 = await wait_for(w1, "toast", lambda m: m.get("kind") == "bad", timeout=10)
            check("같은 날 두 번째 출석 거부", "이미" in ci2.get("text", ""), ci2.get("text", ""))

            await w1.send(json.dumps({"t": "move", "x": 22.5, "y": 25.5, "dir": "down", "moving": False}))
            await asyncio.sleep(0.2)
            await w1.send(json.dumps({"t": "plant", "plot": 0, "crop": "basil"}))
            gd = await wait_for(w1, "garden", lambda m: (m.get("garden", {}).get("plots") or [{}])[0].get("crop") == "basil", timeout=25)
            check("온실 화분에 씨앗 심기(원격)", gd["garden"]["plots"][0]["crop"] == "basil", json.dumps(gd["garden"]["plots"][0], ensure_ascii=False))
            await w1.send(json.dumps({"t": "tend", "plot": 0}))
            gt = await wait_for(w1, "garden", lambda m: (m.get("garden", {}).get("plots") or [{}])[0].get("waters") == 1, timeout=25)
            check("화분에 물 주기(원격)", gt["garden"]["plots"][0]["waters"] == 1)

            # ---- 온실 1번: 희귀 교배(첫 교배 100%) → NPC 최애 선물 제작 (원격) ----
            await w1.send(json.dumps({"t": "garden"}))
            g0 = await wait_for(w1, "garden", lambda m: "breeds" in (m.get("garden") or {}), timeout=15)
            check("입문 작물 지급 + 희귀 도감 24종 준비(원격)",
                  g0["garden"]["crops"].get("basil", 0) >= 2 and g0["garden"]["crops"].get("strawberry", 0) >= 2
                  and len(g0["garden"]["breeds"]) == 24 and len(g0["garden"]["recipes"]) == 4
                  and g0["garden"].get("firstBreed") is True and g0["garden"]["progress"]["found"] == 0,
                  json.dumps({"crops": {k: v for k, v in g0["garden"]["crops"].items() if v}, "breeds": len(g0["garden"]["breeds"])}, ensure_ascii=False))
            await w1.send(json.dumps({"t": "breed", "a": "basil", "b": "strawberry"}))
            # 서버 이벤트 순서: you → garden → breed-result → toast
            byou = await wait_for(w1, "you", lambda m: (m.get("me", {}).get("garden", {}).get("crops") or {}).get("dewberry") == 1, timeout=20)
            gb = await wait_for(w1, "garden", lambda m: "dewberry" in (m.get("garden", {}).get("discovered") or []), timeout=15)
            br = await wait_for(w1, "breed-result", timeout=20)
            check("첫 교배(바질+딸기 → 이슬딸기 100%) 성공 · 새 도감(원격)",
                  br.get("success") is True and br.get("isNew") is True and br.get("chance") == 100 and (br.get("breed") or {}).get("key") == "dewberry",
                  json.dumps({k: br.get(k) for k in ("success", "isNew", "chance")}, ensure_ascii=False))
            check("교배 후 도감 1/24 · 보유 이슬딸기 1 · 첫 교배 보장 종료",
                  gb["garden"]["progress"]["found"] == 1 and gb["garden"]["crops"].get("dewberry") == 1 and gb["garden"].get("firstBreed") is False,
                  json.dumps(gb["garden"]["progress"]))
            await w1.send(json.dumps({"t": "craft", "id": "dewberry_jam"}))
            # 서버 이벤트 순서: you → garden → craft-result → toast
            cy = await wait_for(w1, "you", lambda m: (m.get("me", {}).get("gifts") or {}).get("dewberry_jam") == 1, timeout=20)
            cg = await wait_for(w1, "garden", lambda m: m.get("garden", {}).get("crops", {}).get("dewberry") == 0, timeout=15)
            cr = await wait_for(w1, "craft-result", timeout=20)
            check("희귀 작물로 NPC 최애 선물 제작(이슬딸기 잼) · 좋아하는 주민 안내(원격)",
                  (cr.get("gift") or {}).get("id") == "dewberry_jam" and (cr.get("gift") or {}).get("name") == "이슬딸기 잼",
                  json.dumps((cr.get("gift") or {}).get("lovers", []), ensure_ascii=False)[:160])
            check("제작한 최애 선물이 보유 선물 목록에 추가(원격)", (cy["me"]["gifts"] or {}).get("dewberry_jam") == 1
                  and cg["garden"]["recipes"] is not None,
                  json.dumps(cy["me"]["gifts"], ensure_ascii=False)[:120])
            await w1.send(json.dumps({"t": "craft", "id": "moontea"}))
            cbad = await wait_for(w1, "toast", lambda m: m.get("kind") == "bad", timeout=10)
            check("재료 없는 선물 제작은 거부(원격)", cbad.get("code") == "no-crop", json.dumps(cbad, ensure_ascii=False)[:120])

            # ---- 야외 밭: 다 자란 작물 수확 → 다시 자람 · 빈 밭에 씨앗 심기 (원격) ----
            await w1.send(json.dumps({"t": "sync"}))
            vv = await wait_for(w1, "welcome", timeout=15)
            farm_map = ((vv.get("welcome", {}).get("village", {}).get("map", {}) or {}).get("farm") or {})
            tiles_r = (vv.get("welcome", {}).get("village", {}).get("map", {}) or {}).get("tiles")
            ready_keys = [int(k) for k, v in farm_map.items() if v.get("readyAt", 0) == 0]
            check("야외 밭 스냅샷: 대표 밭 16칸 + 집 8채 앞마당 밭 확장(밭 흙 140칸+ · 다 자란 작물 100그루+)(원격)",
                  len(farm_map) >= 100 and len(ready_keys) >= 1 and tiles_r is not None and sum(1 for t in tiles_r if t == "d") >= 140
                  and sum(1 for t in tiles_r if t == "d") > len(farm_map),
                  json.dumps({"farm": len(farm_map), "ready": len(ready_keys), "d": (sum(1 for t in tiles_r if t == "d") if tiles_r else None)}))
            if ready_keys:
                fi = ready_keys[0]; fx_, fy_ = fi % N, fi // N
                f_crop = farm_map[str(fi)]["crop"]
                crops_before = (cy["me"].get("garden", {}) or {}).get("crops", {}).get(f_crop, 0)
                coins_before_f = cy["me"]["coins"]
                await w1.send(json.dumps({"t": "move", "x": fx_ + 0.5, "y": fy_ + 0.5, "dir": "down", "moving": False}))
                await asyncio.sleep(0.25)
                await w1.send(json.dumps({"t": "farm_harvest", "idx": fi}))
                ffx = await wait_for(w1, "fx", lambda m: m.get("kind") == "farm" and m.get("idx") == fi, timeout=15)
                ffarm = await wait_for(w1, "farm", lambda m: (m.get("farm", {}).get(str(fi)) or {}).get("regrow") is True, timeout=15)
                fyou = await wait_for(w1, "you", lambda m: m.get("me", {}).get("coins", 0) == coins_before_f + 15, timeout=15)
                check("야외 밭 작물 수확(원격): 보유 작물 +1 · 코인 +15 · 꽃씨 +1 · 팝 fx",
                      ffx.get("crop") == f_crop and fyou["me"]["garden"]["crops"].get(f_crop, 0) == crops_before + 1 and ffx.get("seed") == 1,
                      json.dumps({"crop": f_crop, "coins": fyou["me"]["coins"]}, ensure_ascii=False))
                check("수확한 밭은 다시 자라는 중(regrow · readyAt 미래 · 원격)",
                      ffarm["farm"][str(fi)]["crop"] == f_crop and ffarm["farm"][str(fi)]["readyAt"] > 0,
                      json.dumps(ffarm["farm"][str(fi)], ensure_ascii=False))
                # 🆕 야외 밭 날씨 효과: 비 오는 날 수확 → 물 보너스(작물 +2 · 코인 +20)
                if len(ready_keys) > 1:
                    fi2 = ready_keys[1]; fx2_, fy2_ = fi2 % N, fi2 // N
                    f_crop2 = farm_map[str(fi2)]["crop"]
                    base_crops2 = (cy["me"].get("garden", {}) or {}).get("crops", {})
                    expect_before2 = base_crops2.get(f_crop2, 0) + (1 if f_crop2 == f_crop else 0)
                    coins_before_r = coins_before_f + 15
                    await w1.send(json.dumps({"t": "move", "x": fx2_ + 0.5, "y": fy2_ + 0.5, "dir": "down", "moving": False}))
                    await asyncio.sleep(0.25)
                    await w1.send(json.dumps({"t": "farm_harvest", "idx": fi2, "weather": "rain"}))
                    rfx = await wait_for(w1, "fx", lambda m: m.get("kind") == "farm" and m.get("idx") == fi2, timeout=15)
                    ryou = await wait_for(w1, "you", lambda m: m.get("me", {}).get("coins", 0) == coins_before_r + 20, timeout=15)
                    after2 = ryou["me"]["garden"]["crops"].get(f_crop2, 0)
                    check("🆕 야외 밭 비 오는 날 물 보너스: 작물 +2 · 코인 +20 (원격)",
                          rfx.get("count") == 2 and rfx.get("rainBonus") is True and rfx.get("coins") == 20
                          and after2 == expect_before2 + 2,
                          json.dumps({"crop": f_crop2, "count": rfx.get("count"), "expect": expect_before2 + 2, "after": after2, "coins": ryou["me"]["coins"]}, ensure_ascii=False))
            if tiles_r is not None:
                empties = [i for i, t in enumerate(tiles_r) if t == "d" and str(i) not in farm_map]
                check("빈 밭 타일 존재(원격)", len(empties) >= 1, str(empties[:4]))
                if empties:
                    ei = empties[0]; ex_, ey_ = ei % N, ei // N
                    await w1.send(json.dumps({"t": "move", "x": ex_ + 0.5, "y": ey_ + 0.5, "dir": "down", "moving": False}))
                    await asyncio.sleep(0.25)
                    await w1.send(json.dumps({"t": "farm_plant", "idx": ei, "crop": "basil"}))
                    fpm = await wait_for(w1, "farm", lambda m: (m.get("farm", {}).get(str(ei)) or {}).get("planted") is True, timeout=15)
                    check("빈 밭에 씨앗 심기(원격 · planted · readyAt 미래)",
                          fpm["farm"][str(ei)]["crop"] == "basil" and fpm["farm"][str(ei)]["readyAt"] > 0,
                          json.dumps(fpm["farm"][str(ei)], ensure_ascii=False))


            # ---- 걸어가서만 수확: 시작 위치(22.5, 25.5)에서 먼 노드는 원격 거부 ----
            await w1.send(json.dumps({"t": "move", "x": 22.5, "y": 25.5, "dir": "down", "moving": False}))
            await asyncio.sleep(0.2)
            start = (22.5, 25.5)
            reach_nodes = []
            for k in nodes:
                i = int(k); nx, ny = i % N, i // N
                if near(start, nx, ny):
                    continue
                if reachable(tiles, 22, 25, nx, ny):
                    stand = None
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        sx, sy = nx + dx, ny + dy
                        if walkable(tiles, sx, sy) and reachable(tiles, 22, 25, sx, sy):
                            stand = (sx, sy); break
                    if stand:
                        reach_nodes.append((i, nx, ny, stand))
            far_nodes = [k for k in nodes if not near(start, int(k) % N, int(k) // N)]
            check("멀리 있는 노드 존재", len(far_nodes) > 0, str(len(far_nodes)))
            if far_nodes:
                idx_far = int(far_nodes[0])
                await w1.send(json.dumps({"t": "gather", "idx": idx_far}))
                tmsg = await wait_for(w1, "toast", lambda m: m.get("kind") == "bad" and m.get("code") in ("too-far", "blocked"))
                check("멀리서 원격 채집 거부(too-far/blocked)", tmsg.get("code") in ("too-far", "blocked"), json.dumps(tmsg, ensure_ascii=False))
            if reach_nodes:
                idx_ok, nx, ny, stand = reach_nodes[0]
                await w1.send(json.dumps({"t": "move", "x": stand[0] + 0.5, "y": stand[1] + 0.5, "dir": "down", "moving": False}))
                await asyncio.sleep(0.2)
                await w1.send(json.dumps({"t": "gather", "idx": idx_ok}))
                fx = await wait_for(w1, "fx", lambda m: m.get("kind") == "gather")
                you = await wait_for(w1, "you", lambda m: "mats" in m.get("me", {}), timeout=10)
                check("걸어가서 가까이서 채집 성공 + 떠오르는 fx", bool(you.get("me", {}).get("mats")) and fx.get("count", 0) >= 1, json.dumps(fx, ensure_ascii=False)[:160])
            else:
                results.append("       (이 마을은 시작 섬에서 걸어갈 수 있는 노드가 없음 — 건너편 채집 확인 생략)")

            # ---- 나무 흔들기 수확 + 쿨다운 (걸어갈 수 있는 나무가 있을 때) ----
            reach_trees = []
            for d in trees:
                tx, ty = d["x"], d["y"]
                if near(start, tx, ty):
                    stand = (tx, ty)
                else:
                    stand = None
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        sx, sy = tx + dx, ty + dy
                        if walkable(tiles, sx, sy) and reachable(tiles, 22, 25, sx, sy):
                            stand = (sx, sy); break
                if stand:
                    reach_trees.append((ty * N + tx, stand))
            if reach_trees:
                tidx, stand = reach_trees[0]
                await w1.send(json.dumps({"t": "move", "x": stand[0] + 0.5, "y": stand[1] + 0.5, "dir": "down", "moving": False}))
                await asyncio.sleep(0.2)
                await w1.send(json.dumps({"t": "tree", "idx": tidx}))
                try:
                    fx2 = await wait_for(w1, "fx", lambda m: m.get("kind") == "tree")
                except (TimeoutError, asyncio.TimeoutError):
                    results.append("       (stage: fx tree timeout)")
                    raise
                you2 = await wait_for(w1, "you", lambda m: bool((m.get("me", {}).get("treeCd") or {})))
                check("나무 수확 보상(wood·coins) + treeCd", fx2.get("wood", 0) >= 2 and fx2.get("coins", 0) >= 4 and str(tidx) in you2["me"]["treeCd"], json.dumps(fx2, ensure_ascii=False)[:160])
                await w1.send(json.dumps({"t": "tree", "idx": tidx}))
                cd = await wait_for(w1, "toast", lambda m: m.get("kind") == "bad")
                check("나무 쿨다운 중 재수확 거부 안내", cd.get("code") == "cooldown" and "초 뒤" in cd.get("text", ""), json.dumps(cd, ensure_ascii=False))
            else:
                results.append("       (이 마을 시작 섬에는 걸어갈 수 있는 나무가 없음 — 나무 수확은 로컬 테스트에서 검증)")
                await w1.send(json.dumps({"t": "tree", "idx": trees[0]["y"] * N + trees[0]["x"]}))
                tmr = await wait_for(w1, "toast", lambda m: m.get("kind") == "bad")
                check("건너편 나무는 수확 거부(물 건너 막힘 또는 멂)", tmr.get("code") in ("blocked", "too-far"), json.dumps(tmr, ensure_ascii=False))

            # 물 비율 제한(20~60%) 제거 확인 — 마지막에 (남은 메시지가 뒤 검사에 섮이지 않게)
            await w1.send(json.dumps({"t": "terra", "op": "water", "bx": 0, "by": 0}))
            try:
                tt = await wait_for(w1, "toast", lambda m: "물 비율" in m.get("text", "") or m.get("kind") == "good", timeout=8)
                check("물 비율 제한 없음(공사 가드 메시지 없음)", "물 비율" not in tt.get("text", ""), tt.get("text", ""))
            except (TimeoutError, asyncio.TimeoutError):
                check("물 비율 제한 없음(공사 가드 메시지 없음)", True, "이미 그 상태(응답 없음) — 가드 메시지는 오지 않음")

            # 프로필 수정: 외형 변경 (관계 항목 없음)
            await w1.send(json.dumps({"t": "profile", "patch": {"style": "mushroom"}}))
            mm = None
            try:
                mm = await wait_for(w1, "you", lambda m: m.get("me", {}).get("style") == "mushroom", timeout=12)
            except (TimeoutError, asyncio.TimeoutError):
                pass
            check("프로필에서 외형 변경", bool(mm) and mm["me"].get("style") == "mushroom" and "relationship" not in mm["me"],
                  json.dumps(mm, ensure_ascii=False)[:120] if mm else "timeout")

        # 🆕 신선한 플레이어 C: 온실 증축 1→2단계 · 의뢰판 · 추억의 편지 (원격)
        async with websockets.connect(f"{WS}?token={c['token']}&room={ROOM}", max_size=None) as w3:
            ww3 = await wait_for(w3, "welcome", timeout=20)
            me_c = ww3.get("welcome", {}).get("me", {})
            gc = me_c.get("garden", {})
            check("🆕 새 플레이어 온실: Lv.1 6칸 · 온실 XP 0/80 · 프리셋 3종(☀️/💧/🌙) · 증축 비용 안내",
                  gc.get("level") == 1 and gc.get("slots") == 6 and len(gc.get("presets") or []) == 3
                  and gc.get("xp") == 0 and gc.get("xpNext") == 80
                  and (gc.get("nextLevel") or {}).get("cost", {}).get("coins") == 400 and (gc.get("nextLevel") or {}).get("slots") == 9,
                  json.dumps({"lv": gc.get("level"), "slots": gc.get("slots"), "next": gc.get("nextLevel")}, ensure_ascii=False))
            await w3.send(json.dumps({"t": "gh_preset", "preset": "star"}))
            gp3 = await wait_for(w3, "garden", lambda m: m.get("garden", {}).get("preset") == "star", timeout=15)
            check("🆕 온실 프리셋 변경(🌙 별빛 보온) · 유지", gp3["garden"].get("preset") == "star")
            c0 = me_c.get("coins", 0); wood0 = (me_c.get("mats") or {}).get("wood", 0); stone0 = (me_c.get("mats") or {}).get("stone", 0)
            await w3.send(json.dumps({"t": "gh_upgrade"}))
            # 이벤트 순서: you → garden → fx → toast (먼저 오는 you 를 먼저 받는다)
            up2y = await wait_for(w3, "you", lambda m: m.get("me", {}).get("garden", {}).get("level") == 2, timeout=15)
            up2g = await wait_for(w3, "garden", lambda m: m.get("garden", {}).get("level") == 2, timeout=15)
            check("🆕 온실 증축 1→2단계: 화분 6→9칸 · 햇살 온실(🌿🌿) · 코인 400·목재 40·돌 25 소모 (원격)",
                  up2g["garden"].get("slots") == 9 and len(up2g["garden"].get("plots") or []) == 9
                  and up2g["garden"].get("levelName") == "햇살 온실" and up2g["garden"].get("levelBadge") == "🌿🌿"
                  and up2y["me"].get("coins") == c0 - 400 and (up2y["me"].get("mats") or {}).get("wood") == wood0 - 40
                  and (up2y["me"].get("mats") or {}).get("stone") == stone0 - 25,
                  json.dumps({"lv": up2g["garden"].get("level"), "slots": up2g["garden"].get("slots"), "coins": up2y["me"].get("coins")}, ensure_ascii=False))
            await w3.send(json.dumps({"t": "gh_upgrade"}))
            # 거부도 이벤트가 아니라 toast 하나만 온다
            up3bad = await wait_for(w3, "toast", lambda m: m.get("kind") == "bad", timeout=10)
            check("🆕 자원 부족 시 3단계 증축 거부 안내(코인 부족)", "부족" in up3bad.get("text", ""), up3bad.get("text", ""))
            # 오늘의 의뢰판
            await w3.send(json.dumps({"t": "requests"}))
            rq3 = (await wait_for(w3, "requests", timeout=15)).get("requests", {})
            ritems = rq3.get("items") or []
            check("🆕 오늘의 의뢰판 3건(주민 NPC · 🛒 상점 · 🏛 마을회관) · 보상 표시 (원격)",
                  len(ritems) == 3 and [i.get("kind") for i in ritems] == ["npc", "shop", "townhall"]
                  and all((i.get("requester") or {}).get("name") and i.get("itemName") and (i.get("rewardText") or "").startswith("🪙") for i in ritems),
                  json.dumps([[i.get("kind"), i.get("itemKey"), i.get("need")] for i in ritems], ensure_ascii=False))
            payable = next((i for i in ritems if i.get("canDeliver")), None)
            if payable:
                await w3.send(json.dumps({"t": "request_deliver", "id": payable["id"]}))
                await wait_for(w3, "requests", lambda m: any(x.get("id") == payable["id"] and x.get("delivered") for x in (m.get("requests", {}).get("items") or [])), timeout=15)
                await w3.send(json.dumps({"t": "request_claim", "id": payable["id"]}))
                rcy = await wait_for(w3, "you", lambda m: m.get("me", {}).get("coins", 0) > up2y["me"].get("coins", 0), timeout=15)
                rc = await wait_for(w3, "requests", lambda m: any(x.get("id") == payable["id"] and x.get("claimed") for x in (m.get("requests", {}).get("items") or [])), timeout=15)
                check("🆕 의뢰 납품 → 보상 수령(코인 지급 · claimed) (원격)",
                      rc["requests"].get("completed") == 1 and rc["requests"].get("claimed") == 1,
                      json.dumps({"coins": rcy["me"].get("coins"), "completed": rc["requests"].get("completed")}))
            else:
                await w3.send(json.dumps({"t": "request_deliver", "id": ritems[0]["id"]}))
                rbad = await wait_for(w3, "toast", lambda m: m.get("kind") == "bad", timeout=10)
                check("🆕 의뢰판: 보유 부족 시 납품 거부 안내(희귀 씨앗·코인 보상 안내 포함) (원격)",
                      rbad.get("code") == "lack" and len(ritems) == 3, json.dumps(rbad, ensure_ascii=False))
            # 추억의 편지
            await w3.send(json.dumps({"t": "letters"}))
            lt3 = (await wait_for(w3, "letters", timeout=15)).get("letters", {})
            check("🆕 도감 💌 추억의 편지 16종 수집 뷰(0/16 · 캐릭터 사진·고유 문구·잠금) (원격)",
                  lt3.get("total") == 16 and lt3.get("count") == 0 and len(lt3.get("items") or []) == 16
                  and all(i.get("body") and i.get("title") and i.get("sprite") for i in lt3.get("items") or [])
                  and len({i.get("body") for i in lt3.get("items") or []}) == 16,
                  json.dumps({"total": lt3.get("total"), "count": lt3.get("count")}))

        # =====================================================================
        # 🤝 Phase 8 — 개인 고유 마을 자동 생성 · 협동 5종 · NPC 선제 접근 · 첫 시작 튜토리얼 (원격)
        # =====================================================================
        cm8 = meta.get("coop") or {}
        check("🆕 Phase8 /api/meta coop — 미션 300초 · 보물 120초 · 물주기 하루 5회(🪙10🌸2) · NPC 선제 접근 75초 · 보물상자 3개 · 튜토리얼 4단계 · 어뷰징 방지(쿨다운 180초·선물 10/5/10)",
              cm8.get("missionSec") == 300 and cm8.get("treasureSec") == 120 and cm8.get("waterDailyLimit") == 5
              and (cm8.get("waterReward") or {}).get("coins") == 10 and (cm8.get("waterReward") or {}).get("seed") == 2
              and cm8.get("npcApproachSec") == 75 and cm8.get("treasureCount") == 3 and len(cm8.get("tutorialSteps") or []) == 4
              and cm8.get("tutorialRewardText") == "🪙+100 · 🪵+20 · 🌸+15 · 🌰+1"
              and cm8.get("treasureCooldownSec") == 180 and cm8.get("giftDailyLimit") == 10
              and cm8.get("giftSameTargetDailyLimit") == 5 and cm8.get("giftMaxAmount") == 10,
              json.dumps({k: cm8.get(k) for k in ("missionSec", "treasureSec", "waterDailyLimit", "npcApproachSec", "treasureCount", "treasureCooldownSec", "giftDailyLimit", "giftSameTargetDailyLimit", "giftMaxAmount")}, ensure_ascii=False))

        stA, JA = join_personal("스모크개인A", "gardener")
        stB, JB = join_personal("스모크개인B", "fox")
        roomA8 = (JA.get("room") or {}).get("code")
        roomB8 = (JB.get("room") or {}).get("code")
        P8_CLEANUP.extend([(roomA8, JA.get("token")), (roomB8, JB.get("token"))])
        check("🆕 Phase8 개인 마을: 방 코드 없이 입장 → 유저마다 고유 V-XXXXXX 마을 자동 생성(personal:true · '닉네임의 온실 마을') · 서로 다른 방",
              stA == 200 and stB == 200 and (JA.get("personal") is True) and (JB.get("personal") is True)
              and str(roomA8).startswith("V-") and str(roomB8).startswith("V-") and roomA8 != roomB8
              and (JA.get("room") or {}).get("name") == "스모크개인A의 온실 마을" and (JB.get("room") or {}).get("name") == "스모크개인B의 온실 마을",
              json.dumps([roomA8, roomB8], ensure_ascii=False))
        rj = requests.post(f"{BASE}/api/join", json={"token": JA.get("token")}, timeout=60)
        rjj = rj.json() if rj.status_code == 200 else {}
        check("🆕 Phase8 개인 마을: 토큰 재접속(방 코드 없이) → 내 마을 그대로 유지",
              rj.status_code == 200 and rjj.get("resumed") is True and (rjj.get("room") or {}).get("code") == roomA8
              and rjj.get("playerId") == JA.get("playerId"), json.dumps(rjj.get("room") or {}, ensure_ascii=False))
        snA = (JA.get("snapshot") or {}).get("me") or {}
        check("🆕 Phase8 새 마을 유저: 튜토리얼 미완료(done:false · 4단계) · 방명록 0 · 물주기 하루 5회 · village.coop 제공",
              (snA.get("tutorial") or {}).get("done") is False and len((snA.get("tutorial") or {}).get("steps") or []) == 4
              and (snA.get("guestbook") or {}).get("total") == 0 and (snA.get("coopDaily") or {}).get("limit") == 5
              and bool(((JA.get("snapshot") or {}).get("village") or {}).get("coop")), json.dumps(snA.get("tutorial"), ensure_ascii=False)[:160])

        wsA = await websockets.connect(f"{WS}?token={JA['token']}&room={roomA8}", max_size=None)
        wsB = await websockets.connect(f"{WS}?token={JB['token']}&room={roomB8}", max_size=None)
        wA = BufferedWS(wsA); wB = BufferedWS(wsB)
        try:
            wwA = await wA.wait("welcome", timeout=25)
            wwB = await wB.wait("welcome", timeout=25)
            cA0 = wwA["welcome"]["me"]["coins"]; wdA0 = wwA["welcome"]["me"]["mats"]["wood"]; sdA0 = wwA["welcome"]["me"]["mats"]["seed"]; rsA0 = wwA["welcome"]["me"].get("rareSeeds", 0)
            cB0 = wwB["welcome"]["me"]["coins"]; wdB0 = wwB["welcome"]["me"]["mats"]["wood"]; rsB0 = wwB["welcome"]["me"].get("rareSeeds", 0)

            # 첫 시작 튜토리얼 + 환영 보상 (A 완료 / B 건너뛰기)
            mA = wA.mark()
            await wA.send({"t": "tutorial_step", "step": 2})
            ts2 = await wA.wait("tutorial", lambda m: (m.get("tutorial") or {}).get("step") == 2, timeout=8, frm=mA)
            check("🆕 Phase8 튜토리얼 단계 저장(tutorial_step 2 → step 2)", (ts2.get("tutorial") or {}).get("step") == 2)
            mA2 = wA.mark()
            await wA.send({"t": "tutorial_complete"})
            ttA = await wA.wait("tutorial", lambda m: m.get("completed"), timeout=8, frm=mA2)
            yTA = await wA.wait("you", lambda m: m["me"]["coins"] == cA0 + 100, timeout=8, frm=mA2)
            check("🆕 Phase8 튜토리얼 완료 → 환영 보상 지급(🪙+100 · 🪵+20 · 🌸+15 · 🌰+1) · 완료 토스트",
                  ttA.get("rewarded") is True and ttA.get("rewardText") == "🪙+100 · 🪵+20 · 🌸+15 · 🌰+1"
                  and yTA["me"]["mats"]["wood"] == wdA0 + 20 and yTA["me"]["mats"]["seed"] == sdA0 + 15 and yTA["me"].get("rareSeeds", 0) == rsA0 + 1
                  and (yTA["me"].get("tutorial") or {}).get("done") is True and wA.find("toast", lambda m: "튜토리얼 완료" in (m.get("text") or "")) is not None,
                  json.dumps(ttA, ensure_ascii=False)[:160])
            await wB.send({"t": "tutorial_skip"})
            ttB = await wB.wait("tutorial", lambda m: m.get("skipped"), timeout=8)
            check("🆕 Phase8 튜토리얼 건너뛰기 → 보상 없이 완료(skipped:true · rewarded:false)",
                  (ttB.get("tutorial") or {}).get("done") is True and (ttB.get("tutorial") or {}).get("rewarded") is False,
                  json.dumps(ttB.get("tutorial"), ensure_ascii=False))

            # 친구 코드로 놀러가기 (서로 다른 개인 마을)
            mvA = wA.mark()
            await wA.send({"t": "visit_code", "code": (JB.get("snapshot") or {}).get("me", {}).get("friendCode")})
            plA = await wA.wait("place", lambda m: m.get("visit") is True, timeout=12, frm=mvA)
            check("🆕 Phase8 친구 코드로 다른 개인 마을에 놀러가기(place=방코드:플레이어 · visit:true · village.coop 포함)",
                  plA.get("place") == f"{roomB8}:{JB.get('playerId')}" and (plA.get("village") or {}).get("ownerNick") == "스모크개인B"
                  and bool((plA.get("village") or {}).get("coop")) and (plA.get("village") or {}).get("roomCode") == roomB8,
                  json.dumps(plA.get("place"), ensure_ascii=False))
            host_key = f"{roomB8}:{JB.get('playerId')}"
            prB = await wB.wait("presence", lambda m: any(pr.get("id") == JA.get("playerId") and pr.get("place") == host_key for pr in (m.get("presence") or [])), timeout=12, frm=0)
            prEntry = next((pr for pr in (prB or {}).get("presence", []) if pr.get("id") == JA.get("playerId") and pr.get("place") == host_key), {})
            check("🆕 Phase8 놀러 간 손님이 집주인 presence 에도 보임(손님 place=집주인 마을 키 · room=손님 방)",
                  prB is not None and prEntry.get("place") == host_key and prEntry.get("room") == roomA8 and prEntry.get("nick") == "스모크개인A",
                  json.dumps(prEntry, ensure_ascii=False)[:200])
            await wA.send({"t": "move", "x": 23.5, "y": 25.5, "dir": "down", "moving": False})
            await wB.send({"t": "move", "x": 23.5, "y": 25.5, "dir": "down", "moving": False})
            await asyncio.sleep(0.2)

            # 🌿 품앗이 물주기 — 집주인 B가 황금사과묘목 심기(기본 성장 360초) → A가 물 주기
            mPl = wB.mark()
            await wB.send({"t": "plant", "plot": 0, "crop": "goldapple"})
            gPl = await wB.wait("garden", lambda m: ((m.get("garden") or {}).get("plots") or [{}])[0].get("crop") == "goldapple", timeout=12, frm=mPl)
            cwA = await wA.wait("coop", lambda m: len((((m.get("coop") or {}).get("waterTargets") or {}).get("garden") or [])) >= 1, timeout=10, frm=mPl)
            wt = ((cwA["coop"].get("waterTargets") or {}).get("garden") or [])[0]
            check("🆕 Phase8 협동1: 집주인 온실에 자라는 작물이 놀러 온 친구 화면 coop.waterTargets.garden 에 뜸(황금사과묘목 · helped:false)",
                  wt.get("idx") == 0 and wt.get("crop") == "goldapple" and wt.get("helped") is False and wt.get("leftMs", 0) > 0, json.dumps(wt, ensure_ascii=False))
            left0 = wt.get("leftMs", 0)
            mW = wA.mark()
            await wA.send({"t": "coop_water", "plotKind": "garden", "idx": 0})
            wtToast = await wA.wait("toast", lambda m: "품앗이 물주기" in (m.get("text") or ""), timeout=10, frm=mW)
            yW = await wA.wait("you", lambda m: m["me"]["coins"] == cA0 + 110, timeout=10, frm=mW)
            vW = await wA.wait("village", lambda m: any(g.get("helped") for g in ((((m.get("village") or {}).get("coop") or {}).get("waterTargets") or {}).get("garden") or [])), timeout=10, frm=mW)
            wt2 = next(g for g in vW["village"]["coop"]["waterTargets"]["garden"] if g.get("idx") == 0)
            check("🆕 Phase8 협동1: 친구 마을 화분에 품앗이 물주기 → 성장 25% 단축 · 도와준 친구 🪙+10 🌸+2(오늘 1/5) · helped:true",
                  "성장 25% 단축" in wtToast.get("text", "") and "수확 +1 보너스" in wtToast.get("text", "") and yW["me"]["mats"]["seed"] == sdA0 + 15 + 2
                  and (yW["me"].get("coopDaily") or {}).get("waterGiven") == 1 and wt2.get("helped") is True and 0 < wt2.get("leftMs", 0) <= left0,
                  json.dumps({"toast": wtToast.get("text"), "left0": left0, "left1": wt2.get("leftMs")}, ensure_ascii=False)[:200])
            fxB = wB.find("coop-fx", lambda m: m.get("kind") == "coopwater")
            check("🆕 Phase8 협동1: 집주인 화면에도 품앗이 물 연출(coop-fx coopwater · 준 친구 닉)",
                  fxB is not None and fxB.get("byNick") == "스모크개인A", json.dumps(fxB, ensure_ascii=False)[:120] if fxB else "none")

            # 🎁 즉석 선물·재료
            mG = wA.mark(); mGB = wB.mark()
            await wA.send({"t": "coop_gift", "toId": JB.get("playerId"), "kind": "mat", "key": "wood", "amount": 3})
            gIn = await wB.wait("coop-gift-in", timeout=10, frm=mGB)
            yGB = await wB.wait("you", lambda m: m["me"]["mats"]["wood"] == wdB0 + 3, timeout=10, frm=mGB)
            toastG8 = await wB.wait("toast", lambda m: "목재 ×3" in (m.get("text") or ""), timeout=10, frm=mGB)
            yGA = await wA.wait("you", lambda m: m["me"]["mats"]["wood"] == wdA0 + 20 - 3, timeout=10, frm=mG)
            check("🆕 Phase8 협동2: 친구에게 목재 3개 건네기 → 받는 쪽 실시간 coop-gift-in(🪵 목재×3·닉) + 토스트 · 재고 +3/-3",
                  gIn.get("fromNick") == "스모크개인A" and gIn.get("kind") == "mat" and gIn.get("key") == "wood" and gIn.get("amount") == 3
                  and gIn.get("emoji") == "🪵" and yGB["me"]["mats"]["wood"] == wdB0 + 3 and yGA["me"]["mats"]["wood"] == wdA0 + 20 - 3
                  and "스모크개인A" in toastG8.get("text", "") and "목재 ×3" in toastG8.get("text", ""),
                  json.dumps({"gIn": gIn, "toast": toastG8.get("text"), "yGA_wood": yGA["me"]["mats"]["wood"]}, ensure_ascii=False)[:300])

            # 🎁 선물 어뷰징 방지(원격) — 같은 대상 하루 5회 · 6회째 거절 · 하루 총 10회 상한
            lim_ok = 0
            for i in range(4):
                mk = wA.mark()
                await wA.send({"t": "coop_gift", "toId": JB.get("playerId"), "kind": "mat", "key": "wood", "amount": 1})
                try:
                    await wA.wait("toast", lambda m: "선물을 보냈어요" in (m.get("text") or "") and "이 친구에게" in (m.get("text") or ""), timeout=8, frm=mk)
                    lim_ok += 1
                except (TimeoutError, asyncio.TimeoutError):
                    pass
            mkG6 = wA.mark()
            await wA.send({"t": "coop_gift", "toId": JB.get("playerId"), "kind": "mat", "key": "wood", "amount": 1})
            g6 = await wA.wait("toast", lambda m: m.get("kind") == "bad" and m.get("code") == "gift-target-limit", timeout=8, frm=mkG6)
            check("🆕 Phase8 협동2 어뷰징 방지: 같은 친구에게 하루 5회까지 선물 성공 → 6회째 서버가 gift-target-limit 으로 거절(안내 토스트)",
                  lim_ok == 4 and g6 is not None and "5번" in (g6.get("text") or ""),
                  json.dumps({"lim_ok": lim_ok, "g6": g6 and g6.get("text")}, ensure_ascii=False)[:240])

            # 🎯 반짝 협동 미션 — 2명 이상 모이면 자동 시작 · 함께 수확해 기여 합산 · 전원 보상
            misS = await wA.wait("coop-mission", lambda m: bool((m.get("mission") or {}).get("active")), timeout=10, frm=0)
            misB = await wB.wait("coop-mission", lambda m: bool((m.get("mission") or {}).get("active")), timeout=10, frm=0)
            misInfo = misS.get("mission") or {}
            check("🆕 Phase8 협동3: 같은 마을 2명 이상 → 반짝 협동 미션 자동 시작(🎯 함께 작물 6개 수확 · 보상 🪙120 🌰1 · 전원에게 coop-mission)",
                  misInfo.get("defId") == "harvest" and misInfo.get("goal") == 6 and "함께" in (misInfo.get("title") or "")
                  and (misInfo.get("reward") or {}).get("coins") == 120 and (misInfo.get("reward") or {}).get("rareSeeds") == 1 and misB is not None,
                  json.dumps({k: misInfo.get(k) for k in ("defId", "title", "goal", "reward")}, ensure_ascii=False)[:200])
            tilesB = ((JB.get("snapshot") or {}).get("village") or {}).get("map", {}).get("tiles") or []
            farmB = ((JB.get("snapshot") or {}).get("village") or {}).get("map", {}).get("farm") or {}
            bldsB = ((JB.get("snapshot") or {}).get("village") or {}).get("buildings") or []

            def stand_ok8(sx, sy):
                if sx < 0 or sy < 0 or sx >= N or sy >= N:
                    return False
                if tilesB[sy * N + sx] == "w" or (sx, sy) in GH:
                    return False
                return not any(b.get("x") == sx and b.get("y") == sy for b in bldsB)

            ready8 = [int(k) for k, f in farmB.items() if f.get("crop") and f.get("readyAt") == 0][:6]
            yPreA = [m for m in wA.msgs if m.get("t") == "you"][-1]["me"]
            yPreB = [m for m in wB.msgs if m.get("t") == "you"][-1]["me"]
            doneCnt = 0
            for i, idx in enumerate(ready8):
                x, y = idx % N, idx // N
                stand = None
                for r in (1, 2):
                    for dx, dy in ((0, r), (r, 0), (-r, 0), (0, -r), (r, r), (-r, r), (r, -r), (-r, -r)):
                        if stand_ok8(x + dx, y + dy):
                            stand = (x + dx, y + dy); break
                    if stand:
                        break
                if not stand:
                    continue
                actor = wB if i % 2 == 0 else wA
                mk = actor.mark()
                await actor.send({"t": "move", "x": stand[0] + 0.5, "y": stand[1] + 0.5, "dir": "down", "moving": False})
                await asyncio.sleep(0.12)
                await actor.send({"t": "farm_harvest", "idx": idx})
                try:
                    tt = await actor.wait("toast", lambda m: "밭 " in (m.get("text") or "") and "수확" in (m.get("text") or ""), timeout=8, frm=mk)
                    doneCnt += 1
                except (TimeoutError, asyncio.TimeoutError):
                    pass
                await asyncio.sleep(0.15)
            misDoneA = await wA.wait("coop-mission", lambda m: m.get("completed") is True, timeout=12, frm=0)
            misDoneB = await wB.wait("coop-mission", lambda m: m.get("completed") is True, timeout=12, frm=0)
            await asyncio.sleep(0.5)
            yEndA = [m for m in wA.msgs if m.get("t") == "you"][-1]["me"]
            yEndB = [m for m in wB.msgs if m.get("t") == "you"][-1]["me"]
            check("🆕 Phase8 협동3: 집주인·손님이 번갈아 밭 작물을 함께 수확(손님도 집주인 밭 수확) → 6/6 달성 · 전원 보상 🪙+120 🌰+1",
                  doneCnt >= 6 and misDoneA is not None and misDoneB is not None
                  and yEndA["coins"] >= yPreA["coins"] + 120 and yEndA.get("rareSeeds", 0) >= yPreA.get("rareSeeds", 0) + 1
                  and yEndB["coins"] >= yPreB["coins"] + 120 and yEndB.get("rareSeeds", 0) >= yPreB.get("rareSeeds", 0) + 1,
                  json.dumps({"doneCnt": doneCnt, "preA": [yPreA["coins"], yPreA.get("rareSeeds")], "A": [yEndA["coins"], yEndA.get("rareSeeds")], "preB": [yPreB["coins"], yPreB.get("rareSeeds")], "B": [yEndB["coins"], yEndB.get("rareSeeds")]}, ensure_ascii=False))
            minedA = (misDoneA.get("mission") or {})
            check("🆕 Phase8 협동3: 완료 미션 뷰(6/6 · active:false) · 완료 토스트",
                  minedA.get("progress") == 6 and minedA.get("active") is False
                  and any("협동 미션 완료" in (m.get("text") or "") for m in wA.msgs),
                  json.dumps({k: minedA.get(k) for k in ("progress", "goal", "active")}, ensure_ascii=False))

            # 💎 광장 보물찾기 한 판
            mT = wB.mark(); mTA = wA.mark()
            await wB.send({"t": "coop_treasure_start"})
            tr = await wB.wait("coop-treasure", lambda m: m.get("started") is True, timeout=10, frm=mT)
            trA = await wA.wait("coop-treasure", lambda m: m.get("started") is True, timeout=10, frm=mTA)
            chests8 = (tr.get("treasure") or {}).get("chests") or []
            check("🆕 Phase8 협동4: [보물찾기 시작] → 마을 곳곳 반짝이는 보물상자 3개 생성 · 전원에게 알림/토스트",
                  (tr.get("treasure") or {}).get("status") == "active" and len(chests8) == 3 and trA is not None
                  and len({(c.get("x"), c.get("y")) for c in chests8}) == 3, json.dumps(chests8, ensure_ascii=False)[:200])
            cPreA = [m for m in wA.msgs if m.get("t") == "you"][-1]["me"]
            cPreB2 = [m for m in wB.msgs if m.get("t") == "you"][-1]["me"]
            mo1 = wA.mark(); mo1B = wB.mark()
            ch0 = chests8[0]
            await wA.send({"t": "move", "x": ch0["x"] + 0.5, "y": ch0["y"] + 0.5, "dir": "down", "moving": False})
            await asyncio.sleep(0.15)
            await wA.send({"t": "coop_treasure_open", "chestId": ch0["id"]})
            oT = await wA.wait("toast", lambda m: "보물상자를 열었" in (m.get("text") or ""), timeout=10, frm=mo1)
            oYouA = await wA.wait("you", lambda m: m["me"]["coins"] == cPreA["coins"] + 30, timeout=10, frm=mo1)
            oYouB = await wB.wait("you", lambda m: m["me"]["coins"] == cPreB2["coins"] + 15, timeout=10, frm=mo1B)
            oToB = await wB.wait("toast", lambda m: "보물상자를 찾았어요" in (m.get("text") or ""), timeout=10, frm=mo1B)
            oTr = await wA.wait("coop-treasure", lambda m: isinstance(m.get("opened"), dict), timeout=10, frm=mo1)
            check("🆕 Phase8 협동4: 상자 열기 → 찾은 사람 🪙+30 🌰+1 · 전원 🪙+15 · 누가 찾았는지 알림 · 남은 상자 2개",
                  oYouA["me"].get("rareSeeds", 0) == cPreA.get("rareSeeds", 0) + 1 and "모두 🪙+15" in oToB.get("text", "") and "스모크개인A" in oToB.get("text", "")
                  and (oTr.get("treasure") or {}).get("remaining") == 2 and (oTr.get("opened") or {}).get("chestId") == ch0["id"],
                  json.dumps({"toastB": oToB.get("text"), "rem": (oTr.get("treasure") or {}).get("remaining")}, ensure_ascii=False)[:200])
            remChests = [ch8 for ch8 in chests8 if ch8["id"] != ch0["id"]]
            trStatus = None
            for ch8 in remChests:
                mk = wB.mark()
                await wB.send({"t": "move", "x": ch8["x"] + 0.5, "y": ch8["y"] + 0.5, "dir": "down", "moving": False})
                await asyncio.sleep(0.15)
                await wB.send({"t": "coop_treasure_open", "chestId": ch8["id"]})
                try:
                    await wB.wait("toast", lambda m: "보물상자를 열었" in (m.get("text") or ""), timeout=8, frm=mk)
                    vv = await wB.wait("coop-treasure", lambda m: isinstance(m.get("opened"), dict), timeout=8, frm=mk)
                    trStatus = vv
                except (TimeoutError, asyncio.TimeoutError):
                    break
            check("🆕 Phase8 협동4: 남은 상자까지 열면 한 판 종료(status:done · remaining 0 · 쿨다운 180초 메타)",
                  trStatus is not None and (trStatus.get("treasure") or {}).get("status") == "done" and (trStatus.get("treasure") or {}).get("remaining") == 0
                  and (trStatus.get("treasure") or {}).get("cooldownMs") == 180000 and (trStatus.get("treasure") or {}).get("cooldownRemainingMs", 0) > 0,
                  json.dumps((trStatus or {}).get("treasure", {}).get("status")))
            # 💎 보물찾기 쿨다운(원격) — 한 판 종료 직후 재시작 거절 + 남은 시간 안내
            mkTC = wB.mark()
            await wB.send({"t": "coop_treasure_start"})
            gTC = await wB.wait("toast", lambda m: m.get("kind") == "bad" and m.get("code") == "cooldown", timeout=8, frm=mkTC)
            check("🆕 Phase8 협동4 어뷰징 방지: 한 판 종료 직후 다시 시작하면 쿨다운(180초) 거절 + 남은 시간 안내",
                  gTC is not None and "남았" in (gTC.get("text") or "") and "쿨다운" in (gTC.get("text") or ""),
                  json.dumps(gTC and gTC.get("text"), ensure_ascii=False)[:200])

            # 📸 나란히 기념사진 & 📖 방명록 스탬프
            mP8 = wA.mark(); mP8B = wB.mark()
            await wA.send({"t": "coop_photo"})
            gbA8 = await wA.wait("coop-guestbook", timeout=10, frm=mP8)
            gbB8 = await wB.wait("coop-guestbook", timeout=10, frm=mP8B)
            toastP8 = await wA.wait("toast", lambda m: "나란히 기념사진" in (m.get("text") or ""), timeout=10, frm=mP8)
            ents = gbA8.get("entries") or []
            check("🆕 Phase8 협동5: 나란히 기념사진 → 참여한 모두의 날짜·닉네임·스탬프가 마을 방명록에 자동 기록 · 전원 토스트/coop-guestbook",
                  len(ents) == 2 and {e.get("nick") for e in ents} == {"스모크개인A", "스모크개인B"}
                  and all(len(e.get("date", "")) == 16 and e.get("stamp") for e in ents)
                  and (gbA8.get("guestbook") or {}).get("total", 0) >= 2 and gbB8 is not None
                  and toastP8 is not None,
                  json.dumps(ents, ensure_ascii=False)[:200])
            await asyncio.sleep(0.4)
            gA = (wA.msgs[-1].get("t") if wA.msgs else "")
            ygA = next((m["me"].get("guestbook") for m in reversed(wA.msgs) if m.get("t") == "you" and (m["me"].get("guestbook") or {}).get("total", 0) >= 1), None)
            ygB = next((m["me"].get("guestbook") for m in reversed(wB.msgs) if m.get("t") == "you" and (m["me"].get("guestbook") or {}).get("total", 0) >= 2), None)
            check("🆕 Phase8 협동5: 집주인(B) 방명록 2개 스탬프 누적 · 방문객(A) 내 마을 방명록에도 '놀러 온 기념' 1줄 기록",
                  ygA is not None and ygB is not None and ygB.get("total", 0) >= 2 and ygA.get("total", 0) >= 1
                  and {e.get("nick") for e in (ygB.get("entries") or [])[:2]} == {"스모크개인A", "스모크개인B"}
                  and any("놀러" in (e.get("msg") or "") or "마을에서" in (e.get("msg") or "") for e in (ygA.get("entries") or [])),
                  json.dumps({"A": ygA and ygA.get("total"), "B": ygB and ygB.get("total"), "A_entries": (ygA or {}).get("entries")}, ensure_ascii=False)[:300])

            # 🗣 NPC 선제 접근 — 튜토리얼을 마치면 첫 접근(기본 6초)이 온다 → 응원 선물 🪙+10
            ask8 = None
            try:
                ask8 = await wA.wait("npc-approach", timeout=12, frm=0)
            except (TimeoutError, asyncio.TimeoutError):
                ask8 = None
            askInfo = (ask8 or {}).get("ask") or {}
            check("🆕 Phase8 NPC 선제 접근: 튜토리얼 완료 후 주민이 먼저 다가와 말 걸기(npc-approach · 인사/퀴즈/부탁/응원 선물 · 정답 숨김)",
                  ask8 is not None and askInfo.get("npcId") and askInfo.get("npcName") and askInfo.get("kind") in ("cheer", "quiz", "favor", "greet")
                  and askInfo.get("correct") is None and len(askInfo.get("line") or "") > 4, json.dumps(askInfo, ensure_ascii=False)[:200])
            if ask8:
                mk = wA.mark(); mkBub = wB.mark()
                cAsk = [m for m in wA.msgs if m.get("t") == "you"][-1]["me"]["coins"]
                choice = 0 if askInfo.get("kind") == "quiz" else "accept"
                await wA.send({"t": "npc_ask_respond", "id": askInfo.get("id"), "choice": choice})
                rAsk = await wA.wait("npc-ask-result", timeout=10, frm=mk)
                yAsk = await wA.wait("you", lambda m: m["me"]["coins"] == cAsk + 10, timeout=10, frm=mk)
                bub8 = await wB.wait("npc-bubble", timeout=10, frm=mkBub)
                check("🆕 Phase8 NPC 선제 접근 대답: 응원 선물/정답 응답 → 🪙+10 지급 · 같은 마을 주민 반응 말풍선(npc-bubble)",
                      rAsk.get("ok") is True and rAsk.get("granted") is True and yAsk["me"]["coins"] == cAsk + 10
                      and bub8 is not None and "🪙+10" in (bub8.get("text") or ""),
                      json.dumps({"res": rAsk.get("reply"), "coins": yAsk["me"]["coins"], "bubble": bub8.get("text") if bub8 else None}, ensure_ascii=False)[:160])

            # 내 마을로 돌아가기
            mH = wA.mark()
            await wA.send({"t": "goto", "place": JA.get("playerId")})
            home8 = await wA.wait("place", lambda m: m.get("visit") is not True, timeout=10, frm=mH)
            check("🆕 Phase8: [내 마을로 돌아가기] → own 마을(place=내 id · visit:false · ownerNick=스모크개인A)",
                  home8.get("place") == JA.get("playerId") and (home8.get("village") or {}).get("ownerNick") == "스모크개인A", json.dumps(home8.get("place")))

            # 원격 정적 확인 — 클라이언트에 Phase 8 UI 포함
            idx8 = requests.get(f"{BASE}/", timeout=30).text
            app8 = requests.get(f"{BASE}/app.js", timeout=30).text
            check("🆕 Phase8 클라이언트 배포 확인: 로비 고급 옵션(roomAdv · 내 마을 시작하기) · 튜토리얼(토토 할머니) · 협동 미션바/참여자 패널 · 선물/물주기/주민제안/기념사진 모달 · 방명록 탭",
                  all(k in idx8 for k in ('id="roomAdv"', "내 마을 시작하기", 'id="tutorial"', 'id="tutNext"', 'id="tutSkip"', 'id="coopMissionBar"', 'id="btnCoopWater"', 'id="btnCoopGift"', 'id="btnCoopPhoto"', 'id="btnCoopTreasure"', 'id="mGift"', 'id="mCoopWater"', 'id="mNpcAsk"', 'id="mPhoto"', 'data-thtab="guestbook"', 'id="artStyleGrid"', 'data-art-style="cartoon"', 'id="giftLimitInfo"', 'id="coopTreasureCool"'))
                  and all(k in app8 for k in ("function anyModalOpen()", "function buildPhotoPostcard()", "function takeGroupPhoto()", "function waterPlot(", "function sendGift()", "function openNpcAsk()", "function maybeStartTutorial()", "villageKeyOf", "function setArtStyle(", "function vectorizeImage(", "function updateCoopTreasureCool(", "treasureCooldownLeft", "giftSameTargetLimit"))
                  and not re.search(r'id="roomCode"[^>]*value="PORONG-HOME"', idx8),
                  "")
        finally:
            await wA.close(); await wB.close()
            for (rc, tk) in ((roomA8, JA.get("token")), (roomB8, JB.get("token"))):
                try:
                    leave_room(rc, tk)
                except Exception:
                    pass
        time.sleep(0.2)
        ra8 = requests.get(f"{BASE}/api/room/{roomA8}", timeout=30).json()
        rb8 = requests.get(f"{BASE}/api/room/{roomB8}", timeout=30).json()
        check("🆕 Phase8 테스트 개인 마을 정리(두 마을 모두 테스트 참가자 비움)",
              all(p.get("nick") not in ("스모크개인A", "스모크개인B") for p in (ra8.get("players") or []))
              and all(p.get("nick") not in ("스모크개인A", "스모크개인B") for p in (rb8.get("players") or [])),
              str([p.get("nick") for p in (ra8.get("players") or [])]))

        # ---------- 9) 🧺 시세·가판대 · 🎆 주말 축제 불꽃놀이 · 🐾 펫 (Phase 9 원격 스모크) ----------
        stC, JC = join_personal("스모크펫주인", "gardener")
        stD, JD = join_personal("스모크펫손님", "traveler")
        roomC9 = (JC.get("room") or {}).get("code")
        roomD9 = (JD.get("room") or {}).get("code")
        P8_CLEANUP.extend([(roomC9, JC.get("token")), (roomD9, JD.get("token"))])
        try:
            m9meta = requests.get(f"{BASE}/api/meta", timeout=60).json()
            check("🆕 Phase9 메타: 오늘의 시세 카탈로그 66종 · 주말 축제 28초 47발 · 펫 3종(꽃 요정·아기 오리·아기 시바견)",
                  len((m9meta.get("market") or {}).get("catalog") or []) == 66
                  and (m9meta.get("festival") or {}).get("loopSec") == 28 and (m9meta.get("festival") or {}).get("shots") == 47
                  and (m9meta.get("pets") or {}).get("order") == ["fairy", "duck", "shiba"],
                  json.dumps({"m": len((m9meta.get("market") or {}).get("catalog") or []), "f": m9meta.get("festival"), "p": (m9meta.get("pets") or {}).get("order")}, ensure_ascii=False)[:200])
            snC9 = (JC.get("snapshot") or {})
            check("🆕 Phase9 입장 스냅샷: 오늘 오른 품목 2~3개 · 가판대(플리마켓 광장 32,32) · 축제 28초 47발 · 펫 3종 미보유 · 일일 한도",
                  2 <= len((snC9.get("market") or {}).get("boosted") or []) <= 3 and len((snC9.get("market") or {}).get("items") or []) == 66
                  and ((snC9.get("village") or {}).get("stall") or {}).get("site", {}).get("x") == 32
                  and ((snC9.get("village") or {}).get("stall") or {}).get("site", {}).get("y") == 32
                  and ((snC9.get("village") or {}).get("festival") or {}).get("loopSec") == 28
                  and len(((snC9.get("me") or {}).get("pets") or {}).get("pets") or []) == 3
                  and ((snC9.get("me") or {}).get("marketDaily") or {}).get("sellLimit", 0) > 0,
                  json.dumps({"boosted": len((snC9.get("market") or {}).get("boosted") or []), "md": (snC9.get("me") or {}).get("marketDaily")}, ensure_ascii=False)[:200])

            wsC = await websockets.connect(f"{WS}?token={JC['token']}&room={roomC9}", max_size=None)
            wsD = await websockets.connect(f"{WS}?token={JD['token']}&room={roomD9}", max_size=None)
            wC = BufferedWS(wsC); wD = BufferedWS(wsD)
            try:
                wwC = await wC.wait("welcome", timeout=25)
                wwD = await wD.wait("welcome", timeout=25)
                cC0 = wwC["welcome"]["me"]["coins"]
                # 친구 D(손님)가 자기 마을 가판대에 딸기 1개 진열
                mkD = wD.mark()
                await wD.send({"t": "stall_list", "kind": "crop", "key": "strawberry", "qty": 1})
                stD1 = await wD.wait("stall", lambda m: len((m.get("stall") or {}).get("listings") or []) == 1, timeout=10, frm=mkD)
                lD = stD1["stall"]["listings"][0]
                check("🆕 Phase9 가판대(원격): 마을 주인이 딸기 1개 진열 → 오늘 시세 단가·에스크로·판매자 가판대 갱신",
                      lD.get("key") == "strawberry" and lD.get("qty") == 1 and lD.get("unit", 0) > 0
                      and any(it.get("kind") == "crop" and it.get("key") == "strawberry" and it.get("price") == lD.get("unit") for it in ((wwD["welcome"].get("market") or {}).get("items") or [])),
                      json.dumps(lD, ensure_ascii=False)[:200])

                # C: 🐾 꽃 요정 입양(자동 장착) → D 마을로 놀러가기
                mkC = wC.mark()
                await wC.send({"t": "pet_buy", "pet": "fairy"})
                yPet = await wC.wait("you", lambda m: "fairy" in ((m["me"].get("pets") or {}).get("owned") or []), timeout=10, frm=mkC)
                check("🆕 Phase9 펫(원격): 꽃 요정 입양 → 코인 480→240 · 자동 장착 · pets 푸시",
                      yPet["me"]["coins"] == cC0 - 240 and (yPet["me"].get("pets") or {}).get("equipped") == "fairy"
                      and wC.find("pets", lambda m: (m.get("pets") or {}).get("equipped") == "fairy") is not None,
                      json.dumps({"coins": yPet["me"]["coins"], "eq": (yPet["me"].get("pets") or {}).get("equipped")}))
                mkV = wC.mark(); mkDv = wD.mark()
                await wC.send({"t": "visit_code", "code": (JD.get("snapshot") or {}).get("me", {}).get("friendCode")})
                plC = await wC.wait("place", lambda m: m.get("visit") is True, timeout=12, frm=mkV)
                check("🆕 Phase9 놀러가기(원격): 친구 마을에 가판대 진열(딸기×1·오늘 시세) · 축제 뷰 포함",
                      len(((plC.get("village") or {}).get("stall") or {}).get("listings") or []) == 1
                      and ((plC.get("village") or {}).get("stall") or {}).get("listings", [{}])[0].get("unit") == lD.get("unit")
                      and ((plC.get("village") or {}).get("festival") or {}).get("loopSec") == 28,
                      json.dumps((plC.get("village") or {}).get("stall", {}).get("listings"), ensure_ascii=False)[:160])
                prD = await wD.wait("presence", lambda m: any(pr.get("id") == JC.get("playerId") for pr in (m.get("presence") or [])), timeout=10, frm=mkDv)
                prCentry = next((pr for pr in (prD.get("presence") or []) if pr.get("id") == JC.get("playerId")), {})
                check("🆕 Phase9 펫(원격): 놀러온 손님 presence 에 따라다니는 펫(fairy) 동기화 — 집주인 화면에서도 보임",
                      prCentry.get("pet") == "fairy", json.dumps(prCentry, ensure_ascii=False)[:160])

                # C가 D의 가판대 딸기 구매 → 양쪽 갱신
                mkCb = wC.mark(); mkDb = wD.mark()
                await wC.send({"t": "stall_buy", "id": lD.get("id"), "qty": 1})
                yBuy = await wC.wait("you", lambda m: ((m["me"].get("garden") or {}).get("crops") or {}).get("strawberry", 0) == 3, timeout=10, frm=mkCb)
                mkB2 = await wC.wait("market", timeout=10, frm=mkCb)
                ySellD = await wD.wait("you", lambda m: m["me"]["coins"] == wwD["welcome"]["me"]["coins"] + lD.get("unit", 0), timeout=10, frm=mkDb)
                stD2 = await wD.wait("stall", lambda m: len((m.get("stall") or {}).get("listings") or []) == 0, timeout=10, frm=mkDb)
                check("🆕 Phase9 가판대 구매(원격): 손님이 오늘 시세로 구매 → 딸기 2→3 · 코인 차감 · 구매 1회 · 주인 입금·판매 로그",
                      yBuy["me"]["coins"] == cC0 - 240 - lD.get("unit", 0) and (mkB2.get("daily") or {}).get("buyUsed") == 1
                      and ySellD["me"]["coins"] == wwD["welcome"]["me"]["coins"] + lD.get("unit", 0)
                      and len(stD2["stall"]["listings"]) == 0 and len(stD2["stall"].get("soldLog") or []) == 1
                      and stD2["stall"].get("incomeTotal") == lD.get("unit"),
                      json.dumps({"buyerCoins": yBuy["me"]["coins"], "unit": lD.get("unit"), "sold": stD2["stall"].get("soldLog")}, ensure_ascii=False)[:200])

                # C 시세 직접 판매 (바질 1개)
                mkCs = wC.mark()
                await wC.send({"t": "market_sell", "kind": "crop", "key": "basil", "qty": 1})
                yMs = await wC.wait("you", lambda m: (m["me"].get("marketDaily") or {}).get("sellUsed") == 1, timeout=10, frm=mkCs)
                basilP = next((it.get("price") for it in ((wwC["welcome"].get("market") or {}).get("items") or []) if it.get("kind") == "crop" and it.get("key") == "basil"), 0)
                check("🆕 Phase9 시세 판매(원격): 바질 1개 → 오늘 시세만큼 코인 증가 · marketDaily 1/한도",
                      yMs["me"]["coins"] == cC0 - 240 - lD.get("unit", 0) + basilP and (yMs["me"].get("marketDaily") or {}).get("sellUsed") == 1,
                      json.dumps({"coins": yMs["me"]["coins"], "basilP": basilP, "md": yMs["me"].get("marketDaily")}, ensure_ascii=False)[:200])

                # D(주인) 🎆 축제 수동 시작 → C에게도 브로드캐스트 · C 시작 시도는 not-owner
                mkDs = wD.mark()
                await wD.send({"t": "festival_start"})
                fSt = await wD.wait("festival", lambda m: m.get("started") is True, timeout=10, frm=mkDs)
                fStC = await wC.wait("festival", lambda m: m.get("started") is True, timeout=10, frm=0)
                check("🆕 Phase9 주말 축제(원격): 주인 [지금 축제 시작] → 수동 축제 활성(28초 47발) · 놀러온 손님에게도 브로드캐스트",
                      (fSt.get("festival") or {}).get("manual") is True and (fSt.get("festival") or {}).get("loopSec") == 28
                      and (fSt.get("festival") or {}).get("shots") == 47 and fStC is not None,
                      json.dumps(fSt.get("festival"), ensure_ascii=False)[:200])
                mkCd = wC.mark()
                await wC.send({"t": "festival_start"})
                try:
                    denyF = await wC.wait("toast", lambda m: m.get("code") == "not-owner", timeout=6, frm=mkCd)
                except (TimeoutError, asyncio.TimeoutError):
                    denyF = None
                check("🆕 Phase9 주말 축제(원격): 놀러온 손님은 축제 시작 불가(not-owner)", denyF is not None)

                # 배포 정적 파일 확인 — Phase 9 클라이언트·에셋
                idx9 = requests.get(f"{BASE}/", timeout=30).text
                app9 = requests.get(f"{BASE}/app.js", timeout=30).text
                fw9 = requests.get(f"{BASE}/fireworks.js", timeout=30)
                assets9 = ["pet_fairy.png", "pet_shiba.png", "pet_duck.png", "stall.png", "festival_lantern.png"]
                ast_ok = all(requests.get(f"{BASE}/assets/{u}", timeout=30).status_code == 200 for u in assets9)
                check("🆕 Phase9 클라이언트 배포 확인: 축제 pill·불꽃놀이 캔버스·시세/가판대 모달·펫 탭/옷장·fireworks.js(28초 47발)·에셋 5종",
                      all(k in idx9 for k in ('id="festivalPill"', 'id="fireworksLayer"', 'id="fireworksCanvas"', 'id="mMarket"', 'id="mMe"', 'id="mePetGrid"', 'data-mtab="stall"', 'data-tab="pet"', 'id="thFest"', 'id="thMarketBtn"', '/fireworks.js', 'porong_compact.css'))
                      and all(k in app9 for k in ("function openFireworks(", "function renderMarket(", "function renderMarketStall(", "function renderPetWardrobe(", "function updatePetFollow(", "function syncFestivalUi("))
                      and fw9.status_code == 200 and "PorongFireworks" in fw9.text and "LOOP_SECONDS = 28" in fw9.text and ast_ok,
                      json.dumps({"idx": len(idx9), "fw": fw9.status_code, "assets": ast_ok}))
            finally:
                await wC.close(); await wD.close()
                for (rc, tk) in ((roomC9, JC.get("token")), (roomD9, JD.get("token"))):
                    try:
                        leave_room(rc, tk)
                    except Exception:
                        pass
            time.sleep(0.2)
            rc9 = requests.get(f"{BASE}/api/room/{roomC9}", timeout=30).json()
            rd9 = requests.get(f"{BASE}/api/room/{roomD9}", timeout=30).json()
            check("🆕 Phase9 테스트 개인 마을 정리(두 마을 모두 players [] 비움)",
                  len(rc9.get("players") or []) == 0 and len(rd9.get("players") or []) == 0,
                  json.dumps({"c": rc9.get("players"), "d": rd9.get("players")}, ensure_ascii=False)[:160])
        except Exception as e9:
            check("Phase9 원격 스모크 예외 없음", False, repr(e9)[:240])
            for (rc, tk) in ((roomC9, JC.get("token")), (roomD9, JD.get("token"))):
                try:
                    leave_room(rc, tk)
                except Exception:
                    pass

        # 토큰 재접속(저장 프로필 반영)
        st_r, rr = join("스모크지우", "slime", token=a["token"])
        check("토큰 재접속(저장 프로필 반영)", st_r == 200 and rr.get("resumed") is True and rr.get("snapshot", {}).get("me", {}).get("nick") == "스모크지우",
              json.dumps(rr, ensure_ascii=False)[:160])
    finally:
        # 테스트 참가자 정리 — PORONG-HOME을 깨끗하게
        for t in (a.get("token"), b.get("token"), c.get("token")):
            if t:
                try:
                    leave(t)
                except Exception:
                    pass
        for (rc, tk) in P8_CLEANUP:
            if rc and tk:
                try:
                    leave_room(rc, tk)
                except Exception:
                    pass
        room = requests.get(f"{BASE}/api/room/{ROOM}", timeout=30).json()
        names = [p.get("nick") for p in room.get("players", [])]
        check("테스트 참가자 정리(PORONG-HOME 깨끗)", not any(n in ("스모크지우", "스모크민수", "스모크온실") for n in names), str(names))

    print(f"=== {BASE} 원격 스모크 테스트 ===")
    print("\n".join(results))
    print(f"\n결과: {passed} 통과 / {failed} 실패")
    sys.exit(0 if failed == 0 else 1)


try:
    asyncio.run(main())
except Exception as e:
    import traceback
    traceback.print_exc()
    failed += 1
    results.append(f"  FAIL 예외: {type(e).__name__}: {e}")
    print(f"=== {BASE} 원격 스모크 테스트 ===")
    print("\n".join(results))
    print(f"\n결과: {passed} 통과 / {failed} 실패")
    sys.exit(1)
