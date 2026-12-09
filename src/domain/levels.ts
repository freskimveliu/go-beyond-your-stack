import { z } from "zod";

export const LevelSchema = z.number().int().min(1).max(5);
export type Level = 1 | 2 | 3 | 4 | 5;

export const LEVEL_LABELS: Record<Level, string> = {
  1: "aware",
  2: "beginner",
  3: "working",
  4: "proficient",
  5: "expert",
};

/** Rough hours of focused practice to climb *into* each level from the one below. */
const HOURS_INTO_LEVEL: Record<Level, number> = { 1: 3, 2: 8, 3: 15, 4: 30, 5: 60 };

export function asLevel(value: number): Level {
  return LevelSchema.parse(value) as Level;
}

/**
 * Hours to go from `from` (0 = never used it) to `to`, reduced by the share of
 * the work that transfers from skills the developer already has.
 */
export function estimateHours(from: number, to: Level, transferCredit = 0): number {
  let hours = 0;
  for (let level = from + 1; level <= to; level++) {
    hours += HOURS_INTO_LEVEL[level as Level];
  }
  if (hours === 0) return 0;
  const credit = Math.min(Math.max(transferCredit, 0), 0.9);
  return Math.max(1, Math.round(hours * (1 - credit)));
}
