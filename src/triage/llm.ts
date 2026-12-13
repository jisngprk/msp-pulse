/**
 * 템플릿 휴리스틱 요약 경로 — 실제 LLM 호출을 하지 않는다.
 *
 * 이 파일의 기본 구현(TemplateSummarizer)은 결정적 템플릿 요약이다.
 * "LLM"이라는 표현을 쓰지 않는다. 실제 LLM이 필요하면
 * src/triage/forgeLlm.ts의 ForgeLlmSummarizer(@forge/llm, Atlassian 호스팅
 * Claude)를 쓰고, 그 경우에만 패널에 "Forge LLM"으로 표시한다.
 * Forge LLM은 개발자 과금(무료 할당 없음) + manifest `llm` 모듈이
 * 메이저 버전 업그레이드를 유발하므로, 기본 경로는 템플릿이다.
 * 엔진(`engine.ts`)은 LlmSummarizer 인터페이스에만 의존한다.
 */
import { classifyCategoryByKeywords, isValidCategory, type Category, type Severity } from './rule.ts';

export interface LlmInput {
  summary: string;
  service: string;
  alarmName: string;
  category?: string;
  errorRatePct: number;
  affectedUsers: number;
  description?: string;
}

/** 요약 결과. `source`가 'template'이면 실제 LLM이 아니고, 'forge-llm'이면 @forge/llm 실호출이다. */
export interface LlmSummary {
  /** 진단 가설 1개. */
  hypothesis: string;
  /** 자가치유 제안 2개. */
  suggestions: string[];
  /** 서술(내러티브) 기반 심각도 추정. 지표 기반 규칙 경로와 다를 수 있다. */
  severity: Severity;
  category: Category;
  reasoning: string;
  /** 이 요약이 어디서 왔는지. 패널은 이 값을 그대로 표시한다. */
  source: 'template' | 'forge-llm';
}

/**
 * 요약 연동 지점. 실제 LLM 구현체(ForgeLlmSummarizer)도 이 인터페이스만
 * 구현하면 된다. 단, Forge LLM 구현체는 동기 summarize()가 아니라
 * summarizeAsync()를 쓴다 — 네트워크 호출이라 동기일 수 없기 때문이다.
 * 자세한 것은 src/triage/forgeLlm.ts 참조.
 */
export interface LlmSummarizer {
  summarize(input: LlmInput): LlmSummary;
}

/** 원본 `aws-msp/app/agents.py` diagnosis_agent의 카테고리별 가설을 포팅한 것. */
export const HYPOTHESES: Record<Category, string> = {
  'high-error-rate': '최근 배포 후 에러 급증 — 롤백 후보 1순위',
  'cpu-saturation': '트래픽 급증 + 라이트사이징 누락 — 스케일아웃 후보',
  'disk-full': '로그 폭증으로 디스크 포화 — 로테이션/정리 후보',
  'db-slow-query': '인덱스 없는 쿼리 + 커넥션 풀 포화',
  'cost-anomaly': '유휴 리소스 급증 — FinOps 에이전트에 인계',
  security: '비정상 IAM 활동 — 키 노출 여부 확인 필요',
};

/** 카테고리별 자가치유 제안 (각 2개). */
export const LLM_SUGGESTIONS: Record<Category, [string, string]> = {
  'high-error-rate': [
    '비정상 태스크를 재시작한 뒤 에러율 추이를 5분간 관찰한다',
    '최근 배포가 원인으로 보이면 마지막 배포 롤백을 검토한다',
  ],
  'cpu-saturation': [
    '레플리카 1개를 스케일아웃해 부하를 분산한다',
    '핫 쿼리와 트래픽 급증 원인을 확인한다',
  ],
  'disk-full': [
    '로그 로테이션을 실행하고 오래된 스냅샷을 정리한다',
    '볼륨 사용량 추이를 확인하고 확장 여부를 검토한다',
  ],
  'db-slow-query': [
    '슬로우 쿼리 로그에서 인덱스 누락 쿼리를 찾는다',
    '커넥션 풀 사용량을 확인하고 쿼리 캐시를 정리한다',
  ],
  'cost-anomaly': [
    '미사용 EC2/EBS를 확인하고 FinOps 에이전트에 인계한다',
    '유휴 인스턴스 라이트사이징을 검토한다',
  ],
  security: [
    'IAM 키 노출 여부를 확인하고 의심 키 비활성화를 검토한다',
    'GuardDuty finding 상세를 확인하고 의심 노드를 격리한다',
  ],
};

/**
 * 서술 기반 심각도 추정 (mock).
 * 규칙 경로와 달리 원시 지표(에러율 수치) 대신, 텍스트에 드러난 긴급성과
 * 영향 사용자 수를 본다. 그래서 지표와 서술이 어긋나는 입력에서는
 * 규칙 경로와 다른 심각도를 낼 수 있고, 그 불일치가 3경로 비교의 재료가 된다.
 * - 영향 사용자 ≥ 10,000명 → P1
 * - 장애/중단/결제 실패 서술 + 영향 ≥ 1,000명 → P1
 * - 보안 키워드 → P2 (격상 검토 대상)
 * - 에러/느림/지연/포화 서술 + 영향 ≥ 1,500명 → P2
 * - 그 외 → P3
 */
export function mockSeverityFromNarrative(input: LlmInput, text: string): Severity {
  const lower = text.toLowerCase();
  const outage = /(장애|중단|다운|outage|결제 실패|주문 불가|서비스 중단)/.test(lower);
  const securityKw = /(보안|security|guardduty|iam|침입|unauthorized)/.test(lower);
  const perfKw = /(에러|error|느림|slow|지연|latency|포화|cpu|5xx)/.test(lower);
  if (input.affectedUsers >= 10000) return 'P1';
  if (outage && input.affectedUsers >= 1000) return 'P1';
  if (securityKw) return 'P2';
  if (perfKw && input.affectedUsers >= 1500) return 'P2';
  if (input.affectedUsers >= 1500) return 'P2';
  return 'P3';
}

/** 결정적 템플릿 요약 — 실제 LLM 호출을 하지 않는다. */
export class TemplateSummarizer implements LlmSummarizer {
  summarize(input: LlmInput): LlmSummary {
    const text = [input.summary, input.alarmName, input.service, input.description ?? ''].join(' ');
    const given = isValidCategory(input.category) ? input.category : undefined;
    const keyword = classifyCategoryByKeywords(text);
    const category: Category = given ?? keyword.category ?? 'high-error-rate';
    const severity = mockSeverityFromNarrative(input, text);
    const hypothesis = HYPOTHESES[category];
    const suggestions = [...LLM_SUGGESTIONS[category]];
    const reasoning =
      `템플릿 휴리스틱 (실제 LLM 아님): "${hypothesis}" — ` +
      `서술 기반 심각도 ${severity}(영향 ${input.affectedUsers}명, ` +
      `에러율 ${input.errorRatePct}%). ` +
      `실제 LLM 분석은 "Forge LLM으로 다시 분석" 버튼(개발자 과금)으로만 한다.`;
    return { hypothesis, suggestions, severity, category, reasoning, source: 'template' };
  }
}

/** 구 이름. 하위 호환용 별칭 — 새 코드는 TemplateSummarizer를 쓴다. */
export { TemplateSummarizer as MockLlmSummarizer };

/** 기본 요약기 (템플릿 휴리스틱). 엔진은 이 인스턴스를 기본값으로 쓴다. */
export const defaultSummarizer: LlmSummarizer = new TemplateSummarizer();
