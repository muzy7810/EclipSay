import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import { root, cloudSql, jsonScalar, scalar, sqlLiteral } from "./cloud.mjs";

export const migrationId = "002_business_foundation";
export const ownershipMigrationId = "003_ownership_actions";
export const quotaMigrationId = "004_shared_quota";
export const quotaLeaseMigrationId = "005_quota_running_lease";
export const trainingMigrationId = "006_training_lifecycle";
export const trainingBindingMigrationId = "007_training_plan_binding";
export const backgroundMigrationId = "008_background_interview";
export const backgroundDeleteMigrationId = "009_background_delete_replay";
export const leaderboardMigrationId = "010_leaderboard";
export const leaderboardCapMigrationId = "011_leaderboard_cap";
export const accountControlsMigrationId = "012_account_controls";
export const accountProfileMigrationId = "013_profile_history";
export const interviewEarlyCompletionMigrationId = "014_interview_early_completion";
export function migrationSource(id = migrationId) {
  assert.ok([migrationId, ownershipMigrationId, quotaMigrationId, quotaLeaseMigrationId, trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(id));
  const sql = readFileSync(path.join(root, `infra/migrations/${id}.sql`), "utf8").replaceAll("\r\n", "\n");
  return { id, sql, sha256: createHash("sha256").update(sql).digest("hex") };
}
export function migrationTransaction(migration, attemptId = randomUUID()) {
  assert.ok([migrationId, ownershipMigrationId, quotaMigrationId, quotaLeaseMigrationId, trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) || /^g1_test_[a-f0-9]{16}$/.test(migration.id));
  assert.match(migration.sha256, /^[a-f0-9]{64}$/);
  assert.match(attemptId, /^[a-f0-9-]{36}$/);
  assert.ok(!migration.sql.includes("$eclipsay_runner$") && Buffer.byteLength(migration.sql) < 220000);
  return `BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '40s';
SELECT pg_catalog.pg_advisory_xact_lock(812301, 2);
CREATE SCHEMA IF NOT EXISTS eclipsay_migrations;
REVOKE ALL ON SCHEMA eclipsay_migrations FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS eclipsay_migrations.versions (
  id text PRIMARY KEY, sha256 text NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  applied_by uuid NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE eclipsay_migrations.versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE eclipsay_migrations.versions FROM PUBLIC, anon, authenticated;
DO $eclipsay_runner$
DECLARE previous_hash text;
BEGIN
  ${[ownershipMigrationId, quotaMigrationId, quotaLeaseMigrationId, trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='002_business_foundation' AND sha256=${sqlLiteral(migrationSource().sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[quotaMigrationId, quotaLeaseMigrationId, trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='003_ownership_actions' AND sha256=${sqlLiteral(migrationSource(ownershipMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[quotaLeaseMigrationId, trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='004_shared_quota' AND sha256=${sqlLiteral(migrationSource(quotaMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='005_quota_running_lease' AND sha256=${sqlLiteral(migrationSource(quotaLeaseMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='006_training_lifecycle' AND sha256=${sqlLiteral(migrationSource(trainingMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='007_training_plan_binding' AND sha256=${sqlLiteral(migrationSource(trainingBindingMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='008_background_interview' AND sha256=${sqlLiteral(migrationSource(backgroundMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='009_background_delete_replay' AND sha256=${sqlLiteral(migrationSource(backgroundDeleteMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[leaderboardCapMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='010_leaderboard' AND sha256=${sqlLiteral(migrationSource(leaderboardMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='011_leaderboard_cap' AND sha256=${sqlLiteral(migrationSource(leaderboardCapMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${[accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(migration.id) ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='012_account_controls' AND sha256=${sqlLiteral(migrationSource(accountControlsMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  ${migration.id === interviewEarlyCompletionMigrationId ? `IF NOT EXISTS (SELECT 1 FROM eclipsay_migrations.versions WHERE id='013_profile_history' AND sha256=${sqlLiteral(migrationSource(accountProfileMigrationId).sha256)}) THEN RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH'; END IF;` : ""}
  SELECT sha256 INTO previous_hash FROM eclipsay_migrations.versions WHERE id = ${sqlLiteral(migration.id)};
  IF previous_hash IS NOT NULL AND previous_hash IS DISTINCT FROM ${sqlLiteral(migration.sha256)} THEN
    RAISE EXCEPTION 'ECLIPSAY_MIGRATION_CHECKSUM_MISMATCH';
  END IF;
  IF previous_hash IS NULL THEN
    IF ${sqlLiteral(migration.id)} = '004_shared_quota' AND to_regnamespace('eclipsay_quota_private') IS NOT NULL THEN
      RAISE EXCEPTION 'ECLIPSAY_UNMANAGED_DATA_SCHEMA';
    END IF;
    IF ${sqlLiteral(migration.id)} = '002_business_foundation' AND to_regnamespace('eclipsay_data') IS NOT NULL THEN
      RAISE EXCEPTION 'ECLIPSAY_UNMANAGED_DATA_SCHEMA';
    END IF;
    ${migration.sql}
    INSERT INTO eclipsay_migrations.versions(id,sha256,applied_by) VALUES (${sqlLiteral(migration.id)},${sqlLiteral(migration.sha256)},${sqlLiteral(attemptId)}::uuid);
  END IF;
END;
$eclipsay_runner$;
COMMIT;`;
}
export function migrationState(id = migrationId) {
  const exists = scalar("SELECT (to_regclass('eclipsay_migrations.versions') IS NOT NULL)::text");
  if (exists !== "true" && exists !== "t") return null;
  return jsonScalar(`SELECT COALESCE((SELECT jsonb_build_object('id',id,'sha256',sha256,'appliedAt',applied_at,'appliedBy',applied_by) FROM eclipsay_migrations.versions WHERE id=${sqlLiteral(id)}),'null'::jsonb)`);
}
export function applyBusinessMigration(id = migrationId) {
  const migration = migrationSource(id);
  if ([ownershipMigrationId, quotaMigrationId, quotaLeaseMigrationId, trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(id)) {
    const dependency = migrationState(migrationId);
    if (!dependency || dependency.sha256 !== migrationSource().sha256) throw Object.assign(new Error("Verified business foundation is required."), { code: "MIGRATION_CHECKSUM_MISMATCH" });
  }
  if ([quotaMigrationId, quotaLeaseMigrationId, trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(id)) {
    const dependency = migrationState(ownershipMigrationId);
    if (!dependency || dependency.sha256 !== migrationSource(ownershipMigrationId).sha256) throw Object.assign(new Error("Verified ownership migration is required."), { code: "MIGRATION_CHECKSUM_MISMATCH" });
  }
  if ([quotaLeaseMigrationId, trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(id) && migrationState(quotaMigrationId)?.sha256 !== migrationSource(quotaMigrationId).sha256) throw Object.assign(new Error("Verified quota migration required."), { code: "MIGRATION_CHECKSUM_MISMATCH" });
  if ([trainingMigrationId, trainingBindingMigrationId, backgroundMigrationId, backgroundDeleteMigrationId, leaderboardMigrationId, leaderboardCapMigrationId, accountControlsMigrationId, accountProfileMigrationId, interviewEarlyCompletionMigrationId].includes(id) && migrationState(quotaLeaseMigrationId)?.sha256 !== migrationSource(quotaLeaseMigrationId).sha256) throw Object.assign(new Error("Verified quota lease migration required."), { code: "MIGRATION_CHECKSUM_MISMATCH" });
  if ([[trainingBindingMigrationId, trainingMigrationId], [backgroundMigrationId, trainingBindingMigrationId], [backgroundDeleteMigrationId, backgroundMigrationId], [leaderboardMigrationId, backgroundDeleteMigrationId], [leaderboardCapMigrationId, leaderboardMigrationId], [accountControlsMigrationId, leaderboardCapMigrationId], [accountProfileMigrationId, accountControlsMigrationId], [interviewEarlyCompletionMigrationId, accountProfileMigrationId]].some(([current, dependency]) => id === current && migrationState(dependency)?.sha256 !== migrationSource(dependency).sha256)) throw Object.assign(new Error("Verified prerequisite migration required."), { code: "MIGRATION_CHECKSUM_MISMATCH" });
  const previous = migrationState(id);
  if (previous && previous.sha256 !== migration.sha256) throw Object.assign(new Error("Migration checksum differs; preserve the database and investigate."), { code: "MIGRATION_CHECKSUM_MISMATCH" });
  if (previous) return { ...previous, disposition: "already_applied" };
  const schemaExisted = scalar("SELECT (to_regnamespace('eclipsay_data') IS NOT NULL)::text");
  const attemptId = randomUUID();
  let uncertainty;
  try { cloudSql(migrationTransaction(migration, attemptId)); }
  catch (error) { uncertainty = error; }
  // A response may be lost after COMMIT. Read the immutable ledger instead of
  // blindly retrying DDL or reporting an unconfirmed failure as a rollback.
  const confirmed = migrationState(id);
  if (!confirmed || confirmed.sha256 !== migration.sha256) throw uncertainty ?? new Error("Migration outcome is unconfirmed; no automatic replay performed.");
  return { ...confirmed, disposition: uncertainty ? "confirmed_after_uncertain_response" : confirmed.appliedBy === attemptId ? "applied" : "already_applied_concurrently", dataSchemaExistedBefore: schemaExisted === "true" || schemaExisted === "t" };
}
