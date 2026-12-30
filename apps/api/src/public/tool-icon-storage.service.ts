import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { BadRequestException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import COS from "cos-nodejs-sdk-v5";
import { getCosStorageConfig } from "../common/cos-storage";

const faviconService = "https://t1.gstatic.com/faviconV2";

export type ToolIconFile = { buffer: Buffer; mimetype: string; size: number };

/** Fetches the standard favicon endpoint for an external tool URL and stores its raster response in COS. */
@Injectable()
export class ToolIconStorageService {
  async uploadForWebsite(rawUrl: string) {
    const website = new URL(rawUrl);
    if (!new Set(["http:", "https:"]).has(website.protocol) || website.username || website.password) {
      throw new BadRequestException("网站链接必须为 HTTP 或 HTTPS 地址");
    }
    const response =
      (await requestIcon(new URL("/favicon.ico", website.origin).toString())) ??
      (await requestIcon(
        `${faviconService}?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=${encodeURIComponent(website.origin)}&size=128`,
      ));
    if (!response) return { iconAssetKey: null, iconUrl: null };
    const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    const format = imageFormats.get(contentType ?? "");
    if (!format) return { iconAssetKey: null, iconUrl: null };
    let buffer: Buffer;
    try {
      buffer = await readBody(response);
    } catch {
      return { iconAssetKey: null, iconUrl: null };
    }
    if (!buffer.length || !hasValidSignature(buffer, contentType ?? "")) return { iconAssetKey: null, iconUrl: null };

    return this.save(buffer, format.contentType, format.extension);
  }

  async uploadManual(file: ToolIconFile) {
    const contentType = detectImageContentType(file.buffer);
    const format = imageFormats.get(contentType ?? "");
    if (!format || !hasValidSignature(file.buffer, contentType ?? "")) {
      throw new BadRequestException("网站图标仅支持 PNG、JPEG、WebP、GIF、APNG 或 ICO 图片");
    }
    if (!file.size || file.buffer.length !== file.size) throw new BadRequestException("网站图标文件无效");
    return this.save(file.buffer, format.contentType, format.extension);
  }

  private async save(buffer: Buffer, contentType: string, extension: string) {
    const config = getCosStorageConfig();
    const key = `tool-icons/${randomUUID()}.${extension}`;
    const cos = new COS({ SecretId: config.secretId, SecretKey: config.secretKey });
    try {
      await cos.putObject({
        Bucket: config.bucket,
        Region: config.region,
        Key: key,
        Body: buffer,
        ContentLength: buffer.length,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      });
    } catch {
      throw new ServiceUnavailableException({
        code: "TOOL_ICON_STORAGE_FAILED",
        message: "网站图标上传到 COS 失败，请检查存储配置后重试",
      });
    }
    return { iconAssetKey: key, iconUrl: `${config.publicBaseUrl}/${key}` };
  }

  async remove(key: string) {
    if (!key.startsWith("tool-icons/") || key.includes("..")) return;
    const config = getCosStorageConfig();
    const cos = new COS({ SecretId: config.secretId, SecretKey: config.secretKey });
    await cos.deleteObject({ Bucket: config.bucket, Region: config.region, Key: key });
  }
}

async function requestIcon(url: string) {
  try {
    let currentUrl = url;
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      const parsedUrl = new URL(currentUrl);
      if (parsedUrl.hostname !== "www.google.com") await assertPublicHost(parsedUrl.hostname);
      const response = await fetch(currentUrl, {
        signal: AbortSignal.timeout(10_000),
        headers: { accept: "image/png,image/webp,image/jpeg,image/x-icon,image/*;q=0.8" },
        redirect: "manual",
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) return null;
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
      if (!imageFormats.has(contentType ?? "")) return null;
      return response;
    }
    return null;
  } catch {
    return null;
  }
}

async function assertPublicHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal"))
    throw new Error("Local host is not allowed");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address)))
    throw new Error("Non-public host is not allowed");
}

const blockedAddresses = new BlockList();
for (const range of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
]) {
  const [address, prefix] = range.split("/");
  if (address && prefix) blockedAddresses.addSubnet(address, Number(prefix), "ipv4");
}
for (const range of ["::/128", "::1/128", "fc00::/7", "fe80::/10", "ff00::/8", "2001:db8::/32"]) {
  const [address, prefix] = range.split("/");
  if (address && prefix) blockedAddresses.addSubnet(address, Number(prefix), "ipv6");
}

function isPublicAddress(address: string) {
  const version = isIP(address);
  if (!version) return false;
  if (version === 4) return !blockedAddresses.check(address, "ipv4");
  if (address.toLowerCase().startsWith("::ffff:")) {
    const mappedIpv4 = address.slice(address.lastIndexOf(":") + 1);
    return isIP(mappedIpv4) === 4 && !blockedAddresses.check(mappedIpv4, "ipv4");
  }
  return !blockedAddresses.check(address, "ipv6");
}

async function readBody(response: Response) {
  if (!response.body) throw new BadRequestException("网站图标响应为空");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    chunks.push(value);
  }
  return Buffer.concat(
    chunks.map((chunk) => Buffer.from(chunk)),
    length,
  );
}

const imageFormats = new Map([
  ["image/png", { extension: "png", contentType: "image/png" }],
  ["image/jpeg", { extension: "jpg", contentType: "image/jpeg" }],
  ["image/webp", { extension: "webp", contentType: "image/webp" }],
  ["image/x-icon", { extension: "ico", contentType: "image/x-icon" }],
  ["image/vnd.microsoft.icon", { extension: "ico", contentType: "image/x-icon" }],
  ["image/gif", { extension: "gif", contentType: "image/gif" }],
  ["image/apng", { extension: "apng", contentType: "image/apng" }],
]);

function detectImageContentType(buffer: Buffer) {
  if (/^GIF8[79]a$/u.test(buffer.subarray(0, 6).toString("ascii"))) return "image/gif";
  if (buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) {
    return hasPngChunk(buffer, "acTL") ? "image/apng" : "image/png";
  }
  if (buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP")
    return "image/webp";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1 && buffer[3] === 0) return "image/x-icon";
  return null;
}

function hasPngChunk(buffer: Buffer, target: string) {
  let offset = 8;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    if (buffer.subarray(offset + 4, offset + 8).toString("ascii") === target) return true;
    offset += 12 + length;
  }
  return false;
}

function hasValidSignature(buffer: Buffer, mimeType: string) {
  if (mimeType === "image/gif") return /^GIF8[79]a$/u.test(buffer.subarray(0, 6).toString("ascii"));
  if (mimeType === "image/png") return buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"));
  if (mimeType === "image/apng")
    return buffer.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) && hasPngChunk(buffer, "acTL");
  if (mimeType === "image/jpeg") return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimeType === "image/webp") {
    return buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  }
  return buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1 && buffer[3] === 0;
}
