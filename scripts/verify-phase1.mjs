import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const liveQwen = process.argv.includes("--live-qwen");

const checks = [
  {
    file: "docs/proof/phase1/reference-journeys.md",
    needles: [
      "Reference Shop checkout regression",
      "RAS-VN-0B6S0",
      "good fixture",
      "failing fixture",
      "deterministic regression test",
      "pnpm verify:phase1",
    ],
  },
  {
    file: "data/phase1/reference-shop-good.json",
    needles: ["RAS-VN-0B6S0", "\"expectedGate\": \"pass\""],
  },
  {
    file: "data/phase1/reference-shop-failing.json",
    needles: ["RAS-VN-0B6S0", "\"expectedGate\": \"fail\""],
  },
  {
    file: "docs/proof/phase1/qwen-gateway-proof.md",
    needles: [
      "Qwen structured inference",
      "gateway",
      "live invocation",
      "structured response",
      "QWEN_API_KEY",
    ],
  },
  {
    file: "docs/proof/phase1/alibaba-cloud-proof.md",
    needles: [
      "FC3 deployment",
      "ACR image",
      "OSS operation",
      "SLS correlation",
      "request id",
    ],
  },
  {
    file: "docs/proof/phase1/health-proof.md",
    needles: ["commit SHA", "FC request ID", "health proof", "RAS-VN-0B6S0"],
  },
  {
    file: "docs/proof/phase1/gate-comment.md",
    needles: [
      "Issue #17",
      "P1 gate evidence",
      "reference-journeys.md",
      "qwen-gateway-proof.md",
      "alibaba-cloud-proof.md",
      "health-proof.md",
    ],
  },
  {
    file: "README.md",
    needles: ["pnpm verify:phase1", "Phase 1"],
  },
];

const failures = [];

for (const check of checks) {
  const path = resolve(root, check.file);
  if (!existsSync(path)) {
    failures.push(`${check.file}: missing`);
    continue;
  }

  const contents = readFileSync(path, "utf8");
  for (const needle of check.needles) {
    if (!contents.includes(needle)) {
      failures.push(`${check.file}: missing "${needle}"`);
    }
  }
}

if (failures.length > 0) {
  console.error("Phase 1 verification failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

const goodFixture = readFixture("data/phase1/reference-shop-good.json");
const failingFixture = readFixture("data/phase1/reference-shop-failing.json");

assertReferenceShopFixture(goodFixture, "pass");
assertReferenceShopFixture(failingFixture, "fail");

if (liveQwen) {
  await verifyLiveQwen();
}

console.log(
  liveQwen
    ? "Phase 1 deterministic fixture package and live Qwen gateway verified."
    : "Phase 1 deterministic fixture package verified.",
);

function readFixture(file) {
  return JSON.parse(readFileSync(resolve(root, file), "utf8"));
}

function assertReferenceShopFixture(fixture, expectedGate) {
  const missing = [];

  if (fixture.fixtureId !== "RAS-VN-0B6S0") {
    missing.push("fixtureId RAS-VN-0B6S0");
  }

  if (fixture.expectedGate !== expectedGate) {
    missing.push(`expectedGate ${expectedGate}`);
  }

  const requiredChecks = [
    "checkout-total-calculation",
    "vietnamese-locale-display",
    "regression-reproduction",
    "remediation-verification",
  ];

  for (const check of requiredChecks) {
    if (!fixture.evidenceChecks?.includes(check)) {
      missing.push(`evidenceChecks ${check}`);
    }
  }

  if (expectedGate === "pass" && fixture.findings?.some((finding) => finding.severity === "blocker")) {
    missing.push("no blocker findings for pass fixture");
  }

  if (expectedGate === "fail" && !fixture.findings?.some((finding) => finding.severity === "blocker")) {
    missing.push("blocker finding for fail fixture");
  }

  if (missing.length > 0) {
    console.error(`Phase 1 ${fixture.name ?? "fixture"} check failed:`);
    for (const item of missing) {
      console.error(`- missing ${item}`);
    }
    process.exit(1);
  }
}

function loadEnvFile(file) {
  const path = resolve(root, file);
  if (!existsSync(path)) {
    return;
  }

  const contents = readFileSync(path, "utf8");
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match || process.env[match[1]]) {
      continue;
    }

    process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}

async function verifyLiveQwen() {
  loadEnvFile(".env.local");
  loadEnvFile(".env");

  const apiKey = requiredEnv("QWEN_API_KEY");
  const baseUrl = requiredEnv("QWEN_BASE_URL").replace(/\/$/, "");
  const model = requiredEnv("QWEN_MODEL");
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content:
            "Return only valid JSON for a release assurance gate. Do not include markdown.",
        },
        {
          role: "user",
          content:
            "For fixture RAS-VN-0B6S0, return JSON with keys recommendation, findings, evidenceReferences. Use recommendation hold, one finding, and include evidence reference RAS-VN-0B6S0.",
        },
      ],
      response_format: { type: "json_object" },
      temperature: 0,
    }),
  });

  const requestId =
    response.headers.get("x-request-id") ??
    response.headers.get("x-dashscope-request-id") ??
    "not-returned";
  const body = await response.text();

  if (!response.ok) {
    throw new Error(`Qwen gateway returned ${response.status}; request id ${requestId}`);
  }

  const payload = JSON.parse(body);
  const content = payload.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("Qwen gateway response did not include message content");
  }

  const structured = JSON.parse(content);
  const requiredKeys = ["recommendation", "findings", "evidenceReferences"];
  for (const key of requiredKeys) {
    if (!(key in structured)) {
      throw new Error(`Qwen structured response missing ${key}`);
    }
  }

  const proof = {
    provider: "Qwen Model Studio",
    gateway: baseUrl,
    model,
    requestId,
    fixtureId: "RAS-VN-0B6S0",
    responseChecksum: createHash("sha256").update(content).digest("hex"),
    structuredKeys: Object.keys(structured).sort(),
    capturedAt: new Date().toISOString(),
  };

  mkdirSync(resolve(root, "docs/proof/phase1"), { recursive: true });
  writeFileSync(
    resolve(root, "docs/proof/phase1/qwen-live-result.json"),
    `${JSON.stringify(proof, null, 2)}\n`,
  );
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is required for live Qwen verification`);
  }

  return value;
}
