/**
 * TF-IDF 경로 — 가벼운 TF-IDF + 코사인 유사도 분류기.
 * Node 24 내장 기능만 사용하고 외부 ML 라이브러리는 쓰지 않는다.
 *
 * 학습 데이터는 코드 안에 작은 시드 코퍼스로 내장한다 (카테고리별 대표 문구 6개씩).
 * 외부 파일 의존이 없으므로 Forge resolver에서도 그대로 동작한다.
 *
 * 학습(trainTfIdf)과 예측(predictTfIdf)은 분리된 함수다. 예측은 상위 2개
 * 카테고리와 점수 차이(margin)를 반환하고, 그 차이로 신뢰도를 계산한다.
 */
import { tokenize, type Category } from './rule.ts';
import { CATEGORIES } from './rule.ts';

/** 카테고리별 대표 문구 (각 6개). 원본 인시던트 표현을 그대로 살렸다. */
export const SEED_CORPUS: Record<Category, string[]> = {
  'high-error-rate': [
    'HighErrorRate payments-api checkout 실패',
    'checkout-web 5xx 에러 급증 주문 실패',
    'payments-api HighErrorRate 결제 실패',
    'api-gateway 500 에러 대량 발생',
    'checkout 실패율 급증 고객 주문 불가',
    'HighErrorRate error rate 18 percent payments',
  ],
  'cpu-saturation': [
    'CPUUtilizationHigh cpu 사용률 95 포화',
    'patient-portal CPUUtilizationHigh cpu 포화',
    'cpu saturation 스케일아웃 필요 사용률 급증',
    'inventory-db CPUUtilizationHigh cpu 90',
    'video-class cpu 포화 트래픽 급증',
    'CPUUtilizationHigh cpu utilization high',
  ],
  'disk-full': [
    'DiskSpaceLow disk 디스크 부족 용량',
    'video-transcode DiskSpaceLow 디스크 공간 부족',
    'disk full 볼륨 용량 부족 로그 폭증',
    'search-api DiskSpaceLow 디스크 95 사용',
    'disk space low 볼륨 확장 필요',
    'DiskSpaceLow disk space low ebs volume',
  ],
  'db-slow-query': [
    'SlowQuery ledger-db 쿼리 지연',
    'ledger-db SlowQuery 인덱스 없는 쿼리',
    'db slow query latency p95 급증',
    'tracking-api LatencyP95High 쿼리 느림',
    'payment-db SlowQuery 커넥션 풀 포화 쿼리',
    'kyc-service LatencyP95High db 쿼리 지연',
  ],
  'cost-anomaly': [
    'CostAnomaly 비용 급증 유휴 리소스',
    'billing-api CostAnomaly 비용 이상',
    'cost anomaly 예산 초과 미사용 ec2',
    'route-optimizer CostAnomaly 비용 40 증가',
    'ads-api CostAnomaly 비용 이상 탐지',
    'FinOps cost anomaly 유휴 인스턴스 낭비',
  ],
  security: [
    'GuardDutyFinding 보안 iam 키 노출 의심',
    'api-gateway GuardDutyFinding 비정상 접근',
    'security guardduty iam 활동 이상',
    'fraud-check GuardDutyFinding 보안 알람',
    '보안 침입 의심 unauthorized 접근',
    'GuardDutyFinding security iam key 노출',
  ],
};

/**
 * 카테고리별 전형적인 심각도(사전 확률 성격). TF-IDF 경로는 텍스트만으로
 * 카테고리를 추정하므로, 심각도는 이 카테고리 사전값을 쓴다.
 * (지표 기반 심각도는 규칙 경로가 담당하고, 최종 심각도는 3경로 다수결로 정한다.)
 */
export const CATEGORY_PRIOR_SEVERITY: Record<Category, 'P1' | 'P2' | 'P3'> = {
  'high-error-rate': 'P1',
  'cpu-saturation': 'P2',
  'disk-full': 'P3',
  'db-slow-query': 'P2',
  'cost-anomaly': 'P3',
  security: 'P2',
};

export interface TfIdfModel {
  /** 토큰 -> IDF 값 (ln(N/df) + 1). */
  idf: Map<string, number>;
  /** 카테고리 -> 정규화된 중심 벡터 (토큰 -> 가중치). */
  centroids: Map<Category, Map<string, number>>;
  categories: Category[];
}

type SparseVector = Map<string, number>;

function toTfIdfVector(tokens: string[], idf: Map<string, number>): SparseVector {
  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  const vector: SparseVector = new Map();
  let normSq = 0;
  for (const [token, count] of counts) {
    // 학습 코퍼스에 없는 토큰은 IDF를 최대값(ln(N)+1)으로 취급한다.
    const weight = (count / tokens.length) * (idf.get(token) ?? Math.log(36) + 1);
    vector.set(token, weight);
    normSq += weight * weight;
  }
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vector;
  for (const [token, weight] of vector) {
    vector.set(token, weight / norm);
  }
  return vector;
}

function cosine(a: SparseVector, b: SparseVector): number {
  let dot = 0;
  for (const [token, weight] of a) {
    dot += weight * (b.get(token) ?? 0);
  }
  return dot; // 두 벡터 모두 L2 정규화되어 있으므로 내적 = 코사인 유사도
}

/** 시드 코퍼스로 TF-IDF 모델을 학습한다. */
export function trainTfIdf(corpus: Record<Category, string[]> = SEED_CORPUS): TfIdfModel {
  const docs: { category: Category; tokens: string[] }[] = [];
  for (const category of CATEGORIES) {
    for (const phrase of corpus[category]) {
      docs.push({ category, tokens: tokenize(phrase) });
    }
  }
  const totalDocs = docs.length;

  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const token of new Set(doc.tokens)) {
      df.set(token, (df.get(token) ?? 0) + 1);
    }
  }
  const idf = new Map<string, number>();
  for (const [token, count] of df) {
    idf.set(token, Math.log(totalDocs / count) + 1);
  }

  // 카테고리별 중심 벡터 = 문서 벡터들의 평균을 다시 L2 정규화한 것.
  const centroids = new Map<Category, Map<string, number>>();
  for (const category of CATEGORIES) {
    const sum: SparseVector = new Map();
    const categoryDocs = docs.filter((d) => d.category === category);
    for (const doc of categoryDocs) {
      const vector = toTfIdfVector(doc.tokens, idf);
      for (const [token, weight] of vector) {
        sum.set(token, (sum.get(token) ?? 0) + weight);
      }
    }
    for (const [token, weight] of sum) {
      sum.set(token, weight / categoryDocs.length);
    }
    let normSq = 0;
    for (const weight of sum.values()) normSq += weight * weight;
    const norm = Math.sqrt(normSq);
    if (norm > 0) {
      for (const [token, weight] of sum) sum.set(token, weight / norm);
    }
    centroids.set(category, sum);
  }

  return { idf, centroids, categories: [...CATEGORIES] };
}

/** 시드 코퍼스로 미리 학습한 기본 모델 (외부 파일 없이 바로 예측 가능). */
export const DEFAULT_MODEL: TfIdfModel = trainTfIdf();

export interface RankedCategory {
  category: Category;
  score: number;
}

export interface TfIdfPrediction {
  category: Category;
  /** 상위 2개 카테고리 (score 내림차순). */
  top2: [RankedCategory, RankedCategory];
  /** 1위와 2위 점수 차이. 클수록 확신이 크다. */
  margin: number;
  confidence: number; // 0~1
  reasoning: string;
}

/** 텍스트를 TF-IDF 코사인 유사도로 분류한다. 학습과 예측이 분리되어 있다. */
export function predictTfIdf(text: string, model: TfIdfModel = DEFAULT_MODEL): TfIdfPrediction {
  const tokens = tokenize(text);
  const inputVector = toTfIdfVector(tokens, model.idf);
  const ranked: RankedCategory[] = model.categories
    .map((category) => ({
      category,
      score: cosine(inputVector, model.centroids.get(category) ?? new Map()),
    }))
    .sort((a, b) => b.score - a.score);
  const top1 = ranked[0];
  const top2 = ranked[1] ?? { category: ranked[0].category, score: 0 };

  if (top1.score <= 0) {
    return {
      category: 'high-error-rate',
      top2: [top1, top2],
      margin: 0,
      confidence: 0.3,
      reasoning:
        'TF-IDF: 시드 코퍼스와 겹치는 토큰이 없어 카테고리를 확정할 수 없다 — 기본 카테고리(high-error-rate)로 폴백.',
    };
  }

  const margin = top1.score - top2.score;
  const confidence = Math.min(
    0.95,
    Math.max(0.05, 0.35 + top1.score * 0.45 + margin * 0.25),
  );
  return {
    category: top1.category,
    top2: [top1, top2],
    margin,
    confidence,
    reasoning:
      `TF-IDF: 1위 ${top1.category}(유사도 ${top1.score.toFixed(2)}), ` +
      `2위 ${top2.category}(유사도 ${top2.score.toFixed(2)}), 차이 ${margin.toFixed(2)}.`,
  };
}
