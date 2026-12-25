import { describe, expect, it } from "vitest";
import { EncounterCreatureGifStorageService } from "./encounter-creature-gif-storage.service";

describe("EncounterCreatureGifStorageService", () => {
  const service = new EncounterCreatureGifStorageService();

  it("rejects files that are not real GIF data before reading COS credentials", async () => {
    await expect(
      service.upload(123, { buffer: Buffer.from("not gif"), mimetype: "image/gif", size: 7 }),
    ).rejects.toMatchObject({ response: { message: "生物模型只支持 GIF 文件" } });
  });

  it("rejects a GIF that exceeds the upload limit before contacting COS", async () => {
    const buffer = Buffer.alloc(32 * 1024 * 1024 + 1);
    buffer.write("GIF89a", 0, "ascii");
    await expect(service.upload(123, { buffer, mimetype: "image/gif", size: buffer.length })).rejects.toMatchObject({
      response: { message: "GIF 文件大小不能超过 32 MiB" },
    });
  });
});
