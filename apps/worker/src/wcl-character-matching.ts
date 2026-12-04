export type WclReportActorIdentity = {
  name: string;
  server?: string | null;
};

export type VerifiedCharacterIdentity = {
  name: string;
  serverName: string;
  wclVerificationStatus: number;
};

/** WCL 报告中的 gameID 是游戏侧 Actor ID，不是 characters.wcl_id；自动绑定只使用已审核的角色名与服务器。 */
export function matchVerifiedWclActor<T extends VerifiedCharacterIdentity>(
  actor: WclReportActorIdentity,
  characters: readonly T[],
): T | undefined {
  if (!actor.server) return undefined;
  const actorName = normalizeIdentity(actor.name);
  const actorServer = normalizeIdentity(actor.server);
  const matches = characters.filter(
    (character) =>
      character.wclVerificationStatus === 2 &&
      normalizeIdentity(character.name) === actorName &&
      normalizeIdentity(character.serverName) === actorServer,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function normalizeIdentity(value: string): string {
  return value.normalize("NFKC").replace(/[\s-]/g, "").toLocaleLowerCase("zh-CN");
}
