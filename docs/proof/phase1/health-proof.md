# Phase 1 Health Capture Template

## Scope

This health proof template identifies the source revision and FC request ID required by issue #17 once a deployment is available.

- Fixture id: `RAS-VN-0B6S0`.
- Deployed commit SHA: pending live deployment.
- Health proof path: deployed health endpoint.

## Health Proof

The deployed health response must include:

- `commitSha`: the commit SHA deployed to FC3.
- `fcRequestId`: the FC request ID emitted by FC3.
- `fixtureId`: `RAS-VN-0B6S0`.
- `status`: healthy.

## Live Health Capture

Status: pending live deployment in this workspace.

Capture fields when deployment is available:

- URL:
- HTTP status:
- commit SHA:
- FC request ID:
- Response checksum:

The FC request ID must also appear in the SLS correlation proof.
