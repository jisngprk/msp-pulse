# Codegeist 2026 — Devpost 제출 준비 (MSP Pulse for Jira)

작성일: 2026-12-10 KST, 갱신 2026-12-11 KST (Phase 2 평가 수정 반영).
상태: **제출 안 함. 데모 영상·Devpost 제출 안 함.**
공식: https://codegeist2026.devpost.com/
마감: **2026-12-22 12:00 PT = 2026-12-23 05:00 KST**. 목표 제출: 2026-12-22 04:00 KST 이전.
심사: 2027-01-05 ~ 2027-02-03, 발표 2027-02-15경.

## 1. 앱 현황

- 앱: MSP Pulse (Forge)
- 앱 ID: `ari:cloud:ecosystem::app/5824487c-9761-4d87-92a3-4661c5b33f41`
- 배포: development 환경 **버전 2.1.0** (2026-12-10 재배포 완료)
- 설치: jisngprk.atlassian.net Jira, 설치 ID `2f7c5139-9405-48a3-a6dc-d7c0d030e785`, 상태 Up-to-date
- 테스트: `npm test` 46/46, `npm run typecheck` 오류 0건 (2026-12-11 루프 3 수정 후)
- 연동: Jira(issuePanel/issueAction) + Rovo agent + Rovo MCP(3개 action) + JQL 유사 이슈(실제 Jira 검색) + 자가치유 승인 Forge Storage 기록 + Forge LLM(명시 요청 시만, 라이브 미검증)
- 연동 안 됨: Teamwork Graph(진단 resolver만), FinOps 실제 비용(모의 수치)
- UX 루프: 30점 만점 24/30 PASS (라운드 6 눈 검수 포함) — 단, 자가 채점이라 실측 렌더링 확인이 아니다.
- 공개 repo: `https://github.com/jisngprk/msp-pulse`로 remote 설정됨. **아직 푸시 안 함** — Park이 GitHub에서 repo 생성 + 푸시 인증 제공 후 푸시.

## 2. 제출에 필요한 것 (체크리스트)

- [x] Forge 앱 배포·설치 완료 (2.1.0)
- [ ] Jira MPT-1 패널 실측 확인 — 현재 이슈(VPN 장애) 트라이어지 + 심각도/다음 행동 일치 (브라우저 확인 필요, Park 직접 단계)
- [ ] 재배포 (2.1.0 → Phase 2 수정분) — **Forge API 토큰 2026-12-17 만료 전**에 해야 한다. 재배포에는 `llm` 모듈 추가로 인한 메이저 버전 업그레이드 + Graph 스코프 조직 관리자 재승인이 딸려 온다. Park이 과금(Forge LLM)·재승인을 확인해야 한다.
- [ ] 심사관용 설치 링크 — Devpost 제출 양식에 넣을 설치 링크. Forge 앱의 설치 링크는 Devpost 제출 시 `forge install` 링크 또는 Marketplace/설치 URL을 확인해 기입할 것. 설치 링크가 막히면 기술 점수가 바로 깎이므로, 제출 전 별도 계정/사이트에서 설치가 되는지 확인하는 것이 안전하다.
- [ ] 5분 미만 공개 YouTube 데모 영상 — 아래 3항 대본 기준, 3분 내외 목표 (Park 촬영)
- [ ] 카테고리 지정: **Software Teams** (1등 $15,000)
- [ ] 보너스 지정: **MCP 보너스 $1,500** (rovo:mcp 모듈) — 한 제출은 메인 1개 + 보너스 1개만 수상 가능하므로 MCP 1개만 지정한다. **Teamwork Graph 보너스는 노리지 않는다** (미연동이라 체크하면 허위 기재가 된다). Rovo Agent 보너스도 같은 이유로 MCP에 밀린다.
- [ ] 설명(Description) — 아래 4항 초안 (영문)
- [ ] 소스 코드 링크 — GitHub 공개 레포 `https://github.com/jisngprk/msp-pulse` (푸시 후)

## 3. 데모 영상 계획 (3분 내외, 공개 YouTube)

구성 (총 ~2:45):
1. (0:00–0:20) 문제: MSP 온콜이 새벽에 같은 결제 장애를 반복해서 받고, SLA를 놓친다.
2. (0:20–1:00) Jira MPT-1 이슈를 열고 MSP Pulse 패널: 현재 이슈(VPN 장애) 트라이어지, 3경로(규칙/TF-IDF/템플릿 휴리스틱) 비교, 심각도·SLA·담당자 추천. **세 번째 경로는 템플릿 휴리스틱이라고 화면 문구 그대로 보여줄 것. "LLM"이라고 말하지 말 것.**
3. (1:00–1:50) 유사 이슈(JQL 검색 결과), 자가치유: 안전 액션 2건은 자동 적용 '제안'일 뿐 실제로 실행되지 않았다고 화면 문구 그대로 보여줄 것, 파괴적 액션 2건 승인 대기 — 승인 없이는 실행 안 함. 승인 결정을 누르면 Forge Storage 기록 + Jira 코멘트로 실행 요청이 남는다는 점을 보여줄 것. **Teamwork Graph라고 말하지 말 것.**
4. (1:50–2:30) FinOps 미니 패널: **모의 비용이라고 화면 문구 그대로 보여줄 것.** MTTR·재발률은 실측 집계(최근 90일 Jira 데이터)이며, 합성 수치(38→19분, 재발 40% 감소)는 더 이상 표시하지 않는다. 실측 장면은 라이브 확인 후에만 넣을 것.
5. (2:30–2:45) "Forge LLM으로 다시 분석" 버튼으로 실제 LLM 분석을 실행하는 장면 + Rovo 에이전트/MCP로 같은 트라이어지를 대화로 실행하는 장면 + 마무리. (Forge LLM 장면은 재배포·라이브 확인이 된 뒤에만 넣을 것. 안 되면 빼고 템플릿 경로만 보여줄 것.)

촬영 시 주의: 패널이 모의 데이터임을 숨기지 말고, 현재 이슈 트라이어지와 모의 예시(유사 이슈 폴백/FinOps)를 구분해서 보여줄 것. 심사관이 직접 설치·테스트하므로 설치 링크와 실제 동작이 일치해야 한다.

## 4. 설명 초안 (Devpost Description, 영문)

MSP Pulse is a Forge app that triages MSP incidents in a single Jira issue panel. Three paths — rules, TF-IDF, and a deterministic template heuristic — compare severity, category, and assignee; majority wins, and only a full split falls back to the most conservative severity. Disagreement is shown, not hidden.

Similar issues are found by searching real Jira data (JQL + token-overlap ranking), and the recommended assignee comes from whoever resolved the most similar past issue. Safe self-healing actions are proposals only — the app executes nothing itself; destructive ones wait for approval, and every approval or rejection is recorded in Forge storage, with an approval also logged as a Jira comment requesting execution. MTTR and recurrence are measured from real Jira data (last 90 days). A FinOps mini-panel shows cost anomalies (demo figures — no live billing source is connected yet).

The same triage runs through a Rovo agent and MCP actions. An opt-in Forge LLM (Atlassian-hosted Claude) analysis is available from a button in the panel; the default third path is the template heuristic, not an LLM. Teamwork Graph is not integrated in this submission.

## 5. 남은 리스크

- Teamwork Graph는 미연동이다. 보너스를 주장하지 않는다. 등록·실행 코드는 루프 3에서 준비됐다(유사 이슈 Cypher 초안 + customQuery 빌더 + `findSimilarIssuesViaGraph` resolver, `src/resolvers/teamworkGraphQueries.ts`) — 남은 것은 Park의 Query Builder 등록(queryKey 발급) + @forge/api 8.x 업그레이드 + 조직 관리자 승인이다. 연동 로드맵은 README 참조.
- FinOps 수치는 모의 데이터다. 실제 비용 소스가 없다.
- MTTR 38→19분, 재발 40% 감소는 합성 예시였고, 루프 3부터 패널에 표시하지 않는다. MTTR·재발률은 최근 90일 Jira 실데이터로 집계한다 (라이브 미검증).
- Forge LLM은 라이브 미검증이다. 재배포 후 패널에서 직접 확인해야 하고, 사용량이 개발자에게 과금된다.
- UI Kit 1 모듈(msp-pulse-triage-action) deprecated 경고가 있다. 기능에는 영향 없으나, 여유 있으면 UI Kit 2로 이전 검토.
- `app.rovo` 필드가 2027-01-05부터 필수화 예고가 있다. 심사 기간(2027-01-05~)과 겹치므로 제출 전 manifest에 `app.rovo` 추가가 가능한지 확인하는 것이 안전하다. (이전 시도에서 스키마가 거부한 기록이 있음 — test_log 참조.)
- Forge API 토큰 만료일 2026-12-17. 토큰 값은 어떤 파일·보고서에도 적지 않는다. 만료 전에 재배포·재발급을 마쳐야 한다.

## 6. Park 직접 단계 (마감 순)

| 기한 | 단계 | 비고 |
| --- | --- | --- |
| 2026-12-17 전 | Forge API 토큰 만료 전 재배포 (또는 토큰 재발급) | `llm` 모듈·Graph 스코프 추가로 메이저 버전 업그레이드 + 조직 관리자 재승인 발생. Forge LLM 과금 확인 필요. |
| 2026-12-17 전 | GitHub repo 생성 + 푸시 인증 제공 | repo명 `msp-pulse`, 계정 `jisngprk`. 생성 후 에이전트가 푸시. 인증은 PAT(권한: repo) 또는 `gh auth login` 중 Park이 편한 방식. |
| 2026-12-20 전 | Jira MPT-1 패널 실측 확인 (브라우저) | 패널이 뜨는지, 현재 이슈 트라이어지·심각도·다음 행동이 일치하는지 스크린샷. |
| 2026-12-21 전 | 3분 데모 영상 촬영·YouTube 공개 | 3항 대본 기준. Forge LLM 장면은 라이브 확인 후에만. |
| 2026-12-22 04:00 KST 전 | Devpost 제출 | 카테고리 Software Teams, 보너스 MCP 1개, 설명 4항, repo 링크, 영상 링크, 설치 링크. |
| (선택) | Teamwork Graph persisted Cypher 쿼리 등록 | Query Builder에서 직접 등록. 마감 전 완료가 어려우면 다음 버전으로 미룬다 — 보너스 포기 상태 유지. |
