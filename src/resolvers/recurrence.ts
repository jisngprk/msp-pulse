/**
 * 재발률 실측 — Jira 실데이터 기반 (루프 3, 2026-12-11).
 *
 * 루프 1·2까지 "재발 40% 감소"는 합성 예시로만 표시됐다. 실측 재발률을
 * 세려면 "재발"의 정의가 먼저 필요하다. 이 모듈이 쓰는 정의는 아래와
 * 같고, 패널에도 같은 정의를 그대로 표시한다:
 *
 * - 대상 기간: 최근 periodDays일(기본 90일), 같은 프로젝트.
 * - 재발 이슈: 현재 이슈와 키워드(라벨 우선, 없으면 제목 토큰 최대 3개)를
 *   1개 이상 공유하는 과거 이슈. 키워드 공유는 단어 겹침(tokenize) 기준이며,
 *   의미 유사도가 아니다. 현재 이슈 본인은 제외한다.
 * - 재발률 = 재발 이슈 수 / 같은 프로젝트·같은 기간 전체 이슈 수 × 100.
 *   분모는 Jira 검색의 `total` 필드(목록 50건 상한과 무관)이다.
 * - 키워드 검색 결과가 50건을 넘으면 재발 건수는 하한(lower bound)이다.
 *   그 경우 stats.capped=true이고 패널에 "50건 초과라 하한"이라고 밝힌다.
 *
 * 한계 (솔직히 기록한다):
 * - 키워드 공유는 "같은 유형"의 근사치다. 라벨이 없거나 제목이 짧은
 *   이슈는 재발로 잡히지 않을 수 있고, 반대로 키워드만 같은 무관한
 *   이슈가 재발로 잡힐 수 있다. 그래서 재발률은 추정치이며, MTTR처럼
 *   "실측"이라 하되 정의를 함께 표시한다.
 * - Jira에 닿지 않거나 기간 내 이슈가 없으면 합성 수치를 대신 붙이지 않고
 *   stats null + 사유를 반환한다.
 *
 * 이 모듈은 순수 함수 + 주입된 검색 콜백만 쓴다. Jira 호출은
 * resolver(index.ts)가 requestJira로 구현해 주입한다 — Forge 런타임
 * 없이 테스트할 수 있게 mttr.ts와 같은 패턴이다.
 */

import { escapeJqlText, pickSearchKeywords, tokenize } from './similarity.ts';

export interface RecurrenceCandidate {
  key: string;
  summary: string;
  labels?: string[];
}

export interface RecurrenceStats {
  /** 재발 이슈 수 (키워드 공유, 현재 이슈 제외). */
  recurrentCount: number;
  /** 같은 프로젝트·같은 기간 전체 이슈 수 (Jira `total`). */
  totalCount: number;
  /** 재발률 % (정수, 반올림). recurrentCount / totalCount × 100. */
  recurrenceRatePct: number;
  /** 집계 기간 (일). */
  periodDays: number;
  /** 재발 판정에 쓴 키워드 (라벨 우선, 없으면 제목 토큰). */
  keywords: string[];
  /** true면 키워드 검색 결과가 목록 상한(50건)을 초과해 건수는 하한이다. */
  capped: boolean;
}

export interface RecurrenceResult {
  stats: RecurrenceStats | null;
  /** 'jira-jql'이면 실제 Jira 검색 결과, 'unavailable'이면 검색 실패/데이터 없음. */
  source: 'jira-jql' | 'unavailable';
  /** 집계 불가 시 사유 (패널 표시용, 비밀값 없음). */
  reason?: string;
}

/** 재발 후보 검색용 JQL. 키워드 text 검색 + 기간 + 현재 이슈 제외. */
export function buildRecurrenceJql(
  projectKey: string,
  currentKey: string,
  keywords: string[],
  periodDays = 90,
): string {
  const safeProject = projectKey.replace(/[^A-Za-z0-9]/g, '');
  const safeCurrent = currentKey.replace(/[^A-Za-z0-9-]/g, '');
  const textClause =
    keywords.length > 0
      ? ` AND (${keywords.map((k) => `text ~ "${escapeJqlText(k)}"`).join(' OR ')})`
      : '';
  return (
    `project = "${safeProject}" AND key != "${safeCurrent}"` +
    ` AND created >= -${periodDays}d${textClause} ORDER BY updated DESC`
  );
}

/** 분모(전체 이슈 수) 검색용 JQL. 키워드 조건이 없다. */
export function buildRecurrenceTotalJql(projectKey: string, periodDays = 90): string {
  const safeProject = projectKey.replace(/[^A-Za-z0-9]/g, '');
  return `project = "${safeProject}" AND created >= -${periodDays}d ORDER BY updated DESC`;
}

/**
 * 현재 이슈와 후보 이슈가 키워드를 1개 이상 공유하면 재발로 본다.
 * 키워드는 pickSearchKeywords(라벨 우선, 없으면 제목 토큰)와 같은
 * 규칙으로 뽑는다. 비교는 tokenize(소문자·2글자 이상) 기준이다.
 */
export function isRecurrentIssue(
  current: RecurrenceCandidate,
  candidate: RecurrenceCandidate,
  keywords?: string[],
): boolean {
  if (candidate.key === current.key) return false;
  const keys = keywords ?? pickSearchKeywords(current.summary, current.labels ?? []);
  if (keys.length === 0) return false;
  const candidateTokens = new Set([
    ...tokenize(candidate.summary),
    ...(candidate.labels ?? []).flatMap((l) => [...tokenize(l)]),
  ]);
  return keys.some((k) => candidateTokens.has(k.toLowerCase()));
}

/**
 * 후보 목록에서 재발 건수·재발률을 계산한다. 전체 이슈 수(totalCount)가
 * 0 이하면 null을 반환한다 (0으로 나누지 않고 "실측 없음"으로 표시한다).
 */
export function computeRecurrence(
  current: RecurrenceCandidate,
  candidates: RecurrenceCandidate[],
  totalCount: number,
  periodDays = 90,
  keywordTotal?: number,
): RecurrenceStats | null {
  if (totalCount <= 0) return null;
  const keywords = pickSearchKeywords(current.summary, current.labels ?? []);
  const recurrent = candidates.filter((c) => isRecurrentIssue(current, c, keywords));
  // 키워드 검색 전체 건수가 가져온 목록보다 많으면 재발 건수는 하한이다.
  const capped = keywordTotal !== undefined ? keywordTotal > candidates.length : candidates.length >= 50;
  return {
    recurrentCount: recurrent.length,
    totalCount,
    recurrenceRatePct: Math.round((recurrent.length / totalCount) * 100),
    periodDays,
    keywords,
    capped,
  };
}

export interface RecurrenceSearchResult {
  issues: RecurrenceCandidate[];
  /** Jira 검색의 total (목록 상한과 무관한 전체 건수). */
  total: number;
}

/**
 * Jira에서 재발률을 집계한다. `search`는 resolver가 requestJira로
 * 구현한 콜백이다. Jira에 닿지 않으면 stats null + source
 * 'unavailable'을 반환한다 (예외를 던지지 않는다).
 */
export async function fetchRecurrenceStats(
  search: (jql: string, maxResults: number) => Promise<RecurrenceSearchResult>,
  projectKey: string,
  current: RecurrenceCandidate,
  periodDays = 90,
): Promise<RecurrenceResult> {
  if (!projectKey) {
    return { stats: null, source: 'unavailable', reason: '프로젝트 키를 알 수 없어 재발률을 집계하지 못했다.' };
  }
  try {
    const totalResult = await search(buildRecurrenceTotalJql(projectKey, periodDays), 1);
    if (totalResult.total <= 0) {
      return {
        stats: null,
        source: 'jira-jql',
        reason: `최근 ${periodDays}일 안에 해당 프로젝트 이슈가 없어 실측 재발률을 계산할 수 없다.`,
      };
    }
    const keywords = pickSearchKeywords(current.summary, current.labels ?? []);
    const keywordResult = await search(
      buildRecurrenceJql(projectKey, current.key, keywords, periodDays),
      50,
    );
    const stats = computeRecurrence(current, keywordResult.issues, totalResult.total, periodDays, keywordResult.total);
    if (!stats) {
      return { stats: null, source: 'jira-jql', reason: '재발률 계산에 필요한 전체 이슈 수가 없다.' };
    }
    return { stats, source: 'jira-jql' };
  } catch (err) {
    return {
      stats: null,
      source: 'unavailable',
      reason: `Jira 재발률 검색 중 오류가 발생했다: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
    };
  }
}
