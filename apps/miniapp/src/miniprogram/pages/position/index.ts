import { apiRequest } from "../../lib/api";
import { requireMember, showError } from "../../lib/auth";
import type { PositionBoard } from "../../lib/contracts";
import { renderPosition } from "../../lib/position";

Page({
  data: { loading: true, error: "", path: "", image: "", title: "", scope: "", partial: false },
  onLoad(options: Record<string, string | undefined>) {
    const { activity, target, item } = options;
    if (![activity, target, item].every((value) => value && /^\d+$/.test(value))) return;
    this.setData({ path: `/positioning/activities/${activity}/targets/${target}/items/${item}` });
  },
  onReady() {
    void this.load();
  },
  async load() {
    this.setData({ loading: true, error: "", image: "", partial: false });
    try {
      if (!(await requireMember())) return;
      if (!this.data.path) throw new Error("找不到本场站位");
      const { board } = await apiRequest<{ board: PositionBoard | null }>(this.data.path);
      if (!board) return;
      this.setData({ title: board.title, scope: board.scope === "ACTIVITY" ? "本场站位" : "首领预案" });
      const canvas = await new Promise<WechatMiniprogram.Canvas>((resolve, reject) => {
        this.createSelectorQuery()
          .select("#board")
          .node((result) =>
            result?.node ? resolve(result.node as WechatMiniprogram.Canvas) : reject(new Error("无法初始化预览画布")),
          )
          .exec();
      });
      const partial = await renderPosition(canvas, board);
      const image = await new Promise<string>((resolve, reject) => {
        wx.canvasToTempFilePath({
          canvas,
          width: canvas.width,
          height: canvas.height,
          destWidth: canvas.width,
          destHeight: canvas.height,
          fileType: "png",
          success: (result) => resolve(result.tempFilePath),
          fail: () => reject(new Error("无法生成站位图片")),
        });
      });
      this.setData({ image, partial });
    } catch (error) {
      this.setData({ error: showError(error, "站位图加载失败") });
    } finally {
      this.setData({ loading: false });
    }
  },
  enlarge() {
    wx.previewImage({ current: this.data.image, urls: [this.data.image] });
  },
});
