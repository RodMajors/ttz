export interface AuthUser {
  id: bigint;
  name: string;
  wxNickname: string | null;
  guildNickname: string | null;
  avatar?: string | null;
  privilege: 0 | 1 | 2;
  guildGroupIds?: string[];
  isApproved: boolean;
  approvalStatus?: "PENDING" | "APPROVED" | "REJECTED";
  rejectReason?: string | null;
  profileComplete: boolean;
  status: number;
}

export interface AuthRequest {
  headers: Record<string, string | string[] | undefined>;
  method: string;
  query?: Record<string, unknown>;
  user?: AuthUser;
  authorizedGuildGroups?: string[];
  authSessionId?: bigint;
  authSource?: "bearer" | "cookie";
  requestId?: string;
}
