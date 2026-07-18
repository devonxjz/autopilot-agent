import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { FileCheckpointStore } from "./checkpoint-store.js";
import { createRun, transitionRun } from "./state-machine.js";

const objective = {
  id: "issue-18",
  summary: "Implement Assurance Run contracts and OSS checkpoints",
  repository: "devonxjz/autopilot-agent",
  issueNumber: 18,
};

test("round-trips a versioned checkpoint through an OSS-style prefix", async () => {
  const root = await mkdtemp(join(tmpdir(), "autopilot-run-"));
  try {
    const store = new FileCheckpointStore(root, "oss");
    const received = createRun(objective, "2026-07-18T00:00:00.000Z");
    const planning = transitionRun(received, "PLANNING", {
      now: "2026-07-18T00:01:00.000Z",
      reason: "plan required",
    });

    const written = await store.write({ checkpoint: planning });

    const loaded = await store.read(planning.run.id);
    assert.deepEqual(loaded, written.checkpoint);
    assert.equal(loaded?.events.at(-1)?.type, "RUN_CHECKPOINTED");
    assert.equal(loaded?.events.at(-1)?.checkpointVersion, 2);

    const readModel = await store.readModel(planning.run.id);
    assert.equal(readModel?.runId, planning.run.id);
    assert.equal(readModel?.state, "PLANNING");
    assert.equal(readModel?.version, 2);

    const persistedReadModel = JSON.parse(
      await readFile(join(root, "oss", "runs", planning.run.id, "read-model.json"), "utf8"),
    );
    assert.deepEqual(readModel, persistedReadModel);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("retries a checkpoint write without duplicating event identity", async () => {
  const root = await mkdtemp(join(tmpdir(), "autopilot-run-"));
  try {
    const store = new FileCheckpointStore(root, "oss");
    const checkpoint = transitionRun(createRun(objective), "PLANNING", {
      eventId: "fixed-transition-event",
    });

    const first = await store.write({ checkpoint });
    const second = await store.write({ checkpoint });

    assert.equal(first.idempotent, false);
    assert.equal(second.idempotent, true);
    assert.equal(
      second.checkpoint.events.some((event) => event.id === "fixed-transition-event"),
      true,
    );

    const eventDir = join(root, "oss", "runs", checkpoint.run.id, "events");
    const eventFiles = await readdir(eventDir);
    assert.equal(eventFiles.length, 3);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
