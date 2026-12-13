/**
 * 자가치유 실제 실행 경로 — 승인 기록만 남기던 루프 1에서 한 단계 더 나간다.
 *
 * 루프 2 (2026-12-11): `recordSelfHealDecision`은 승인·거절을 Forge Storage에
 * 기록하는 데 그쳤다. 이제 승인('act') 결정에는 Jira에 실제로 side effect를
 * 남긴다: 해당 이슈에 **실행 요청 코멘트를 작성**한다 (감사 가능한 기록,
 * 담당자·승인 시각·액션 포함). 코멘트 작성은 `write:jira-work` 스코프가
 * 필요하고, 스코프 추가는 메이저 버전 업그레이드 + 조직 관리자 재승인을
 * 유발한다 (배포 전 Park 확인 필요, 토큰 만료 12-17 전).
 *
 * 정직한 범위: 이 코멘트는 Jira 안의 실제 실행 기록이지, 인프라 액션
 * 자체(PG 트래픽 차단, IAM 키 비활성화 등)의 실행이 아니다. 인프라
 * 액션은 Forge에서 직접 수행할 수 있는 외부 시스템 연동이 없어,
 * 코멘트가 온콜 담당자·외부 운영 시스템에 대한 실행 요청 + 감사 기록이
 * 된다. 코멘트 본문에도 그 점을 명시한다. 거절('decline') 결정에는
 * Jira 쓰기를 하지 않는다 (기록만 남긴다).
 *
 * 이 모듈은 순수 함수 + 주입된 Jira 쓰기 클라이언트만 쓴다. Forge 런타임
 * 없이 테스트할 수 있게 `api.asApp().requestJira`는 resolver가 주입한다.
 */

export interface JiraCommentClient {
  /** 이슈에 코멘트를 작성하고, 성공 시 코멘트 id를 반환한다. */
  postComment: (issueKey: string, adfBody: unknown) => Promise<{ id?: string | number }>;
}

export interface SelfHealExecution {
  /** true면 Jira 코멘트가 실제로 작성됐다. */
  executed: boolean;
  /** 작성된 Jira 코멘트 id (성공 시에만). */
  commentId?: string;
  /** 실패·미실행 사유 (패널 표시용). */
  reason?: string;
}

/**
 * 실행 요청 코멘트(ADF)를 만든다. 본문에 "인프라 액션 자체의 실행이
 * 아니라 실행 요청의 감사 기록"임을 명시한다 — 과장하지 않는다.
 */
export function buildExecutionCommentAdf(
  actionId: string,
  actionTitle: string,
  decidedBy: string,
  decidedAt: string,
): Record<string, unknown> {
  const text =
    `MSP Pulse 자가치유 실행 요청 — ${actionTitle} (${actionId})\n` +
    `승인자: ${decidedBy} · 승인 시각: ${decidedAt}\n` +
    `이 코멘트는 승인된 자가치유 액션의 실행 요청 기록이다. ` +
    `PG 트래픽 차단·IAM 키 비활성화 같은 인프라 액션 자체는 Forge에서 직접 ` +
    `실행하지 않으며, 온콜 담당자 또는 외부 운영 시스템이 이 요청을 보고 수행한다. ` +
    `실행 완료는 담당자가 이 이슈에 후속 코멘트로 남겨야 한다.`;
  return {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'paragraph',
        content: [{ type: 'text', text }],
      },
    ],
  };
}

/**
 * 승인된 액션을 실제로 실행(기록)한다. Jira 코멘트 작성을 시도하고,
 * 실패하면 executed:false + 사유를 반환한다 (예외를 던지지 않는다 —
 * Storage 기록은 이미 남았으므로, 실행 실패가 승인 기록까지 지우면 안 된다).
 */
export async function executeApprovedAction(
  client: JiraCommentClient,
  input: { issueKey: string; actionId: string; actionTitle: string; decidedBy: string; decidedAt: string },
): Promise<SelfHealExecution> {
  try {
    const adf = buildExecutionCommentAdf(input.actionId, input.actionTitle, input.decidedBy, input.decidedAt);
    const result = await client.postComment(input.issueKey, adf);
    const commentId = result?.id !== undefined ? String(result.id) : undefined;
    if (!commentId) {
      return {
        executed: false,
        reason: 'Jira 코멘트 작성 응답에 코멘트 id가 없어 실행 기록을 확인하지 못했다.',
      };
    }
    return { executed: true, commentId };
  } catch (err) {
    return {
      executed: false,
      reason: `Jira 코멘트 작성에 실패했다 (write:jira-work 스코프 승인·권한 확인 필요): ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
    };
  }
}
