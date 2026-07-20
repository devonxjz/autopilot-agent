# Architecture and Proof Checklist

## Architecture Baseline

Autopilot Agent is a release-assurance workflow agent. The MVP is organized around four boundaries:

1. Evidence ingestion: load Reference Shop release facts and normalize them into a reviewable checklist.
2. Agent reasoning: use Qwen-compatible model calls to summarize risk, identify unknowns, and produce a recommendation.
3. Human approval: require explicit confirmation before any risky or external action.
4. Proof surface: show the scenario, recommendation, evidence, and artifact ownership clearly enough for judges to audit.

The source architecture diagram is [architecture.mmd](./architecture.mmd).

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

## Research Inputs

- Alibaba Cloud deployment path research: commit `372ed6a500f754f465413fe763ecb9c036ffcb68`, file `docs/research/alibaba-cloud-qwen-deployment-proof.md`.
- Organizer deployment one-pager capture: commit `d2ade641a756eb3448f6765b8432dff48b4849db`, file `docs/research/sources/qwen-cloud-global-ai-hackathon-proof-of-deploy-one-pager.txt`.

## Screenshot Names and Redactions

| Screenshot | Purpose | Redactions | Owner Ticket |
| --- | --- | --- | --- |
| `01-reference-shop-objective.png` | Shows fixture objective and immutable input | None expected | #4 |
| `02-evidence-ledger.png` | Shows evidence and checksums | Hide private repo URLs if any | #21 |
| `03-qwen-recommendation.png` | Shows recommendation and rationale | Hide prompts containing secrets | #22 |
| `04-approval-request.png` | Shows human approval gate | Hide usernames or tokens | #25 |
| `05-draft-pr-proof.png` | Shows approved Draft PR result | Hide access tokens and private branch credentials | #26 |
| `06-alibaba-deployment.png` | Shows Alibaba deployment proof | Hide account id, keys, and billing data | #32 |

## Submission Checklist

- Public repository has license and no tracked secrets: #9.
- Written summary and README are complete: #31.
- Architecture Diagram renders from `docs/architecture.mmd`: #31.
- 1-3 minute demo video is recorded: #33.
- Alibaba Cloud screenshots and Qwen proof package are captured: #32.
- Code permalinks point to committed implementation: #34.
- Live health proof is included in the final packet: #34.

## Exit Gate

A reviewer passes Phase 0 when they can:

- Read the frozen demo contract in `docs/demo-contract.md`.
- Reproduce the intended demo sequence on paper.
- Identify every external credential from `.env.example`.
- Confirm the repository has a license, quickstart, and secret rules.
- Point to the ticket responsible for every later proof artifact.
