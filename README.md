# Autopilot Agent

Release Assurance Autopilot giúp đội phần mềm kiểm chứng một thay đổi từ yêu cầu đến bằng chứng và khuyến nghị phát hành, với human-in-the-loop tại các hành động rủi ro.

## Phase 0

Phase 0 freezes the MVP contract and public repository baseline for issue #3.

- [Frozen demo contract](./docs/demo-contract.md)
- [Architecture and proof checklist](./docs/architecture-proof-checklist.md)
- [Architecture diagram source](./docs/architecture.mmd)
- [Secret rules](./docs/secret-rules.md)
- [Alibaba FC3 deployment runbook](./docs/fc3-deployment.md)
- Required credential names are documented in [`.env.example`](./.env.example)

The judge-visible demo scenario is Reference Shop release evidence pack `RAS-VN-0B6S0`. The MVP must produce a release-readiness recommendation, distinguish mocked evidence from live integrations, and require human approval before risky external actions.

## Phase 1

Phase 1 gates the Reference Shop deterministic fixture and live cloud foundation for issue #17.

- [Reference journey proof](./docs/proof/phase1/reference-journeys.md)
- [Qwen gateway capture template](./docs/proof/phase1/qwen-gateway-proof.md)
- [Alibaba Cloud capture template](./docs/proof/phase1/alibaba-cloud-proof.md)
- [Health capture template](./docs/proof/phase1/health-proof.md)
- [Gate comment draft](./docs/proof/phase1/gate-comment.md)

Run the local Phase 1 evidence check before linking the gate comment:

```bash
pnpm verify:phase1
pnpm verify:phase1:live:qwen
```

## Quickstart

```bash
pnpm install
cp .env.example .env.local
pnpm verify:phase0
pnpm verify:phase1
pnpm secret:scan
pnpm lint
pnpm dev
```

Use empty values in `.env.local` for the deterministic fixture path. Add real credentials only when testing live Qwen, GitHub, or Alibaba Cloud integrations.

## Issue 16 Proof

The backend exposes `GET /api/proof/health` to report OSS/SLS readiness, emit a correlated `proof.health` log event, and surface the incoming Function Compute request ID without returning secrets.

- [OSS/SLS proof and retention procedure](./docs/proof/issue-16/alibaba-oss-sls-retention.md)

Run the static proof check locally:

```bash
pnpm verify:issue16
```

Run the live OSS and SLS proof only in an Alibaba-configured environment:

```bash
pnpm verify:issue16 -- --live --live-sls
```

## Project References

- [Project overview và lộ trình xây dựng](./PROJECT_OVERVIEW.md)
- [Ngôn ngữ domain](./CONTEXT.md)
- [ADR 001 — Tổng quan ban đầu](./docs/adr/001-proj-overview.md)
- [ADR 002 — Workflow agent ban đầu](./docs/adr/002-workflow-agent.md)

## Assurance Run Checkpoints

Issue #18 adds the minimum typed Assurance Run contracts and resumable checkpoint storage.
The default checkpoint implementation writes JSON objects under an OSS-style prefix:

```text
oss/runs/<runId>/checkpoints/latest.json
oss/runs/<runId>/checkpoints/<version>.json
oss/runs/<runId>/events/<sequence>-<eventId>.json
oss/runs/<runId>/read-model.json
```

This works without a cloud bucket by using `FileCheckpointStore` against local disk. The same prefix layout is migration-friendly for Alibaba OSS or an S3-compatible free OSS option such as MinIO once bucket creation is available.

Run the issue #18 verification locally:

```bash
pnpm verify:issue18
```

## GitHub PR Change Ingestion

Issue #19 adds a server-side GitHub Pull Request ingestion path that validates supported repository URLs, resolves immutable PR metadata, stores a sanitized Change snapshot, and checks out the exact head commit in a unique temporary workspace. The GitHub token remains a server-side input and is not included in the Change snapshot.

Run the issue #19 verification locally:

```bash
pnpm verify:issue19
```
