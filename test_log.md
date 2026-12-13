# 테스트 실행 로그 — MSP Pulse 트라이어지 엔진 (Codegeist 2026)

- 날짜: 2026-12-10 (KST)
- Node: v24.22.1 (내장 타입 스트리핑 사용, 외부 의존성 없음)
- 대상: `src/triage/` 6개 파일 + `tests/triage.test.ts` (테스트 11개)

## 실행 명령 및 결과

| 명령 | 결과 |
| --- | --- |
| `node --test tests/triage.test.ts` | ✅ 통과 11 / 실패 0 |
| `node --test` (인자 없음, 프로젝트 루트) | ✅ 통과 11 / 실패 0 |
| `npm test` (`node --test tests/`) | ❌ 실패 — 아래 "환경 이슈" 참조 (코드 문제가 아님) |
| `tsc --noEmit` (임시 NodeNext/strict 설정, @types/node 설치 후) | ✅ 오류 0건 |

### 통과한 테스트 11개

1. P1 결제 장애(18.4%, 12400명): 3경로 모두 P1 또는 다수결 P1, SLA 15분, RB-101
2. 보안 이슈: 파괴적 액션은 절대 자동 적용되지 않는다
3. FinOps: 비용 이상 탐지 시 finopsNote와 RB-201 런북을 붙인다
4. TF-IDF가 'SlowQuery ledger-db'를 db-slow-query로 분류한다 (상위 2개 + 점수 차이 포함)
5. 불일치 입력: split + 가장 보수적인(높은) 심각도를 최종 선택하고 불일치를 명시한다
6. 빈 설명 입력에서도 규칙 경로가 동작한다
7. 런북 매핑: 6개 카테고리마다 올바른 런북이 붙는다
8. 스모크: 시드 12건 전건을 트라이어지해도 예외가 없고, 파괴적 액션 자동 적용이 없다
9. TF-IDF 학습/예측 분리: trainTfIdf 모델로 predictTfIdf를 돌릴 수 있다
10. LLM mock은 결정적이다: 같은 입력에 같은 요약, 가설 1개 + 제안 2개
11. 규칙 심각도 경계값: 원본 severity_for 임계값(10%/10000명, 3%/1500명)을 그대로 따른다

## 실패 시 수정 내역

- 테스트 최초 실행에서 11개 전부 1회만에 통과했다. 코드 수정은 없었다.
- 이후 별도 검증으로 `tsc --noEmit`(strict, NodeNext)을 돌렸을 때 테스트 파일의
  `iamStep` 변수에 대해 `possibly 'undefined'` strict 오류 1건이 나왔다.
  `assert.ok(iamStep, ...)` 뒤의 접근을 타입이 좁혀지지 않는 형태였기 때문이다.
  → `if (!iamStep) assert.fail('IAM 비활성화 단계가 있어야 한다');` 로 바꿔
  제어 흐름으로 좁혀지도록 수정했다. 수정 후 테스트 재실행: 통과 11 / 실패 0.
- 같은 tsc 검증 초기에 `node:test`, `node:assert/strict` 타입 선언을 찾을 수
  없다는 오류가 나왔는데, 이는 프로젝트에 `node_modules`(@types/node)가 설치되어
  있지 않은 환경 문제였다. `/tmp`에 @types/node를 설치해 다시 검사하니
  src/triage 6개 파일 + 테스트 파일 모두 오류 0건으로 통과했다.

## 환경 이슈 (코드 문제가 아님 — 조치 필요 시 부모 에이전트 판단)

- `npm test`에 해당하는 `node --test tests/` 명령은 이 샌드박스의 Node v24.22.1에서
  `tests/` 디렉터리를 테스트 파일로 취급해 `Cannot find module '/.../tests'` 오류로
  실패한다. 순수 JavaScript(.js) 테스트만 있는 별도 디렉터리에서도 동일하게 재현되어,
  TypeScript나 이 코드와 무관한 Node 실행기 동작이다.
- 동작하는 호출법: `node --test`(인자 없음, 프로젝트 루트에서 재귀 탐색) 또는
  `node --test tests/triage.test.ts`(파일 직접 지정). 둘 다 11/11 통과했다.
- package.json의 `"test": "node --test tests/"` 스크립트는 지시대로 그대로 두었다.
  이 환경에서 `npm test`를 쓰려면 스크립트를 `node --test`로 바꾸는 것을 검토할 것.

## 통합 검증 (2026-12-10, 부모 에이전트)

- 위 환경 이슈를 루프에 반영해 `package.json` test 스크립트를 `node --test`로
  변경하고 `npm test`를 직접 재실행: **통과 11 / 실패 0**.
- resolver ↔ 엔진 통합: 두 작업자의 시그니처가 달라 `src/resolvers/index.ts`에
  어댑터 2개(`adaptToEngineInput`, `adaptFromEngine`)를 추가하고 엔진 import를
  활성화했다. 예외 시에만 최소 폴백이 동작한다. README의 연동 방식·체크리스트도
  완료 상태로 업데이트했다.
- 어댑터 경유 종단 검증(INC-001 상당 입력): 심각도 **P1 만장일치**(rule=tfidf=llm=P1),
  카테고리 high-error-rate, SLA 15분, 자동 적용은 안전 액션 2건
  (restart_unhealthy_tasks, scale_out_1_replica)만, 파괴적 액션 자동 적용 0건.

## 전체 프로젝트 tsc 검증 (2026-12-10 12:44–12:51 KST)

- 환경: Node v24.22.1, npm 10.9.4, TypeScript 5.9 (devDependency).
- `npm install`은 처음에 실패했다. 원인: `@forge/cli`의 전이 의존성 `keytar` 네이티브 빌드(node-gyp)가 이 샌드박스에서 `fchown` EPERM으로 tarball 추출에 실패했다. 코드 문제가 아니다. → `npm install --ignore-scripts`로 재시도: **1392개 패키지 설치 성공**. keytar는 Forge 로그인 시에만 필요하므로 타입체크·테스트에는 영향이 없다.
- `npx tsc --noEmit` 전체 프로젝트 최초 실행: **오류 16건** (이전 "오류 0건" 기록은 `src/triage/` + 테스트만 본 임시 설정 기준이었다 — 정정한다).
  1. `@forge/react` v11(UI Kit 2)에 `Table/Head/Body/Row/Cell`이 없다. `src/frontend/index.tsx`를 `DynamicTable(head/rows)`로 교체했다.
  2. `Badge`에 `text` prop이 없다. children으로 변경: `<Badge>{severity}</Badge>`.
  3. `src/resolvers/index.ts` `recommendAssignee`: `callTeamworkGraph`가 배열을 그대로 반환하는데 `{ similar }`로 구조분해하고 있었다. 배열 그대로 받도록 수정했다 (이것이 `s` implicit any 오류의 원인이기도 했다).
  4. `.ts` 확장자 import: 처음에는 확장자를 떼서 tsc를 통과시켰으나, 그랬더니 `npm test`(Node 타입 스트리핑)가 `ERR_MODULE_NOT_FOUND`로 실패했다. → 확장자를 복원하고 `tsconfig.json`에 `allowImportingTsExtensions: true` + `module/moduleResolution: NodeNext`를 추가했다. tsc와 Node 실행이 둘 다 `.ts` 확장자를 요구하는 것이 최종 결론이다. `src/resolvers/index.ts`, `src/frontend/index.tsx`의 확장자 없는 상대 import도 `.ts`로 통일했다.
- 수정 후 재검증: `npx tsc --noEmit` **오류 0건 (exit 0)**, `npm test` **통과 11 / 실패 0** 재확인.
- Forge CLI: `node_modules/.bin/forge --version` → **13.5.0** 확인 (설치 가능, 실행 가능). `forge register/deploy`는 Atlassian 계정·Cloud 사이트가 필요하므로 하지 않았다.
- 루프 적용 여부: ✅ 적용했다. 위 4건의 오류와 npm install 실패 원인을 이 로그와 README 체크리스트에 반영했다. 다음에 필요한 것: Park의 Atlassian 계정 + Cloud 사이트(무료 체험) → `forge register` → `forge deploy` → 설치 링크 발급. 그 뒤 `manifest.yml`의 `rovo:mcp` 모듈 형식과 Teamwork Graph 스텁의 실제 API 교체는 Forge CLI로 검증해야 한다.

## Forge 배포·설치 (2026-12-10 13:01–13:20 KST, 토큰은 Park 제공)

- 계정: jisng.prk@gmail.com (박지성, Account ID 70121:71e80240-77b4-46a1-b17a-58868d651304, `forge whoami` 확인)
- 토큰: Park이 직접 제공한 Forge API 토큰을 프로젝트 `.env`에 저장 (`FORGE_EMAIL`, `FORGE_API_TOKEN`, 권한 600). `.gitignore`에 `.env` 추가. 토큰 값은 이 로그를 포함한 어떤 보고서·파일에도 적지 않는다.
- 로그인 우회: `forge login`은 키체인(libsecret/keytar) 부재로 실패하고, 기본 `~/.config`의 chown EPERM도 있었다. → `HOME=/tmp/forge-home`을 쓰고 환경변수(`FORGE_EMAIL`/`FORGE_API_TOKEN`)로 로그인 없이 인증했다. `forge whoami`로 로그인 확인.
- `forge register "MSP Pulse" -s 96b42a75-deb5-4a48-be67-1ffd82de4451 -y` → **앱 ID `ari:cloud:ecosystem::app/5824487c-9761-4d87-92a3-4661c5b33f41`** 발급, Developer Space "Jisng developer space" 할당, 환경 production/staging/development 생성.
- manifest 수정 (lint 오류 순차 수정):
  1. `app.runtime: {name: nodejs24.x}` 추가 (필수 속성 누락).
  2. `resources:`가 `modules:` 안에 들여쓰기돼 있어 최상위 레벨로 이동.
  3. `rovo:mcp` tools를 객체에서 문자열 키 목록으로 변경하고, 참조하는 `action:` 모듈 3개(triage-issue / find-similar-issues / recommend-assignee, function: resolver, actionVerb: GET) 추가. `app.rovo` 추가 시도는 스키마가 거부해 제거했다 (2027-01-05 전 필수화 경고만 남음).
  4. `jira:issuePanel`에 `render: native` 추가 (Custom UI 리소스 오류), function handler를 `index.handler`에서 `resolvers/index.handler`로 수정.
  - 최종 lint: **오류 0건, 경고 5건** (app.name deprecated, action 3건이 Rovo agent 미참조, app.rovo 필수화 예고).
- 배포 충돌 (tsconfig/import 방식): Node 테스트는 `.ts` 확장자 import + NodeNext + noEmit을 요구하고, Forge 번들러(ts-loader)는 noEmit/emitDeclarationOnly에서 "TypeScript emitted no output"으로 실패하며, `.js` import는 webpack과 Node 테스트 양쪽에서 모듈을 못 찾는다. → **배포 시에만** src import를 확장자 없음 + tsconfig를 `moduleResolution: bundler, module: ESNext, noEmit 없음`으로 바꿔 배포하고, 배포 후 로컬 소스를 `.ts` import + NodeNext/noEmit 원상태로 복원했다. 배포된 번들은 Atlassian에 이미 올라가 있어 로컬 복원이 배포에 영향을 주지 않는다. 다음 배포 시에도 같은 순서를 반복할 것.
- `forge deploy --environment development` → **배포 성공, 버전 2.0.0**, Runs on Atlassian 대상 확인. UI Kit 1 deprecated 경고(msp-pulse-triage-action)만 남음.
- `forge install --environment development --site jisngprk.atlassian.net --product jira --confirm-scopes --non-interactive` → **설치 성공**. `forge install list` 확인: Installation ID `2f7c5139-9405-48a3-a6dc-d7c0d030e785`, development, jisngprk.atlassian.net, Jira, App version 2, Status Up-to-date.
- 복원 후 재검증: `npm run typecheck` 오류 0건, `npm test` **통과 11 / 실패 0**.
- 남은 것: Jira 사이트에서 이슈를 열어 MSP Pulse 패널이 실제로 뜨는지 Park이 직접 확인해야 한다. Codegeist 제출(Devpost, 데모 영상, 설치 링크)은 아직 안 했다. 토큰 만료일 2026-12-17.

## 재배포 2.1.0 — 로컬 수정 반영 (2026-12-10 14:40–14:57 KST)

- 배경: 버전 2.0.0 배포 이후 로컬 수정(Jira 현재 이슈 트라이어지 `jiraIssue.ts`, 심각도/다음 행동 일치, 카테고리 라벨, UX 루프 6라운드)이 배포되지 않은 상태였다.
- 재검증(배포 전): `npm test` **통과 16 / 실패 0**, `npm run typecheck` **오류 0건**.
- 장애 1 — Forge CLI 설정 쓰기 EPERM: `forge lint`/`settings set`이 `~/.config/@forge/cli-nodejs/config.json.tmp-*`에 chown을 시도해 샌드박스 EPERM으로 실패. 원인: `atomically` 패키지가 기존 설정 파일의 uid/gid로 임시 파일을 chown하는데, root여도 샌드박스가 chown syscall을 막는다. → 로컬 패치: `node_modules/@forge/cli/node_modules/atomically/dist/utils/fs_handlers.js`의 `isChangeErrorOk`에서 EPERM을 항상 허용하도록 수정(2026-12-10). node_modules 패치라 프로젝트 코드에는 영향 없음. 이후 `forge settings set usage-analytics false` 성공. 설정은 프로젝트 내 `.forge-home/.config` (XDG_CONFIG_HOME)로 분리했다.
- 장애 2 — 번들 실패 "TypeScript emitted no output": 알려진 tsconfig 충돌(test_log 2026-12-10 기록 참조). 배포 시에만 src import를 확장자 없음 + tsconfig를 `moduleResolution: bundler, module: ESNext, noEmit 없음`으로 바꿔 배포하고, 배포 후 `/tmp/codegeist-deploy-backup`에서 로컬 소스(`.ts` import + NodeNext/noEmit)를 복원했다.
- `forge deploy --environment development` → **배포 성공, 버전 2.1.0**, Runs on Atlassian 대상 확인. lint 경고 5건(오류 0건), UI Kit 1 deprecated 경고만 남음.
- `forge install list` 확인: Installation ID `2f7c5139-9405-48a3-a6dc-d7c0d030e785`, development, jisngprk.atlassian.net, Jira, App version 2, Status **Up-to-date**.
- 복원 후 재검증: `npm run typecheck` 오류 0건, `npm test` **통과 16 / 실패 0**.
- 남은 것: Jira MPT-1에서 패널이 현재 이슈(VPN 장애)를 트라이어지하고 심각도/다음 행동이 일치하는지 **브라우저로 직접 확인 필요** (이 작업은 브라우저 작업이라 서브에이전트가 못 함 — 부모 에이전트에 요청). Devpost 제출·데모 영상은 아직 안 했다. 토큰 만료일 2026-12-17.
- 루프 적용 여부: ✅ 적용했다. EPERM 원인을 찾아 node_modules 패치로 고정하고, 알려진 tsconfig 충돌 절차를 재사용해 배포했고, 복원 후 테스트를 다시 돌려 확인했다.
