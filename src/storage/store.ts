import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { LearningPath } from "../domain/learning-path.ts";
import { LevelSchema } from "../domain/levels.ts";
import type { Profile } from "../domain/profile.ts";
import type { Completion } from "../domain/progress.ts";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS profiles (
    id         TEXT PRIMARY KEY,
    data       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS learning_paths (
    id         TEXT PRIMARY KEY,
    profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    version    INTEGER NOT NULL,
    data       TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (profile_id, version)
  );
  CREATE TABLE IF NOT EXISTS completions (
    profile_id   TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    skill_id     INTEGER NOT NULL,
    level        INTEGER NOT NULL CHECK (level BETWEEN 1 AND 5),
    completed_at TEXT NOT NULL,
    PRIMARY KEY (profile_id, skill_id)
  );
`;

/** Every query the store runs, prepared once when the database opens. */
const QUERIES = {
  saveProfile: `
    INSERT INTO profiles (id, data, created_at, updated_at) VALUES (:id, :data, :createdAt, :updatedAt)
    ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  getProfile: `SELECT data FROM profiles WHERE id = :id`,
  listProfiles: `SELECT data FROM profiles ORDER BY updated_at DESC`,
  deleteProfile: `DELETE FROM profiles WHERE id = :id`,
  savePath: `
    INSERT INTO learning_paths (id, profile_id, version, data, created_at)
    VALUES (:id, :profileId, :version, :data, :createdAt)`,
  latestPath: `SELECT data FROM learning_paths WHERE profile_id = :profileId ORDER BY version DESC LIMIT 1`,
  // Keeps the highest level reached per skill.
  recordCompletion: `
    INSERT INTO completions (profile_id, skill_id, level, completed_at)
    VALUES (:profileId, :skillId, :level, :completedAt)
    ON CONFLICT (profile_id, skill_id) DO UPDATE SET level = excluded.level, completed_at = excluded.completed_at
    WHERE excluded.level > completions.level`,
  deleteCompletion: `DELETE FROM completions WHERE profile_id = :profileId AND skill_id = :skillId`,
  completions: `
    SELECT skill_id, level, completed_at FROM completions WHERE profile_id = :profileId ORDER BY completed_at`,
} as const;

type Statements = Record<keyof typeof QUERIES, StatementSync>;

/**
 * SQLite persistence. Profiles and paths are JSON documents (they are always
 * read and written whole); completions are rows because they're queried by skill.
 * Deleting a profile cascades to its paths and completions.
 */
export class Store {
  readonly #db: DatabaseSync;
  readonly #sql: Statements;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    this.#db.exec("PRAGMA foreign_keys = ON;");
    if (path !== ":memory:") this.#db.exec("PRAGMA journal_mode = WAL;");
    this.#db.exec(SCHEMA);
    this.#sql = Object.fromEntries(
      Object.entries(QUERIES).map(([name, sql]) => [name, this.#db.prepare(sql)]),
    ) as Statements;
  }

  close(): void {
    this.#db.close();
  }

  /** Runs `work` in a transaction; rolls back if it throws. */
  transaction<T>(work: () => T): T {
    this.#db.exec("BEGIN");
    try {
      const result = work();
      this.#db.exec("COMMIT");
      return result;
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  saveProfile(profile: Profile): void {
    this.#sql.saveProfile.run({
      id: profile.id,
      data: JSON.stringify(profile),
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    });
  }

  getProfile(id: string): Profile | undefined {
    const row = this.#sql.getProfile.get({ id });
    return row ? document<Profile>(row.data) : undefined;
  }

  listProfiles(): Profile[] {
    return this.#sql.listProfiles.all().map((row) => document<Profile>(row.data));
  }

  /** Returns false when there was no such profile. */
  deleteProfile(id: string): boolean {
    return this.#sql.deleteProfile.run({ id }).changes > 0;
  }

  savePath(path: LearningPath): void {
    this.#sql.savePath.run({
      id: path.id,
      profileId: path.profileId,
      version: path.version,
      data: JSON.stringify(path),
      createdAt: path.createdAt,
    });
  }

  latestPath(profileId: string): LearningPath | undefined {
    const row = this.#sql.latestPath.get({ profileId });
    return row ? document<LearningPath>(row.data) : undefined;
  }

  recordCompletion(profileId: string, completion: Completion): void {
    this.#sql.recordCompletion.run({ profileId, ...completion });
  }

  deleteCompletion(profileId: string, skillId: number): void {
    this.#sql.deleteCompletion.run({ profileId, skillId });
  }

  completions(profileId: string): Completion[] {
    return this.#sql.completions.all({ profileId }).map((row) => ({
      skillId: Number(row.skill_id),
      level: LevelSchema.parse(Number(row.level)),
      completedAt: String(row.completed_at),
    }));
  }
}

/** A JSON document this store wrote itself, so its shape is trusted rather than re-validated. */
function document<T>(data: unknown): T {
  return JSON.parse(String(data)) as T;
}
