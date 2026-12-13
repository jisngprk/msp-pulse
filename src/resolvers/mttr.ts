/**
 * 실측 MTTR — Jira 해결 이슈의 생성→해결 시간을 직접 집계한다.
 *
 * 루프 2 (2026-12-11): EVALUATION.md·PHASE2-EVAL.md의 합성 수치
 * "MTTR 38분 → 19분, 재발 40% 감소"를 교체하는 것이 목표다. 이 모듈은
 * 순수 함수만 둔다. Jira 호출은 resolver(index.ts)가 `searchResolvedIssues`
 * 콜백으로 주입한다 — 그래야 Forge 런타임 없이 테스트할 수 있다.
 *
 * 집계 방식: 최근 periodDays일 안에 해결된 이슈(created·resolutiondate가
 * 둘 다 있는 것만) 대상으로 생성→해결 소요 시간(분)을 구하고 중앙값·
 * 평균·최소·최대를 낸다. 중앙값을 대표값으로 쓴다 (평균은 장기간 미해결
 * 이슈 하나에 크게 흔들리기 때문이다). 해결 이슈가 없으면 null을 반환하고
 * 호출한 쪽이 "실측 없음"을 솔직히 표시한다. 합성 수치를 대신 붙이지 않는다.
 */

export interface ResolvedIssueTime {
  key: string;
  /** Jira created (ISO 8601). */
  created: string;
  /** Jira resolutiondate (ISO 8601). 비어 있으면 집계에서 제외한다. */
  resolutiondate?: string | null;
}

export interface MttrStats {
  /** 집계된 해결 이슈 수. */
  count: number;
  /** 중앙값 (분, 정수). 대표값. */
  medianMinutes: number;
  /** 평균 (분, 정수). */
  meanMinutes: number;
  minMinutes: number;
  maxMinutes: number;
  /** 집계 기간 (일). */
  periodDays: number;
}

export interface MttrResult {
  stats: MttrStats | null;
  /** 'jira-jql'이면 실제 Jira 검색 결과, 'unavailable'이면 검색 실패/데이터 없음. */
  source: 'jira-jql' | 'unavailable';
  /** 검색 실패 시 사유 (디버깅·패널 표시용, 비밀값 없음). */
  reason?: string;
}

/** 해결된 이슈 검색용 JQL. resolutiondate가 있는 이슈만, 최근 N일. */
export function buildMttrJql(projectKey: string, periodDays = 90): string {
  const safeKey = projectKey.replace(/[^A-Za-z0-9]/g, '');
  return (
    `project = "${safeKey}" AND resolutiondate is not EMPTY ` +
    `AND resolutiondate >= -${periodDays}d ORDER BY resolutiondate DESC`
  );
}

/**
 * 생성→해결 소요 시간(분) 목록에서 통계를 낸다. 날짜가 잘못됐거나
 * 해결 시각이 생성 시각보다 앞선 이슈는 제외한다. 유효한 이슈가
 * 없으면 null을 반환한다.
 */
export function computeMttr(issues: ResolvedIssueTime[], periodDays = 90): MttrStats | null {
  const durations: number[] = [];
  for (const issue of issues) {
    if (!issue.resolutiondate) continue;
    const created = Date.parse(issue.created);
    const resolved = Date.parse(issue.resolutiondate);
    if (Number.isNaN(created) || Number.isNaN(resolved)) continue;
    const minutes = (resolved - created) / 60000;
    if (minutes < 0) continue;
    durations.push(minutes);
  }
  if (durations.length === 0) return null;
  durations.sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const median =
    durations.length % 2 === 1
      ? durations[mid]
      : (durations[mid - 1] + durations[mid]) / 2;
  const mean = durations.reduce((s, d) => s + d, 0) / durations.length;
  return {
    count: durations.length,
    medianMinutes: Math.round(median),
    meanMinutes: Math.round(mean),
    minMinutes: Math.round(durations[0]),
    maxMinutes: Math.round(durations[durations.length - 1]),
    periodDays,
  };
}

/**
 * Jira에서 해결 이슈를 검색해 MTTR을 집계한다. `searchResolvedIssues`는
 * resolver가 requestJira로 구현한 콜백이다. Jira에 닿지 않으면
 * stats null + source 'unavailable'을 반환한다 (예외를 던지지 않는다).
 */
export async function fetchMttrStats(
  searchResolvedIssues: (jql: string) => Promise<ResolvedIssueTime[]>,
  projectKey: string,
  periodDays = 90,
): Promise<MttrResult> {
  if (!projectKey) {
    return { stats: null, source: 'unavailable', reason: '프로젝트 키를 알 수 없어 MTTR을 집계하지 못했다.' };
  }
  try {
    const issues = await searchResolvedIssues(buildMttrJql(projectKey, periodDays));
    const stats = computeMttr(issues, periodDays);
    if (!stats) {
      return {
        stats: null,
        source: 'jira-jql',
        reason: `최근 ${periodDays}일 안에 해결된 이슈가 없어 실측 MTTR을 계산할 수 없다.`,
      };
    }
    return { stats, source: 'jira-jql' };
  } catch (err) {
    return {
      stats: null,
      source: 'unavailable',
      reason: `Jira MTTR 검색 중 오류가 발생했다: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
    };
  }
}
