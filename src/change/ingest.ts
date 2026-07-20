import type {
  ChangeSnapshot,
  IngestPullRequestChangeOptions,
  PullRequestMetadata,
  WorkspaceHandle,
} from "./contracts.js";
import { StalePullRequestTargetError } from "./errors.js";
import {
  assertAllowedRepository,
  GitHubPullRequestClient,
  parseGitHubPullRequestUrl,
} from "./github.js";
import { checkoutPullRequestCommit } from "./workspace.js";
import { stableDigest } from "../run/ids.js";

export interface PullRequestClient {
  resolve(target: ReturnType<typeof parseGitHubPullRequestUrl>): Promise<PullRequestMetadata>;
}

export interface WorkspaceCheckout {
  (
    target: ReturnType<typeof parseGitHubPullRequestUrl>,
    commitSha: string,
    workspaceRoot?: string,
  ): Promise<WorkspaceHandle>;
}

export interface IngestDependencies {
  client?: PullRequestClient;
  checkout?: WorkspaceCheckout;
}

export async function ingestGithubPullRequestChange(
  options: IngestPullRequestChangeOptions,
  dependencies: IngestDependencies = {},
): Promise<{ change: ChangeSnapshot; workspace: WorkspaceHandle }> {
  const target = parseGitHubPullRequestUrl(options.url);
  assertAllowedRepository(target, options.allowedRepositories);

  const client = dependencies.client ?? new GitHubPullRequestClient(options.githubToken);
  const metadata = await client.resolve(target);
  if (options.expectedHeadSha && metadata.headSha !== options.expectedHeadSha) {
    throw new StalePullRequestTargetError(options.expectedHeadSha, metadata.headSha);
  }

  const checkout = dependencies.checkout ?? checkoutPullRequestCommit;
  const workspace = await checkout(target, metadata.headSha, options.workspaceRoot);
  return {
    workspace,
    change: sanitizeChange(metadata, workspace.path),
  };
}

export async function withIngestedGithubPullRequestChange<T>(
  options: IngestPullRequestChangeOptions,
  runWithChange: (change: ChangeSnapshot, workspace: WorkspaceHandle) => Promise<T>,
  dependencies: IngestDependencies = {},
): Promise<T> {
  const { change, workspace } = await ingestGithubPullRequestChange(options, dependencies);
  try {
    return await runWithChange(change, workspace);
  } finally {
    await workspace.cleanup();
  }
}

export function sanitizeChange(metadata: PullRequestMetadata, workspacePath: string): ChangeSnapshot {
  const repository = `${metadata.target.owner}/${metadata.target.repo}`;
  return {
    id: `change_${stableDigest({
      repository,
      pullRequestNumber: metadata.target.number,
      headSha: metadata.headSha,
    }).slice(0, 20)}`,
    source: "github_pull_request",
    reference: metadata.target.url,
    repository,
    pullRequestNumber: metadata.target.number,
    title: metadata.title,
    baseRef: metadata.baseRef,
    baseSha: metadata.baseSha,
    headRef: metadata.headRef,
    headSha: metadata.headSha,
    changedFiles: metadata.changedFiles,
    diffContext: metadata.diffContext,
    diffDigest: metadata.diffDigest,
    diffBytes: metadata.diffBytes,
    workspacePath,
  };
}
