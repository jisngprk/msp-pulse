# MSP Pulse — 배포 순서서 (jisngprk.atlassian.net)

> **전제:** Atlassian 계정 Google 가입 완료, Cloud 사이트 **jisngprk.atlassian.net** 준비 완료 (2026-12-10 Park 확인).
> **배포 상태:** development 환경 **버전 2.1.0 배포·설치 완료** (2026-12-10).
> **주의:** Forge API 토큰은 **2026-12-17 만료 예정** — 만료 전 재배포·재발급 필요.
> 토큰 값은 어떤 파일·보고서에도 적지 않는다.
> **배포는 `scripts/deploy.sh`로 한다.** 수작업 tsconfig 전환 절차는 그 안에
> 스크립트화돼 있다 (아래 6번 참조). 결제 없음. Forge 앱 배포·설치는 무료 티어 범위다.
> 단, Forge LLM 사용량은 개발자에게 과금된다 (무료 할당 없음).

## 0. 준비물 확인

- Node.js 24 이상 (이 VM 기준 v24.22.1, npm 10.9.4 확인됨)
- 프로젝트 위치: `~/workspace/goals/kaggle-ai-5-1/code/codegeist-msp-jira/`
- Forge CLI는 전역 설치돼 있지 않다. `package.json` devDependency에
  `@forge/cli ^13.0.0`이 있어, `npm install` 후 `npx forge`로 쓴다.
  전역 설치를 원하면 `npm install -g @forge/cli`도 가능하지만 필수는 아니다.

## 1. 프로젝트 폴더로 이동 + 의존성 설치

```bash
cd ~/workspace/goals/kaggle-ai-5-1/code/codegeist-msp-jira
npm install
```

## 2. 타입체크 + 테스트 (배포 전, 로컬에서)

```bash
npm run typecheck   # tsc --noEmit, 오류 0건이어야 함
npm test            # 24/24 통과여야 함
```

## 3. Forge 로그인 (브라우저가 열리면 Google로 가입한 Atlassian 계정으로 로그인)

```bash
npx forge login
```

로그인 확인:

```bash
npx forge whoami
```

## 4. 앱 등록 — 진짜 app id 발급 (manifest.yml 플레이스홀더 교체)

```bash
npx forge register
```

- 이 명령이 `manifest.yml`의 `app.id`를 자동으로 진짜 id
  (`ari:cloud:ecosystem::app/<uuid>`)로 바꿔준다.
- 등록 후 확인: `manifest.yml`을 열어 `app.id`가
  `ari:cloud:ecosystem::app/00000000-0000-0000-0000-000000000000`이
  아닌 실제 uuid로 바뀌었는지 본다.

## 5. 린트 (특히 rovo:mcp 모듈 형식, 권한 스코프 확인)

```bash
npx forge lint
```

오류가 나오면 멈추고 결과를 알려준다. 경고만이면 진행 가능.

## 6. 배포

```bash
npx forge deploy --environment development
```

- 처음 배포하면 환경(development)을 묻는다. 기본값으로 진행한다.
- 성공하면 "Deployed" 메시지가 나온다.

## 7. 사이트에 설치

```bash
npx forge install --environment development --site jisngprk.atlassian.net --product jira
```

- `--site`에 `https://`를 붙이지 않는다. `jisngprk.atlassian.net` 그대로다.
- `--environment development`는 6번에서 배포한 환경과 같은 환경이어야 한다.
- 제품 선택을 물으면 Jira를 고른다.
- 설치가 끝나면 Jira 사이트에서 이슈를 열어 MSP Pulse 패널이 보이는지 확인한다.
- Rovo 에이전트/MCP는 설치 후 Rovo에서 "MSP Pulse"를 검색해 확인한다.

## 8. 설치 확인 체크리스트

- [ ] Jira 이슈를 열면 우측/하단에 MSP Pulse 패널이 보인다
- [ ] 패널에 트라이어지 결과(심각도·카테고리·3경로 비교)가 나온다
- [ ] `forge install`이 "Installed"로 끝났다
- [ ] (선택) `npx forge install --list` 로 설치된 사이트를 확인한다

## 다시 배포할 때 (코드 수정 후)

```bash
bash scripts/deploy.sh --environment development
```

이 스크립트가 test_log.md의 수작업 절차를 그대로 수행한다: 로컬 소스 백업 →
배포용으로 전환(import 확장자 제거 + tsconfig bundler 모드) → `forge lint` →
`forge deploy` → 로컬 소스 원상태 복원. 설치는 다시 할 필요가 없다. 같은
사이트에 이미 설치된 앱은 배포만으로 갱신된다.

**주의 — 이번 재배포(Phase 2 수정분)에는 두 가지 추가 승인이 딸려 온다.**
`llm` 모듈 추가로 메이저 버전 업그레이드가 되어 기존 설치 관리자의 재승인이
필요하고, Graph 스코프(`read:graph:*`)도 조직 관리자 승인이 필요하다.
재배포 전에 Park이 Forge LLM 과금과 재승인을 확인해야 한다.

## 문제 생기면

- `forge: command not found` → `npx forge ...`로 치거나, 1번 `npm install`이
  끝났는지 확인한다.
- 로그인 만료 → `npx forge login`을 다시 한다.
- `forge lint` 오류 → 오류 문구 그대로 알려준다. manifest의 `rovo:mcp`
  모듈 형식이 미검증 항목이다.
