export type PullRequestUrl = `https://github.com/${string}/${string}/pull/${number}`;

export interface GitHubPullRequestTarget {
  owner: string;
  repo: string;
  number: number;
  url: PullRequestUrl;
}

export interface ChangedFile {
  filename: string;
  status: "added" | "removed" | "modified" | "renamed" | "copied" | "changed" | "unchanged";
  additions: number;
  deletions: number;
  changes: number;
  previousFilename?: string;
}

export interface PullRequestMetadata {
  target: GitHubPullRequestTarget;
  title: string;
  state: "open" | "closed";
  merged: boolean;
  baseRef: string;
  baseSha: string;
  headRef: string;
  headSha: string;
  changedFiles: ChangedFile[];
  diffContext: string[];
  diffDigest: string;
  diffBytes: number;
}

export interface ChangeSnapshot {
  id: string;
  source: "github_pull_request";
  reference: PullRequestUrl;
  repository: string;
  pullRequestNumber: number;
  title: string;
  baseRef: string;
  baseSha: string;
  headRef: string;
  headSha: string;
  changedFiles: ChangedFile[];
  diffContext: string[];
  diffDigest: string;
  diffBytes: number;
  workspacePath: string;
}

export interface WorkspaceHandle {
  path: string;
  commitSha: string;
  cleanup(): Promise<void>;
}

export interface IngestPullRequestChangeOptions {
  url: string;
  allowedRepositories: readonly string[];
  expectedHeadSha?: string;
  workspaceRoot?: string;
  githubToken?: string;
}
