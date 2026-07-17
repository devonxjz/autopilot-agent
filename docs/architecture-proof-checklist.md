# Architecture and Proof Checklist

## Architecture Baseline

Autopilot Agent is a release-assurance workflow agent. The MVP is organized around four boundaries:

1. Evidence ingestion: load Reference Shop release facts and normalize them into a reviewable checklist.
2. Agent reasoning: use Qwen-compatible model calls to summarize risk, identify unknowns, and produce a recommendation.
3. Human approval: require explicit confirmation before any risky or external action.
4. Proof surface: show the scenario, recommendation, evidence, and artifact ownership clearly enough for judges to audit.

## Alibaba and Qwen Alignment

- Qwen is the primary model target for live agent reasoning.
- Alibaba Cloud is the preferred deployment proof path for the final submission.
- The MVP must keep a deterministic fixture path so the demo remains reproducible if model or cloud credentials are unavailable.
- Provider credentials stay outside git and are represented only by empty keys in `.env.example`.

## Submission Artifact Ownership

| Artifact | Proof Needed | Owner Ticket |
| --- | --- | --- |
| Reference Shop evidence pack | Deterministic fixture and expected recommendation | #4 |
| Qwen reasoning path | Prompt, model adapter, fallback behavior, and transcript | #5 |
| GitHub integration | Live or mocked issue/PR context with credential boundary | #6 |
| Alibaba deployment | Hosted app URL and deployment notes | #7 |
| Human approval flow | UI proof that risky actions require confirmation | #8 |
| Final demo recording | Three-minute path using `RAS-VN-0B6S0` | #9 |
| Security review | Secret scan and publishable repository check | #10 |
| Final submission packet | Links, screenshots, and artifact index | #11 |

## Exit Gate

A reviewer passes Phase 0 when they can:

- Read the frozen demo contract in `docs/demo-contract.md`.
- Reproduce the intended demo sequence on paper.
- Identify every external credential from `.env.example`.
- Confirm the repository has a license, quickstart, and secret rules.
- Point to the ticket responsible for every later proof artifact.
