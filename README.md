# Autopilot Agent

Autopilot Agent is a release-assurance MVP.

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

## Verification

```bash
npm test
```
