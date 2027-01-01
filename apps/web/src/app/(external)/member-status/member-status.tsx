"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { authLogoutResultSchema, authUserSchema, type MemberProfileInput, memberProfileSchema } from "@ttz/contracts";
import { ArrowRight, Check, LogOut, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ApiError, apiRequest } from "@/lib/api-client";
import { MemberStage } from "../_components/member-stage";

export function MemberStatus() {
  const router = useRouter();
  const client = useQueryClient();
  const [invalid, setInvalid] = useState(false);
  const query = useQuery({
    queryKey: ["auth", "me"],
    queryFn: ({ signal }) => apiRequest("/auth/me", authUserSchema, { signal }),
    retry: false,
    refetchOnWindowFocus: true,
  });
  const profile = useMutation({
    mutationFn: (body: MemberProfileInput) =>
      apiRequest("/auth/profile", authUserSchema, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: (user) => client.setQueryData(["auth", "me"], user),
  });
  const logout = useMutation({
    mutationFn: () => apiRequest("/auth/logout", authLogoutResultSchema, { method: "POST" }),
    onSuccess: () => {
      client.clear();
      router.replace("/login");
    },
  });
  const user = query.data;
  const expired = [query.error, profile.error, logout.error].some(
    (error) => error instanceof ApiError && error.code === "AUTH_REQUIRED",
  );
  useEffect(() => {
    if (expired) router.replace("/login");
    else if (user?.isApproved) router.replace("/dashboard");
  }, [expired, router, user?.isApproved]);

  if (!user || user.isApproved || expired) {
    const failed = query.isError && !expired;
    return (
      <MemberStage label="Guild Member" title={failed ? "无法读取成员资料" : "正在验证身份"}>
        {failed ? (
          <Button type="button" variant="link" onClick={() => void query.refetch()} disabled={query.isFetching}>
            <RefreshCw data-icon="inline-start" />
            重新加载
          </Button>
        ) : (
          <Spinner aria-label="正在验证身份" />
        )}
      </MemberStage>
    );
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = memberProfileSchema.safeParse({
      name: String(data.get("name") ?? "").trim() || null,
      guildNickname: data.get("guildNickname"),
    });
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    profile.mutate(parsed.data);
  }

  const rejected = user.approvalStatus === "REJECTED";
  const pending = profile.isPending || logout.isPending;
  const title = rejected ? "成员申请未通过" : user.profileComplete ? "等待审核" : "完善成员资料";
  const description = rejected
    ? user.rejectReason || "请核对资料后重新提交。"
    : user.profileComplete
      ? "管理员审核通过后即可进入工作台，审核前仍可修改资料。"
      : "请填写你在 TTZ 微信群中的昵称，方便管理员核对身份。";

  return (
    <MemberStage label="Guild Member" title={title}>
      <p aria-live="polite" className="text-balance text-center text-muted-foreground text-sm leading-7">
        {description}
      </p>
      <form
        className="w-full"
        onSubmit={submit}
        onChange={() => {
          setInvalid(false);
          if (!pending) profile.reset();
        }}
      >
        <FieldGroup>
          <Field data-invalid={invalid}>
            <FieldLabel htmlFor="guildNickname">TTZ 群昵称</FieldLabel>
            <Input
              id="guildNickname"
              name="guildNickname"
              defaultValue={user.guildNickname ?? ""}
              required
              maxLength={255}
              readOnly={pending}
              aria-invalid={invalid}
              aria-describedby={invalid ? "nickname-error" : undefined}
            />
            {invalid && <FieldError id="nickname-error">请输入 TTZ 群昵称。</FieldError>}
          </Field>
          <Field>
            <FieldLabel htmlFor="name">站内显示名（可选）</FieldLabel>
            <Input
              id="name"
              name="name"
              defaultValue={user.name === "TTZ 成员" ? "" : user.name}
              maxLength={255}
              readOnly={pending}
            />
          </Field>
          <p className="text-muted-foreground text-sm">微信名　{user.wxNickname || "未获取"}</p>
          <FieldError>{logout.error?.message ?? profile.error?.message}</FieldError>
          <div className="flex items-center justify-between">
            <Button type="button" variant="ghost" onClick={() => logout.mutate()} disabled={pending}>
              {logout.isPending ? <Spinner data-icon="inline-start" /> : <LogOut data-icon="inline-start" />}
              退出登录
            </Button>
            <Button type="submit" variant="link" disabled={pending}>
              {profile.isPending && <Spinner data-icon="inline-start" />}
              <span aria-live="polite">{profile.isSuccess ? "已保存" : rejected ? "重新提交" : "保存资料"}</span>
              {profile.isSuccess ? <Check data-icon="inline-end" /> : <ArrowRight data-icon="inline-end" />}
            </Button>
          </div>
        </FieldGroup>
      </form>
    </MemberStage>
  );
}
