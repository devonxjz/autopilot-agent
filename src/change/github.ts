import type { ChangedFile, GitHubPullRequestTarget, PullRequestMetadata } from "./contracts.js";
import { StalePullRequestTargetError, UnsupportedPullRequestTargetError } from "./errors.js";
import { stableDigest } from "../run/ids.js";

interface GitHubPullResponse {
  html_url: string;
  title: string;
  state: "open" | "closed";
  merged: boolean;
  base: {
    ref: string;
    sha: string;
  };
  head: {
    ref: string;
    sha: string;
  };
}

interface GitHubFileResponse {
  filename: string;
  status: ChangedFile["status"];
  additions: number;
  deletions: number;
  changes: number;
  previous_filename?: string;
}

export function parseGitHubPullRequestUrl(url: string): GitHubPullRequestTarget {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UnsupportedPullRequestTargetError("Pull request URL must be a valid GitHub URL.");
  }

  if (parsed.protocol !== "https:" || parsed.hostname !== "github.com") {
    throw new UnsupportedPullRequestTargetError("Only https://github.com pull request URLs are supported.");
  }

  const [owner, repo, pullSegment, numberSegment, ...extra] = parsed.pathname.split("/").filter(Boolean);
  const number = Number(numberSegment);
  if (!owner || !repo || pullSegment !== "pull" || extra.length > 0 || !Number.isInteger(number)) {
    throw new UnsupportedPullRequestTargetError("GitHub URL must have the form https://github.com/{owner}/{repo}/pull/{number}.");
  }

  return {
    owner,
    repo,
    number,
    url: `https://github.com/${owner}/${repo}/pull/${number}`,
  };
}

export function assertAllowedRepository(
  target: GitHubPullRequestTarget,
  allowedRepositories: readonly string[],
): void {
  const repository = `${target.owner}/${target.repo}`.toLowerCase();
  const allowed = allowedRepositories.map((entry) => entry.toLowerCase());
  if (!allowed.includes(repository)) {
    throw new UnsupportedPullRequestTargetError(`Repository ${target.owner}/${target.repo} is outside the supported scope.`);
  }
}

export class GitHubPullRequestClient {
  constructor(private readonly token?: string) {}

  async resolve(target: GitHubPullRequestTarget): Promise<PullRequestMetadata> {
    const pull = await this.requestJson<GitHubPullResponse>(
      `https://api.github.com/repos/${target.owner}/${target.repo}/pulls/${target.number}`,
    );
    const files = await this.readFiles(target);
    const diff = await this.requestText(
      `https://api.github.com/repos/${target.owner}/${target.repo}/pulls/${target.number}`,
      "application/vnd.github.v3.diff",
    );
    const finalPull = await this.requestJson<GitHubPullResponse>(
      `https://api.github.com/repos/${target.owner}/${target.repo}/pulls/${target.number}`,
    );
    if (finalPull.head.sha !== pull.head.sha || finalPull.base.sha !== pull.base.sha) {
      throw new StalePullRequestTargetError(pull.head.sha, finalPull.head.sha);
    }

    return {
      target,
      title: pull.title,
      state: pull.state,
      merged: pull.merged,
      baseRef: pull.base.ref,
      baseSha: pull.base.sha,
      headRef: pull.head.ref,
      headSha: pull.head.sha,
      changedFiles: files,
      diffContext: sanitizeDiffContext(diff),
      diffDigest: stableDigest(diff),
      diffBytes: Buffer.byteLength(diff, "utf8"),
    };
  }

  private async readFiles(target: GitHubPullRequestTarget): Promise<ChangedFile[]> {
    const files: ChangedFile[] = [];
    let page = 1;
    while (true) {
      const batch = await this.requestJson<GitHubFileResponse[]>(
        `https://api.github.com/repos/${target.owner}/${target.repo}/pulls/${target.number}/files?per_page=100&page=${page}`,
      );
      files.push(
        ...batch.map((file) => ({
          filename: file.filename,
          status: file.status,
          additions: file.additions,
          deletions: file.deletions,
          changes: file.changes,
          previousFilename: file.previous_filename,
        })),
      );

      if (batch.length < 100) {
        return files;
      }
      page += 1;
    }
  }

  private async requestJson<T>(url: string): Promise<T> {
    const response = await fetch(url, {
      headers: this.headers("application/vnd.github+json"),
    });
    if (!response.ok) {
      throw new UnsupportedPullRequestTargetError(`GitHub API request failed with ${response.status}.`);
    }
    return (await response.json()) as T;
  }

  private async requestText(url: string, accept: string): Promise<string> {
    const response = await fetch(url, {
      headers: this.headers(accept),
    });
    if (!response.ok) {
      throw new UnsupportedPullRequestTargetError(`GitHub diff request failed with ${response.status}.`);
    }
    return response.text();
  }

  private headers(accept: string): HeadersInit {
    const headers: Record<string, string> = {
      accept,
      "user-agent": "autopilot-agent",
      "x-github-api-version": "2022-11-28",
    };
    if (this.token) {
      headers.authorization = `Bearer ${this.token}`;
    }
    return headers;
  }
}

export function sanitizeDiffContext(diff: string, maxLines = 200): string[] {
  const lines: string[] = [];
  let redacted = 0;
  for (const rawLine of diff.split(/\r?\n/)) {
    if (lines.length >= maxLines) {
      break;
    }

    if (!shouldKeepDiffLine(rawLine)) {
      continue;
    }

    const line = rawLine.slice(0, 240);
    if (looksSensitive(line)) {
      redacted += 1;
      continue;
    }
    lines.push(line);
  }

  if (redacted > 0 && lines.length < maxLines) {
    lines.push(`[redacted ${redacted} potentially sensitive diff lines]`);
  }
  return lines;
}

function shouldKeepDiffLine(line: string): boolean {
  return (
    line.startsWith("diff --git ") ||
    line.startsWith("+++ ") ||
    line.startsWith("--- ") ||
    line.startsWith("@@ ") ||
    line.startsWith("+") ||
    line.startsWith("-")
  );
}

function looksSensitive(line: string): boolean {
  return /(TOKEN|SECRET|PASSWORD|PRIVATE_KEY|ACCESS_KEY|AUTHORIZATION)\s*[=:]/i.test(line);
}
