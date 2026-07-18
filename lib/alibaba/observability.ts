import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";

export type CorrelationContext = {
  runId: string;
  fcRequestId: string | null;
  commitSha: string | null;
};

export function getCommitSha(env: NodeJS.ProcessEnv = process.env) {
  return (
    env.VERCEL_GIT_COMMIT_SHA ||
    env.GITHUB_SHA ||
    env.COMMIT_SHA ||
    env.NEXT_PUBLIC_COMMIT_SHA ||
    null
  );
}

export function createCorrelationContext(
  request: NextRequest,
  env: NodeJS.ProcessEnv = process.env,
): CorrelationContext {
  const incomingRunId = request.headers.get("x-autopilot-run-id");
  const fcRequestId =
    request.headers.get("x-fc-request-id") ||
    request.headers.get("x-fc-invocation-id");

  return {
    runId: incomingRunId || randomUUID(),
    fcRequestId,
    commitSha: getCommitSha(env),
  };
}

export function logProofEvent(
  event: string,
  context: CorrelationContext,
  fields: Record<string, unknown> = {},
) {
  console.log(
    JSON.stringify({
      level: "info",
      service: "autopilot-agent",
      event,
      runId: context.runId,
      fcRequestId: context.fcRequestId,
      commitSha: context.commitSha,
      ...fields,
    }),
  );
}
