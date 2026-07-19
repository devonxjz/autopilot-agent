import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { applyDemoDashboardAction, getDemoDashboardRun } from "../src/run/demo-dashboard.ts";

const root = process.cwd();

applyDemoDashboardAction({ type: "reset" });
const initial = getDemoDashboardRun();
assert(initial.recommendation.decision === "NOT_READY", "known regression reaches NOT_READY");
assert(initial.remediationProposal.status === "VERIFIED", "remediation proposal is verified");
assert(initial.evidence.some((entry) => entry.uri.startsWith("oss://")), "OSS evidence is linked");
assert(initial.evidence.some((entry) => entry.uri.startsWith("sls://")), "SLS audit evidence is linked");

const rejected = applyDemoDashboardAction({ type: "reject" });
assert(rejected.approval.status === "REJECTED", "reject path records approval rejection");
assert(rejected.publication.status === "REJECTED", "reject path records no publication");
assert(!rejected.publication.draftPrUrl, "reject path creates no Draft PR URL");

applyDemoDashboardAction({ type: "reset" });
const approved = applyDemoDashboardAction({ type: "approve" });
const retry = applyDemoDashboardAction({ type: "approve" });
assert(approved.approval.status === "APPROVED", "approve path records approval");
assert(approved.publication.status === "PUBLISHED", "approve path publishes a Draft PR");
assert(approved.publication.draftPrUrl === retry.publication.draftPrUrl, "approve retry is idempotent");
assert(approved.gateComment.body.includes(approved.runId), "gate comment links the demo run");
assert(approved.gateComment.body.includes(approved.gateComment.draftPrUrl), "gate comment links Draft PR");
assert(
  approved.gateComment.evidenceUrls.every((url) => approved.gateComment.body.includes(url)),
  "gate comment links OSS evidence",
);
assert(approved.gateComment.body.includes(approved.gateComment.slsUrl), "gate comment links SLS audit");

const proof = {
  issue: 29,
  parentIssue: 6,
  runId: approved.runId,
  recommendation: approved.recommendation.decision,
  remediationProposal: {
    id: approved.remediationProposal.id,
    status: approved.remediationProposal.status,
    diffChecksum: approved.remediationProposal.diffChecksum,
  },
  rejectPath: {
    approval: rejected.approval.status,
    publication: rejected.publication.status,
    draftPrUrl: rejected.publication.draftPrUrl ?? null,
  },
  approvePath: {
    approval: approved.approval.status,
    publication: approved.publication.status,
    draftPrUrl: approved.publication.draftPrUrl,
    retryDraftPrUrl: retry.publication.draftPrUrl,
    idempotent: approved.publication.draftPrUrl === retry.publication.draftPrUrl,
  },
  auditTrail: {
    gateComment: approved.gateComment.body,
    runUrl: approved.gateComment.runUrl,
    ossEvidenceUrls: approved.gateComment.evidenceUrls,
    slsUrl: approved.gateComment.slsUrl,
  },
  capturedAt: approved.updatedAt,
};

mkdirSync(join(root, "docs/proof/phase3"), { recursive: true });
writeFileSync(
  join(root, "docs/proof/phase3/level-b-gate-rehearsal.json"),
  `${JSON.stringify(proof, null, 2)}\n`,
);

console.log("Issue 29 Phase 3 gate rehearsal complete.");
console.log(`Run: ${proof.runId}`);
console.log(`Recommendation: ${proof.recommendation}`);
console.log(`Remediation proposal: ${proof.remediationProposal.status}`);
console.log(`Reject publication: ${proof.rejectPath.publication}`);
console.log(`Draft PR: ${proof.approvePath.draftPrUrl}`);
console.log(`Idempotent retry: ${proof.approvePath.idempotent}`);

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}
