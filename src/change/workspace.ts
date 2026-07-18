import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";

import type { GitHubPullRequestTarget, WorkspaceHandle } from "./contracts.js";
import { WorkspaceCheckoutError } from "./errors.js";

export async function checkoutPullRequestCommit(
  target: GitHubPullRequestTarget,
  commitSha: string,
  workspaceRoot = tmpdir(),
): Promise<WorkspaceHandle> {
  const path = await mkdtemp(join(workspaceRoot, `autopilot-pr-${target.number}-`));
  const repositoryUrl = `https://github.com/${target.owner}/${target.repo}.git`;

  try {
    await git(["init"], path);
    await git(["remote", "add", "origin", repositoryUrl], path);
    await git(["fetch", "--depth=1", "origin", commitSha], path);
    await git(["checkout", "--detach", commitSha], path);
    const checkedOutSha = (await git(["rev-parse", "HEAD"], path)).trim();
    if (checkedOutSha !== commitSha) {
      throw new WorkspaceCheckoutError(`Checked out ${checkedOutSha} instead of ${commitSha}.`);
    }
    return {
      path,
      commitSha,
      cleanup: () => rm(path, { recursive: true, force: true }),
    };
  } catch (error) {
    await rm(path, { recursive: true, force: true });
    throw error;
  }
}

function git(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout);
        return;
      }
      reject(new WorkspaceCheckoutError(`git ${args.join(" ")} failed: ${stderr.trim()}`));
    });
  });
}
