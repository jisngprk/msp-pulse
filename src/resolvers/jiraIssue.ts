/**
 * Jira REST API 응답 → 패널용 이슈 매핑 (순수 함수, @forge/* 의존성 없음).
 *
 * 불일치 1번 수정: 패널이 현재 이슈(MPT-1 VPN 장애)를 트라이어지하는 대신
 * 모의 이슈 MSP-101을 보여주던 원인은, resolver의 getIssueContext가
 * 현재 이슈 키를 무시하고 DEFAULT_ISSUE를 그대로 반환했기 때문이다.
 * 이 파일은 실제 Jira 이슈 조회 결과를 패널 형태로 바꾸는 부분만 담당한다.
 * Jira API 호출 자체는 src/resolvers/index.ts의 fetchJiraIssue가 한다.
 */
import type { MockJiraIssue } from '../frontend/mock.ts';

/** Jira REST /rest/api/3/issue 응답 중 이 앱이 쓰는 필드만. */
export interface JiraIssueJson {
  key: string;
  fields?: {
    summary?: string;
    /** ADF(Atlassian Document Format) 문서. 텍스트가 아니라 구조다. */
    description?: unknown;
    status?: { name?: string };
    assignee?: { displayName?: string };
    reporter?: { displayName?: string };
    labels?: string[];
    project?: { key?: string };
    issuetype?: { name?: string };
    created?: string;
  };
}

/** ADF 문서에서 텍스트 노드를 순서대로 모아 평문으로 만든다. */
export function extractAdfText(node: unknown): string {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) {
    return node.map((child) => extractAdfText(child)).filter(Boolean).join('\n');
  }
  if (typeof node === 'object') {
    const record = node as Record<string, unknown>;
    if (typeof record.text === 'string') return record.text;
    if (Array.isArray(record.content)) {
      const children = record.content as unknown[];
      // 블록 자식(문단·제목·목록 항목)이 있으면 줄바꿈으로 잇고,
      // 인라인 자식(텍스트·강조)은 그대로 잇는다.
      const hasBlockChild = children.some(
        (child) =>
          typeof child === 'object' &&
          child !== null &&
          ['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock'].includes(
            (child as Record<string, unknown>).type as string,
          ),
      );
      return children
        .map((child) => extractAdfText(child))
        .filter(Boolean)
        .join(hasBlockChild ? '\n' : '');
    }
    return '';
  }
  return '';
}

/**
 * Jira 이슈 1건을 패널용 이슈로 바꾼다.
 * - 제목·설명은 응답의 fields를 그대로 읽는다. 모의 데이터를 섞지 않는다.
 * - Jira 이슈에는 심각도 필드가 없으므로 severity를 채우지 않는다(미판정).
 *   심각도는 트라이어지 엔진의 출력으로만 정한다.
 * - service는 프로젝트 키를 쓴다. 없으면 첫 라벨, 그것도 없으면 'unknown'이다.
 */
export function mapJiraIssueToMock(json: JiraIssueJson): MockJiraIssue {
  const fields = json.fields ?? {};
  return {
    key: json.key,
    incidentId: json.key,
    summary: fields.summary ?? '(제목 없음)',
    description: extractAdfText(fields.description),
    // severity 없음: 실제 Jira 이슈의 심각도는 트라이어지가 정한다.
    status: fields.status?.name ?? 'To Do',
    service: fields.project?.key?.toLowerCase() ?? fields.labels?.[0] ?? 'unknown',
    labels: fields.labels ?? [],
    reporter: fields.reporter?.displayName ?? '알 수 없음',
    assignee: fields.assignee?.displayName,
    created: fields.created ?? '',
    isMock: false,
  };
}
