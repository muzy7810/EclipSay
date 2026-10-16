import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  server: { middlewareMode: true, hmr: false },
});

try {
  const frameworks = await server.ssrLoadModule("/lib/frameworks/index.ts");
  const { CONCEPT_BANK_ZH } = await server.ssrLoadModule("/lib/concept-bank.ts");
  const { FRAMEWORK_LIBRARY, QUESTION_TYPES, ALL_FRAMEWORK_IDS } = frameworks;
  const { getConceptTypeMap, getConceptQuestionTypeId } = frameworks;

  const invalidFrameworks = [];
  for (const [id, framework] of Object.entries(FRAMEWORK_LIBRARY)) {
    const steps = framework.copy.zh.steps;
    if (framework.id !== id) invalidFrameworks.push(`${id}: id mismatch`);
    if (framework.mode !== "impromptu" && framework.mode !== "concept") invalidFrameworks.push(`${id}: invalid mode`);
    if (steps.length < 3 || steps.length > 5) invalidFrameworks.push(`${id}: step count ${steps.length}`);
    if (steps.some((step) => !step.label || !step.name || !step.instruction)) invalidFrameworks.push(`${id}: incomplete step`);
  }

  const invalidQuestionTypes = [];
  for (const [id, type] of Object.entries(QUESTION_TYPES)) {
    if (type.id !== id) invalidQuestionTypes.push(`${id}: id mismatch`);
    if (!ALL_FRAMEWORK_IDS.includes(type.recommendedFrameworkId)) invalidQuestionTypes.push(`${id}: missing recommended framework`);
    if (type.alternativeFrameworkIds.length < 1 || type.alternativeFrameworkIds.length > 2) invalidQuestionTypes.push(`${id}: invalid alternative count`);
    for (const frameworkId of type.alternativeFrameworkIds) {
      if (!ALL_FRAMEWORK_IDS.includes(frameworkId)) invalidQuestionTypes.push(`${id}: missing alternative ${frameworkId}`);
    }
  }

  const conceptMap = getConceptTypeMap("zh");
  const missingConceptTypes = CONCEPT_BANK_ZH
    .filter((item) => !(item.text.trim().toLocaleLowerCase() in conceptMap))
    .map((item) => item.text);
  // The reviewed unified bank intentionally permits general_concept as its
  // default. Validate the resolved type rather than requiring legacy overrides
  // for every new term; retain override coverage in the report for inspection.
  const invalidConceptTypes = CONCEPT_BANK_ZH
    .filter((item) => !Object.hasOwn(QUESTION_TYPES, getConceptQuestionTypeId(item.text, "zh")))
    .map((item) => item.text);

  const conceptTypeCounts = {};
  for (const item of CONCEPT_BANK_ZH) {
    const type = getConceptQuestionTypeId(item.text, "zh");
    const key = `${item.difficulty}:${type}`;
    conceptTypeCounts[key] = (conceptTypeCounts[key] ?? 0) + 1;
  }

  console.log(JSON.stringify({
    frameworks: Object.keys(FRAMEWORK_LIBRARY).length,
    questionTypes: Object.keys(QUESTION_TYPES).length,
    invalidFrameworks,
    invalidQuestionTypes,
    conceptBankTotal: CONCEPT_BANK_ZH.length,
    conceptMapTotal: Object.keys(conceptMap).length,
    defaultedConceptTypes: missingConceptTypes,
    invalidConceptTypes,
    conceptTypeCounts,
  }, null, 2));

  if (invalidFrameworks.length || invalidQuestionTypes.length || invalidConceptTypes.length) {
    process.exitCode = 1;
  }
} finally {
  await server.close();
}
