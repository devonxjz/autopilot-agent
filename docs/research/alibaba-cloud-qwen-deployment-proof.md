# Alibaba Cloud, Qwen, and deployment-proof path

Research date: 2026-07-17

## Question

Which minimal Alibaba Cloud service set and Qwen integration can support the
three-day Release Assurance vertical slice, and what repository and runtime
evidence will prove that the backend is actually deployed on Alibaba Cloud?

## Decision

Deploy one Next.js application as an Alibaba Cloud Function Compute 3.0 **Web
Function** using a **custom container** in **Singapore
(`ap-southeast-1`)**. The same application serves the dashboard and API
routes. Store its image in Alibaba Cloud Container Registry (ACR), store
Evidence and run state as JSON objects in Object Storage Service (OSS), call
Qwen through Alibaba Cloud Model Studio's OpenAI-compatible HTTP API, and use
Function Compute's automatic Simple Log Service (SLS) integration.

Use `qwen3-coder-plus` as the single MVP model because the vertical slice must
produce a code patch as well as a recommendation. Keep the model ID in
`QWEN_MODEL` so it can be changed without a code change. If that model is not
enabled for the account, use the stable `qwen-plus` alias as the demo
fallback; both use the same API contract.

Do not add ECS, RDS, ACK/Kubernetes, CloudFlow, API Gateway, or a second backend
for the MVP. GitHub Actions may run Playwright and provide its output, but the
public orchestration API, approval state, Qwen call, and Evidence store remain
on Alibaba Cloud.

## Organizer-provided submission requirements

The organizer-provided
[Proof of Deploy 1 Pager](sources/qwen-cloud-global-ai-hackathon-proof-of-deploy-one-pager.txt)
was added verbatim on 2026-07-17 (SHA-256
`28ebfd5c6a69a1edd1e50095c8205c73f01e1c1ba8ed8a3e854eb3f4c3ef3eb4`).
It contains sample placeholders such as `sk-your-key-here`, but a secret scan
found no real credential. This source defines event/submission expectations; it
does not replace current Alibaba Cloud API documentation.

The submission must include:

- A public, open-source repository containing all source, assets, and
  instructions, with a recognized root `LICENSE` visible on the repository
  page.
- A one-to-three-minute demo video showing the agent in action.
- An architecture diagram and a written feature/functionality summary.
- Screenshot-based proof that the backend is running on Alibaba Cloud. The
  sample calls for the running project's Workbench Overview.
- Original work: open-source frameworks are allowed, but direct cloning of
  another repository as the submission is not.

Judging is weighted 30% Innovation & AI Creativity, 30% Technical Depth &
Engineering, 25% Problem Value & Impact, and 15% Presentation &
Documentation. The demo should therefore spend most of its limited time on the
non-trivial end-to-end behavior and Qwen/tool integration, while still making
the architecture and business value legible.

### Reconciliation with current documentation and prior requirements

- The one-pager distinguishes pay-as-you-go keys (`sk-...`) at
  `dashscope-intl.aliyuncs.com/compatible-mode/v1` from Token Plan keys
  (`sk-sp-...`) at
  `token-plan.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`, warns
  that mixing modes returns `401 InvalidApiKey`, and limits Token Plan to
  interactive development tools. This agrees with the current restriction
  against Token Plan for custom backend scripts, so this backend must use a
  pay-as-you-go/free-quota key.
- The one-pager's generic `dashscope-intl` pay-as-you-go URL differs from the
  current official Singapore documentation, which gives a workspace-scoped
  `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`
  URL. Use the base URL shown for the actual key/workspace in Model Studio,
  configure it through `DASHSCOPE_BASE_URL`, and test it before the demo.
  Never infer compatibility from a key prefix alone.
- The one-pager says all new accounts receive “70M+ tokens.” Current official
  documentation describes model- and account-specific quotas and expiry.
  Treat the console's current quota as authoritative and keep the recorded
  fallback; do not budget around the 70M claim.
- The user-provided event requirement asks for a repository code link, while
  the one-pager asks for a deployment screenshot. Provide **both**: the
  commit-pinned FC/Qwen/OSS links and live `X-Fc-Request-Id` proof described
  below, plus an Alibaba Cloud screenshot showing the active Function Compute
  deployment and correlated SLS invocation. If organizers require the literal
  ECS/SAS Workbench screenshot rather than equivalent FC console proof, confirm
  that interpretation with them; do not add an unnecessary VM only for a
  screenshot.
- The one-pager states a final submission deadline of **July 9, 2026 at 2 PM
  PT**, followed by judging from July 10 through July 31. That deadline is
  already past as of this research update (July 17, 2026). Confirm whether an
  extension, late-submission path, or different event date applies before
  treating the three-day plan as a valid submission schedule.

These organizer requirements strengthen the proof package but do not change
the Function Compute + ACR + OSS + SLS + Model Studio architecture decision.

## Minimal topology

```mermaid
flowchart LR
    Browser[Browser] -->|HTTPS| FC[Function Compute 3.0\nNext.js UI + API]
    GitHub[GitHub PR / webhook] -->|signed webhook| FC
    FC -->|REST API| GitHub
    GHA[GitHub Actions\nPlaywright] -->|result callback| FC
    GHA -->|test target| Ref[Reference SaaS staging]
    FC -->|OpenAI-compatible API| Qwen[Alibaba Cloud Model Studio\nQwen]
    FC -->|PutObject / GetObject| OSS[(Alibaba Cloud OSS\nEvidence + run state)]
    FC -->|invocation logs| SLS[Alibaba Cloud SLS]
    ACR[Alibaba Cloud ACR\ncontainer image] -->|same-region image pull| FC
```

This is a deliberate hackathon architecture. OSS is the persistent system of
record for the one-repository vertical slice, not a relational database.
Object keys such as
`runs/{owner}/{repo}/{pull}/{runId}/{kind}.json` make demo state inspectable
and replayable. A production pilot can replace this adapter with PostgreSQL
without changing the orchestration contract.

## Why this path fits three days

- Function Compute recommends a Web Function for web apps and REST APIs.
  Singapore supports custom containers and asynchronous tasks. A container
  makes the Next.js runtime explicit instead of depending on a regional managed
  Node.js version.
- Serverless Devs can build, push, and deploy a custom-container function from
  `s.yaml`. The ACR image must be in the same account and region as FC.
- An HTTP trigger provides a public HTTPS URL. FC automatically adds
  `X-Fc-Request-Id` to every response, giving the proof a cloud-generated
  trace identifier.
- FC local disk is ephemeral. OSS is persistent and has a first-party Node.js
  SDK, making it safer than local JSON/SQLite and a material Alibaba Cloud API
  integration.
- Model Studio supports OpenAI-compatible chat completions. Singapore API keys,
  endpoints, models, and quotas are region-specific, so keep the stack in
  `ap-southeast-1`.

## Runtime and integration contract

### Function Compute and ACR

Commit these deployable files:

- `infra/alibaba/s.yaml`: FC3 resource, region
  `ap-southeast-1`, runtime `custom-container`, port `9000`, anonymous
  HTTP trigger for the public app/webhook URL, automatic logs, execution role
  ARN, and only non-secret environment values.
- `infra/alibaba/Dockerfile`: multi-stage Next.js build whose final container
  listens on `0.0.0.0:9000`.
- `.dockerignore`: exclude `.env*`, `.git`, local artifacts, and test
  output.

Use an immutable tag containing the Git commit SHA and retain the image digest
resolved by FC. Do not use `:latest` as submission evidence: FC records both
the tag and digest, and changing the digest behind a tag without redeploying can
break invocation.

For the hackathon, ACR Personal Edition is acceptable if the console offers it
in Singapore. It is a quota-limited public-beta free trial without an SLA. If
unavailable for this account, use ACR Enterprise Basic; do not move ACR to a
different region because FC requires the image in the same account and region.

### Qwen through Model Studio

Commit `src/lib/alibaba/model-studio.ts` with a server-side call:

```text
POST ${DASHSCOPE_BASE_URL}/chat/completions
Authorization: Bearer ${DASHSCOPE_API_KEY}
Content-Type: application/json

{
  "model": "${QWEN_MODEL}",
  "messages": [...],
  "temperature": 0
}
```

Validate the returned recommendation/patch JSON in application code. For
Singapore pay-as-you-go, set `DASHSCOPE_BASE_URL` to:

```text
https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1
```

The API key must come from the same region and workspace. Use the
pay-as-you-go/free-quota API key for a custom backend; Coding Plan and Token
Plan keys are not permitted for arbitrary custom application backends.

`DASHSCOPE_API_KEY` is configured manually in FC and local `.env`; it is
never present in `s.yaml`, Docker build arguments, GitHub issues, docs, client
bundles, test snapshots, or logs. Environment-file values were not inspected
during this research.

### Evidence in OSS

Commit `src/lib/alibaba/oss-evidence-store.ts`. Initialize `ali-oss` only on
the server using:

- `OSS_REGION=oss-ap-southeast-1`
- `OSS_ENDPOINT=https://oss-ap-southeast-1.aliyuncs.com`
- `OSS_BUCKET=<non-secret bucket name>`
- `ALIBABA_CLOUD_ACCESS_KEY_ID`
- `ALIBABA_CLOUD_ACCESS_KEY_SECRET`
- `ALIBABA_CLOUD_SECURITY_TOKEN`

The final three variables are temporary credentials injected by FC from the
function execution role. Do not configure long-lived OSS AccessKeys. Scope the
role to `oss:GetObject` and `oss:PutObject` for the chosen bucket/prefix;
grant listing only if the UI needs it.

Write each Evidence object with `Content-Type: application/json`, a unique
run-scoped key, and overwrite prevention. Enable bucket versioning. Keep raw
browser artifacts in GitHub Actions for the MVP and put their URLs plus hashes
in the OSS Evidence object to avoid moving large artifacts through FC.

### Health and deployment attestation

Commit `app/api/health/deployment/route.ts`. It returns only:

```json
{
  "status": "ok",
  "provider": "Alibaba Cloud Function Compute",
  "region": "ap-southeast-1",
  "functionName": "<FC_FUNCTION_NAME>",
  "commitSha": "<APP_COMMIT_SHA>",
  "qwenModel": "<QWEN_MODEL>",
  "evidenceStore": "Alibaba Cloud OSS"
}
```

FC provides `FC_FUNCTION_NAME` as a system environment variable. Set
`APP_COMMIT_SHA` and non-secret model/region values at deploy time. Never
return account IDs, tokens, workspace-scoped endpoints, bucket credentials,
webhook secrets, or GitHub tokens.

## Exact submission proof package

A code link alone proves intent, not a live deployment. Publish all of:

1. A **commit-pinned GitHub permalink** to `infra/alibaba/s.yaml`, showing the
   FC3 custom container, ACR image, Singapore region, HTTP trigger, role, and
   logs.
2. A permalink to `src/lib/alibaba/model-studio.ts`, showing a real
   server-side Model Studio request.
3. A permalink to `src/lib/alibaba/oss-evidence-store.ts`, showing real OSS
   PutObject/GetObject calls with function-role credentials.
4. The live
   `https://<trigger>.ap-southeast-1.fcapp.run/api/health/deployment` URL (or
   a custom domain) and `curl -i` output. Preserve the Alibaba-generated
   `X-Fc-Request-Id` and JSON containing the deployed commit SHA.
5. `docs/deployment/alibaba-cloud.md` containing UTC deploy time, region,
   function name/ARN with account segment redacted, commit SHA, resolved ACR
   image digest, live URL, health response, and the three permalinks. An FC/SLS
   screenshot may support this but must not be the only proof.
6. One demo Evidence record with the same run ID and commit SHA, correlated to
   an SLS log by `X-Fc-Request-Id`.

The strongest single link for the event requirement is
`src/lib/alibaba/oss-evidence-store.ts`: it demonstrates an Alibaba Cloud
data-plane API call from the backend. Pair it with `s.yaml` and the live FC
response. A Qwen call alone does not prove where the backend is hosted.

## Deployment sequence

1. Activate FC, Model Studio, OSS, SLS, and ACR in Singapore. Confirm ACR
   Personal Edition availability before relying on its free trial.
2. Create a private, versioned OSS bucket, ACR repository, and an FC execution
   role scoped to the Evidence prefix.
3. Create a Singapore Model Studio workspace/key. Verify the enabled model and
   actual remaining quota in the console.
4. Configure Serverless Devs credentials locally without committing them.
   Configure the Qwen key manually in FC; keep only non-secret values in YAML.
5. Build for `linux/amd64`, push a commit-SHA image to same-region ACR, then
   run `s deploy`.
6. Invoke health and one end-to-end PR run. Capture response headers, resolved
   image digest, OSS object metadata, and correlated SLS log.
7. Rotate temporary deployment credentials after the event. Keep the FC
   execution role and Qwen key separate from GitHub Actions secrets.

## Limits and cost guardrails

- FC CPU container images can be up to 10 GB compressed, but keep this image
  small. FC disk is ephemeral; persistent state belongs in OSS.
- FC allows up to 86,400 seconds per invocation, but acknowledge quickly and
  use an asynchronous job/callback for Playwright. Do not keep a browser test
  inside a synchronous UI request.
- Use zero minimum instances during development; set one only before judging
  if measured cold starts are unacceptable, then return it to zero.
- FC is billed by compute units and offers a first-user trial. OSS and SLS are
  separate. Automatic FC logging has an SLS free quota, but prompts/source code
  must not be logged.
- Model Studio is pay-as-you-go. Singapore advertises free quota for eligible
  new accounts/models, but validity and remaining balance are account-specific.
  Enable **Free Quota Only** if inference charges are forbidden, and handle
  `AllocationQuota.FreeTierOnly` explicitly.
- Limit output tokens and allow at most one Qwen retry. Cache each result by
  run ID in OSS so refreshes do not repeat inference.

## Demo fallbacks

- If ACR Personal is unavailable, use ACR Enterprise Basic in Singapore or a
  code-package Web Function only after verifying Node compatibility. Do not
  move the backend elsewhere and still call it an FC deployment.
- If Qwen quota is unavailable during judging, show a previously persisted
  Qwen response with a visible “recorded fallback” banner; never silently swap
  models.
- If GitHub cannot reach the webhook, use a manual “Analyze PR” action calling
  the same FC API. Keep webhook verification implemented and explain fallback.
- The built-in `fcapp.run` domain is acceptable for a short demo. Alibaba
  documents it as a testing endpoint; a pilot needs a production custom domain.

## Alternatives rejected for the MVP

- **ECS plus Docker Compose:** adds VM patching, TLS, process supervision, and
  fixed idle cost without improving the three-day slice.
- **ACK/Kubernetes:** disproportionate for one developer and one container.
- **RDS PostgreSQL:** valuable later, but schema/network/migration work does not
  improve single-run proof. Preserve an EvidenceStore interface for migration.
- **FC code package:** removes ACR, but the Next.js/Node bundle and regional
  runtime are more fragile than an explicit container.
- **Qwen only as proof:** proves an Alibaba API call, not Alibaba hosting.

## Primary sources

- [Function Compute supported regions](https://www.alibabacloud.com/help/en/functioncompute/fc/product-overview/supported-regions)
- [Function Compute technology selection](https://www.alibabacloud.com/help/en/functioncompute/fc/selection-of-method-to-create-functions)
- [Create a custom container function](https://www.alibabacloud.com/help/en/functioncompute/fc/create-a-custom-container-function-in-a-container-runtime)
- [Serverless Devs overview](https://www.alibabacloud.com/help/en/functioncompute/fc-2-0/developer-reference/what-is-serverless-devs)
- [Function Compute HTTP triggers](https://www.alibabacloud.com/help/en/functioncompute/fc/http-trigger-invoking-function)
- [FC environment variables and temporary role credentials](https://www.alibabacloud.com/help/en/functioncompute/fc/environment-variables)
- [Function Compute storage selection](https://www.alibabacloud.com/help/en/functioncompute/fc/selection-of-function-storage)
- [Function Compute quotas](https://www.alibabacloud.com/help/en/functioncompute/limits-of-usage)
- [Function Compute billing](https://www.alibabacloud.com/help/en/functioncompute/fc/product-overview/billing-fc/)
- [Automatic SLS log quota](https://www.alibabacloud.com/help/en/functioncompute/fc/product-overview/product-changes-default-log-project-and-logstore-are-changed-and-free-quotas-are-now-available)
- [Model Studio overview and endpoints](https://www.alibabacloud.com/help/en/model-studio/what-is-model-studio)
- [First Qwen API call](https://www.alibabacloud.com/help/en/model-studio/first-api-call-to-qwen)
- [Model Studio supported models](https://www.alibabacloud.com/help/en/model-studio/models)
- [Model Studio pricing](https://www.alibabacloud.com/help/en/model-studio/model-pricing)
- [Model Studio free quota](https://www.alibabacloud.com/help/en/model-studio/new-free-quota)
- [Model Studio plan restrictions](https://www.alibabacloud.com/help/en/model-studio/more-tools)
- [OSS regions and endpoints](https://www.alibabacloud.com/help/en/oss/user-guide/regions-and-endpoints)
- [OSS PutObject API](https://www.alibabacloud.com/help/en/oss/developer-reference/putobject)
- [OSS with STS temporary credentials](https://www.alibabacloud.com/help/en/oss/developer-reference/use-temporary-access-credentials-provided-by-sts-to-access-oss)
- [ACR editions](https://www.alibabacloud.com/help/en/acr/product-overview/what-is-container-registry)
- [ACR supported regions](https://www.alibabacloud.com/help/en/acr/product-overview/supported-regions)
