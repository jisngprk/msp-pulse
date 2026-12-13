/**
 * 자가치유(Remediation) — 원본 `aws-msp/app/agents.py`의 REMEDIATION_PLANS와
 * SAFE_ACTIONS / BLOCKED_ACTIONS를 TypeScript로 포팅한 것.
 *
 * 안전 규칙 (원본과 동일 + SAFE 집합 이중 확인):
 * - autoApplied = auto && SAFE_ACTIONS에 포함 && BLOCKED_ACTIONS에 없음
 * - 파괴적 액션(delete_database, drop_table, open_security_group_all 등)은
 *   어떤 경우에도 autoApplied=true가 되지 않으며, 항상 사람 승인이 필요하다.
 * - 원본 플랜에서 auto=true인 액션은 모두 SAFE 집합에 들어 있어,
 *   SAFE 이중 확인을 추가해도 원본 결과와 동일하다.
 */
import type { Category } from './rule.ts';

/** 자동 적용 허용(안전) 액션. */
export const SAFE_ACTIONS: ReadonlySet<string> = new Set([
  'restart_unhealthy_tasks',
  'scale_out_1_replica',
  'clear_cache',
  'drain_bad_node',
  'rotate_logs',
  'snapshot_then_delete_unattached_ebs',
]);

/** 자동 적용 금지(파괴적/보안 민감) 액션. */
export const BLOCKED_ACTIONS: ReadonlySet<string> = new Set([
  'delete_database',
  'drop_table',
  'open_security_group_all',
  'disable_iam_user_without_review',
  'terminate_all_instances',
]);

export interface RemediationStep {
  action: string;
  label: string;
  /** 자동 적용 여부. 파괴적 액션은 절대 true가 되지 않는다. */
  autoApplied: boolean;
  requiresApproval: boolean;
  blockedReason?: string;
}

interface PlannedAction {
  action: string;
  label: string;
  /** 원본 플랜의 자동 적용 의도. 최종 autoApplied는 SAFE/BLOCKED 검사를 거친다. */
  auto: boolean;
}

/** 원본 REMEDIATION_PLANS 포팅 (카테고리별 액션, auto 여부). */
export const REMEDIATION_PLANS: Record<Category, PlannedAction[]> = {
  'high-error-rate': [
    { action: 'restart_unhealthy_tasks', label: '비정상 태스크 재시작', auto: true },
    { action: 'scale_out_1_replica', label: '레플리카 1개 스케일아웃', auto: true },
    { action: 'rollback_last_deploy', label: '마지막 배포 롤백', auto: false },
  ],
  'cpu-saturation': [
    { action: 'scale_out_1_replica', label: '레플리카 1개 스케일아웃', auto: true },
    { action: 'clear_cache', label: '캐시 정리', auto: true },
    { action: 'resize_instance', label: '인스턴스 라이트사이징', auto: false },
  ],
  'disk-full': [
    { action: 'rotate_logs', label: '로그 로테이션', auto: true },
    { action: 'snapshot_then_delete_unattached_ebs', label: '스냅샷 후 미부착 볼륨 삭제', auto: true },
    { action: 'expand_volume', label: '볼륨 확장', auto: false },
  ],
  'db-slow-query': [
    { action: 'clear_cache', label: '쿼리 캐시 정리', auto: true },
    { action: 'add_index', label: '인덱스 추가', auto: false },
    { action: 'resize_instance', label: 'DB 인스턴스 조정', auto: false },
  ],
  'cost-anomaly': [
    { action: 'snapshot_then_delete_unattached_ebs', label: '스냅샷 후 미부착 볼륨 삭제', auto: true },
    { action: 'resize_instance', label: '유휴 인스턴스 라이트사이징', auto: false },
  ],
  security: [
    { action: 'disable_iam_user_without_review', label: 'IAM 키 비활성화', auto: false },
    { action: 'drain_bad_node', label: '의심 노드 격리(드레인)', auto: true },
  ],
};

/** 카테고리의 자가치유 단계를 만든다. 알 수 없는 카테고리는 빈 목록을 반환한다. */
export function buildRemediation(category: string): RemediationStep[] {
  const plan: PlannedAction[] = (REMEDIATION_PLANS as Record<string, PlannedAction[]>)[category] ?? [];
  return plan.map(({ action, label, auto }) => {
    const blocked = BLOCKED_ACTIONS.has(action);
    const autoApplied = auto && SAFE_ACTIONS.has(action) && !blocked;
    const step: RemediationStep = {
      action,
      label,
      autoApplied,
      requiresApproval: !autoApplied,
    };
    if (blocked) {
      step.blockedReason = '파괴적/보안 민감 액션 — 자동 적용 금지';
    }
    return step;
  });
}
