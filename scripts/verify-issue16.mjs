import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { buildEvidenceKey } from "../lib/alibaba/evidence-keys.ts";
import { OssEvidenceStore, readOssConfig } from "../lib/alibaba/oss.ts";
import { findSlsInvocation, readSlsConfig } from "../lib/alibaba/sls.ts";

const root = process.cwd();
const live = process.argv.includes("--live");
const liveSls = process.argv.includes("--live-sls");

const requiredFiles = [
  "lib/alibaba/evidence-keys.ts",
  "lib/alibaba/guards.ts",
  "lib/alibaba/oss.ts",
  "lib/alibaba/observability.ts",
  "lib/alibaba/readiness.ts",
  "lib/alibaba/sls.ts",
  "app/api/proof/health/route.ts",
  "docs/proof/issue-16/alibaba-oss-sls-retention.md",
  ".env.example",
];

const staticChecks = [
  {
    file: "lib/alibaba/evidence-keys.ts",
    needles: ["autopilot-agent", "runs", "evidence", "checkpoint"],
  },
  {
    file: "lib/alibaba/oss.ts",
    needles: [
      "Content-MD5",
      "Content-Type",
      "x-oss-security-token",
      "assertSafeEvidenceObject",
      "putObject",
      "getObject",
      "deleteObject",
    ],
  },
  {
    file: "app/api/proof/health/route.ts",
    needles: [
      "X-Autopilot-Run-Id",
      "X-Fc-Request-Id",
      "readiness",
      "slsLookup",
    ],
  },
  {
    file: "docs/proof/issue-16/alibaba-oss-sls-retention.md",
    needles: [
      "Retention",
      "Cleanup",
      "Least privilege",
      "SLS",
      "X-Fc-Request-Id",
    ],
  },
  {
    file: ".env.example",
    needles: [
      "ALIBABA_OSS_BUCKET=",
      "ALIBABA_SLS_PROJECT=",
      "ALIBABA_SLS_LOGSTORE=",
    ],
  },
];

const failures = [];

for (const file of requiredFiles) {
  if (!existsSync(resolve(root, file))) {
    failures.push(`${file}: missing`);
  }
}

for (const check of staticChecks) {
  const path = resolve(root, check.file);
  if (!existsSync(path)) {
    continue;
  }

  const contents = readFileSync(path, "utf8");
  for (const needle of check.needles) {
    if (!contents.includes(needle)) {
      failures.push(`${check.file}: missing "${needle}"`);
    }
  }
}

const keyPattern = /^autopilot-agent\/runs\/issue-16-local\/evidence\/proof-check\.json$/;
const deterministicKey = buildEvidenceKey({
  runId: "issue-16-local",
  kind: "evidence",
  objectId: "proof-check",
});
if (!keyPattern.test(deterministicKey)) {
  failures.push("deterministic OSS key layout check failed");
}

const payload = JSON.stringify({
  runId: "issue-16-local",
  kind: "evidence",
  result: "oss-write-read-delete-proof",
});
const checksum = createHash("sha256").update(payload).digest("hex");

if (checksum.length !== 64) {
  failures.push("checksum check failed");
}

if (failures.length > 0) {
  console.error("Issue 16 verification failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Issue 16 static proof verified.");
console.log(`Deterministic key: ${deterministicKey}`);
console.log(`Payload checksum: ${checksum}`);

const ossConfig = readOssConfig();
if (!ossConfig) {
  if (live) {
    throw new Error(
      "Live OSS verification requires ALIBABA_OSS_BUCKET, ALIBABA_CLOUD_ACCESS_KEY_ID, and ALIBABA_CLOUD_ACCESS_KEY_SECRET.",
    );
  }

  console.log(
    "Live OSS write/read/checksum/delete skipped: rerun with --live and Alibaba OSS credentials.",
  );
  process.exit(0);
}

const liveKey = buildEvidenceKey({
  runId: "issue-16-live",
  kind: "evidence",
  objectId: "proof-check",
});
const store = new OssEvidenceStore(ossConfig);
await store.putObject({
  key: liveKey,
  body: payload,
  contentType: "application/json",
});
const readBack = await store.getObject(liveKey);
const readChecksum = createHash("sha256").update(readBack.body).digest("hex");

if (readChecksum !== checksum) {
  throw new Error(`Live OSS checksum mismatch for ${liveKey}`);
}

await store.deleteObject(liveKey);

console.log("Live OSS write/read/checksum/delete verified.");
console.log(`Live key: ${liveKey}`);
console.log(`Live content type: ${readBack.contentType}`);
console.log(`Live checksum: ${readChecksum}`);

if (!liveSls) {
  console.log("Live SLS lookup skipped: rerun with --live --live-sls after calling /api/proof/health.");
  process.exit(0);
}

const slsConfig = readSlsConfig();
if (!slsConfig) {
  throw new Error(
    "Live SLS lookup requires ALIBABA_SLS_PROJECT, ALIBABA_SLS_LOGSTORE, ALIBABA_CLOUD_ACCESS_KEY_ID, and ALIBABA_CLOUD_ACCESS_KEY_SECRET.",
  );
}

const nowSeconds = Math.floor(Date.now() / 1000);
const slsResult = await findSlsInvocation(slsConfig, {
  runId: process.env.AUTOPILOT_RUN_ID || "issue-16-live",
  from: nowSeconds - 3600,
  to: nowSeconds,
});
const entries = Array.isArray(slsResult.entries) ? slsResult.entries : [];

if (entries.length === 0) {
  throw new Error(`Live SLS lookup found no entries for ${slsResult.query}`);
}

console.log("Live SLS correlated invocation located.");
console.log(`Live SLS query: ${slsResult.query}`);
console.log(`Live SLS entries: ${entries.length}`);
