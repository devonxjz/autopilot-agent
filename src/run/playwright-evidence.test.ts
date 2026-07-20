import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { Task } from "./contracts.js";
import { checksumSha256 } from "./evidence-keys.js";
import {
  assertArtifactChecksum,
  classifyPlaywrightResult,
  verifyEvidenceEnvelopeChecksum,
} from "./playwright-evidence.js";

test("classifies timeout, environment, assertion, and transient failures separately", () => {
  assert.equal(
    classifyPlaywrightResult({
      exitCode: null,
      signal: "SIGTERM",
      timedOut: true,
      stdout: "",
      stderr: "",
    }),
    "timeout",
  );
  assert.equal(
    classifyPlaywrightResult({
      exitCode: 1,
      signal: null,
      timedOut: false,
      stdout: "",
      stderr: "browserType.launch: Executable doesn't exist",
    }),
    "environment_failure",
  );
  assert.equal(
    classifyPlaywrightResult({
      exitCode: 1,
      signal: null,
      timedOut: false,
      stdout: "Error: expect(locator).toHaveText failed",
      stderr: "",
    }),
    "assertion_failure",
  );
  assert.equal(
    classifyPlaywrightResult({
      exitCode: 1,
      signal: null,
      timedOut: false,
      stdout: "net::ERR_CONNECTION_RESET",
      stderr: "",
    }),
    "transient_error",
  );
});

test("detects tampering against captured artifact checksums", async () => {
  const root = await mkdtemp(join(tmpdir(), "autopilot-evidence-"));
  try {
    const artifact = join(root, "stdout.log");
    await writeFile(artifact, "original output", "utf8");
    const checksum = checksumSha256(await readFile(artifact));

    await assertArtifactChecksum(artifact, checksum);
    await writeFile(artifact, "tampered output", "utf8");

    await assert.rejects(
      assertArtifactChecksum(artifact, checksum),
      /Evidence checksum mismatch/,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("verifies JSON evidence envelopes against original payload checksums", () => {
  const body = Buffer.from("screenshot bytes");
  const checksum = checksumSha256(body);

  assert.equal(
    verifyEvidenceEnvelopeChecksum(
      {
        schemaVersion: 1,
        artifactName: "screenshot.png",
        relativePath: "checkout/screenshot.png",
        contentType: "image/png",
        encoding: "base64",
        bodyBase64: body.toString("base64"),
        originalChecksumSha256: checksum,
        byteLength: body.byteLength,
        capturedAt: "2026-07-19T00:00:00.000Z",
      },
      checksum,
    ),
    true,
  );
  assert.equal(
    verifyEvidenceEnvelopeChecksum(
      {
        schemaVersion: 1,
        artifactName: "screenshot.png",
        relativePath: "checkout/screenshot.png",
        contentType: "image/png",
        encoding: "base64",
        bodyBase64: Buffer.from("tampered").toString("base64"),
        originalChecksumSha256: checksum,
        byteLength: body.byteLength,
        capturedAt: "2026-07-19T00:00:00.000Z",
      },
      checksum,
    ),
    false,
  );
});

test("task contract can carry immutable evidence references and failure class", () => {
  const task: Task = {
    id: "task_issue21",
    title: "Run checkout regression",
    status: "FAILED",
    dependsOn: [],
    criteriaIds: ["criterion-3"],
    allowedTools: ["playwright.test"],
    expectedEvidence: [{ kind: "test_log", description: "Playwright output" }],
    timeoutMs: 45_000,
    retryClass: "flaky-ui",
    riskTier: "medium",
    evidenceIds: ["ev_issue21"],
    failureClass: "assertion_failure",
    evidenceProvenance: [
      {
        evidenceId: "ev_issue21",
        uri: "oss://autopilot-agent/runs/run_issue21/evidence/stdout.json",
        checksum: "a".repeat(64),
        capturedAt: "2026-07-19T00:00:00.000Z",
        source: "playwright.test",
        byteLength: 12,
        contentType: "text/plain",
        originalChecksum: "b".repeat(64),
        metadata: {
          relativePath: "stdout.log",
        },
      },
    ],
  };

  assert.equal(task.evidenceIds?.[0], "ev_issue21");
  assert.equal(task.failureClass, "assertion_failure");
  assert.equal(task.evidenceProvenance?.[0]?.source, "playwright.test");
});

