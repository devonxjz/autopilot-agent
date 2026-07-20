import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ignoredDirectories = new Set([".git", ".next", ".codegraph", "node_modules", "coverage", "out"]);
const ignoredFiles = new Set([".env", ".env.local", ".env.development", ".env.production"]);
const suspiciousPatterns = [
  /^QWEN_API_KEY[ \t]*=[ \t]*[^#\s]+/m,
  /^GITHUB_TOKEN[ \t]*=[ \t]*(ghp_|github_pat_)[^#\s]+/m,
  /^ALIBABA_CLOUD_ACCESS_KEY_SECRET[ \t]*=[ \t]*[^#\s]+/m,
  /AKIA[0-9A-Z]{16}/,
];

const failures = [];
const files = [];

function collectFiles(directory) {
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    const relativePath = path.startsWith("./") ? path.slice(2) : path;
    const stats = statSync(path);

    if (stats.isDirectory()) {
      if (!ignoredDirectories.has(entry)) {
        collectFiles(path);
      }
      continue;
    }

    if (ignoredFiles.has(relativePath)) {
      continue;
    }

    files.push(relativePath);
  }
}

collectFiles(".");

const gitignore = readFileSync(".gitignore", "utf8");
if (!gitignore.includes(".env*") || !gitignore.includes("!.env.example")) {
  failures.push(".gitignore: must ignore env files while allowing .env.example");
}

for (const file of files) {
  const contents = readFileSync(file, "utf8");
  for (const pattern of suspiciousPatterns) {
    if (pattern.test(contents)) {
      failures.push(`${file}: matched ${pattern}`);
    }
  }
}

if (failures.length > 0) {
  console.error("Secret scan failed:");
  for (const failure of failures) {
    console.error(`- ${failure}`);
  }
  process.exit(1);
}

console.log("Secret scan passed.");
