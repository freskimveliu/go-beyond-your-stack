import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";
import { fileURLToPath } from "node:url";
import type { Coach } from "../agent/coach.ts";
import { FallbackCoach } from "../agent/fallback-coach.ts";
import type { SkillGraph } from "../domain/skill-graph.ts";
import { LearningService, type Clock } from "../service.ts";
import type { Store } from "../storage/store.ts";
import { registerErrorHandlers } from "./errors.ts";
import { catalogRoutes } from "./routes/catalog.ts";
import { pathRoutes } from "./routes/paths.ts";
import { profileRoutes } from "./routes/profiles.ts";
import { HealthSchema } from "./schemas.ts";

export interface AppOptions {
  store: Store;
  graph: SkillGraph;
  /** The LLM coach. `null` turns the LLM off; every path then uses rule-based guidance. */
  llmCoach: Coach | null;
  clock?: Clock;
  logLevel?: string;
  /** Serve the web UI from `public/`. Off in tests. */
  serveUi?: boolean;
}

/** Every API route lives under this prefix. A breaking change gets a new one next to it. */
export const API_PREFIX = "/api/v1";

const PUBLIC_DIR = fileURLToPath(new URL("../../public/", import.meta.url));

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: { level: options.logLevel ?? "silent" } });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandlers(app);

  const service = new LearningService({
    store: options.store,
    graph: options.graph,
    coach: new FallbackCoach(options.llmCoach, app.log),
    ...(options.clock && { clock: options.clock }),
  });

  app
    .withTypeProvider<ZodTypeProvider>()
    .get("/health", { schema: { response: { 200: HealthSchema } } }, async () => ({ status: "ok" as const }));

  await app.register(catalogRoutes, { prefix: API_PREFIX, graph: options.graph });
  await app.register(profileRoutes, { prefix: API_PREFIX, service });
  await app.register(pathRoutes, { prefix: API_PREFIX, service });

  if (options.serveUi) {
    await app.register(fastifyStatic, { root: PUBLIC_DIR });
  }

  return app;
}
