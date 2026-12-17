import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable } from "@nestjs/common";
import COS from "cos-nodejs-sdk-v5";
import { getCosStorageConfig } from "../common/cos-storage";

export type ActivityNoteImageFile = {
  buffer: Buffer;
  mimetype: string;
  size: number;
};

const maximumImageBytes = 5 * 1024 * 1024;
const imageExtensions = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

/** 校验并将活动笔记图片写入 COS 的活动笔记专用对象前缀。 */
@Injectable()
export class ActivityNoteImageStorageService {
  async upload(activityId: bigint, targetId: bigint, file: ActivityNoteImageFile) {
    const extension = imageExtensions.get(file.mimetype);
    if (!extension || !hasValidSignature(file.buffer, file.mimetype)) {
      throw new BadRequestException("笔记图片仅支持 JPG、PNG、WebP 或 GIF 图片");
    }
    if (file.size <= 0 || file.size > maximumImageBytes || file.buffer.length !== file.size) {
      throw new BadRequestException("笔记图片大小不能超过 5 MiB");
    }

    const config = getCosStorageConfig();
    const key = `activity-notes/${activityId}/${targetId}/${Date.now()}-${randomUUID()}.${extension}`;
    const cos = new COS({ SecretId: config.secretId, SecretKey: config.secretKey });
    await cos.putObject({
      Bucket: config.bucket,
      Region: config.region,
      Key: key,
      Body: file.buffer,
      ContentLength: file.size,
      ContentType: file.mimetype,
      CacheControl: "public, max-age=31536000, immutable",
    });
    return { key, url: `${config.publicBaseUrl}/${key}` };
  }
}

function hasValidSignature(buffer: Buffer, mimetype: string) {
  if (mimetype === "image/jpeg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimetype === "image/png") return buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (mimetype === "image/webp") {
    return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  }
  return mimetype === "image/gif" && /^GIF8[79]a$/u.test(buffer.subarray(0, 6).toString("ascii"));
}
