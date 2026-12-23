"use client";

import { useMutation } from "@tanstack/react-query";
import { type PositioningMap, positioningMapInputSchema, positioningMapSchema } from "@ttz/contracts/positioning";
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/app-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/api-client";

export function PositioningMapDialog({
  boardId,
  onCreated,
}: {
  boardId: string;
  onCreated: (map: PositioningMap) => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const create = useMutation({
    mutationFn: async (data: FormData) => {
      const input = positioningMapInputSchema.parse({
        name: data.get("name"),
        objectKey: data.get("objectKey"),
        width: Number(data.get("width")),
        height: Number(data.get("height")),
      });
      return apiRequest(`/positioning/boards/${boardId}/maps`, positioningMapSchema, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    onSuccess: (map) => {
      setOpen(false);
      onCreated(map);
    },
    onError: (reason) => setError(reason.message),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setError("");
        setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline">
          登记底图
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>登记受管底图</DialogTitle>
          <DialogDescription>
            请先将自有或已授权的图片上传到 COS 的 positioning/maps/，然后填写区分大小写的对象键和原图尺寸。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            setError("");
            if (!create.isPending) create.mutate(new FormData(event.currentTarget));
          }}
        >
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="positioning-map-name">底图名称</FieldLabel>
              <Input id="positioning-map-name" name="name" required maxLength={128} />
            </Field>
            <Field>
              <FieldLabel htmlFor="positioning-map-key">COS 对象键</FieldLabel>
              <Input id="positioning-map-key" name="objectKey" placeholder="positioning/maps/arena-v1.png" required />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field>
                <FieldLabel htmlFor="positioning-map-width">像素宽度</FieldLabel>
                <Input id="positioning-map-width" name="width" type="number" min={64} max={8192} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="positioning-map-height">像素高度</FieldLabel>
                <Input id="positioning-map-height" name="height" type="number" min={64} max={8192} required />
              </Field>
            </div>
          </FieldGroup>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="submit" disabled={create.isPending}>
            {create.isPending ? "正在登记…" : "登记"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
