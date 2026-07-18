import { createHash, createHmac } from "node:crypto";

import { assertSafeEvidenceObject } from "./guards.ts";

export type OssConfig = {
  region: string;
  bucket: string;
  endpoint: string;
  accessKeyId: string;
  accessKeySecret: string;
  securityToken?: string;
};

export type OssObject = {
  key: string;
  body: string | Buffer;
  contentType: string;
};

export type OssReadResult = {
  body: Buffer;
  contentType: string | null;
  etag: string | null;
};

export function readOssConfig(env: NodeJS.ProcessEnv = process.env) {
  const region = env.ALIBABA_CLOUD_REGION || "ap-southeast-1";
  const bucket = env.ALIBABA_OSS_BUCKET || "";
  const endpoint =
    env.ALIBABA_OSS_ENDPOINT || `https://oss-${region}.aliyuncs.com`;
  const accessKeyId = env.ALIBABA_CLOUD_ACCESS_KEY_ID || "";
  const accessKeySecret = env.ALIBABA_CLOUD_ACCESS_KEY_SECRET || "";
  const securityToken = env.ALIBABA_CLOUD_SECURITY_TOKEN || undefined;

  if (!bucket || !accessKeyId || !accessKeySecret) {
    return null;
  }

  return {
    region,
    bucket,
    endpoint,
    accessKeyId,
    accessKeySecret,
    securityToken,
  } satisfies OssConfig;
}

export function getOssReadiness(env: NodeJS.ProcessEnv = process.env) {
  const required = [
    "ALIBABA_OSS_BUCKET",
    "ALIBABA_CLOUD_ACCESS_KEY_ID",
    "ALIBABA_CLOUD_ACCESS_KEY_SECRET",
  ];
  const missing = required.filter((name) => !env[name]);

  return {
    configured: missing.length === 0,
    missing,
    region: env.ALIBABA_CLOUD_REGION || "ap-southeast-1",
    endpointConfigured: Boolean(env.ALIBABA_OSS_ENDPOINT),
    ramRoleTokenAvailable: Boolean(env.ALIBABA_CLOUD_SECURITY_TOKEN),
  };
}

function formatOssDate(date = new Date()) {
  return date.toUTCString();
}

function encodeOssKey(key: string) {
  return key
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function canonicalizeOssHeaders(headers: Record<string, string>) {
  return Object.entries(headers)
    .filter(([name]) => name.toLowerCase().startsWith("x-oss-"))
    .map(([name, value]) => [name.toLowerCase(), value.trim()] as const)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `${name}:${value}\n`)
    .join("");
}

function signRequest(input: {
  method: string;
  bucket: string;
  key: string;
  accessKeySecret: string;
  contentMd5?: string;
  contentType?: string;
  date: string;
  ossHeaders: Record<string, string>;
}) {
  const canonicalResource = `/${input.bucket}/${input.key}`;
  const stringToSign = [
    input.method,
    input.contentMd5 ?? "",
    input.contentType ?? "",
    input.date,
    `${canonicalizeOssHeaders(input.ossHeaders)}${canonicalResource}`,
  ].join("\n");

  return createHmac("sha1", input.accessKeySecret)
    .update(stringToSign)
    .digest("base64");
}

function objectUrl(config: OssConfig, key: string) {
  const endpoint = new URL(config.endpoint);
  return `${endpoint.protocol}//${config.bucket}.${endpoint.host}/${encodeOssKey(key)}`;
}

export class OssEvidenceStore {
  private readonly config: OssConfig;

  constructor(config: OssConfig) {
    this.config = config;
  }

  async putObject(object: OssObject) {
    assertSafeEvidenceObject(object);

    const body =
      typeof object.body === "string" ? Buffer.from(object.body) : object.body;
    const bodyBytes = new Uint8Array(body);
    const contentMd5 = createHash("md5").update(body).digest("base64");
    const date = formatOssDate();
    const ossHeaders: Record<string, string> = {};

    if (this.config.securityToken) {
      ossHeaders["x-oss-security-token"] = this.config.securityToken;
    }

    const signature = signRequest({
      method: "PUT",
      bucket: this.config.bucket,
      key: object.key,
      accessKeySecret: this.config.accessKeySecret,
      contentMd5,
      contentType: object.contentType,
      date,
      ossHeaders,
    });

    const response = await fetch(objectUrl(this.config, object.key), {
      method: "PUT",
      body: bodyBytes,
      headers: {
        Authorization: `OSS ${this.config.accessKeyId}:${signature}`,
        "Content-Length": String(body.byteLength),
        "Content-MD5": contentMd5,
        "Content-Type": object.contentType,
        Date: date,
        ...ossHeaders,
      },
    });

    await assertOssOk(response, "putObject");

    return {
      key: object.key,
      checksumSha256: createHash("sha256").update(body).digest("hex"),
      contentType: object.contentType,
      etag: response.headers.get("etag"),
    };
  }

  async getObject(key: string): Promise<OssReadResult> {
    const date = formatOssDate();
    const ossHeaders: Record<string, string> = {};

    if (this.config.securityToken) {
      ossHeaders["x-oss-security-token"] = this.config.securityToken;
    }

    const signature = signRequest({
      method: "GET",
      bucket: this.config.bucket,
      key,
      accessKeySecret: this.config.accessKeySecret,
      date,
      ossHeaders,
    });

    const response = await fetch(objectUrl(this.config, key), {
      headers: {
        Authorization: `OSS ${this.config.accessKeyId}:${signature}`,
        Date: date,
        ...ossHeaders,
      },
    });

    await assertOssOk(response, "getObject");

    return {
      body: Buffer.from(await response.arrayBuffer()),
      contentType: response.headers.get("content-type"),
      etag: response.headers.get("etag"),
    };
  }

  async deleteObject(key: string) {
    const date = formatOssDate();
    const ossHeaders: Record<string, string> = {};

    if (this.config.securityToken) {
      ossHeaders["x-oss-security-token"] = this.config.securityToken;
    }

    const signature = signRequest({
      method: "DELETE",
      bucket: this.config.bucket,
      key,
      accessKeySecret: this.config.accessKeySecret,
      date,
      ossHeaders,
    });

    const response = await fetch(objectUrl(this.config, key), {
      method: "DELETE",
      headers: {
        Authorization: `OSS ${this.config.accessKeyId}:${signature}`,
        Date: date,
        ...ossHeaders,
      },
    });

    await assertOssOk(response, "deleteObject");
  }
}

async function assertOssOk(response: Response, operation: string) {
  if (response.ok) {
    return;
  }

  const body = await response.text();
  const sanitizedBody = body.replace(
    /<AccessKeyId>.*?<\/AccessKeyId>/g,
    "<AccessKeyId>[redacted]</AccessKeyId>",
  );

  throw new Error(
    `${operation} failed with ${response.status}: ${sanitizedBody.slice(0, 600)}`,
  );
}
