import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable } from "@nestjs/common";
import COS from "cos-nodejs-sdk-v5";
import { getCosStorageConfig } from "../common/cos-storage";

export type EncounterCreatureGifFile = { buffer: Buffer; mimetype: string; size: number };

const maximumImageBytes = 32 * 1024 * 1024;

type CreatureImageFormat = {
  extension: "gif" | "webp" | "png" | "jpg" | "apng";
  contentType: "image/gif" | "image/webp" | "image/png" | "image/jpeg" | "image/apng";
};

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function hasPngChunk(buffer: Buffer, target: string) {
  let offset = pngSignature.length;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString("ascii");
    if (type === target) return true;
    offset += 12 + length;
  }
  return false;
}

/** 根据文件内容识别生物图片格式，避免仅信任 multipart 的 MIME 声明。 */
export function detectCreatureImageFormat(buffer: Buffer): CreatureImageFormat | null {
  if (/^GIF8[79]a$/u.test(buffer.subarray(0, 6).toString("ascii"))) {
    return { extension: "gif", contentType: "image/gif" };
  }
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return { extension: "webp", contentType: "image/webp" };
  }
  if (buffer.subarray(0, pngSignature.length).equals(pngSignature)) {
    if (hasPngChunk(buffer, "acTL")) return { extension: "apng", contentType: "image/apng" };
    return { extension: "png", contentType: "image/png" };
  }
  if (buffer.subarray(0, 2).equals(Buffer.from([0xff, 0xd8]))) {
    return { extension: "jpg", contentType: "image/jpeg" };
  }
  return null;
}

/** 验证图片文件后上传到可供多功能共用的 WoW Type=1 生物章节资源前缀。 */
@Injectable()
export class EncounterCreatureGifStorageService {
  async upload(source: "CREATURE" | "SECTION", creatureId: number, file: EncounterCreatureGifFile) {
    const format = detectCreatureImageFormat(file.buffer);
    if (!format) {
      throw new BadRequestException("生物模型只支持 GIF、PNG、JPEG 或 WebP 图片");
    }
    if (file.size <= 0 || file.size > maximumImageBytes || file.buffer.length !== file.size) {
      throw new BadRequestException("图片文件大小不能超过 32 MiB");
    }

    const config = getCosStorageConfig();
    const key = `wowdata/creatures/${source.toLowerCase()}/${creatureId}/${randomUUID()}.${format.extension}`;
    const cos = new COS({ SecretId: config.secretId, SecretKey: config.secretKey });
    await cos.putObject({
      Bucket: config.bucket,
      Region: config.region,
      Key: key,
      Body: file.buffer,
      ContentLength: file.size,
      ContentType: format.contentType,
      CacheControl: "public, max-age=31536000, immutable",
    });
    return key;
  }
}
