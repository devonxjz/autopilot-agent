import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { GitHubPullRequestTarget, PullRequestMetadata, WorkspaceHandle } from "./contracts.js";
import { StalePullRequestTargetError, UnsupportedPullRequestTargetError } from "./errors.js";
import { parseGitHubPullRequestUrl, sanitizeDiffContext } from "./github.js";
import { ingestGithubPullRequestChange, withIngestedGithubPullRequestChange } from "./ingest.js";

const knownRegressionPr = "https://github.com/devonxjz/autopilot-agent/pull/36";
const githubToken = readGitHubToken();

test("ingests the known-regression PR and pins the GitHub head SHA", async () => {
  const workspaceRoot = await mkdtemp(join(tmpdir(), "autopilot-ingest-test-"));
  const metadata = await fetchPull(knownRegressionPr);
  const result = await ingestGithubPullRequestChange({
    url: knownRegressionPr,
    allowedRepositories: ["devonxjz/autopilot-agent"],
    expectedHeadSha: metadata.headSha,
    workspaceRoot,
    githubToken,
  });

  try {
    assert.equal(result.change.headSha, metadata.headSha);
    assert.equal(result.workspace.commitSha, metadata.headSha);
    assert.equal(result.change.repository, "devonxjz/autopilot-agent");
    assert.equal(result.change.pullRequestNumber, 36);
    assert.equal(result.change.changedFiles.length > 0, true);
    assert.equal(result.change.diffContext.length > 0, true);
    assert.equal(result.change.diffBytes > 0, true);
    if (githubToken) {
      assert.equal(JSON.stringify(result.change).includes(githubToken), false);
    }
    await stat(result.workspace.path);
  } finally {
    await result.workspace.cleanup();
    await assert.rejects(stat(result.workspace.path));
  }
});

test("rejects invalid and unsupported pull request inputs", async () => {
  assert.throws(() => parseGitHubPullRequestUrl("not-a-url"), UnsupportedPullRequestTargetError);

  await assert.rejects(
    ingestGithubPullRequestChange({
      url: "https://github.com/elsewhere/project/pull/1",
      allowedRepositories: ["devonxjz/autopilot-agent"],
    }),
    UnsupportedPullRequestTargetError,
  );
});

test("rejects stale PR inputs instead of checking out a changed commit", async () => {
  const target = parseGitHubPullRequestUrl(knownRegressionPr);
  const actualMetadata = fakeMetadata(target, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
  let checkoutCalled = false;

  await assert.rejects(
    ingestGithubPullRequestChange(
      {
        url: knownRegressionPr,
        allowedRepositories: ["devonxjz/autopilot-agent"],
        expectedHeadSha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      },
      {
        client: {
          resolve: async () => actualMetadata,
        },
        checkout: async () => {
          checkoutCalled = true;
          return fakeWorkspace();
        },
      },
    ),
    StalePullRequestTargetError,
  );
  assert.equal(checkoutCalled, false);
});

test("deletes a temporary workspace after downstream failure", async () => {
  const target = parseGitHubPullRequestUrl(knownRegressionPr);
  const workspace = fakeWorkspace();
  await assert.rejects(
    withIngestedGithubPullRequestChange(
      {
        url: knownRegressionPr,
        allowedRepositories: ["devonxjz/autopilot-agent"],
        expectedHeadSha: workspace.commitSha,
      },
      async () => {
        throw new Error("downstream run failed");
      },
      {
        client: {
          resolve: async () => fakeMetadata(target, workspace.commitSha),
        },
        checkout: async () => workspace,
      },
    ),
    /downstream run failed/,
  );

  assert.equal(workspace.cleaned, true);
});

test("deletes a temporary workspace after downstream success", async () => {
  const target = parseGitHubPullRequestUrl(knownRegressionPr);
  const workspace = fakeWorkspace();
  const result = await withIngestedGithubPullRequestChange(
    {
      url: knownRegressionPr,
      allowedRepositories: ["devonxjz/autopilot-agent"],
      expectedHeadSha: workspace.commitSha,
    },
    async (change) => change.headSha,
    {
      client: {
        resolve: async () => fakeMetadata(target, workspace.commitSha),
      },
      checkout: async () => workspace,
    },
  );

  assert.equal(result, workspace.commitSha);
  assert.equal(workspace.cleaned, true);
});

test("keeps bounded sanitized diff context for planning", () => {
  const context = sanitizeDiffContext(`diff --git a/.env b/.env
@@ -1 +1 @@
-GITHUB_TOKEN=old
+GITHUB_TOKEN=new
diff --git a/app/page.tsx b/app/page.tsx
@@ -1 +1 @@
-return false
+return true`);

  assert.deepEqual(context, [
    "diff --git a/.env b/.env",
    "@@ -1 +1 @@",
    "diff --git a/app/page.tsx b/app/page.tsx",
    "@@ -1 +1 @@",
    "-return false",
    "+return true",
    "[redacted 2 potentially sensitive diff lines]",
  ]);
});

async function fetchPull(url: string): Promise<{ headSha: string }> {
  const target = parseGitHubPullRequestUrl(url);
  const response = await fetch(
    `https://api.github.com/repos/${target.owner}/${target.repo}/pulls/${target.number}`,
    {
      headers: {
        accept: "application/vnd.github+json",
        ...(githubToken ? { authorization: `Bearer ${githubToken}` } : {}),
      },
    },
  );
  if (!response.ok) {
    assert.fail(`GitHub API returned ${response.status}: ${await response.text()}`);
  }
  const body = (await response.json()) as { head: { sha: string } };
  return { headSha: body.head.sha };
}

function fakeMetadata(target: GitHubPullRequestTarget, headSha: string): PullRequestMetadata {
  return {
    target,
    title: "Fixture PR",
    state: "closed",
    merged: true,
    baseRef: "dev",
    baseSha: "1111111111111111111111111111111111111111",
    headRef: "fixture",
    headSha,
    changedFiles: [
      {
        filename: "app/page.tsx",
        status: "modified",
        additions: 1,
        deletions: 1,
        changes: 2,
      },
    ],
    diffContext: ["diff --git a/app/page.tsx b/app/page.tsx", "@@ -1 +1 @@", "-old", "+new"],
    diffDigest: "sha256:test",
    diffBytes: 128,
  };
}

function fakeWorkspace(): WorkspaceHandle & { cleaned: boolean } {
  return {
    path: "/tmp/fake-workspace",
    commitSha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    cleaned: false,
    async cleanup() {
      this.cleaned = true;
    },
  };
}

function readGitHubToken(): string | undefined {
  const envToken = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  if (envToken) {
    return envToken;
  }

  try {
    return execFileSync("gh", ["auth", "token"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}
