import { describe, expect, it } from "vitest";
import { ActivityNoteImageStorageService } from "./activity-note-image-storage.service";

describe("ActivityNoteImageStorageService", () => {
  const service = new ActivityNoteImageStorageService();

  it("rejects unsupported image formats before contacting COS", async () => {
    await expect(
      service.upload(5n, 7n, { buffer: Buffer.from("<svg />"), mimetype: "image/svg+xml", size: 7 }),
    ).rejects.toMatchObject({ response: { message: "笔记图片仅支持 JPG、PNG、WebP 或 GIF 图片" } });
  });

  it("validates image bytes against the claimed media type", async () => {
    await expect(
      service.upload(5n, 7n, { buffer: Buffer.from("not a jpeg"), mimetype: "image/jpeg", size: 10 }),
    ).rejects.toMatchObject({ response: { message: "笔记图片仅支持 JPG、PNG、WebP 或 GIF 图片" } });
  });

  it("rejects images larger than five mebibytes before uploading", async () => {
    const buffer = Buffer.alloc(5 * 1024 * 1024 + 1);
    buffer.set([0xff, 0xd8, 0xff]);
    await expect(service.upload(5n, 7n, { buffer, mimetype: "image/jpeg", size: buffer.length })).rejects.toMatchObject(
      { response: { message: "笔记图片大小不能超过 5 MiB" } },
    );
  });
});
