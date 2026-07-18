# Issue 17 P1 Gate Handoff

## Purpose

Continue work on GitHub issue #17: <https://github.com/devonxjz/autopilot-agent/issues/17>.

The current branch is `issue-17-p1-gate`. The goal is to finish the P1 gate only after deterministic fixture proof, live Qwen proof, Alibaba Cloud proof, health proof, and the gate comment are reproducible.

## Current State

Phase 1 local deterministic verification has been added:

- `scripts/verify-phase1.mjs`
- `data/phase1/reference-shop-good.json`
- `data/phase1/reference-shop-failing.json`
- `docs/proof/phase1/reference-journeys.md`
- `docs/proof/phase1/qwen-gateway-proof.md`
- `docs/proof/phase1/alibaba-cloud-proof.md`
- `docs/proof/phase1/health-proof.md`
- `docs/proof/phase1/gate-comment.md`
- `README.md`
- `package.json`

The default deterministic command is:

```bash
pnpm verify:phase1
```

A live Qwen command was added:

```bash
pnpm verify:phase1:live:qwen
```

It loads `.env.local` and `.env` directly. Do not print secret values.

## Verification Already Run

These passed after the latest edits:

```bash
pnpm verify:phase1
pnpm verify:phase1:live:qwen
pnpm verify:phase0
pnpm secret:scan
pnpm lint
pnpm build
```

`git diff --check` and `git diff --cached --check` were also clean.

## Known Blockers

The user confirmed credentials were already provided in `.env`. The prior agent verified presence without printing values.

Live Qwen now succeeds through the gateway:

- International endpoint `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`: HTTP 200, request id `2e844176-7dda-9ce5-9576-9f5ea1913b27`.
- Redacted proof: `docs/proof/phase1/qwen-live-result.json`.

Earlier live Qwen calls reached the provider but failed authorization:

- International endpoint `https://dashscope-intl.aliyuncs.com/compatible-mode/v1`: HTTP 401, request id `0f241138-8c53-94c2-ab4a-398145722046`.
- China endpoint `https://dashscope.aliyuncs.com/compatible-mode/v1`: HTTP 403, request id `a56b019c-7773-968f-9243-2a317cacf7a7`.

Official endpoint references used:

- <https://docs.qwencloud.com/api-reference/toolkitframework/openai-compatible/overview>
- <https://platform.qianwenai.com/docs/api-reference/toolkitframework/openai-compatible/overview>

Alibaba Cloud proof cannot currently run from this machine because the live verifier is missing required OSS/SLS/deployment inputs. These commands were also not found:

- `aliyun`
- `s`
- `ossutil`

## Important Git State

Before this task, the worktree already had unrelated staged additions:

- `.github/ISSUE_TEMPLATES/bug_report.md`
- `.github/ISSUE_TEMPLATES/feature_request.md`
- `public/logo.png`

Do not revert or mix these into issue #17 work without user approval.

Current issue #17 work should be committed separately from those unrelated files. Check status before continuing.

## Review Notes

The first implementation pass incorrectly labeled pending live-provider templates as completed proof/evidence. That was corrected by naming them capture templates and keeping the gate comment as a draft until live proof is populated.

The deterministic fixture proof was also strengthened from narrative docs to executable good/failing fixture JSON checked by `pnpm verify:phase1`.

Do not close issue #17 until Alibaba Cloud and health proof are reproducible, per the issue guardrail.

## Suggested Skills

- `tdd`: Continue using the confirmed seams, especially for live Qwen and cloud proof commands.
- `diagnosing-bugs`: Use for the Qwen 401/403 provider authorization failure.
- `code-review`: Re-run standards/spec review after any additional generated changes.
- `github:gh-address-comments` or `github:github`: Use only if follow-up GitHub comments or issue updates are requested.
- `supabase:supabase`: Not currently needed unless the scope changes to Supabase.
