import type { Language } from "../i18n";
import type { Framework, FrameworkCopy, FrameworkId } from "./types";

const BASIC_FRAMEWORK_COPY_EN: Partial<Record<FrameworkId, FrameworkCopy>> = {
  prep: {
    name: "PREP",
    fullName: "Point → Reason → Example → Point",
    description: "State a clear position and support it with reasons and examples.",
    bestFor: "Opinion, yes/no, and trade-off topics",
    steps: [
      { label: "P", name: "Point", instruction: "State your main position in one sentence." },
      { label: "R", name: "Reason", instruction: "Focus on one or two of the most important reasons." },
      { label: "E", name: "Example", instruction: "Support the reason with a real scenario, experience, data, or case." },
      { label: "P", name: "Point", instruction: "Return to your position and close with one sentence." },
    ],
    example: "I believe... because... for example... so my conclusion is...",
  },
  what_so_what_now_what: {
    name: "What–So What–Now What",
    fullName: "What → So What → Now What",
    description: "Describe what is happening, explain why it matters, and discuss what should happen next.",
    bestFor: "Trends, changes, and emerging phenomena",
    steps: [
      { label: "1", name: "What", instruction: "Describe the phenomenon or change you observe." },
      { label: "2", name: "So What", instruction: "Explain why this phenomenon matters." },
      { label: "3", name: "Now What", instruction: "Explain what it means for people, organizations, or society." },
    ],
    example: "What is happening is... This matters because... So the next question is...",
  },
  cause_tree: {
    name: "Cause Tree",
    fullName: "Phenomenon → Cause 1 → Cause 2 → Cause 3 → Core Cause",
    description: "Break down several causes and converge on the most important one.",
    bestFor: "Why questions and explanations of social trends",
    steps: [
      { label: "1", name: "Phenomenon", instruction: "Describe the phenomenon you observe." },
      { label: "2", name: "Cause 1", instruction: "Name the most direct and obvious cause." },
      { label: "3", name: "Cause 2", instruction: "Add an environmental or group-level cause." },
      { label: "4", name: "Cause 3", instruction: "Look deeper for structural, cultural, or psychological causes." },
      { label: "5", name: "Core Cause", instruction: "Choose the cause you believe matters most." },
    ],
    example: "This happens first because... It is also related to... But I think the core cause is...",
  },  criteria_comparison: {
    name: "Criteria-Based Comparison",
    fullName: "Criteria → Option A → Option B → Judgment",
    description: "Choose criteria first, compare both options fairly, and then form a judgment.",
    bestFor: "Comparing two options or making a choice",
    steps: [
      { label: "1", name: "Criteria", instruction: "State the criteria you will use to compare the options." },
      { label: "2", name: "Option A", instruction: "Explain the strengths and costs of option A using the criteria." },
      { label: "3", name: "Option B", instruction: "Explain the strengths and costs of option B using the same criteria." },
      { label: "4", name: "Judgment", instruction: "Give your conclusion or describe the conditions for choosing each option." },
    ],
    example: "I would compare them by... Option A... Option B... Overall, I would choose...",
  },
  star: {
    name: "STAR",
    fullName: "Situation → Task → Action → Result",
    description: "Tell a complete experience through situation, task, action, and result.",
    bestFor: "Experience, story, and behavioral questions",
    steps: [
      { label: "S", name: "Situation", instruction: "Set the background and the specific situation." },
      { label: "T", name: "Task", instruction: "Explain what you needed to do or solve." },
      { label: "A", name: "Action", instruction: "Focus on what you personally did, not only what the team did." },
      { label: "R", name: "Result", instruction: "Explain the result, impact, and what you learned." },
    ],
    example: "The situation was... My task was... I specifically... The result was...",
  },
  definition_reason_example_boundary: {
    name: "Definition–Reason–Example–Boundary",
    fullName: "Definition → Reason → Example → Boundary/Counterexample",
    description: "Explain an abstract idea through your definition, reasoning, example, and boundary.",
    bestFor: "Meaning, values, and abstract concept questions",
    steps: [
      { label: "D", name: "Definition", instruction: "State your own definition or understanding of the idea." },
      { label: "R", name: "Reason", instruction: "Explain why you define or understand it this way." },
      { label: "E", name: "Example", instruction: "Use a concrete example to illustrate your definition." },
      { label: "B", name: "Boundary", instruction: "Explain what would not count or where the definition has limits." },
    ],
    example: "I understand this as... because... for example... but it would not include...",
  },
  problem_cause_solution: {
    name: "Problem–Cause–Solution",
    fullName: "Problem → Cause → Solution",
    description: "Define the problem, explain the cause, and propose a practical solution.",
    bestFor: "How-to, improvement, and problem-solving topics",
    steps: [
      { label: "P", name: "Problem", instruction: "Explain what the problem is and why it matters." },
      { label: "C", name: "Cause", instruction: "Identify the key cause of the problem." },
      { label: "S", name: "Solution", instruction: "Give a concrete and practical solution." },
      { label: "A", name: "Action", instruction: "Point to the first step that should be taken." },
    ],
    example: "The problem is... The main cause is... A practical solution is... The first step should be...",
  },
  deea: {
    name: "DEEA",
    fullName: "Definition → Explanation → Example → Application",
    description: "A foundational framework for explaining most common concepts.",
    bestFor: "General concepts and basic economics, business, or psychology ideas",
    steps: [
      { label: "D", name: "Definition", instruction: "Give the core definition in one sentence." },
      { label: "E", name: "Explanation", instruction: "Explain what it means in your own words." },
      { label: "E", name: "Example", instruction: "Give one concrete, everyday example." },
      { label: "A", name: "Application", instruction: "Explain where it is useful and what its boundaries are." },
    ],
    example: "Simply put, it means... In plain language... For example... It is used when...",
  },
  feynman: {
    name: "Feynman Framework",
    fullName: "One-Sentence Definition → Plain Language → Analogy/Example → Check Blind Spots",
    description: "Explain the idea as if the listener knows nothing about the field.",
    bestFor: "Abstract concepts, complex ideas, and technical terms",
    steps: [
      { label: "1", name: "One-Sentence Definition", instruction: "Explain what it is in one sentence without jargon." },
      { label: "2", name: "Plain-Language Explanation", instruction: "Assume the listener knows nothing and continue in everyday language." },
      { label: "3", name: "Analogy or Example", instruction: "Use something familiar or a real scenario to make it clear." },
      { label: "4", name: "Blind Spots", instruction: "Point out the most common misunderstanding or answer a likely question." },
    ],
    example: "In the simplest terms... You can think of it as... The easiest misunderstanding is...",
  },
  analogy: {
    name: "Analogy Framework",
    fullName: "Concept → Familiar Thing → Mapping → Limits of the Analogy",
    description: "Map an unfamiliar concept onto something familiar, then explain where the analogy breaks down.",
    bestFor: "Technical concepts and ideas that are hard to perceive directly",
    steps: [
      { label: "1", name: "Concept", instruction: "First say what the concept is." },
      { label: "2", name: "Analogy", instruction: "Choose something familiar that can serve as an analogy." },
      { label: "3", name: "Mapping", instruction: "Explain what each part of the analogy corresponds to." },
      { label: "4", name: "Boundary", instruction: "Explain where the analogy is not accurate." },
    ],
    example: "You can think of it as... Here... is like... However, the analogy does not fully explain...",
  },
  contrast: {
    name: "Contrast Framework",
    fullName: "Current Concept → Nearby Concept → Key Difference → Use Cases",
    description: "Clarify the concept by contrasting it with the idea it is most often confused with.",
    bestFor: "Confusable concepts, similar terms, and easily misunderstood ideas",
    steps: [
      { label: "A", name: "Current Concept", instruction: "Define the current concept first." },
      { label: "B", name: "Nearby Concept", instruction: "Name the concept it is most easily confused with." },
      { label: "D", name: "Key Difference", instruction: "Explain the most important difference between them." },
      { label: "U", name: "Use Cases", instruction: "Give an example of when each concept is used." },
    ],
    example: "It is often confused with... The first emphasizes... while the second emphasizes...",
  },
  mechanism: {
    name: "Mechanism Framework",
    fullName: "Input → Internal Mechanism → Output/Result → Why It Happens",
    description: "Explain not only what something is, but why and how it works.",
    bestFor: "Mechanisms, systems, algorithms, and economic phenomena",
    steps: [
      { label: "1", name: "Input", instruction: "Start with the conditions or inputs the system begins with." },
      { label: "2", name: "Mechanism", instruction: "Explain what happens internally and how the parts interact." },
      { label: "3", name: "Output", instruction: "Explain the result the process produces." },
      { label: "4", name: "Why", instruction: "Connect the mechanism to the result and explain why it happens." },
    ],
    example: "When... happens, the system... As a result... The key reason is...",
  },
};

export function getBasicFrameworkCopy(framework: Framework, language: Language): FrameworkCopy | undefined {
  if (language === "en" && BASIC_FRAMEWORK_COPY_EN[framework.id]) {
    return BASIC_FRAMEWORK_COPY_EN[framework.id];
  }
  return language === "en" ? (framework.copy.en ?? framework.copy.zh) : framework.copy.zh;
}