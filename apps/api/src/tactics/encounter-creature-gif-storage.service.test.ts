import { describe, expect, it } from "vitest";
import {
  detectCreatureImageFormat,
  EncounterCreatureGifStorageService,
} from "./encounter-creature-gif-storage.service";

describe("EncounterCreatureGifStorageService", () => {
  const service = new EncounterCreatureGifStorageService();

  it("rejects files that are not supported image data before reading COS credentials", async () => {
    await expect(
      service.upload("SECTION", 123, { buffer: Buffer.from("not gif"), mimetype: "image/gif", size: 7 }),
    ).rejects.toMatchObject({ response: { message: "生物模型只支持 GIF、PNG、JPEG 或 WebP 图片" } });
  });

  it("rejects an image that exceeds the upload limit before contacting COS", async () => {
    const buffer = Buffer.alloc(32 * 1024 * 1024 + 1);
    buffer.write("GIF89a", 0, "ascii");
    await expect(
      service.upload("CREATURE", 123, { buffer, mimetype: "image/gif", size: buffer.length }),
    ).rejects.toMatchObject({
      response: { message: "图片文件大小不能超过 32 MiB" },
    });
  });

  it("recognizes GIF, WebP, PNG, APNG, and JPEG signatures", () => {
    const gif = Buffer.from("GIF89a");
    const webp = Buffer.alloc(12 + 8);
    webp.write("RIFF", 0, "ascii");
    webp.write("WEBP", 8, "ascii");
    webp.write("ANIM", 12, "ascii");
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const apng = Buffer.alloc(8 + 12);
    png.copy(apng);
    apng.write("acTL", 12, "ascii");
    const jpeg = Buffer.from([0xff, 0xd8, 0xff]);

    expect(detectCreatureImageFormat(gif)).toEqual({ extension: "gif", contentType: "image/gif" });
    expect(detectCreatureImageFormat(webp)).toEqual({ extension: "webp", contentType: "image/webp" });
    expect(detectCreatureImageFormat(png)).toEqual({ extension: "png", contentType: "image/png" });
    expect(detectCreatureImageFormat(apng)).toEqual({ extension: "apng", contentType: "image/apng" });
    expect(detectCreatureImageFormat(jpeg)).toEqual({ extension: "jpg", contentType: "image/jpeg" });
    expect(detectCreatureImageFormat(Buffer.from("RIFF0000WEBP"))).toEqual({
      extension: "webp",
      contentType: "image/webp",
    });
    expect(detectCreatureImageFormat(Buffer.from("not an image"))).toBeNull();
  });
});
