import { randomUUID } from "node:crypto";
import { BadRequestException, Injectable } from "@nestjs/common";
import COS from "cos-nodejs-sdk-v5";
import { getCosStorageConfig } from "../common/cos-storage";

export type EncounterCreatureGifFile = { buffer: Buffer; mimetype: string; size: number };

const maximumGifBytes = 32 * 1024 * 1024;

/** 验证 GIF 文件后上传到可供多功能共用的 WoW 生物资源前缀。 */
@Injectable()
export class EncounterCreatureGifStorageService {
  async upload(creatureId: number, file: EncounterCreatureGifFile) {
    if (file.mimetype !== "image/gif" || !/^GIF8[79]a$/u.test(file.buffer.subarray(0, 6).toString("ascii"))) {
      throw new BadRequestException("生物模型只支持 GIF 文件");
    }
    if (file.size <= 0 || file.size > maximumGifBytes || file.buffer.length !== file.size) {
      throw new BadRequestException("GIF 文件大小不能超过 32 MiB");
    }

    const config = getCosStorageConfig();
    const key = `wowdata/creatures/${creatureId}/${randomUUID()}.gif`;
    const cos = new COS({ SecretId: config.secretId, SecretKey: config.secretKey });
    await cos.putObject({
      Bucket: config.bucket,
      Region: config.region,
      Key: key,
      Body: file.buffer,
      ContentLength: file.size,
      ContentType: "image/gif",
      CacheControl: "public, max-age=31536000, immutable",
    });
    return key;
  }
}
