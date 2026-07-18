# Secret Rules

## Public Repository Baseline

- Commit `.env.example`; never commit `.env`, `.env.local`, provider keys, session cookies, private tokens, or cloud credentials.
- Keep real credentials in local environment files or the deployment provider secret store.
- Name every required credential in `.env.example` with an empty value and a short purpose comment.
- Rotate any credential that appears in git history, terminal recordings, screenshots, issue text, or pull request comments.
- Treat model prompts, evidence packs, and generated reports as publishable unless a future ticket explicitly marks them private.

## Required Credentials

| Name | Purpose | Required For |
| --- | --- | --- |
| `QWEN_API_KEY` | Qwen-compatible model calls | Live agent reasoning |
| `QWEN_MODEL` | Model selection | Live agent reasoning |
| `QWEN_BASE_URL` | Alibaba DashScope compatible endpoint | Live agent reasoning |
| `GITHUB_TOKEN` | Live issue and PR reads | GitHub integration |
| `GITHUB_REPOSITORY` | Target repo for GitHub context | GitHub integration |
| `ALIBABA_CLOUD_REGION` | Deployment region | Final proof |
| `ALIBABA_CLOUD_ACCESS_KEY_ID` | Alibaba Cloud deploy identity | Final proof |
| `ALIBABA_CLOUD_ACCESS_KEY_SECRET` | Alibaba Cloud deploy secret | Final proof |
| `ACR_IMAGE_REPOSITORY` | Untagged ACR repository URI | FC3 image build and push |
| `ACR_IMAGE_URI` | Immutable ACR image URI with commit SHA tag | FC3 deploy |
| `APP_COMMIT_SHA` | Deployed source commit SHA | Health endpoint and immutable image tag |
| `APP_ENV` | Runtime environment label | Health endpoint |
