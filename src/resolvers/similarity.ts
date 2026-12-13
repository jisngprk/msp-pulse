/**
 * 유사 이슈 판정 — 순수 함수. Forge 런타임이 없어도 테스트할 수 있다.
 *
 * Teamwork Graph의 "유사 이슈"는 아직 이 앱에 없다(등록된 persisted
 * Cypher 쿼리가 없고, @forge/api 5.3.0에는 requestTeamworkGraph가
 * 없어서다 — 자세한 것은 src/resolvers/teamworkGraph.ts 참조).
 * 그 대신 실제 Jira 데이터로 유사 이슈를 찾는다: JQL text 검색으로
 * 후보를 가져온 뒤, 아래 토큰 겹침(Jaccard) 유사도로 순위를 매긴다.
 * 유사도는 TF-IDF 코사인 같은 의미 유사도가 아니라 단어 겹침 비율이라
 * 패널에 "단어 겹침 유사도"라고 그대로 표시한다.
 */

/** 텍스트를 소문자 토큰 집합으로 바꾼다. 2글자 미만 토큰은 버린다. */
export function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9가-힣]+/u)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2),
  );
}

/** Jaccard 유사도 0~1. 둘 다 비어 있으면 0. */
export function tokenOverlapSimilarity(a: string, b: string): number {
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  return intersection / (setA.size + setB.size - intersection);
}

/** JQL text 검색용: 따옴표·백슬래시를 이스케이프하고 길이를 자른다. */
export function escapeJqlText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').slice(0, 100);
}

/**
 * 현재 이슈에서 JQL 검색 키워드를 뽑는다. 라벨을 우선 쓰고, 없으면
 * 제목에서 3글자 이상 토큰을 최대 3개까지 쓴다.
 */
export function pickSearchKeywords(summary: string, labels: string[]): string[] {
  const fromLabels = labels.map((l) => l.trim()).filter((l) => l.length >= 2);
  if (fromLabels.length > 0) return fromLabels.slice(0, 3);
  // 한국어 단어는 2글자가 흔하므로 2글자부터 쓴다.
  return [...tokenize(summary)].slice(0, 3);
}
