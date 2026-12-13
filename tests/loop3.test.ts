/**
 * 루프 3 테스트 — 실측 재발률 집계 + Teamwork Graph persisted 쿼리 +
 * 안전 액션 "자동 적용됨" 표시 정직화.
 * Node 내장 node:test + node:assert/strict만 사용한다.
 * 실행: node --test tests/ (또는 npm test)
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecurrenceJql,
  buildRecurrenceTotalJql,
  computeRecurrence,
  fetchRecurrenceStats,
  isRecurrentIssue,
} from '../src/resolvers/recurrence.ts';
import {
  SIMILAR_ISSUES_CYPHER,
  SIMILAR_ISSUES_QUERY_KEY,
  buildRegistrationBody,
  buildSimilarIssuesGraphql,
  executePersistedSimilarIssues,
  parseCustomQueryResult,
} from '../src/resolvers/teamworkGraphQueries.ts';
import { MOCK_SELF_HEAL_ACTIONS } from '../src/frontend/mock.ts';

const current = { key: 'MPT-1', summary: '결제 승인 지연 및 타임아웃 급증', labels: ['payments'] };

describe('실측 재발률 집계 (루프 3)', () => {
  it('키워드 공유 이슈 2건 / 전체 10건: 재발률 20%, 키워드는 라벨 payments', () => {
    const stats = computeRecurrence(
      current,
      [
        { key: 'MPT-2', summary: '결제 승인 실패', labels: ['payments'] },
        { key: 'MPT-3', summary: 'payments-api 타임아웃', labels: [] },
        { key: 'MPT-4', summary: '로그인 실패율 상승', labels: ['auth'] },
      ],
      10,
    );
    assert.ok(stats);
    assert.equal(stats.recurrentCount, 2);
    assert.equal(stats.totalCount, 10);
    assert.equal(stats.recurrenceRatePct, 20);
    assert.deepEqual(stats.keywords, ['payments']);
    assert.equal(stats.capped, false);
    assert.equal(stats.periodDays, 90);
  });

  it('isRecurrentIssue: 본인은 제외, 키워드 없으면 재발 아님, 라벨 공유면 재발', () => {
    assert.equal(isRecurrentIssue(current, { key: 'MPT-1', summary: '결제 승인 지연', labels: ['payments'] }), false);
    assert.equal(isRecurrentIssue(current, { key: 'MPT-5', summary: '로그인 실패', labels: ['auth'] }), false);
    assert.equal(isRecurrentIssue(current, { key: 'MPT-6', summary: '무관한 제목', labels: ['payments'] }), true);
    // 라벨이 없으면 제목 토큰으로 판정한다.
    const noLabel = { key: 'MPT-1', summary: '결제 승인 지연', labels: [] as string[] };
    assert.equal(isRecurrentIssue(noLabel, { key: 'MPT-7', summary: '결제 승인 실패', labels: [] }), true);
  });

  it('전체 이슈 수가 0이면 null (0으로 나누지 않고 "실측 없음"으로 표시한다)', () => {
    assert.equal(computeRecurrence(current, [], 0), null);
    assert.equal(computeRecurrence(current, [{ key: 'MPT-2', summary: '결제 실패', labels: ['payments'] }], 0), null);
  });

  it('키워드 전체 건수가 목록보다 많으면 capped=true (재발 건수는 하한)', () => {
    const stats = computeRecurrence(
      current,
      [{ key: 'MPT-2', summary: '결제 실패', labels: ['payments'] }],
      100,
      90,
      60,
    );
    assert.ok(stats);
    assert.equal(stats.capped, true);
    assert.equal(stats.recurrentCount, 1);
    assert.equal(stats.recurrenceRatePct, 1);
  });

  it('buildRecurrenceJql은 프로젝트·현재 키 제외·기간·키워드 조건을 포함한다', () => {
    const jql = buildRecurrenceJql('MPT', 'MPT-1', ['payments'], 90);
    assert.match(jql, /project = "MPT"/);
    assert.match(jql, /key != "MPT-1"/);
    assert.match(jql, /created >= -90d/);
    assert.match(jql, /text ~ "payments"/);
    const totalJql = buildRecurrenceTotalJql('MPT', 90);
    assert.match(totalJql, /project = "MPT"/);
    assert.match(totalJql, /created >= -90d/);
    assert.doesNotMatch(totalJql, /text ~/);
  });

  it('fetchRecurrenceStats는 가짜 검색 콜백으로 재발률을 내고, 콜백이 던지면 unavailable을 반환한다', async () => {
    const ok = await fetchRecurrenceStats(async (jql) => {
      if (jql.includes('text ~')) {
        return {
          issues: [{ key: 'MPT-2', summary: '결제 승인 실패', labels: ['payments'] }],
          total: 1,
        };
      }
      return { issues: [], total: 4 };
    }, 'MPT', current);
    assert.equal(ok.source, 'jira-jql');
    assert.equal(ok.stats?.recurrentCount, 1);
    assert.equal(ok.stats?.totalCount, 4);
    assert.equal(ok.stats?.recurrenceRatePct, 25);

    const failed = await fetchRecurrenceStats(async () => {
      throw new Error('Jira 연결 실패');
    }, 'MPT', current);
    assert.equal(failed.source, 'unavailable');
    assert.equal(failed.stats, null);
    assert.ok(failed.reason);

    const empty = await fetchRecurrenceStats(async () => ({ issues: [], total: 0 }), 'MPT', current);
    assert.equal(empty.source, 'jira-jql');
    assert.equal(empty.stats, null);
    assert.ok(empty.reason);

    const noProject = await fetchRecurrenceStats(async () => ({ issues: [], total: 5 }), '', current);
    assert.equal(noProject.source, 'unavailable');
    assert.equal(noProject.stats, null);
  });
});

describe('Teamwork Graph persisted Cypher 쿼리 (루프 3)', () => {
  it('유사 이슈 Cypher 초안은 담당자 관계로 탐색하고 $issueAri 파라미터만 쓴다', () => {
    assert.match(SIMILAR_ISSUES_CYPHER, /JiraWorkItem/);
    assert.match(SIMILAR_ISSUES_CYPHER, /atlassian_user_assigned_jira_work_item/);
    assert.match(SIMILAR_ISSUES_CYPHER, /\$issueAri/);
    assert.doesNotMatch(SIMILAR_ISSUES_CYPHER, /\$issueKey/);
  });

  it('queryKey는 아직 비어 있다 (UUID를 지어내지 않는다) — 등록 전에는 Graph를 호출하지 않는다', () => {
    assert.equal(SIMILAR_ISSUES_QUERY_KEY, '');
    const body = buildRegistrationBody('ari:cloud:ecosystem::app/5824487c-9761-4d87-92a3-4661c5b33f41');
    assert.equal(body.cypher, SIMILAR_ISSUES_CYPHER);
    assert.equal(body.appId, 'ari:cloud:ecosystem::app/5824487c-9761-4d87-92a3-4661c5b33f41');
  });

  it('GraphQL 빌더는 operation 이름 msppulse_similarIssues + customQuery(queryKey) 형태다', () => {
    const gql = buildSimilarIssuesGraphql();
    assert.match(gql, /query msppulse_similarIssues\(\$queryKey: String!/);
    assert.match(gql, /customQuery\(queryKey: \$queryKey, queryParams: \$queryParams/);
    assert.doesNotMatch(gql, /cypherQuery/);
  });

  it('parseCustomQueryResult는 similarIssues 컬럼의 노드를 읽고, 빈 응답이면 사유를 반환한다', () => {
    const parsed = parseCustomQueryResult({
      data: {
        customQuery: {
          edges: [
            {
              node: {
                columns: [
                  {
                    key: 'similarIssues',
                    value: {
                      __typename: 'CypherQueryResultListNode',
                      nodes: [
                        { id: 'ari:cloud:jira:site:issue/10001', data: { __typename: 'JiraWorkItem', id: '10001' } },
                        { id: 'ari:cloud:jira:site:issue/10002', data: { __typename: 'JiraWorkItem', id: '10002' } },
                      ],
                    },
                  },
                ],
              },
            },
          ],
        },
      },
    });
    assert.equal(parsed.similar.length, 2);
    assert.equal(parsed.similar[0].ari, 'ari:cloud:jira:site:issue/10001');

    const empty = parseCustomQueryResult({ data: { customQuery: { edges: [] } } });
    assert.equal(empty.similar.length, 0);
    assert.ok(empty.reason);
    const noData = parseCustomQueryResult({});
    assert.equal(noData.similar.length, 0);
    assert.ok(noData.reason);
  });

  it('executePersistedSimilarIssues: queryKey가 비어 있으면 Graph를 호출하지 않고 not-configured를 반환한다', async () => {
    let called = 0;
    const result = await executePersistedSimilarIssues(
      async () => {
        called += 1;
        return { ok: true, status: 200, json: async () => ({}) };
      },
      '',
      'ari:cloud:jira:site:issue/10001',
    );
    assert.equal(result.status, 'not-configured');
    assert.equal(result.similar.length, 0);
    assert.equal(called, 0);
    assert.ok(result.reason);
  });

  it('executePersistedSimilarIssues: 가짜 Graph 호출로 ok를 반환하고, 호출이 던지면 error를 반환한다 (예외를 던지지 않는다)', async () => {
    const ok = await executePersistedSimilarIssues(
      async (query, variables) => {
        assert.match(query as string, /msppulse_similarIssues/);
        assert.equal((variables as { queryKey: string }).queryKey, 'test-key');
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              customQuery: {
                edges: [
                  {
                    node: {
                      columns: [
                        {
                          key: 'similarIssues',
                          value: {
                            __typename: 'CypherQueryResultListNode',
                            nodes: [{ id: 'ari:cloud:jira:site:issue/10001', data: {} }],
                          },
                        },
                      ],
                    },
                  },
                ],
              },
            },
          }),
        };
      },
      'test-key',
      'ari:cloud:jira:site:issue/10000',
    );
    assert.equal(ok.status, 'ok');
    assert.equal(ok.similar.length, 1);

    const failed = await executePersistedSimilarIssues(
      async () => {
        throw new Error('Graph 연결 실패');
      },
      'test-key',
      'ari:cloud:jira:site:issue/10000',
    );
    assert.equal(failed.status, 'error');
    assert.equal(failed.similar.length, 0);
    assert.ok(failed.reason);

    const httpFailed = await executePersistedSimilarIssues(
      async () => ({ ok: false, status: 403, json: async () => ({}) }),
      'test-key',
      'ari:cloud:jira:site:issue/10000',
    );
    assert.equal(httpFailed.status, 'error');
    assert.match(httpFailed.reason ?? '', /403/);

    const noCall = await executePersistedSimilarIssues(undefined, 'test-key', 'ari:cloud:jira:site:issue/10000');
    assert.equal(noCall.status, 'unavailable-sdk');
  });
});

describe('안전 액션 "자동 적용됨" 표시 정직화 (루프 3)', () => {
  it('모의 액션 중 status가 auto-applied인 것은 없다 — 안전 액션은 제안(proposed) 상태다', () => {
    assert.ok(!MOCK_SELF_HEAL_ACTIONS.some((a) => a.status === 'auto-applied'));
    const safe = MOCK_SELF_HEAL_ACTIONS.filter((a) => a.kind === 'safe');
    assert.equal(safe.length, 2);
    for (const action of safe) {
      assert.equal(action.status, 'proposed');
      assert.match(action.detail, /실제 적용 기록이 없습니다/);
      assert.match(action.detail, /직접 실행하지 않습니다/);
      assert.doesNotMatch(action.detail, /초기화했다|제거했다/);
    }
  });
});
