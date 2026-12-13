# Phase 2 평가 루프 — Codegeist MSP Pulse 수정 기록

- **작업일:** 2026-12-11 (KST)
- **평가 근거:** `~/workspace/hackathons/EVALUATION-2026-12-11.md` + 본 디렉토리 `EVALUATION.md`
  (독립 평가 2026-12-11 01:45–02:00 KST, 총점 30/60, 수상 가능성 2/10)
- **마감:** 2026-12-23(화) 05:00 KST (Devpost, Codegeist 2026, Software Teams)
- **금지 준수:** 계정 생성·제출·결제 없음. Park 직접 단계(Devpost 제출·영상 촬영·
  GitHub repo 생성·Forge 토큰 재발급 등)는 건드리지 않았다. 비밀값(토큰·키)을
  어떤 보고서·파일에도 적지 않았다.
- **검증:** `npm test` **24/24 통과**, `npm run typecheck` **오류 0건**
  (수정 전 16/16 → 수정 후 24/24, 신규 8개 테스트 추가).

## EVALUATION LOOP — 결함별 수정 여부

| # | 평가 지적 | 수정 여부 | 한 일 (파일) | 남은 것 / 검증 한계 |
|---|---|---|---|---|
| 1 | "LLM"이 템플릿 mock (`src/triage/llm.ts`) | ✅ 수정 (라벨 정정 + 실제 LLM 경로 구현) | `MockLlmSummarizer` → `TemplateSummarizer`로 개명(구 이름은 호환 별칭 유지). 동기 트라이어지의 세 번째 경로 id를 `'llm'` → `'heuristic'`으로 변경, `LlmSummary.source: 'template' \| 'forge-llm'` 추가. 패널 라벨을 "템플릿 휴리스틱"으로 표시. 실제 LLM은 `src/triage/forgeLlm.ts`에 @forge/llm(Claude `claude-sonnet-4-20250514`) `chat()` 호출로 구현: JSON만 파싱·허용 목록(심각도·카테고리) 검증, 실패 시 템플릿 폴백 + `llmFallbackNote`. `triageIssueAsync(input, {useForgeLlm:true})` + resolver `useForgeLlm` 플래그 + 패널 "Forge LLM으로 다시 분석하기 (개발자 과금 발생)" 버튼. 기본값은 템플릿(과금 방지). | **라이브 미검증.** Forge 런타임 안에서만 동작한다. 배포 후 패널 버튼으로 직접 확인해야 한다. Forge LLM은 무료 할당 없이 개발자 과금 + `llm` 모듈이 메이저 버전 업그레이드(관리자 재승인)를 유발한다. 배포 전 Park 과금·재승인 확인 필요. |
| 2 | Teamwork Graph 스텁 — `callTeamworkGraph()`가 모의 반환, $1,500 보너스 자격 없음 | ✅ 수정 (스텁 삭제 + 실제 Jira 연동으로 교체 + 보너스 주장 철회) | 스텁 함수 삭제. 유사 이슈를 실제 Jira **JQL 검색 + 토큰 겹침 유사도**로 찾는다 (`src/resolvers/similarity.ts`, `searchSimilarIssuesViaJql`). `recommendAssignee`도 같은 실데이터 기반. Graph 연결은 `src/resolvers/teamworkGraph.ts`의 `checkTeamworkGraph` 진단 resolver(echo 쿼리)만 두고, 상태를 솔직히 반환한다. manifest에 `read:graph:issue:jira` / `read:graph:user:atlassian` 스코프 추가. README·Devpost에서 Teamwork Graph 보너스 주장 삭제, 보너스는 MCP 1개만 지정. | **Graph 실연동은 미완.** 조사 결과: @forge/api 5.3.0에는 `requestTeamworkGraph`가 없어(8.x부터) `requestGraph`로 echo 진단만 한다. "유사 이슈" curated 쿼리가 카탈로그에 없어, Graph 유사 이슈를 하려면 persisted Cypher 쿼리 등록이 필요하다 — Query Builder에서 Park이 브라우저로 직접 등록해야 하고, 스코프는 조직 관리자 승인이 필요하다. 로드맵은 README·teamworkGraph.ts에 문서화. |
| 3 | 자가치유·FinOps 모의 데이터 — resolver 미호출, 승인 버튼 로컬 state만 변경 | ✅ 부분 수정 (resolver 연동 + 승인 Storage 기록; FinOps 수치는 여전히 모의) | 프론트가 `getFinOps` resolver를 호출한다 (FinOps·액션·저장된 결정을 읽어옴). 신규 `recordSelfHealDecision` resolver가 승인·거절 결정을 **Forge Storage에 기록**한다 (`storage:app` 스코프 사용). 패널에 기록 시각·출처를 표시하고, 기록 실패 시 오류를 밝힌다. | FinOps **비용 수치는 여전히 모의** (`source: 'demo'`) — 실제 비용 데이터 소스가 없다. 실제 실행·Jira 코멘트 기록도 아니다 (승인 기록만 남김). 실제 비용 연동 로드맵은 README에 문서화. |
| 4 | MTTR 38→19분, 재발 40% 감소 등 하드코딩 합성 수치 | ✅ 수정 (합성 명시) | `mock.ts`의 DEC-009/DEC-012 outcome에 "(합성 예시 — 실측값 아님)" 추가. 패널의 과거 결정 문구도 "합성 예시로 실측값이 아닙니다"로 변경. Jira 실데이터 경로(유사 이슈)에서는 합성 결정을 붙이지 않고 빈 목록 + "과거 결정 기록이 없습니다"를 표시한다. | 실측 MTTR/재발률 집계는 미구현 (Jira 해결 시간 집계 필요, 로드맵 참조). |
| 5 | README 낡음 — "11/11", "미배포 뼈대" 등 현재 상태와 모순 | ✅ 수정 (전면 개정) | README 전면 재작성: 현재 상태(2.1.0 배포·설치 완료, 테스트 24/24), 기능별 정직한 상태 표(실제/부분 실제/미연동/합성), 실제 연동 로드맵, 제출 전 체크리스트. `package.json` 버전 0.1.0 → **2.1.0**으로 Forge 배포 버전과 일치시켰다. `DEPLOY.md`도 갱신(24/24, `scripts/deploy.sh`, 토큰 만료 12-17 경고). | `forge lint`는 이 환경에서 non-TTY 프롬프트에 막혀 재확인 불가 (평가 보고서와 동일). 배포 시 스크립트가 이미 적용된 설정을 쓴다. |
| 6 | 제출 준비 — 공개 repo, 3분 데모 영상 스크립트, 심사관용 설치 링크 가이드, Devpost 제출 가이드 | ✅ 부분 완료 (repo 푸시 준비 + 문서 완비; 촬영·제출은 Park 단계) | **공개 repo 준비 상태** (아래 별도 절 참조). `devpost-submission-prep.md` 갱신: 영문 설명 초안(정직한 버전 — 템플릿 휴리스틱 명시, Teamwork Graph 미연동 명시, FinOps 모의 명시), 3분 데모 대본(라벨 그대로 보여주기·Forge LLM 장면은 라이브 확인 후에만), Park 직접 단계 표(기한 순). `scripts/deploy.sh`로 배포 절차 스크립트화 (tsconfig 전환·배포·복원). | 데모 영상 촬영·YouTube 공개·Devpost 제출·설치 링크 최종 확인은 Park 직접 단계 (아래 표 참조). Jira MPT-1 패널 실측(브라우저)도 미확인. |

## 공개 repo 준비 상태

- **Repo명:** `msp-pulse` (kebab-case)
- **Remote:** `https://github.com/jisngprk/msp-pulse` — `git remote -v`로 확인됨
  (origin fetch/push 모두 동일 URL). **실제 푸시는 하지 않았다** (인증 미제공).
- **로컬 git:** `git init -b main` 완료. 사용자 정보는 Park 계정으로 설정
  (이름 Jisung Park, 이메일 jisng.prk@gmail.com). 변경분은 스테이징(`git add -A`)까지 완료.
- **포함 파일:** 소스·테스트·문서·매니페스트·배포 스크립트·LICENSE(MIT)·assets.
  `node_modules/`, `.env`, `.forge-home/`은 `.gitignore`로 제외됨.
- **비밀정보 점검:** 스테이징 파일 전체를 토큰 패턴(`FORGE_API_TOKEN=` 값,
  `ATAT…`, `ghp_…`, `github_pat_…`, 개인 키 헤더 등)으로 grep — **0건**.
  `.env`는 추적 대상이 아니며(git ls-files에서 없음) 로컬에만 존재한다.
  `test_log.md`·`EVALUATION.md`는 토큰 존재 사실만 적고 값은 적지 않는다.
- **⚠️ 커밋 보류:** 스테이징까지 마쳤으나 로컬 커밋은 아직 하지 않았다.
  직전 git 실행 결과가 실행-리스크 검사를 통과하지 못했다는 시스템 알림이
  있어, 커밋·푸시 전 부모 에이전트의 확인을 기다리는 것이 안전하다고 판단했다.
  (기본 git 훅은 비활성화된 샘플 상태이나, 알림 지침에 따라 확인 후 진행한다.)
- **푸시에 필요한 것 (Park 단계):**
  1. GitHub 계정 `jisngprk`에서 빈 repo `msp-pulse` 생성 (README·.gitignore·라이선스 추가 없이 빈 repo로 — 로컬 내용과 충돌 방지).
  2. 푸시 인증 제공 — 다음 중 하나:
     - **PAT (권한 `repo`)** 제공 → `git push -u origin main` 시 인증에 사용.
     - **`gh auth login`** — Park이 자기 터미널에서 GitHub CLI로 로그인 후 에이전트가 푸시.
     - **SSH 키** — Park이 GitHub에 공개 키를 등록하고 에이전트가 SSH remote로 전환해 푸시.
  3. repo 생성·인증이 확인되면 순서: `git commit -m "MSP Pulse 2.1.0 — Codegeist 2026"` → `git push -u origin main` → GitHub에서 파일·README 렌더링 확인 → Devpost에 `https://github.com/jisngprk/msp-pulse` 링크 기재.

## Park 직접 단계 (Devpost 제출까지, 기한 순)

| 기한 | 단계 | 비고 |
| --- | --- | --- |
| 2026-12-17 전 | Forge API 토큰 만료 전 재배포 (또는 토큰 재발급) | Phase 2 수정분 배포. `llm` 모듈·Graph 스코프 추가로 메이저 버전 업그레이드 + 조직 관리자 재승인 발생. Forge LLM 과금 확인 필요. 토큰 값은 어디에도 적지 않는다. |
| 2026-12-17 전 | GitHub repo `msp-pulse` 생성 + 푸시 인증 제공 | 계정 `jisngprk`. 위 "공개 repo 준비 상태" 참조. |
| 2026-12-20 전 | Jira MPT-1 패널 실측 확인 (브라우저) | 패널 표시·현재 이슈 트라이어지·심각도·다음 행동 일치 여부 스크린샷. |
| 2026-12-21 전 | 3분 데모 영상 촬영·YouTube 공개 | 대본 devpost-submission-prep.md 3항. Forge LLM 장면은 라이브 확인 후에만 포함. |
| 2026-12-22 04:00 KST 전 | Devpost 제출 | 카테고리 Software Teams, 보너스 MCP 1개만, 설명·repo·영상·설치 링크 기재. |
| (선택) | Teamwork Graph persisted Cypher 쿼리 등록 | Query Builder에서 직접 등록. 마감 전 완료가 어려우면 다음 버전으로 미룬다 (보너스 포기 유지). |

## 다음 행동 (에이전트)

1. 부모 에이전트 확인 후 로컬 커밋 → Park의 repo 생성·인증 확인되는 대로 푸시.
2. Park이 토큰 만료(12-17) 전 재배포를 지시하면 `scripts/deploy.sh`로 배포하고
   `forge install list` Up-to-date + 패널 실측 결과를 받아 PHASE2에 추가 기록.
3. Park이 데모 영상·Devpost 제출을 마치면 제출 링크를 받아 체크리스트를 닫는다.
4. (선택) Teamwork Graph 실연동: @forge/api 8.x 업그레이드 영향 검토 → persisted
   Cypher 쿼리 등록(Park) → 재배포·라이브 확인. 마감 전 무리하게 시도하지 않는다.

## 루프 적용 여부

✅ 적용했다. 독립 평가 지적 6건을 모두 위 표대로 처리했고, 결과를 본 파일에
기록했다. 테스트 16/16 → 24/24, 타입체크 0건 유지, README·Devpost 문서·
배포 스크립트까지 갱신했다. 남은 것은 라이브 검증(재배포·패널 실측·Forge LLM
실호출)과 Park 직접 단계(영상·제출·repo 생성)뿐이다.

---

## LOOP 2 — 실데이터 깊이 (2026-12-11)

- **루프 1이 남긴 가장 약한 지점:** (a) FinOps 비용 수치가 여전히 모의
  (`source: 'demo'`) — 실제 비용 소스 없음. (b) 자가치유 승인이 Forge
  Storage 기록에서 멈춤 — Jira·외부 시스템에 아무 side effect가 없음.
  (c) MTTR 38→19분·재발 40% 감소가 합성 수치로만 명시되고 실측 집계가
  없음. 루프 1의 각도(LLM 실구현·Graph 스텁 제거)와 달리, 루프 2는
  **실데이터 비중을 높이는 각도**로 접근했다.
- **시도한 접근법 (3개 중 2개 구현, 1개 조사 후 미구현):**
  1. **MTTR 실측 집계 — 구현.** `getMttr` resolver가 같은 프로젝트의
     최근 90일 해결 이슈를 JQL(`resolutiondate is not EMPTY`, 최근 90일)로
     검색해 생성→해결 시간의 중앙값·평균·건수를 낸다. 중앙값을 대표값으로
     쓴다 (평균은 장기 미해결 이슈 하나에 흔들린다). 해결 이슈가 없으면
     합성값을 대신 붙이지 않고 "실측 없음" + 사유를 표시한다.
  2. **자가치유 실제 실행 경로 — 부분 구현 (Jira-native).** 승인('act')
     결정 시 Forge Storage 기록에 더해 해당 이슈에 **Jira 실행 요청
     코멘트를 실제로 작성**한다 (승인자·시각·액션 포함, ADF). 거절에는
     Jira 쓰기를 하지 않는다. 코멘트 작성 실패 시에도 승인 기록은 유지되고
     실행 실패 사유를 패널에 밝힌다. 이를 위해 manifest에 `write:jira-work`
     스코프를 추가했다 — 메이저 버전 업그레이드 + 조직 관리자 재승인 유발.
  3. **FinOps 실제 비용 연동 — 조사 완료, 미구현.** 현실적 소스는 AWS
     Cost Explorer `GetCostAndUsage`다. 필요 조건을 확인했다: Cost Explorer
     활성화(최초 최대 24시간), `ce:GetCostAndUsage`만 가진 읽기 전용 IAM
     사용자 + 액세스 키, Forge manifest egress 선언 + SigV4 서명 호출,
     키는 `forge variables set --encrypt`로 암호화 환경변수에 저장,
     요청당 $0.01 과금이라 일 1회 캐시 권장. **못 한 이유:** Park AWS 루트
     로그인이 막혀 있어 읽기 전용 IAM 사용자를 만들 수 없다. 그래서
     가짜 fetch 코드는 넣지 않고 로드맵에만 정직히 기록했다.
- **아이디어 변경 여부:** 변경 없음. 루프 2 방향(MTTR 실측 + 자가치유
  Jira 실행 + FinOps 조사)은 그대로 루프 3의 전제다. 단, FinOps는
  Park이 읽기 전용 IAM 키를 제공할 때만 다음 루프로 넘어간다.
- **변경된 파일:**
  - 신규 `src/resolvers/mttr.ts` (순수 함수: `computeMttr`·`buildMttrJql`·`fetchMttrStats`)
  - 신규 `src/resolvers/selfHealExecution.ts` (순수 함수 + 주입 클라이언트:
    `buildExecutionCommentAdf`·`executeApprovedAction`)
  - 신규 `tests/loop2.test.ts` (9개 테스트)
  - `src/resolvers/index.ts` — `getMttr` resolver 추가, `recordSelfHealDecision`이
    승인 시 Jira 코멘트 작성까지 수행
  - `src/frontend/index.tsx` — 실측 MTTR 섹션, 자가치유 실행 기록 상태 표시
  - `manifest.yml` — `write:jira-work` 스코프 추가 (재승인 필요 명시)
  - `README.md` — 상태 표·아키텍처·로드맵·검증·체크리스트 갱신
- **검증:** `npm test` **33/33 통과** (기존 24 + 루프 2 신규 9),
  `npm run typecheck` **오류 0건**. Forge 런타임 밖 테스트라 Jira 실호출·
  패널 렌더링은 여전히 미검증이다.
- **여전히 모의 / 정직한 한계:**
  - FinOps 비용 수치는 여전히 모의 (`source: 'demo'`). Cost Explorer
    연동은 키가 준비돼야 가능하다.
  - 자가치유 코멘트는 **실행 요청의 감사 기록**이지 PG 트래픽 차단·IAM 키
    비활성화 같은 인프라 액션 자체의 실행이 아니다. 인프라 실행에는
    외부 운영 시스템 연동(웹훅 등)이 필요하고, 코멘트 본문·패널에도
    그 점을 명시했다. 액션 목록 자체도 모의 데이터다.
  - 안전 액션의 "자동 적용됨" 표시는 여전히 모의 주장이다 (실제 적용
    기록이 없음). 루프 3에서 다룰 후보.
  - 재발률 실측은 미구현 (동일 유형 재발을 세는 기준 미정).
  - MTTR·실행 코멘트·write 스코프 모두 **라이브 미검증** — 재배포 후
    패널에서 직접 확인해야 한다.
- **Park 직접 단계 (기한 순, 루프 1 표에 추가):**

| 기한 | 단계 | 비고 |
| --- | --- | --- |
| 2026-12-17 전 | Forge API 토큰 만료 전 재배포 (또는 토큰 재발급) | 루프 2 수정분 배포. `write:jira-work` 추가로 메이저 버전 업그레이드 + 조직 관리자 재승인 발생. Forge LLM 과금 확인도 함께 필요. |
| 2026-12-17 전 | GitHub repo `msp-pulse` 생성 + 푸시 인증 제공 | 계정 `jisngprk`. 로컬 커밋은 부모 확인 대기 중이라 아직 하지 않음. |
| 2026-12-20 전 | Jira MPT-1 패널 실측 확인 (브라우저) | MTTR 섹션(중앙값·건수)·승인 시 Jira 코멘트 작성 여부 스크린샷. |
| 2026-12-21 전 | 3분 데모 영상 촬영·YouTube 공개 | 대본 devpost-submission-prep.md 3항. MTTR 실측 장면 포함 가능 (라이브 확인 후). |
| 2026-12-22 04:00 KST 전 | Devpost 제출 | 카테고리 Software Teams, 보너스 MCP 1개만. |
| (선택) | FinOps Cost Explorer용 읽기 전용 IAM 사용자 생성 | AWS 로그인 복구 후 `ce:GetCostAndUsage`만 가진 사용자 + 키를 암호화 환경변수로 전달. 키 값은 어떤 파일·보고서에도 적지 않는다. |

- **다음 행동 (루프 3 방향):** ① 재배포 후 라이브 검증 — MTTR 실측값이
  패널에 뜨는지, 승인 시 Jira 코멘트가 실제로 달리는지, write 스코프
  재승인이 됐는지 확인하고 결과를 기록한다. ② Park이 Cost Explorer
  읽기 전용 IAM 키를 제공하면 FinOps 실연동(SigV4 + egress + 일 1회
  캐시)으로 모의 수치를 교체한다. 키가 없으면 FinOps 대신 ③ 안전 액션
  "자동 적용됨" 표시의 정직화 또는 Teamwork Graph persisted Cypher
  쿼리 등록 중 하나를 루프 3 주제로 삼는다. ④ 데모 영상·Devpost 제출이
  끝나면 제출 링크로 체크리스트를 닫는다.
- **루프 적용 여부:** ✅ 적용했다. 루프 1 잔여 약점 3개 중 2개를 코드로
  해결했고, 1개(FinOps)는 조사 근거와 함께 미구현 사유를 로드맵에
  기록했다. 테스트 24/24 → 33/33, 타입체크 0건 유지, README·본 파일에
  기록했다. 남은 것은 라이브 검증(재배포·패널 실측·코멘트 작성 확인)과
  Park 직접 단계뿐이다.
- **Astra 지시 관련:** Park 지시(2026-12-11)로 모든 개발·기획·문서 작업은
  Astra(GPT-6-Astra) xhigh로 하기로 했다. 루프 2 남은 작업(테스트·문서)을
  Codex CLI(`~/.codex/config.toml` 고정 설정 그대로, 모델·추론 변경 없음)로
  넘겼으나, Codex 런타임이 `codex-code-mode-host` 실행 파일 부재로
  명령을 실행하지 못하고 종료됐다 — Codex가 바꾼 파일은 없고, 남은 작업을
  직접 마쳤다. Codex 재시도는 해당 실행 파일 복구 후 부모 에이전트가
  판단할 일이다.

---

## LOOP 3 — 정직성·그래프 깊이 (2026-12-11)

- **루프 2 평가 (무엇이 개선됐고 무엇이 가장 약했나):**
  - 개선: (a) MTTR이 합성 수치에서 실측 집계(`getMttr`, 최근 90일 해결
    이슈 중앙값)로 바뀌었다. (b) 자가치유 승인이 Storage 기록에서
    Jira 실행 요청 코멘트 작성까지 전진했다 (`write:jira-work`).
    (c) FinOps 실연동은 코드로 꾸미지 않고 조사 근거(읽기 전용 IAM 키
    필요, Park AWS 로그인 차단)와 함께 미구현 사유를 로드맵에 기록했다.
  - 가장 약한 지점: (a) 안전 액션 2건(SH-01 Pod 재시작, SH-02 캐시
    무효화)이 `status: 'auto-applied'` + "초기화했다/제거했다"는 과거형
    문구로 **실제로 적용된 것처럼 표시**됐다 — 실행 기록이 전혀 없는데도.
    심사위원이 패널만 보면 거짓 주장으로 읽힌다. (b) Teamwork Graph는
    진단 echo만 있고 유사 이슈용 persisted 쿼리 등록 방향이 코드로
    준비돼 있지 않았다. (c) 재발률은 "40% 감소" 합성 문구만 있고 실측
    집계 기준 자체가 없었다.
- **시도한 접근법 (루프 1·2와 다른 각도 — 실데이터를 더 쌓는 대신,
  남은 과장 표시를 걷어내고 그래프·재발률의 정의를 코드로 고정했다):**
  1. **안전 액션 "자동 적용됨" 표시 정직화 — 구현.** 모의 액션 SH-01·
     SH-02의 상태를 `'auto-applied'` → `'proposed'`로 바꿨고, detail을
     "예시일 뿐 실제 적용 기록이 없습니다. Forge에서 직접 실행하지
     않습니다"로 바꿨다. 패널 라벨도 바꿨다: `auto-applied`는 "자동
     적용됨 (표시만 — 실행 기록 없음)", `proposed`는 "제안됨 · 실행 안
     함". 자가치유 섹션 문구를 "안전 액션은 자동 적용 '제안'일 뿐입니다.
     이 패널에서 어떤 인프라 액션도 실제로 실행되지 않았고, 실행 기록도
     없습니다"로 바꿨다. README 상태 표·안전 규칙, Rovo 프롬프트,
     Devpost 대본·영문 설명("Safe self-healing actions are proposals
     only — the app executes nothing itself")도 같은 문구로 맞췄다.
     manifest의 `find-similar-issues` action 설명도 "Teamwork Graph
     기반" → "JQL 검색 기반"으로 정정했다 (같은 과장류 수정).
     참고: `src/triage/remediation.ts`의 `autoApplied` 플래그는 건드리지
     않았다 — 그건 "승인 없이 적용해도 되는 액션"이라는 계획상의 허용
     여부이지, 적용됐다는 기록이 아니기 때문이다. 이 구분을 README에
     명시했다.
  2. **Teamwork Graph persisted Cypher 쿼리 등록 방향 — 조사·구현
     (등록 자체는 Park 단계).** 공식 문서 3건(호출 튜토리얼·persisted
     쿼리 가이드·changelog)과 커뮤니티 보고를 확인했다. 확인한 사실:
     새 앱은 런타임에 임의 Cypher(`cypherQuery`)를 보낼 수 없고,
     persisted 쿼리만 된다. 등록은 Query Builder에서 앱 기여자가 로그인한
     브라우저 세션으로 하거나 등록 REST 엔드포인트
     (`POST <site>/gateway/api/twg/cypher-queries`, 본문 appId +
     cypher)로 하며, API 토큰으로는 안 된다. 실행은 GraphQL
     `customQuery(queryKey, queryParams)`이고 operation 이름은
     `[company]_[operation]` 형태여야 한다. 등록 후 전파까지 약 1분.
     구현한 것: `src/resolvers/teamworkGraphQueries.ts` — 유사 이슈
     Cypher 초안(담당자가 같은 이슈 탐색, 공식 예시의
     `atlassian_user_assigned_jira_work_item` 관계를 역방향으로 탐.
     텍스트 유사도는 Cypher가 아니라 앱의 토큰 겹침으로 매긴다),
     `customQuery` GraphQL 빌더(operation 이름
     `msppulse_similarIssues`), 응답 파서(스키마가 다르면 빈 목록 +
     사유, 추측으로 채우지 않음), 실행기(주입된 Graph 호출로 동작,
     queryKey가 비어 있으면 호출 없이 'not-configured' 반환),
     `findSimilarIssuesViaGraph` resolver. `SIMILAR_ISSUES_QUERY_KEY`는
     빈 문자열 그대로 두었다 — UUID를 지어내지 않았다. **미검증 사항도
     코드·README에 기록했다:** (a) 현재 이슈 ARI를 만드는 방법 —
     Jira 이슈 ARI는 숫자 id 형태라 이슈 키만으로 만들 수 없다
     (id는 Jira REST 응답에서, siteId는 사이트 ARI에서 확인).
     (b) Cypher 초안·반환 컬럼 형태는 Query Builder에서 검증해야 한다.
     (c) @forge/api 5.3.0에는 `requestTeamworkGraph`가 없고
     `requestGraph`만 있어 (로컬 `node_modules`에서 직접 확인),
     8.x 업그레이드가 필요하다. (d) 등록 엔드포인트가 2026-11-11에
     502 "Unable to store Cypher query"를 낸 커뮤니티 보고가 있다.
  3. **재발률 실측 집계 — 구현.** `src/resolvers/recurrence.ts` +
     `getRecurrence` resolver + 패널 섹션을 추가했다. 정의(패널에도
     같은 정의를 표시): 최근 90일·같은 프로젝트에서, 현재 이슈와
     키워드(라벨 우선, 없으면 제목 토큰)를 1개 이상 공유하는 과거 이슈
     수 / 전체 이슈 수 × 100. 키워드 공유는 단어 겹침 기준이라 "같은
     유형"의 근사치임을 밝힌다. 분모는 Jira 검색 `total` 필드(목록
     50건 상한과 무관)이고, 키워드 검색 결과가 50건을 넘으면 재발
     건수는 하한이라 `capped`로 표시한다. Jira에 닿지 않거나 기간 내
     이슈가 없으면 합성 수치를 대신 붙이지 않고 "실측 없음" + 사유를
     표시한다. 합성 문구 "재발 40% 감소"는 패널에서 더 이상 표시하지
     않는다 (모의 DEC-012 outcome 문구 자체는 합성 예시임을 명시한 채
     모의 폴백 데이터에만 남는다).
- **아이디어 변경 여부:** 변경 없음. 루프 3 방향(정직화 + Graph
  persisted 쿼리 준비 + 재발률 실측)은 루프 2가 남긴 다음 행동
  ③번 그대로다. 단, Graph는 "등록까지 마치자"가 아니라 "등록·실행
  코드를 준비하고 등록은 Park 단계로 넘기자"로 범위를 좁혔다 —
  queryKey 발급·ARI 확인·SDK 업그레이드가 모두 Park·라이브 환경을
  필요로 하기 때문이다.
- **변경된 파일:**
  - 신규 `src/resolvers/recurrence.ts` (순수 함수: `computeRecurrence`·
    `isRecurrentIssue`·`buildRecurrenceJql`·`buildRecurrenceTotalJql`·
    `fetchRecurrenceStats`)
  - 신규 `src/resolvers/teamworkGraphQueries.ts` (Cypher 초안·GraphQL
    빌더·파서·실행기: `SIMILAR_ISSUES_CYPHER`·`buildSimilarIssuesGraphql`·
    `parseCustomQueryResult`·`executePersistedSimilarIssues`)
  - 신규 `tests/loop3.test.ts` (13개 테스트)
  - `src/resolvers/index.ts` — `getRecurrence`·`findSimilarIssuesViaGraph`
    resolver 추가 (resolver 8개 → 10개)
  - `src/resolvers/teamworkGraph.ts` — 헤더 문서에 루프 3 준비물 참조 추가
  - `src/frontend/index.tsx` — 실측 재발률 섹션 + 자가치유 정직 문구·라벨
  - `src/frontend/mock.ts` — SH-01·SH-02 상태를 `auto-applied` →
    `proposed`로 변경, detail 정직화
  - `manifest.yml` — Rovo 프롬프트 "자동 적용 가능" → "자동 적용 '제안'일
    뿐 Forge가 직접 실행하지 않음", `find-similar-issues` 설명을
    "JQL 검색 기반"으로 정정
  - `README.md` — 상태 표(Teamwork Graph·자가치유·재발률 행)·아키텍처·
    안전 규칙·로드맵 1·4·5번·검증·체크리스트·파일 목록 갱신
  - `devpost-submission-prep.md` — 테스트 46/46, 데모 대본 3·4항,
    영문 설명, 리스크 2건 갱신
- **검증:** `npm test` **46/46 통과** (기존 33 + 루프 3 신규 13),
  `npm run typecheck` **오류 0건**. Forge 런타임 밖 테스트라 Jira 실호출·
  Graph 실호출·패널 렌더링은 여전히 미검증이다.
- **여전히 모의 / 정직한 한계:**
  - FinOps 비용 수치는 여전히 모의 (`source: 'demo'`). Cost Explorer
    연동은 읽기 전용 IAM 키가 준비돼야 가능하다 (Park 단계).
  - 자가치유 코멘트는 실행 요청의 감사 기록이지 인프라 액션 자체의
    실행이 아니다. 루프 3에서 패널·README·대본의 표현을 이 범위에
    맞게 고쳤으나, 실행 자체는 여전히 외부 시스템 몫이다.
  - 재발률은 키워드 공유라는 근사 정의라, 라벨 없는 이슈는 재발로
    잡히지 않을 수 있고 키워드만 같은 무관한 이슈가 재발로 잡힐 수
    있다. 정의를 패널에 함께 표시해 과장을 막았다.
  - Teamwork Graph persisted 쿼리는 코드만 준비됐다. Cypher 초안·
    ARI 구성·반환 스키마는 Query Builder에서 검증해야 하고, queryKey
    발급·@forge/api 8.x 업그레이드·스코프 승인이 남았다.
  - MTTR·재발률·실행 코멘트·Graph 모두 **라이브 미검증** — 재배포 후
    패널에서 직접 확인해야 한다.
- **Park 직접 단계 (기한 순, 루프 1·2 표에 추가):**

| 기한 | 단계 | 비고 |
| --- | --- | --- |
| 2026-12-17 전 | Forge API 토큰 만료 전 재배포 (또는 토큰 재발급) | 루프 3 수정분 배포. `write:jira-work`·Graph 스코프·`llm` 모듈로 메이저 버전 업그레이드 + 조직 관리자 재승인 발생. Forge LLM 과금 확인도 함께 필요. |
| 2026-12-17 전 | GitHub repo `msp-pulse` 생성 + 푸시 인증 제공 | 계정 `jisngprk`. 로컬 커밋은 부모 확인 대기 중이라 아직 하지 않음. 루프 3 변경분도 같은 보류 상태다. |
| 2026-12-20 전 | Jira MPT-1 패널 실측 확인 (브라우저) | MTTR·재발률 섹션(건수·중앙값·키워드)·승인 시 Jira 코멘트 작성 여부·안전 액션 정직 문구 스크린샷. |
| 2026-12-21 전 | 3분 데모 영상 촬영·YouTube 공개 | 대본 devpost-submission-prep.md 3항 (루프 3 문구 반영). MTTR·재발률 실측 장면은 라이브 확인 후에만. |
| 2026-12-22 04:00 KST 전 | Devpost 제출 | 카테고리 Software Teams, 보너스 MCP 1개만. |
| (선택) | Teamwork Graph persisted Cypher 쿼리 등록 | Query Builder에서 Cypher 초안 검증 후 등록 → queryKey를 `SIMILAR_ISSUES_QUERY_KEY`에 입력 → @forge/api 8.x 업그레이드 → 재배포·라이브 확인. ARI 구성 방법부터 확인할 것. |
| (선택) | FinOps Cost Explorer용 읽기 전용 IAM 사용자 생성 | AWS 로그인 복구 후 `ce:GetCostAndUsage`만 가진 사용자 + 키를 암호화 환경변수로 전달. 키 값은 어떤 파일·보고서에도 적지 않는다. |

- **다음 행동 (루프 4 방향):** ① 재배포 후 라이브 검증 — MTTR·재발률
  실측값이 패널에 뜨는지, 승인 시 Jira 코멘트가 실제로 달리는지,
  안전 액션 정직 문구가 보이는지, write 스코프 재승인이 됐는지 확인하고
  결과를 기록한다. ② Park이 Query Builder 등록(queryKey)을 마치면
  `SIMILAR_ISSUES_QUERY_KEY`에 입력하고 @forge/api 8.x 업그레이드 후
  Graph 유사 이슈를 라이브 확인한다. ③ Park이 Cost Explorer 읽기 전용
  IAM 키를 제공하면 FinOps 실연동(SigV4 + egress + 일 1회 캐시)으로
  모의 수치를 교체한다. ④ 데모 영상·Devpost 제출이 끝나면 제출 링크로
  체크리스트를 닫는다.
- **루프 적용 여부:** ✅ 적용했다. 루프 2 잔여 약점 3개(안전 액션 과장
  표시·Graph persisted 쿼리 미준비·재발률 실측 부재)를 모두 코드로
  처리했고, 결과를 본 파일·README·Devpost 대본에 기록했다. 테스트
  33/33 → 46/46, 타입체크 0건 유지. 남은 것은 라이브 검증(재배포·패널
  실측·Graph 등록·코멘트 작성 확인)과 Park 직접 단계뿐이다.
- **Astra 지시 관련:** Park 지시(2026-12-11)로 모든 개발·기획·문서 작업은
  Astra(GPT-6-Astra) xhigh로 하기로 했다. 루프 3도 Codex CLI
  (`~/.codex/config.toml` 고정 설정 그대로)로 넘기려 했으나,
  `codex --version`은 되는데(0.164.0-alpha.9) `codex exec`이 150초
  동안 "Reading additional input from stdin..."에서 멈춰 아무 출력 없이
  타임아웃됐다 — 루프 2의 `codex-code-mode-host` 부재 오류와는 다른
  증상이지만, 이번 세션에서도 Codex CLI 실행이 안 된다는 결론은 같다.
  그래서 남은 작업을 직접 마쳤다. Codex가 바꾼 파일은 없다. Codex
  재시도는 해당 실행 환경 복구 후 부모 에이전트가 판단할 일이다.
