import type { FastifyInstance } from "fastify";
import { hasZodFastifySchemaValidationErrors } from "fastify-type-provider-zod";
import { ZodError } from "zod";
import { DomainError, NotFoundError } from "../domain/errors.ts";
import type { ErrorBody } from "./schemas.ts";

const INVALID_REQUEST = "Request doesn't match the schema.";

/** Codes for Fastify's own client errors: a bad JSON body, a body that is too large, and so on. */
const CLIENT_ERROR_CODES: Record<number, string> = {
  400: "invalid_request",
  403: "forbidden",
  413: "payload_too_large",
  415: "unsupported_media_type",
};

/** The one place that turns a thrown error into a status code and a body. */
export function toHttpError(error: unknown): { status: number; body: ErrorBody } {
  if (hasZodFastifySchemaValidationErrors(error)) {
    return { status: 400, body: { error: "invalid_request", message: INVALID_REQUEST, details: error.validation } };
  }
  if (error instanceof ZodError) {
    return { status: 400, body: { error: "invalid_request", message: INVALID_REQUEST, details: error.issues } };
  }
  if (error instanceof NotFoundError) {
    return { status: 404, body: { error: error.code, message: error.message } };
  }
  if (error instanceof DomainError) {
    return { status: 422, body: { error: error.code, message: error.message } };
  }
  if (isClientError(error)) {
    const code = CLIENT_ERROR_CODES[error.statusCode] ?? "bad_request";
    return { status: error.statusCode, body: { error: code, message: error.message } };
  }
  return { status: 500, body: { error: "internal_error", message: "Something went wrong on our side." } };
}

function isClientError(error: unknown): error is Error & { statusCode: number } {
  if (!(error instanceof Error) || !("statusCode" in error)) return false;
  const status = error.statusCode;
  return typeof status === "number" && status >= 400 && status < 500;
}

/** Gives every failure, including unknown routes, the same `{ error, message }` body. */
export function registerErrorHandlers(app: FastifyInstance): void {
  app.setErrorHandler((error, request, reply) => {
    const { status, body } = toHttpError(error);
    if (status >= 500) request.log.error({ err: error }, "unhandled error");
    return reply.code(status).send(body);
  });

  app.setNotFoundHandler((request, reply) => {
    const body: ErrorBody = { error: "not_found", message: `No route for ${request.method} ${request.url}` };
    return reply.code(404).send(body);
  });
}
