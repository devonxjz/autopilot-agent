import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();

const checks = [
  {
    file: "docs/demo-contract.md",
    needles: [
      "Judge-visible Scenario",
      "Reference Shop",
      "RAS-VN-0B6S0",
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
    needles: ["Alibaba and Qwen Alignment", "Submission Artifact Ownership", "#11"],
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
