# Phase 1 Qwen Gateway Capture Template

## Scope

This template records the required Qwen structured inference result for issue #17 once live credentials are available.

- Provider: Qwen Model Studio.
- Boundary: gateway.
- Credential name: `QWEN_API_KEY`.
- Expected behavior: live invocation returns a structured response.

## Structured Inference

The Qwen structured inference path must be exercised through the gateway, not by a direct ad hoc call from the UI. The response must include:

- Recommendation: ship, hold, or escalate.
- Findings: evidence-backed risks and unknowns.
- Evidence references: stable identifiers tied to `RAS-VN-0B6S0`.

## Live Invocation Capture

Status: verified from this workspace.

Run:

```bash
pnpm verify:phase1:live:qwen
```

Captured fields:

- Invocation timestamp: `2026-07-18T15:32:49.374Z`
- Model: `qwen-plus`
- Gateway request id: `2e844176-7dda-9ce5-9576-9f5ea1913b27`
- Structured response checksum: `5c57ceefe153f24605b4e435da25225593f1c2b9e9dcfabc31a1786c765cc886`
- Redacted result: [`qwen-live-result.json`](./qwen-live-result.json)

Attempted captures:

- International endpoint `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`: HTTP 401, request id `0f241138-8c53-94c2-ab4a-398145722046`.
- China endpoint `https://dashscope.aliyuncs.com/compatible-mode/v1`: HTTP 403, request id `a56b019c-7773-968f-9243-2a317cacf7a7`.
- International endpoint `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`: HTTP 200, request id `2e844176-7dda-9ce5-9576-9f5ea1913b27`.

Do not paste secrets or raw provider credentials into this proof.
