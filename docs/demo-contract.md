# Phase 0 Demo Contract

## Judge-visible Scenario

Reference Shop is a small commerce team preparing to release a Vietnamese checkout change. The release manager opens Autopilot Agent, selects the prepared evidence pack `RAS-VN-0B6S0`, and asks whether the change is ready to ship.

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
2. Confirm the visible objective: decide whether checkout change `RAS-VN-0B6S0` is ready for release.
3. Run the agent review.
4. Inspect the readiness summary and the evidence table.
5. Show the human approval gate for any release or notification action.
6. End on the recommendation and proof checklist.
