/**
 * Hand-written knowledge on top of the skill graph. Everything is keyed by
 * skill *name* so it reads like data; `test/catalog.test.ts` checks that every
 * name exists in `data/skills.json`.
 */
import type { Level } from "./levels.ts";

export interface RoleTemplate {
  readonly id: string;
  readonly title: string;
  readonly skills: readonly (readonly [skill: string, level: Level])[];
}

export const ROLES: readonly RoleTemplate[] = [
  {
    id: "node-backend",
    title: "Backend developer (Node.js)",
    skills: [
      ["JavaScript", 3], ["TypeScript", 4], ["Node.js", 4], ["Express.js", 3], ["Nest.js", 2],
      ["REST API", 4], ["PostgreSQL", 3], ["Jest", 3], ["Docker", 2], ["Git", 3],
    ],
  },
  {
    id: "fullstack-typescript",
    title: "Full-stack developer (TypeScript)",
    skills: [
      ["TypeScript", 4], ["React.js", 3], ["Next.js", 3], ["Node.js", 3], ["PostgreSQL", 3],
      ["Tailwind", 2], ["Jest", 3], ["Playwright", 2], ["Git", 3],
    ],
  },
  {
    id: "frontend-react",
    title: "Frontend developer (React)",
    skills: [
      ["HTML", 4], ["CSS", 4], ["JavaScript", 4], ["TypeScript", 3], ["React.js", 4],
      ["Tailwind", 3], ["Jest", 3], ["Cypress", 2], ["Git", 3],
    ],
  },
  {
    id: "python-backend",
    title: "Backend developer (Python)",
    skills: [
      ["Python", 4], ["FastAPI", 3], ["Django", 2], ["REST API", 4], ["PostgreSQL", 3],
      ["Redis", 2], ["Docker", 3], ["Git", 3],
    ],
  },
  {
    id: "devops",
    title: "DevOps engineer",
    skills: [
      ["Linux", 3], ["Bash", 3], ["Docker", 4], ["Kubernetes", 3], ["Terraform", 3],
      ["AWS", 3], ["GitHub Actions", 3], ["Grafana", 2],
    ],
  },
  {
    id: "ai-engineer",
    title: "AI engineer",
    skills: [
      ["Python", 3], ["Prompt Engineering", 3], ["AI Engineering", 3], ["RAG", 3],
      ["LangChain", 2], ["FastAPI", 2], ["PostgreSQL", 2],
    ],
  },
  {
    id: "mobile-react-native",
    title: "Mobile developer (React Native)",
    skills: [
      ["JavaScript", 3], ["TypeScript", 3], ["React.js", 3], ["React Native", 4],
      ["Firebase", 2], ["Jest", 2], ["Git", 3],
    ],
  },
];

/** Skills commonly learned together with a stack, beyond the skill and its ancestors. */
export const STACK_COMPANIONS: Readonly<Record<string, readonly (readonly [skill: string, level: Level])[]>> = {
  "Node.js": [["TypeScript", 3], ["Express.js", 3], ["Jest", 2]],
  TypeScript: [["Node.js", 3], ["Jest", 2]],
  Python: [["FastAPI", 2], ["Pandas", 2]],
  "React.js": [["TypeScript", 3], ["Jest", 2]],
  "Next.js": [["React.js", 3], ["TypeScript", 3]],
  "Nest.js": [["TypeScript", 3], ["PostgreSQL", 2], ["Jest", 2]],
  Golang: [["Docker", 2], ["REST API", 3]],
  Kubernetes: [["Docker", 3]],
};

export interface ConceptFamily {
  readonly name: string;
  /** What carries over between members, phrased to finish "…so you can skim …". */
  readonly carriesOver: string;
  /** Largest share of the work that one family member can save on another. */
  readonly maxCredit: number;
  readonly members: readonly string[];
}

/** Skills that solve the same problem in different ecosystems. Knowing one makes another cheaper. */
export const CONCEPT_FAMILIES: readonly ConceptFamily[] = [
  {
    name: "programming languages",
    carriesOver: "control flow, data structures, OOP and debugging",
    maxCredit: 0.25,
    members: ["PHP", "Python", "JavaScript", "TypeScript", "Java", "C#", "Golang", "Kotlin", "Dart", "C++"],
  },
  {
    name: "backend web frameworks",
    carriesOver: "routing, middleware, validation, ORMs and the request lifecycle",
    maxCredit: 0.4,
    members: ["Laravel", "Express.js", "Nest.js", "Django", "Flask", "FastAPI", "Spring Boot", ".NET Core"],
  },
  {
    name: "frontend frameworks",
    carriesOver: "components, props, state and reactivity",
    maxCredit: 0.4,
    members: ["React.js", "Vue.js", "Angular"],
  },
  {
    name: "relational databases",
    carriesOver: "SQL, indexes, transactions and schema design",
    maxCredit: 0.5,
    members: ["MySQL", "PostgreSQL", "SQLite", "MSSQL", "Oracle"],
  },
  {
    name: "test frameworks",
    carriesOver: "test structure, assertions, fixtures and mocking",
    maxCredit: 0.4,
    members: ["Jest", "Cypress", "Playwright", "Selenium"],
  },
  {
    name: "cloud platforms",
    carriesOver: "compute, storage, IAM and networking concepts",
    maxCredit: 0.35,
    members: ["AWS", "Azure", "Google Cloud"],
  },
  {
    name: "CI/CD tools",
    carriesOver: "pipelines, stages, caching and secrets handling",
    maxCredit: 0.4,
    members: ["GitHub Actions", "Jenkins", "GitLab", "Azure DevOps"],
  },
  {
    name: "CSS frameworks",
    carriesOver: "layout utilities, responsive breakpoints and theming",
    maxCredit: 0.4,
    members: ["Bootstrap", "Tailwind"],
  },
];

/** Prerequisites the parent links in the graph don't express (skill → must come first). */
export const EXTRA_PREREQUISITES: Readonly<Record<string, readonly string[]>> = {
  Kubernetes: ["Docker"],
  "Next.js": ["React.js"],
  "React Native": ["React.js"],
  "Nest.js": ["TypeScript"],
  "GitHub Actions": ["Git"],
  RAG: ["Prompt Engineering"],
  LangChain: ["Prompt Engineering"],
};

/** Credit for knowing a skill's ancestor (JavaScript before TypeScript), scaled by level. */
export const ANCESTOR_MAX_CREDIT = 0.5;
