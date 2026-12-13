// MSP Pulse 모의 데이터.
// MSP Pulse 합성 인시던트 20건 중 6건을 Jira 이슈 형태로 변환한 것이다.
// 실제 Jira 데이터 연동 지점: src/frontend/index.tsx의 invoke('getIssueContext')와
// src/resolvers/index.ts의 getIssueContext()를 실제 Jira API 조회로 교체할 것.

export type Severity = 'P1' | 'P2' | 'P3' | 'P4';

export interface MockJiraIssue {
  key: string;
  incidentId: string;
  summary: string;
  description: string;
  /**
   * Jira 이슈 자체에는 심각도 필드가 없다. 심각도는 트라이어지 결과로 정한다.
   * 모의 이슈는 예시 심각도를 들고 있고, 실제 Jira에서 불러온 이슈는
   * severity가 없어(미판정) 프론트에서 트라이어지 결과를 참조한다.
   */
  severity?: Severity;
  status: string;
  service: string;
  labels: string[];
  reporter: string;
  assignee?: string;
  created: string;
  /** true면 합성 모의 데이터, false면 실제 Jira에서 불러온 이슈. */
  isMock: boolean;
}

export interface SimilarIssue {
  key: string;
  summary: string;
  similarity: number; // 0~1
  resolution: string;
  assignee: string;
}

export interface PastDecision {
  id: string;
  title: string;
  decidedBy: string;
  outcome: string;
}

export interface SelfHealAction {
  id: string;
  title: string;
  kind: 'safe' | 'destructive';
  /** safe: 자동 적용 '제안'만 가능 — Forge가 직접 실행하지 않음 / destructive: 승인 대기 필수 */
  status: 'auto-applied' | 'awaiting-approval' | 'proposed' | 'approval-requested' | 'approved' | 'declined';
  detail: string;
}

export interface FinOpsSummary {
  service: string;
  monthToDateUsd: number;
  anomalyUsd: number;
  topCostDriver: string;
  recommendation: string;
}

/** MSP Pulse 합성 인시던트 20건 중 Jira 이슈 형태로 변환한 6건. */
export const MOCK_INCIDENTS: MockJiraIssue[] = [
  {
    key: 'MSP-101',
    incidentId: 'INC-001',
    summary: '[payments-api] 결제 승인 지연 및 타임아웃 급증',
    description:
      'payments-api의 결제 승인 p95 지연이 200ms에서 4.2s로 급증하고 타임아웃이 발생하고 있다. PG사 연동 구간에서 502가 간헐적으로 관측된다.',
    severity: 'P1',
    status: 'In Progress',
    service: 'payments-api',
    labels: ['payments', 'p1', 'latency'],
    reporter: 'oncall-msp',
    assignee: 'mina.cho',
    created: '2026-12-10T09:12:00+09:00',
    isMock: true,
  },
  {
    key: 'MSP-102',
    incidentId: 'INC-002',
    summary: '[auth-service] 로그인 실패율 상승 (토큰 갱신 오류)',
    description:
      'auth-service에서 토큰 갱신 실패가 증가해 로그인 실패율이 평시 0.2%에서 6.8%로 상승했다. 리프레시 토큰 저장소 응답 지연이 원인으로 의심된다.',
    severity: 'P2',
    status: 'To Do',
    service: 'auth-service',
    labels: ['auth', 'login'],
    reporter: 'oncall-msp',
    created: '2026-12-10T08:40:00+09:00',
    isMock: true,
  },
  {
    key: 'MSP-103',
    incidentId: 'INC-003',
    summary: '[orders-db] 복제본(replica) 랙 증가로 조회 지연',
    description:
      'orders-db 복제본 랙이 45초까지 증가해 주문 조회 API가 오래된 데이터를 반환하거나 타임아웃되고 있다. 쓰기 폭증 시간대와 겹친다.',
    severity: 'P2',
    status: 'In Progress',
    service: 'orders-db',
    labels: ['database', 'replication'],
    reporter: 'oncall-msp',
    assignee: 'jun.park',
    created: '2026-12-09T22:05:00+09:00',
    isMock: true,
  },
  {
    key: 'MSP-108',
    incidentId: 'INC-008',
    summary: '[cdn-cache] 캐시 적중률 급락으로 원본 부하 급증',
    description:
      'CDN 캐시 적중률이 92%에서 61%로 떨어져 원본 서버 CPU가 85%를 넘었다. 캐시 키 규칙 변경 이후 패턴이 바뀐 것으로 보인다.',
    severity: 'P3',
    status: 'To Do',
    service: 'cdn-cache',
    labels: ['cache', 'cdn'],
    reporter: 'oncall-msp',
    created: '2026-12-09T17:30:00+09:00',
    isMock: true,
  },
  {
    key: 'MSP-109',
    incidentId: 'INC-009',
    summary: '[보안] IAM 접근 키 유출 의심 — 비정상 지역 로그인',
    description:
      '평소 사용하지 않던 지역에서 IAM 접근 키로 로그인 시도가 관측됐다. 키가 유출됐을 가능성이 있어 즉시 비활성화 검토가 필요하다.',
    severity: 'P1',
    status: 'To Do',
    service: 'iam-security',
    labels: ['security', 'iam', 'p1'],
    reporter: 'security-bot',
    created: '2026-12-10T07:55:00+09:00',
    isMock: true,
  },
  {
    key: 'MSP-110',
    incidentId: 'INC-010',
    summary: '[비용 이상] EC2 지출 전일 대비 3.2배 급증',
    description:
      'EC2 지출이 전일 대비 3.2배 급증했다. 특정 Auto Scaling 그룹의 인스턴스 수가 급증했고, 스팟 중단 후 온디맨드로 전환된 흔적이 있다.',
    severity: 'P2',
    status: 'To Do',
    service: 'billing',
    labels: ['finops', 'cost-anomaly'],
    reporter: 'finops-bot',
    created: '2026-12-10T06:20:00+09:00',
    isMock: true,
  },
];

/** INC-001(payments-api P1) 기준 유사 이슈 — Teamwork Graph 모의 반환값이 아니라
 *  Jira에 닿지 않을 때만 쓰는 폴백 예시 데이터다. 유사도도 합성값이다. */
export const MOCK_SIMILAR_ISSUES: SimilarIssue[] = [
  {
    key: 'MSP-087',
    summary: '[payments-api] PG 타임아웃으로 결제 승인 실패',
    similarity: 0.91,
    resolution: 'PG 타임아웃을 3s에서 8s로 상향하고 재시도 정책을 지수 백오프로 변경해 해결',
    assignee: 'mina.cho',
  },
  {
    key: 'MSP-064',
    summary: '[payments-api] 승인 지연 — 커넥션 풀 고갈',
    similarity: 0.78,
    resolution: '커넥션 풀을 50에서 200으로 증설하고 유휴 커넥션 정리 주기를 단축해 해결',
    assignee: 'mina.cho',
  },
  {
    key: 'MSP-041',
    summary: '[checkout-api] 결제 직전 단계 지연',
    similarity: 0.62,
    resolution: '다운스트림 타임아웃 설정 불일치를 수정하고 서킷 브레이커를 도입해 해결',
    assignee: 'jun.park',
  },
];

export const MOCK_DECISIONS: PastDecision[] = [
  {
    id: 'DEC-012',
    title: '결제 경로 타임아웃은 PG SLA에 맞춰 8s로 통일한다',
    decidedBy: 'mina.cho',
    outcome: '이후 동일 유형 인시던트 재발률 40% 감소 (합성 예시 — 실측값 아님)',
  },
  {
    id: 'DEC-009',
    title: 'P1 결제 장애 시에는 즉시 PG 우회 경로를 활성화한다',
    decidedBy: 'oncall-msp',
    outcome: '평균 복구 시간(MTTR) 38분에서 19분으로 단축 (합성 예시 — 실측값 아님)',
  },
];

export const MOCK_SELF_HEAL_ACTIONS: SelfHealAction[] = [
  {
    id: 'SH-01',
    title: 'payments-api Pod 재시작 (롤링)',
    kind: 'safe',
    status: 'proposed',
    detail: '안전 액션 제안 — 예시일 뿐 실제 적용 기록이 없습니다. Forge에서 Pod 재시작을 직접 실행하지 않습니다.',
  },
  {
    id: 'SH-02',
    title: 'CDN 캐시 무효화 (결제 정적 자산)',
    kind: 'safe',
    status: 'proposed',
    detail: '안전 액션 제안 — 예시일 뿐 실제 적용 기록이 없습니다. Forge에서 캐시 무효화를 직접 실행하지 않습니다.',
  },
  {
    id: 'SH-03',
    title: 'PG 트래픽 차단 (502가 지속되는 PG 노드)',
    kind: 'destructive',
    status: 'awaiting-approval',
    detail: '파괴적 액션: 승인 대기 중. 승인 없이는 실행하지 않는다.',
  },
  {
    id: 'SH-04',
    title: '유출 의심 IAM 접근 키 비활성화 (INC-009)',
    kind: 'destructive',
    status: 'awaiting-approval',
    detail: '파괴적 액션: 승인 대기 중. 키 소유자 확인 후 승인해야 한다.',
  },
];

export const MOCK_FINOPS: FinOpsSummary = {
  service: 'payments-api',
  monthToDateUsd: 4820,
  anomalyUsd: 1260,
  topCostDriver: 'EC2 온디맨드 전환 (스팟 중단 후)',
  recommendation: '스팟 용량 재확보 후 온디맨드 비중을 낮추고, Auto Scaling 최대치를 임시로 20% 낮출 것',
};

/** 패널 기본 표시 이슈: INC-001 payments-api P1. */
export const DEFAULT_ISSUE: MockJiraIssue = MOCK_INCIDENTS[0];
