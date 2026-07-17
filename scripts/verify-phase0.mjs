import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();

const checks = [
  {
    file: "docs/demo-contract.md",
    needles: [
      "Judge-visible Scenario",
      "Fixture Input",
      "Reference Shop",
      "RAS-VN-0B6S0",
      "Pass and Fail Definitions",
      "MVP Acceptance Checklist",
      "Mock and Real Boundaries",
    ],
  },
  {
    file: "docs/secret-rules.md",
    needles: ["Secret Rules", "QWEN_API_KEY", "GITHUB_TOKEN", "ALIBABA_CLOUD_ACCESS_KEY_SECRET"],
  },
  {
    file: "docs/architecture-proof-checklist.md",
    needles: [
      "Alibaba and Qwen Alignment",
      "Submission Artifact Ownership",
      "Screenshot Names and Redactions",
      "Submission Checklist",
      "372ed6a500f754f465413fe763ecb9c036ffcb68",
      "d2ade641a756eb3448f6765b8432dff48b4849db",
      "#11",
    ],
  },
  {
    file: "docs/architecture.mmd",
    needles: [
      "flowchart LR",
      "Judge Browser",
      "Next.js App",
      "Alibaba FC3 Backend",
      "Qwen Model Studio",
      "Alibaba OSS Evidence Store",
      "Alibaba SLS Logs",
      "Alibaba ACR Image",
    ],
  },
  {
    file: ".env.example",
    needles: ["QWEN_API_KEY=", "GITHUB_TOKEN=", "ALIBABA_CLOUD_ACCESS_KEY_SECRET="],
  },
  {
    file: "README.md",
    needles: ["Quickstart", "Phase 0"],
  },
  {
    file: "LICENSE",
    needles: ["MIT License"],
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
  console.error("Phase 0 verification failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Phase 0 baseline verified.");
