/**
 * 트라이어지 엔진 테스트 — Node 내장 node:test + node:assert/strict만 사용한다.
 * (jest/vitest 사용 금지)
 * 실행: node --test tests/  (또는 npm test)
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { triageIssue, triageIssueAsync } from '../src/triage/engine.ts';
import { predictTfIdf, trainTfIdf, SEED_CORPUS } from '../src/triage/tfidf.ts';
import { TemplateSummarizer } from '../src/triage/llm.ts';
import { extractChatText, parseForgeLlmJson, tryForgeLlmSummary } from '../src/triage/forgeLlm.ts';
import { escapeJqlText, pickSearchKeywords, tokenOverlapSimilarity } from '../src/resolvers/similarity.ts';
import { BLOCKED_ACTIONS } from '../src/triage/remediation.ts';
import { RUNBOOKS, SEED_JIRA_ISSUES, toTriageInput } from '../src/triage/data.ts';
import { severityForRule } from '../src/triage/rule.ts';
import { mapJiraIssueToMock, extractAdfText } from '../src/resolvers/jiraIssue.ts';

describe('triage engine (3경로 비교)', () => {
  it('P1 결제 장애(18.4%, 12400명): 3경로 모두 P1 또는 다수결 P1, SLA 15분, RB-101', () => {
    const result = triageIssue({
      id: 'MSP-1',
      summary: 'payments-api HighErrorRate checkout 결제 실패',
      service: 'payments-api',
      alarmName: 'HighErrorRate',
      category: 'high-error-rate',
      errorRatePct: 18.4,
      affectedUsers: 12400,
      description: '결제 API에서 checkout 실패가 급증하고 있다. 최근 배포 후 에러 급증이 의심된다.',
    });
    assert.equal(result.severity, 'P1');
    assert.equal(result.slaMinutes, 15);
    assert.match(result.runbook, /RB-101/);
    assert.equal(result.category, 'high-error-rate');
    assert.equal(result.paths.length, 3);
    const p1Votes = result.paths.filter((p) => p.severity === 'P1').length;
    assert.ok(p1Votes >= 2, `P1 표가 2표 이상이어야 한다 (실제 ${p1Votes}표)`);
    assert.equal(result.agreement, 'unanimous');
    for (const path of result.paths) {
      assert.ok(path.confidence >= 0 && path.confidence <= 1);
      assert.ok(path.reasoning.length > 0);
    }
  });

  it('보안 이슈: 파괴적 액션은 절대 자동 적용되지 않는다', () => {
    const result = triageIssue({
      id: 'MSP-9',
      summary: 'api-gateway GuardDutyFinding 보안 알람',
      service: 'api-gateway',
      alarmName: 'GuardDutyFinding',
      category: 'security',
      errorRatePct: 0.4,
      affectedUsers: 120,
      description: 'GuardDuty에서 비정상 IAM 활동이 탐지되었다. 키 노출 여부를 확인해야 한다.',
    });
    // 원본 severity_for는 security를 P2로 고정했지만, 여기서는 지표대로 계산하고 격상 검토로 표시한다.
    assert.equal(severityForRule(0.4, 120, 'security').severity, 'P3');
    assert.equal(severityForRule(0.4, 120, 'security').escalationReview, true);
    assert.match(result.finalReasoning, /격상/);
    const iamStep = result.remediation.find((s) => s.action === 'disable_iam_user_without_review');
    if (!iamStep) assert.fail('IAM 비활성화 단계가 있어야 한다');
    assert.equal(iamStep.autoApplied, false);
    assert.equal(iamStep.requiresApproval, true);
    for (const step of result.remediation) {
      if (step.autoApplied) {
        assert.ok(!BLOCKED_ACTIONS.has(step.action), `${step.action}은 파괴적 액션인데 자동 적용됨`);
      }
      if (BLOCKED_ACTIONS.has(step.action)) {
        assert.equal(step.autoApplied, false);
        assert.equal(step.requiresApproval, true);
      }
    }
  });

  it('FinOps: 비용 이상 탐지 시 finopsNote와 RB-201 런북을 붙인다', () => {
    const result = triageIssue({
      id: 'MSP-10',
      summary: 'route-optimizer CostAnomaly 비용 급증',
      service: 'route-optimizer',
      alarmName: 'CostAnomaly',
      category: 'cost-anomaly',
      errorRatePct: 0,
      affectedUsers: 0,
      description: '유휴 리소스 급증으로 비용이 이상 증가했다. FinOps 검토가 필요하다.',
    });
    assert.equal(result.category, 'cost-anomaly');
    assert.equal(result.severity, 'P3');
    assert.match(result.runbook, /RB-201/);
    assert.ok(result.finopsNote, 'finopsNote가 있어야 한다');
    assert.match(result.finopsNote, /FinOps/);
  });

  it("TF-IDF가 'SlowQuery ledger-db'를 db-slow-query로 분류한다 (상위 2개 + 점수 차이 포함)", () => {
    const pred = predictTfIdf('SlowQuery ledger-db 쿼리 지연 인덱스 없는 쿼리');
    assert.equal(pred.category, 'db-slow-query');
    assert.equal(pred.top2[0].category, 'db-slow-query');
    assert.ok(pred.top2[0].score > pred.top2[1].score);
    assert.ok(pred.margin > 0);
    assert.ok(pred.confidence >= 0 && pred.confidence <= 1);
    assert.equal(predictTfIdf('SlowQuery ledger-db').category, 'db-slow-query');
  });

  it('불일치 입력: split + 가장 보수적인(높은) 심각도를 최종 선택하고 불일치를 명시한다', () => {
    // 규칙: 에러율 12% → P1 / TF-IDF: db-slow-query 사전값 → P2 /
    // 템플릿 휴리스틱: 서술(지연) + 영향 500명 → P3. 3경로가 모두 다르다.
    const result = triageIssue({
      id: 'SPLIT-1',
      summary: 'SlowQuery ledger-db 쿼리 지연',
      service: 'ledger-db',
      alarmName: 'SlowQuery',
      errorRatePct: 12,
      affectedUsers: 500,
      description: '인덱스 없는 쿼리로 응답 지연이 발생하고 있다.',
    });
    assert.deepEqual(
      result.paths.map((p) => p.severity).sort(),
      ['P1', 'P2', 'P3'],
    );
    assert.equal(result.agreement, 'split');
    assert.equal(result.severity, 'P1');
    assert.match(result.finalReasoning, /불일치/);
    assert.match(result.finalReasoning, /보수적/);
  });

  it('다수결 불일치: 소수 의견이 있어도 다수결이 원칙 — 가장 보수적인 쪽을 택하지 않는다', () => {
    // 규칙 P3(2.1%, 950명) / TF-IDF cpu-saturation 사전값 P2 / 템플릿 휴리스틱 P3.
    // 2표(P3) 대 1표(P2)이므로 최종은 P3이어야 한다. 가장 보수적인 쪽(P2)이 아니다.
    const result = triageIssue({
      id: 'MAJORITY-1',
      summary: '[patient-portal] CPUUtilizationHigh — CPU 포화',
      service: 'patient-portal',
      alarmName: 'CPUUtilizationHigh',
      errorRatePct: 2.1,
      affectedUsers: 950,
      description: 'patient-portal CPU 사용률이 95%까지 올라 포화 상태다. 트래픽 급증이 원인으로 보인다.',
    });
    assert.equal(result.agreement, 'majority');
    assert.equal(result.severity, 'P3');
    assert.equal(result.slaMinutes, 240);
    assert.match(result.finalReasoning, /다수결/);
    assert.doesNotMatch(result.finalReasoning, /보수적/);
    assert.equal(
      result.ruleStatement,
      '규칙: 다수결이 원칙이다. 3경로의 심각도가 모두 다를 때(split)만 가장 보수적인(높은) 심각도를 선택한다.',
    );
  });

  it('MPT-1 대표 입력(VPN 장애, 지표 없음): 다수결 P3 — TF-IDF 폴백 P1에 끌려가지 않는다', () => {
    // 실제 Jira 이슈 MPT-1은 제목·설명만 있고 에러율/영향 사용자 수치가 없다.
    // 규칙 P3 / TF-IDF 토큰 겹침 없음 → high-error-rate 사전값 P1 / 템플릿 휴리스틱 P3.
    // 2표(P3) 대 1표(P1)이므로 최종은 다수결 P3이다.
    const result = triageIssue({
      id: 'MPT-1',
      summary: 'VPN 장애 — 원격 접속 불가',
      service: 'vpn-gateway',
      alarmName: 'UnknownAlarm',
      errorRatePct: 0,
      affectedUsers: 0,
      description: 'VPN에 연결되지 않아 원격 근무자가 접속할 수 없다.',
    });
    assert.equal(result.agreement, 'majority');
    assert.equal(result.severity, 'P3');
    assert.equal(result.slaMinutes, 240);
    assert.match(result.finalReasoning, /다수결/);
    assert.doesNotMatch(result.finalReasoning, /보수적/);
  });

  it('빈 설명 입력에서도 규칙 경로가 동작한다', () => {
    const noDescription = triageIssue({
      id: 'EMPTY-1',
      summary: 'DiskSpaceLow video-transcode',
      service: 'video-transcode',
      alarmName: 'DiskSpaceLow',
      errorRatePct: 1.2,
      affectedUsers: 300,
    });
    assert.equal(noDescription.paths[0].path, 'rule');
    assert.equal(noDescription.paths[0].category, 'disk-full');
    assert.equal(noDescription.severity, 'P3');

    const emptyDescription = triageIssue({
      id: 'EMPTY-2',
      summary: 'DiskSpaceLow video-transcode',
      service: 'video-transcode',
      alarmName: 'DiskSpaceLow',
      errorRatePct: 1.2,
      affectedUsers: 300,
      description: '',
    });
    assert.equal(emptyDescription.paths[0].category, 'disk-full');
    assert.equal(emptyDescription.severity, 'P3');
  });

  it('런북 매핑: 6개 카테고리마다 올바른 런북이 붙는다', () => {
    for (const [category, runbook] of Object.entries(RUNBOOKS)) {
      const result = triageIssue({
        id: `RB-${category}`,
        summary: `${category} test`,
        service: 'svc',
        alarmName: 'TestAlarm',
        category,
        errorRatePct: 1,
        affectedUsers: 10,
        description: '',
      });
      assert.equal(result.category, category);
      assert.equal(result.runbook, runbook);
    }
  });

  it('스모크: 시드 12건 전건을 트라이어지해도 예외가 없고, 파괴적 액션 자동 적용이 없다', () => {
    assert.equal(SEED_JIRA_ISSUES.length, 12);
    for (const issue of SEED_JIRA_ISSUES) {
      const result = triageIssue(toTriageInput(issue));
      assert.equal(result.issueId, issue.key);
      assert.equal(result.paths.length, 3);
      assert.ok(['P1', 'P2', 'P3'].includes(result.severity));
      assert.ok(result.runbook.length > 0);
      assert.ok(result.remediation.length > 0);
      assert.ok(result.slaMinutes > 0);
      assert.ok(result.finalReasoning.length > 0);
      for (const step of result.remediation) {
        if (step.autoApplied) {
          assert.ok(!BLOCKED_ACTIONS.has(step.action));
        }
      }
    }
  });

  it('TF-IDF 학습/예측 분리: trainTfIdf 모델로 predictTfIdf를 돌릴 수 있다', () => {
    const model = trainTfIdf(SEED_CORPUS);
    assert.equal(model.centroids.size, 6);
    assert.ok((model.idf.get('slow') ?? 0) > 0);
    assert.ok((model.idf.get('ledger') ?? 0) > 0);
    const pred = predictTfIdf('HighErrorRate payments-api checkout 실패', model);
    assert.equal(pred.category, 'high-error-rate');
    assert.ok(pred.confidence >= 0 && pred.confidence <= 1);
  });

  it('템플릿 휴리스틱은 결정적이다: 같은 입력에 같은 요약, 가설 1개 + 제안 2개, source는 template', () => {
    const mock = new TemplateSummarizer();
    const input = {
      summary: 'ledger-db SlowQuery 쿼리 지연',
      service: 'ledger-db',
      alarmName: 'SlowQuery',
      category: 'db-slow-query',
      errorRatePct: 6.8,
      affectedUsers: 5400,
      description: '인덱스 없는 쿼리와 커넥션 풀 포화가 의심된다.',
    };
    const first = mock.summarize(input);
    const second = mock.summarize(input);
    assert.deepEqual(first, second);
    assert.equal(first.category, 'db-slow-query');
    assert.ok(first.hypothesis.length > 0);
    assert.equal(first.suggestions.length, 2);
    assert.ok(first.reasoning.length > 0);
    assert.equal(first.source, 'template');
    assert.match(first.reasoning, /실제 LLM 아님/);
  });

  it('규칙 심각도 경계값: 원본 severity_for 임계값(10%/10000명, 3%/1500명)을 그대로 따른다', () => {
    assert.equal(severityForRule(18.4, 12400, 'high-error-rate').severity, 'P1');
    assert.equal(severityForRule(10, 0, 'high-error-rate').severity, 'P1');
    assert.equal(severityForRule(0, 10000, 'high-error-rate').severity, 'P1');
    assert.equal(severityForRule(9.9, 9999, 'high-error-rate').severity, 'P2');
    assert.equal(severityForRule(3, 0, 'db-slow-query').severity, 'P2');
    assert.equal(severityForRule(0, 1500, 'db-slow-query').severity, 'P2');
    assert.equal(severityForRule(2.9, 1499, 'disk-full').severity, 'P3');
  });
});

describe('Jira 이슈 매핑 (불일치 1번: 현재 이슈를 실제로 읽는다)', () => {
  it('MPT-1 VPN 장애 응답을 그대로 매핑한다 — 모의 MSP-101을 섞지 않는다', () => {
    const mapped = mapJiraIssueToMock({
      key: 'MPT-1',
      fields: {
        summary: 'VPN 장애 — 원격 접속 불가',
        description: {
          type: 'doc',
          version: 1,
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'VPN에 연결되지 않아 원격 근무자가 접속할 수 없다.' }] },
          ],
        },
        status: { name: 'To Do' },
        assignee: { displayName: '박지성' },
        reporter: { displayName: '박지성' },
        labels: ['vpn', 'network'],
        project: { key: 'MPT' },
        issuetype: { name: 'Task' },
        created: '2026-12-10T12:00:00+09:00',
      },
    });
    assert.equal(mapped.key, 'MPT-1');
    assert.equal(mapped.summary, 'VPN 장애 — 원격 접속 불가');
    assert.match(mapped.description, /VPN에 연결되지 않아/);
    assert.equal(mapped.isMock, false);
    assert.equal(mapped.service, 'mpt');
    // Jira 이슈에는 심각도 필드가 없으므로 매핑이 심각도를 채우지 않는다.
    assert.equal(mapped.severity, undefined);
    assert.notEqual(mapped.key, 'MSP-101');
  });

  it('ADF 설명이 없어도 빈 설명으로 매핑하고 예외를 던지지 않는다', () => {
    const mapped = mapJiraIssueToMock({ key: 'MPT-2', fields: { summary: '제목만 있는 이슈' } });
    assert.equal(mapped.key, 'MPT-2');
    assert.equal(mapped.description, '');
    assert.equal(mapped.isMock, false);
  });

  it('extractAdfText는 중첩 ADF에서 텍스트만 순서대로 뽑는다', () => {
    assert.equal(
      extractAdfText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '첫 줄' }] }, { type: 'paragraph', content: [{ type: 'text', text: '둘째 줄' }] }] }),
      '첫 줄\n둘째 줄',
    );
    assert.equal(extractAdfText(undefined), '');
  });
});

describe('Phase 2 평가 수정 — 정직한 라벨·Forge LLM 폴백·JQL 유사도', () => {
  const baseInput = {
    id: 'PH2-1',
    summary: 'payments-api HighErrorRate checkout 결제 실패',
    service: 'payments-api',
    alarmName: 'HighErrorRate',
    category: 'high-error-rate',
    errorRatePct: 18.4,
    affectedUsers: 12400,
    description: '결제 API에서 checkout 실패가 급증하고 있다.',
  };

  it('동기 트라이어지의 세 번째 경로 id는 heuristic이고 source는 template이다 (LLM이 아님)', () => {
    const result = triageIssue(baseInput);
    const third = result.paths[2];
    assert.equal(third.path, 'heuristic');
    assert.equal(third.source, 'template');
    assert.match(third.reasoning, /실제 LLM 아님/);
    assert.ok(!result.paths.some((p) => p.path === 'llm'), '동기 경로에 llm id가 없어야 한다');
  });

  it('triageIssueAsync 기본값은 템플릿 경로와 동일하고 llmSource는 template이다', async () => {
    const result = await triageIssueAsync(baseInput);
    assert.equal(result.llmSource, 'template');
    assert.equal(result.paths[2].path, 'heuristic');
    assert.equal(result.severity, 'P1');
  });

  it('triageIssueAsync(useForgeLlm)는 Forge 런타임 밖에서 템플릿으로 폴백하고 사유를 남긴다', async () => {
    const result = await triageIssueAsync(baseInput, { useForgeLlm: true });
    assert.equal(result.llmSource, 'template');
    assert.equal(result.paths[2].path, 'heuristic');
    assert.ok(result.llmFallbackNote, '폴백 사유가 있어야 한다');
    assert.match(result.llmFallbackNote, /템플릿으로 폴백/);
  });

  it('tryForgeLlmSummary는 Forge 런타임 밖에서 템플릿 요약을 반환한다', async () => {
    const attempt = await tryForgeLlmSummary({
      summary: 'ledger-db SlowQuery 쿼리 지연',
      service: 'ledger-db',
      alarmName: 'SlowQuery',
      errorRatePct: 6.8,
      affectedUsers: 5400,
      description: '인덱스 없는 쿼리 의심.',
    });
    assert.equal(attempt.usedForgeLlm, false);
    assert.equal(attempt.summary.source, 'template');
    assert.ok(attempt.llmError);
  });

  it('parseForgeLlmJson은 올바른 JSON만 받고, 이상한 심각도·카테고리는 거부한다', () => {
    const ok = parseForgeLlmJson('{"hypothesis": "가설", "suggestions": ["제안 1", "제안 2"], "severity": "P2", "category": "db-slow-query"}');
    assert.ok(ok);
    assert.equal(ok?.source, 'forge-llm');
    assert.equal(ok?.severity, 'P2');
    assert.equal(parseForgeLlmJson('{"hypothesis": "가설", "suggestions": ["하나만"], "severity": "P2", "category": "db-slow-query"}'), null);
    assert.equal(parseForgeLlmJson('{"hypothesis": "가설", "suggestions": ["a", "b"], "severity": "P9", "category": "db-slow-query"}'), null);
    assert.equal(parseForgeLlmJson('JSON이 아닌 텍스트'), null);
  });

  it('extractChatText는 문자열 content와 파트 배열 content를 둘 다 읽는다', () => {
    assert.equal(extractChatText({ choices: [{ message: { content: 'hello' } }] }), 'hello');
    assert.equal(
      extractChatText({ choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }] }),
      'ab',
    );
    assert.equal(extractChatText({}), '');
  });

  it('tokenOverlapSimilarity는 같은 단어끼리 1에 가깝고, 무관한 텍스트는 0이다', () => {
    assert.ok(tokenOverlapSimilarity('결제 승인 지연 타임아웃', '결제 승인 타임아웃 급증') > 0.4);
    assert.equal(tokenOverlapSimilarity('결제 승인 지연', '디스크 로그 로테이션'), 0);
    assert.equal(tokenOverlapSimilarity('', '결제'), 0);
  });

  it('escapeJqlText는 따옴표를 이스케이프하고, pickSearchKeywords는 라벨을 우선한다', () => {
    assert.equal(escapeJqlText('a"b\\c'), 'a\\"b\\\\c');
    assert.deepEqual(pickSearchKeywords('VPN 장애 원격 접속 불가', ['vpn', 'network']), ['vpn', 'network']);
    assert.deepEqual(pickSearchKeywords('VPN 장애 원격 접속 불가', []), ['vpn', '장애', '원격']);
  });
});
