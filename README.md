# MSP Pulse — Codegeist 2026 Forge 앱

![MSP Pulse 로고](assets/logo.svg)

MSP 인시던트 트라이어지, 담당자 추천, 자가치유 승인, FinOps를 Jira 이슈 패널과
Rovo 에이전트/MCP로 노출하는 Forge 앱이다.

> **현재 상태 (2026-12-11): development 환경 버전 2.1.0 배포·설치 완료.**
> Cloud 사이트: **jisngprk.atlassian.net** (설치 ID `2f7c5139-9405-48a3-a6dc-d7c0d030e785`, Up-to-date).
> 앱 ID: `ari:cloud:ecosystem::app/5824487c-9761-4d87-92a3-4661c5b33f41`.
> 테스트 `npm test` **46/46**, `npm run typecheck` **오류 0건** (루프 3, 2026-12-11).
> Jira 패널 실측(브라우저 확인)은 아직 안 됐다 — Park 직접 단계 참조.
> Devpost 제출 안 함. 데모 영상 없음. 공개 GitHub repo는 푸시 준비 중
> (remote `https://github.com/jisngprk/msp-pulse`, 푸시 인증 대기).

## 정직한 상태 표 — 뭐가 실제이고 뭐가 아닌가

| 기능 | 상태 |
| --- | --- |
| 현재 Jira 이슈 읽기 (`getIssueContext`) | ✅ 실제 Jira REST API로 읽는다. 실패 시에만 모의 이슈로 폴백하고, 그 사실을 패널에 밝힌다. |
| 트라이어지 3경로 (규칙 / TF-IDF / 템플릿 휴리스틱) | ✅ 실제 동작. 세 번째 경로는 **템플릿 휴리스틱이지 LLM이 아니다.** 패널에도 "템플릿 휴리스틱"으로 표시한다. |
| Forge LLM 분석 (버튼 명시 요청 시) | ⚠️ 코드 구현됨 (`src/triage/forgeLlm.ts`, @forge/llm Claude). **라이브 미검증**이고 개발자 과금(무료 할당 없음)이 있어 기본값은 끄고, 버튼을 눌러야만 호출한다. 배포 후 패널에서 직접 확인해야 한다. |
| 유사 이슈 | ✅ 실제 Jira JQL 검색 + 단어 겹침 유사도로 찾는다. Teamwork Graph가 아니다. Jira에 닿지 않으면 모의 예시로 폴백하고 출처를 표시한다. |
| Teamwork Graph | ❌ 미연동. `checkTeamworkGraph` 진단 resolver(echo 쿼리)만 있다. 루프 3에서 persisted 쿼리 등록·실행 코드는 준비했다 (`src/resolvers/teamworkGraphQueries.ts`: 유사 이슈 Cypher 초안 + `customQuery` GraphQL 빌더 + `findSimilarIssuesViaGraph` resolver). 남은 것은 Park의 Query Builder 등록(queryKey 발급) + @forge/api 8.x 업그레이드 + 조직 관리자 스코프 승인이다. **Teamwork Graph 보너스($1,500)는 주장하지 않는다.** |
| 자가치유 승인·거절 | ⚠️ 부분 실제 (루프 2에서 한 단계 전진, 루프 3에서 표시 정직화). 결정이 resolver를 거쳐 **Forge Storage에 기록**되고, 승인 시 해당 이슈에 **Jira 실행 요청 코멘트도 실제로 작성**한다 (`write:jira-work` 스코프 필요, 관리자 재승인 후 유효). 단, 코멘트는 실행 요청의 감사 기록이지 PG 차단·IAM 비활성화 같은 **인프라 액션 자체의 실행이 아니다** — 그 실행은 온콜·외부 운영 시스템이 한다. 액션 목록 자체는 모의 데이터이며, 안전 액션 2건은 자동 적용 '제안'일 뿐 실제 적용 기록이 없다 (루프 3에서 `auto-applied` 상태를 `proposed`로 바꿨다). |
| FinOps 미니 패널 | ❌ 모의 데이터. 비용 데이터 소스가 없다. `getFinOps` resolver를 호출하긴 하나 반환값은 모의 수치라 `source: 'demo'`로 표시한다. 실제 비용 연동은 조사 완료·미구현이다 (아래 로드맵 3번 참조 — AWS Cost Explorer에 SigV4 IAM 키 + Forge egress 선언 + 암호화 환경변수가 필요하고, Park AWS 로그인 차단으로 지금은 키를 만들 수 없다). |
| MTTR | ✅ 실측 집계 (루프 2). 같은 프로젝트의 최근 90일 해결 이슈를 Jira JQL로 검색해 생성→해결 시간의 **중앙값·평균**을 낸다 (`getMttr`). 해결 이슈가 없으면 "실측 없음"을 표시하고, 합성 수치(38→19분)는 지표로 표시하지 않는다. |
| 재발률 | ✅ 실측 집계 (루프 3). 같은 프로젝트·최근 90일, 현재 이슈와 키워드(라벨 우선, 없으면 제목 토큰)를 1개 이상 공유하는 과거 이슈 수 / 전체 이슈 수 × 100 (`getRecurrence`). 키워드 공유는 단어 겹침 기준이라 같은 유형의 근사치이며, 정의를 패널에 함께 표시한다. 합성 수치(재발 40% 감소)는 더 이상 표시하지 않는다. |
| Rovo 에이전트 / MCP (3개 action) | ✅ 모듈·action이 manifest에 있고 2026-12-10 `forge lint` 오류 0건으로 검증됐다. 실제 Rovo 대화 동작은 설치 후 확인이 필요하다. |

## 아키텍처

```
manifest.yml                  Forge 앱 정의 (모듈·권한·리소스)
src/resolvers/index.ts        @forge/resolver — 백엔드 진입점
  ├─ getIssueContext          실제 Jira API로 현재 이슈 읽기 (실패 시 모의 폴백)
  ├─ triageIssue              트라이어지 엔진 연동. useForgeLlm=true일 때만 Forge LLM 시도
  ├─ findSimilarIssues        JQL 검색 + 단어 겹침 유사도 (Teamwork Graph 아님)
  ├─ recommendAssignee        JQL 유사 이슈 기반 담당자 추천
  ├─ getFinOps                FinOps 요약 + 자가치유 액션 + Storage 결정 반환 (수치는 모의)
  ├─ recordSelfHealDecision   승인·거절 결정을 Forge Storage에 기록 + 승인 시 Jira 실행 요청 코멘트 작성 (write:jira-work)
  ├─ getMttr                  실측 MTTR — 최근 90일 해결 이슈의 생성→해결 시간 집계 (중앙값 기준)
  ├─ getRecurrence            실측 재발률 — 최근 90일, 키워드 공유 과거 이슈 수 / 전체 이슈 수 (루프 3)
  ├─ findSimilarIssuesViaGraph Teamwork Graph persisted 쿼리 실행 (queryKey 미등록 시 not-configured 반환, JQL로 폴백)
  └─ checkTeamworkGraph       Teamwork Graph echo 진단 (연결 가능 여부만)
src/resolvers/mttr.ts         실측 MTTR 집계 (순수 함수 + JQL, 테스트됨)
src/resolvers/recurrence.ts   실측 재발률 집계 (순수 함수 + JQL, 테스트됨, 루프 3)
src/resolvers/teamworkGraphQueries.ts Teamwork Graph persisted 쿼리 — Cypher 초안 + customQuery 빌더 + 실행기 (루프 3, queryKey 미등록)
src/resolvers/selfHealExecution.ts 자가치유 승인 시 Jira 실행 요청 코멘트 작성 (순수 함수 + 주입 클라이언트, 테스트됨)
src/resolvers/similarity.ts   토큰 겹침 유사도·JQL 이스케이프 (순수 함수, 테스트됨)
src/resolvers/teamworkGraph.ts Teamwork Graph 연동 상태·차단 사유 문서화
src/frontend/index.tsx        Forge React UI Kit 이슈 패널
src/frontend/mock.ts          합성 예시 데이터 (합성임을 명시)
src/triage/engine.ts          3경로(규칙/TF-IDF/템플릿 휴리스틱) 비교 엔진
src/triage/llm.ts             템플릿 휴리스틱 요약기 (실제 LLM 아님)
src/triage/forgeLlm.ts        Forge LLM(@forge/llm) 요약 — 명시 요청 시만, 실패 시 템플릿 폴백
```

데이터 흐름: Jira 이슈 패널 → `@forge/bridge`의 `invoke()` → resolver →
(Jira REST / 트라이어지 엔진 / JQL 검색 / Forge Storage) → 패널 렌더링.
Forge 런타임이 없는 로컬에서는 `invoke()`가 실패하므로 프론트엔드가 모의
데이터로 폴백해 렌더링한다.

### 트라이어지 엔진

`src/triage/engine.ts`가 구현됐고 `src/resolvers/index.ts`가 직접 import해
연동한다. 최종 심각도는 3경로 다수결이 원칙이고, 3경로가 모두 다를 때(split)만
가장 보수적인(높은) 심각도를 선택한다.

- `triageIssue(input)`: 동기, 기본 경로. 세 번째 경로는 템플릿 휴리스틱.
- `triageIssueAsync(input, { useForgeLlm: true })`: Forge LLM 실호출 시도,
  실패하면 템플릿으로 폴백하고 `llmFallbackNote`에 사유를 남긴다.

### 자가치유 안전 규칙

- 안전 액션(예: Pod 롤링 재시작, 캐시 무효화): 자동 적용 '제안'일 뿐이다.
  이 앱은 인프라 액션을 직접 실행하지 않으며, 패널에 "적용됨"으로 표시하지
  않는다 (루프 3 정직화 — 모의 액션 상태를 `auto-applied`에서 `proposed`로 변경).
  엔진의 `autoApplied` 플래그(remediation.ts)는 "승인 없이 적용해도 되는
  액션"이라는 계획상의 허용 여부이지, 실제로 적용됐다는 기록이 아니다.
- 파괴적 액션(예: PG 트래픽 차단, IAM 키 비활성화): **승인 대기**로 표시하고
  승인 없이는 실행하지 않는다. 승인·거절 결정은 Forge Storage에 기록된다.
  Rovo 에이전트 프롬프트에도 동일 규칙을 명시했다.

### 실제 연동 로드맵 (아직 안 된 것)

1. **Teamwork Graph 실연동 — 코드 준비 완료 (루프 3), 등록·승인은 Park 단계.**
   `src/resolvers/teamworkGraphQueries.ts`에 유사 이슈 Cypher 초안(담당자가
   같은 이슈 탐색, `atlassian_user_assigned_jira_work_item` 관계 역방향),
   `customQuery` GraphQL 빌더(operation 이름 `msppulse_similarIssues`),
   응답 파서, `findSimilarIssuesViaGraph` resolver를 준비했다. 남은 것:
   (a) Query Builder에서 Cypher 검증 — **현재 이슈 ARI를 만드는 방법부터
   확인해야 한다** (Jira 이슈 ARI는 숫자 id 형태라 이슈 키만으로 만들 수
   없다. `id`는 Jira REST 응답에서, siteId는 사이트 ARI에서 확인).
   (b) Query Builder에서 등록해 queryKey(UUID)를 받고
   `SIMILAR_ISSUES_QUERY_KEY`에 입력 (Park, 브라우저 — API 토큰으로는
   등록이 안 된다). (c) @forge/api 8.x 업그레이드 (`requestTeamworkGraph`,
   operation 이름 전달용). (d) 조직 관리자 스코프 승인 + 재배포·라이브
   확인. 등록 전에는 보너스를 주장하지 않는다.
2. **Forge LLM 라이브 확인** — Park이 과금·메이저 버전 재승인을 확인한 뒤
   재배포하고, 패널의 "Forge LLM으로 다시 분석" 버튼으로 직접 확인한다.
3. **FinOps 실제 비용 연동 — 조사 완료, 미구현.** AWS Cost Explorer
   `GetCostAndUsage`가 현실적인 소스다. 필요한 것: (a) Cost Explorer 활성화
   (최초 활성화에 최대 24시간), (b) `ce:GetCostAndUsage`만 가진 읽기 전용
   IAM 사용자 + 액세스 키, (c) Forge manifest에 Cost Explorer 엔드포인트
   egress 선언(`permissions.external.fetch.backend`) + SigV4 서명 호출,
   (d) 키를 `forge variables set --encrypt`로 암호화 환경변수에 저장
   (절대 코드·문서에 키를 적지 않는다), (e) 요청당 $0.01 과금이라 일 1회
   캐시가 권장된다. **지금 못 하는 이유:** Park AWS 루트 로그인이 막혀
   있어 읽기 전용 IAM 사용자를 만들 수 없다. 키가 준비되면 위 순서대로
   연동하고 모의 수치를 교체한다. 가짜 fetch 코드는 넣지 않았다.
4. **실측 MTTR — 완료 (루프 2, 2026-12-11).** `getMttr` resolver가 최근
   90일 해결 이슈를 집계해 중앙값·평균을 낸다.
5. **실측 재발률 — 완료 (루프 3, 2026-12-11).** `getRecurrence` resolver가
   최근 90일, 같은 프로젝트에서 현재 이슈와 키워드를 공유하는 과거 이슈
   수 / 전체 이슈 수를 집계한다. 키워드 공유는 단어 겹침 기준이라 같은
   유형의 근사치이며, 정의를 패널에 함께 표시한다.

## 모듈 목록

| 모듈 | 키 | 설명 |
| --- | --- | --- |
| `jira:issuePanel` | `msp-pulse-panel` | MSP Pulse 패널 (요약·심각도·3경로 비교·유사 이슈·자가치유·FinOps) |
| `jira:issueAction` | `msp-pulse-triage-action` | 이슈에서 트라이어지 실행 |
| `rovo:agent` | `msp-pulse-agent` | 트라이어지/담당자 추천/자가치유 승인 대화 에이전트 |
| `rovo:mcp` | `msp-pulse-mcp` | MCP 도구 노출: `triageIssue`, `findSimilarIssues`, `recommendAssignee` |
| `llm` | `msp-pulse-llm` | Forge LLM (Claude) — 명시 요청 시만 호출, 개발자 과금 |

- **카테고리:** Apps for Software Teams
- **노리는 보너스:** Best MCP (위 `rovo:mcp` 모듈). Teamwork Graph 보너스는
  미연동이라 노리지 않는다. 한 제출은 그랑프리 1개 + 보너스 1개만 수상 가능.
- **권한:** `read:jira-work`, `write:jira-work` (루프 2, 자가치유 승인 시
  실행 요청 코멘트 작성용 — 관리자 재승인 필요), `read:jira-user`, `storage:app`,
  `read:graph:issue:jira`, `read:graph:user:atlassian` (Graph 스코프는
  조직 관리자 승인 후 유효)

## 로컬 검증 방법

```bash
npm run typecheck   # tsc --noEmit, 오류 0건이어야 함
npm test            # 46/46 통과여야 함
```

### 검증 완료 (2026-12-11, 루프 3 수정 후)

- `npm test`: **통과 46 / 실패 0** (기존 33개 + 루프 3 신규 13개:
  재발률 집계·키워드 판정·JQL·fetchRecurrenceStats 성공/실패/빈 결과,
  Cypher 초안·GraphQL 빌더·customQuery 파서·실행기 not-configured/성공/실패,
  모의 안전 액션에 `auto-applied` 없음).
- `npm run typecheck`: **오류 0건**.
- Forge CLI: 로컬 설치 버전 **13.5.0** (`forge --version`).
- `forge lint`는 이 환경에서 non-TTY 애널리틱스 프롬프트에 막혀 재확인
  불가 (평가 보고서 참조). 배포 시 `scripts/deploy.sh`가
  `forge settings set usage-analytics false`가 적용된 설정으로 실행한다.

## 배포

배포 절차는 [DEPLOY.md](DEPLOY.md) 참조. 요약: `bash scripts/deploy.sh`
(배포용 tsconfig/import 전환 → `forge lint` → `forge deploy` → 로컬 복원).
**주의: Forge API 토큰은 2026-12-17 만료 예정.** 만료 전에 재배포하거나
토큰을 재발급해야 한다. 토큰 값은 어떤 파일·보고서에도 적지 않는다.

## 제출 전 체크리스트

- [x] Atlassian 계정 생성 (Google 계정으로 가입, 2026-12-10 Park 확인)
- [x] Atlassian Cloud 사이트 준비: **jisngprk.atlassian.net**
- [x] `forge deploy` 2.1.0 + 설치 완료 (2026-12-10, 설치 ID 위 참조)
- [x] `npm test` 46/46, `npm run typecheck` 오류 0건 (2026-12-11, 루프 3)
- [x] "LLM" mock 라벨 정정 — 템플릿 휴리스틱으로 표시 (2026-12-11)
- [x] Teamwork Graph 스텁 삭제 — JQL 유사 이슈 + 진단 resolver로 교체 (2026-12-11)
- [x] 자가치유·FinOps resolver 연동 + 승인 Forge Storage 기록 (2026-12-11)
- [x] 합성 수치(MTTR·재발률) 합성 명시 (2026-12-11)
- [x] 실측 MTTR 집계 + 자가치유 승인 시 Jira 실행 요청 코멘트 (루프 2, 2026-12-11, 테스트 33/33)
- [x] 안전 액션 "자동 적용됨" 표시 정직화 — 모의 액션을 `proposed`로 변경, 패널·README·Devpost 대본에 "실제 적용 기록 없음" 명시 (루프 3, 2026-12-11)
- [x] 실측 재발률 집계 (`getRecurrence`, 키워드 공유 기준, 합성 "재발 40% 감소" 표시 중단) (루프 3, 2026-12-11, 테스트 46/46)
- [x] Teamwork Graph persisted 쿼리 등록·실행 코드 준비 (Cypher 초안 + customQuery 빌더 + `findSimilarIssuesViaGraph` resolver; queryKey 등록은 Park 단계) (루프 3, 2026-12-11)
- [ ] Jira MPT-1 패널 실측 확인 (브라우저, Park 직접 단계) — MTTR·재발률 섹션·실행 코멘트 포함
- [ ] Forge LLM / Graph 스코프 + write:jira-work 재배포 — Park 과금·재승인 확인 후, 토큰 만료(12-17) 전
- [ ] 공개 GitHub repo 푸시 — remote는 `https://github.com/jisngprk/msp-pulse`로
      설정됨. Park이 GitHub에서 repo 생성 + 푸시 인증(PAT 또는 gh CLI) 제공 후 푸시.
- [ ] 3분 데모 영상 (공개 YouTube) — 대본은 devpost-submission-prep.md 참조
- [ ] Devpost 제출 (마감 2026-12-23 05:00 KST) — Park 직접 단계

## 파일 목록

- `package.json` — Node 24, TypeScript, `@forge/api` / `@forge/bridge` /
  `@forge/react` / `@forge/resolver`, `@forge/llm`, `@forge/cli`는 devDependency
- `manifest.yml` — 앱 정의 (실제 app id, llm 모듈 + Graph 스코프 포함)
- `tsconfig.json` — strict 타입체크 설정 (로컬용 NodeNext/noEmit)
- `scripts/deploy.sh` — 배포 절차 스크립트 (tsconfig 전환·배포·복원)
- `src/resolvers/index.ts` — resolver 10개 + JQL 유사 이슈 + Storage 결정 기록 + MTTR + 재발률 + 실행 코멘트 + Graph persisted 쿼리 실행
- `src/resolvers/mttr.ts` — 실측 MTTR 집계 (순수 함수)
- `src/resolvers/recurrence.ts` — 실측 재발률 집계 (순수 함수, 루프 3)
- `src/resolvers/teamworkGraphQueries.ts` — Teamwork Graph persisted 쿼리 (Cypher 초안 + customQuery 빌더 + 실행기, 루프 3)
- `src/resolvers/selfHealExecution.ts` — 자가치유 실행 요청 코멘트 (순수 함수 + 주입 클라이언트)
- `src/resolvers/similarity.ts` — 토큰 겹침 유사도·JQL 이스케이프
- `src/resolvers/teamworkGraph.ts` — Teamwork Graph 진단·차단 사유
- `src/frontend/index.tsx` — 이슈 패널 UI
- `src/frontend/mock.ts` — 합성 예시 데이터 (합성 명시)
- `src/triage/engine.ts` — 3경로 비교 엔진 (+ Forge LLM 비동기 경로)
- `src/triage/forgeLlm.ts` — Forge LLM 요약 (명시 요청 시만)
- `PHASE2-EVAL.md` — 독립 평가 지적별 수정 기록 (이 파일의 근거)
- `EVALUATION.md` — 독립 평가 보고서 원본 (2026-12-11)
