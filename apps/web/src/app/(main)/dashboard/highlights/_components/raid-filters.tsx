import type { RaidProgressPlan } from "@ttz/contracts";
import { useId } from "react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/app-select";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";

type RaidFiltersProps = {
  plans: RaidProgressPlan[];
  plan: RaidProgressPlan;
  bossId: string;
  onChange: (planId: string, bossId: string) => void;
  allowAll?: boolean;
};

export function RaidFilters({ plans, plan, bossId, onChange, allowAll }: RaidFiltersProps) {
  const id = useId();
  return (
    <FieldGroup className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <Field className="min-w-0">
        <FieldLabel htmlFor={`plan-${id}`}>团本计划</FieldLabel>
        <Select
          aria-label="团本计划"
          value={plan.id}
          onValueChange={(value) => {
            if (value !== plan.id) onChange(value, "");
          }}
        >
          <SelectTrigger id={`plan-${id}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {plans.map((item) => (
                <SelectItem
                  key={item.id}
                  value={item.id}
                >{`${item.raidName} · ${item.difficulty === "MYTHIC" ? "史诗" : "英雄"} · ${item.season}`}</SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      <Field className="min-w-0" data-disabled={!plan.bosses.length}>
        <FieldLabel htmlFor={`boss-${id}`}>首领</FieldLabel>
        <Select
          aria-label="首领"
          isDisabled={!plan.bosses.length}
          value={bossId || (allowAll ? "all" : undefined)}
          onValueChange={(value) => onChange(plan.id, value === "all" ? "" : value)}
        >
          <SelectTrigger id={`boss-${id}`}>
            <SelectValue placeholder={plan.bosses.length ? "选择首领" : "此计划暂无首领"} />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {allowAll && <SelectItem value="all">全部首领</SelectItem>}
              {plan.bosses.map((boss) => (
                <SelectItem key={boss.id} value={boss.id}>
                  {boss.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
    </FieldGroup>
  );
}
