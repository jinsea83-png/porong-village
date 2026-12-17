# 배포 순서 (사용자 조작 2단계)

로컬 서버는 완성·검증됐습니다. 배포만 아래 두 단계가 필요합니다.

## 1) GitHub 저장소 만들기 (1분)
권한 제한으로 Pickle이 저장소를 새로 만들 수 없습니다(`403 Resource not accessible by integration`).

1. https://github.com/new 접속
2. Repository name: `porong-village`
3. **Public** 선택 (기존 `arcana-saga`와 동일)
4. README/라이선스/ .gitignore 추가하지 않고 **Create repository**

그다음 Pickle이 `git push`로 코드를 올립니다(로컬 커밋 완료 상태).

## 2) Render 로그인 + 배포
1. https://dashboard.render.com/ → **GitHub** 로그인(또는 Google)
2. Pickle이 이어서 **New → Blueprint** 로 `render.yaml`을 읽어 Free Web Service를 만듭니다.
   - 이름 `porong-village`, region `singapore`, plan `free`, health check `/api/health`
3. 배포가 끝나면 `https://porong-village.onrender.com` 에서 `/api/health` 200 OK와 WebSocket 접속을 확인합니다.

## 수동으로 배포하려면
1. Render → New → Web Service → `jinsea83-png/porong-village` 연결
2. Runtime: Node, Build: `npm install`, Start: `npm start`, Plan: Free
3. Environment: `NODE_VERSION=20.18.1` (선택: `DISPATCH_ARRIVE_SEC`, `DISPATCH_DURATION_SEC`, `HARVEST_COOLDOWN_SEC`)

## 가족 테스트 방법
- 세 기기에서 같은 주소 접속 → 방 코드 `PORONG-HOME` → 아빠/엄마/새싹 선택
- 새싹(아이) 모드는 21:00 종료라 밤 테스트 시 "보호자 확인 · 30분 더 놀기"를 누르면 됩니다.
- Render Free는 15분 미접속 시 슬립합니다. 첫 접속은 30초쯤 걸릴 수 있어요.
