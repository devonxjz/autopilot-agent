import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { OssEvidenceStore, readOssConfig } from "../lib/alibaba/oss.ts";
import { checksumSha256 } from "../dist-issue21/run/evidence-keys.js";
import {
  assertArtifactChecksum,
  executePlaywrightEvidence,
} from "../dist-issue21/run/playwright-evidence.js";

const root = process.cwd();
const liveOss = process.argv.includes("--live-oss");
const forceTimeout = process.argv.includes("--force-timeout");
const outputRoot = resolve(root, "test-results", "issue21-verification");

class LocalOssEvidenceStore {
  constructor(rootDir) {
    this.rootDir = rootDir;
  }

  async putObject(object) {
    const body = typeof object.body === "string" ? Buffer.from(object.body) : object.body;
    const path = join(this.rootDir, object.key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
    return {
      key: object.key,
      checksumSha256: checksumSha256(body),
      contentType: object.contentType,
      etag: null,
    };
  }
}

function makeTask(timeoutMs) {
  return {
    id: "task_issue21_checkout",
    title: "Run checkout regression",
    status: "PENDING",
    dependsOn: [],
    criteriaIds: ["criterion-issue21"],
    allowedTools: ["playwright.test"],
    expectedEvidence: [
      { kind: "test_log", description: "Playwright checkout regression output." },
      { kind: "screenshot", description: "Playwright failure screenshot when present." },
      { kind: "artifact", description: "Trace, provenance, tool version, and summary artifacts." },
    ],
    timeoutMs,
    retryClass: "flaky-ui",
    riskTier: "medium",
  };
}

const ossConfig = readOssConfig();
const uploader =
  liveOss && ossConfig
    ? new OssEvidenceStore(ossConfig)
    : new LocalOssEvidenceStore(resolve(root, "data", "issue21-local-oss"));

if (liveOss && !ossConfig) {
  throw new Error(
    "Live OSS verification requires ALIBABA_OSS_BUCKET, ALIBABA_CLOUD_ACCESS_KEY_ID, and ALIBABA_CLOUD_ACCESS_KEY_SECRET.",
  );
}

const result = await executePlaywrightEvidence({
  runId: "run_issue21_verification",
  task: makeTask(forceTimeout ? 1 : 90_000),
  workspaceDir: root,
  uploader,
  outputDir: outputRoot,
  timeoutMs: forceTimeout ? 1 : 90_000,
  maxOutputBytes: 96_000,
});

const summaryPath = join(outputRoot, "autopilot-summary.json");
const summaryChecksum = checksumSha256(await readFile(summaryPath));
await assertArtifactChecksum(summaryPath, summaryChecksum);
await writeFile(summaryPath, `${await readFile(summaryPath, "utf8")}\n`);

let tamperDetected = false;
try {
  await assertArtifactChecksum(summaryPath, summaryChecksum);
} catch {
  tamperDetected = true;
}

if (!tamperDetected) {
  throw new Error("Tamper verification failed: checksum mismatch was not detected.");
}

if (!forceTimeout && result.status !== "passed") {
  throw new Error(`Known checkout regression did not pass: ${result.status}`);
}

if (forceTimeout && result.status !== "timeout") {
  throw new Error(`Forced timeout classified as ${result.status}, expected timeout.`);
}

console.log("Issue 21 Playwright evidence verification complete.");
console.log(`Status: ${result.status}`);
console.log(`Exit code: ${result.exitCode}`);
console.log(`Artifacts: ${result.evidence.length}`);
console.log(`Output directory: ${result.outputDir}`);
console.log(`Uploader: ${liveOss ? "Alibaba OSS" : "local OSS-style store"}`);
console.log(`First evidence URI: ${result.evidence[0]?.uri ?? "none"}`);
console.log(`Tamper check: checksum mismatch detected`);
