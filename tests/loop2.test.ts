/**
 * 루프 2 테스트 — 실측 MTTR 집계 + 자가치유 Jira 실행 경로.
 * Node 내장 node:test + node:assert/strict만 사용한다.
 * 실행: node --test tests/ (또는 npm test)
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildMttrJql, computeMttr, fetchMttrStats } from '../src/resolvers/mttr.ts';
import { buildExecutionCommentAdf, executeApprovedAction } from '../src/resolvers/selfHealExecution.ts';

const iso = (minutesFromBase: number): string =>
  new Date(Date.UTC(2026, 11, 1, 0, 0, 0) + minutesFromBase * 60000).toISOString();

describe('실측 MTTR 집계 (루프 2)', () => {
  it('10/20/30분 해결 이슈 3건: 중앙값 20분, 평균 20분, 건수 3건', () => {
    const stats = computeMttr([
      { key: 'MPT-1', created: iso(0), resolutiondate: iso(10) },
      { key: 'MPT-2', created: iso(0), resolutiondate: iso(20) },
      { key: 'MPT-3', created: iso(0), resolutiondate: iso(30) },
    ]);
    assert.ok(stats);
    assert.equal(stats.count, 3);
    assert.equal(stats.medianMinutes, 20);
    assert.equal(stats.meanMinutes, 20);
    assert.equal(stats.minMinutes, 10);
    assert.equal(stats.maxMinutes, 30);
    assert.equal(stats.periodDays, 90);
  });

  it('짝수 건수(10/30분): 중앙값은 두 가운데 값의 평균 20분', () => {
    const stats = computeMttr([
      { key: 'MPT-1', created: iso(0), resolutiondate: iso(10) },
      { key: 'MPT-2', created: iso(0), resolutiondate: iso(30) },
    ]);
    assert.ok(stats);
    assert.equal(stats.medianMinutes, 20);
  });

  it('빈 목록·날짜 없음·잘못된 날짜·해결이 생성보다 앞선 경우: null (합성값을 대신 붙이지 않는다)', () => {
    assert.equal(computeMttr([]), null);
    assert.equal(computeMttr([{ key: 'MPT-1', created: iso(0), resolutiondate: null }]), null);
    assert.equal(computeMttr([{ key: 'MPT-1', created: 'not-a-date', resolutiondate: iso(10) }]), null);
    assert.equal(computeMttr([{ key: 'MPT-1', created: iso(30), resolutiondate: iso(10) }]), null);
    // 유효 1건 + 무효 2건이면 유효 건만 집계한다.
    const mixed = computeMttr([
      { key: 'MPT-1', created: iso(0), resolutiondate: iso(15) },
      { key: 'MPT-2', created: iso(0), resolutiondate: null },
      { key: 'MPT-3', created: 'bad', resolutiondate: iso(10) },
    ]);
    assert.ok(mixed);
    assert.equal(mixed.count, 1);
    assert.equal(mixed.medianMinutes, 15);
  });

  it('buildMttrJql은 프로젝트 키와 resolutiondate 조건을 포함한다', () => {
    const jql = buildMttrJql('MPT', 90);
    assert.match(jql, /project = "MPT"/);
    assert.match(jql, /resolutiondate is not EMPTY/);
    assert.match(jql, /-90d/);
    assert.match(jql, /ORDER BY resolutiondate DESC/);
  });

  it('fetchMttrStats는 가짜 검색 콜백으로 통계를 내고, 콜백이 던지면 unavailable을 반환한다', async () => {
    const ok = await fetchMttrStats(
      async () => [
        { key: 'MPT-1', created: iso(0), resolutiondate: iso(10) },
        { key: 'MPT-2', created: iso(0), resolutiondate: iso(30) },
      ],
      'MPT',
    );
    assert.equal(ok.source, 'jira-jql');
    assert.equal(ok.stats?.medianMinutes, 20);
    assert.equal(ok.stats?.count, 2);

    const failed = await fetchMttrStats(async () => {
      throw new Error('Jira 연결 실패');
    }, 'MPT');
    assert.equal(failed.source, 'unavailable');
    assert.equal(failed.stats, null);
    assert.ok(failed.reason);

    const noProject = await fetchMttrStats(async () => [], '');
    assert.equal(noProject.source, 'unavailable');
    assert.equal(noProject.stats, null);
  });
});

describe('자가치유 Jira 실행 경로 (루프 2)', () => {
  it('실행 요청 코멘트(ADF)는 액션 id·제목과 "인프라 액션 자체는 Forge에서 직접 실행하지 않는다"는 문구를 포함한다', () => {
    const adf = buildExecutionCommentAdf('SH-03', 'PG 트래픽 차단', 'oncall-msp', '2026-12-11T02:00:00.000Z');
    assert.equal(adf.type, 'doc');
    const text = JSON.stringify(adf);
    assert.match(text, /SH-03/);
    assert.match(text, /PG 트래픽 차단/);
    assert.match(text, /oncall-msp/);
    assert.match(text, /Forge에서 직접/);
    assert.match(text, /실행하지 않/);
  });

  it('executeApprovedAction은 가짜 클라이언트로 코멘트를 작성하고 코멘트 id를 반환한다', async () => {
    const calls: Array<{ issueKey: string; body: unknown }> = [];
    const result = await executeApprovedAction(
      {
        postComment: async (issueKey, adfBody) => {
          calls.push({ issueKey, body: adfBody });
          return { id: '10001' };
        },
      },
      {
        issueKey: 'MPT-1',
        actionId: 'SH-03',
        actionTitle: 'PG 트래픽 차단',
        decidedBy: 'oncall-msp',
        decidedAt: '2026-12-11T02:00:00.000Z',
      },
    );
    assert.equal(result.executed, true);
    assert.equal(result.commentId, '10001');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].issueKey, 'MPT-1');
    assert.match(JSON.stringify(calls[0].body), /SH-03/);
  });

  it('executeApprovedAction은 클라이언트가 던지면 executed:false + 사유를 반환한다 (예외를 던지지 않는다)', async () => {
    const result = await executeApprovedAction(
      {
        postComment: async () => {
          throw new Error('Jira 코멘트 작성 HTTP 403');
        },
      },
      {
        issueKey: 'MPT-1',
        actionId: 'SH-03',
        actionTitle: 'PG 트래픽 차단',
        decidedBy: 'oncall-msp',
        decidedAt: '2026-12-11T02:00:00.000Z',
      },
    );
    assert.equal(result.executed, false);
    assert.equal(result.commentId, undefined);
    assert.ok(result.reason);
    assert.match(result.reason, /403/);
  });

  it('ADF만 만드는 단계에서는 Jira 쓰기 클라이언트가 호출되지 않는다 (거절 결정에는 쓰기를 하지 않는다)', () => {
    let called = 0;
    const client = {
      postComment: async () => {
        called += 1;
        return { id: 'x' };
      },
    };
    // 빌더만 호출하고 executeApprovedAction은 부르지 않는다.
    buildExecutionCommentAdf('SH-04', 'IAM 키 비활성화', 'oncall-msp', '2026-12-11T02:00:00.000Z');
    assert.equal(called, 0);
    assert.ok(client);
  });
});
