import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {createServer} from "vite";
const loader=await createServer({configFile:false,root:process.cwd(),cacheDir:"artifacts/profile-history/vite-weekly",resolve:{alias:{"@":process.cwd()}},optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false}});
const {canResumeTraining,effectiveWeekday,leaderboardWeek}=await loader.ssrLoadModule("/lib/weekly-training.ts");
await loader.close();

const weekStart = "2026-11-02T00:00:00+08:00";
const weekEnd = "2026-11-09T00:00:00+08:00";
const week = leaderboardWeek(weekStart, weekEnd);
const modes = ["impromptu", "concept", "defense", "speech", "ielts"];
const pass = (name) => console.log("[weekly-training] PASS " + name);

const fixture = (completed, { mode = "impromptu", score = "succeeded", answer = "已确认回答", status = "completed" } = {}) => ({
  session: { mode, completed_at: completed, status },
  snapshot: { turns: [{ question: "测试题目", answer: "草稿" }] },
  turns: answer === null ? [] : [{ confirmed_answer: answer }],
  evaluations: [{ status: score }],
});

assert.equal(effectiveWeekday(fixture("2026-11-01T23:59:59.999999+08:00"), week), null);
assert.equal(effectiveWeekday(fixture(weekStart), week), 0);
assert.equal(effectiveWeekday(fixture("2026-11-08T23:59:59.999999+08:00"), week), 6);
assert.equal(effectiveWeekday(fixture(weekEnd), week), null);
assert.equal(effectiveWeekday(fixture("2026-11-01T16:00:00Z"), week), 0);
assert.throws(() => leaderboardWeek("invalid", weekEnd));
assert.throws(() => leaderboardWeek("2026-11-01T00:00:00+08:00", "2026-11-08T00:00:00+08:00"));
pass("fixed Shanghai midnight boundaries and invalid week rejection");

const dates = [
  ...modes.map((mode) => fixture(weekStart, { mode })),
  fixture("2026-11-03T00:00:00+08:00"),
  fixture("2026-11-04T12:00:00+08:00", { score: "failed" }),
  fixture("2026-11-05T12:00:00+08:00", { score: "pending" }),
  fixture("2026-11-06T12:00:00+08:00", { answer: null }),
  fixture(null, { status: "in_progress" }),
];
assert.deepEqual([...new Set(dates.map((record) => effectiveWeekday(record, week)).filter((day) => day !== null))], [0, 1]);
assert.ok(canResumeTraining(dates.at(-1)));
assert.equal(canResumeTraining(dates[0]), false);
assert.equal(canResumeTraining({ ...dates.at(-1), snapshot: { turns: [] } }), false);
pass("deduplicates across all modes and excludes draft, failed, pending and unfinished records");

if (process.argv.includes("--local-pg")) {
  const { ensureLocal, createDatabase, localSql, localJson, dropDatabase, stopLocal } = await import("./backup/local.mjs");
  const q = (value) => "'" + value.replaceAll("'", "''") + "'";
  const source = (file) => readFileSync(new URL("../infra/migrations/" + file + ".sql", import.meta.url), "utf8");
  const auth = (owner, sql) => [
    "BEGIN",
    "SET LOCAL ROLE authenticated",
    "SELECT set_config('request.jwt.claims'," + q(JSON.stringify({ role: "authenticated", sub: owner })) + ",true)",
    sql,
    "COMMIT;",
  ].join(";\n");
  let db;
  try {
    ensureLocal();
    db = createDatabase();
    localSql(db, source("002_business_foundation"));
    localSql(db, source("006_training_lifecycle"));
    localSql(db, source("010_leaderboard"));
    const rpc = source("013_profile_history");
    assert.equal(rpc.match(/clock_timestamp\(\)/g)?.length, 1);
    // Freeze only the clock in the deployed RPC source, inside this disposable database.
    localSql(db, rpc.replace("clock_timestamp()", "current_setting('eclipsay_test.now')::timestamptz"));
    const seed = (owner, completed, { mode = "impromptu", score = "succeeded", hasAnswer = true, answer = "Fixture answer" } = {}) => {
      const id = randomUUID(), end = completed ? q(completed) + "::timestamptz" : "NULL";
      const snapshot = q(JSON.stringify({ turns: [{ question: "Fixture question" }] }));
      const session = "INSERT INTO eclipsay_data.training_sessions(id,owner_id,mode,training_language,difficulty,status,started_at,completed_at,client_state) VALUES (" +
        [q(id), q(owner), q(mode), q(mode === "ielts" ? "en" : "zh"), q("普通"), q(completed ? "completed" : "in_progress"), "coalesce(" + end + ",now()) - interval '1 minute'", end, snapshot].join(",") + ");";
      const turn = hasAnswer ? "INSERT INTO eclipsay_data.turns(owner_id,session_id,turn_index,question,confirmed_answer,question_source) VALUES (" + [q(owner), q(id), 0, q("Fixture question"), q(answer), q("user_confirmed")].join(",") + ");" : "";
      const evaluation = "INSERT INTO eclipsay_data.evaluations(owner_id,session_id,status,rubric_version,prompt_version,model_version,result,error_code,created_at,updated_at) VALUES (" +
        [q(owner), q(id), q(score), "'fixture'", "'fixture'", "'fixture'", score === "succeeded" ? "'{}'::jsonb" : "NULL", score === "failed" ? "'FIXTURE_FAIL'" : "NULL", q(weekStart), q(weekStart)].join(",") + ");";
      localSql(db, session + turn + evaluation);
      return id;
    };
    const board = (owner, clock = "2026-11-08T23:59:59.999999+08:00") => localJson(db, auth(owner, "SELECT set_config('eclipsay_test.now'," + q(clock) + ",true); SELECT public.eclipsay_leaderboard_get()")).data;
    const patch = (owner, name, join, version) => localJson(db, auth(owner, "SELECT public.eclipsay_data_profile_patch(" + [name ? q(name) : "NULL", join ?? "NULL", version].join(",") + ")"));
    const privateDays = (owner, clock) => {
      const view = board(owner, clock);
      const range = leaderboardWeek(view.weekStart, view.weekEndExclusive);
      const rows = localJson(db, "SELECT coalesce(jsonb_agg(eclipsay_data.training_detail(owner_id,id)), '[]') FROM eclipsay_data.training_sessions WHERE owner_id=" + q(owner));
      return [...new Set(rows.map((row) => effectiveWeekday(row, range)).filter((day) => day !== null))].sort();
    };

    localSql(db, "INSERT INTO eclipsay_data.profiles(owner_id,display_name,leaderboard_opt_in,is_test) VALUES ('owner-a','甲',false,false),('owner-b','乙',true,false),('owner-test','测试账号',true,true);");
    assert.deepEqual(board("owner-b").entries, []);
    assert.equal(board("owner-b").me.rank, null);
    assert.deepEqual(privateDays("owner-b"), []);
    seed("owner-b", null, { score: "pending" });
    assert.equal(board("owner-b").me.trainingDays, 0);
    assert.deepEqual(privateDays("owner-b"), []);
    pass("PG17 empty and unfinished joined accounts remain unranked");

    const asyncDay = seed("owner-a", weekStart, { score: "pending" });
    assert.deepEqual(privateDays("owner-a"), []);
    localSql(db, "UPDATE eclipsay_data.evaluations SET status='succeeded',result='{}',updated_at='2026-11-10T12:00:00+08:00' WHERE session_id=" + q(asyncDay) + ";");
    assert.deepEqual(privateDays("owner-a"), [0]);
    assert.equal(board("owner-a").me.trainingDays, 1);
    assert.equal(patch("owner-a", null, true, 1).status, "ok");
    assert.equal(board("owner-a").me.trainingDays, 1);
    seed("owner-a", "2026-11-02T23:59:59+08:00", { mode: "concept" });
    assert.equal(board("owner-a").me.trainingDays, 1);
    const tuesday = seed("owner-a", "2026-11-03T00:00:00+08:00", { mode: "defense" });
    assert.equal(board("owner-a").me.trainingDays, 2);
    seed("owner-a", "2026-11-04T12:00:00+08:00", { score: "failed" });
    seed("owner-a", "2026-11-05T12:00:00+08:00", { hasAnswer: false });
    seed("owner-a", "2026-11-01T23:59:59.999999+08:00");
    assert.deepEqual(privateDays("owner-a"), [0, 1]);
    pass("PG17 uses saved success, attributes delayed scores to completion day, counts pre-join training and deduplicates");

    seed("owner-a", "2026-11-08T23:59:59.999999+08:00", { mode: "speech" });
    seed("owner-a", weekEnd, { mode: "ielts" });
    assert.deepEqual(privateDays("owner-a"), [0, 1, 6]);
    assert.equal(board("owner-a").me.trainingDays, 3);
    assert.equal(board("owner-a", weekEnd).me.trainingDays, 1);
    assert.deepEqual(privateDays("owner-a", weekEnd), [0]);
    pass("PG17 excludes both adjacent weeks at fixed Sunday/Monday microsecond boundaries");

    seed("owner-b", weekStart);
    seed("owner-b", "2026-11-03T09:00:00+08:00");
    seed("owner-b", "2026-11-08T09:00:00+08:00");
    seed("owner-test", weekStart);
    assert.deepEqual(board("owner-a").entries.map((row) => row.rank), [1, 1]);
    assert.ok(board("owner-b").entries.every((row) => Object.keys(row).sort().join(",") === "displayName,rank,trainingDays"));
    assert.ok(!JSON.stringify(board("owner-b")).includes("owner-a"));
    const visibleOwners = localJson(db, auth("owner-b", "SELECT jsonb_agg(DISTINCT owner_id) FROM eclipsay_data.training_sessions"));
    assert.deepEqual(visibleOwners, ["owner-b"]);
    assert.throws(() => localSql(db, "SET ROLE anon; SELECT public.eclipsay_leaderboard_get()"));
    assert.equal(patch("owner-a", "新的昵称", null, 2).status, "ok");
    assert.ok(board("owner-b").entries.some((row) => row.displayName === "新的昵称"));
    assert.equal(patch("owner-a", null, false, 3).status, "ok");
    assert.deepEqual(board("owner-b").entries.map((row) => row.displayName), ["乙"]);
    assert.deepEqual(privateDays("owner-a"), [0, 1, 6]);
    assert.equal(patch("owner-a", null, true, 4).status, "ok");
    localSql(db, "DELETE FROM eclipsay_data.training_sessions WHERE id=" + q(tuesday));
    assert.equal(board("owner-a").me.rank, 2);
    assert.deepEqual(privateDays("owner-a"), [0, 6]);
    pass("PG17 ties, exclusions, authorization, projection, rename, opt-out and deletion");
    seed("owner-a","2026-11-04T10:00:00+08:00",{answer:"\t\n\u00a0\u3000"});
    assert.deepEqual(privateDays("owner-a"),[0,6]);
    seed("owner-a","2026-11-05T10:00:00+08:00",{answer:"v"});
    assert.deepEqual(privateDays("owner-a"),[0,3,6]);
    const names=["mail@example.test","EclipSay用户","138\u00a01234\u30005678","\u3000EclipSay用户\u3000"];
    names.forEach((name,index)=>{const owner="private-"+index;localSql(db,"INSERT INTO eclipsay_data.profiles(owner_id,display_name,leaderboard_opt_in)VALUES("+[q(owner),q(name),true].join(',')+");");seed(owner,weekStart);});
    const publicNames=board("owner-b").entries.map(row=>row.displayName);
    assert.ok(names.every(name=>!publicNames.includes(name)));
    assert.equal(board("owner-a").me.trainingDays,privateDays("owner-a").length);
    pass("PG17 Unicode whitespace matches client; invalid legacy nicknames never enter public ranks");

  } finally {
    if (db) dropDatabase(db);
    stopLocal();
  }
}
