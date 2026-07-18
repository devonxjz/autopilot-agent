import assert from "node:assert/strict";
import test from "node:test";

import { createRun, InvalidRunTransitionError, transitionRun } from "./state-machine.js";

const objective = {
  id: "issue-18",
  summary: "Implement Assurance Run contracts and OSS checkpoints",
  repository: "devonxjz/autopilot-agent",
  issueNumber: 18,
};

test("allows explicit Assurance Run lifecycle transitions", () => {
  let checkpoint = createRun(objective, "2026-07-18T00:00:00.000Z");
  assert.equal(checkpoint.run.state, "RECEIVED");

  for (const state of ["PLANNING", "EXECUTING", "VERIFYING", "FINALIZING", "SUCCEEDED"] as const) {
    checkpoint = transitionRun(checkpoint, state, { now: "2026-07-18T00:00:00.000Z" });
    assert.equal(checkpoint.run.state, state);
  }

  assert.equal(checkpoint.version, 6);
  assert.equal(checkpoint.events.length, 6);
});

test("rejects invalid or terminal Assurance Run transitions", () => {
  const checkpoint = createRun(objective);

  assert.throws(() => transitionRun(checkpoint, "VERIFYING"), InvalidRunTransitionError);

  const failed = transitionRun(checkpoint, "FAILED");
  assert.throws(() => transitionRun(failed, "PLANNING"), InvalidRunTransitionError);
});

test("uses stable run identifiers that distinguish run instances", () => {
  const first = createRun(objective, "2026-07-18T00:00:00.000Z", "attempt-1");
  const repeated = createRun(objective, "2026-07-18T00:05:00.000Z", "attempt-1");
  const second = createRun(objective, "2026-07-18T00:05:00.000Z", "attempt-2");

  assert.equal(first.run.id, repeated.run.id);
  assert.notEqual(first.run.id, second.run.id);
});
