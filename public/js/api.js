// @ts-check
/**
 * The service's HTTP API, one function per endpoint. The types come from the
 * server's response schemas (`src/http/api-types.ts`).
 *
 * @import {
 *   CompletedStep, GapAnalysis, PathView, PlannedPath, Profile, ProfileInput,
 *   ProfilePatch, ProfileSummary, Role, Skill,
 * } from "../../src/http/api-types.ts"
 */

const BASE = "/api/v1";

/** A request the API answered with an error status. `message` is the API's own explanation. */
export class ApiError extends Error {
  /**
   * @param {number} status
   * @param {string} message
   */
  constructor(status, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * @param {"GET" | "POST" | "PATCH" | "DELETE"} method
 * @param {string} path
 * @param {unknown} [body]
 * @returns {Promise<any>}
 */
async function request(method, path, body) {
  const response = await fetch(BASE + path, {
    method,
    ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.message ?? `The request failed (${response.status}).`);
  return data;
}

/** @returns {Promise<Skill[]>} */
export const listSkills = () => request("GET", "/skills");

/** @returns {Promise<Role[]>} */
export const listRoles = () => request("GET", "/roles");

/** @returns {Promise<ProfileSummary[]>} */
export const listProfiles = () => request("GET", "/profiles");

/** @param {string} id @returns {Promise<Profile>} */
export const getProfile = (id) => request("GET", `/profiles/${id}`);

/** @param {ProfileInput} input @returns {Promise<Profile>} */
export const createProfile = (input) => request("POST", "/profiles", input);

/** @param {string} id @param {ProfilePatch} changes @returns {Promise<Profile>} */
export const updateProfile = (id, changes) => request("PATCH", `/profiles/${id}`, changes);

/** Also removes the profile's paths and progress. @param {string} id @returns {Promise<null>} */
export const deleteProfile = (id) => request("DELETE", `/profiles/${id}`);

/** @param {string} profileId @returns {Promise<GapAnalysis>} */
export const getGaps = (profileId) => request("GET", `/profiles/${profileId}/gaps`);

/**
 * The profile's current path, or null when none has been planned yet.
 * @param {string} profileId
 * @returns {Promise<PathView | null>}
 */
export async function getPath(profileId) {
  try {
    return await request("GET", `/profiles/${profileId}/path`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Plans a new path version. This is the call that asks the coach. @param {string} profileId @returns {Promise<PlannedPath>} */
export const planPath = (profileId) => request("POST", `/profiles/${profileId}/path`);

/** @param {string} profileId @param {string} stepId @returns {Promise<CompletedStep>} */
export const completeStep = (profileId, stepId) => request("POST", `/profiles/${profileId}/path/steps/${stepId}/complete`);
