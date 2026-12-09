import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import type { Coach } from "../agent/coach.ts";
import { FallbackCoach } from "../agent/fallback-coach.ts";
import { DomainError, NotFoundError } from "../domain/errors.ts";
import { listRoles } from "../domain/goals.ts";
import { ProfileInputSchema } from "../domain/profile.ts";
import type { SkillGraph } from "../domain/skill-graph.ts";
import { LearningService, ProfilePatchSchema, type Clock } from "../service.ts";
import type { Store } from "../storage/store.ts";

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

const PUBLIC_DIR = fileURLToPath(new URL("../../public/", import.meta.url));

const CLIENT_ERROR_CODES: Record<number, string> = {
  400: "invalid_request",
  403: "forbidden",
  413: "payload_too_large",
  415: "unsupported_media_type",
};

function isClientError(error: unknown): error is Error & { statusCode: number } {
  if (!(error instanceof Error) || !("statusCode" in error)) return false;
  const status = error.statusCode;
  return typeof status === "number" && status >= 400 && status < 500;
}

const ProfileParams = z.object({ profileId: z.uuid() });
const StepParams = ProfileParams.extend({ stepId: z.string().regex(/^skill-\d+$/) });

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: { level: options.logLevel ?? "silent" } });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const service = new LearningService({
    store: options.store,
    graph: options.graph,
    coach: new FallbackCoach(options.llmCoach, app.log),
    ...(options.clock && { clock: options.clock }),
  });

  app.setErrorHandler((error, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({ error: "invalid_request", message: "Request doesn't match the schema.", details: error.validation });
    }
    if (error instanceof z.ZodError) {
      return reply.code(400).send({ error: "invalid_request", message: "Request doesn't match the schema.", details: error.issues });
    }
    if (error instanceof NotFoundError) {
      return reply.code(404).send({ error: error.code, message: error.message });
    }
    if (error instanceof DomainError) {
      return reply.code(422).send({ error: error.code, message: error.message });
    }
    // Fastify's own client errors (malformed or empty JSON, body too large, forbidden static path) keep their status.
    if (isClientError(error)) {
      const code = CLIENT_ERROR_CODES[error.statusCode] ?? "bad_request";
      return reply.code(error.statusCode).send({ error: code, message: error.message });
    }
    request.log.error({ err: error }, "unhandled error");
    return reply.code(500).send({ error: "internal_error", message: "Something went wrong on our side." });
  });

  const api = app.withTypeProvider<ZodTypeProvider>();

  api.get("/health", { schema: { response: { 200: z.object({ status: z.literal("ok") }) } } }, async () => ({
    status: "ok" as const,
  }));

  api.get("/api/skills", async () => options.graph.all());
  api.get("/api/roles", async () => listRoles());

  api.get("/api/profiles", async () =>
    service.listProfiles().map(({ id, name, goal, updatedAt }) => ({ id, name, goal: goal.title, updatedAt })),
  );

  api.post("/api/profiles", { schema: { body: ProfileInputSchema } }, async (request, reply) => {
    reply.code(201);
    return service.createProfile(request.body);
  });

  api.get("/api/profiles/:profileId", { schema: { params: ProfileParams } }, async (request) =>
    service.getProfile(request.params.profileId),
  );

  api.patch("/api/profiles/:profileId", { schema: { params: ProfileParams, body: ProfilePatchSchema } }, async (request) =>
    service.updateProfile(request.params.profileId, request.body),
  );

  api.get("/api/profiles/:profileId/gaps", { schema: { params: ProfileParams } }, async (request) =>
    service.gaps(request.params.profileId),
  );

  api.post("/api/profiles/:profileId/path", { schema: { params: ProfileParams } }, async (request, reply) => {
    const result = await service.planPath(request.params.profileId);
    const { personalization } = result.path;
    if (personalization.source === "fallback" && personalization.reason !== "llm_disabled") {
      request.log.warn({ reason: personalization.reason }, "path personalized by rules after LLM failure");
    }
    reply.code(201);
    return result;
  });

  api.get("/api/profiles/:profileId/path", { schema: { params: ProfileParams } }, async (request) =>
    service.currentPath(request.params.profileId),
  );

  api.get("/api/profiles/:profileId/progress", { schema: { params: ProfileParams } }, async (request) => {
    const { progress, stale } = service.currentPath(request.params.profileId);
    return { ...progress, stale };
  });

  api.post("/api/profiles/:profileId/path/steps/:stepId/complete", { schema: { params: StepParams } }, async (request) =>
    service.completeStep(request.params.profileId, request.params.stepId),
  );

  if (options.serveUi) {
    await app.register(fastifyStatic, { root: PUBLIC_DIR });
  }

  return app;
}
