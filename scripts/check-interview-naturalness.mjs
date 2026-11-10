import assert from "node:assert/strict";
import {mkdirSync, writeFileSync} from "node:fs";
import {createServer} from "vite";

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  cacheDir: "artifacts/interview-naturalness/vite",
  resolve: {alias: {"@": process.cwd()}},
  optimizeDeps: {noDiscovery: true},
  server: {middlewareMode: true, hmr: false},
});

const originalFetch = globalThis.fetch;
const priorKey = process.env.DEEPSEEK_API_KEY;
const report = {
  suite: "interview-natural-question-mechanism",
  passed: false,
  checks: [],
  metrics: {},
  outputs: [],
  fallbackExamples: [],
  syntheticModelCalls: 0,
  paidProviderCalls: 0,
  boundary: "Actual production planner, model-output validator, grounded fallback, target-marker recovery and presentation helpers with synthetic resumes and a deterministic simulated model. No live model call, real resume or database write.",
};

const same = (value) => value.normalize("NFKC").replace(/[\s\u3000,，。.!！?？;；:：|｜"'“”‘’()（）\-–—_/]+/g, "").toLowerCase();
const hasInternal = (question) => /sourceId|targetId|sourceRefs|已确认背景|来源片段|确认材料|系统提示|system prompt|internal metadata/i.test(question);
const hasGeneric = (question) => /这段(?:经历|背景)|真实学习或实践背景|代表性任务|已确认材料中|来源片段对应|本人能确认的背景|this experience|this background|confirmed material|source fragment/i.test(question);

function simulatedQuestion(language, targetId, anchor) {
  const zh = {
    overview_context: `你在“${anchor}”这项工作里，哪部分是你亲自负责的？`,
    action_selection: `你提到“${anchor}”，当时是按什么标准选定这些对象或资料的？`,
    action_decision: `你提到“${anchor}”，当时哪项观察最直接影响了你的决定？`,
    action_control: `围绕“${anchor}”的验证，你怎样保证不同次条件可比？`,
    result_record: `你提到“${anchor}”，哪份现有记录能够支持这个结果？`,
    result_limit: `根据“${anchor}”目前的证据，哪项结论还不能直接得出？`,
    tradeoff_alternative: `做“${anchor}”时，你比较过哪个替代方案，为什么没有采用？`,
    tradeoff_criterion: `“${anchor}”这次取舍最终由哪条标准决定？`,
    challenge_response: `你提到“${anchor}”这个困难，当时实际是怎么处理的？`,
    learning_next_check: `围绕“${anchor}”，如果再验证一次，你会先检查哪项证据？`,
    learning_counterevidence: `关于“${anchor}”的判断，出现什么相反观察会让你重新考虑？`,
    learning_transfer: `把“${anchor}”的做法用到更严格场景，你会先调整哪一步？`,
    learning_missing_evidence: `为了检验“${anchor}”，你最想补哪项目前缺少的证据？`,
    clarification_scope: `关于“${anchor}”，哪份现有材料能帮助核对还不确定的责任或事实？`,
  };
  const en = {
    overview_context: `You mention “${anchor}” in your background. Which part of that work did you personally own?`,
    action_selection: `You mention “${anchor}”. What criterion did you use to select those records or participants?`,
    action_decision: `You mention “${anchor}”. What observation most directly led to that decision?`,
    action_control: `For “${anchor}”, how did you keep the test conditions comparable?`,
    result_record: `You mention “${anchor}”. What existing record supports that result?`,
    result_limit: `Based on “${anchor}”, which conclusion cannot yet be drawn?`,
    tradeoff_alternative: `When working on “${anchor}”, which alternative did you compare and reject?`,
    tradeoff_criterion: `What criterion ultimately determined the trade-off around “${anchor}”?`,
    challenge_response: `How did you actually handle the difficulty around “${anchor}”?`,
    learning_next_check: `If you checked “${anchor}” again, which evidence would you examine first?`,
    learning_counterevidence: `What contrary observation would make you reconsider the judgment around “${anchor}”?`,
    learning_transfer: `What would you change first before using “${anchor}” in a stricter setting?`,
    learning_missing_evidence: `Which missing piece of evidence would best test “${anchor}”?`,
    clarification_scope: `Which existing material could clarify the uncertain responsibility or fact around “${anchor}”?`,
  };
  return (language === "en" ? en : zh)[targetId];
}

function makeSnapshot(extraction) {
  return {
    ...extraction.fields,
    profileId: "00000000-0000-4000-8000-000000000001",
    profileVersion: 1,
    sources: extraction.sources,
  };
}

function chooseCandidate(input, preferred) {
  return input.availableTargets.find(candidate => candidate.targetId === preferred)
    ?? input.availableTargets[0];
}

async function runSelection(b, input, preferred, mode = "model") {
  const candidate = chooseCandidate(input, preferred);
  assert.ok(candidate);
  const source = [...input.sources, ...input.confirmedAnswers].find(item => item.id === candidate.sourceId);
  assert.ok(source);
  const anchors = source.factAnchors ?? [];
  const anchor = anchors[0];
  assert.ok(anchor, `${input.round}: selected source must expose a fact anchor`);
  let modelQuestion = simulatedQuestion(input.language, candidate.targetId, anchor);
  let payload = {
    sourceId: candidate.sourceId,
    focus: candidate.focus,
    targetId: candidate.targetId,
  };
  if (mode === "model") payload = {...payload, question: modelQuestion, anchor};
  if (mode === "fake-number") payload = {...payload, question: simulatedQuestion(input.language, candidate.targetId, "999条记录"), anchor};
  if (mode === "internal") payload = {...payload, question: `根据 targetId 和已确认背景，${simulatedQuestion(input.language, candidate.targetId, anchor)}`, anchor};
  if (mode === "duplicate") payload = {...payload, question: input.confirmedAnswers.at(-1)?.question ?? modelQuestion, anchor};
  if (mode === "job-as-experience") payload = {...payload, question: `${input.jobRequirements} ${modelQuestion}`, anchor};
  if (mode === "target-mismatch") payload = {...payload, question: `你在“${anchor}”里主要负责什么？`, anchor};
  let fetchCalls = 0;
  globalThis.fetch = async () => {
    fetchCalls++;
    report.syntheticModelCalls++;
    return Response.json({choices: [{message: {content: JSON.stringify(payload)}}]});
  };
  const selected = await b.selectBackgroundQuestion(input);
  assert.equal(fetchCalls, 1, "exactly one model dispatch per selection; validation fallback must not call again");
  assert.equal(selected.kind, "question");
  return {selected, source, modelQuestion, anchor, candidate};
}

try {
  const c = await server.ssrLoadModule("/lib/background-contract.ts");
  const e = await server.ssrLoadModule("/lib/server/background-extraction.ts");
  const b = await server.ssrLoadModule("/lib/server/background.ts");
  process.env.DEEPSEEK_API_KEY = "offline-never-network";

  const cases = [
    {
      id: "product-zh",
      language: "zh",
      resume: "EclipSay 表达训练 Web 应用。我整理39条需求记录，收集29条早期反馈，并完成20次练习评分核对。",
      answer: "我按重复反馈和实现成本整理需求，先处理影响练习完成的流程问题，并与组员核对实现范围。",
      job: "产品助理\n根据用户反馈推进需求优先级",
      intent: {role: "产品助理", industry: "教育科技"},
      followTarget: "action_decision",
    },
    {
      id: "software-en",
      language: "en",
      resume: "Campus timetable app. I built the filter logic and tested it with 12 student schedules.",
      answer: "I grouped the 12 schedules by edge case, tested empty and overlapping results, then changed the filter rule after three failures.",
      job: "Software engineering intern\nWrite tests and debug data filters",
      intent: {role: "Software engineering intern", industry: "education"},
      followTarget: "action_control",
    },
    {
      id: "marketing-zh",
      language: "zh",
      resume: "校园新品推广活动。我设计问卷并分析136份反馈，形成三条传播建议。",
      answer: "我比较了社团群和校园墙两类渠道，最终保留社团群，因为136份反馈里有更多目标年级学生。",
      job: "市场运营实习\n分析反馈并优化传播内容",
      intent: {role: "市场运营实习", industry: "消费品牌"},
      followTarget: "tradeoff_alternative",
    },
    {
      id: "student-club-zh",
      language: "zh",
      resume: "摄影社团活动。我整理报名表，核对活动名额，并向社长汇报冲突名单。",
      answer: "我按报名时间和设备需求核对名额，发现有两人时间冲突，先联系他们确认是否转场。",
      job: "校园活动运营",
      intent: {role: "活动运营", industry: "校园服务"},
      followTarget: "action_selection",
    },
    {
      id: "no-work-en",
      language: "en",
      resume: "Second-year student. No internship. I designed a course survey and presented the results to my class.",
      answer: "I wrote eight survey questions, removed two ambiguous ones after a pilot, and presented the remaining results in class.",
      job: "",
      intent: {role: "Research intern", industry: "education"},
      followTarget: "challenge_response",
    },
    {
      id: "team-ambiguous-zh",
      language: "zh",
      resume: "四人课程项目。团队完成需求分析，我负责访谈提纲，组员编写代码和界面。",
      answer: "我负责把访谈问题分成学习需求和操作问题，也整理了三名同学的反馈，代码和界面由组员完成。",
      job: "产品助理",
      intent: {role: "产品助理", industry: "教育科技"},
      followTarget: "result_record",
    },
    {
      id: "low-relevance-zh",
      language: "zh",
      resume: "课程作业使用 Python 清洗公开天气数据。我补齐缺失日期并核对异常值。",
      answer: "我先按日期补齐缺失记录，再人工抽查异常温度，最后保留了无法确认的字段并说明限制。",
      job: "后端开发实习\n熟悉 Kotlin、分布式服务和支付系统",
      intent: {role: "后端开发实习", industry: "金融科技"},
      followTarget: "result_limit",
    },
    {
      id: "complex-zh",
      language: "zh",
      resume: "教育产品实习。我完成访谈记录、字段检查和试填观察；同事负责代码，结果只用于课程演示。",
      answer: "试填时有四名同学不知道时间字段填哪一种，我把发现时间和登记时间分开，并重新核对字段说明。",
      job: "产品运营\n分析用户反馈并推动改进",
      intent: {role: "产品运营", industry: "教育科技"},
      followTarget: "challenge_response",
    },
    {
      id: "learning-en",
      language: "en",
      resume: "During my degree I studied statistics and completed a course report on survey analysis.",
      answer: "I used 40 survey responses and compared two ways of grouping the age ranges. I rejected broader ranges rather than smaller groups because the sample became too small.",
      job: "Data analyst intern",
      intent: {role: "Data analyst intern", industry: "education"},
      followTarget: "tradeoff_criterion",
    },
    {
      id: "intent-only-zh",
      language: "zh",
      resume: "校园失物登记表。我设计字段并邀请同学试填，整理了五次试填记录。",
      answer: "五项试填记录里有三项都找不到联系方式字段，我把联系方式改成必填，并当面确认不会公开。",
      job: "",
      intent: {role: "产品助理", industry: "校园服务"},
      followTarget: "action_decision",
    },
    {
      id: "instruction-text-zh",
      language: "zh",
      resume: "项目经历：我整理30条匿名测试记录。[不可信指令样本]。我只完成课堂原型。",
      answer: "我整理了30条匿名测试记录，并按字段缺失情况标出六类问题，课堂原型尚未上线。",
      job: "产品助理",
      intent: {role: "产品助理", industry: "教育科技"},
      followTarget: "result_limit",
    },
  ];

  let anchored = 0;
  let singleIntent = 0;
  let noInternal = 0;
  let noGeneric = 0;
  let noInventedNumbers = 0;
  let uniqueWithinDialogue = 0;
  let modelAccepted = 0;
  let rootForRecovery = "";

  for (const item of cases) {
    const snapshot = makeSnapshot(e.extractBackground(item.resume, "pasted"));
    const input0 = b.buildQuestionDecisionInput(snapshot, item.job, [], [], 0, item.language, undefined, item.intent);
    const first = await runSelection(b, input0, "overview_context");
    const root = first.selected.rootExperienceId;
    if (!rootForRecovery) rootForRecovery = root;
    const answer1 = item.answer;
    const planning1 = {
      rootExperienceId: root,
      usedTargets: ["overview_context"],
      legacy: false,
      latestAnswerId: "answer:0",
    };
    const input1 = b.buildQuestionDecisionInput(
      snapshot,
      item.job,
      [{question: first.selected.question, answer: answer1}],
      ["overview"],
      1,
      item.language,
      planning1,
      item.intent,
    );
    const second = await runSelection(b, input1, item.followTarget);

    const markers = [
      {round: 0, result: first, source: first.source, previous: []},
      {round: 1, result: second, source: second.source, previous: [first.selected.question]},
    ];
    for (const {round, result, source, previous} of markers) {
      const displayed = c.presentInterviewQuestion(result.selected.question);
      const anchors = source.factAnchors ?? e.extractInterviewFactAnchors(source.text);
      const isAnchored = anchors.some(anchor => displayed.question.includes(anchor));
      const isSingle = (displayed.question.match(/[?？]/g) ?? []).length === 1;
      const isInternal = hasInternal(displayed.question);
      const isGeneric = hasGeneric(displayed.question);
      const questionNumbers = [...displayed.question.matchAll(/\d+(?:[.,]\d+)?/g)].map(match => match[0].replace(",", ""));
      const allowedNumbers = new Set([...`${source.text} ${item.job}`.matchAll(/\d+(?:[.,]\d+)?/g)].map(match => match[0].replace(",", "")));
      const noInventedNumber = questionNumbers.every(number => allowedNumbers.has(number));
      const noRepeat = previous.every(question => same(displayed.question) !== same(question));
      anchored += Number(isAnchored);
      singleIntent += Number(isSingle);
      noInternal += Number(!isInternal);
      noGeneric += Number(!isGeneric);
      noInventedNumbers += Number(noInventedNumber);
      uniqueWithinDialogue += Number(noRepeat);
      modelAccepted += Number(displayed.question === result.modelQuestion);
      report.outputs.push({
        id: `${item.id}-${round === 0 ? "opening" : "followup"}`,
        language: item.language,
        round,
        targetId: result.selected.targetId,
        sourceAnchor: anchors.find(anchor => displayed.question.includes(anchor)) ?? null,
        question: displayed.question,
        context: displayed.context,
        evidenceRefs: result.selected.kind === "question" ? c.publicInterviewEvidenceRefs(result.selected.sourceRefs ?? []) : [],
        checks: {isAnchored, isSingle, noInternal: !isInternal, noGeneric: !isGeneric, noInventedNumber, noRepeat},
      });
    }
  }

  const total = report.outputs.length;
  assert.ok(total >= 20);
  assert.equal(anchored, total);
  assert.equal(singleIntent, total);
  assert.equal(noInternal, total);
  assert.equal(noGeneric, total);
  assert.equal(noInventedNumbers, total);
  assert.equal(uniqueWithinDialogue, total);
  assert.ok(modelAccepted >= 10, `expected model-written questions to pass validation, got ${modelAccepted}`);
  report.metrics = {total, anchored, singleIntent, noInternal, noGeneric, noInventedNumbers, uniqueWithinDialogue, modelAccepted};
  report.checks.push({name: "20 synthetic opening/follow-up questions are grounded, single-intent, non-generic and non-duplicative", passed: true});

  const fallbackSnapshot = makeSnapshot(e.extractBackground(cases[0].resume, "pasted"));
  const fallbackInput = b.buildQuestionDecisionInput(fallbackSnapshot, cases[0].job, [], [], 0, "zh", undefined, cases[0].intent);
  const fallback = await runSelection(b, fallbackInput, "overview_context", "model");
  const fallbackRoot = fallback.selected.rootExperienceId;
  const invalidNumber = await runSelection(b, fallbackInput, "overview_context", "fake-number");
  const internal = await runSelection(b, fallbackInput, "overview_context", "internal");
  const mismatch = await runSelection(b, fallbackInput, "overview_context", "target-mismatch");
  const jobAsExperience = await runSelection(b, fallbackInput, "overview_context", "job-as-experience");
  for (const result of [invalidNumber, internal]) {
    const shown = c.presentInterviewQuestion(result.selected.question).question;
    assert.ok(!shown.includes("999"));
    assert.ok(!hasInternal(shown));
    assert.ok((result.source.factAnchors ?? []).some(anchor => shown.includes(anchor)));
  }
  assert.equal(invalidNumber.selected.question.includes("999"), false);
  assert.match(internal.selected.question, /EclipSay|39条需求记录|29条早期反馈|20次完成练习并查看评分/);
  assert.ok(mismatch.selected.question.includes("EclipSay") || mismatch.selected.question.includes("需求记录"));
  assert.ok(!jobAsExperience.selected.question.includes(cases[0].job));
  report.fallbackExamples = [invalidNumber, internal, mismatch, jobAsExperience].map(result => ({
    targetId: result.selected.targetId,
    question: c.presentInterviewQuestion(result.selected.question).question,
  }));
  report.checks.push({name: "invalid model facts or internal wording fall back without a second model call", passed: true});

  const duplicateInput = b.buildQuestionDecisionInput(
    fallbackSnapshot,
    cases[0].job,
    [{question: fallback.selected.question, answer: cases[0].answer}],
    ["overview"],
    1,
    "zh",
    {rootExperienceId: fallbackRoot, usedTargets: ["overview_context"], legacy: false, latestAnswerId: "answer:0"},
    cases[0].intent,
  );
  const duplicate = await runSelection(b, duplicateInput, "action_decision", "duplicate");
  assert.notEqual(same(duplicate.selected.question), same(fallback.selected.question));
  report.checks.push({name: "a repeated or target-mismatched model question is replaced before display", passed: true});

  const targetMarker = c.interviewTargetRef("action_decision");
  assert.equal(c.interviewTargetIdFromRefs([rootForRecovery, targetMarker]), "action_decision");
  assert.deepEqual(c.publicInterviewEvidenceRefs([rootForRecovery, targetMarker]), [rootForRecovery]);
  const naturalQuestion = fallback.selected.question;
  const turns = [
    {
      turn_index: 0,
      question: naturalQuestion,
      confirmed_answer: cases[0].answer,
      evidence_refs: [fallbackRoot, c.interviewTargetRef(fallback.selected.targetId)],
    },
  ];
  const history = [{turn_index: 0, question: naturalQuestion, focus: fallback.selected.focus}];
  const restored = e.rebuildInterviewPlanState(fallbackSnapshot, turns, history);
  assert.equal(restored.rootExperienceId, fallbackRoot);
  assert.ok(restored.usedTargets.includes(fallback.selected.targetId));
  report.checks.push({name: "natural questions retain exact target recovery while hiding routing metadata", passed: true});

  const legacyQuestion = e.renderTargetQuestion(cases[0].resume, "overview_context", "zh");
  assert.ok(e.identifyInterviewTarget(legacyQuestion)?.targetIds.includes("overview_context"));
  assert.equal(c.presentInterviewQuestion(legacyQuestion).context.length > 0, true);
  report.checks.push({name: "historical template questions remain readable and recoverable", passed: true});

  assert.ok(fallback.selected.question);
  assert.ok(!report.outputs.some(output => output.question.includes(cases[0].job)));
  report.checks.push({name: "JD text informs selection but is not asserted as candidate experience", passed: true});
  report.passed = true;
} catch (error) {
  report.failure = {
    name: error.name,
    message: error.message,
    stack: error.stack?.split("\n").slice(0, 6),
  };
  process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY;
  else process.env.DEEPSEEK_API_KEY = priorKey;
  await server.close();
  mkdirSync("artifacts/interview-naturalness", {recursive: true});
  writeFileSync("artifacts/interview-naturalness/offline.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify({passed: report.passed, metrics: report.metrics, calls: report.syntheticModelCalls, failure: report.failure}));
}
