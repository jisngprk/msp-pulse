/**
 * Teamwork Graph 연동 — 실제 호출 코드 + 정직한 상태 보고.
 *
 * 조사 결과 (2026-12-11, 공식 문서 기준):
 * - Teamwork Graph API는 Preview이며, Forge에서는
 *   `api.asUser().requestTeamworkGraph(GraphQL, variables)`로 호출한다.
 * - 이 앱이 쓰는 @forge/api 5.3.0에는 requestTeamworkGraph가 없다
 *   (8.x부터 제공). 그래서 여기서는 5.3.0에 있는 `requestGraph`로
 *   echo 쿼리를 시도해 연결 가능 여부만 진단한다. requestGraph가
 *   실패하면 Graph는 '미연동'으로 보고하고, 패널은 JQL 유사 이슈로
 *   동작한다. 스텁처럼 성공한 척 모의 데이터를 반환하지 않는다.
 * - "유사 이슈"에 맞는 curated 쿼리는 카탈로그에 없다. 유사 이슈를
 *   Graph로 하려면 persisted Cypher 쿼리를 Query Builder
 *   (https://teamwork-graph.atlassian.com/query-builder)에서 앱에
 *   등록해야 하고, 그 등록은 Park(앱 기여자)이 브라우저에서 직접
 *   해야 한다. 등록 전에는 Graph 보너스($1,500) 자격이 없다.
 *   Devpost·README에서 Teamwork Graph 보너스를 주장하지 않는다.
 * - 루프 3에서 등록·실행 코드를 준비했다: src/resolvers/teamworkGraphQueries.ts
 *   (유사 이슈 Cypher 초안 + customQuery GraphQL 빌더 + 응답 파서 +
 *   실행기). queryKey가 비어 있으면 실행하지 않는다.
 * - manifest에 read:graph:issue:jira / read:graph:user:atlassian
 *   스코프를 추가했다. 스코프 추가는 조직 관리자의 설치 승인
 *   (재설치)이 필요하므로, 배포 후 관리자가 승인해야 실제 호출이
 *   데이터를 반환한다. 승인 없으면 쿼리는 빈 결과를 낸다.
 */
import api from '@forge/api';

export type TeamworkGraphStatus =
  | 'ok'
  | 'unavailable-sdk'
  | 'error'
  | 'not-configured';

export interface TeamworkGraphCheck {
  status: TeamworkGraphStatus;
  /** 사람이 읽을 수 있는 상태 설명. 패널·문서에 그대로 쓴다. */
  detail: string;
  /** echo 쿼리가 반환한 값 (성공 시에만). */
  echo?: string;
}

/**
 * Teamwork Graph 연결 진단. echo 쿼리만 보낸다 — 데이터를 읽지 않는다.
 * 어떤 경우에도 예외를 던지지 않고 상태를 반환한다.
 */
export async function checkTeamworkGraph(): Promise<TeamworkGraphCheck> {
  try {
    const asUser = api.asUser() as unknown as {
      requestGraph?: (
        query: string,
        variables?: unknown,
      ) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
      requestTeamworkGraph?: (
        query: string,
        variables?: unknown,
      ) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
    };
    const call = asUser.requestTeamworkGraph ?? asUser.requestGraph;
    if (!call) {
      return {
        status: 'unavailable-sdk',
        detail:
          '설치된 @forge/api에 Teamwork Graph 호출 메서드가 없다. @forge/api 8.x 업그레이드와 persisted Cypher 쿼리 등록이 필요하다.',
      };
    }
    const res = await call('query msp_pulse_echo { echo(myString: "msp-pulse") }');
    if (!res.ok) {
      return {
        status: 'error',
        detail: `Teamwork Graph echo 쿼리가 HTTP ${res.status}로 실패했다. 스코프 승인 또는 조직 관리자 권한을 확인해야 한다.`,
      };
    }
    const json = (await res.json()) as { data?: { echo?: string }; errors?: Array<{ message?: string }> };
    if (json.errors?.length) {
      return {
        status: 'error',
        detail: `Teamwork Graph가 오류를 반환했다: ${json.errors[0]?.message ?? '알 수 없는 오류'}`,
      };
    }
    if (typeof json.data?.echo === 'string') {
      return { status: 'ok', detail: 'Teamwork Graph echo 쿼리 성공.', echo: json.data.echo };
    }
    return {
      status: 'not-configured',
      detail: 'Teamwork Graph에 연결됐으나 echo 응답이 없어, 스코프가 승인되지 않았을 수 있다.',
    };
  } catch (err) {
    return {
      status: 'error',
      detail: `Teamwork Graph 진단 중 예외 발생: ${err instanceof Error ? err.message : '알 수 없는 오류'}`,
    };
  }
}
