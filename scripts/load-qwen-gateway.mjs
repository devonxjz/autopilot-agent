import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

export async function loadQwenGatewayModule(root = process.cwd()) {
  const tempDir = join(tmpdir(), `qwen-gateway-${process.pid}`);
  mkdirSync(tempDir, { recursive: true });

  execFileSync(
    "pnpm",
    [
      "exec",
      "tsc",
      "src/lib/qwen/model-gateway.ts",
      "--target",
      "ES2022",
      "--module",
      "NodeNext",
      "--moduleResolution",
      "NodeNext",
      "--skipLibCheck",
      "--strict",
      "--outDir",
      tempDir,
    ],
    { cwd: root, stdio: "pipe" },
  );

  return import(pathToFileURL(join(tempDir, "model-gateway.js")).href);
}
