# Phase 0 Demo Contract

## Judge-visible Scenario

Reference Shop is a small commerce team preparing to release a Vietnamese checkout change. The release manager opens Autopilot Agent, selects the prepared evidence pack `RAS-VN-0B6S0`, and asks whether the change is ready to ship.

## Fixture Input

- Fixture name: Reference Shop checkout regression.
- Fixture id: `RAS-VN-0B6S0`.
- Known-regression PR fixture: https://github.com/devonxjz/autopilot-agent/pull/36.
- Known-regression branch: `reference-shop/checkout-regression-pr`.
- Immutable commit input: `cf57741fd73515059c8b7aa2cf85c4753210f2a0`.
- Normalized criteria: evidence must cover checkout total calculation, Vietnamese locale display, regression reproduction, and remediation verification.
- Expected regression signal: `pnpm test:e2e:checkout` fails because checkout confirmation shows `270.000 ₫` instead of the coupon-adjusted `243.000 ₫`.
- Known-good expected fix: retained as a private maintainer artifact outside the repository and outside remediation-agent prompts. The fix content is intentionally not present in this repo or fixture PR diff.

The three-minute demo must show the agent:

1. Ingesting the release objective, linked change, risk notes, and evidence pack.
2. Producing a release-readiness summary with explicit pass, fail, and unknown signals.
3. Recommending ship, hold, or escalate with a short rationale.
4. Requiring human confirmation before any risky external action.

## Objective

Prove that a Qwen-backed workflow agent can turn scattered release evidence into a judge-readable release recommendation while preserving human control over irreversible actions.

## MVP Acceptance Checklist

- A reviewer can identify the scenario, actor, objective, and final recommendation without running the app.
- The demo path is deterministic when using evidence pack `RAS-VN-0B6S0`.
- Every external credential is named in `.env.example` without exposing a value.
- The app distinguishes mocked evidence from live integrations in the UI or supporting docs.
- The architecture and proof checklist identify the ticket that owns each submission artifact.

## Mock and Real Boundaries

| Area | MVP Boundary | Owner Ticket |
| --- | --- | --- |
| Evidence input | Mocked Reference Shop evidence pack `RAS-VN-0B6S0` | #4 |
| Agent reasoning | Real Qwen-compatible LLM call when `QWEN_API_KEY` is present; deterministic fixture fallback otherwise | #5 |
| GitHub context | Mocked issue and PR metadata for demo; live GitHub API after credential setup | #6 |
| Deployment proof | Alibaba Cloud deployment path documented first, executed in final proof ticket | #7 |
| Human approval | Real UI gate for risky actions; no autonomous release action in MVP | #8 |

## Frozen Demo Sequence

1. Start the app and open the Reference Shop release review.
2. Confirm the visible objective: decide whether checkout change `RAS-VN-0B6S0` is ready for release. This step is real when the fixture exists, and fallback when reading the contract only.
3. Run the agent review. The Qwen call is real only when `QWEN_API_KEY` is present; the deterministic fallback must be labeled fallback.
4. Inspect the readiness summary and the evidence table. Evidence may be pre-provisioned until #4 and #13 complete it.
5. Show the human approval gate for any release, notification, or Draft PR action. Approval UX is owned by #8 and #25.
6. End on the recommendation and proof checklist. Draft PR creation is out of Phase 0 and owned by #26.

## Pass and Fail Definitions

| Area | Pass | Fail |
| --- | --- | --- |
| Evidence | Reproduction, verification, and metadata are visible | Evidence is missing or not tied to the fixture |
| Recommendation | Ship, hold, or escalate is justified by evidence | Recommendation hides unknowns or contradicts evidence |
| Approval | Risky action requires explicit human confirmation | Any risky action can run silently |
| Verified patch | Patch result references evidence and commit | Patch claim has no verification trail |
| Draft PR | Draft status and target branch are explicit | PR is opened or merged without approval |

## Timing and Cuts

The target narrative is 1-3 minutes: 20 seconds for context, 40 seconds for evidence, 60 seconds for reasoning, 30 seconds for approval, and 30 seconds for final proof. If it runs long, cut live GitHub reads first, then Alibaba deployment proof, but keep the deterministic fixture and approval gate visible.
