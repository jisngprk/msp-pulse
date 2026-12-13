/**
 * 트라이어지 엔진 — 3경로(규칙 / TF-IDF / 템플릿 휴리스틱) 비교.
 *
 * - rule:  지표(에러율/영향 사용자) + 키워드 기반 규칙 분류 (rule.ts, 원본 severity_for 포팅)
 * - tfidf: 시드 코퍼스 TF-IDF + 코사인 유사도 분류 (tfidf.ts)
 * - heuristic: 결정적 템플릿 휴리스틱 (llm.ts의 TemplateSummarizer).
 *   실제 LLM이 아니다. 패널에도 "템플릿 휴리스틱"으로 표시한다.
 *   실제 LLM 분석은 triageIssueAsync(input, { useForgeLlm: true })로
 *   Forge LLM(@forge/llm, forgeLlm.ts)을 명시적으로 요청할 때만 하며,
 *   그 경우에만 세 번째 경로 id가 'llm'이 되고 source가 'forge-llm'이다.
 *
 * 최종 심각도는 3경로 다수결로 정한다. 3경로가 모두 다르면(split) 다수결이
 * 불가능하므로 가장 보수적인(높은) 심각도를 택하고, finalReasoning에
 * 불일치를 명시한다. 최종 카테고리도 다수결이며, 동점이면 규칙 경로를 따른다.
 */
import { ruleClassify, SLA_MINUTES, type Category, type Severity } from './rule.ts';
import { CATEGORY_PRIOR_SEVERITY, predictTfIdf } from './tfidf.ts';
import { defaultSummarizer, type LlmSummarizer, type LlmSummary } from './llm.ts';
import { tryForgeLlmSummary } from './forgeLlm.ts';
import { buildRemediation, type RemediationStep } from './remediation.ts';
import { RUNBOOKS } from './data.ts';

export type { Category, Severity } from './rule.ts';
export type { RemediationStep } from './remediation.ts';

export interface TriageInput {
  id: string;
  summary: string;
  service: string;
  alarmName: string;
  category?: string;
  errorRatePct: number;
  affectedUsers: number;
  description?: string;
}

export interface PathResult {
  /** 'heuristic' = 템플릿 휴리스틱(실제 LLM 아님), 'llm' = Forge LLM 실호출. */
  path: 'rule' | 'tfidf' | 'heuristic' | 'llm';
  severity: 'P1' | 'P2' | 'P3';
  category: string;
  confidence: number; // 0~1
  reasoning: string;
  /** 이 경로의 요약이 어디서 왔는지 (세 번째 경로만 의미 있음). */
  source?: 'template' | 'forge-llm';
}

export interface TriageResult {
  issueId: string;
  severity: 'P1' | 'P2' | 'P3';
  category: string;
  slaMinutes: number;
  runbook: string;
  paths: PathResult[];
  agreement: 'unanimous' | 'majority' | 'split';
  finalReasoning: string;
  /** 최종 심각도 규칙(단일 기준). 프론트 경고 문구의 근거가 된다. */
  ruleStatement: string;
  remediation: RemediationStep[];
  finopsNote?: string;
}

/**
 * 트라이어지 최종 심각도 규칙 — 이 문장이 유일한 기준이다.
 * 다수결이 원칙이고, 3경로가 모두 다를 때(split)만 가장 보수적인(높은)
 * 심각도를 선택한다. 다수결인데 소수 의견이 있다고 해서 보수적인 쪽을
 * 택하지 않는다. 프론트의 경고 문구도 이 문장을 그대로 쓴다.
 */
export const TRIAGE_RULE_STATEMENT =
  '규칙: 다수결이 원칙이다. 3경로의 심각도가 모두 다를 때(split)만 가장 보수적인(높은) 심각도를 선택한다.';

const SEVERITY_RANK: Record<Severity, number> = { P1: 3, P2: 2, P3: 1 };

function mostSevere(severities: Severity[]): Severity {
  return severities.reduce((a, b) => (SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b));
}

function majorityValue<T extends string>(values: T[], fallback: T): T {
  const counts = new Map<T, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  let best: T = fallback;
  let bestCount = -1;
  // 동점이면 fallback(규칙 경로 값)이 이긴다: Map 순회 순서상 먼저 나온 값이 유지된다.
  for (const value of values) {
    const count = counts.get(value) ?? 0;
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * 이슈 1건을 3경로로 트라이어지한다 (동기, 기본 경로).
 * 세 번째 경로는 템플릿 휴리스틱이다. 실제 LLM을 쓰려면
 * triageIssueAsync(input, { useForgeLlm: true })를 쓴다.
 * @param input 트라이어지 입력
 * @param summarizer 요약기. 기본값은 결정적 템플릿 휴리스틱.
 */
export function triageIssue(
  input: TriageInput,
  summarizer: LlmSummarizer = defaultSummarizer,
): TriageResult {
  // 경로 1: 규칙 (지표 + 키워드)
  const rule = ruleClassify(input);
  const rulePath: PathResult = {
    path: 'rule',
    severity: rule.severity,
    category: rule.category,
    confidence: rule.confidence,
    reasoning: rule.reasoning,
  };

  // 경로 2: TF-IDF (텍스트 유사도 기반 카테고리 + 카테고리 사전 심각도)
  const text = [input.summary, input.alarmName, input.service, input.description ?? ''].join(' ');
  const tfidf = predictTfIdf(text);
  const tfidfPath: PathResult = {
    path: 'tfidf',
    severity: CATEGORY_PRIOR_SEVERITY[tfidf.category],
    category: tfidf.category,
    confidence: tfidf.confidence,
    reasoning: tfidf.reasoning,
  };

  // 경로 3: 템플릿 휴리스틱 (실제 LLM 아님). Forge LLM을 쓰면
  // triageIssueAsync가 이 자리를 'llm' 경로로 채운다.
  const third = summarizer.summarize(input);
  const thirdPath: PathResult = {
    path: third.source === 'forge-llm' ? 'llm' : 'heuristic',
    severity: third.severity,
    category: third.category,
    // 템플릿 요약은 확률 기반이 아니므로 고정 신뢰도 0.7을 쓴다.
    confidence: 0.7,
    reasoning: third.reasoning,
    source: third.source,
  };

  const paths: PathResult[] = [rulePath, tfidfPath, thirdPath];

  // 심각도 다수결
  const severities = paths.map((p) => p.severity);
  const severityCounts = new Map<Severity, number>();
  for (const severity of severities) {
    severityCounts.set(severity, (severityCounts.get(severity) ?? 0) + 1);
  }
  const maxSeverityVotes = Math.max(...severityCounts.values());
  let agreement: TriageResult['agreement'];
  let finalSeverity: Severity;
  if (maxSeverityVotes === 3) {
    agreement = 'unanimous';
    finalSeverity = severities[0];
  } else if (maxSeverityVotes === 2) {
    agreement = 'majority';
    finalSeverity = majorityValue(severities, rulePath.severity);
  } else {
    agreement = 'split';
    finalSeverity = mostSevere(severities);
  }

  // 카테고리 다수결 (동점이면 규칙 경로를 따른다)
  const finalCategory = majorityValue(
    paths.map((p) => p.category),
    rulePath.category,
  ) as Category;

  const slaMinutes = SLA_MINUTES[finalSeverity];
  const runbook = RUNBOOKS[finalCategory] ?? RUNBOOKS['high-error-rate'];

  const votes = paths.map((p) => `${p.path}=${p.severity}(${p.category})`).join(', ');
  let finalReasoning = `3경로 비교: ${votes}. `;
  if (agreement === 'unanimous') {
    finalReasoning += `3경로 모두 ${finalSeverity}로 일치한다.`;
  } else if (agreement === 'majority') {
    finalReasoning += `다수결로 ${finalSeverity}를 최종 심각도로 선택했다.`;
  } else {
    finalReasoning +=
      `불일치(split): 3경로의 심각도가 모두 달라 다수결이 불가능하므로 ` +
      `가장 보수적인(높은) 심각도 ${finalSeverity}를 최종 선택했다.`;
  }
  if (rule.escalationReview || paths.some((p) => p.category === 'security')) {
    finalReasoning += ' 보안 이슈는 별도 격상 검토 대상이다.';
  }
  finalReasoning += ` 최종 카테고리 ${finalCategory}, SLA ${slaMinutes}분, 런북 ${runbook.split(':')[0]}.`;

  const result: TriageResult = {
    issueId: input.id,
    severity: finalSeverity,
    category: finalCategory,
    slaMinutes,
    runbook,
    paths,
    agreement,
    finalReasoning,
    ruleStatement: TRIAGE_RULE_STATEMENT,
    remediation: buildRemediation(finalCategory),
  };

  if (finalCategory === 'cost-anomaly') {
    result.finopsNote =
      'FinOps 인계: 비용 이상 탐지 — 미사용 리소스 확인, 라이트사이징 및 예약 인스턴스 검토가 필요하다. ' +
      `진단 가설(${thirdPath.path === 'llm' ? 'Forge LLM' : '템플릿 휴리스틱'}): ${third.hypothesis}`;
  }

  return result;
}

/**
 * 비동기 트라이어지. `useForgeLlm`이 true면 세 번째 경로에 Forge LLM
 * 실호출을 시도하고, 실패하면 템플릿 휴리스틱으로 폴백한다.
 * 폴백 사유는 `llmFallbackNote`로 반환한다. 기본값(false)이면
 * triageIssue()와 동일하게 템플릿 경로만 쓴다 — 과금 방지.
 */
export async function triageIssueAsync(
  input: TriageInput,
  opts?: { useForgeLlm?: boolean },
): Promise<TriageResult & { llmSource: 'template' | 'forge-llm'; llmFallbackNote?: string }> {
  if (!opts?.useForgeLlm) {
    const result = triageIssue(input);
    return { ...result, llmSource: 'template' };
  }
  const attempt = await tryForgeLlmSummary(input);
  const result = triageIssue(input, { summarize: () => attempt.summary });
  return {
    ...result,
    llmSource: attempt.usedForgeLlm ? 'forge-llm' : 'template',
    ...(attempt.usedForgeLlm ? {} : { llmFallbackNote: attempt.llmError }),
  };
}
