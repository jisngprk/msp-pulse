/**
 * 시드 데이터 — 원본 `aws-msp/app/data.py`의 합성 인시던트 20건 중 12건을
 * Jira 이슈 형태로 변환한 것 + 런북 맵(RUNBOOKS) 포팅.
 * 실제 고객 데이터가 아니다. 데모/테스트용으로만 사용한다.
 */
import type { Category } from './rule.ts';
import type { TriageInput } from './engine.ts';

/** 원본 RUNBOOKS 포팅. */
export const RUNBOOKS: Record<Category, string> = {
  'high-error-rate': 'RB-101: 에러율 급증 — 트래픽 확인 → 배포 롤백 검토 → 태스크 재시작 → 노드 드레인',
  'cpu-saturation': 'RB-102: CPU 포화 — 스케일아웃 → 핫 쿼리 확인 → 라이트사이징 검토',
  'disk-full': 'RB-103: 디스크 부족 — 로그 로테이션 → 오래된 스냅샷 정리 → 볼륨 확장',
  'db-slow-query': 'RB-104: DB 느린 쿼리 — 슬로우 쿼리 로그 → 인덱스 확인 → 커넥션 풀 확인',
  'cost-anomaly': 'RB-201: 비용 이상 — 미사용 리소스 확인 → 라이트사이징 → 예약 인스턴스 검토',
  security: 'RB-301: 보안 알람 — IAM 키 노출 확인 → 키 비활성화 → GuardDuty 확인',
};

export interface SeedJiraIssue {
  key: string;
  summary: string;
  description: string;
  service: string;
  alarmName: string;
  category: Category;
  errorRatePct: number;
  affectedUsers: number;
}

/**
 * 원본 _SEED 앞 12건 (INC-001 ~ INC-012)을 Jira 이슈 형태로 변환한 것.
 * key는 MSP-1 ~ MSP-12, 원본 incident id는 INC-001 ~ INC-012에 대응한다.
 */
export const SEED_JIRA_ISSUES: SeedJiraIssue[] = [
  {
    key: 'MSP-1',
    summary: '[payments-api] HighErrorRate — checkout 결제 실패 급증',
    description:
      'payments-api에서 checkout 결제 실패가 급증하고 있다. 에러율 18.4%, 영향 사용자 12400명. 최근 배포 후 에러 급증이 의심된다.',
    service: 'payments-api',
    alarmName: 'HighErrorRate',
    category: 'high-error-rate',
    errorRatePct: 18.4,
    affectedUsers: 12400,
  },
  {
    key: 'MSP-2',
    summary: '[checkout-web] HighErrorRate — 주문 실패 증가',
    description:
      'checkout-web에서 주문 실패가 증가하고 있다. 에러율 9.7%, 영향 사용자 8300명. 5xx 에러가 간헐적으로 발생한다.',
    service: 'checkout-web',
    alarmName: 'HighErrorRate',
    category: 'high-error-rate',
    errorRatePct: 9.7,
    affectedUsers: 8300,
  },
  {
    key: 'MSP-3',
    summary: '[tracking-api] LatencyP95High — 조회 지연',
    description:
      'tracking-api 조회 지연이 발생하고 있다. 에러율 4.2%, 영향 사용자 2100명. 슬로우 쿼리로 p95 지연이 급증했다.',
    service: 'tracking-api',
    alarmName: 'LatencyP95High',
    category: 'db-slow-query',
    errorRatePct: 4.2,
    affectedUsers: 2100,
  },
  {
    key: 'MSP-4',
    summary: '[patient-portal] CPUUtilizationHigh — CPU 포화',
    description:
      'patient-portal CPU 사용률이 95%까지 올라 포화 상태다. 에러율 2.1%, 영향 사용자 950명. 트래픽 급증이 원인으로 보인다.',
    service: 'patient-portal',
    alarmName: 'CPUUtilizationHigh',
    category: 'cpu-saturation',
    errorRatePct: 2.1,
    affectedUsers: 950,
  },
  {
    key: 'MSP-5',
    summary: '[ledger-db] SlowQuery — 쿼리 지연',
    description:
      'ledger-db에서 슬로우 쿼리가 발생하고 있다. 에러율 6.8%, 영향 사용자 5400명. 인덱스 없는 쿼리와 커넥션 풀 포화가 의심된다.',
    service: 'ledger-db',
    alarmName: 'SlowQuery',
    category: 'db-slow-query',
    errorRatePct: 6.8,
    affectedUsers: 5400,
  },
  {
    key: 'MSP-6',
    summary: '[video-transcode] DiskSpaceLow — 디스크 부족',
    description:
      'video-transcode 디스크 공간이 부족하다. 에러율 1.2%, 영향 사용자 300명. 로그 폭증으로 볼륨 용량이 거의 찼다.',
    service: 'video-transcode',
    alarmName: 'DiskSpaceLow',
    category: 'disk-full',
    errorRatePct: 1.2,
    affectedUsers: 300,
  },
  {
    key: 'MSP-7',
    summary: '[inventory-db] CPUUtilizationHigh — CPU 포화',
    description:
      'inventory-db CPU 사용률이 높아 포화 상태다. 에러율 7.9%, 영향 사용자 4100명. 핫 쿼리 확인이 필요하다.',
    service: 'inventory-db',
    alarmName: 'CPUUtilizationHigh',
    category: 'cpu-saturation',
    errorRatePct: 7.9,
    affectedUsers: 4100,
  },
  {
    key: 'MSP-8',
    summary: '[lms-web] HighErrorRate — 수강 신청 실패',
    description:
      'lms-web에서 수강 신청 실패가 급증하고 있다. 에러율 12.3%, 영향 사용자 6800명. 최근 배포 후 에러 급증이 의심된다.',
    service: 'lms-web',
    alarmName: 'HighErrorRate',
    category: 'high-error-rate',
    errorRatePct: 12.3,
    affectedUsers: 6800,
  },
  {
    key: 'MSP-9',
    summary: '[api-gateway] GuardDutyFinding — 보안 알람',
    description:
      'api-gateway에서 GuardDuty 보안 알람이 발생했다. 비정상 IAM 활동이 탐지되었다. 에러율 0.4%, 영향 사용자 120명. 키 노출 여부를 확인해야 한다.',
    service: 'api-gateway',
    alarmName: 'GuardDutyFinding',
    category: 'security',
    errorRatePct: 0.4,
    affectedUsers: 120,
  },
  {
    key: 'MSP-10',
    summary: '[route-optimizer] CostAnomaly — 비용 급증',
    description:
      'route-optimizer 비용이 이상 급증했다. 에러율 0.0%, 영향 사용자 0명. 유휴 리소스 급증으로 FinOps 검토가 필요하다.',
    service: 'route-optimizer',
    alarmName: 'CostAnomaly',
    category: 'cost-anomaly',
    errorRatePct: 0,
    affectedUsers: 0,
  },
  {
    key: 'MSP-11',
    summary: '[kyc-service] LatencyP95High — 본인확인 지연',
    description:
      'kyc-service 본인확인 지연이 발생하고 있다. 에러율 3.3%, 영향 사용자 1800명. DB 쿼리 지연이 원인으로 보인다.',
    service: 'kyc-service',
    alarmName: 'LatencyP95High',
    category: 'db-slow-query',
    errorRatePct: 3.3,
    affectedUsers: 1800,
  },
  {
    key: 'MSP-12',
    summary: '[search-api] DiskSpaceLow — 디스크 부족',
    description:
      'search-api 디스크 공간이 부족하다. 에러율 0.9%, 영향 사용자 450명. 오래된 스냅샷 정리가 필요하다.',
    service: 'search-api',
    alarmName: 'DiskSpaceLow',
    category: 'disk-full',
    errorRatePct: 0.9,
    affectedUsers: 450,
  },
];

/** 시드 Jira 이슈를 트라이어지 입력으로 변환한다. */
export function toTriageInput(issue: SeedJiraIssue): TriageInput {
  return {
    id: issue.key,
    summary: issue.summary,
    service: issue.service,
    alarmName: issue.alarmName,
    category: issue.category,
    errorRatePct: issue.errorRatePct,
    affectedUsers: issue.affectedUsers,
    description: issue.description,
  };
}
