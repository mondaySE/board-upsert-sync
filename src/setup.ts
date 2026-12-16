// Checks the settings and both tokens before a run, and reports every problem in one message.
import { z } from "zod";
import { settings } from "../config/settings.ts";
import { readToken } from "./secrets.ts";

const boardOrWorkspaceId = z.string().regex(/^\d+$/, "must be the number from the monday address bar");

const settingsSchema = z.object({
  destinationBoardId: boardOrWorkspaceId,
  sourceWorkspaceId: boardOrWorkspaceId,
  dryRun: z.boolean(),
  maxWritesPerRun: z.number().int().positive(),
  syncIdColumnTitle: z.string().min(1),
  sourceBoardColumnTitle: z.string().min(1),
  skippedColumnTitles: z.array(z.string()),
  writableColumnTypes: z.array(z.string()),
  runLogWorkspace: z.string(),
});

const tokensSchema = z.object({
  MONDAY_TOKEN_A: z.string().min(1, "is missing"),
  MONDAY_TOKEN_B: z.string().min(1, "is missing"),
});

export function checkSetup(): void {
  const problems = [
    ...issues(settingsSchema.safeParse(settings), "config/settings.ts"),
    ...issues(
      tokensSchema.safeParse({ MONDAY_TOKEN_A: readToken("MONDAY_TOKEN_A") ?? "", MONDAY_TOKEN_B: readToken("MONDAY_TOKEN_B") ?? "" }),
      ".env locally, or Secrets on monday code",
    ),
  ];
  if (problems.length) throw new Error("Setup problems:\n" + problems.join("\n"));
}

function issues(result: z.ZodSafeParseResult<unknown>, where: string): string[] {
  if (result.success) return [];
  return result.error.issues.map(issue => `- ${issue.path.join(".")} ${issue.message} (${where})`);
}
