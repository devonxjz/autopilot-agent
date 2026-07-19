import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import type { Finding, RunCheckpoint } from "./contracts.js";
import type { PlaywrightEvidenceStatus } from "./playwright-evidence.js";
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
} from "./remediation-proposal.js";
import type { QwenRemediationGateway } from "./remediation-proposal.js";
import { withChecksum } from "./state-machine.js";

const execFileAsync = promisify(execFile);

test("asks a Qwen patch provider for a structured remediation patch", async () => {
  const finding = makeFinding();
  const request = buildRemediationPatchRequest({
    repository: "devonxjz/autopilot-agent",
    baseCommit: "a".repeat(40),
    finding,
    evidence: [
      {
        id: "ev_before",
        taskId: "task_before",
        kind: "test_log",
        uri: "oss://before",
        checksum: "a".repeat(64),
        createdAt: "2026-07-19T11:00:00.000Z",
      },
    ],
  });
  const patch = await requestStructuredRemediationPatch({
    async requestPatch(input) {
      assert.equal(input.finding.id, finding.id);
      assert.equal(input.evidence[0]?.id, "ev_before");
      assert.deepEqual(input.allowedPaths, ["app/", "src/", "tests/"]);
      return {
        baseCommit: input.baseCommit,
        summary: "Preserve coupon-adjusted total during checkout.",
        unifiedDiff: makeMinimalPatch(input.baseCommit),
        expectedExternalAction: makeAction(),
      };
    },
  }, request);

  assert.equal(patch.baseCommit, request.baseCommit);
  assert.match(patch.summary, /coupon-adjusted/);
});

test("Qwen provider asks for structured JSON patch without shell or workflow authority", async () => {
  const provider = new QwenRemediationPatchProvider({
    async completeJson<TValue>(request: Parameters<QwenRemediationGateway["completeJson"]>[0]) {
      assert.match(request.messages[0].content, /Do not include shell commands/);
      assert.match(request.messages[1].content, /allowedPaths/);
      assert.equal(request.temperature, 0);
      const value = {
        baseCommit: "a".repeat(40),
        summary: "Preserve checkout total.",
        unifiedDiff: makeMinimalPatch("a".repeat(40)),
        expectedExternalAction: makeAction(),
      };
      return {
        value: value as TValue,
      };
    },
  });
  const patch = await provider.requestPatch(
    buildRemediationPatchRequest({
      repository: "devonxjz/autopilot-agent",
      baseCommit: "a".repeat(40),
      finding: makeFinding(),
      allowedPaths: ["app/"],
    }),
  );

  assert.equal(patch.expectedExternalAction.type, "draft_pull_request");
});

test("validates patch format, size, paths, binary payloads, and base commit", () => {
  const baseCommit = "b".repeat(40);
  const valid = {
    baseCommit,
    summary: "Fix checkout total.",
    unifiedDiff: makeMinimalPatch(baseCommit),
    expectedExternalAction: makeAction(),
  };

  const validated = validateRemediationPatch(valid, { expectedBaseCommit: baseCommit });
  assert.equal(validated.files[0]?.path, "app/page.tsx");
  assert.equal(validated.diffChecksum.length, 64);

  assert.throws(
    () => validateRemediationPatch({ ...valid, baseCommit: "c".repeat(40) }, { expectedBaseCommit: baseCommit }),
    /does not match/,
  );
  assert.throws(
    () =>
      validateRemediationPatch(
        { ...valid, unifiedDiff: valid.unifiedDiff.replaceAll("app/page.tsx", "../escape") },
        { expectedBaseCommit: baseCommit },
      ),
    /Unsafe remediation patch path/,
  );
  assert.throws(
    () =>
      validateRemediationPatch(
        { ...valid, unifiedDiff: valid.unifiedDiff.replaceAll("app/page.tsx", ".github/workflows/ci.yml") },
        { expectedBaseCommit: baseCommit },
      ),
    /Disallowed remediation patch path/,
  );
  assert.throws(
    () =>
      validateRemediationPatch(
        { ...valid, unifiedDiff: valid.unifiedDiff.replaceAll("app/page.tsx", "package.json") },
        { expectedBaseCommit: baseCommit },
      ),
    /Disallowed remediation patch path/,
  );
  assert.throws(
    () =>
      validateRemediationPatch(
        { ...valid, unifiedDiff: `${valid.unifiedDiff}\nGIT binary patch\nliteral 4\nabcd\n` },
        { expectedBaseCommit: baseCommit },
      ),
    /Binary remediation patches/,
  );
  assert.throws(
    () =>
      validateRemediationPatch(
        { ...valid, unifiedDiff: valid.unifiedDiff.replace("--- a/app/page.tsx", "--- a/app/other.tsx") },
        { expectedBaseCommit: baseCommit },
      ),
    /Malformed remediation patch header/,
  );
  assert.throws(
    () =>
      validateRemediationPatch(
        { ...valid, unifiedDiff: valid.unifiedDiff.replace("+    setConfirmationTotal(total);", "+import { execFile } from 'node:child_process';") },
        { expectedBaseCommit: baseCommit },
      ),
    /shell or publication commands/,
  );
  assert.throws(
    () =>
      validateRemediationPatch(valid, {
        expectedBaseCommit: baseCommit,
        maxPatchBytes: 8,
      }),
    /Patch size/,
  );
});

test("applies a validated patch only in a fresh workspace pinned to the failing commit", async () => {
  const source = await mkdtemp(join(tmpdir(), "autopilot-source-"));
  let workspace;
  try {
    await git(["init"], source);
    await git(["config", "user.email", "test@example.com"], source);
    await git(["config", "user.name", "Test User"], source);
    await mkdir(join(source, "app"));
    await writeFile(join(source, "app", "page.tsx"), "setConfirmationTotal(subtotal);\n", "utf8");
    await git(["add", "app/page.tsx"], source);
    await git(["commit", "-m", "failing checkout"], source);
    const commitSha = (await git(["rev-parse", "HEAD"], source)).trim();
    await writeFile(join(source, "app", "page.tsx"), "setConfirmationTotal(total);\n", "utf8");
    const diff = await git(["diff", "--", "app/page.tsx"], source);
    const patch = validateRemediationPatch(
      {
        baseCommit: commitSha,
        summary: "Preserve checkout total.",
        unifiedDiff: diff,
        expectedExternalAction: makeAction(),
      },
      { expectedBaseCommit: commitSha },
    );

    workspace = await checkoutPrivateRemediationWorkspace({
      repositoryUrl: source,
      commitSha,
    });
    await applyValidatedRemediationPatch(workspace, patch);

    assert.equal(await readFile(join(workspace.path, "app", "page.tsx"), "utf8"), "setConfirmationTotal(total);\n");
    assert.equal(await readFile(join(source, "app", "page.tsx"), "utf8"), "setConfirmationTotal(total);\n");
  } finally {
    await workspace?.cleanup();
    await rm(source, { recursive: true, force: true });
  }
});

test("builds and persists a verified private Remediation Proposal without remote write", () => {
  const checkpoint = makeCheckpoint();
  const finding = makeFinding();
  const patch = validateRemediationPatch(
    {
      baseCommit: "d".repeat(40),
      summary: "Preserve checkout total.",
      unifiedDiff: makeMinimalPatch("d".repeat(40)),
      expectedExternalAction: makeAction(),
    },
    { expectedBaseCommit: "d".repeat(40) },
  );
  const proposal = buildRemediationProposal({
    checkpoint,
    finding,
    patch,
    workspace: {
      path: "/tmp/private-workspace",
      commitSha: patch.baseCommit,
      cleanup: async () => {},
    },
    before: makePlaywrightResult("assertion_failure", ["ev_before"]),
    after: makePlaywrightResult("passed", ["ev_after"]),
    remoteBranchExistsBeforeApproval: false,
    remoteBranchChecked: patch.expectedExternalAction.branchName,
    now: "2026-07-19T12:00:00.000Z",
  });
  const persisted = applyRemediationProposalCheckpoint(checkpoint, proposal);

  assert.equal(proposal.status, "VERIFIED");
  assert.deepEqual(proposal.beforeEvidenceIds, ["ev_before"]);
  assert.deepEqual(proposal.afterEvidenceIds, ["ev_after"]);
  assert.equal(proposal.provenance.noRemoteBranchBeforeApproval, true);
  assert.equal("workspacePath" in proposal.provenance, false);
  assert.equal(proposal.provenance.workspaceId.length, 20);
  assert.equal(persisted.run.remediationProposal?.id, proposal.id);
  assert.notEqual(persisted.checksum, checkpoint.checksum);
});

test("refuses to persist branch preflight for a different expected branch", () => {
  const checkpoint = makeCheckpoint();
  const finding = makeFinding();
  const patch = validateRemediationPatch(
    {
      baseCommit: "d".repeat(40),
      summary: "Preserve checkout total.",
      unifiedDiff: makeMinimalPatch("d".repeat(40)),
      expectedExternalAction: makeAction(),
    },
    { expectedBaseCommit: "d".repeat(40) },
  );

  assert.throws(
    () =>
      buildRemediationProposal({
        checkpoint,
        finding,
        patch,
        workspace: {
          path: "/tmp/private-workspace",
          commitSha: patch.baseCommit,
          cleanup: async () => {},
        },
        before: makePlaywrightResult("assertion_failure", ["ev_before"]),
        after: makePlaywrightResult("passed", ["ev_after"]),
        remoteBranchExistsBeforeApproval: false,
        remoteBranchChecked: "other/branch",
      }),
    /Remote branch preflight checked/,
  );
});

test("checks remote branch existence before approval", async () => {
  const remote = await mkdtemp(join(tmpdir(), "autopilot-remote-"));
  const source = await mkdtemp(join(tmpdir(), "autopilot-source-"));
  try {
    await git(["init", "--bare"], remote);
    await git(["init"], source);
    await git(["config", "user.email", "test@example.com"], source);
    await git(["config", "user.name", "Test User"], source);
    await writeFile(join(source, "README.md"), "fixture\n", "utf8");
    await git(["add", "README.md"], source);
    await git(["commit", "-m", "initial"], source);
    await git(["branch", "-M", "dev"], source);
    await git(["remote", "add", "origin", remote], source);
    await git(["push", "origin", "dev"], source);

    assert.equal(await remoteBranchExists({ repositoryUrl: remote, branchName: "proposal/issue-24" }), false);
    await git(["checkout", "-b", "proposal/issue-24"], source);
    await git(["push", "origin", "proposal/issue-24"], source);
    assert.equal(await remoteBranchExists({ repositoryUrl: remote, branchName: "proposal/issue-24" }), true);
  } finally {
    await rm(source, { recursive: true, force: true });
    await rm(remote, { recursive: true, force: true });
  }
});

function makeMinimalPatch(baseCommit: string) {
  void baseCommit;
  return [
    "diff --git a/app/page.tsx b/app/page.tsx",
    "index 1111111..2222222 100644",
    "--- a/app/page.tsx",
    "+++ b/app/page.tsx",
    "@@ -1 +1 @@",
    "-    setConfirmationTotal(subtotal);",
    "+    setConfirmationTotal(total);",
    "",
  ].join("\n");
}

function makeAction() {
  return {
    type: "draft_pull_request" as const,
    repository: "devonxjz/autopilot-agent",
    baseBranch: "dev",
    branchName: "remediation/issue-24-demo",
    title: "Fix Reference Shop checkout coupon total",
  };
}

function makeFinding(): Finding {
  return {
    id: "finding_issue24",
    severity: "blocking",
    title: "Checkout confirmation loses coupon discount.",
    scope: "criterion:checkout-total",
    rationale: "The order confirmation shows subtotal instead of coupon-adjusted total.",
    evidenceIds: ["ev_before"],
    evidenceLinks: [{ evidenceId: "ev_before", uri: "oss://before" }],
  };
}

function makeCheckpoint(): RunCheckpoint {
  return withChecksum({
    schemaVersion: 1,
    version: 2,
    run: {
      id: "run_issue24",
      state: "VERIFYING",
      objective: {
        id: "issue-24",
        summary: "Generate and verify a Remediation Proposal privately",
        repository: "devonxjz/autopilot-agent",
        issueNumber: 24,
      },
      tasks: [],
      invocations: [],
      evidence: [],
      findings: [makeFinding()],
      createdAt: "2026-07-19T11:00:00.000Z",
      updatedAt: "2026-07-19T11:00:00.000Z",
    },
    events: [],
    checksum: "",
  });
}

function makePlaywrightResult(status: PlaywrightEvidenceStatus, evidenceIds: string[]) {
  return {
    status,
    exitCode: status === "passed" ? 0 : 1,
    signal: null,
    timedOut: false,
    startedAt: "2026-07-19T11:00:00.000Z",
    completedAt: "2026-07-19T11:01:00.000Z",
    invocation: {
      id: `inv_${status}`,
      tool: "playwright.test",
      inputDigest: "digest",
      status: status === "passed" ? "SUCCEEDED" : "FAILED",
      startedAt: "2026-07-19T11:00:00.000Z",
      completedAt: "2026-07-19T11:01:00.000Z",
    },
    task: {
      id: `task_${status}`,
      title: "Run checkout regression",
      status: status === "passed" ? "PASSED" : "FAILED",
      dependsOn: [],
      criteriaIds: ["criterion-3"],
      allowedTools: ["playwright.test"],
      expectedEvidence: [{ kind: "test_log", description: "Playwright output" }],
      timeoutMs: 45_000,
      retryClass: "flaky-ui",
      riskTier: "medium",
      evidenceIds,
      ...(status === "passed" ? {} : { failureClass: status }),
    },
    evidence: evidenceIds.map((id) => ({
      id,
      kind: "test_log",
      uri: `oss://${id}`,
      checksum: "a".repeat(64),
      createdAt: "2026-07-19T11:01:00.000Z",
    })),
    provenance: [],
    outputDir: "/tmp/output",
  } as never;
}

async function git(args: string[], cwd: string) {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 10_000_000,
  });
  return stdout;
}
