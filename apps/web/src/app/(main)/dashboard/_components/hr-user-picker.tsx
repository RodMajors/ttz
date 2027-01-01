"use client";

import { useQuery } from "@tanstack/react-query";
import { HR_GROUP, memberListSchema } from "@ttz/contracts";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { FieldError } from "@/components/ui/field";
import { apiRequest } from "@/lib/api-client";

export type DirectoryMember = { id: string; name: string; avatar: string | null; character: string | null };

export function GroupUserPicker({
  id,
  group = HR_GROUP,
  value,
  onChange,
  disabled = false,
}: {
  id: string;
  group?: { id: string; code: string };
  value: string;
  onChange: (member: DirectoryMember | null) => void;
  disabled?: boolean;
}) {
  const members = useQuery({
    queryKey: ["members", "picker", group.id, group.code],
    queryFn: async ({ signal }) => {
      const eligible: DirectoryMember[] = [];
      for (let page = 1; ; page++) {
        const params = new URLSearchParams({ groupId: group.id, page: String(page), pageSize: "100" });
        const result = await apiRequest(`/members?${params}`, memberListSchema, { signal });
        for (const member of result.items) {
          if (
            member.approvalStatus !== "APPROVED" ||
            !member.groups.some((g) => g.id === group.id && g.code === group.code)
          )
            continue;
          eligible.push({
            id: member.id,
            name: member.guildNickname ?? member.name ?? member.wxNickname ?? "成员",
            avatar: member.avatar,
            character: member.characters.find((c) => c.isMain)?.name ?? null,
          });
        }
        if (!result.items.length || result.pagination.pageSize * page >= result.pagination.total) break;
      }
      return eligible;
    },
  });
  const options = members.data ?? [];
  const selected = options.find((member) => member.id === value) ?? null;
  return (
    <>
      <Combobox
        items={options}
        value={selected}
        onValueChange={onChange}
        disabled={disabled || members.isPending || members.isError}
        itemToStringLabel={(member) => member.name}
        itemToStringValue={(member) => member.id}
        isItemEqualToValue={(a, b) => a.id === b.id}
      >
        <ComboboxInput
          id={id}
          placeholder={members.isPending ? "正在加载成员…" : "输入姓名搜索成员"}
          disabled={disabled || members.isPending || members.isError}
          showClear={Boolean(selected)}
          className="w-full"
        />
        <ComboboxContent>
          <ComboboxEmpty>没有符合条件的成员。</ComboboxEmpty>
          <ComboboxList>
            {(member: DirectoryMember) => (
              <ComboboxItem key={member.id} value={member}>
                <Avatar size="sm">
                  <AvatarImage src={member.avatar ?? undefined} alt="" />
                  <AvatarFallback>{member.name.slice(0, 1)}</AvatarFallback>
                </Avatar>
                <span className="truncate">{member.name}</span>
                <span className="truncate text-muted-foreground text-xs">{member.character ?? `ID ${member.id}`}</span>
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <FieldError>
        {members.error?.message ??
          (members.isSuccess && !options.length ? "该身份组暂无可选成员，请先在成员页面分配身份组。" : null)}
      </FieldError>
    </>
  );
}
