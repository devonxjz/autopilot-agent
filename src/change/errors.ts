export class UnsupportedPullRequestTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedPullRequestTargetError";
  }
}

export class StalePullRequestTargetError extends Error {
  constructor(expectedSha: string, actualSha: string) {
    super(`Pull request head changed: expected ${expectedSha}, found ${actualSha}`);
    this.name = "StalePullRequestTargetError";
  }
}

export class WorkspaceCheckoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceCheckoutError";
  }
}
