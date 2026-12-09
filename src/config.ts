import { z } from "zod";

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default("127.0.0.1"),
  DATABASE_PATH: z.string().default("./learning-paths.db"),
  LLM_MODEL: z.string().default("claude-opus-5-5"),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(45_000),
  /** Thinking depth for the coach. "low" keeps the wait for a new path short in the UI. */
  LLM_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
  /** "claude" calls the API; "off" always uses the rule-based coach (handy for demos and offline work). */
  LLM_MODE: z.enum(["claude", "off"]).default("claude"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return EnvSchema.parse(env);
}
