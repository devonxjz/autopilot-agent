import { NextResponse, type NextRequest } from "next/server";

import {
  createCorrelationContext,
  logProofEvent,
} from "@/lib/alibaba/observability";
import { getProofReadiness } from "@/lib/alibaba/readiness";

export const runtime = "nodejs";
export const dynamic = "force-static";

export async function GET(request: NextRequest) {
  const correlation = createCorrelationContext(request);
  const readiness = getProofReadiness();

  logProofEvent("proof.health", correlation, {
    ossReady: readiness.oss.configured,
    slsReady: readiness.sls.configured,
  });

  return NextResponse.json(
    {
      status:
        readiness.oss.configured && readiness.sls.configured
          ? "ready"
          : "degraded",
      runId: correlation.runId,
      fcRequestId: correlation.fcRequestId,
      commitSha: correlation.commitSha,
      readiness,
      slsLookup: {
        projectConfigured: readiness.sls.configured,
        query: `runId:${correlation.runId}`,
      },
    },
    {
      headers: {
        "Cache-Control": "no-store",
        "X-Autopilot-Run-Id": correlation.runId,
        ...(correlation.fcRequestId
          ? { "X-Fc-Request-Id": correlation.fcRequestId }
          : {}),
      },
    },
  );
}
