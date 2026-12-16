// Gets a monday API token by name (MONDAY_TOKEN_A or MONDAY_TOKEN_B).
// MONDAY_TOKEN_A reads the source boards, MONDAY_TOKEN_B writes the destination. One account? Use the same token twice.
//
// On your computer the token comes from the .env file. On monday code it comes from the app's
// secrets, which you set once with `mapps code:secret`. SecretsManager checks both, so this works in either place.
// Docs: https://developer.monday.com/apps/docs/monday-code-javascript-sdk

import { SecretsManager } from "@mondaycom/apps-sdk";

const secrets = new SecretsManager();

export function getToken(tokenName) {
  const token = secrets.get(tokenName);
  if (!token) throw new Error("Missing token: " + tokenName + ". Add it to .env (locally) or with `mapps code:secret` (on monday code).");
  return token;
}
