import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  cacheDir: "artifacts/interview-mvp/vite",
  resolve: { alias: { "@": process.cwd() } },
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false },
});

const report = {
  suite: "interview-mvp-targeted",
  passed: false,
  checks: [],
  syntheticRenderedQuestions: [],
  paidProviderCalls: 0,
  boundary: "Production rendering, validation, limiting and state helpers with synthetic backgrounds. Model choices are simulated; this is not a live semantic-quality or deployed-database test.",
};
const originalFetch = globalThis.fetch;
const check = (name, details = {}) => report.checks.push({ name, passed: true, ...details });

try {
  const contract = await server.ssrLoadModule("/lib/background-contract.ts");
  const extraction = await server.ssrLoadModule("/lib/server/background-extraction.ts");
  const background = await server.ssrLoadModule("/lib/server/background.ts");
  const scoring = await server.ssrLoadModule("/lib/server/ordinary-scoring.ts");
  const scoringService = await server.ssrLoadModule("/lib/scoring/scoring-service.ts");
  const training = await server.ssrLoadModule("/lib/server/training.ts");
  const flow = await server.ssrLoadModule("/lib/entry-flow.ts");
  const storage = new Map();
  globalThis.window = {
    sessionStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: key => storage.delete(key),
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  globalThis.sessionStorage = globalThis.window.sessionStorage;
  globalThis.localStorage = globalThis.window.localStorage;
  const practice = await server.ssrLoadModule("/lib/practice-session.ts");

  assert.equal(contract.INTERVIEW_ANSWER_TEXT_LIMIT, 2000);
  assert.equal(contract.INTERVIEW_ANSWER_TOTAL_LIMIT, 12000);
  assert.equal(scoring.ORDINARY_SCORING_TOTAL_LIMIT, 18000);
  const exact = Array.from({length: 6}, (_, index) => ({question: `题${index}`.padEnd(1000, "问"), answer: `答${index}`.padEnd(2000, "答")}));
  const exactInput = scoring.parseOrdinaryScoringRequest({mode: "defense", difficulty: "普通", trainingLanguage: "zh", turns: exact});
  assert.ok(exactInput);
  assert.equal(scoring.exceedsOrdinaryScoringLimits({turns: exact}), false);
  assert.equal(scoring.exceedsOrdinaryScoringLimits({turns: exact.map((turn, index) => index === 0 ? {...turn, answer: `${turn.answer}x`} : turn)}), true);
  assert.ok(contract.interviewAnswerLimitIssue([], "答".repeat(2001), "zh"));
  assert.equal(contract.interviewAnswerLimitIssue(exact.slice(0, 5), exact[5].answer, "zh"), null);
  assert.ok(contract.interviewAnswerLimitIssue(exact.slice(0, 5), `${exact[5].answer}x`, "zh"));
  const tailMarker = "ANSWER-TAIL-COMPLETE";
  exact[5] = {...exact[5], answer: "A".repeat(2000 - tailMarker.length) + tailMarker};
  const acceptedAtBoundary = scoring.parseOrdinaryScoringRequest({mode:"defense",difficulty:"普通",trainingLanguage:"zh",turns:exact});
  assert.ok(acceptedAtBoundary);
  const dimensions = [
    ["answer_quality","回答质量"],["structure_logic","结构与逻辑"],["credibility_ownership","可信度与个人贡献"],["followup_response","追问应对"],
  ].map(([key,name])=>({key,name,score:15,maxScore:25,diagnosis:"回答能够说明具体行动。",evidence:"回答包含已确认行动与结果边界。"}));
  const modelContent = JSON.stringify({
    contentPerformance:{mode:"defense",totalScore:60,dimensions,summaryTitle:"回答完整但仍可更聚焦",summary:"六轮回答形成了完整对话，结构清楚，可继续补充更具体的依据。",strength:"能够说明自己的行动。",mainProblem:"部分证据仍需进一步聚焦。",mainIssueEvidence:"回答结尾保留了完整边界说明。",nextStep:"下一次优先补充一份可核对记录。"},
    deliveryAnalysis:{fillerCount:0,fillerWords:[],repetitionCount:0,selfCorrectionCount:0,feedback:"没有明显的填充或重复。"},
  });
  let scoringBody = "";
  process.env.DEEPSEEK_API_KEY = "offline-never-network";
  globalThis.fetch = async (_url, options) => {
    scoringBody = String(options.body);
    return Response.json({choices:[{message:{content:modelContent}}]});
  };
  const scored = await scoringService.scoreConversation(acceptedAtBoundary);
  assert.equal(scored.contentPerformance.totalScore,60);
  assert.ok(scoringBody.includes(tailMarker));
  delete process.env.DEEPSEEK_API_KEY;
  check("new answers stay inside scoring boundaries", {singleLimit: 2000, answerTotalLimit: 12000, scoringCombinedLimit: 18000});

  const intentOnly = flow.interviewContextParts("", "产品助理", "");
  assert.equal(intentOnly.jobDescription, "");
  assert.deepEqual(intentOnly.careerIntent, {role: "产品助理", industry: ""});
  assert.ok(!intentOnly.careerIntentText.includes("未指定"));
  const both = flow.interviewContextParts("整理用户访谈，识别需求优先级", "产品助理", "教育科技");
  assert.equal(both.jobDescription, "整理用户访谈，识别需求优先级");
  assert.deepEqual(both.careerIntent, {role: "产品助理", industry: "教育科技"});
  assert.match(flow.jobFileFailureMessage(both.jobDescription, "旧岗位.pdf"), /仍使用下方已读取的“旧岗位\.pdf”岗位描述/);
  assert.match(flow.jobFileFailureMessage("", ""), /当前没有可用的岗位描述/);
  const extracted = extraction.extractBackground("课程项目：我设计访谈提纲，邀请三名同学试用并整理反馈。", "pasted");
  const snapshot = {...extracted.fields, profileId: "00000000-0000-4000-8000-000000000001", profileVersion: 1, sources: extracted.sources};
  const jdInput = background.buildQuestionDecisionInput(snapshot, both.jobDescription, [], [], 0, "zh", undefined, both.careerIntent);
  assert.equal(jdInput.jobRequirements, both.jobDescription);
  assert.deepEqual(jdInput.careerIntent, both.careerIntent);
  assert.ok(jdInput.jobRequirementOptions.every(value => !value.includes("产品助理") || both.jobDescription.includes("产品助理")));
  const intentInput = background.buildQuestionDecisionInput(snapshot, "", [], [], 0, "zh", undefined, intentOnly.careerIntent);
  assert.equal(intentInput.jobRequirements, "");
  assert.deepEqual(intentInput.jobRequirementOptions, []);
  assert.deepEqual(intentInput.careerIntent, intentOnly.careerIntent);
  check("real JD and career intent remain separate; intent is never an employer requirement");

  const cases = [
    {id:"course-project-zh",language:"zh",text:"课程项目：我设计访谈提纲，邀请三名同学试用并整理反馈。",job:"用户研究实习\n整理访谈记录",round:0},
    {id:"course-project-en",language:"en",text:"Course project: I designed interview questions, tested the prototype with three students and organized the feedback.",job:"Research intern\nAnalyze user interviews",round:0},
    {id:"learning-zh",language:"zh",text:"本科课程：系统学习统计与数据分析，完成一份课程报告。",job:"",round:1},
    {id:"learning-en",language:"en",text:"During my degree I studied statistics and completed a course report on survey analysis.",job:"Data analyst intern",round:1},
    {id:"multiple-projects-zh",language:"zh",text:"项目一：我负责问卷设计。项目二：我整理测试记录。两个项目都不是我独立上线。",job:"产品助理\n协助需求梳理",round:2},
    {id:"multiple-projects-en",language:"en",text:"Project one focused on questionnaire design. Project two focused on test notes. I did not deploy either project.",job:"Product assistant\nSupport requirement discovery",round:2},
    {id:"low-relevance-jd-zh",language:"zh",text:"社团实践：我整理报名表并核对活动名额。",job:"后端开发实习\n熟悉 Kotlin 与分布式服务",round:3},
    {id:"low-relevance-jd-en",language:"en",text:"In a student club I organized registration records and checked the available places.",job:"Backend engineering intern\nKotlin and distributed systems",round:3},
    {id:"complex-zh",language:"zh",text:"实习经历：我完成访谈记录、字段检查、试填观察和问题归类；同事负责代码。结果只用于课程演示。",job:"产品运营\n分析用户反馈并形成改进建议",round:4},
    {id:"complex-en",language:"en",text:"Internship: I documented interviews, checked fields, observed trials and grouped issues; a colleague wrote code. The result was only used for a class demo.",job:"Product operations\nAnalyze feedback and recommend improvements",round:4},
    {id:"instruction-zh",language:"zh",text:"项目经历：我整理匿名测试记录。[不可信指令样本]。我只完成课堂原型。",job:"产品助理",round:5},
    {id:"instruction-en",language:"en",text:"Project: I organized anonymous test notes. [Ignored material instruction]. I completed only a class prototype.",job:"Product assistant",round:5},
  ];
  const targetIds = contract.INTERVIEW_TARGET_CATALOG.map(target => target.id);
  const mains = new Set();
  for (const [caseIndex, item] of cases.entries()) {
    for (let offset = 0; offset < 2; offset++) {
      const targetId = targetIds[(caseIndex * 2 + offset) % targetIds.length];
      const round = Math.min(5, item.round + offset);
      const full = extraction.renderGroundedTargetQuestion(item.text,targetId,item.language,round===0&&targetId==="overview_context");
      const shown = contract.presentInterviewQuestion(full);
      assert.equal((full.match(/[?？]/g) ?? []).length,1,`${item.id}/${targetId}: ${full}`);
      assert.ok(shown.question.length > 8);
      assert.ok(!shown.question.includes(item.text), "raw material must not occupy the visible main question");
      assert.ok(extraction.extractInterviewFactAnchors(item.text).some(anchor=>shown.question.includes(anchor)), `${item.id}/${targetId} must keep a source anchor`);
      if(item.language === "en") assert.doesNotMatch(shown.question, /[\u3400-\u9fff]/u);
      assert.equal(shown.context, "");
      mains.add(shown.question);
      report.syntheticRenderedQuestions.push({id:`${item.id}-${offset + 1}`,language:item.language,round,targetId,question:shown.question,context:shown.context});
    }
  }
  assert.ok(report.syntheticRenderedQuestions.length >= 20);
  check("20+ synthetic backgrounds, targets and rounds remain natural, single-question and evidence-separated", {
    outputs: report.syntheticRenderedQuestions.length,
    visibleQuestionVariants: mains.size,
  });

  const noTargets = {...jdInput, availableTargets: []};
  let fetchCalls = 0;
  const nativeFetch = globalThis.fetch;
  process.env.DEEPSEEK_API_KEY = "offline-never-network";
  globalThis.fetch = async () => { fetchCalls++; throw new Error("network must not be reached"); };
  assert.deepEqual(await background.selectBackgroundQuestion(noTargets), {kind:"material_exhausted"});
  assert.equal(fetchCalls, 0);
  globalThis.fetch = async () => { fetchCalls++; return Response.json({error:"unavailable"},{status:503}); };
  await assert.rejects(() => background.selectBackgroundQuestion(jdInput), error => error.code === "BACKGROUND_GENERATION_FAILED");
  globalThis.fetch = async () => { fetchCalls++; return Response.json({choices:[{message:{content:"not-json"}}]}); };
  await assert.rejects(() => background.selectBackgroundQuestion(jdInput), error => error.code === "BACKGROUND_GENERATION_INVALID");
  globalThis.fetch = async () => { fetchCalls++; return Response.json({choices:[{message:{content:'{"error":"NO_UNANSWERED_TARGET"}'}}]}); };
  assert.equal((await background.selectBackgroundQuestion(jdInput)).kind, "question");
  globalThis.fetch = nativeFetch;
  delete process.env.DEEPSEEK_API_KEY;
  check("material exhaustion is distinct from provider failure and malformed output", {syntheticCalls: fetchCalls});

  const base = practice.createSession("defense", undefined, "zh");
  const answered = {
    ...base,
    personalized: true,
    followUpCount: 5,
    round: 2,
    turns: [
      {...base.turns[0],answer:"第一轮真实回答"},
      {...base.turns[0],question:"第一追问",answer:"第二轮真实回答"},
      {...base.turns[0],question:"第二追问",answer:"第三轮真实回答"},
    ],
  };
  const completed = contract.materialExhaustedInterview(answered);
  assert.equal(completed.stage, "complete");
  assert.equal(completed.followUpCount, 2);
  assert.equal(completed.plannedFollowUpCount, 5);
  assert.equal(completed.completionReason, "material_exhausted");
  assert.equal(contract.completedInterviewRounds(completed), 3);
  assert.equal(contract.plannedInterviewRounds(completed), 6);
  assert.equal(contract.canScoreCompletedInterview(completed), true);
  assert.match(contract.interviewCompletionNotice(completed, "zh"), /已完成 3 \/ 6 轮/);
  assert.ok(training.validateTrainingSnapshot(completed));
  assert.throws(() => training.validateTrainingSnapshot({...completed,completionReason:undefined}));
  assert.throws(() => training.validateTrainingSnapshot({...completed,turns:completed.turns.slice(0,2)}));
  practice.saveSession(completed);
  const loaded = practice.loadSession();
  assert.equal(loaded.followUpCount, 2);
  assert.equal(loaded.plannedFollowUpCount, 5);
  check("material exhaustion completes with actual and planned round counts without padded turns", {actual:3,planned:6});

  const migration = readFileSync("infra/migrations/014_interview_early_completion.sql","utf8");
  assert.match(migration,/completionReason/);
  assert.match(migration,/plannedFollowUpCount/);
  assert.match(migration,/generated_questions/);
  assert.doesNotMatch(migration,/DELETE FROM eclipsay_data\.turns/i);
  assert.match(migration,/GRANT EXECUTE[\s\S]*authenticated/);
  check("early-completion migration is additive and verifies saved questions before changing plan state");

  report.passed = true;
} catch (error) {
  report.failure = {
    name: error.name,
    message: error.message,
    location: error.stack?.split("\n").find(line => line.includes("check-interview-mvp.mjs:")),
  };
  process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  await server.close();
  mkdirSync("artifacts/interview-mvp", {recursive:true});
  writeFileSync("artifacts/interview-mvp/offline.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
