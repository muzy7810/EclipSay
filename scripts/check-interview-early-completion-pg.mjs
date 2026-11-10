import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { ensureLocal, createDatabase, localJson, localSql, dropDatabase, stopLocal } from "./backup/local.mjs";

const report = {
  suite: "interview-early-completion-pg17",
  passed: false,
  checks: [],
  paidProviderCalls: 0,
  boundary: "Disposable local PostgreSQL 17 database. Synthetic owner, background and confirmed turns; no cloud, production, user or model data.",
};
const q = value => "'" + String(value).replaceAll("'", "''") + "'";
let db;

try {
  ensureLocal();
  db = createDatabase();
  for (const name of [
    "002_business_foundation",
    "003_ownership_actions",
    "004_shared_quota",
    "005_quota_running_lease",
    "006_training_lifecycle",
    "007_training_plan_binding",
    "008_background_interview",
    "009_background_delete_replay",
    "010_leaderboard",
    "011_leaderboard_cap",
    "012_account_controls",
    "013_profile_history",
  ]) {
    localSql(db, readFileSync(`infra/migrations/${name}.sql`, "utf8"));
  }

  const owner = `early-owner-${randomUUID()}`;
  const sessionId = randomUUID();
  const sourceId = randomUUID();
  const roundCount = process.argv.includes("--one-round") ? 1 : 3;
  const questions = Array.from({length: roundCount}, (_, index) => ({
    id: randomUUID(),
    text: `合成的第 ${index + 1} 轮面试问题？`,
    answer: `合成的第 ${index + 1} 轮已确认回答。`,
  }));
  const proof = "a".repeat(64);
  const capHash = createHash("sha256").update(proof).digest("hex");
  const state = {
    id: sessionId,
    mode: "defense",
    modeName: "模拟面试",
    trainingLanguage: "zh",
    language: "zh",
    difficulty: "普通",
    personalized: true,
    stage: "preparing",
    round: roundCount - 1,
    followUpCount: 5,
    careerIntent: {role:"产品助理",industry:"教育科技"},
    turns: questions.map((question, index) => ({
      question: question.text,
      questionId: question.id,
      evidenceRefs: index === 0 ? [sourceId] : [`answer:${index - 1}`, sourceId],
      interviewFocus: index === 0 ? "overview" : "action",
      source: "confirmed_background",
      answer: question.answer,
    })),
    startedAt: "2026-11-09T00:00:00.000Z",
  };
  const background = {
    profileId: randomUUID(),
    profileVersion: 1,
    education: [],
    experiences: [],
    skills: [],
    sources: [{id:sourceId,text:"我完成课程项目访谈并整理记录。",source_kind:"pasted"}],
  };

  localSql(db, [
    `INSERT INTO eclipsay_quota_private.gate(singleton,cap_hash) VALUES(true,${q(capHash)});`,
    `INSERT INTO eclipsay_data.profiles(owner_id,display_name) VALUES(${q(owner)},'合成测试账号');`,
    `INSERT INTO eclipsay_data.training_sessions(id,owner_id,mode,training_language,difficulty,status,version,started_at,background_snapshot,job_description,client_state) VALUES(${q(sessionId)},${q(owner)},'defense','zh','普通','in_progress',1,clock_timestamp(),${q(JSON.stringify(background))}::jsonb,'',${q(JSON.stringify(state))}::jsonb);`,
    ...questions.map((question,index) => `INSERT INTO eclipsay_data.generated_questions(id,owner_id,session_id,turn_index,question,source_refs,focus,job_digest) VALUES(${q(question.id)},${q(owner)},${q(sessionId)},${index},${q(question.text)},${q(JSON.stringify(index===0?[sourceId]:[`answer:${index-1}`,sourceId]))}::jsonb,${q(index===0?"overview":"action")},${q("0".repeat(64))});`),
    ...questions.map((question,index) => `INSERT INTO eclipsay_data.turns(owner_id,session_id,turn_index,question,confirmed_answer,question_source,evidence_refs) VALUES(${q(owner)},${q(sessionId)},${index},${q(question.text)},${q(question.answer)},'confirmed_background',${q(JSON.stringify(index===0?[sourceId]:[`answer:${index-1}`,sourceId]))}::jsonb);`),
  ].join("\n"));

  const completedState = {
    ...state,
    stage: "complete",
    followUpCount: roundCount - 1,
    plannedFollowUpCount: 5,
    completionReason: "material_exhausted",
  };
  const payload = {id:sessionId,key:"synthetic-early-complete-1",expectedVersion:1,snapshot:completedState};
  const authSql = [
    "BEGIN",
    "SET LOCAL ROLE authenticated",
    `SELECT set_config('request.jwt.claims',${q(JSON.stringify({role:"authenticated",sub:owner}))},true)`,
    `SELECT public.eclipsay_training_action(${q(proof)},'complete',${q(JSON.stringify(payload))}::jsonb)`,
    "COMMIT",
  ].join(";\n");
  assert.equal(localJson(db, authSql).status, "invalid");
  report.checks.push({name: "pre-014 RPC reproduces the reported completion rejection", passed: true});
  localSql(db, "BEGIN;" + readFileSync("infra/migrations/014_interview_early_completion.sql", "utf8") + "COMMIT;");
  const result = localJson(db, authSql);
  assert.equal(result.status, "ok");
  assert.equal(result.data.session.status, "completed");
  assert.equal(result.data.snapshot.followUpCount, roundCount - 1);
  assert.equal(result.data.snapshot.plannedFollowUpCount, 5);
  assert.equal(result.data.snapshot.completionReason, "material_exhausted");
  assert.deepEqual(result.data.turns.map(turn => turn.turn_index), questions.map((_, i) => i));
  assert.deepEqual(result.data.turns.map(turn => turn.confirmed_answer), questions.map(question => question.answer));
  assert.deepEqual(localJson(db, authSql), result);
  report.checks.push({name: `same saved session completes as ${roundCount}/6 after 014; answers and idempotent replay are preserved`, passed: true});

  const persisted = localJson(db, `SELECT jsonb_build_object('session',to_jsonb(s)-'client_state','state',s.client_state) FROM eclipsay_data.training_sessions s WHERE owner_id=${q(owner)} AND id=${q(sessionId)}`);
  assert.equal(persisted.session.status, "completed");
  assert.equal(persisted.state.followUpCount, roundCount - 1);
  assert.equal(persisted.state.plannedFollowUpCount, 5);
  report.checks.push({name: "persisted session keeps actual and originally planned round counts", passed: true});
  localSql(db, "BEGIN;" + readFileSync("infra/rollbacks/014_interview_early_completion.sql", "utf8") + "COMMIT;");
  assert.deepEqual(localJson(db, authSql), result);
  assert.equal(localJson(db, "SELECT to_jsonb(has_function_privilege('authenticated','public.eclipsay_training_action_early_completion(text,text,jsonb)','EXECUTE'))"), false);
  report.checks.push({name: "rollback restores the former callable RPC and keeps the completed record", passed: true});
  report.passed = true;
} catch (error) {
  report.failure = {name:error.name,code:error.code,category:error.category,message:error.message};
  process.exitCode = 1;
} finally {
  try { if (db) dropDatabase(db); } catch { report.cleanupFailure = true; report.passed = false; process.exitCode = 1; }
  try { stopLocal(); } catch { report.cleanupFailure = true; report.passed = false; process.exitCode = 1; }
  mkdirSync("artifacts/interview-mvp", {recursive:true});
  writeFileSync(process.argv.includes("--one-round") ? "artifacts/interview-mvp/pg17-one-round.json" : "artifacts/interview-mvp/pg17.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
