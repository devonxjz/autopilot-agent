# Alibaba OSS and SLS Proof

## Scope

Issue #16 proves that Autopilot Agent can retain inspectable MVP artifacts in Alibaba OSS and correlate Function Compute invocations in SLS without exposing secrets.

## OSS Evidence Layout

Evidence and checkpoint objects use this deterministic key layout:

```text
autopilot-agent/runs/<run-id>/<evidence|checkpoint>/<object-id>.json
```

Objects are written with `Content-Type: application/json` and `Content-MD5`. The proof checksum is SHA-256 over the exact object payload.

## Least privilege

Prefer an Alibaba RAM role attached to Function Compute. If static access keys are required for a local proof run, grant only these OSS actions on the demo prefix:

```text
oss:PutObject
oss:GetObject
oss:DeleteObject
oss:HeadObject
```

Limit the resource to:

```text
acs:oss:*:*:<bucket>/autopilot-agent/runs/*
```

For SLS, grant read access only to the configured project/logstore required for the correlated invocation search. Do not grant source archive, bucket admin, RAM admin, or wildcard account permissions for the demo.

## Health Capture

Call the backend proof endpoint with a run ID:

```bash
curl -sS -D /tmp/autopilot-agent-health.headers \
  -H "X-Autopilot-Run-Id: issue-16-live" \
  "$APP_URL/api/proof/health" | tee /tmp/autopilot-agent-health.json
```

Capture only these values:

```bash
jq '{status, runId, fcRequestId, commitSha, readiness, slsLookup}' /tmp/autopilot-agent-health.json
grep -i '^x-fc-request-id:' /tmp/autopilot-agent-health.headers || true
```

The response mirrors the Function Compute request ID as `X-Fc-Request-Id` when the platform provides one.

Do not publish request headers containing cookies, authorization, temporary security tokens, or provider credentials.

## OSS Live Write/Read/Delete

Use a harmless JSON payload:

```json
{
  "runId": "issue-16-live",
  "kind": "evidence",
  "result": "oss-write-read-delete-proof"
}
```

Write it through `OssEvidenceStore.putObject`, read it back with `getObject`, compare SHA-256, then remove it with `deleteObject`. The expected key is:

```text
autopilot-agent/runs/issue-16-live/evidence/proof-check.json
```

Record the key, content type, SHA-256 checksum, and deletion success. Never record access key IDs, signatures, security tokens, or full signed URLs.

The scripted live check uses the same production adapter:

```bash
pnpm verify:issue16 -- --live
```

## SLS Lookup

The health endpoint emits a structured application log event named `proof.health` with `runId`, `fcRequestId`, and `commitSha`. Search SLS for the returned run ID:

```text
runId:issue-16-live
```

Capture the matching event timestamp, `runId`, `fcRequestId`, and `commitSha`. Redact any incidental infrastructure headers.

After the health endpoint has emitted a `proof.health` event, run:

```bash
AUTOPILOT_RUN_ID=issue-16-live pnpm verify:issue16 -- --live --live-sls
```

## Retention

Keep demo artifacts under `autopilot-agent/runs/<run-id>/` until the judging window and post-demo review are complete. Use a short lifecycle rule for this prefix after the event, normally 7 to 14 days.

## Cleanup

After review, delete demo run objects by prefix:

```text
autopilot-agent/runs/<run-id>/
```

Confirm that the proof-check object no longer reads from OSS, then retain only screenshots or JSON summaries that contain no raw credentials, unrestricted source archives, signed URLs, cookies, or tokens.
