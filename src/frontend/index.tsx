import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Button,
  ButtonGroup,
  DynamicTable,
  Heading,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import {
  DEFAULT_ISSUE,
  MOCK_DECISIONS,
  MOCK_FINOPS,
  MOCK_SELF_HEAL_ACTIONS,
  MOCK_SIMILAR_ISSUES,
  type FinOpsSummary,
  type MockJiraIssue,
  type PastDecision,
  type SelfHealAction,
  type SimilarIssue,
} from './mock.ts';
import type { TriageResult } from '../resolvers/index.ts';

// 실제 Jira 데이터 연동 지점: 아래 invoke() 호출이 resolver(src/resolvers/index.ts)를
// 통해 실제 Jira/Teamwork Graph/FinOps 데이터를 가져온다. Forge 런타임이 없는
// 로컬 환경에서는 invoke가 실패하므로 catch에서 모의 데이터로 폴백해 렌더링한다.

const PATH_LABEL: Record<string, string> = {
  rule: '규칙',
  tfidf: 'TF-IDF',
  // 'llm'은 Forge LLM 실호출일 때만, 'heuristic'은 템플릿 휴리스틱(실제 LLM 아님)이다.
  llm: 'Forge LLM',
  heuristic: '템플릿 휴리스틱',
};

// 눈 검수에서 발견: 최종 판정 줄에 카테고리 slug가 그대로 노출됐다.
// 실제 resolver 카테고리(high-error-rate 등)를 한글로 표시한다.
const CATEGORY_LABEL: Record<string, string> = {
  'high-error-rate': '높은 에러율',
  'cpu-saturation': 'CPU 포화',
  'disk-full': '디스크 가득 참',
  'db-slow-query': 'DB 느린 쿼리',
  'cost-anomaly': '비용 이상',
  security: '보안',
};

// 라운드 2(실용성): 액션 상태는 텍스트로 표시한다. 색(배지)만으로 상태를 알리지 않는다.
const ACTION_STATUS_LABEL: Record<SelfHealAction['status'], string> = {
  // 'auto-applied'는 과거 모의 데이터에만 남아 있다. 실제 적용 기록이
  // 없으므로 "표시만"임을 라벨에 함께 쓴다. 현재 모의 액션은 'proposed'다.
  'auto-applied': '자동 적용됨 (표시만 — 실행 기록 없음)',
  'awaiting-approval': '승인 대기',
  proposed: '제안됨 · 실행 안 함',
  'approval-requested': '승인 요청됨',
  approved: '승인됨 · 실행 요청됨',
  declined: '거절됨 · 실행 안 함',
};

// 라운드 5(접근성): 심각도를 색만으로 표시하지 않는다. 배지 안에 텍스트 레이블을 함께 쓴다.
const SEVERITY_LABEL: Record<string, string> = {
  P1: '긴급 (P1)',
  P2: '높음 (P2)',
  P3: '보통 (P3)',
  P4: '낮음 (P4)',
};

function SeverityBadge({ severity }: { severity: string }) {
  const appearance = severity === 'P1' ? 'added' : severity === 'P2' ? 'important' : 'default';
  return <Badge appearance={appearance}>{SEVERITY_LABEL[severity] ?? severity}</Badge>;
}

const App = () => {
  const [issue, setIssue] = useState<MockJiraIssue>(DEFAULT_ISSUE);
  const [triage, setTriage] = useState<TriageResult | null>(null);
  const [similar, setSimilar] = useState<SimilarIssue[]>(MOCK_SIMILAR_ISSUES);
  const [decisions, setDecisions] = useState<PastDecision[]>(MOCK_DECISIONS);
  const [actions, setActions] = useState<SelfHealAction[]>(MOCK_SELF_HEAL_ACTIONS);
  const [finOps, setFinOps] = useState<FinOpsSummary>(MOCK_FINOPS);
  // 유사 이슈 출처: 'jira-jql'이면 실제 Jira 검색 결과, 'mock-fallback'이면 모의 예시.
  const [similarSource, setSimilarSource] = useState<'jira-jql' | 'mock-fallback'>('mock-fallback');
  // Forge Storage에 기록된 승인·거절 결정 (resolver 경유, 로컬 state가 아님).
  const [storedDecisions, setStoredDecisions] = useState<Record<string, string>>({});
  const [decisionError, setDecisionError] = useState<string | null>(null);
  // 루프 2: 실측 MTTR (Jira 해결 이슈 집계) + 자가치유 Jira 실행 기록 상태.
  // 루프 3: 실측 재발률 (Jira 키워드 공유 이슈 집계).
  const [recurrence, setRecurrence] = useState<{ recurrentCount: number; totalCount: number; recurrenceRatePct: number; periodDays: number; keywords: string[]; capped: boolean } | null>(null);
  const [recurrenceNote, setRecurrenceNote] = useState<string | null>(null);
  const [mttr, setMttr] = useState<{ medianMinutes: number; meanMinutes: number; count: number; periodDays: number } | null>(null);
  const [mttrNote, setMttrNote] = useState<string | null>(null);
  const [executionStatus, setExecutionStatus] = useState<Record<string, string>>({});
  // Forge LLM 재분석 상태. 기본 트라이어지는 템플릿 휴리스틱이다.
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmNote, setLlmNote] = useState<string | null>(null);
  // 불일치 1번 수정: 모의 데이터면 상단 안내를 경고로 명확히 띄운다.
  // notice가 비어 있으면 실제 Jira 이슈, 채워져 있으면 모의 예시이다.
  const [notice, setNotice] = useState<string>('모의 데이터로 표시 중입니다. 현재 이슈를 Jira에서 불러오지 못했습니다. 아래 MSP-101 결제 장애는 예시이며, 현재 이슈를 트라이어지한 것이 아닙니다.');
  // 라운드 1(명확성): 다음 행동 박스의 주 버튼 1개가 누른 뒤 상태를 바꾼다.
  const [approvalRequested, setApprovalRequested] = useState(false);
  // 라운드 2(실용성): 파괴적 액션에 대한 결정을 act/decline으로 기록한다.
  const [actionDecisions, setActionDecisions] = useState<Record<string, 'act' | 'decline'>>({});
  // 라운드 4(신뢰성): 로딩/오류/데이터 출처를 섹션별로 솔직히 표시한다.
  const [loading, setLoading] = useState(true);
  const [isLive, setIsLive] = useState(false);
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      // 불일치 1번 수정: 패널이 열린 현재 이슈의 키를 view.getContext()로
      // 먼저 읽어 resolver에 넘긴다. 키가 없으면 resolver가 모의 이슈로
      // 폴백하고, 그 사실을 notice 경고로 밝힌다.
      let contextIssueKey: string | undefined;
      try {
        const ctx = await view.getContext();
        const ext = (ctx as unknown as { extension?: { issue?: { key?: string }; issueKey?: string } }).extension;
        contextIssueKey = ext?.issue?.key ?? ext?.issueKey;
      } catch {
        // Forge 런타임이 없으면 키를 알 수 없어 모의 이슈 그대로 렌더링한다.
      }
      // 라운드 4(신뢰성): invoke를 경로별로 나눠서, 하나가 실패해도 나머지는 계속된다.
      let ctxIssue = DEFAULT_ISSUE;
      try {
        const ctx = (await invoke('getIssueContext', { issueKey: contextIssueKey })) as {
          issue: MockJiraIssue;
          isMock: boolean;
          warning?: string;
        };
        if (ctx?.issue) {
          ctxIssue = ctx.issue;
          setIssue(ctx.issue);
          if (ctx.isMock) {
            setIsLive(false);
            setNotice(
              ctx.warning ??
                '모의 데이터 표시 중입니다. 현재 이슈를 Jira에서 불러오지 못했습니다. 아래 이슈는 예시이며, 현재 이슈를 트라이어지한 것이 아닙니다.',
            );
          } else {
            setIsLive(true);
            setNotice('');
          }
        }
      } catch {
        // Forge 런타임이 없으면 모의 이슈 그대로 렌더링한다.
      }
      try {
        const triageResult = (await invoke('triageIssue', {
          issueKey: ctxIssue.key,
          summary: ctxIssue.summary,
          description: ctxIssue.description,
          labels: ctxIssue.labels,
          service: ctxIssue.service,
        })) as TriageResult;
        if (triageResult) setTriage(triageResult);
      } catch {
        setTriageError('트라이어지 호출에 실패했습니다. 아래 버튼으로 다시 시도하거나, 모의 이슈 정보로 계속 볼 수 있습니다.');
      }
      try {
        const similarResult = (await invoke('findSimilarIssues', {
          issueKey: ctxIssue.key,
        })) as { similar: SimilarIssue[]; decisions: PastDecision[]; source?: 'jira-jql' | 'mock-fallback' };
        if (similarResult?.similar) setSimilar(similarResult.similar);
        if (similarResult?.decisions) setDecisions(similarResult.decisions);
        setSimilarSource(similarResult?.source ?? 'mock-fallback');
      } catch {
        // 유사 이슈 호출이 실패해도 모의 데이터로 계속 표시한다.
      }
      try {
        // 자가치유·FinOps는 이제 resolver(getFinOps)를 호출한다.
        // 비용 수치는 여전히 모의 데이터(source: 'demo')이나, 호출 자체는
        // resolver를 거치고 승인 결정은 Forge Storage에서 읽어온다.
        const finOpsResult = (await invoke('getFinOps', {
          issueKey: ctxIssue.key,
        })) as {
          finOps: FinOpsSummary;
          selfHealActions: SelfHealAction[];
          source: 'demo';
          decisions: Array<{ actionId: string; decision: string; decidedAt: string }>;
        };
        if (finOpsResult?.finOps) setFinOps(finOpsResult.finOps);
        if (finOpsResult?.selfHealActions) setActions(finOpsResult.selfHealActions);
        if (finOpsResult?.decisions) {
          const restored: Record<string, string> = {};
          for (const d of finOpsResult.decisions) {
            restored[d.actionId] = `${d.decision === 'act' ? '승인됨 · 실행 요청됨' : '거절됨 · 실행 안 함'} (Forge Storage 기록 ${d.decidedAt})`;
          }
          setStoredDecisions(restored);
        }
      } catch {
        // FinOps 호출이 실패해도 모의 데이터로 계속 표시한다.
      }
      try {
        // 루프 2: 실측 MTTR — 같은 프로젝트의 최근 90일 해결 이슈 집계.
        // 합성 수치(38→19분)는 표시하지 않는다. 집계가 안 되면 사유를 밝힌다.
        const mttrResult = (await invoke('getMttr', {
          issueKey: ctxIssue.key,
        })) as {
          stats: { medianMinutes: number; meanMinutes: number; count: number; periodDays: number } | null;
          source: 'jira-jql' | 'unavailable';
          reason?: string;
        };
        if (mttrResult?.stats) {
          setMttr(mttrResult.stats);
          setMttrNote(null);
        } else {
          setMttr(null);
          setMttrNote(mttrResult?.reason ?? '실측 MTTR을 계산할 수 없습니다.');
        }
      } catch {
        setMttr(null);
        setMttrNote('실측 MTTR 호출에 실패했습니다. 합성 수치는 표시하지 않습니다.');
      }
      try {
        // 루프 3: 실측 재발률 — 같은 프로젝트·최근 90일, 키워드 공유 이슈 수 /
        // 전체 이슈 수. 합성 수치("재발 40% 감소")는 표시하지 않는다.
        const recurrenceResult = (await invoke('getRecurrence', {
          issueKey: ctxIssue.key,
          summary: ctxIssue.summary,
          labels: ctxIssue.labels,
        })) as {
          stats: { recurrentCount: number; totalCount: number; recurrenceRatePct: number; periodDays: number; keywords: string[]; capped: boolean } | null;
          source: 'jira-jql' | 'unavailable';
          reason?: string;
        };
        if (recurrenceResult?.stats) {
          setRecurrence(recurrenceResult.stats);
          setRecurrenceNote(null);
        } else {
          setRecurrence(null);
          setRecurrenceNote(recurrenceResult?.reason ?? '실측 재발률을 계산할 수 없습니다.');
        }
      } catch {
        setRecurrence(null);
        setRecurrenceNote('실측 재발률 호출에 실패했습니다. 합성 수치는 표시하지 않습니다.');
      }
      setLoading(false);
    })();
  }, []);

  const runTriage = async () => {
    setTriageLoading(true);
    setTriageError(null);
    try {
      const result = (await invoke('triageIssue', {
        issueKey: issue.key,
        summary: issue.summary,
        description: issue.description,
        labels: issue.labels,
        service: issue.service,
      })) as TriageResult;
      if (result) setTriage(result);
    } catch {
      setTriageError('트라이어지 호출에 실패했습니다. 모의 데이터를 계속 표시합니다.');
    } finally {
      setTriageLoading(false);
    }
  };

  // Forge LLM으로 세 번째 경로만 다시 분석한다. 기본 트라이어지는
  // 템플릿 휴리스틱이며, 이 버튼은 사용자가 명시적으로 누를 때만
  // Forge LLM을 호출한다 (개발자 과금 발생, 실패하면 템플릿으로 폴백).
  const runTriageWithForgeLlm = async () => {
    setLlmLoading(true);
    setLlmNote(null);
    try {
      const result = (await invoke('triageIssue', {
        issueKey: issue.key,
        summary: issue.summary,
        description: issue.description,
        labels: issue.labels,
        service: issue.service,
        useForgeLlm: true,
      })) as TriageResult;
      if (result) {
        setTriage(result);
        setLlmNote(
          result.llmSource === 'forge-llm'
            ? 'Forge LLM(Claude)으로 분석했습니다.'
            : `Forge LLM을 쓰지 못했습니다. ${result.llmFallbackNote ?? '템플릿 휴리스틱 결과를 표시합니다.'}`,
        );
      }
    } catch {
      setLlmNote('Forge LLM 호출에 실패했습니다. 템플릿 휴리스틱 결과를 계속 표시합니다.');
    } finally {
      setLlmLoading(false);
    }
  };

  // 불일치 2번 수정: 최상단 주 버튼은 더 이상 SH-03(PG 트래픽 차단)에
  // 고정되지 않는다. 트라이어지 결과의 첫 승인 필요 단계를 대상으로
  // 승인 "요청"만 남긴다. 승인 없이 실행하지 않는다.
  const requestNextActionApproval = () => {
    setApprovalRequested(true);
  };

  // 라운드 2(실용성) + Phase 2: 파괴적 액션은 승인/거절 버튼으로만 상태가
  // 바뀐다. 승인 없이 실행되지 않는다. 결정은 resolver를 거쳐 Forge
  // Storage에 기록한다 — 로컬 state만 바꾸던 이전 동작과 다르다.
  const decideAction = (actionId: string, decision: 'act' | 'decline') => {
    setActions((prev) =>
      prev.map((a) => (a.id === actionId ? { ...a, status: decision === 'act' ? 'approved' : 'declined' } : a)),
    );
    setActionDecisions((prev) => ({ ...prev, [actionId]: decision }));
    setDecisionError(null);
    void (async () => {
      try {
        const res = (await invoke('recordSelfHealDecision', {
          issueKey: issue.key,
          actionId,
          decision,
          decidedBy: 'oncall-msp',
        })) as { stored: boolean; record?: { decidedAt: string }; execution?: { executed: boolean; commentId?: string; reason?: string } };
        if (res?.stored) {
          setStoredDecisions((prev) => ({
            ...prev,
            [actionId]: `${decision === 'act' ? '승인됨 · 실행 요청됨' : '거절됨 · 실행 안 함'} (Forge Storage 기록 ${res.record?.decidedAt ?? ''})`,
          }));
          // 루프 2: 승인 시 Jira 코멘트 실행 기록 결과를 표시한다.
          if (decision === 'act') {
            setExecutionStatus((prev) => ({
              ...prev,
              [actionId]: res.execution?.executed
                ? `Jira 코멘트로 실행 요청 기록됨 (코멘트 ID ${res.execution.commentId}) — 인프라 액션 자체는 온콜·외부 시스템이 수행`
                : `Jira 실행 기록 실패: ${res.execution?.reason ?? '사유 없음'} — Storage 승인 기록만 남음`,
            }));
          }
        } else {
          setDecisionError('승인 결정을 Forge Storage에 기록하지 못했습니다. 화면 상태만 바뀌었습니다.');
        }
      } catch {
        setDecisionError('승인 결정 기록 호출에 실패했습니다. 화면 상태만 바뀌었습니다.');
      }
    })();
  };

  const safeActions = actions.filter((a) => a.kind === 'safe');
  const destructiveActions = actions.filter((a) => a.kind === 'destructive');
  // 불일치 2번 수정: 다음 행동의 심각도·SLA는 트라이어지 결과에서만 유도한다.
  // 트라이어지가 없으면 이슈의 예시 심각도도 쓰지 않고 P3(240분)으로 두지
  // 않는다 — "트라이어지 대기 중"으로 표시한다. 하드코딩된 P1/15분이
  // P3 트라이어지와 모순되던 것이 이번 불일치의 원인이다.
  const nextSeverity = triage?.severity;
  const slaMinutes = triage?.slaMinutes;
  const assignee = issue.assignee ?? triage?.recommendedAssignee ?? '미지정';
  // 다음 행동의 대상 액션: 트라이어지 자가치유 단계 중 첫 승인 필요 단계.
  // 없으면 주 버튼은 승인 요청이 아니라 트라이어지 재실행 안내만 한다.
  const nextApprovalStep = triage?.remediation?.find((s) => s.requiresApproval);
  const nextActionLabel = nextApprovalStep
    ? `${nextApprovalStep.label} 승인 요청하기`
    : '트라이어지 다시 실행하기';
  // 라운드 4(신뢰성): 섹션별 데이터 출처. 실제 연동이 된 섹션만 "실제 Jira 연동"이라 쓴다.
  const sourceLabel = isLive ? '실제 Jira 연동' : 'DEMO · 모의 데이터';
  const triageDisagrees = triage?.paths.filter((p) => !p.agrees) ?? [];

  return (
    <Stack space="space.200">
      <Heading size="medium">MSP Pulse</Heading>
      <Text>
        MSP 온콜 담당자용 — 같은 장애가 반복돼 SLA를 놓치기 전에, 근거 있는 다음 행동 하나를
        정합니다.
      </Text>
      {notice ? <SectionMessage appearance="warning" title="모의 데이터 — 현재 이슈가 아닙니다">{notice}</SectionMessage> : null}

      {/* 불일치 2번 수정: 다음 행동 박스는 트라이어지 결과에서만 유도한다.
          제목의 심각도·SLA·카테고리·주 버튼이 모두 triage와 일치한다.
          트라이어지가 아직 없으면 P1로 단정하지 않고 대기 중으로 표시한다. */}
      {triage && nextSeverity && slaMinutes !== undefined ? (
        <SectionMessage
          appearance="warning"
          title={`다음 행동 — ${SEVERITY_LABEL[nextSeverity]} · ${triage.category} · SLA ${slaMinutes}분 이내`}
        >
          <Text>
            {issue.key} · {issue.summary}
          </Text>
          <Text>
            담당자: {assignee} · SLA 목표: {slaMinutes}분 이내 복구 · 근거: {triage.rationale}
          </Text>
          <Text>런북: {triage.runbook}</Text>
          <Button
            appearance="primary"
            autoFocus
            isDisabled={!!nextApprovalStep && approvalRequested}
            onClick={nextApprovalStep ? requestNextActionApproval : runTriage}
          >
            {nextActionLabel}
          </Button>
          {approvalRequested && nextApprovalStep ? (
            <Text>
              {nextApprovalStep.label} 승인 요청을 보냈습니다. 파괴적 액션은 승인 없이는
              실행되지 않습니다 — 아래 &lsquo;자가치유 액션&rsquo;에서 승인 상태를 확인하세요.
            </Text>
          ) : null}
          {!nextApprovalStep ? (
            <Text>승인이 필요한 자가치유 단계가 없습니다. 안전 액션은 아래 목록에서 확인하세요.</Text>
          ) : null}
        </SectionMessage>
      ) : (
        <SectionMessage appearance="information" title="다음 행동 — 트라이어지 대기 중">
          <Text>
            {issue.key} · {issue.summary}
          </Text>
          <Text>
            트라이어지 결과를 기다리는 중입니다. 심각도·SLA·다음 행동은 결과가 나온 뒤에
            표시합니다. P1로 단정하지 않습니다.
          </Text>
        </SectionMessage>
      )}

      <Heading size="small">이슈 요약</Heading>
      <Text>출처: {sourceLabel}</Text>
      {loading ? (
        <>
          <Spinner label="이슈 정보를 불러오는 중입니다." />
          <Text>이슈 정보를 불러오는 중입니다.</Text>
        </>
      ) : (
        <>
          <Text>
            {issue.key} · {issue.incidentId} · {issue.service} · {issue.status}
          </Text>
          <Text>{issue.summary}</Text>
          <Text>{issue.description}</Text>
          <Text>
            심각도:{' '}
            {issue.severity ? (
              <SeverityBadge severity={issue.severity} />
            ) : (
              '미판정 — Jira 이슈에는 심각도 필드가 없습니다. 아래 트라이어지 결과를 참조하세요.'
            )}{' '}
            담당자: {assignee} · 보고자: {issue.reporter}
          </Text>
        </>
      )}

      <Heading size="small">트라이어지 — 3경로 비교</Heading>
      <Text>출처: {sourceLabel}</Text>
      {/* 불일치 2번 수정: 최종 심각도 규칙을 한 문장으로 고정해 표시한다.
          다수결이 원칙, split일 때만 가장 보수적인 쪽을 택한다. */}
      <Text>{triage?.ruleStatement ?? '규칙: 다수결이 원칙이다. 3경로의 심각도가 모두 다를 때(split)만 가장 보수적인(높은) 심각도를 선택한다.'}</Text>
      {triageLoading ? (
        <>
          <Spinner label="트라이어지 결과를 다시 불러오는 중입니다." />
          <Text>트라이어지 결과를 다시 불러오는 중입니다.</Text>
        </>
      ) : triage ? (
        <>
          <Text>
            최종: <SeverityBadge severity={triage.severity} /> 신뢰도{' '}
            {Math.round(triage.confidence * 100)}% · 카테고리: {CATEGORY_LABEL[triage.category] ?? triage.category}
          </Text>
          <Text>{triage.rationale}</Text>
          {/* 불일치 2번 수정: 경고 문구를 합의 상태에 맞게 나눈다.
              split일 때만 "가장 보수적인 심각도를 선택했다"고 쓴다.
              다수결인데 소수 의견이 있으면, 다수결로 정했고 보수적인 쪽을
              택한 것이 아니라고 밝힌다. */}
          {triage.agreement === 'split' ? (
            <SectionMessage appearance="warning" title="3경로 불일치 — 다수결이 불가능하다">
              <Text>
                3경로의 심각도가 모두 달라 다수결이 불가능하므로, 가장 보수적인(높은)
                심각도 {triage.severity}를 최종 선택했다.
              </Text>
            </SectionMessage>
          ) : triageDisagrees.length > 0 ? (
            <SectionMessage appearance="information" title="3경로 소수 의견 있음 — 다수결로 결정했다">
              <Text>
                다수결로 {triage.severity}를 최종 선택했다. {triageDisagrees.map((p) => `${PATH_LABEL[p.path] ?? p.path}(${SEVERITY_LABEL[p.severity] ?? p.severity})`).join(', ')}{' '}
                경로는 다른 심각도를 주장했다. 가장 보수적인 쪽을 택한 것이 아니다.
              </Text>
            </SectionMessage>
          ) : null}
          <DynamicTable
            caption="트라이어지 3경로 비교"
            head={{
              cells: [
                { key: 'path', content: '경로' },
                { key: 'severity', content: '심각도' },
                { key: 'confidence', content: '신뢰도' },
                { key: 'agrees', content: '최종과 일치' },
              ],
            }}
            rows={triage.paths.map((p) => ({
              key: p.path,
              cells: [
                { key: 'path', content: PATH_LABEL[p.path] ?? p.path },
                { key: 'severity', content: SEVERITY_LABEL[p.severity] ?? p.severity },
                { key: 'confidence', content: `${Math.round(p.confidence * 100)}%` },
                { key: 'agrees', content: p.agrees ? '일치' : '불일치' },
              ],
            }))}
          />
        </>
      ) : (
        <>
          <Text>트라이어지 결과가 아직 없습니다.</Text>
          {triageError ? (
            <SectionMessage appearance="error" title="트라이어지를 불러오지 못했습니다">
              <Text>{triageError}</Text>
            </SectionMessage>
          ) : (
            <Text>트라이어지 결과를 불러오는 중입니다.</Text>
          )}
        </>
      )}
      <Button isDisabled={triageLoading} onClick={runTriage}>
        트라이어지 다시 실행하기
      </Button>
      <Button isDisabled={triageLoading || llmLoading} onClick={runTriageWithForgeLlm}>
        Forge LLM으로 다시 분석하기 (개발자 과금 발생)
      </Button>
      {llmNote ? <Text>{llmNote}</Text> : null}
      <Text>
        기본 트라이어지의 세 번째 경로는 템플릿 휴리스틱(실제 LLM 아님)이다. Forge LLM
        분석은 위 버튼을 눌러 명시적으로 요청할 때만 한다.
      </Text>

      <Heading size="small">유사 이슈 / 과거 결정 (Jira 검색)</Heading>
      <Text>
        출처:{' '}
        {similarSource === 'jira-jql'
          ? '실제 Jira 연동 — JQL 검색 + 단어 겹침 유사도 (Teamwork Graph가 아님)'
          : 'DEMO · 모의 데이터 — Jira에서 유사 이슈를 찾지 못해 예시를 표시합니다'}
      </Text>
      {decisions.length > 0 ? (
        <Text>
          모의 예시 — 아래 과거 결정은 결제 장애 예시이며, 현재 이슈와 무관할 수 있습니다.
          수치(MTTR 38분 → 19분, 재발 40% 감소)는 합성 예시로 실측값이 아닙니다.
        </Text>
      ) : (
        <Text>
          과거 결정 기록이 없습니다. Jira에 기록된 과거 결정이 없어 합성 예시를 붙이지
          않습니다.
        </Text>
      )}
      {similar.length === 0 ? (
        <Text>유사한 과거 이슈가 없습니다. 트라이어지 결과만으로 판단하세요.</Text>
      ) : (
        similar.map((s) => (
          <Text key={s.key}>
            {s.key} · 유사도 {Math.round(s.similarity * 100)}%
            {similarSource === 'jira-jql' ? ' (단어 겹침)' : ' (합성 예시)'} · {s.summary} — {s.resolution} (담당자:{' '}
            {s.assignee})
          </Text>
        ))
      )}
      {decisions.map((d) => (
        <Text key={d.id}>
          {d.id}: {d.title} — {d.decidedBy} · 결과: {d.outcome}
        </Text>
      ))}

      <Heading size="small">실측 MTTR (Jira 해결 이슈 집계)</Heading>
      <Text>출처: 실제 Jira 연동 — 최근 {mttr?.periodDays ?? 90}일간 해결된 이슈의 생성→해결 시간 (중앙값 기준). 합성 수치(38→19분)는 표시하지 않습니다.</Text>
      {mttr ? (
        <Text>
          중앙값 {mttr.medianMinutes}분 · 평균 {mttr.meanMinutes}분 · 해결 이슈 {mttr.count}건
        </Text>
      ) : (
        <Text>{mttrNote ?? '실측 MTTR을 계산할 수 없습니다.'}</Text>
      )}

      <Heading size="small">실측 재발률 (Jira 키워드 공유 이슈 집계)</Heading>
      <Text>출처: 실제 Jira 연동 — 최근 {recurrence?.periodDays ?? 90}일, 같은 프로젝트. 재발 = 현재 이슈와 키워드(라벨 우선, 없으면 제목 토큰)를 1개 이상 공유하는 과거 이슈. 키워드 공유는 단어 겹침 기준이라 같은 유형의 근사치이며, 합성 수치(재발 40% 감소)는 표시하지 않습니다.</Text>
      {recurrence ? (
        <Text>
          재발 {recurrence.recurrentCount}건 / 전체 {recurrence.totalCount}건 · 재발률 {recurrence.recurrenceRatePct}% · 키워드: {recurrence.keywords.join(', ') || '없음'}
          {recurrence.capped ? ' · 키워드 검색 결과가 50건을 초과해 재발 건수는 하한입니다.' : ''}
        </Text>
      ) : (
        <Text>{recurrenceNote ?? '실측 재발률을 계산할 수 없습니다.'}</Text>
      )}

      <Heading size="small">자가치유 액션</Heading>
      <Text>출처: resolver(getFinOps) 경유 · DEMO · 모의 데이터 — 액션 목록은 예시이며, 승인하면 Forge Storage 기록에 더해 Jira 코멘트로 실행 요청을 기록합니다. 인프라 액션 자체(PG 차단·IAM 비활성화 등)는 Forge에서 직접 실행하지 않습니다.</Text>
      <Text>
        안전 액션 {safeActions.length}건은 자동 적용 &lsquo;제안&rsquo;일 뿐입니다. 이 패널에서
        어떤 인프라 액션도 실제로 실행되지 않았고, 실행 기록도 없습니다. 파괴적 액션{' '}
        {destructiveActions.length}건은 승인 대기입니다.
      </Text>
      {actions.map((a) => {
        const decision = actionDecisions[a.id];
        const awaiting = a.kind === 'destructive' && (a.status === 'awaiting-approval' || a.status === 'approval-requested');
        return (
          <Stack key={a.id} space="space.100">
            <Text>
              [{a.kind === 'safe' ? '안전' : '파괴적'} · {ACTION_STATUS_LABEL[a.status]}] {a.title} — {a.detail}
            </Text>
            {a.kind === 'safe' && a.status === 'auto-applied' ? (
              <Text>적용된 것이 아닙니다 — &lsquo;자동 적용됨&rsquo;은 과거 표시일 뿐, 실제 적용 기록이 없습니다. Forge에서 이 액션을 직접 실행하지 않습니다.</Text>
            ) : null}
            {a.kind === 'safe' && a.status === 'proposed' ? (
              <Text>제안만 된 상태입니다. 실제 실행 기록이 없으며, Forge에서 이 액션을 직접 실행하지 않습니다.</Text>
            ) : null}
            {awaiting ? (
              <ButtonGroup>
                <Button appearance="primary" onClick={() => decideAction(a.id, 'act')}>
                  승인하고 실행 요청하기
                </Button>
                <Button onClick={() => decideAction(a.id, 'decline')}>이 액션 거절하기</Button>
              </ButtonGroup>
            ) : null}
            {decision ? (
              <Text>
                결정 기록: {storedDecisions[a.id] ?? (decision === 'act' ? 'act — 승인됨, 실행 요청됨' : 'decline — 거절됨, 실행하지 않음')}{' '}
                · 기록자: oncall-msp
              </Text>
            ) : null}
            {executionStatus[a.id] ? <Text>실행 기록: {executionStatus[a.id]}</Text> : null}
            {decisionError ? (
              <Text>{decisionError}</Text>
            ) : null}
          </Stack>
        );
      })}

      <Heading size="small">FinOps 미니 패널</Heading>
      <Text>출처: resolver(getFinOps) 경유 · DEMO · 모의 데이터 — 비용 데이터 소스가 없어 모의 비용을 표시합니다. 실제 비용 연동은 로드맵 참조 (README).</Text>
      <Text>
        {finOps.service} · 당월 지출 ${finOps.monthToDateUsd.toLocaleString()} · 이상 지출 +$
        {finOps.anomalyUsd.toLocaleString()}
      </Text>
      <Text>최대 비용 요인: {finOps.topCostDriver}</Text>
      <Text>권장: {finOps.recommendation}</Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
