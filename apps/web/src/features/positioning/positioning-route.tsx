"use client";

import { useQuery } from "@tanstack/react-query";
import { authUserSchema } from "@ttz/contracts";
import { AuthBoundary } from "@/components/auth-boundary";
import { apiRequest } from "@/lib/api-client";
import { PositioningWorkspace } from "./positioning-workspace";

/** 将独立路由置于已审核成员边界内，并携带当前用户身份加载 Board。 */
export function PositioningRoute({ boardId, targetId }: { boardId: string; targetId?: string }) {
  return (
    <AuthBoundary>
      <AuthorizedWorkspace boardId={boardId} targetId={targetId} />
    </AuthBoundary>
  );
}

function AuthorizedWorkspace({ boardId, targetId }: { boardId: string; targetId?: string }) {
  const { data } = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiRequest("/auth/me", authUserSchema),
    retry: false,
  });
  if (!data) return null;
  return <PositioningWorkspace boardId={boardId} targetId={targetId} userId={data.id} />;
}
