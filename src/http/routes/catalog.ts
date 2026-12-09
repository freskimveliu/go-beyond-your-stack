import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { listRoles } from "../../domain/goals.ts";
import type { SkillGraph } from "../../domain/skill-graph.ts";
import { RoleSchema, SkillSchema } from "../schemas.ts";

/** Reference data a client needs to build a profile: the skill graph and the role catalog. */
export const catalogRoutes: FastifyPluginAsyncZod<{ graph: SkillGraph }> = async (app, { graph }) => {
  app.get("/skills", { schema: { response: { 200: z.array(SkillSchema) } } }, async () => graph.all());

  app.get("/roles", { schema: { response: { 200: z.array(RoleSchema) } } }, async () => listRoles());
};
