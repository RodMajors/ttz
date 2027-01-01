import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from "@zxing/library";
import COS from "cos-nodejs-sdk-v5";
import sharp from "sharp";
import { getCosStorageConfig } from "./cos-storage";

export type GuildImage = { buffer: Buffer; mimetype: string; size: number };
export const maxQrBytes = 5 * 1024 * 1024;
export const maxHighlightBytes = 8 * 1024 * 1024;

export function guildMediaUrl(key: string) {
  const base = (process.env.COS_PUBLIC_BASE_URL || process.env.ASSET_BASE_URL)?.trim().replace(/[/]+$/, "");
  if (!base) throw new ServiceUnavailableException("COS 图片公开地址尚未配置");
  return `${base}/${key}`;
}

async function readImage(file: GuildImage, limit: number) {
  if (
    !file ||
    !Buffer.isBuffer(file.buffer) ||
    file.size <= 0 ||
    file.size > limit ||
    file.buffer.length !== file.size
  ) {
    throw new BadRequestException(`请选择不超过 ${limit / 1024 / 1024} MiB 的图片`);
  }
  const image = sharp(file.buffer, { limitInputPixels: 36_000_000, failOn: "warning" });
  const metadata = await image.metadata().catch(() => null);
  if (
    !metadata ||
    !["png", "jpeg", "webp"].includes(metadata.format) ||
    file.mimetype !== `image/${metadata.format}` ||
    (metadata.pages ?? 1) > 1 ||
    !metadata.width ||
    !metadata.height
  ) {
    throw new BadRequestException("请上传有效的 PNG、JPEG 或 WebP 静态图片");
  }
  return image.rotate();
}

function decodeQr(pixels: Uint8ClampedArray, width: number, height: number) {
  try {
    return new QRCodeReader().decode(
      new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, width, height))),
    );
  } catch {
    return null;
  }
}

export async function validateWechatQr(file: GuildImage) {
  const image = await readImage(file, maxQrBytes);
  const png = await image
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "white" })
    .png()
    .toBuffer()
    .catch(() => null);
  if (!png) throw new BadRequestException("图片解码失败，请使用原始微信名片二维码");
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const pixels = new Uint8ClampedArray(data);
  const result = decodeQr(pixels, info.width, info.height);
  if (!result) throw new BadRequestException("未识别出清晰的二维码，请从微信保存名片原图");
  const payload = result.getText();
  const valid =
    /^https?:\/\/(?:weixin\.qq\.com\/r|u\.wechat\.com|work\.weixin\.qq\.com\/ca)\/[a-zA-Z0-9_-]{6,256}\/?(?:\?[^#\s]*)?$/u.test(
      payload,
    ) || /^weixin:\/\/contacts\/profile\/[a-zA-Z0-9_-]{6,128}$/u.test(payload);
  if (!valid) throw new BadRequestException("二维码内容不是微信个人联系名片");
  const anchors = result.getResultPoints();
  if (anchors.length < 3) throw new BadRequestException("无法确认二维码范围，请上传单张微信名片");
  const xs = anchors.map((point) => point.getX());
  const ys = anchors.map((point) => point.getY());
  const left = Math.max(0, Math.floor(Math.min(...xs)));
  const right = Math.min(info.width, Math.ceil(Math.max(...xs)));
  for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(info.height, Math.ceil(Math.max(...ys))); y++) {
    pixels.fill(255, y * info.width + left, y * info.width + right);
  }
  if (decodeQr(pixels, info.width, info.height)) throw new BadRequestException("请只上传一个微信联系人二维码");
  return png;
}

@Injectable()
export class GuildMediaStorageService {
  async uploadQr(file: GuildImage) {
    const png = await validateWechatQr(file);
    return this.save(`hr-contact/${randomUUID()}.png`, png, "image/png");
  }
  async uploadHighlight(progressPlanId: bigint, bossId: bigint, file: GuildImage) {
    const image = await readImage(file, maxHighlightBytes);
    const buffer = await image
      .webp({ quality: 94 })
      .toBuffer()
      .catch(() => null);
    if (!buffer) throw new BadRequestException("首杀图片解码失败，请检查图片是否损坏");
    return this.save(`raid-highlights/${progressPlanId}/${bossId}/${randomUUID()}.webp`, buffer, "image/webp");
  }
  private async save(key: string, bytes: Buffer, contentType: string) {
    const config = getCosStorageConfig();
    const cos = new COS({ SecretId: config.secretId, SecretKey: config.secretKey });
    try {
      await cos.putObject({
        Bucket: config.bucket,
        Region: config.region,
        Key: key,
        Body: bytes,
        ContentLength: bytes.length,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      });
    } catch {
      throw new ServiceUnavailableException({
        code: "GUILD_IMAGE_STORAGE_FAILED",
        message: "图片上传至 COS 失败，请稍后重试",
      });
    }
    return key;
  }
  async remove(key: string) {
    if (!/^(hr-contact|raid-highlights)\//u.test(key) || key.includes("..")) return;
    const config = getCosStorageConfig();
    const cos = new COS({ SecretId: config.secretId, SecretKey: config.secretKey });
    await cos.deleteObject({ Bucket: config.bucket, Region: config.region, Key: key });
  }
}
