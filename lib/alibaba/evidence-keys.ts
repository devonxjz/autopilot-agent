import { createHash } from "node:crypto";

export type EvidenceObjectKind = "evidence" | "checkpoint";

const keySegmentPattern = /[^a-zA-Z0-9._=-]+/g;

function normalizeSegment(value: string) {
  return value.trim().replace(keySegmentPattern, "-").replace(/-+/g, "-");
}

export function checksumSha256(contents: string | Buffer) {
  return createHash("sha256").update(contents).digest("hex");
}

export function buildEvidenceKey(input: {
  runId: string;
  kind: EvidenceObjectKind;
  objectId: string;
}) {
  const runId = normalizeSegment(input.runId);
  const objectId = normalizeSegment(input.objectId);

  if (!runId || !objectId) {
    throw new Error("Evidence keys require non-empty runId and objectId.");
  }

  return [
    "autopilot-agent",
    "runs",
    runId,
    input.kind,
    `${objectId}.json`,
  ].join("/");
}
