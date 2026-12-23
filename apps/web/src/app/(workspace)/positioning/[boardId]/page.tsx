import { positioningBoardIdSchema, positioningRouteContextSchema } from "@ttz/contracts/positioning";
import { notFound } from "next/navigation";
import { PositioningRoute } from "@/features/positioning/positioning-route";

export default async function PositioningPage({
  params,
  searchParams,
}: {
  params: Promise<{ boardId: string }>;
  searchParams: Promise<{ targetId?: string | string[] }>;
}) {
  const [{ boardId }, query] = await Promise.all([params, searchParams]);
  const id = positioningBoardIdSchema.safeParse(boardId);
  const context = positioningRouteContextSchema.safeParse(query);
  if (!id.success || !context.success) notFound();
  return <PositioningRoute boardId={id.data} targetId={context.data.targetId} />;
}
