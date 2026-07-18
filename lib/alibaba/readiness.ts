import { getOssReadiness } from "./oss.ts";
import { getSlsReadiness } from "./sls.ts";

export function getProofReadiness(env: NodeJS.ProcessEnv = process.env) {
  return {
    oss: getOssReadiness(env),
    sls: getSlsReadiness(env),
  };
}
