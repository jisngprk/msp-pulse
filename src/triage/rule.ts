/**
 * 규칙 경로 (rule path) — 원본 `aws-msp/app/agents.py`의 `severity_for`와
 * 카테고리 키워드 분류를 TypeScript로 포팅한 것.
 *
 * 원본과의 차이 1가지 (지시사항 반영):
 * - 원본은 category가 "security"이면 무조건 P2를 반환했다.
 *   여기서는 보안이라고 P2로 고정하지 않고, 에러율/영향 사용자 지표대로
 *   심각도를 계산한 뒤 `escalationReview: true`로 "별도 격상 검토" 대상임을
 *   reasoning에 명시한다.
 */

export type Severity = 'P1' | 'P2' | 'P3';

export type Category =
  | 'high-error-rate'
  | 'cpu-saturation'
  | 'disk-full'
  | 'db-slow-query'
  | 'cost-anomaly'
  | 'security';

export const CATEGORIES: Category[] = [
  'high-error-rate',
  'cpu-saturation',
  'disk-full',
  'db-slow-query',
  'cost-anomaly',
  'security',
];

/** SLA (분): 원본 data.py 기준 P1 15분 / P2 60분 / P3 240분. */
export const SLA_MINUTES: Record<Severity, number> = { P1: 15, P2: 60, P3: 240 };

export interface RuleInput {
  summary: string;
  service: string;
  alarmName: string;
  category?: string;
  errorRatePct: number;
  affectedUsers: number;
  description?: string;
}

/**
 * 토큰화: camelCase 경계를 분리한 뒤 소문자화하고 영숫자/한글 토큰만 추출한다.
 * 예: "HighErrorRate" -> ["high", "error", "rate"], "SlowQuery" -> ["slow", "query"].
 */
export function tokenize(text: string): string[] {
  const spaced = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return spaced.toLowerCase().match(/[a-z0-9가-힣]+/g) ?? [];
}

function normalize(text: string): string {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase();
}

const CATEGORY_KEYWORDS: Record<Category, string[]> = {
  'high-error-rate': [
    'high error rate', 'higherrorrate', 'error', '5xx', '500',
    '에러', '실패', 'failure', 'checkout', 'payments', '결제',
  ],
  'cpu-saturation': ['cpu', 'utilization', 'saturation', '포화', '사용률'],
  'disk-full': ['disk', 'disk space low', '디스크', 'volume', '볼륨', '용량'],
  'db-slow-query': [
    'slow query', 'slowquery', 'slow', 'latency', 'p95',
    '쿼리', 'ledger', '지연', 'database', 'rds',
  ],
  'cost-anomaly': ['cost', 'anomaly', '비용', 'billing', '청구', '예산', 'budget'],
  'security': [
    'guard duty', 'guardduty', 'security', '보안',
    'iam', '침입', 'unauthorized', 'suspicious',
  ],
};

/** 동점 시 우선순위 (보안 키워드가 있으면 보안을 우선한다). */
const TIE_BREAK: Category[] = [
  'security',
  'high-error-rate',
  'db-slow-query',
  'cpu-saturation',
  'disk-full',
  'cost-anomaly',
];

export interface KeywordClassification {
  category: Category | null;
  matched: string[];
  scores: Record<Category, number>;
}

/** 키워드 매칭으로 카테고리를 추론한다. 매칭이 없으면 category는 null이다. */
export function classifyCategoryByKeywords(text: string): KeywordClassification {
  const normalized = normalize(text);
  const scores = {} as Record<Category, number>;
  const matchedByCategory = {} as Record<Category, string[]>;
  for (const category of CATEGORIES) {
    const matched = CATEGORY_KEYWORDS[category].filter((kw) => normalized.includes(kw));
    scores[category] = matched.length;
    matchedByCategory[category] = matched;
  }
  const bestScore = Math.max(...CATEGORIES.map((c) => scores[c]));
  if (bestScore === 0) {
    return { category: null, matched: [], scores };
  }
  const winners = TIE_BREAK.filter((c) => scores[c] === bestScore);
  const category = winners[0];
  return { category, matched: matchedByCategory[category], scores };
}

export function isValidCategory(value: string | undefined): value is Category {
  return value !== undefined && (CATEGORIES as string[]).includes(value);
}

export interface RuleSeverity {
  severity: Severity;
  /** 보안 이슈는 별도 격상 검토 대상이라는 표시 (P2로 고정하지 않는다). */
  escalationReview: boolean;
}

/**
 * 원본 severity_for 포팅 (security P2 고정만 제외).
 * - 에러율 >= 10% 또는 영향 사용자 >= 10,000명 -> P1
 * - 에러율 >= 3% 또는 영향 사용자 >= 1,500명 -> P2
 * - 그 외 -> P3
 */
export function severityForRule(
  errorRatePct: number,
  affectedUsers: number,
  category: Category,
): RuleSeverity {
  let severity: Severity;
  if (errorRatePct >= 10 || affectedUsers >= 10000) {
    severity = 'P1';
  } else if (errorRatePct >= 3 || affectedUsers >= 1500) {
    severity = 'P2';
  } else {
    severity = 'P3';
  }
  return { severity, escalationReview: category === 'security' };
}

export interface RuleClassification {
  severity: Severity;
  category: Category;
  confidence: number; // 0~1
  reasoning: string;
  escalationReview: boolean;
}

/**
 * 규칙 경로 분류: 입력 카테고리(알람이 이미 알고 있는 정답)가 있으면 우선하고,
 * 없으면 키워드 매칭으로 추론한다. 설명이 비어 있어도 알람명/서비스/요약만으로 동작한다.
 */
export function ruleClassify(input: RuleInput): RuleClassification {
  const text = [input.summary, input.alarmName, input.service, input.description ?? ''].join(' ');
  const keyword = classifyCategoryByKeywords(text);
  const given = isValidCategory(input.category) ? input.category : undefined;

  let category: Category;
  let confidence: number;
  let basis: string;
  if (given && keyword.category === given) {
    category = given;
    confidence = 0.95;
    basis = '입력 카테고리와 키워드 일치';
  } else if (given && keyword.category !== null) {
    category = given;
    confidence = 0.8;
    basis = `입력 카테고리(${given}) 우선 적용 (키워드는 ${keyword.category} 지목)`;
  } else if (given) {
    category = given;
    confidence = 0.8;
    basis = '입력 카테고리 사용 (키워드 매칭 없음)';
  } else if (keyword.category !== null) {
    category = keyword.category;
    confidence = 0.85;
    basis = `키워드 매칭(${keyword.matched.join(', ')})`;
  } else {
    category = 'high-error-rate';
    confidence = 0.5;
    basis = '키워드 매칭 없음 — 기본 카테고리(high-error-rate)로 폴백';
  }

  const { severity, escalationReview } = severityForRule(
    input.errorRatePct,
    input.affectedUsers,
    category,
  );
  let reasoning =
    `규칙: 에러율 ${input.errorRatePct}% / 영향 ${input.affectedUsers}명 → ${severity} ` +
    `(에러율 ≥10% 또는 영향 ≥10,000명 → P1, ≥3% 또는 ≥1,500명 → P2, 그 외 P3). ${basis}.`;
  if (escalationReview) {
    reasoning += ' 보안 이슈는 P2로 고정하지 않고 별도 격상 검토 대상이다.';
  }
  return { severity, category, confidence, reasoning, escalationReview };
}
