import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { LearningService } from "../../service.ts";
import {
  CompletedStepSchema,
  PathViewSchema,
  PlannedPathSchema,
  ProfileParams,
  ProgressViewSchema,
  StepParams,
} from "../schemas.ts";

/** The learning path of a profile: planning a version, reading it, and marking steps done. */
export const pathRoutes: FastifyPluginAsyncZod<{ service: LearningService }> = async (app, { service }) => {
  app.post(
    "/profiles/:profileId/path",
    { schema: { params: ProfileParams, response: { 201: PlannedPathSchema } } },
    async (request, reply) => {
      const planned = await service.planPath(request.params.profileId);
      const { source, reason } = planned.path.personalization;
      if (source === "fallback" && reason !== "llm_disabled") {
        request.log.warn({ reason }, "path personalized by rules after LLM failure");
      }
      reply.code(201);
      return planned;
    },
  );

  app.get(
    "/profiles/:profileId/path",
    { schema: { params: ProfileParams, response: { 200: PathViewSchema } } },
    async (request) => service.currentPath(request.params.profileId),
  );

  app.get(
    "/profiles/:profileId/progress",
    { schema: { params: ProfileParams, response: { 200: ProgressViewSchema } } },
    async (request) => {
      const { progress, stale } = service.currentPath(request.params.profileId);
      return { ...progress, stale };
    },
  );

  app.post(
    "/profiles/:profileId/path/steps/:stepId/complete",
    { schema: { params: StepParams, response: { 200: CompletedStepSchema } } },
    async (request) => service.completeStep(request.params.profileId, request.params.stepId),
  );
};
