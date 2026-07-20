import { execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

import { FileCheckpointStore } from "../dist-issue24/run/checkpoint-store.js";
import { checksumSha256 } from "../dist-issue24/run/evidence-keys.js";
import { executePlaywrightEvidence } from "../dist-issue24/run/playwright-evidence.js";
import {
  applyRemediationProposalCheckpoint,
  applyValidatedRemediationPatch,
  buildRemediationPatchRequest,
  buildRemediationProposal,
  checkoutPrivateRemediationWorkspace,
  QwenRemediationPatchProvider,
  remoteBranchExists,
  requestStructuredRemediationPatch,
  validateRemediationPatch,
} from "../dist-issue24/run/remediation-proposal.js";
import { withChecksum } from "../dist-issue24/run/state-machine.js";

const root = process.cwd();
const outputRoot = resolve(root, "data", "issue24-local-oss");
await rm(outputRoot, { recursive: true, force: true });
await mkdir(outputRoot, { recursive: true });

const repository = "devonxjz/autopilot-agent";
const repositoryUrl = "https://github.com/devonxjz/autopilot-agent.git";
const failingCommit = execFileSync("git", ["ls-remote", repositoryUrl, "refs/pull/36/head"], {
  cwd: root,
  encoding: "utf8",
}).trim().split(/\s+/)[0];
if (!/^[0-9a-f]{40}$/i.test(failingCommit)) {
  throw new Error(`Unable to resolve known-regression PR #36 head: ${failingCommit}`);
}

const expectedBranch = "remediation/issue-24-private-demo";
const branchAlreadyExists = await remoteBranchExists({
  repositoryUrl,
  branchName: expectedBranch,
});
if (branchAlreadyExists) {
  throw new Error(`Remote branch ${expectedBranch} already exists before approval.`);
}

const finding = {
  id: "finding_issue24_checkout_regression",
  severity: "blocking",
  title: "Checkout confirmation loses the SAVE10 coupon discount.",
  scope: "criterion:checkout-total task:checkout-regression",
  rationale: "The known regression shows the checkout confirmation total as subtotal instead of the coupon-adjusted total.",
  evidenceIds: ["ev_issue24_before"],
  evidenceLinks: [{ evidenceId: "ev_issue24_before", uri: "oss://issue24/before" }],
};
const checkpoint = withChecksum({
  schemaVersion: 1,
  version: 1,
  run: {
    id: "run_issue24_private_remediation",
    state: "VERIFYING",
    objective: {
      id: "issue-24",
      summary: "Generate and verify a Remediation Proposal privately",
      repository,
      issueNumber: 24,
    },
    change: {
      id: "change_pr_36",
      title: "Known checkout regression",
      source: "github_pull_request",
      reference: "https://github.com/devonxjz/autopilot-agent/pull/36",
      headSha: failingCommit,
    },
    tasks: [],
    invocations: [],
    evidence: [],
    findings: [finding],
    createdAt: "2026-07-19T12:00:00.000Z",
    updatedAt: "2026-07-19T12:00:00.000Z",
  },
  events: [],
  checksum: "",
});

const patchRequest = buildRemediationPatchRequest({
  repository,
  baseCommit: failingCommit,
  finding,
  allowedPaths: ["app/"],
});
const structuredPatch = await requestStructuredRemediationPatch(
  new QwenRemediationPatchProvider({
    async completeJson(request) {
      const userContent = JSON.parse(request.messages[1].content);
      if (userContent.baseCommit !== failingCommit || !userContent.allowedPaths.includes("app/")) {
        throw new Error("Qwen remediation request omitted required commit or allowlist context.");
      }
      return {
        value: {
          baseCommit: userContent.baseCommit,
          summary: "Preserve the coupon-adjusted total when confirming checkout.",
          unifiedDiff: [
            "diff --git a/app/page.tsx b/app/page.tsx",
            "index ef78870..9a592a4 100644",
            "--- a/app/page.tsx",
            "+++ b/app/page.tsx",
            "@@ -40,7 +40,7 @@ export default function Home() {",
            "   }",
            " ",
            "   function checkout() {",
            "-    setConfirmationTotal(subtotal);",
            "+    setConfirmationTotal(total);",
            "   }",
            " ",
            "   return (",
            "",
          ].join("\n"),
          expectedExternalAction: {
            type: "draft_pull_request",
            repository,
            baseBranch: "dev",
            branchName: expectedBranch,
            title: "Fix Reference Shop checkout coupon total",
          },
        },
      };
    },
  }),
  patchRequest,
);

for (const rejectedPatch of [
  structuredPatch.unifiedDiff.replaceAll("app/page.tsx", "../escape"),
  `${structuredPatch.unifiedDiff}\nGIT binary patch\nliteral 4\nabcd\n`,
  structuredPatch.unifiedDiff.replaceAll("app/page.tsx", ".github/workflows/ci.yml"),
]) {
  let rejected = false;
  try {
    validateRemediationPatch(
      { ...structuredPatch, unifiedDiff: rejectedPatch },
      { expectedBaseCommit: failingCommit, allowedPaths: ["app/"] },
    );
  } catch {
    rejected = true;
  }
  if (!rejected) {
    throw new Error("Unsafe remediation patch was not rejected.");
  }
}

const patch = validateRemediationPatch(structuredPatch, {
  expectedBaseCommit: failingCommit,
  allowedPaths: ["app/"],
});
const workspace = await checkoutPrivateRemediationWorkspace({
  repositoryUrl,
  commitSha: failingCommit,
});

try {
  execFileSync("pnpm", ["install", "--frozen-lockfile"], {
    cwd: workspace.path,
    stdio: "inherit",
  });
  const uploader = createLocalOssEvidenceStore(outputRoot);
  const before = await executePlaywrightEvidence({
    runId: checkpoint.run.id,
    task: makeTask("task_issue24_before"),
    workspaceDir: workspace.path,
    uploader,
    outputDir: resolve(root, "test-results", "issue24-before"),
    timeoutMs: 90_000,
    maxOutputBytes: 96_000,
    serverPort: 3024,
  });
  await applyValidatedRemediationPatch(workspace, patch);
  const after = await executePlaywrightEvidence({
    runId: checkpoint.run.id,
    task: makeTask("task_issue24_after"),
    workspaceDir: workspace.path,
    uploader,
    outputDir: resolve(root, "test-results", "issue24-after"),
    timeoutMs: 90_000,
    maxOutputBytes: 96_000,
    serverPort: 3025,
  });
  const proposal = buildRemediationProposal({
    checkpoint,
    finding,
    patch,
    workspace,
    before,
    after,
    remoteBranchExistsBeforeApproval: branchAlreadyExists,
    remoteBranchChecked: expectedBranch,
    now: "2026-07-19T12:30:00.000Z",
  });
  const withProposal = applyRemediationProposalCheckpoint(checkpoint, proposal);
  const store = new FileCheckpointStore(outputRoot, "oss");
  await store.write({ checkpoint: withProposal });

  assertState(before.status === "assertion_failure", `Before status was ${before.status}`);
  assertState(after.status === "passed", `After status was ${after.status}`);
  assertState(proposal.status === "VERIFIED", `Proposal status was ${proposal.status}`);
  assertState(proposal.provenance.noRemoteBranchBeforeApproval, "Remote branch preflight was not recorded.");
  assertState(proposal.beforeEvidenceIds.length > 0, "Before evidence was not retained.");
  assertState(proposal.afterEvidenceIds.length > 0, "After evidence was not retained.");

  const proposalPath = join(outputRoot, "remediation-proposal-summary.json");
  await writeFile(
    proposalPath,
    `${JSON.stringify({
      id: proposal.id,
      status: proposal.status,
      diffChecksum: proposal.diffChecksum,
      beforeStatus: proposal.verificationResult.beforeStatus,
      afterStatus: proposal.verificationResult.afterStatus,
      expectedExternalAction: proposal.expectedExternalAction,
      noRemoteBranchBeforeApproval: proposal.provenance.noRemoteBranchBeforeApproval,
    }, null, 2)}\n`,
    "utf8",
  );

  console.log("Issue 24 private remediation verification complete.");
  console.log(`Known regression commit: ${failingCommit}`);
  console.log(`Before status: ${before.status}`);
  console.log(`After status: ${after.status}`);
  console.log(`Proposal status: ${proposal.status}`);
  console.log("Patch provider: Qwen structured adapter with deterministic test gateway");
  console.log(`Diff checksum: ${proposal.diffChecksum}`);
  console.log(`Remote branch exists before approval: ${branchAlreadyExists}`);
  console.log(`Proposal summary: ${proposalPath}`);
} finally {
  await workspace.cleanup();
}

function makeTask(id) {
  return {
    id,
    title: "Run checkout regression",
    status: "PENDING",
    dependsOn: [],
    criteriaIds: ["criterion-issue24"],
    allowedTools: ["playwright.test"],
    expectedEvidence: [
      { kind: "test_log", description: "Playwright checkout regression output." },
      { kind: "screenshot", description: "Playwright screenshot evidence." },
      { kind: "artifact", description: "Trace and provenance artifacts." },
    ],
    timeoutMs: 90_000,
    retryClass: "flaky-ui",
    riskTier: "medium",
  };
}

function createLocalOssEvidenceStore(rootDir) {
  return {
    async putObject(object) {
      const body = typeof object.body === "string" ? Buffer.from(object.body) : object.body;
      const path = join(rootDir, object.key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, body);
      return {
        key: object.key,
        checksumSha256: checksumSha256(body),
        contentType: object.contentType,
        etag: null,
      };
    },
  };
}

function assertState(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
