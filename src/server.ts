import { ClaudeCoach } from "./agent/claude-coach.ts";
import { loadConfig } from "./config.ts";
import { SkillGraph } from "./domain/skill-graph.ts";
import { buildApp } from "./http/app.ts";
import { Store } from "./storage/store.ts";

const config = loadConfig();
const store = new Store(config.DATABASE_PATH);
const app = await buildApp({
  store,
  graph: SkillGraph.fromFile(),
  llmCoach:
    config.LLM_MODE === "claude"
      ? new ClaudeCoach({ model: config.LLM_MODEL, timeoutMs: config.LLM_TIMEOUT_MS, effort: config.LLM_EFFORT })
      : null,
  logLevel: config.LOG_LEVEL,
  serveUi: true,
});

app.addHook("onClose", async () => store.close());

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, "shutting down");
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ port: config.PORT, host: config.HOST });
app.log.info(
  { llm: config.LLM_MODE === "claude" ? config.LLM_MODEL : "off (rule-based guidance)" },
  `learning paths service ready on http://${config.HOST}:${config.PORT}`,
);
