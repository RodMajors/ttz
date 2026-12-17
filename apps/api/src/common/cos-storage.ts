import { ServiceUnavailableException } from "@nestjs/common";

export type CosStorageConfig = {
  secretId: string;
  secretKey: string;
  bucket: string;
  region: string;
  publicBaseUrl: string;
};

/** 从 API 环境变量读取统一的 COS 私有写入与公开读取配置。 */
export function getCosStorageConfig(missingConfigMessage = "COS 图片存储尚未配置，请稍后重试"): CosStorageConfig {
  const secretId = process.env.COS_SECRET_ID?.trim();
  const secretKey = process.env.COS_SECRET_KEY?.trim();
  const bucket = process.env.COS_BUCKET?.trim();
  const region = process.env.COS_REGION?.trim();
  const publicBaseUrl = (process.env.COS_PUBLIC_BASE_URL || process.env.ASSET_BASE_URL)?.trim().replace(/[/]+$/, "");
  if (!secretId || !secretKey || !bucket || !region || !publicBaseUrl) {
    throw new ServiceUnavailableException(missingConfigMessage);
  }
  return { secretId, secretKey, bucket, region, publicBaseUrl };
}
