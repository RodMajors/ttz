"use client";

import { useQuery } from "@tanstack/react-query";
import { authUserSchema } from "@ttz/contracts";
import { AuthBoundary } from "@/components/auth-boundary";
import { apiRequest } from "@/lib/api-client";
import { FreePositioningWorkspace } from "./positioning-workspace";

export function FreePositioningScreen() {
  return (
    <AuthBoundary>
      <FreeWorkspaceForUser />
    </AuthBoundary>
  );
}

function FreeWorkspaceForUser() {
  const me = useQuery({ queryKey: ["auth", "me"], queryFn: () => apiRequest("/auth/me", authUserSchema) });
  return me.data ? <FreePositioningWorkspace key={me.data.id} userId={me.data.id} /> : null;
}
