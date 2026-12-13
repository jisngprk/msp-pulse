/**
 * Forge LLM 요약 경로 — @forge/llm으로 Atlassian 호스팅 Claude를 호출한다.
 *
 * 상태: 코드로 구현됐으나 **라이브 미검증**이다. Forge 런타임 안에서만
 * 동작하고, 이 VM의 테스트 환경에서는 @forge/llm 호출이 실패해
 * 템플릿 휴리스틱으로 폴백한다. 배포 후 Jira 패널에서 "Forge LLM으로
 * 다시 분석" 버튼으로 직접 확인해야 한다.
 *
 * 전제·비용 (Park 승인 필요):
 * - manifest.yml에 `llm` 모듈(model: claude)이 있어야 한다. 이 모듈을
 *   추가하면 메이저 버전 업그레이드가 되어, 기존 설치 관리자의
 *   재승인이 필요하다.
 * - Forge LLM은 무료 할당량이 없고 사용량이 앱 개발자(Park)에게
 *   과금된다. 그래서 기본 트라이어지는 템플릿 휴리스틱으로 두고,
 *   Forge LLM은 사용자가 버튼을 눌러 명시적으로 요청할 때만 호출한다.
 *   (resolver의 triageIssue payload `useForgeLlm: true`일 때만)
 *
 * 안전장치: 모델 응답은 반드시 JSON만 파싱하고, 카테고리·심각도를
 * 허용 목록으로 검증한다. 파싱·검증·호출 실패 시에는 조용히
 * 템플릿 요약으로 폴백하고 `source: 'template'`, `llmError`에
 * 사유를 남긴다. 모델이 이상한 값을 내도 엔진이 이상한 판정을
 * 내지 않는다.
 */
import { defaultSummarizer, type LlmInput, type LlmSummary } from './llm.ts';
import type { Category, Severity } from './rule.ts';

export const FORGE_LLM_MODEL = 'claude-sonnet-4-20250514';

const VALID_SEVERITIES: Severity[] = ['P1', 'P2', 'P3'];
const VALID_CATEGORIES: Category[] = [
  'high-error-rate',
  'cpu-saturation',
  'disk-full',
  'db-slow-query',
  'cost-anomaly',
  'security',
];

/** 모델 응답에서 텍스트만 뽑는다. content가 문자열이거나 파트 배열일 수 있다. */
export function extractChatText(response: unknown): string {
  const res = response as { choices?: Array<{ message?: { content?: unknown } }> } | null;
  const content = res?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text: unknown }).text ?? '');
        }
        return '';
      })
      .join('');
  }
  return '';
}

/** 모델이 낸 JSON을 검증해 LlmSummary로 바꾼다. 실패하면 null. */
export function parseForgeLlmJson(text: string): LlmSummary | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as Record<string, unknown>;
    const severity = parsed.severity;
    const category = parsed.category;
    const hypothesis = parsed.hypothesis;
    const suggestions = parsed.suggestions;
    if (
      typeof severity !== 'string' ||
      !VALID_SEVERITIES.includes(severity as Severity) ||
      typeof category !== 'string' ||
      !VALID_CATEGORIES.includes(category as Category) ||
      typeof hypothesis !== 'string' ||
      hypothesis.length === 0 ||
      !Array.isArray(suggestions) ||
      suggestions.length !== 2 ||
      suggestions.some((s) => typeof s !== 'string' || s.length === 0)
    ) {
      return null;
    }
    return {
      hypothesis,
      suggestions: suggestions as string[],
      severity: severity as Severity,
      category: category as Category,
      reasoning: `Forge LLM (${FORGE_LLM_MODEL}) 분석: "${hypothesis}"`,
      source: 'forge-llm',
    };
  } catch {
    return null;
  }
}

function buildPrompt(input: LlmInput): string {
  return [
    '당신은 MSP 온콜 트라이어지 분석가다. 아래 Jira 인시던트를 보고 JSON만 답하라.',
    '다른 텍스트, 마크다운, 설명을 덧붙이지 마라.',
    `요약: ${input.summary}`,
    `서비스: ${input.service}`,
    `알람: ${input.alarmName}`,
    `에러율: ${input.errorRatePct}%`,
    `영향 사용자: ${input.affectedUsers}명`,
    `설명: ${input.description ?? '(없음)'}`,
    'JSON 스키마: {"hypothesis": "진단 가설 1문장", "suggestions": ["자가치유 제안 1", "자가치유 제안 2"], "severity": "P1|P2|P3", "category": "high-error-rate|cpu-saturation|disk-full|db-slow-query|cost-anomaly|security"}',
    'severity 기준: 에러율 10% 이상 또는 영향 10,000명 이상이면 P1, 에러율 3% 이상 또는 영향 1,500명 이상이면 P2, 그 외 P3. 보안 키워드가 있으면 P2 이상을 검토하라.',
  ].join('\n');
}

export interface ForgeLlmAttempt {
  summary: LlmSummary;
  /** Forge LLM 실호출이 성공했으면 true, 템플릿 폴백이면 false. */
  usedForgeLlm: boolean;
  /** 폴백 사유 (usedForgeLlm이 false일 때만). */
  llmError?: string;
}

/**
 * Forge LLM으로 요약을 시도하고, 실패하면 템플릿으로 폴백한다.
 * Forge 런타임 밖(로컬 테스트, Node)에서는 @forge/llm import 자체가
 * 실패하므로 항상 폴백한다 — 이것이 테스트에서 확인하는 동작이다.
 */
export async function tryForgeLlmSummary(input: LlmInput): Promise<ForgeLlmAttempt> {
  try {
    const { chat } = await import('@forge/llm');
    const response = await chat({
      model: FORGE_LLM_MODEL,
      messages: [
        {
          role: 'system',
          content: '당신은 MSP 인시던트 트라이어지 분석가다. JSON만 답한다.',
        },
        { role: 'user', content: buildPrompt(input) },
      ],
      temperature: 0.2,
      max_completion_tokens: 500,
    });
    const parsed = parseForgeLlmJson(extractChatText(response));
    if (!parsed) {
      return {
        summary: defaultSummarizer.summarize(input),
        usedForgeLlm: false,
        llmError: 'Forge LLM 응답을 파싱·검증하지 못해 템플릿으로 폴백했다.',
      };
    }
    return { summary: parsed, usedForgeLlm: true };
  } catch (err) {    return {
      summary: defaultSummarizer.summarize(input),
      usedForgeLlm: false,
      llmError: `Forge LLM 호출 실패(${err instanceof Error ? err.message : '알 수 없는 오류'}) — 템플릿으로 폴백했다.`,
    };
  }
}
