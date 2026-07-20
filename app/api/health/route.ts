import packageJson from "@/package.json";

export const dynamic = "force-dynamic";

function deploymentValue(name: string, fallback = "unknown") {
  const value = process.env[name]?.trim();
  return value && value.length > 0 ? value : fallback;
}

export function GET() {
  return Response.json(
    {
      service: packageJson.name,
      version: packageJson.version,
      commit: deploymentValue("APP_COMMIT_SHA"),
      environment: deploymentValue("APP_ENV", "production"),
      region: deploymentValue("ALIBABA_CLOUD_REGION", "ap-southeast-1"),
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
