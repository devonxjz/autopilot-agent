import { createHash } from "node:crypto";

const keySegmentPattern = /[^a-zA-Z0-9._=-]+/g;

export function checksumSha256(contents: string | Buffer) {
  return createHash("sha256").update(contents).digest("hex");
}

function normalizeSegment(value: string) {
  return value.trim().replace(keySegmentPattern, "-").replace(/-+/g, "-");
}

export function buildRunEvidenceKey(input: {
  runId: string;
  objectId: string;
}) {
  const runId = normalizeSegment(input.runId);
  const objectId = normalizeSegment(input.objectId);

  if (!runId || !objectId) {
    throw new Error("Evidence keys require non-empty runId and objectId.");
  }

  return ["autopilot-agent", "runs", runId, "evidence", `${objectId}.json`].join("/");
}

