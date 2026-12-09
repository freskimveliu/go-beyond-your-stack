/** Base class for errors caused by input that doesn't fit the domain. HTTP maps these to 4xx. */
export class DomainError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

export class UnknownSkillError extends DomainError {
  constructor(skill: number | string) {
    super("unknown_skill", `Unknown skill: ${skill}`);
  }
}

export class UnknownRoleError extends DomainError {
  constructor(roleId: string) {
    super("unknown_role", `Unknown role: ${roleId}`);
  }
}

export class NotFoundError extends DomainError {
  constructor(what: string, id: string) {
    super("not_found", `${what} not found: ${id}`);
  }
}

export class StepBlockedError extends DomainError {
  constructor(skill: string, waitingFor: readonly string[]) {
    super("step_blocked", `${skill} can't be finished before ${waitingFor.join(" and ")}.`);
  }
}

export class UnknownStepError extends DomainError {
  constructor(stepId: string) {
    super("unknown_step", `Step is not part of the current path: ${stepId}`);
  }
}
