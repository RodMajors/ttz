export type Point = { x: number; y: number };
type Size = { width: number; height: number };
export type Camera = Point & { scale: number };
export const logicalHeight = 1000;

/** Canvas 坐标原点为底图左上角，不包含 DPR。 */
export function fitCamera(view: Size, logical: Size): Camera {
  // 底图铺满画布；宽高比例相同的 RaidPlan 地图不会再留下四周空隙。
  const scale = Math.max(0.001, Math.max(view.width / logical.width, view.height / logical.height));
  return {
    scale,
    x: (view.width - logical.width * scale) / 2,
    y: (view.height - logical.height * scale) / 2,
  };
}
export function screenToCanvas(point: Point, camera: Camera): Point {
  return { x: (point.x - camera.x) / camera.scale, y: (point.y - camera.y) / camera.scale };
}
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export function normalizePoint(point: Point, size: Size) {
  return { x: clamp(point.x / size.width, 0, 1), y: clamp(point.y / size.height, 0, 1) };
}
