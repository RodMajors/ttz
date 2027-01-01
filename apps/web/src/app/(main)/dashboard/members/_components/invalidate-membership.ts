import type { QueryClient } from "@tanstack/react-query";

export function invalidateMembership(client: QueryClient, memberId?: string) {
  const keys = [
    ["members"],
    ["guild-groups"],
    ["auth", "me"],
    ["public", "roster"],
    ["public", "hr-contact"],
    ["hr-contact"],
    ["characters"],
  ];
  if (memberId) {
    keys.push(
      ["member-management-profile", memberId],
      ["public-member-profile", memberId],
      ["member-management-history", memberId],
    );
  } else {
    keys.push(["member-management-profile"]);
  }
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}
