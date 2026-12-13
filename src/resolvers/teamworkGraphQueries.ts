/**
 * Teamwork Graph persisted Cypher 쿼리 — 유사 이슈용 (루프 3, 2026-12-11).
 *
 * 조사 근거 (공식 문서, 2026-12-11 확인):
 * - Teamwork Graph API는 Preview이며, 새 앱은 런타임에 임의 Cypher
 *   텍스트(`cypherQuery` 필드)를 보낼 수 없다. 커스텀 탐색은
 *   persisted Cypher 쿼리로만 한다: 쿼리를 한 번 등록해 `queryKey`
 *   (UUID)를 받고, 런타임에는 GraphQL `customQuery` 필드에 queryKey +
 *   파라미터만 보낸다.
 *   (developer.atlassian.com/platform/teamwork-graph/persisted-cypher-queries/)
 * - 등록 방법 2가지: (a) TWG Labs Query Builder
 *   (https://teamwork-graph.atlassian.com/query-builder)에서 검증 후
 *   앱에 대해 제출 — 앱 기여자(Park)가 로그인한 브라우저 세션에서만
 *   된다. API 토큰으로는 안 된다. (b) 등록 REST 엔드포인트
 *   `POST https://<site>.atlassian.net/gateway/api/twg/cypher-queries`
 *   (본문에 appId + cypher). 등록 후 전파까지 약 1분이 걸린다.
 * - 실행은 GraphQL `customQuery(queryKey, queryParams, first)`이며,
 *   operation 이름은 `[company]_[operation]` 형태여야 한다
 *   (예: `msppulse_similarIssues`).
 * - Forge 백엔드 호출은 `api.asUser().requestTeamworkGraph()`인데,
 *   이 앱의 @forge/api 5.3.0에는 그 메서드가 없고 `requestGraph`만
 *   있다 (8.x부터 제공). 그래서 아래 실행기는 호출 함수를 주입받는다.
 *   5.3.0의 requestGraph로는 operation 이름 전달이 안 돼 customQuery
 *   실행이 실패할 수 있다 — 그 경우에도 예외를 던지지 않고
 *   'error' + 사유를 반환해 JQL 유사 이슈로 폴백한다.
 * - 관계 이름 근거: 공식 예시
 *   `MATCH (user:AtlassianUser {ari: $userId})-[:atlassian_user_assigned_jira_work_item]->(item:JiraWorkItem) RETURN item`
 *   에서 가져왔다. 즉 "담당자가 같은 이슈" 탐색은 이 관계를 역방향으로
 *   타는 것이 맞다.
 *
 * 미검증 사항 — 등록 전에 Query Builder에서 반드시 확인할 것:
 * 1. `JiraWorkItem` 노드의 `ari` 속성 유무와 현재 이슈 ARI를 만드는
 *    방법. Jira 이슈 ARI는 `ari:cloud:jira:<siteId>:issue/<숫자 id>`
 *    형태인데, Forge resolver가 아는 것은 이슈 키(MPT-1)뿐이다.
 *    숫자 id는 Jira REST `/rest/api/3/issue/<key>` 응답의 `id`에서
 *    얻을 수 있고, siteId(cloudId)는 사이트 ARI에서 확인해야 한다.
 *    Query Builder에서 $issueAri에 실제 ARI를 넣어 쿼리가 행을
 *    반환하는지 먼저 검증해야 한다.
 * 2. 아래 Cypher가 반환하는 `similar` 컬럼의 GraphQL 형태
 *    (`CypherQueryResultListNode` + `JiraWorkItem` 필드). 스키마에
 *    따라 파서가 못 읽으면 `parseCustomQueryResult`가 빈 목록 +
 *    사유를 반환한다 (성공한 척하지 않는다).
 * 3. 커뮤니티 보고(2026-11-11)에 따르면 등록 엔드포인트가 일시적으로
 *    502 "Unable to store Cypher query"를 낸 적이 있다. 등록이
 *    실패하면 Query Builder의 Save 버튼으로 재시도한다.
 *
 * 이 파일은 등록·실행 코드를 준비해 두는 것이지, 등록 자체가 아니다.
 * queryKey가 비어 있으면 실행기는 'not-configured'를 반환하고 아무
 * Graph 호출도 하지 않는다. queryKey는 Park이 등록 후 받은 UUID를
 * `SIMILAR_ISSUES_QUERY_KEY`에 넣어야 한다. UUID를 지어내지 않는다.
 */

/** Park이 Query Builder에서 등록 후 받은 queryKey(UUID)를 여기에 넣는다. 비어 있으면 Graph를 호출하지 않는다. */
export const SIMILAR_ISSUES_QUERY_KEY = '';

/**
 * 유사 이슈용 Cypher 초안 (미검증 — Query Builder에서 검증·수정 후 등록).
 * 현재 이슈와 담당자가 같은 다른 이슈를 찾는다. 텍스트 유사도는
 * Cypher가 아니라 앱 코드(토큰 겹침, similarity.ts)로 매긴다.
 * 파라미터는 값만 받는다 ($issueAri). 라벨·관계 타입은 파라미터화할 수
 * 없으므로, 탐색 모양이 바뀌면 쿼리를 따로 등록해야 한다.
 */
export const SIMILAR_ISSUES_CYPHER = [
  'MATCH (current:JiraWorkItem {ari: $issueAri})',
  '<-[:atlassian_user_assigned_jira_work_item]-(user:AtlassianUser)',
  '-[:atlassian_user_assigned_jira_work_item]->(similar:JiraWorkItem)',
  'WHERE similar.ari <> $issueAri',
  'RETURN collect(distinct similar) as similarIssues',
].join('\n');

/** 등록 REST 엔드포인트 본문 (Park이 브라우저·curl로 제출할 때의 형태). */
export function buildRegistrationBody(appId: string): { appId: string; cypher: string } {
  return { appId, cypher: SIMILAR_ISSUES_CYPHER };
}

/**
 * persisted 쿼리 실행용 GraphQL. operation 이름은
 * `[company]_[operation]` 형태(msppulse_similarIssues)여야 한다.
 */
export function buildSimilarIssuesGraphql(): string {
  return [
    'query msppulse_similarIssues($queryKey: String!, $queryParams: CypherRequestParams) {',
    '  customQuery(queryKey: $queryKey, queryParams: $queryParams, first: 25) {',
    '    edges {',
    '      node {',
    '        columns {',
    '          key',
    '          value {',
    '            __typename',
    '            ... on CypherQueryResultListNode {',
    '              nodes {',
    '                id',
    '                data {',
    '                  __typename',
    '                  ... on JiraWorkItem {',
    '                    id',
    '                  }',
    '                }',
    '              }',
    '            }',
    '          }',
    '        }',
    '      }',
    '    }',
    '  }',
    '}',
  ].join('\n');
}

export interface GraphSimilarIssue {
  /** 그래프 노드 id (JiraWorkItem ARI 또는 id). */
  ari: string;
  /** GraphQL이 돌려준 경우에만 있다. 없으면 id만으로 표시한다. */
  summary?: string;
}

export interface GraphQueryResult {
  status: 'ok' | 'not-configured' | 'unavailable-sdk' | 'error';
  similar: GraphSimilarIssue[];
  /** 실패·미설정 사유 (패널·문서 표시용). */
  reason?: string;
}

export interface TeamworkGraphCall {
  (query: string, variables?: unknown): Promise<{
    ok: boolean;
    status: number;
    json: () => Promise<unknown>;
  }>;
}

/**
 * customQuery 응답을 파싱한다. 스키마가 달라 컬럼·노드를 못 읽으면
 * 빈 목록 + 사유를 반환한다 (추측으로 채우지 않는다).
 */
export function parseCustomQueryResult(json: unknown): {
  similar: GraphSimilarIssue[];
  reason?: string;
} {
  const data = (json as { data?: { customQuery?: { edges?: Array<{ node?: { columns?: Array<{ key?: string; value?: unknown }> } }> } }; errors?: Array<{ message?: string }> } | null)?.data;
  if (!data || typeof data !== 'object') {
    return { similar: [], reason: 'Teamwork Graph 응답에 data가 없다.' };
  }
  const edges = (data as { customQuery?: { edges?: unknown } }).customQuery?.edges;
  if (!Array.isArray(edges)) {
    return { similar: [], reason: 'Teamwork Graph 응답에 customQuery edges가 없다.' };
  }
  const similar: GraphSimilarIssue[] = [];
  for (const edge of edges) {
    const columns = (edge as { node?: { columns?: Array<{ key?: string; value?: unknown }> } } | null)?.node?.columns;
    if (!Array.isArray(columns)) continue;
    for (const column of columns) {
      if (column.key !== 'similarIssues') continue;
      const value = column.value as {
        __typename?: string;
        nodes?: Array<{ id?: string; data?: Record<string, unknown> }>;
      } | null;
      if (!value || !Array.isArray(value.nodes)) continue;
      for (const node of value.nodes) {
        if (typeof node.id !== 'string' || !node.id) continue;
        const d = node.data ?? {};
        const summary =
          typeof d.summary === 'string'
            ? d.summary
            : typeof d.title === 'string'
              ? d.title
              : typeof d.displayName === 'string'
                ? d.displayName
                : undefined;
        similar.push({ ari: node.id, summary });
      }
    }
  }
  if (similar.length === 0) {
    return { similar, reason: 'Teamwork Graph가 유사 이슈를 반환하지 않았다 (쿼리 미등록·스코프 미승인·연결 없음 중 하나).' };
  }
  return { similar };
}

/**
 * 등록된 persisted 쿼리를 실행한다. queryKey가 비어 있으면 Graph를
 * 호출하지 않고 'not-configured'를 반환한다. 어떤 경우에도 예외를
 * 던지지 않는다 — 호출한 쪽이 JQL 유사 이슈로 폴백한다.
 */
export async function executePersistedSimilarIssues(
  call: TeamworkGraphCall | undefined,
  queryKey: string,
  issueAri: string,
): Promise<GraphQueryResult> {
  if (!queryKey) {
    return {
      status: 'not-configured',
      similar: [],
      reason:
        'Teamwork Graph persisted 쿼리가 등록되지 않았다 (queryKey 없음). Query Builder에서 유사 이슈 Cypher를 등록하고 받은 UUID를 SIMILAR_ISSUES_QUERY_KEY에 넣어야 한다.',
    };
  }
  if (!issueAri) {
    return {
      status: 'not-configured',
      similar: [],
      reason: '현재 이슈의 Teamwork Graph ARI를 알 수 없어 Graph 유사 이슈를 조회하지 않았다.',
    };
  }
  if (!call) {
    return {
      status: 'unavailable-sdk',
      similar: [],
      reason:
        '설치된 @forge/api에 Teamwork Graph 호출 메서드가 없다. @forge/api 8.x 업그레이드 후 requestTeamworkGraph로 다시 시도해야 한다.',
    };
  }
  try {
    const res = await call(buildSimilarIssuesGraphql(), {
      queryKey,
      queryParams: { issueAri },
    });
    if (!res.ok) {
      return {
        status: 'error',
        similar: [],
        reason: `Teamwork Graph customQuery 호출이 HTTP ${res.status}로 실패했다. 스코프 승인 또는 queryKey 전파(약 1분)를 확인해야 한다.`,
      };
    }
    const json = (await res.json()) as { errors?: Array<{ message?: string }> };
    if (json.errors?.length) {
      return {
        status: 'error',
        similar: [],
        reason: `Teamwork Graph가 오류를 반환했다: ${json.errors[0]?.message ?? '알 수 없는 오류'}`,
      };
    }
    const parsed = parseCustomQueryResult(json);
    if (parsed.similar.length === 0) {
      return { status: 'error', similar: [], reason: parsed.reason };
    }
    return { status: 'ok', similar: parsed.similar };
  } catch (err) {
    return {
      status: 'error',
      similar: [],
      reason: `Teamwork Graph persisted 쿼리 실행 중 예외 발생: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
    };
  }
}
