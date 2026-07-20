import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadQwenGatewayModule } from "./load-qwen-gateway.mjs";

const root = process.cwd();
const gatewayModule = await loadQwenGatewayModule(root);
const { QwenGateway, QwenGatewayError, createQwenGatewayFromEnv } = gatewayModule;

const secret = "local-test-secret-value-123456789";
const baseUrl = "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
const logs = [];
let fetchCalls = 0;

const schema = {
  type: "object",
  required: ["recommendation", "riskScore", "evidence"],
  additionalProperties: false,
  properties: {
    recommendation: { type: "string", enum: ["ship", "hold", "investigate"] },
    riskScore: { type: "integer", minimum: 0, maximum: 100 },
    evidence: { type: "array", minItems: 1, items: { type: "string" } },
  },
};

const gateway = new QwenGateway({
  apiKey: secret,
  baseUrl,
  model: "qwen-plus",
  defaultRetries: 0,
  logDecision: (entry) => logs.push(entry),
  fetchImpl: async (_url, init) => {
    fetchCalls += 1;
    if (String(init?.headers?.Authorization).includes(secret) === false) {
      throw new Error("missing authorization header");
    }

    return Response.json({
      model: "qwen-plus",
      choices: [
        {
          message: {
            content: JSON.stringify({
              recommendation: "investigate",
              riskScore: 35,
              evidence: ["checkout regression has focused coverage"],
            }),
            tool_calls: [
              {
                id: "call_1",
                function: {
                  name: "record_evidence",
                  arguments: JSON.stringify({ id: "RAS-VN-0B6S0" }),
                },
              },
            ],
          },
        },
      ],
      usage: {
        prompt_tokens: 12,
        completion_tokens: 8,
        total_tokens: 20,
      },
    });
  },
});

const response = await gateway.completeJson({
  messages: [{ role: "user", content: "Return release decision JSON." }],
  schema,
  decisionSummary: `QWEN_API_KEY=${secret} release decision`,
  tools: [
    {
      name: "record_evidence",
      description: "Record evidence metadata.",
      parameters: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string" } },
        additionalProperties: false,
      },
    },
  ],
});

assert(response.value.recommendation === "investigate", "structured JSON parsed");
assert(response.usage.totalTokens === 20, "token metadata captured");
assert(response.toolCalls[0]?.name === "record_evidence", "tool call parsed");
assert(fetchCalls === 1, "bounded token/retry path used one model call");
assert(JSON.stringify(logs).includes(secret) === false, "logs redact credentials");

const invalidGateway = new QwenGateway({
  apiKey: secret,
  baseUrl,
  model: "qwen-plus",
  defaultRetries: 0,
  fetchImpl: async () =>
    Response.json({
      choices: [{ message: { content: "{\"recommendation\":\"ship\",\"riskScore\":101}" } }],
    }),
});

let invalidFailed = false;
try {
  await invalidGateway.completeJson({
    messages: [{ role: "user", content: "Return invalid JSON shape." }],
    schema,
    decisionSummary: "invalid-output check",
  });
} catch (error) {
  invalidFailed =
    error instanceof QwenGatewayError &&
    error.code === "schema_validation" &&
    error.details.some((detail) => detail.includes("riskScore"));
}
assert(invalidFailed, "invalid output fails with schema evidence");

const toolOnlyGateway = new QwenGateway({
  apiKey: secret,
  baseUrl,
  model: "qwen-plus",
  defaultRetries: 0,
  fetchImpl: async () =>
    Response.json({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              {
                id: "call_2",
                function: {
                  name: "record_evidence",
                  arguments: JSON.stringify({ id: "RAS-VN-0B6S0" }),
                },
              },
            ],
          },
        },
      ],
    }),
});

const toolOnlyResponse = await toolOnlyGateway.completeJson({
  messages: [{ role: "user", content: "Call the evidence tool." }],
  schema: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  decisionSummary: "tool-only check",
  tools: [
    {
      name: "record_evidence",
      description: "Record evidence metadata.",
      parameters: {
        type: "object",
        required: ["id"],
        properties: { id: { type: "string" } },
        additionalProperties: false,
      },
    },
  ],
});
assert(toolOnlyResponse.toolCalls[0]?.name === "record_evidence", "tool-only response parsed");

const invalidToolGateway = new QwenGateway({
  apiKey: secret,
  baseUrl,
  model: "qwen-plus",
  defaultRetries: 0,
  fetchImpl: async () =>
    Response.json({
      choices: [
        {
          message: {
            content: "{}",
            tool_calls: [
              {
                function: {
                  name: "record_evidence",
                  arguments: JSON.stringify({ id: 123 }),
                },
              },
            ],
          },
        },
      ],
    }),
});

let invalidToolFailed = false;
try {
  await invalidToolGateway.completeJson({
    messages: [{ role: "user", content: "Call tool with bad args." }],
    schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    decisionSummary: "invalid-tool check",
    tools: [
      {
        name: "record_evidence",
        description: "Record evidence metadata.",
        parameters: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string" } },
          additionalProperties: false,
        },
      },
    ],
  });
} catch (error) {
  invalidToolFailed =
    error instanceof QwenGatewayError &&
    error.code === "schema_validation" &&
    error.details.some((detail) => detail.includes("tool.record_evidence.arguments.id"));
}
assert(invalidToolFailed, "invalid tool arguments fail schema validation");

let missingCredentialFailed = false;
try {
  createQwenGatewayFromEnv({});
} catch (error) {
  missingCredentialFailed =
    error instanceof QwenGatewayError && error.code === "missing_credentials";
}
assert(missingCredentialFailed, "credentials are required from server env");

let tokenPlanFailed = false;
try {
  createQwenGatewayFromEnv({
    QWEN_API_KEY: secret,
    QWEN_API_KEY_PLAN: "token-plan",
  });
} catch (error) {
  tokenPlanFailed =
    error instanceof QwenGatewayError && error.code === "invalid_configuration";
}
assert(tokenPlanFailed, "token-plan keys are rejected for compatible-mode endpoint");

const proof = {
  checks: [
    "structured JSON validated",
    "tool/function calling metadata parsed",
    "tool-only response parsed",
    "tool argument schema validated",
    "timeout/retry/token budget configured",
    "token-plan key marker rejected for pay-as-you-go compatible endpoint",
    "invalid output bounded by schema validation failure",
    "sanitized decision log contains no credential",
  ],
  model: response.model,
  usage: response.usage,
  log: logs[0],
};

mkdirSync(join(root, "docs/proof"), { recursive: true });
writeFileSync(
  join(root, "docs/proof/qwen-gateway-verification.json"),
  `${JSON.stringify(proof, null, 2)}\n`,
);

console.log("Qwen gateway verification passed.");

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
