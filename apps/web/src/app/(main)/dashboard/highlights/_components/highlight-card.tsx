import { useMutation, useQueryClient } from "@tanstack/react-query";
import { raidHighlightDeleteResultSchema } from "@ttz/contracts";
import { CirclePlay, ImageOff, Star, Trash2 } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/app-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { apiRequest } from "@/lib/api-client";
import { type Highlight, HighlightEditor } from "./highlight-editor";

export function HighlightCard({ item, canManage }: { item: Highlight; canManage: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{item.bossName}</CardTitle>
        <CardDescription>
          {item.raidName} · {item.season}
        </CardDescription>
        {item.isDefault && (
          <CardAction>
            <Badge>
              <Star data-icon="inline-start" />
              默认图
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <a
          href={item.imageUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={`查看${item.bossName}首杀合影原图`}
          className="group relative grid aspect-video place-items-center overflow-hidden rounded-lg bg-muted focus-visible:outline-2"
        >
          {failed ? (
            <span className="flex items-center gap-2 text-muted-foreground text-sm">
              <ImageOff />
              无法显示预览，查看原图
            </span>
          ) : (
            <Image
              fill
              unoptimized
              loading="eager"
              alt={`${item.bossName}首杀合影`}
              className="object-cover motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-105"
              src={item.imageUrl}
              onError={() => setFailed(true)}
            />
          )}
        </a>
      </CardContent>
      {(item.videoUrl || canManage) && (
        <CardFooter className="mt-auto flex-wrap gap-2">
          {item.videoUrl && (
            <Button asChild variant="link" size="sm">
              <a href={item.videoUrl} target="_blank" rel="noreferrer">
                <CirclePlay data-icon="inline-start" />
                观看视频
              </a>
            </Button>
          )}
          {canManage && (
            <div className="ml-auto flex items-center gap-2">
              <HighlightEditor item={item} />
              <DeleteHighlight item={item} />
            </div>
          )}
        </CardFooter>
      )}
    </Card>
  );
}

function DeleteHighlight({ item }: { item: Highlight }) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: () =>
      apiRequest(`/raid-progress/highlights/${item.id}`, raidHighlightDeleteResultSchema, { method: "DELETE" }),
    onSuccess: () => {
      setOpen(false);
      void client.invalidateQueries({ queryKey: ["raid-highlights"] });
      toast.success("已删除合影");
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!remove.isPending) setOpen(next);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`删除${item.bossName}合影`}>
          <Trash2 />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>删除「{item.bossName}」合影？</AlertDialogTitle>
          <AlertDialogDescription>
            这张合影和关联的视频链接将从相册移除，删除后无法恢复。
            {item.isDefault ? "这是默认图，删除后首页将不再展示这位首领的合影。" : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>取消</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={(event) => {
              event.preventDefault();
              remove.mutate();
            }}
          >
            {remove.isPending && <Spinner data-icon="inline-start" />}确认删除
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
