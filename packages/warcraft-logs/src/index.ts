const WCL_OAUTH_ORIGIN = "https://www.warcraftlogs.com";
const WCL_API_ORIGINS = { global: WCL_OAUTH_ORIGIN, cn: "https://cn.warcraftlogs.com" } as const;

export type WclRegion = keyof typeof WCL_API_ORIGINS;

export interface WclActor {
  id: number;
  name: string;
  type: string;
  subType?: string | null;
  server?: string | null;
  gameID?: number | null;
}

export interface WclFight {
  id: number;
  encounterID: number;
  name?: string;
  difficulty?: number | null;
  friendlyPlayers?: number[] | null;
  startTime: number;
  endTime: number;
  kill: boolean;
}

export interface WclReportData {
  code: string;
  title: string;
  startTime: number;
  endTime: number;
  fights: WclFight[];
  actors: WclActor[];
}

export interface WclCharacter {
  id: number;
  canonicalID: number;
  name: string;
  classID: number;
  claimed?: boolean | null;
  level?: number | null;
  hidden?: boolean | null;
  faction?: { id: number; name: string } | null;
  server: { id?: number; slug: string; name: string; region?: { slug: string; name: string } | null };
  guilds?: Array<{ id: number; name: string }> | null;
  gameData?: unknown;
}

export interface WclServer {
  id: number;
  name: string;
  slug: string;
  blizzardID?: number | null;
  connectedRealmID?: number | null;
}

export interface WclClassDefinition {
  id: number;
  name: string;
  slug: string;
  specs: Array<{ id: number; name: string; slug: string }>;
}

export interface WclRaidZoneInfo {
  id: number;
  name: string;
  encounters: Array<{ id: number; name: string }>;
}

export interface WclGuildReportFight {
  id: number;
  encounterId: number;
  name: string;
  difficulty: number;
  kill: boolean;
  bossPercent: number | null;
  fightPercent: number | null;
  startTime: number;
  endTime: number;
  friendlyPlayers: string[];
  phaseData: WclFightPhaseData | null;
}

export interface WclFightPhaseData {
  phases: Array<{ id: number; name: string; isIntermission: boolean }>;
  transitions: Array<{ phaseId: number; offsetMs: number }>;
}

export interface WclFightMetricPoint {
  timeMs: number;
  dps: number;
  hps: number;
  dtps: number;
}

export interface WclFightMetricGraph {
  durationMs: number;
  points: WclFightMetricPoint[];
}

export interface WclGuildReportsPage {
  reports: Array<{
    code: string;
    startTime: number;
    phases: Array<{ encounterId: number; phases: Array<{ id: number; name: string; isIntermission: boolean }> }>;
    fights: WclGuildReportFight[];
  }>;
  hasMorePages: boolean;
}

export interface WclGuildAttendancePlayer {
  name: string;
  type: string;
  /** WCL 标记：1 为出席，2 为出席但替补。 */
  presence: 1 | 2;
}

export interface WclGuildAttendanceReport {
  code: string;
  startTime: number;
  zone: { id: number; name: string } | null;
  players: WclGuildAttendancePlayer[];
}

export interface WclGuildAttendancePage {
  total: number;
  perPage: number;
  currentPage: number;
  lastPage: number;
  from: number | null;
  to: number | null;
  hasMorePages: boolean;
  reports: WclGuildAttendanceReport[];
}

export interface WclFightMatchInput {
  reportCode: string;
  startedAt: number;
  durationMs: number;
  players: readonly string[];
}

export interface WclFightMatchCandidate {
  startedAt: number;
  durationMs: number;
  players: readonly string[];
  reportCodes: readonly string[];
}

/** 按已有报告证据、开战与结束时间及玩家阵容匹配同一场 Pull。
 *
 * @param fight 当前 WCL fight 及其记录者报告、绝对时间和友方玩家标识。
 * @param candidates 已有的候选 Pull 及其来源报告与玩家集合。
 * @param toleranceMs 同公会报告开始/结束时间默认容差，默认 5000 毫秒。
 * @returns 唯一且符合去重规则的候选；没有或存在多个候选时返回 undefined。
 * @remarks 超过默认时间容差时要求 30 秒内且玩家 Jaccard 重合度至少 70%；同一报告中的 fight 不作为跨报告重复。
 */
export function findMatchingGuildFight<T extends WclFightMatchCandidate>(
  fight: WclFightMatchInput,
  candidates: T[],
  toleranceMs = 5000,
): T | undefined {
  const fightPlayers = new Set(fight.players);
  const rosterSimilarity = (players: readonly string[]) => {
    const candidatePlayers = new Set(players);
    const overlap = [...fightPlayers].filter((player) => candidatePlayers.has(player)).length;
    return overlap / Math.max(1, new Set([...fightPlayers, ...candidatePlayers]).size);
  };
  const matches = candidates.filter((candidate) => {
    if (candidate.reportCodes.includes(fight.reportCode)) return false;
    const startGap = Math.abs(candidate.startedAt - fight.startedAt);
    const endGap = Math.abs(candidate.startedAt + candidate.durationMs - fight.startedAt - fight.durationMs);
    if (startGap <= toleranceMs && endGap <= toleranceMs) {
      return !candidate.players.length || !fightPlayers.size || rosterSimilarity(candidate.players) >= 0.5;
    }
    return (
      startGap <= 30_000 &&
      endGap <= 30_000 &&
      candidate.players.length > 0 &&
      fightPlayers.size > 0 &&
      rosterSimilarity(candidate.players) >= 0.7
    );
  });
  return matches.length === 1 ? matches[0] : undefined;
}

/** 根据进度同步已去重的 fight 证据，将相互重叠的报告代码归为同组。
 *
 * @param evidence 每条报告与其已去重 Pull 标识的关系。
 * @returns 至少共享一个 Pull 的传递闭包报告组；不含只出现一次的报告。
 * @remarks 此函数不会自行推断时间或阵容匹配；fightKey 必须来自已验证的进度同步证据。
 */
export function groupReportsBySharedFightEvidence(
  evidence: Array<{ reportCode: string; fightKey: string }>,
): string[][] {
  const parents = new Map<string, string>();
  const find = (reportCode: string): string => {
    const parent = parents.get(reportCode);
    if (!parent) {
      parents.set(reportCode, reportCode);
      return reportCode;
    }
    if (parent === reportCode) return reportCode;
    const root = find(parent);
    parents.set(reportCode, root);
    return root;
  };
  const union = (left: string, right: string) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parents.set(rightRoot, leftRoot);
  };
  const firstReportByFight = new Map<string, string>();
  for (const entry of evidence) {
    find(entry.reportCode);
    const firstReport = firstReportByFight.get(entry.fightKey);
    if (firstReport) union(firstReport, entry.reportCode);
    else firstReportByFight.set(entry.fightKey, entry.reportCode);
  }
  const groups = new Map<string, string[]>();
  for (const reportCode of parents.keys()) {
    const root = find(reportCode);
    const group = groups.get(root) ?? [];
    group.push(reportCode);
    groups.set(root, group);
  }
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .map((group) => group.sort((left, right) => left.localeCompare(right)))
    .sort((left, right) => (left.at(0) ?? "").localeCompare(right.at(0) ?? ""));
}

export interface WclCurrentUser {
  id: number;
  name: string;
  battleTag?: string | null;
  characters: WclCharacter[];
}

export class WarcraftLogsClient {
  private cachedToken?: { value: string; expiresAt: number };
  private tokenRequest?: Promise<string>;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly request: typeof fetch = fetch,
  ) {}

  authorizationUrl(input: { redirectUri: string; state: string; codeChallenge: string }) {
    this.requireCredentials();
    const url = new URL(`${WCL_OAUTH_ORIGIN}/oauth/authorize`);
    url.searchParams.set("client_id", this.clientId);
    url.searchParams.set("redirect_uri", input.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("state", input.state);
    url.searchParams.set("code_challenge", input.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return url.href;
  }

  async exchangeAuthorizationCode(input: { code: string; redirectUri: string; codeVerifier: string }) {
    this.requireCredentials();
    const response = await this.request(`${WCL_OAUTH_ORIGIN}/oauth/token`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: input.redirectUri,
        code_verifier: input.codeVerifier,
      }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    return parseAccessToken(response, "authorization code");
  }

  async getCurrentUser(accessToken: string, region: WclRegion = "cn"): Promise<WclCurrentUser> {
    const data = await this.graphqlUser<{ userData: { currentUser: WclCurrentUser | null } }>(
      accessToken,
      region,
      [
        "query TTZCurrentUser {",
        " userData { currentUser {",
        " id name battleTag",
        " characters {",
        " id canonicalID name classID claimed",
        " server { slug name region { slug name } }",
        " }",
        " } }",
        "}",
      ].join(" "),
      {},
    );
    if (!data.userData.currentUser) throw new Error("WCL current user was not returned");
    return { ...data.userData.currentUser, characters: data.userData.currentUser.characters ?? [] };
  }

  async getCharacter(
    name: string,
    serverSlug: string,
    serverRegion: string,
    region: WclRegion = "cn",
  ): Promise<WclCharacter | null> {
    const query = [
      "query TTZCharacter($name: String!, $serverSlug: String!, $serverRegion: String!) {",
      " characterData { character(name: $name, serverSlug: $serverSlug, serverRegion: $serverRegion) {",
      " id canonicalID name classID level hidden",
      " faction { id name }",
      " server { id slug name region { slug name } }",
      " guilds { id name }",
      " gameData",
      " } }",
      "}",
    ].join(" ");
    const data = await this.graphqlClient<{ characterData: { character: WclCharacter | null } }>(region, query, {
      name,
      serverSlug,
      serverRegion,
    });
    return data.characterData.character;
  }

  async getChinaServers(page = 1): Promise<{ data: WclServer[]; hasMorePages: boolean }> {
    const query = [
      "query TTZChinaServers($page: Int) {",
      " worldData { region(id: 5) { servers(limit: 400, page: $page) {",
      " data { id name slug blizzardID connectedRealmID } has_more_pages",
      " } } }",
      "}",
    ].join(" ");
    const result = await this.graphqlClient<{
      worldData: { region: { servers: { data: WclServer[]; has_more_pages: boolean } } | null };
    }>("cn", query, { page });
    const servers = result.worldData.region?.servers;
    return { data: servers?.data ?? [], hasMorePages: servers?.has_more_pages ?? false };
  }

  async getClasses(region: WclRegion = "cn"): Promise<WclClassDefinition[]> {
    const query = "query TTZClasses { gameData { classes { id name slug specs { id name slug } } } }";
    const result = await this.graphqlClient<{ gameData: { classes: WclClassDefinition[] } }>(region, query, {});
    return result.gameData.classes;
  }

  async getRaidZoneInfo(region: WclRegion = "cn"): Promise<WclRaidZoneInfo[]> {
    const result = await this.graphqlClient<{ worldData: { zones: WclRaidZoneInfo[] } }>(
      region,
      "query TTZRaidZones { worldData { zones { id name encounters { id name } } } }",
      {},
    );
    return result.worldData.zones ?? [];
  }

  async getGuildReportPage(input: {
    guildId: number;
    zoneId: number;
    page: number;
    region?: WclRegion;
    startTime?: number;
    endTime?: number;
  }): Promise<WclGuildReportsPage> {
    const fields =
      "id encounterID name difficulty kill bossPercentage fightPercentage startTime endTime friendlyPlayers phaseTransitions { id startTime }";
    const query = [
      "query TTZGuildReports($guildId: Int!, $zoneId: Int!, $page: Int!, $startTime: Float, $endTime: Float) {",
      " reportData { reports(guildID: $guildId, zoneID: $zoneId, startTime: $startTime, endTime: $endTime, limit: 10, page: $page) {",
      ' data { code startTime phases { encounterID phases { id name isIntermission } } masterData { actors(type: "Player") { id gameID name server } } heroicFights: fights(difficulty: 4) { ' +
        fields +
        " } mythicFights: fights(difficulty: 5) { " +
        fields +
        " } }",
      " has_more_pages } }",
      "}",
    ].join(" ");
    const data = await this.graphqlClient<{
      reportData: {
        reports: {
          data: Array<{
            code: string;
            startTime: number;
            phases: Array<{
              encounterID: number;
              phases: Array<{ id: number; name: string; isIntermission: boolean }>;
            }>;
            masterData?: {
              actors: Array<{ id: number; gameID: number | null; name: string; server: string | null }>;
            } | null;
            heroicFights: Array<
              Omit<WclGuildReportFight, "encounterId" | "bossPercent" | "friendlyPlayers"> & {
                encounterID: number;
                bossPercentage: number | null;
                fightPercentage: number | null;
                phaseTransitions: Array<{ id: number; startTime: number }>;
                friendlyPlayers: number[];
              }
            >;
            mythicFights: Array<
              Omit<WclGuildReportFight, "encounterId" | "bossPercent"> & {
                encounterID: number;
                bossPercentage: number | null;
                fightPercentage: number | null;
                phaseTransitions: Array<{ id: number; startTime: number }>;
                friendlyPlayers: number[];
              }
            >;
          }>;
          has_more_pages: boolean;
        };
      };
    }>(input.region ?? "cn", query, {
      guildId: input.guildId,
      zoneId: input.zoneId,
      page: input.page,
      ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
      ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
    });
    const result = data.reportData.reports;
    return {
      hasMorePages: result.has_more_pages ?? false,
      reports: (result.data ?? []).map((report) => {
        const players = new Map(
          (report.masterData?.actors ?? []).map((actor) => [
            actor.id,
            String(actor.gameID ?? `${actor.name.toLocaleLowerCase()}-${actor.server ?? ""}`),
          ]),
        );
        return {
          code: report.code,
          startTime: report.startTime,
          phases: (report.phases ?? []).map((item) => ({
            encounterId: item.encounterID,
            phases: item.phases ?? [],
          })),
          fights: [...(report.heroicFights ?? []), ...(report.mythicFights ?? [])].map((fight) => {
            const phases = report.phases?.find((item) => item.encounterID === fight.encounterID)?.phases ?? [];
            const durationMs = fight.endTime - fight.startTime;
            const transitions = (fight.phaseTransitions ?? []).map((transition) => ({
              phaseId: transition.id,
              offsetMs: Math.max(0, Math.min(durationMs, transition.startTime - fight.startTime)),
            }));
            return {
              id: fight.id,
              encounterId: fight.encounterID,
              name: fight.name,
              difficulty: fight.difficulty,
              kill: fight.kill,
              bossPercent: fight.bossPercentage,
              fightPercent: fight.fightPercentage,
              startTime: fight.startTime,
              endTime: fight.endTime,
              friendlyPlayers: (fight.friendlyPlayers ?? [])
                .map((id) => players.get(id))
                .filter((id): id is string => !!id),
              phaseData: phases.length || transitions.length ? { phases, transitions } : null,
            };
          }),
        };
      }),
    };
  }

  /** 查询 WCL 公会在指定副本与可选公会标签下的分页出勤数据。
   *
   * @param input 公会、副本、页码及可选公会标签筛选条件。
   * @returns 报告场次、玩家职业以及出席/替补标记。
   * @throws RangeError 每页数量超出 WCL API 的 1–25 限制。
   * @remarks API 没有时间范围参数，调用方需要分页后按 `startTime` 本地筛选；玩家项仅提供名称与职业，不含角色 ID 或服务器字段。
   */
  async getGuildAttendancePage(input: {
    guildId: number;
    zoneId?: number;
    guildTagId?: number;
    page: number;
    limit?: number;
    region?: WclRegion;
  }): Promise<WclGuildAttendancePage> {
    const limit = input.limit ?? 25;
    if (!Number.isInteger(limit) || limit < 1 || limit > 25) {
      throw new RangeError("WCL guild attendance page size must be between 1 and 25");
    }
    const query = [
      "query TTZGuildAttendance($guildId: Int!, $guildTagId: Int, $zoneId: Int, $page: Int, $limit: Int) {",
      " guildData { guild(id: $guildId) {",
      " attendance(guildTagID: $guildTagId, zoneID: $zoneId, page: $page, limit: $limit) {",
      " total per_page current_page last_page from to has_more_pages",
      " data { code startTime zone { id name } players { name type presence } }",
      " } } }",
      "}",
    ].join(" ");
    const data = await this.graphqlClient<{
      guildData: {
        guild: {
          attendance: {
            total: number;
            per_page: number;
            current_page: number;
            last_page: number;
            from: number | null;
            to: number | null;
            has_more_pages: boolean;
            data: Array<{
              code: string;
              startTime: number;
              zone: { id: number; name: string } | null;
              players: WclGuildAttendancePlayer[];
            }>;
          };
        } | null;
      };
    }>(input.region ?? "cn", query, {
      guildId: input.guildId,
      ...(input.guildTagId !== undefined ? { guildTagId: input.guildTagId } : {}),
      ...(input.zoneId !== undefined ? { zoneId: input.zoneId } : {}),
      page: input.page,
      limit,
    });
    const attendance = data.guildData.guild?.attendance;
    if (!attendance) throw new Error("WCL guild attendance was not returned");
    return {
      total: attendance.total,
      perPage: attendance.per_page,
      currentPage: attendance.current_page,
      lastPage: attendance.last_page,
      from: attendance.from,
      to: attendance.to,
      hasMorePages: attendance.has_more_pages,
      reports: attendance.data ?? [],
    };
  }

  async getFightMetricGraph(code: string, fightId: number, region: WclRegion = "cn"): Promise<WclFightMetricGraph> {
    const fightQuery = [
      "query TTZFights($code: String!, $fightIDs: [Int!]) {",
      " reportData { report(code: $code) { fights(fightIDs: $fightIDs) { id startTime endTime } } }",
      "}",
    ].join(" ");
    const fightResult = await this.graphqlClient<{
      reportData: { report: { fights: Array<{ id: number; startTime: number; endTime: number }> } | null };
    }>(region, fightQuery, { code, fightIDs: [fightId] });
    const fight = fightResult.reportData.report?.fights.find((item) => item.id === fightId);
    if (!fight) throw new Error("WCL fight was not found or is not public");
    const durationMs = Math.max(0, fight.endTime - fight.startTime);
    if (durationMs <= 0) throw new Error("WCL fight has no duration");

    const graphQuery = [
      "query TTZFightMetricGraphs($code: String!, $fightIDs: [Int!], $startTime: Float!, $endTime: Float!) {",
      " reportData { report(code: $code) {",
      " damage: graph(dataType: DamageDone, fightIDs: $fightIDs, startTime: $startTime, endTime: $endTime)",
      " healing: graph(dataType: Healing, fightIDs: $fightIDs, startTime: $startTime, endTime: $endTime)",
      " damageTaken: graph(dataType: DamageTaken, fightIDs: $fightIDs, startTime: $startTime, endTime: $endTime)",
      " } }",
      "}",
    ].join(" ");
    type RawGraph = {
      data?: {
        series?: Array<{
          pointStart?: number | null;
          pointInterval?: number | null;
          data?: Array<number | null> | null;
        }> | null;
      } | null;
    } | null;
    const graphResult = await this.graphqlClient<{
      reportData: {
        report: { damage: RawGraph; healing: RawGraph; damageTaken: RawGraph } | null;
      };
    }>(region, graphQuery, {
      code,
      fightIDs: [fightId],
      startTime: fight.startTime,
      endTime: fight.endTime,
    });
    const report = graphResult.reportData.report;
    if (!report) throw new Error("WCL report was not found or is not public");

    const points = new Map<number, WclFightMetricPoint>();
    const append = (graph: RawGraph, metric: "dps" | "hps" | "dtps") => {
      for (const series of graph?.data?.series ?? []) {
        const pointStart = Number.isFinite(series.pointStart) ? (series.pointStart as number) : fight.startTime;
        const pointInterval =
          Number.isFinite(series.pointInterval) && (series.pointInterval as number) > 0
            ? (series.pointInterval as number)
            : 1000;
        for (const [index, value] of (series.data ?? []).entries()) {
          if (typeof value !== "number" || !Number.isFinite(value)) continue;
          const timeMs = Math.max(
            0,
            Math.min(durationMs, Math.round(pointStart + index * pointInterval - fight.startTime)),
          );
          const point = points.get(timeMs) ?? { timeMs, dps: 0, hps: 0, dtps: 0 };
          point[metric] += value;
          points.set(timeMs, point);
        }
      }
    };
    append(report.damage, "dps");
    append(report.healing, "hps");
    append(report.damageTaken, "dtps");
    return { durationMs, points: [...points.values()].sort((a, b) => a.timeMs - b.timeMs) };
  }

  async getReport(code: string, region: WclRegion = "global"): Promise<WclReportData> {
    const query = [
      "query TTZReport($code: String!) {",
      " reportData { report(code: $code) {",
      " code title startTime endTime",
      " fights { id encounterID name difficulty friendlyPlayers startTime endTime kill }",
      ' masterData { actors(type: "Player") { id name type subType server gameID } }',
      " } }",
      "}",
    ].join(" ");
    const data = await this.graphqlClient<{
      reportData: {
        report: (Omit<WclReportData, "actors"> & { masterData: { actors: WclActor[] } }) | null;
      };
    }>(region, query, { code });
    const report = data.reportData.report;
    if (!report) throw new Error("WCL report was not found or is not public");
    return {
      code: report.code,
      title: report.title,
      startTime: report.startTime,
      endTime: report.endTime,
      fights: report.fights,
      actors: report.masterData.actors,
    };
  }

  private graphqlClient<T>(region: WclRegion, query: string, variables: Record<string, unknown>) {
    return this.graphql<T>(`${WCL_API_ORIGINS[region]}/api/v2/client`, this.accessToken(), query, variables);
  }

  private graphqlUser<T>(accessToken: string, region: WclRegion, query: string, variables: Record<string, unknown>) {
    return this.graphql<T>(`${WCL_API_ORIGINS[region]}/api/v2/user`, Promise.resolve(accessToken), query, variables);
  }

  private async graphql<T>(
    endpoint: string,
    accessToken: Promise<string>,
    query: string,
    variables: Record<string, unknown>,
  ): Promise<T> {
    const response = await this.request(endpoint, {
      method: "POST",
      headers: {
        authorization: `Bearer ${await accessToken}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`WCL GraphQL request failed with HTTP ${response.status}`);
    const payload = (await response.json()) as { data?: T; errors?: Array<{ message: string }> };
    if (payload.errors?.length || !payload.data) {
      throw new Error(payload.errors?.map((error) => error.message).join("; ") ?? "WCL response was empty");
    }
    return payload.data;
  }

  private async accessToken() {
    if (this.cachedToken && this.cachedToken.expiresAt > Date.now() + 30_000) return this.cachedToken.value;
    if (this.tokenRequest) return this.tokenRequest;
    this.tokenRequest = this.requestAccessToken();
    try {
      return await this.tokenRequest;
    } finally {
      this.tokenRequest = undefined;
    }
  }

  private async requestAccessToken() {
    this.requireCredentials();
    const response = await this.request(`${WCL_OAUTH_ORIGIN}/oauth/token`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64")}`,
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(10_000),
    });
    const token = await parseAccessToken(response, "client credentials");
    this.cachedToken = { value: token.accessToken, expiresAt: Date.now() + token.expiresIn * 1000 };
    return token.accessToken;
  }

  private requireCredentials() {
    if (!this.clientId || !this.clientSecret) throw new Error("WCL API credentials are not configured");
  }
}

async function parseAccessToken(response: Response, flow: string) {
  if (!response.ok) throw new Error(`WCL OAuth ${flow} request failed with HTTP ${response.status}`);
  const payload = (await response.json()) as { access_token?: string; expires_in?: number; token_type?: string };
  if (!payload.access_token || !payload.expires_in) throw new Error("WCL OAuth response is missing an access token");
  return {
    accessToken: payload.access_token,
    expiresIn: payload.expires_in,
    tokenType: payload.token_type ?? "Bearer",
  };
}
