import { z } from "zod";

/** 1 (aware) to 5 (expert). */
export const LEVELS = [1, 2, 3, 4, 5] as const;

/** The type comes from the schema, so parsed input needs no cast. */
export const LevelSchema = z.literal(LEVELS);
export type Level = z.infer<typeof LevelSchema>;

export const LEVEL_LABELS: Record<Level, string> = {
  1: "aware",
  2: "beginner",
  3: "working",
  4: "proficient",
  5: "expert",
};

/** Rough hours of focused practice to climb *into* each level from the one below. */
const HOURS_INTO_LEVEL: Record<Level, number> = { 1: 3, 2: 8, 3: 15, 4: 30, 5: 60 };

/** The levels climbed on the way from `from` (0 = never used it) up to `to`. */
export function levelsClimbed(from: number, to: Level): Level[] {
  return LEVELS.filter((level) => level > from && level <= to);
}

/**
 * Hours to go from `from` to `to`, reduced by the share of the work that
 * transfers from skills the developer already has.
 */
export function estimateHours(from: number, to: Level, transferCredit = 0): number {
  const hours = levelsClimbed(from, to).reduce((sum, level) => sum + HOURS_INTO_LEVEL[level], 0);
  if (hours === 0) return 0;
  const credit = Math.min(Math.max(transferCredit, 0), 0.9);
  return Math.max(1, Math.round(hours * (1 - credit)));
}
