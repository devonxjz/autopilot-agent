import { createHash, createHmac } from "node:crypto";

export type SlsConfig = {
  project: string;
  logstore: string;
  endpoint: string;
  accessKeyId: string;
  accessKeySecret: string;
  securityToken?: string;
};

export function readSlsConfig(env: NodeJS.ProcessEnv = process.env) {
  const region = env.ALIBABA_CLOUD_REGION || "ap-southeast-1";
  const project = env.ALIBABA_SLS_PROJECT || "";
  const logstore = env.ALIBABA_SLS_LOGSTORE || "";
  const endpoint =
    env.ALIBABA_SLS_ENDPOINT || `https://${project}.${region}.log.aliyuncs.com`;
  const accessKeyId = env.ALIBABA_CLOUD_ACCESS_KEY_ID || "";
  const accessKeySecret = env.ALIBABA_CLOUD_ACCESS_KEY_SECRET || "";
  const securityToken = env.ALIBABA_CLOUD_SECURITY_TOKEN || undefined;

  if (!project || !logstore || !accessKeyId || !accessKeySecret) {
    return null;
  }

  return {
    project,
    logstore,
    endpoint,
    accessKeyId,
    accessKeySecret,
    securityToken,
  } satisfies SlsConfig;
}

export function getSlsReadiness(env: NodeJS.ProcessEnv = process.env) {
  const required = [
    "ALIBABA_SLS_PROJECT",
    "ALIBABA_SLS_LOGSTORE",
    "ALIBABA_CLOUD_ACCESS_KEY_ID",
    "ALIBABA_CLOUD_ACCESS_KEY_SECRET",
  ];
  const missing = required.filter((name) => !env[name]);

  return {
    configured: missing.length === 0,
    missing,
    endpointConfigured: Boolean(env.ALIBABA_SLS_ENDPOINT),
    temporaryCredentialsAvailable: Boolean(env.ALIBABA_CLOUD_SECURITY_TOKEN),
  };
}

export async function findSlsInvocation(
  config: SlsConfig,
  input: { runId: string; from: number; to: number },
) {
  const query = `runId:${input.runId}`;
  const params = new URLSearchParams({
    type: "log",
    from: String(input.from),
    to: String(input.to),
    query,
    line: "10",
  });
  const resource = `/logstores/${encodeURIComponent(config.logstore)}`;
  const headers = signSlsRequest(config, "GET", resource, params);
  const response = await fetch(`${config.endpoint}${resource}?${params}`, {
    headers,
  });

  if (!response.ok) {
    throw new Error(
      `findSlsInvocation failed with ${response.status}: ${(await response.text()).slice(0, 600)}`,
    );
  }

  return {
    query,
    entries: await response.json(),
  };
}

function signSlsRequest(
  config: SlsConfig,
  method: string,
  resource: string,
  params: URLSearchParams,
) {
  const date = new Date().toUTCString();
  const logHeaders: Record<string, string> = {
    "x-log-apiversion": "0.6.0",
    "x-log-bodyrawsize": "0",
    "x-log-signaturemethod": "hmac-sha1",
  };

  if (config.securityToken) {
    logHeaders["x-acs-security-token"] = config.securityToken;
  }

  const canonicalHeaders = Object.entries(logHeaders)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}:${value}\n`)
    .join("");
  const canonicalQuery = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  const contentMd5 = createHash("md5").update("").digest("hex").toUpperCase();
  const stringToSign = [
    method,
    contentMd5,
    "",
    date,
    `${canonicalHeaders}${resource}?${canonicalQuery}`,
  ].join("\n");
  const signature = createHmac("sha1", config.accessKeySecret)
    .update(stringToSign)
    .digest("base64");

  return {
    Authorization: `LOG ${config.accessKeyId}:${signature}`,
    "Content-MD5": contentMd5,
    Date: date,
    ...logHeaders,
  };
}
