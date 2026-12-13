import Resolver from '@forge/resolver';
import api, { route, storage } from '@forge/api';
import { DEFAULT_ISSUE, MOCK_DECISIONS, MOCK_FINOPS, MOCK_INCIDENTS, MOCK_SELF_HEAL_ACTIONS, MOCK_SIMILAR_ISSUES, type MockJiraIssue, type SimilarIssue } from '../frontend/mock.ts';
import { triageIssue as engineTriageIssue, triageIssueAsync, TRIAGE_RULE_STATEMENT, type RemediationStep, type TriageInput as EngineInput } from '../triage/engine.ts';
import { mapJiraIssueToMock, type JiraIssueJson } from './jiraIssue.ts';
import { escapeJqlText, pickSearchKeywords, tokenOverlapSimilarity } from './similarity.ts';
import { checkTeamworkGraph } from './teamworkGraph.ts';
import { fetchMttrStats, type ResolvedIssueTime } from './mttr.ts';
import { fetchRecurrenceStats, type RecurrenceCandidate } from './recurrence.ts';
import { executePersistedSimilarIssues, SIMILAR_ISSUES_QUERY_KEY } from './teamworkGraphQueries.ts';
import { executeApprovedAction, type SelfHealExecution } from './selfHealExecution.ts';

// ---------------------------------------------------------------------------
// 트라이어지 엔진 연동 (2026-12-10 통합 완료)
// ---------------------------------------------------------------------------
// src/triage/engine.ts의 triageIssue를 직접 import한다. 엔진 입력은
// {id, summary, service, alarmName, errorRatePct, affectedUsers} 형태이므로,
// Jira 이슈 입력(issueKey/summary/description/labels/service)은 아래
// adaptToEngineInput() 어댑터로 변환한다. 지표가 설명문에 없으면 0으로
// 두고 규칙·TF-IDF·템플릿 휴리스틱 3경로가 텍스트만으로 판단한다.
// 엔진이 예외를 던지면 최소 폴백(triageIssueFallback)을 반환한다.

export interface TriagePathResult {
  path: 'rule' | 'tfidf' | 'heuristic' | 'llm';
  severity: 'P1' | 'P2' | 'P3' | 'P4';
  confidence: number;
  agrees: boolean;
}

export interface TriageResult {
  severity: 'P1' | 'P2' | 'P3' | 'P4';
  confidence: number;
  category: string;
  rationale: string;
  recommendedAssignee?: string;
  paths: TriagePathResult[];
  slaMinutes?: number;
  runbook?: string;
  agreement?: 'unanimous' | 'majority' | 'split';
  /** 최종 심각도 규칙(단일 기준, 엔진의 TRIAGE_RULE_STATEMENT와 동일). */
  ruleStatement: string;
  /** 카테고리별 자가치유 단계. 다음 행동 박스가 여기서 첫 승인 필요 단계를 고른다. */
  remediation: RemediationStep[];
  /** 세 번째 경로의 실제 출처. 'template'이면 템플릿 휴리스틱이다. */
  llmSource?: 'template' | 'forge-llm';
  /** Forge LLM을 요청했으나 폴백했을 때만 채운다. */
  llmFallbackNote?: string;
}

export interface TriageInput {
  issueKey: string;
  summary: string;
  description?: string;
  labels?: string[];
  service?: string;
}

/**
 * Jira 이슈 입력을 엔진 입력으로 변환한다. 설명문에서 에러율(%)과
 * 영향 사용자 수를 정규식으로 추출한다 (예: "18.4%", "12400명", "12,400 users").
 * 없으면 0으로 두고 3경로가 텍스트만으로 판단한다.
 */
function adaptToEngineInput(input: TriageInput): EngineInput {
  const text = `${input.summary} ${input.description ?? ''} ${input.labels?.join(' ') ?? ''}`;
  const errMatch = text.match(/(\d+(?:\.\d+)?)\s*%/);
  const usersMatch = text.match(/([\d,]+)\s*(?:명|users?|사용자)/i);
  const alarmMatch = text.match(/(HighErrorRate|LatencyP95High|CPUUtilizationHigh|DiskSpaceLow|SlowQuery|CostAnomaly|GuardDutyFinding)/);
  return {
    id: input.issueKey,
    summary: input.summary,
    service: input.service ?? 'unknown-service',
    alarmName: alarmMatch?.[1] ?? 'UnknownAlarm',
    errorRatePct: errMatch ? parseFloat(errMatch[1]) : 0,
    affectedUsers: usersMatch ? parseInt(usersMatch[1].replace(/,/g, ''), 10) : 0,
    description: input.description,
  };
}

function adaptFromEngine(
  input: TriageInput,
  engine: ReturnType<typeof engineTriageIssue>,
): TriageResult {
  const confidence = engine.paths.reduce((s, p) => s + p.confidence, 0) / engine.paths.length;
  return {
    severity: engine.severity,
    confidence: Math.round(confidence * 100) / 100,
    category: engine.category,
    rationale: engine.finalReasoning,
    recommendedAssignee: engine.category === 'security' ? 'security-bot' : 'mina.cho',
    paths: engine.paths.map((p) => ({
      path: p.path,
      severity: p.severity,
      confidence: p.confidence,
      agrees: p.severity === engine.severity,
    })),
    slaMinutes: engine.slaMinutes,
    runbook: engine.runbook,
    agreement: engine.agreement,
    ruleStatement: engine.ruleStatement,
    remediation: engine.remediation,
  };
}

/**
 * 엔진 예외 시 최소 폴백. 정상 경로는 엔진이며, 이 함수는 예외 시에만 쓴다.
 * 심각도 키워드만으로 판단하므로 신뢰도를 낮게 둔다. 3경로를 억지로 다르게
 * 만들지 않는다 — 폴백 심각도를 3경로 모두에 동일하게 넣어, 폴백이
 * split/다수결을 꾸며내지 않게 한다.
 */
function triageIssueFallback(input: TriageInput): TriageResult {
  const text = `${input.summary} ${input.description ?? ''} ${input.labels?.join(' ') ?? ''}`.toLowerCase();
  const isSecurity = text.includes('보안') || text.includes('유출') || text.includes('iam');
  const isPayments = text.includes('결제') || text.includes('payments');
  const severity: TriageResult['severity'] = isSecurity || isPayments ? 'P1' : 'P3';
  const category = isSecurity ? 'security' : isPayments ? 'payments' : 'general';
  return {
    severity,
    confidence: 0.55,
    category,
    rationale: '폴백(규칙 기반 최소 결과): 트라이어지 엔진이 예외를 던져 키워드만으로 판단했다. 3경로 비교가 아니라 단일 판단이다.',
    recommendedAssignee: category === 'security' ? 'security-bot' : 'mina.cho',
    paths: [
      { path: 'rule', severity, confidence: 0.55, agrees: true },
      { path: 'tfidf', severity, confidence: 0.55, agrees: true },
      { path: 'heuristic', severity, confidence: 0.55, agrees: true },
    ],
    agreement: 'unanimous',
    ruleStatement: TRIAGE_RULE_STATEMENT,
    remediation: [],
  };
}

// ---------------------------------------------------------------------------
// Teamwork Graph — 스텁을 삭제했다. 자세한 것은 teamworkGraph.ts 참조.
// 유사 이슈는 아래 JQL 검색(실제 Jira 데이터)으로 찾고, Graph 연결은
// checkTeamworkGraph 진단 resolver로만 확인한다. Graph 보너스는
// 주장하지 않는다.
// ---------------------------------------------------------------------------

/** Forge Storage에 남긴 자가치유 승인·거절 결정의 키. */
const decisionKey = (issueKey: string): string => `msp-pulse:decisions:${issueKey}`;

export interface SelfHealDecision {
  issueKey: string;
  actionId: string;
  decision: 'act' | 'decline';
  decidedBy: string;
  decidedAt: string;
  source: 'forge-storage';
}

async function readDecisions(issueKey: string): Promise<SelfHealDecision[]> {
  try {
    const stored = (await storage.get(decisionKey(issueKey))) as SelfHealDecision[] | undefined;
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

/**
 * 실제 Jira에서 유사 이슈를 찾는다. JQL text 검색으로 후보를 가져온 뒤
 * 토큰 겹침 유사도로 순위를 매긴다. Jira에 닿지 않으면 null을 반환하고
 * 호출한 쪽이 모의 데이터로 폴백한다 (출처를 함께 반환한다).
 */
async function searchSimilarIssuesViaJql(
  current: MockJiraIssue,
): Promise<{ similar: SimilarIssue[]; source: 'jira-jql' } | null> {
  const projectKey = current.key.split('-')[0];
  const keywords = pickSearchKeywords(current.summary, current.labels);
  if (!projectKey || keywords.length === 0) return null;
  const textClause = keywords.map((k) => `text ~ "${escapeJqlText(k)}"`).join(' OR ');
  const jql = `project = "${escapeJqlText(projectKey)}" AND key != "${escapeJqlText(current.key)}" AND (${textClause}) ORDER BY updated DESC`;
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jql,
        maxResults: 10,
        fields: ['summary', 'status', 'assignee'],
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      issues?: Array<{
        key: string;
        fields?: { summary?: string; status?: { name?: string }; assignee?: { displayName?: string } };
      }>;
    };
    const issues = json.issues ?? [];
    const scored = issues
      .map((issue) => ({
        key: issue.key,
        summary: issue.fields?.summary ?? '(제목 없음)',
        similarity: tokenOverlapSimilarity(current.summary, issue.fields?.summary ?? ''),
        resolution: `현재 상태: ${issue.fields?.status?.name ?? '알 수 없음'} — 해결 내용은 이슈를 열어 확인하세요.`,
        assignee: issue.fields?.assignee?.displayName ?? '미지정',
      }))
      .filter((s) => s.similarity > 0)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, 3);
    return { similar: scored, source: 'jira-jql' };
  } catch {
    return null;
  }
}

const resolver = new Resolver();

/**
 * 현재 Jira 이슈를 Jira REST API로 실제로 읽는다.
 * 키 형식이 아니면(null 반환) 모의 데이터로 폴백한다.
 */
async function fetchJiraIssue(issueKey: string): Promise<MockJiraIssue | null> {
  if (!/^[A-Za-z0-9]+-[0-9]+$/.test(issueKey)) return null;
  try {
    const res = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}?fields=summary,description,status,assignee,reporter,labels,project,issuetype,created`,
    );
    if (!res.ok) return null;
    const json = (await res.json()) as JiraIssueJson;
    if (!json || json.key !== issueKey) return null;
    return mapJiraIssueToMock(json);
  } catch {
    return null;
  }
}

export interface IssueContextResult {
  issue: MockJiraIssue;
  /** false면 실제 Jira에서 읽은 현재 이슈, true면 모의 데이터(예시). */
  isMock: boolean;
  source: 'jira' | 'mock' | 'mock-fallback';
  issueKey?: string;
  /** 모의 데이터를 보여줄 때만 채운다. 왜 현재 이슈가 아닌지 밝힌다. */
  warning?: string;
}

resolver.define('getIssueContext', async (req) => {
  // 현재 이슈 키는 resolver context(extension.issue.key)가 가장 정확하다.
  // 프론트가 view.getContext()로 읽어 payload로 넘긴 키를 그다음으로 쓴다.
  const contextKey =
    (req as unknown as { context?: { extension?: { issue?: { key?: string } }; issue?: { key?: string } } })
      .context?.extension?.issue?.key ??
    (req as unknown as { context?: { extension?: { issue?: { key?: string } }; issue?: { key?: string } } })
      .context?.issue?.key;
  const payload = req.payload as { issueKey?: string } | undefined;
  const requestedKey = payload?.issueKey ?? contextKey;

  if (requestedKey) {
    const live = await fetchJiraIssue(requestedKey);
    if (live) {
      return { issue: live, isMock: false, source: 'jira', issueKey: requestedKey } satisfies IssueContextResult;
    }
    const mockMatch = MOCK_INCIDENTS.find((i) => i.key === requestedKey);
    if (mockMatch) {
      return {
        issue: mockMatch,
        isMock: true,
        source: 'mock',
        issueKey: requestedKey,
        warning: `현재 이슈 ${requestedKey}를 Jira에서 불러오지 못했습니다. 모의 이슈 ${mockMatch.key}를 예시로 표시합니다.`,
      } satisfies IssueContextResult;
    }
    return {
      issue: DEFAULT_ISSUE,
      isMock: true,
      source: 'mock-fallback',
      issueKey: requestedKey,
      warning: `현재 이슈 ${requestedKey}를 Jira에서 불러오지 못했습니다. 아래 ${DEFAULT_ISSUE.key} 결제 장애는 모의 예시이며, 현재 이슈를 트라이어지한 것이 아닙니다.`,
    } satisfies IssueContextResult;
  }
  return {
    issue: DEFAULT_ISSUE,
    isMock: true,
    source: 'mock',
    warning: '현재 이슈 키를 알 수 없어 모의 이슈 MSP-101을 예시로 표시합니다. 현재 이슈를 트라이어지한 것이 아닙니다.',
  } satisfies IssueContextResult;
});

resolver.define('triageIssue', async (req) => {
  const input = req.payload as TriageInput & { useForgeLlm?: boolean };
  try {
    if (input.useForgeLlm) {
      // Forge LLM 명시적 요청 (개발자 과금 발생). 실패하면 템플릿으로 폴백한다.
      const asyncResult = await triageIssueAsync(adaptToEngineInput(input), { useForgeLlm: true });
      return {
        ...adaptFromEngine(input, asyncResult),
        llmSource: asyncResult.llmSource,
        llmFallbackNote: asyncResult.llmFallbackNote,
      } satisfies TriageResult;
    }
    const engineResult = engineTriageIssue(adaptToEngineInput(input));
    return { ...adaptFromEngine(input, engineResult), llmSource: 'template' } satisfies TriageResult;
  } catch {
    return triageIssueFallback(input);
  }
});

resolver.define('findSimilarIssues', async (req) => {
  const { issueKey } = req.payload as { issueKey: string };
  const current = await fetchJiraIssue(issueKey);
  if (current) {
    const live = await searchSimilarIssuesViaJql(current);
    if (live) {
      // 과거 결정은 Jira에 별도 기록이 없어 빈 목록을 반환한다.
      // 모의 DEC-009/012(합성 수치)는 실제 이슈에 붙이지 않는다.
      return { issueKey, similar: live.similar, decisions: [], source: 'jira-jql' };
    }
  }
  return { issueKey, similar: MOCK_SIMILAR_ISSUES, decisions: MOCK_DECISIONS, source: 'mock-fallback' };
});

resolver.define('recommendAssignee', async (req) => {
  const { issueKey } = req.payload as { issueKey: string };
  const current = await fetchJiraIssue(issueKey);
  if (current) {
    const live = await searchSimilarIssuesViaJql(current);
    if (live && live.similar.length > 0) {
      const top = live.similar[0];
      return {
        issueKey,
        recommended: top.assignee,
        reason: `Jira에서 찾은 가장 유사한 과거 이슈 ${top.key}(단어 겹침 유사도 ${Math.round(top.similarity * 100)}%)를 해결한 담당자`,
        alternatives: live.similar.slice(1, 3).map((s) => s.assignee),
        source: 'jira-jql',
      };
    }
  }
  const top = MOCK_SIMILAR_ISSUES[0];
  return {
    issueKey,
    recommended: top?.assignee ?? 'oncall-msp',
    reason: top
      ? `가장 유사한 과거 이슈 ${top.key}(유사도 ${top.similarity})를 해결한 담당자 — 모의 데이터 기준`
      : '유사 이슈가 없어 온콜 담당자를 추천',
    alternatives: MOCK_SIMILAR_ISSUES.slice(1, 3).map((s) => s.assignee),
    source: 'mock-fallback',
  };
});

resolver.define('getFinOps', async (req) => {
  const issueKey = (req.payload as { issueKey?: string } | undefined)?.issueKey;
  const decisions = issueKey ? await readDecisions(issueKey) : [];
  // FinOps(비용) 데이터 소스가 없다. 비용 수치는 모의 데이터이며,
  // source: 'demo'로 명시한다. 실제 비용 연동 로드맵은 README 참조.
  return { finOps: MOCK_FINOPS, selfHealActions: MOCK_SELF_HEAL_ACTIONS, source: 'demo', decisions };
});

/**
 * 자가치유 승인·거절 결정을 Forge Storage에 기록한다.
 * 루프 2: 승인('act') 결정에는 Storage 기록에 더해 Jira에 실제로
 * 실행 요청 코멘트를 작성한다 (selfHealExecution.ts 참조). 인프라 액션
 * 자체의 실행이 아니라, Jira 안의 감사 가능한 실행 요청 기록이다.
 * 코멘트 작성에는 write:jira-work 스코프가 필요하고, 실패해도 승인
 * 기록은 유지된다 (실행 결과는 execution에 담아 반환한다).
 */
resolver.define('recordSelfHealDecision', async (req) => {
  const payload = req.payload as {
    issueKey: string;
    actionId: string;
    decision: 'act' | 'decline';
    decidedBy?: string;
  };
  const record: SelfHealDecision = {
    issueKey: payload.issueKey,
    actionId: payload.actionId,
    decision: payload.decision,
    decidedBy: payload.decidedBy ?? 'oncall-msp',
    decidedAt: new Date().toISOString(),
    source: 'forge-storage',
  };
  try {
    const existing = await readDecisions(payload.issueKey);
    const next = [...existing.filter((d) => d.actionId !== payload.actionId), record];
    await storage.set(decisionKey(payload.issueKey), next);
    // 승인일 때만 Jira에 실행 요청 코멘트를 남긴다. 거절에는 Jira 쓰기를 하지 않는다.
    let execution: SelfHealExecution | undefined;
    if (payload.decision === 'act') {
      const actionTitle =
        MOCK_SELF_HEAL_ACTIONS.find((a) => a.id === payload.actionId)?.title ?? payload.actionId;
      execution = await executeApprovedAction(
        {
          postComment: async (issueKey, adfBody) => {
            const res = await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ body: adfBody }),
            });
            if (!res.ok) throw new Error(`Jira 코멘트 작성 HTTP ${res.status}`);
            const json = (await res.json()) as { id?: string | number };
            return { id: json.id };
          },
        },
        {
          issueKey: payload.issueKey,
          actionId: payload.actionId,
          actionTitle,
          decidedBy: record.decidedBy,
          decidedAt: record.decidedAt,
        },
      );
    }
    return { record, stored: true, execution };
  } catch {
    return { record, stored: false };
  }
});

/**
 * 실측 MTTR — 현재 이슈와 같은 프로젝트에서 최근 90일간 해결된 이슈의
 * 생성→해결 시간을 집계한다 (mttr.ts). 합성 수치(38→19분)를 대체한다.
 * Jira에 닿지 않거나 해결 이슈가 없으면 stats null + 사유를 반환한다.
 */
resolver.define('getMttr', async (req) => {
  const { issueKey } = (req.payload as { issueKey?: string } | undefined) ?? {};
  const projectKey = issueKey?.split('-')[0] ?? '';
  return fetchMttrStats(
    async (jql: string): Promise<ResolvedIssueTime[]> => {
      const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jql,
          maxResults: 50,
          fields: ['created', 'resolutiondate'],
        }),
      });
      if (!res.ok) throw new Error(`Jira MTTR 검색 HTTP ${res.status}`);
      const json = (await res.json()) as {
        issues?: Array<{ key: string; fields?: { created?: string; resolutiondate?: string | null } }>;
      };
      return (json.issues ?? []).map((issue) => ({
        key: issue.key,
        created: issue.fields?.created ?? '',
        resolutiondate: issue.fields?.resolutiondate ?? null,
      }));
    },
    projectKey,
  );
});

/** Teamwork Graph 연결 진단 (echo 쿼리만, 데이터 읽기 없음). */
resolver.define('checkTeamworkGraph', async () => checkTeamworkGraph());

/**
 * 실측 재발률 — 현재 이슈와 키워드를 공유하는 과거 이슈 수 / 같은
 * 프로젝트·최근 90일 전체 이슈 수 (recurrence.ts). 합성 수치("재발
 * 40% 감소")를 대체한다. Jira에 닿지 않거나 기간 내 이슈가 없으면
 * stats null + 사유를 반환한다.
 */
resolver.define('getRecurrence', async (req) => {
  const payload = (req.payload as { issueKey?: string; summary?: string; labels?: string[] } | undefined) ?? {};
  const issueKey = payload.issueKey ?? '';
  const live = issueKey ? await fetchJiraIssue(issueKey) : null;
  const mockMatch = issueKey ? MOCK_INCIDENTS.find((i) => i.key === issueKey) : undefined;
  const source = live ?? mockMatch;
  const current: RecurrenceCandidate = source
    ? { key: source.key, summary: source.summary, labels: source.labels }
    : { key: issueKey || 'UNKNOWN', summary: payload.summary ?? '', labels: payload.labels ?? [] };
  const projectKey = current.key.split('-')[0] ?? '';
  return fetchRecurrenceStats(
    async (jql: string, maxResults: number) => {
      const res = await api.asApp().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jql,
          maxResults,
          fields: ['summary', 'labels'],
        }),
      });
      if (!res.ok) throw new Error(`Jira 재발률 검색 HTTP ${res.status}`);
      const json = (await res.json()) as {
        total?: number;
        issues?: Array<{ key: string; fields?: { summary?: string; labels?: string[] } }>;
      };
      const issues = (json.issues ?? []).map((issue) => ({
        key: issue.key,
        summary: issue.fields?.summary ?? '',
        labels: issue.fields?.labels ?? [],
      }));
      return { issues, total: typeof json.total === 'number' ? json.total : issues.length };
    },
    projectKey,
    current,
  );
});

/**
 * Teamwork Graph persisted 쿼리로 유사 이슈 조회 (루프 3, teamworkGraphQueries.ts).
 * queryKey가 비어 있거나 현재 이슈 ARI를 모르면 Graph를 호출하지 않고
 * 'not-configured' + 사유를 반환한다 — 호출한 쪽이 JQL 유사 이슈로
 * 폴백한다. queryKey는 Park이 Query Builder에서 등록 후 받은 UUID를
 * SIMILAR_ISSUES_QUERY_KEY에 넣어야 한다.
 */
resolver.define('findSimilarIssuesViaGraph', async (req) => {
  const payload = (req.payload as { issueKey?: string; issueAri?: string } | undefined) ?? {};
  const asUser = api.asUser() as unknown as {
    requestGraph?: (
      query: string,
      variables?: unknown,
    ) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
    requestTeamworkGraph?: (
      query: string,
      variables?: unknown,
    ) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
  };
  const call = asUser.requestTeamworkGraph ?? asUser.requestGraph;
  const graphCall = call
    ? async (query: string, variables?: unknown) => call(query, variables)
    : undefined;
  return executePersistedSimilarIssues(graphCall, SIMILAR_ISSUES_QUERY_KEY, payload.issueAri ?? '');
});

export const handler = resolver.getDefinitions();
