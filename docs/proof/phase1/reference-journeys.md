# Phase 1 Reference Journeys

## Scope

This proof covers the Reference Shop checkout regression fixture for issue #17.

- Fixture name: Reference Shop checkout regression.
- Fixture id: `RAS-VN-0B6S0`.
- Public seam: `pnpm verify:phase1`.
- Regression command: `pnpm verify:phase1`.

## Deterministic Regression Test

The deterministic regression test checks the documented Reference Shop journey without calling live providers. It proves that the Phase 1 gate can be repeated from a clean checkout before the agent orchestration layer is added.

## Good Fixture

The good fixture represents the expected checkout path:

- The release objective is tied to `RAS-VN-0B6S0`.
- Evidence includes checkout total calculation, Vietnamese locale display, regression reproduction, and remediation verification.
- The release recommendation can be traced to explicit pass, fail, and unknown signals.

Expected result: the Reference Shop journey is accepted as a reproducible baseline for the P1 gate.

## Failing Fixture

The failing fixture represents the blocked checkout path:

- Missing evidence or evidence not tied to `RAS-VN-0B6S0` must fail the gate.
- Hidden unknowns must fail the gate.
- Any risky external action without an Approval Request must fail the gate.

Expected result: the failing fixture is rejected before live Qwen or Alibaba proof is linked.
