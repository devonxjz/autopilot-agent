import { execFileSync, spawnSync } from "node:child_process";

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required`);
  }
  return value;
}

const repository = requiredEnv("ACR_IMAGE_REPOSITORY");
const commitSha =
  process.env.APP_COMMIT_SHA?.trim() ||
  execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();

if (!/^[0-9a-f]{7,40}$/i.test(commitSha)) {
  throw new Error("APP_COMMIT_SHA must be a git commit SHA");
}

const tag = `${repository}:${commitSha}`;

const result = spawnSync(
  "docker",
  [
    "build",
    "--platform",
    "linux/amd64",
    "--build-arg",
    `APP_COMMIT_SHA=${commitSha}`,
    "-t",
    tag,
    ".",
  ],
  { stdio: "inherit" },
);

if (result.error?.code === "ENOENT") {
  console.error("Docker is required to build the FC3 image.");
  process.exit(1);
}

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(tag);
