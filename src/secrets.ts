// Reads the two monday API tokens from monday code Secrets, or from .env when run locally.
import { SecretsManager } from "@mondaycom/apps-sdk";
import type { TokenName } from "./types.ts";

const secrets = new SecretsManager();

export function readToken(name: TokenName): string | undefined {
  const value = secrets.get(name);
  return typeof value === "string" && value ? value : undefined;
}

export function getToken(name: TokenName): string {
  const token = readToken(name);
  if (!token) throw new Error(`Missing token: ${name}. Add it to .env (locally) or to Secrets (on monday code).`);
  return token;
}
