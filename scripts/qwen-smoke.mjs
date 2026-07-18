import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadQwenGatewayModule } from "./load-qwen-gateway.mjs";

loadEnvFiles([
  process.env.QWEN_ENV_FILE,
  ".env.local",
  ".env",
].filter(Boolean));

if (!process.env.QWEN_API_KEY && !process.env.DASHSCOPE_API_KEY) {
  console.error("Missing QWEN_API_KEY. Skipping live Qwen smoke test.");
  process.exit(2);
}

const baseUrl =
  process.env.QWEN_BASE_URL ?? "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
const model = process.env.QWEN_MODEL ?? "qwen-plus";
const apiKey = process.env.QWEN_API_KEY ?? process.env.DASHSCOPE_API_KEY;
const { QwenGateway } = await loadQwenGatewayModule();

try {
  const logs = [];
  const gateway = new QwenGateway({
    apiKey,
    baseUrl,
    model,
    defaultTimeoutMs: 15_000,
    defaultRetries: 0,
    defaultMaxOutputTokens: 120,
    logDecision: (entry) => logs.push(entry),
  });

  const response = await gateway.completeJson({
    messages: [
      {
        role: "system",
        content: "Return only compact JSON matching the requested schema.",
      },
      {
        role: "user",
        content:
          "Return JSON with keys recommendation, riskScore, evidence. recommendation must be investigate, riskScore integer 0-100, evidence non-empty string array.",
      },
    ],
    decisionSummary: "Live Qwen structured-response smoke test",
    schema: {
      type: "object",
      required: ["recommendation", "riskScore", "evidence"],
      additionalProperties: false,
      properties: {
        recommendation: { type: "string", enum: ["investigate"] },
        riskScore: { type: "integer", minimum: 0, maximum: 100 },
        evidence: { type: "array", minItems: 1, items: { type: "string" } },
      },
    },
  });

  const proof = {
    model: response.model,
    latencyMs: response.latencyMs,
    usage: response.usage,
    response: response.value,
    log: logs[0],
    credentialLeakCheck: JSON.stringify({ response, logs }).includes(apiKey) ? "failed" : "passed",
  };

  if (proof.credentialLeakCheck !== "passed") {
    throw new Error("Live Qwen response contained the API key.");
  }

  mkdirSync(join(process.cwd(), "docs/proof"), { recursive: true });
  writeFileSync(
    join(process.cwd(), "docs/proof/qwen-live-smoke.json"),
    `${JSON.stringify(proof, null, 2)}\n`,
  );
  console.log("Live Qwen smoke test passed.");
} catch (error) {
  throw new Error(redact(error instanceof Error ? error.message : String(error), apiKey));
}

function redact(value, secret) {
  return value
    .replaceAll(secret, "[REDACTED]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-[REDACTED]")
    .replace(/dashscope[A-Za-z0-9._~+/=-]{8,}/gi, "dashscope[REDACTED]");
}

function loadEnvFiles(paths) {
  for (const path of paths) {
    if (!path || !existsSync(path)) {
      continue;
    }

    const contents = readFileSync(path, "utf8");
    for (const line of contents.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match) {
        continue;
      }

      const [, key, rawValue] = match;
      if (process.env[key]) {
        continue;
      }

      process.env[key] = rawValue.replace(/^['"]|['"]$/g, "");
    }
  }
}
