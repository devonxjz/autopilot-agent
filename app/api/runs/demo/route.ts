import { NextResponse } from "next/server";

import { applyDemoDashboardAction, getDemoDashboardRun } from "@/src/run/demo-dashboard";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(getDemoDashboardRun(), {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}

export async function POST(request: Request) {
  try {
    const action = await request.json();
    return NextResponse.json(applyDemoDashboardAction(action), {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Invalid dashboard action.",
      },
      { status: 400 },
    );
  }
}
