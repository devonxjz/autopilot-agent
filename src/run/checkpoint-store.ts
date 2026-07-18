import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { RunCheckpoint, RunEvent, RunId, RunReadModel } from "./contracts.js";
import { stableDigest } from "./ids.js";
import { buildRunReadModel, checkpointDigest, withCheckpointEvent, withChecksum } from "./state-machine.js";

export class CheckpointConflictError extends Error {
  constructor(runId: RunId) {
    super(`Checkpoint write conflict for ${runId}`);
    this.name = "CheckpointConflictError";
  }
}

export interface CheckpointWrite {
  checkpoint: RunCheckpoint;
  expectedVersion?: number;
}

export interface CheckpointWriteResult {
  checkpoint: RunCheckpoint;
  idempotent: boolean;
}

export class FileCheckpointStore {
  constructor(
    private readonly rootDir: string,
    private readonly prefix = "oss",
  ) {}

  async read(runId: RunId): Promise<RunCheckpoint | undefined> {
    const contents = await this.readJson<RunCheckpoint>(this.latestKey(runId));
    if (!contents) {
      return undefined;
    }
    return assertValidCheckpoint(contents);
  }

  async readModel(runId: RunId): Promise<RunReadModel | undefined> {
    return this.readJson<RunReadModel>(this.readModelKey(runId));
  }

  async write(write: CheckpointWrite): Promise<CheckpointWriteResult> {
    const checkpoint = withCheckpointEvent(withChecksum(write.checkpoint));
    const current = await this.read(checkpoint.run.id);
    if (current && current.checksum === checkpoint.checksum) {
      return { checkpoint: current, idempotent: true };
    }

    if (write.expectedVersion !== undefined && current?.version !== write.expectedVersion) {
      throw new CheckpointConflictError(checkpoint.run.id);
    }

    if (current && checkpoint.version <= current.version) {
      throw new CheckpointConflictError(checkpoint.run.id);
    }

    await this.writeEvents(checkpoint);
    await this.writeJson(this.versionKey(checkpoint.run.id, checkpoint.version), checkpoint);
    await this.writeJson(this.latestKey(checkpoint.run.id), checkpoint);
    await this.writeJson(this.readModelKey(checkpoint.run.id), buildRunReadModel(checkpoint));
    return { checkpoint, idempotent: false };
  }

  private async writeEvents(checkpoint: RunCheckpoint): Promise<void> {
    for (const event of checkpoint.events) {
      const key = this.eventKey(checkpoint.run.id, event);
      const existing = await this.readJson<RunEvent>(key);
      if (existing) {
        if (stableDigest(existing) !== stableDigest(event)) {
          throw new CheckpointConflictError(checkpoint.run.id);
        }
        continue;
      }
      await this.writeJson(key, event);
    }
  }

  private latestKey(runId: RunId): string {
    return join(this.prefix, "runs", runId, "checkpoints", "latest.json");
  }

  private versionKey(runId: RunId, version: number): string {
    return join(this.prefix, "runs", runId, "checkpoints", `${version}.json`);
  }

  private eventKey(runId: RunId, event: RunEvent): string {
    return join(this.prefix, "runs", runId, "events", `${event.sequence}-${event.id}.json`);
  }

  private readModelKey(runId: RunId): string {
    return join(this.prefix, "runs", runId, "read-model.json");
  }

  private async readJson<T>(key: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(join(this.rootDir, key), "utf8")) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return undefined;
      }
      throw error;
    }
  }

  private async writeJson(key: string, value: unknown): Promise<void> {
    const path = join(this.rootDir, key);
    await mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    await rename(tmp, path);
  }
}

function assertValidCheckpoint(checkpoint: RunCheckpoint): RunCheckpoint {
  const { checksum, ...withoutChecksum } = checkpoint;
  const actual = checkpointDigest(withoutChecksum);
  if (checksum !== actual) {
    throw new Error(`Checkpoint checksum mismatch for ${checkpoint.run.id}`);
  }
  return checkpoint;
}
