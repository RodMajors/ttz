import { useMutation, useQuery } from "@tanstack/react-query";
import { type AuthUserDto, authUserSchema, localDevAccountListSchema } from "@ttz/contracts";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { apiRequest } from "@/lib/api-client";

export function LocalLogin({ onLogin }: { onLogin: (user: AuthUserDto) => void }) {
  const [selected, setSelected] = useState("");
  const accounts = useQuery({
    queryKey: ["auth", "local-dev-accounts"],
    queryFn: ({ signal }) => apiRequest("/auth/local-dev-accounts", localDevAccountListSchema, { signal }),
    retry: false,
  });
  const accountId = selected || accounts.data?.[0]?.id || "";
  const login = useMutation({
    mutationFn: () =>
      apiRequest(`/auth/local-dev-login/${encodeURIComponent(accountId)}`, authUserSchema, { method: "POST" }),
  });
  return (
    <form
      className="w-full"
      onSubmit={(event) => {
        event.preventDefault();
        login.mutate(undefined, { onSuccess: onLogin });
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="local-test-account">本地测试身份</FieldLabel>
          <Select
            aria-label="选择本地测试身份"
            value={accountId}
            onValueChange={setSelected}
            isDisabled={!accountId || login.isPending}
          >
            <SelectTrigger id="local-test-account">
              <SelectValue placeholder={accounts.isPending ? "加载测试账号…" : "暂无测试账号"} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup aria-label="本地测试账号">
                {accounts.data?.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {`${account.name} · ${account.privilege > 0 ? "管理员" : "成员"}`}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <FieldError>{accounts.error?.message ?? login.error?.message}</FieldError>
        </Field>
        <Button type="submit" variant="link" disabled={!accountId || login.isPending}>
          {login.isPending && <Spinner data-icon="inline-start" />}
          以所选本地身份登录
          <ArrowRight data-icon="inline-end" />
        </Button>
      </FieldGroup>
    </form>
  );
}
