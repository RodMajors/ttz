import { BadRequestException } from "@nestjs/common";
import { BarcodeFormat, QRCodeWriter } from "@zxing/library";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GuildMediaStorageService, validateWechatQr } from "./guild-media-storage.service";

const { putObject } = vi.hoisted(() => ({ putObject: vi.fn() }));
vi.mock("cos-nodejs-sdk-v5", () => ({
  default: class {
    putObject = putObject;
  },
}));

async function makeQr(text: string) {
  const size = 320;
  const code = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size, new Map());
  const data = Buffer.alloc(size * size, 255);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.get(x, y)) data[y * size + x] = 0;
  return sharp(data, { raw: { width: size, height: size, channels: 1 } })
    .png()
    .toBuffer();
}
function file(buffer: Buffer, mimetype = "image/png") {
  return { buffer, mimetype, size: buffer.length };
}
describe("公会图片上传", () => {
  beforeEach(() => {
    for (const key of ["COS_SECRET_ID", "COS_SECRET_KEY", "COS_REGION", "COS_BUCKET"]) vi.stubEnv(key, "test");
    vi.stubEnv("COS_PUBLIC_BASE_URL", "https://test.example.com");
    putObject.mockResolvedValue({});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });
  it("decodes a WeChat card before uploading a normalized PNG", async () => {
    const source = await makeQr("https://weixin.qq.com/r/abcd1234_XYZ");
    const key = await new GuildMediaStorageService().uploadQr(file(source));
    expect(key).toMatch(/^hr-contact[/].+[.]png$/);
    expect(putObject).toHaveBeenCalledWith(expect.objectContaining({ Key: key, ContentType: "image/png" }));
    await expect(validateWechatQr(file(putObject.mock.calls[0][0].Body))).resolves.toBeInstanceOf(Buffer);
  });
  it("rejects non-QR photos, mismatched MIME types and QR codes with unrelated payloads before upload", async () => {
    const blank = await sharp({ create: { width: 320, height: 320, channels: 3, background: "white" } })
      .png()
      .toBuffer();
    const upload = new GuildMediaStorageService();
    for (const sample of [
      file(blank),
      file(Buffer.from("invalid")),
      file(blank, "image/jpeg"),
      file(await makeQr("https://example.com/r/fake_contact")),
      file(await makeQr("https://weixin.qq.com/g/abcdef123456")),
    ]) {
      await expect(upload.uploadQr(sample)).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(
      upload.uploadHighlight(1n, 2n, file(Buffer.from("not a picture"), "video/mp4")),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(putObject).not.toHaveBeenCalled();
  });
  it("rejects images containing multiple QR codes", async () => {
    const one = await makeQr("https://weixin.qq.com/r/abcd1234");
    const two = await makeQr("https://weixin.qq.com/r/wxyz9876");
    const combined = await sharp({ create: { width: 660, height: 320, channels: 3, background: "white" } })
      .composite([
        { input: one, left: 0, top: 0 },
        { input: two, left: 340, top: 0 },
      ])
      .png()
      .toBuffer();
    await expect(validateWechatQr(file(combined))).rejects.toBeInstanceOf(BadRequestException);
  });
  it("uploads normalized highlights under the selected plan and boss", async () => {
    const photo = await sharp({ create: { width: 1920, height: 1080, channels: 3, background: "navy" } })
      .jpeg()
      .toBuffer();
    const key = await new GuildMediaStorageService().uploadHighlight(1n, 2n, file(photo, "image/jpeg"));
    expect(key).toMatch(/^raid-highlights[/]1[/]2[/].+[.]webp$/);
    expect(putObject).toHaveBeenCalledWith(expect.objectContaining({ Key: key, ContentType: "image/webp" }));
  });
});
