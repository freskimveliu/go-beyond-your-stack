import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { ProfileInputSchema, ProfilePatchSchema } from "../../domain/profile.ts";
import type { LearningService } from "../../service.ts";
import { GapAnalysisSchema, ProfileParams, ProfileSchema, ProfileSummarySchema } from "../schemas.ts";

/** Skill profiles and the gap analysis that follows from them. */
export const profileRoutes: FastifyPluginAsyncZod<{ service: LearningService }> = async (app, { service }) => {
  app.get("/profiles", { schema: { response: { 200: z.array(ProfileSummarySchema) } } }, async () =>
    service.listProfiles().map(({ id, name, goal, updatedAt }) => ({ id, name, goal: goal.title, updatedAt })),
  );

  app.post(
    "/profiles",
    { schema: { body: ProfileInputSchema, response: { 201: ProfileSchema } } },
    async (request, reply) => {
      reply.code(201);
      return service.createProfile(request.body);
    },
  );

  app.get(
    "/profiles/:profileId",
    { schema: { params: ProfileParams, response: { 200: ProfileSchema } } },
    async (request) => service.getProfile(request.params.profileId),
  );

  app.patch(
    "/profiles/:profileId",
    { schema: { params: ProfileParams, body: ProfilePatchSchema, response: { 200: ProfileSchema } } },
    async (request) => service.updateProfile(request.params.profileId, request.body),
  );

  app.delete(
    "/profiles/:profileId",
    { schema: { params: ProfileParams, response: { 204: z.null() } } },
    async (request, reply) => {
      service.deleteProfile(request.params.profileId);
      return reply.code(204).send(null);
    },
  );

  app.get(
    "/profiles/:profileId/gaps",
    { schema: { params: ProfileParams, response: { 200: GapAnalysisSchema } } },
    async (request) => service.gaps(request.params.profileId),
  );
};
