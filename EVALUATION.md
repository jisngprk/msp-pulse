# 독립 평가 — Codegeist MSP Pulse (Jira Forge 앱)

- **평가자:** 독립 평가자 (제작 에이전트와 무관). 심사위원 관점, 주장 대신 직접 확인한 것만 기록.
- **평가 일시:** 2026-12-11 01:45–02:00 KST (마감 2026-12-23 05:00 KST까지 약 11.5일 남음)
- **소스 실제 경로:** `~/workspace/goals/kaggle-ai-5-1/code/codegeist-msp-jira/` — task에 적힌 경로 그대로 존재함을 확인했다. `find`로도 동일 디렉토리만 확인됨.
- **평가 원칙:** 코드를 고치지 않았고, 계정 생성·제출·결제를 하지 않았다. 테스트·타입체크·lint 시도 외에는 파일을 바꾸지 않았다.

## 1. 직접 검증 결과 (주장 vs 실측)

| 주장 | 직접 확인 결과 | 판정 |
| --- | --- | --- |
| 테스트 16/16 | `npm test` 직접 실행: **pass 16 / fail 0** (2개 suite, 13개 트라이어지 + 3개 Jira 매핑). `tests/triage.test.ts`를 세어봐도 16개가 맞다. | ✅ 사실 |
| 타입체크 0건 | `npm run typecheck` 직접 실행: **오류 0건, exit 0**. | ✅ 사실 |
| v2.1.0 재배포 완료, 설치 Up-to-date | **이번 평가에서 재확인 불가.** `forge install list`/`whoami` 재확인은 인증이 필요하고, 인증 토큰이 든 `.env`는 비밀정보라 읽지 않았다. 근거는 `test_log.md`의 2026-12-10 배포 기록뿐이다 (앱 ID `ari:cloud:ecosystem::app/5824487c-9761-4d87-92a3-4661c5b33f41`, 설치 ID `2f7c5139-9405-48a3-a6dc-d7c0d030e785`, development 환경). `package.json`의 `version`은 **0.1.0**으로, Forge 배포 버전 2.1.0과 일치하지 않는다 (별개 버전 체계일 수 있으나 심사위원이 보면 혼란스럽다). | ⚠️ 미검증 |
| Forge CLI 설치됨 | `npx forge --version` → **13.5.0** 직접 확인. | ✅ 사실 |
| `forge lint` 오류 0건, 경고 5건 | **이번 평가에서 재확인 불가.** `npx forge lint`를 두 번 시도했으나 둘 다 애널리틱스 동의 프롬프트가 non-TTY에서 렌더링되지 않아 `Error: Prompts can not be meaningfully rendered in non-TTY environments`로 중단됐다 (`CI=true`로도 동일). 즉 이 환경에서는 lint 자체가 안 돈다. test_log의 "lint 0건"은 12-10 배포 당시 기록일 뿐이다. 특히 `rovo:mcp` 모듈 형식은 미검증 상태로 남아 있다. | ⚠️ 미검증 |
| Jira 패널 실측 (MPT-1 VPN 장애) | **확인된 바 없음.** 브라우저가 없는 서브에이전트라 Jira에서 패널이 실제로 뜨는지 볼 수 없었다. `test_log.md`와 `ux-loop.md`도 "브라우저 확인 필요", "실제 Forge 렌더링이 아닌 코드 기준 판단"이라고 스스로 적고 있다. | ❌ 미확인 |
| 로컬 빌드 | **로컬 빌드가 사실상 없다.** `package.json`의 `build` 스크립트는 `echo "Forge 앱은 'forge deploy'로 빌드·배포한다..."`라는 출력용 스텁이다. Forge 배포가 곧 빌드인데, 배포 절차는 tsconfig/import 방식을 배포 시에만 바꿨다가 복원하는 취약한 수작업이다 (test_log 기록). 다음 배포 때도 같은 순서가 필요하다. | ⚠️ 감점 사유 |

## 2. 코드 실측 — 뭐가 실제이고 뭐가 모의인가

직접 읽은 파일: `src/resolvers/index.ts`(257줄), `src/frontend/index.tsx`(435줄), `src/frontend/mock.ts`(231줄), `src/triage/*.ts`(6개 파일, 합계 ~1,130줄), `src/resolvers/jiraIssue.ts`.

**실제로 동작하는 부분**
- 트라이어지 엔진: 규칙 + TF-IDF + (결정적 템플릿) "LLM" 3경로 비교, 다수결 원칙·split 시 보수적 선택, SLA·런북 매핑. 테스트 16개가 경계값·불일치·보안 격상까지 커버한다. 엔진 자체는 이 제출물의 가장 단단한 부분이다.
- `getIssueContext`: 실제 Jira REST API(`api.asApp().requestJira`)로 현재 이슈를 읽는 코드가 있고, 실패 시에만 모의 이슈로 폴백한다. `jiraIssue.ts`의 ADF 파싱도 테스트돼 있다.
- `triageIssue` resolver: 엔진을 직접 import해 연동돼 있다 (예외 시에만 키워드 폴백).

**모의·스텁인 부분 (심사위원이 가장 깐깐하게 볼 지점)**
- **"LLM" 경로는 실제 LLM이 아니다.** `src/triage/llm.ts`의 `MockLlmSummarizer`는 키워드 기반 결정적 템플릿 요약이다. 파일 머리말이 스스로 "실제 LLM 호출 없이"라고 적고 있다. Forge LLM/Rovo 연동은 인터페이스로만 분리돼 있고 구현이 없다. 따라서 "3경로 비교"는 정확히는 규칙 + TF-IDF + 템플릿 휴리스틱 3개다. Rovo 에이전트는 프롬프트만 있는 `rovo:agent` 모듈이라, 에이전트 자체의 지능은 Rovo 런타임에 의존한다.
- **Teamwork Graph는 스텁이다.** `callTeamworkGraph()`는 인자를 버리고(`void query`) 모의 데이터를 그대로 반환한다. `findSimilarIssues`/`recommendAssignee`는 그래서 항상 같은 모의 유사 이슈(MSP-087/064/041)를 돌려준다. **Teamwork Graph 보너스($1,500) 자격은 현재 코드로는 성립하지 않는다.** Devpost 제출 시 이 보너스를 체크하면 허위 기재가 된다.
- **자가치유·FinOps 섹션은 resolver를 호출하지 않는다.** `src/frontend/index.tsx`에 `getFinOps` invoke가 아예 없다. 두 섹션은 항상 `MOCK_SELF_HEAL_ACTIONS`/`MOCK_FINOPS`를 표시하고, "출처: DEMO · 모의 데이터 — 아직 resolver를 호출하지 않고 모의 액션을 표시합니다"라는 문구가 박혀 있다. 승인/거절 버튼도 로컬 React state만 바꾸고 Jira 코멘트·스토리지에 아무것도 기록하지 않는다. 즉 "승인"은 데모용 클릭이지, 실제 거버넌스가 아니다.
- **모의 수치:** 유사 이슈 유사도(0.91/0.78/0.62), 과거 결정 성과 "MTTR 38분 → 19분", "재발 40% 감소", FinOps "$4,820 지출·+$1,260 이상"은 전부 하드코딩된 합성값이다.

**AI-slop / 과장 검사**
- 좋은 점: 모의 데이터 포장이 정직하다. 패널 최상단에 "모의 데이터 — 현재 이슈가 아닙니다" 경고가 있고, 섹션별로 "DEMO · 모의 데이터" 출처가 붙어 있다. 승인 버튼도 "모의 환경: 실제 실행이 아니라 승인 기록만 남김"이라고 밝힌다. README도 "모든 화면은 모의 데이터로 렌더링됩니다"라고 명시한다. 이 부분은 오히려 감점 완화 사유다.
- 나쁜 점: (a) README가 낡아 심사위원을 오도한다 — "검증 완료" 절에 `npm test` **11/11**이라고 적혀 있는데 실제 테스트는 16개다. "설치 시도를 하지 않았습니다 (`node_modules` 없음)"라고 적혀 있는데 `node_modules`는 이미 있고 배포도 됐다고 test_log는 말한다. README 첫머리는 "현재 상태: 로컬 뼈대만 있음. 배포·제출·결제하지 않음."인데 devpost-submission-prep.md는 "배포 2.1.0 완료"라고 한다. 심사위원이 README만 읽으면 제출물이 미배포 뼈대인 줄 안다. (b) "LLM"이라는 라벨이 템플릿 mock에 붙어 있다 — 패널에는 "LLM" 경로로만 표시되고 mock임이 드러나지 않는다. (c) UX 루프 24/30 PASS는 **자가 채점**이다. `ux-loop.md` 첫머리가 "점수는 코드 기준 자가 채점이다(실제 Forge 렌더링이 아닌 코드 기준 판단)"이라고 스스로 밝히고 있다. 외부 검수·사용자 테스트가 아니다.

## 3. README 심사위원 추적성

심사위원이 README만 보고 따라할 수 있는가? **부분적으로만.**
- 로컬 검증 경로(`npm run typecheck`, `npm test`)는 명확하고 내가 그대로 재현해 통과했다.
- 그러나 배포·설치 경로는 "Park이 자기 터미널에서 순서대로 친다"는 식으로 작성자에게 의존하고 (`DEPLOY.md`), Forge API 토큰은 2026-12-17 만료 예정이라고 test_log에 적혀 있다. 심사 기간(2027-01-05~)에는 이미 만료된 토큰이다 — 심사위원용 설치 링크가 없으면 심사위원은 앱을 아예 테스트할 수 없다.
- `manifest.yml`의 `app.id`는 실제 UUID로 바뀌어 있으나, `app.rovo` 필드 필수화(2027-01-05 예고)에 대한 대응은 "스키마가 거부해 제거했다"는 기록만 있고 해결책이 없다.

## 4. Codegeist 공식 심사 기준과의 부합

공식 기준 (Devpost, codegeist2026.devpost.com — 5개 항목 각 20%): Technological Implementation / Design / Potential Impact / Innovation·Idea / Presentation. 카테고리 Apps for Software Teams, 마감 2026-12-22 12:00 PT = 2026-12-23 05:00 KST.

| 공식 기준 (20%씩) | 평가 |
| --- | --- |
| Technological Implementation | Forge + Jira 연동은 실제 코드가 있고, resolver·3경로 엔진·테스트가 있다. 그러나 Teamwork Graph 스텁, FinOps/self-heal 미연동, LLM mock, MCP 모듈 lint 미검증이 발목을 잡는다. "non-trivial implementation"은 충족하나 "thoroughly"는 아니다. |
| Design | 패널 구조(다음 행동 → 요약 → 3경로 비교 → 유사 이슈 → 자가치유 → FinOps)는 일관되고, 다음 행동 박스·출처 라벨이 좋다. 단, 실제 렌더링을 아무도 눈으로 확인하지 않았고, UI는 텍스트 위주의 Forge UI Kit 기본형이다. |
| Potential Impact | MSP 온콜 트라이어지는 실제 문제·실제 대상이 분명하고, 카테고리 설명문("issue triage that actually understands what matters")과 정확히 맞는다. 다만 모의 수치(MTTR 38→19분)가 실측이 아니라 임팩트 주장의 근거가 약하다. |
| Innovation / Idea | 약하다. Jira 인시던트 트라이어지는 Codegeist 단골 소재이고, 3경로 투표는 괜찮은 변주이나 규칙+TF-IDF+템플릿 조합에 새로움이 크지 않다. 진짜 LLM·진짜 Graph 연동이 있었다면 달랐을 것이다. |
| Presentation | **0점 수준.** 데모 영상이 없다. 영상 없이는 이 기준 20%가 통째로 날아간다. |

보너스: MCP 보너스는 `rovo:mcp` 모듈 + 3개 action이 manifest에 명시돼 있어 형식상 노릴 수 있으나 lint 미검증이다. Rovo Agent 보너스도 모듈은 있다. Teamwork Graph 보너스는 스텁이라 불가. Marketplace 보너스는 미출시라 불가. 한 제출은 그랑프리 1개 + 보너스 1개만 수상 가능하므로 MCP를 우선하는 devpost-submission-prep.md의 판단은 맞다.

## 5. 제출 준비 상태

| 항목 | 상태 |
| --- | --- |
| 공개 repo (GitHub) | ❌ 없음. 프로젝트 자체가 git 저장소가 아니다 (`git status` → not a git repository). 소스 링크를 Devpost에 넣을 방법이 현재 없다. |
| 라이브 링크 / 심사관용 설치 링크 | ❌ 없음. 개발 사이트(jisngprk.atlassian.net)에 설치됐다는 기록만 있고, 심사위원이 쓸 설치 링크·절차는 없다. |
| 데모 영상 (<5분, 공개 YouTube) | ❌ 없음. 대본·구성안만 devpost-submission-prep.md에 있다. |
| README | ⚠️ 있음 — 단, 위 2절처럼 낡고 모순된 서술이 있다 (11/11, 미배포, node_modules 없음). |
| Devpost 제출 | ❌ 미제출. |
| 설명 초안 | ✅ 있음 (devpost-submission-prep.md 4항, 영문 번역 필요). |
| 카테고리/보너스 지정 | ✅ 정해짐 (Software Teams, MCP 보너스 우선). |

## 6. 스코어카드 (각 10점 만점)

| 항목 | 점수 | 근거 1줄 |
| --- | --- | --- |
| 실행 가능성 | 5 | 테스트 16/16·타입체크 0건은 직접 확인했으나, 로컬 빌드는 echo 스텁이고 lint는 non-TTY 프롬프트에 막혀 재확인 불가, 라이브 패널 렌더링은 미확인. |
| 완성도 | 6 | 트라이어지 엔진·Jira 읽기는 실제이나 Teamwork Graph 스텁, FinOps·자가치유는 resolver 미호출 모의 표시, LLM은 템플릿 mock. |
| 심사 기준 부합 | 6 | Software Teams 적합성과 MCP·Rovo 모듈은 있으나 Teamwork Graph 보너스 불가, Presentation(영상) 0점이라 공식 5개 기준 중 1개가 통째로 비어 있다. |
| UX / 이해 용이성 | 7 | 다음 행동 박스·섹션별 모의 출처 표시가 명확하고 정직하나, UX 24/30은 실제 렌더링 없는 자가 채점이고 UI는 텍스트 위주 기본형. |
| 독창성 | 4 | 인시던트 트라이어지는 Codegeist 단골 소재이고 3경로 투표도 규칙+TF-IDF+템플릿 조합이라 새로움이 작다. |
| 제출 준비도 | 2 | 공개 repo·설치 링크·데모 영상·Devpost 제출이 전부 없고 README마저 낡았다. 마감까지 약 11.5일. |
| **총점** | **30 / 60 (평균 5.0)** | — |
| **수상 가능성 (1–10)** | **2** | 지금 상태로는 제출 자체가 안 돼 있어 그랑프리·보너스 모두 0에 가깝고, 제출을 마쳐도 영상·실연동 없이 상위권은 어렵다. 제출 완료 + 영상 + 설치 링크 확보 시 3, Teamwork Graph 또는 실제 LLM 연동까지 되면 4까지 가능. |

## 7. 상위 3개 개선점 (우선순위 순)

1. **제출 블로커부터 해소 — 공개 repo + 데모 영상 + 심사관용 설치 링크 + Devpost 제출.** 이 4개 중 하나라도 없으면 나머지 점수가 무의미하다. 특히 영상 없이는 공식 심사 기준 20%가 0점이고, 설치 링크 없이는 심사위원이 앱을 테스트할 수 없다. README의 11/11·미배포 서술도 제출 전에 갱신할 것. Forge 토큰이 2026-12-17에 만료된다는 점도 감안해 심사 기간까지 유효한 설치 경로를 확보할 것.
2. **모의→실제 격차를 메우거나, 과장된 보너스를 내려놓을 것.** (a) Teamwork Graph를 실제 API로 연동하거나, 연동이 어려우면 해당 보너스 체크를 포기하고 설명에서 빼라. 스텁 상태로 체크하면 허위 기재다. (b) FinOps·자가치유 섹션이 `getFinOps` resolver를 호출하게 하고, 승인 결정을 Jira 코멘트나 스토리지에 기록하게 하라. (c) "LLM" 경로를 실제 Forge LLM/Rovo 호출로 교체하거나, 교체가 안 되면 패널·설명에서 "LLM(mock)"임을 밝히고 "3경로"를 "규칙·TF-IDF·휴리스틱"으로 정직하게 바꿔라.
3. **배포·검증 절차를 재현 가능하게 만들 것.** `forge lint`가 non-TTY 애널리틱스 프롬프트에 막히는 문제와, 배포 때마다 tsconfig/import를 바꿨다 복원하는 수작업을 고쳐라 (설정 파일 분리 또는 스크립트화). `package.json` 버전(0.1.0)과 Forge 배포 버전(2.1.0)도 일치시키고, Jira MPT-1에서 패널이 실제로 뜨는 장면을 스크린샷·영상으로 남겨 UX 24/30 자가 채점을 실측으로 바꿔라.

## 8. 검증 메모 (재현용)

- 환경: Node v24.22.1, npm 10.9.4, Forge CLI 13.5.0.
- `npm test` → pass 16 / fail 0 (duration ~4.3s). `npm run typecheck` → 오류 0건 exit 0.
- `npx forge lint` → 2회 시도 모두 애널리틱스 프롬프트 non-TTY 오류로 중단 (CI=true 포함).
- 라이브 배포·설치 상태, Jira 패널 실측은 이번 평가에서 재확인하지 못했다 — `.env` 토큰을 읽지 않았고 브라우저가 없다. test_log.md(2026-12-10)의 배포 기록이 유일한 근거다.
- 금지 사항 준수: 코드 수정 없음, 계정·제출·결제 없음. 이 EVALUATION.md 작성이 유일한 파일 변경이다.
