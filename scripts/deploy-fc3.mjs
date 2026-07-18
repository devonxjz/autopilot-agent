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
const imageUri = `${repository}:${commitSha}`;

if (!/^[0-9a-f]{7,40}$/i.test(commitSha)) {
  throw new Error("APP_COMMIT_SHA must be a git commit SHA");
}

const push = spawnSync("docker", ["push", imageUri], { stdio: "inherit" });

if (push.error?.code === "ENOENT") {
  console.error("Docker is required to push the FC3 image.");
  process.exit(1);
}

if (push.status !== 0) {
  process.exit(push.status ?? 1);
}

const deploy = spawnSync(
  "s",
  ["deploy", "--use-local", "-y"],
  {
    env: {
      ...process.env,
      ACR_IMAGE_URI: imageUri,
      APP_COMMIT_SHA: commitSha,
    },
    stdio: "inherit",
  },
);

if (deploy.error?.code === "ENOENT") {
  console.error("Serverless Devs CLI `s` is required to deploy FC3.");
  process.exit(1);
}

if (deploy.status !== 0) {
  process.exit(deploy.status ?? 1);
}
