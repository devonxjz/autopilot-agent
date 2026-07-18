# Alibaba FC3 Deployment

This service deploys as a Next.js standalone custom container on Alibaba Cloud
Function Compute 3.0 in Singapore (`ap-southeast-1`).

## Prerequisites

- Docker with `linux/amd64` build support.
- Serverless Devs `s` CLI authenticated with an Alibaba Cloud account.
- An Alibaba Cloud Container Registry repository in `ap-southeast-1`.
- No real credentials committed to git. Keep deploy credentials in the local
  Serverless Devs profile or CI secret store.

The FC3 custom container must use an ACR image from the same region and account
as the function. Alibaba's Function Compute documentation also recommends
building ARM-hosted images with `--platform linux/amd64`.

## Build And Push

Set the image repository without a tag:

```bash
export ACR_IMAGE_REPOSITORY='registry.ap-southeast-1.aliyuncs.com/<namespace>/autopilot-agent'
export APP_COMMIT_SHA="$(git rev-parse HEAD)"
pnpm deploy:image:build
pnpm deploy:fc3
```

The scripts produce and deploy the immutable image tag
`$ACR_IMAGE_REPOSITORY:$APP_COMMIT_SHA`.

## Runtime Configuration

`s.yaml` configures bounded FC3 resources:

- Region: `ap-southeast-1`
- CPU: `0.5`
- Memory: `1024` MB
- Disk: `512` MB
- Timeout: `30` seconds
- Port: `3000`

Secret values such as `QWEN_API_KEY`, `GITHUB_TOKEN`, and Alibaba access keys
must be configured in the deployment provider or Serverless Devs profile, not in
`s.yaml` or image layers.

## Verification

After deploy, invoke the public HTTP trigger health endpoint:

```bash
curl "$FC3_PUBLIC_URL/api/health"
```

Expected response shape:

```json
{
  "service": "autopilot-agent",
  "version": "0.1.0",
  "commit": "<git-sha>",
  "environment": "production",
  "region": "ap-southeast-1"
}
```

The `commit` value must match the commit used for the image tag.

## Rollback

Redeploy the previous known-good immutable image tag:

```bash
export ACR_IMAGE_URI='registry.ap-southeast-1.aliyuncs.com/<namespace>/autopilot-agent:<previous-good-sha>'
export APP_COMMIT_SHA='<previous-good-sha>'
s deploy --use-local -y
```

Verify `/api/health` again and confirm the returned commit matches
`<previous-good-sha>`.
