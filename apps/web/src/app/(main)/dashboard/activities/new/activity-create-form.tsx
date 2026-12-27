"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type ActivityTypeCode,
  activityIdResultSchema,
  bossStrategiesByRaidSchema,
  createActivitySchema,
  mythicPlusDungeonCatalogSchema,
  raidCatalogSchema,
  raidProgressPlanListSchema,
} from "@ttz/contracts";
import { ttzDateTimeInputToIso } from "@ttz/time";
import { ArrowLeft, CalendarPlus, Info } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import type { z } from "zod";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { GameIcon } from "@/components/game-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { apiRequest } from "@/lib/api-client";
import { ActivityRosterGuidance } from "../../_components/activity-roster-guidance";
import { ActivityScheduleFields } from "../../_components/activity-schedule-fields";
import { CharacterPicker, type CharacterPickerSelection } from "../../_components/character-picker";

export function ActivityCreateForm() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const [inviterId, setInviterId] = useState<string | null>(null);
  const [inviterSelection, setInviterSelection] = useState<CharacterPickerSelection | null>(null);
  const [activityType, setActivityType] = useState<ActivityTypeCode>("raid_progress");
  const [planId, setPlanId] = useState("");
  const [raidId, setRaidId] = useState("");
  const [selectedBosses, setSelectedBosses] = useState<string[]>([]);
  const [dungeonId, setDungeonId] = useState("");
  const [keyLevel, setKeyLevel] = useState("10");
  const [strategyByBoss, setStrategyByBoss] = useState<Record<string, string | null>>({});
  const plans = useQuery({
    queryKey: ["raid-progress", "plans"],
    queryFn: () => apiRequest("/raid-progress/plans", raidProgressPlanListSchema),
  });
  const catalog = useQuery({
    queryKey: ["raid-progress", "catalog"],
    queryFn: () => apiRequest("/raid-progress/catalog", raidCatalogSchema),
  });
  const dungeons = useQuery({
    queryKey: ["activities", "mythic-plus-dungeons"],
    queryFn: () => apiRequest("/activities/mythic-plus/dungeons", mythicPlusDungeonCatalogSchema),
  });
  const selectedPlan = plans.data?.find((plan) => plan.id === planId);
  const [difficulty, setDifficulty] = useState<"HEROIC" | "MYTHIC" | "UNSPECIFIED">("MYTHIC");
  const selectedRaidId = selectedPlan?.raidId ?? raidId;
  const selectedRaid = catalog.data?.find((raid) => raid.id === selectedRaidId);
  const availableBosses =
    selectedPlan?.bosses ?? selectedRaid?.bosses.filter((boss) => !boss.excludeFromProgress) ?? [];
  const strategies = useQuery({
    queryKey: ["tactics", "activity-create", selectedRaidId],
    queryFn: async () =>
      Object.fromEntries(
        (await apiRequest(`/tactics/raids/${selectedRaidId}/strategies`, bossStrategiesByRaidSchema)).map((entry) => [
          entry.bossId,
          entry.strategies,
        ]),
      ),
    enabled: Boolean(selectedRaidId && availableBosses.length),
  });
  const mutation = useMutation({
    mutationFn: (input: z.infer<typeof createActivitySchema>) =>
      apiRequest("/activities", activityIdResultSchema, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: async ({ id }) => {
      await queryClient.invalidateQueries({ queryKey: ["activities"] });
      router.push(`/dashboard/activities/${encodeURIComponent(id)}`);
    },
    onError: (reason) => setError(reason.message),
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending || (selectedRaidId && availableBosses.length > 0 && strategies.isPending)) return;
    const form = new FormData(event.currentTarget);
    const beginAt = localDateTimeToIso(String(form.get("beginAt") ?? ""));
    const signupDeadline = localDateTimeToIso(String(form.get("signupDeadline") ?? ""));
    const teamUpAtValue = String(form.get("teamUpAt") ?? "");
    const hasRosterGuidance = form.get("rosterGuidanceEnabled") === "1";
    const parsed = createActivitySchema.safeParse({
      name: form.get("name"),
      type: form.get("type") as ActivityTypeCode,
      description: form.get("description"),
      passphrase: form.get("passphrase") || "123",
      inviterId: inviterId || null,
      beginAt,
      teamUpAt: teamUpAtValue ? localDateTimeToIso(teamUpAtValue) : undefined,
      signupDeadline,
      durationMinutes: Number(form.get("durationMinutes")),
      maxPlayers: hasRosterGuidance ? optionalNumber(form.get("maxPlayers")) : null,
      tankSlots: hasRosterGuidance ? optionalNumber(form.get("tankSlots")) : null,
      healerSlots: hasRosterGuidance ? optionalNumber(form.get("healerSlots")) : null,
      meleeSlots: hasRosterGuidance ? optionalNumber(form.get("meleeSlots")) : null,
      rangedSlots: hasRosterGuidance ? optionalNumber(form.get("rangedSlots")) : null,
      ...(activityType === "raid_progress" || activityType === "raid_farm"
        ? {
            raid: {
              raidId: selectedRaidId || undefined,
              progressPlanId: planId || undefined,
              difficulty: selectedPlan?.difficulty ?? difficulty,
              targets: selectedBosses.map((bossId, orderIndex) => ({
                bossId,
                orderIndex,
                targetCount: null,
                strategyId: Object.hasOwn(strategyByBoss, bossId)
                  ? (strategyByBoss[bossId] ?? null)
                  : (strategies.data?.[bossId]?.find((strategy) => strategy.isDefault)?.id ?? null),
              })),
            },
          }
        : {}),
      ...(activityType === "mythic_plus_push" || activityType === "mythic_plus_vault"
        ? { mythicPlus: { dungeonId, keyLevel: Number(keyLevel) } }
        : {}),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "请检查活动信息");
      return;
    }
    setError(undefined);
    mutation.mutate(parsed.data);
  }
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <Button asChild variant="ghost" className="w-fit">
        <Link href="/dashboard/activities">
          <ArrowLeft data-icon="inline-start" />
          返回活动
        </Link>
      </Button>
      <Card>
        <CardHeader>
          <CardTitle>创建活动</CardTitle>
          <CardDescription>活动创建后将保存为草稿，发布后成员才可报名。</CardDescription>
        </CardHeader>
        <form onSubmit={submit}>
          <CardContent>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="name">活动名称</FieldLabel>
                  <Input id="name" name="name" required maxLength={64} placeholder="例如：M 团本开荒" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="type">活动类型</FieldLabel>
                  <Select
                    name="type"
                    value={activityType}
                    onValueChange={(value) => {
                      setActivityType(value as ActivityTypeCode);
                      if (value === "mythic_plus_push") setKeyLevel("18");
                      if (value === "mythic_plus_vault") setKeyLevel("10");
                      setError(undefined);
                    }}
                  >
                    <SelectTrigger id="type" className="cursor-pointer">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="raid_progress">团本开荒</SelectItem>
                        <SelectItem value="raid_farm">团本 Farm</SelectItem>
                        <SelectItem value="mythic_plus_push">大秘境冲层</SelectItem>
                        <SelectItem value="mythic_plus_vault">大秘境低保</SelectItem>
                        <SelectItem value="casual">休闲活动</SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              {activityType === "raid_progress" || activityType === "raid_farm" ? (
                <FieldSet>
                  <FieldGroup>
                    <div className="grid gap-4 sm:grid-cols-3">
                      <Field>
                        <FieldLabel>
                          进度计划（可选）
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger type="button" aria-label="团本已锁定" className="cursor-help">
                                <Info className="size-4" />
                              </TooltipTrigger>
                              <TooltipContent>
                                选择进度计划后，团本及其难度由计划自动确定；清除计划后可手动选择。
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </FieldLabel>
                        <Select
                          value={planId || "none"}
                          onValueChange={(value) => {
                            setPlanId(value === "none" ? "" : value);
                            setSelectedBosses([]);
                            setStrategyByBoss({});
                          }}
                        >
                          <SelectTrigger className="cursor-pointer">
                            <SelectValue placeholder="选择英雄或史诗计划" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value="none">不使用进度计划</SelectItem>
                              {plans.data?.map((plan) => (
                                <SelectItem key={plan.id} value={plan.id}>
                                  {plan.name} · {plan.difficulty === "MYTHIC" ? "史诗" : "英雄"}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field>
                        <FieldLabel className="flex items-center gap-2">指定团本（可选）</FieldLabel>
                        <Select
                          value={selectedRaidId || "none"}
                          isDisabled={Boolean(selectedPlan)}
                          onValueChange={(value) => {
                            setRaidId(value === "none" ? "" : value);
                            setSelectedBosses([]);
                            setStrategyByBoss({});
                          }}
                        >
                          <SelectTrigger className="cursor-pointer">
                            <SelectValue placeholder="选择团本" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value="none">不指定团本</SelectItem>
                              {catalog.data?.map((raid) => (
                                <SelectItem key={raid.id} value={raid.id}>
                                  {raid.name}
                                </SelectItem>
                              ))}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                      <Field>
                        <FieldLabel>团本难度</FieldLabel>
                        <Select
                          value={selectedPlan?.difficulty ?? difficulty}
                          isDisabled={Boolean(selectedPlan)}
                          onValueChange={(value) => setDifficulty(value as "HEROIC" | "MYTHIC" | "UNSPECIFIED")}
                        >
                          <SelectTrigger className="cursor-pointer">
                            <SelectValue placeholder="选择难度" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value="MYTHIC">史诗</SelectItem>
                              <SelectItem value="HEROIC">英雄</SelectItem>
                              <SelectItem value="UNSPECIFIED">不指定</SelectItem>
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      </Field>
                    </div>
                    {selectedRaidId ? (
                      <div className="flex flex-col gap-3">
                        <div className="flex items-center justify-between">
                          <FieldLabel>选择本次活动的 Boss 与战术预案（可选）</FieldLabel>
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setSelectedBosses(availableBosses.map((boss) => boss.id))}
                            >
                              全选
                            </Button>
                            <Button type="button" variant="outline" size="sm" onClick={() => setSelectedBosses([])}>
                              清空
                            </Button>
                          </div>
                        </div>
                        {availableBosses.map((boss) => {
                          const checked = selectedBosses.includes(boss.id);
                          const options = strategies.data?.[boss.id] ?? [];
                          const selectedStrategyId = Object.hasOwn(strategyByBoss, boss.id)
                            ? (strategyByBoss[boss.id] ?? "blank")
                            : (options.find((strategy) => strategy.isDefault)?.id ?? "blank");
                          return (
                            <Field key={boss.id} orientation="horizontal">
                              <Checkbox
                                id={`boss-${boss.id}`}
                                className="cursor-pointer"
                                checked={checked}
                                onCheckedChange={(value) => {
                                  setSelectedBosses(
                                    value === true
                                      ? [...selectedBosses, boss.id]
                                      : selectedBosses.filter((id) => id !== boss.id),
                                  );
                                }}
                              />
                              <FieldLabel htmlFor={`boss-${boss.id}`} className="w-1/2 cursor-pointer font-bold">
                                <span className="flex items-center gap-2 nowrap">
                                  <GameIcon src={boss.icon} className="w-20 shrink-0 rounded object-contain" />
                                  {boss.name}
                                </span>
                              </FieldLabel>
                              {checked ? (
                                <Select
                                  value={selectedStrategyId}
                                  onValueChange={(value) =>
                                    setStrategyByBoss({
                                      ...strategyByBoss,
                                      [boss.id]: value === "blank" ? null : value,
                                    })
                                  }
                                  className="justify-end flex"
                                >
                                  <SelectTrigger className="max-w-sm cursor-pointer">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectGroup>
                                      <SelectItem value="blank">无需战术</SelectItem>
                                      {options.map((strategy) => (
                                        <SelectItem key={strategy.id} value={strategy.id}>
                                          {strategy.name}
                                          {strategy.isDefault ? "（默认）" : ""}
                                        </SelectItem>
                                      ))}
                                    </SelectGroup>
                                  </SelectContent>
                                </Select>
                              ) : null}
                            </Field>
                          );
                        })}
                      </div>
                    ) : null}
                  </FieldGroup>
                </FieldSet>
              ) : null}
              {activityType === "mythic_plus_push" || activityType === "mythic_plus_vault" ? (
                <FieldSet>
                  <FieldGroup className="grid gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="mythic-plus-dungeon">本赛季大秘境地下城</FieldLabel>
                      <Select
                        value={dungeonId || "none"}
                        onValueChange={(value) => setDungeonId(value === "none" ? "" : value)}
                      >
                        <SelectTrigger id="mythic-plus-dungeon" className="cursor-pointer">
                          <SelectValue placeholder="选择地下城" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="none">选择地下城</SelectItem>
                            {dungeons.data?.map((dungeon) => (
                              <SelectItem key={dungeon.id} value={dungeon.id}>
                                <span className="flex items-center gap-2">
                                  <GameIcon src={dungeon.icon} alt="" className="size-6 rounded object-contain" />
                                  {dungeon.name}
                                </span>
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      {dungeons.isPending ? <p className="text-sm text-muted-foreground">正在加载赛季地下城…</p> : null}
                      {dungeons.isError ? (
                        <p className="text-sm text-destructive">地下城列表加载失败：{dungeons.error.message}</p>
                      ) : null}
                      {dungeons.data?.length === 0 ? (
                        <p className="text-sm text-muted-foreground">当前赛季尚未配置大秘境地下城。</p>
                      ) : null}
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="mythic-plus-key-level">钥石层数</FieldLabel>
                      <Input
                        id="mythic-plus-key-level"
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={keyLevel}
                        onChange={(event) => setKeyLevel(event.target.value)}
                      />
                    </Field>
                  </FieldGroup>
                </FieldSet>
              ) : null}
              <ActivityScheduleFields />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="passphrase">进组暗号 / 语音频道</FieldLabel>
                  <Input id="passphrase" name="passphrase" maxLength={255} defaultValue="123" />
                </Field>
                <Field>
                  <FieldLabel htmlFor="inviter">发起邀请角色</FieldLabel>
                  <CharacterPicker
                    id="inviter"
                    value={inviterId}
                    initialSelection={inviterSelection}
                    onChange={(selection) => {
                      setInviterSelection(selection);
                      setInviterId(selection?.character.id ?? null);
                    }}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="description">说明</FieldLabel>
                <Textarea id="description" name="description" maxLength={10000} placeholder="活动要求、集合说明等" />
              </Field>

              {activityType !== "mythic_plus_push" && activityType !== "mythic_plus_vault" ? (
                <ActivityRosterGuidance />
              ) : null}
              {error ? (
                <Alert variant="destructive">
                  <AlertTitle>无法创建活动</AlertTitle>
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : null}
            </FieldGroup>
          </CardContent>
          <CardFooter className="mt-5 justify-end">
            <Button
              type="submit"
              disabled={mutation.isPending || Boolean(selectedRaidId && availableBosses.length && strategies.isPending)}
            >
              {mutation.isPending || (selectedRaidId && availableBosses.length && strategies.isPending) ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <CalendarPlus data-icon="inline-start" />
              )}
              {mutation.isPending
                ? "正在创建并打开草稿…"
                : strategies.isPending && selectedRaidId
                  ? "正在加载 Boss 预案…"
                  : "保存草稿"}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}

function optionalNumber(value: FormDataEntryValue | null) {
  return value === null || value === "" ? null : Number(value);
}

function localDateTimeToIso(value: string) {
  return ttzDateTimeInputToIso(value) ?? value;
}
