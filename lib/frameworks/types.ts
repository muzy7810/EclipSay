import type { Language } from "../i18n";

export type Localized<T> = {
  zh: T;
  en?: T;
};

export type FrameworkMode = "impromptu" | "concept";

export type ImpromptuQuestionTypeId =
  | "opinion_argument"
  | "cause_analysis"
  | "problem_solution"
  | "trend_analysis"
  | "comparison_choice"
  | "experience_story"
  | "idea_deepening";

export type ConceptQuestionTypeId =
  | "general_concept"
  | "abstract_concept"
  | "confusable_concept"
  | "mechanism_concept";

export type QuestionTypeId = ImpromptuQuestionTypeId | ConceptQuestionTypeId;

export type FrameworkId =
  | "prep"
  | "claim_reason_evidence"
  | "pros_cons_judgment"
  | "cause_tree"
  | "individual_environment_system"
  | "five_whys"
  | "problem_cause_solution"
  | "problem_impact_solution"
  | "goal_obstacle_action"
  | "what_so_what_now_what"
  | "scqa"
  | "past_present_future"
  | "criteria_comparison"
  | "compare_contrast_conclusion"
  | "tradeoff"
  | "star"
  | "car"
  | "sar"
  | "definition_reason_example_boundary"
  | "point_elaboration_example_implication"
  | "deea"
  | "feynman"
  | "analogy"
  | "contrast"
  | "mechanism"
  | "first_principles";

export interface FrameworkStep {
  label: string;
  name: string;
  instruction: string;
}

export interface FrameworkCopy {
  name: string;
  fullName: string;
  description: string;
  bestFor: string;
  steps: FrameworkStep[];
  example: string;
}

export interface Framework {
  id: FrameworkId;
  mode: FrameworkMode;
  copy: Localized<FrameworkCopy>;
}

export interface QuestionTypeCopy {
  name: string;
  description: string;
}

export interface QuestionTypeDefinition {
  id: QuestionTypeId;
  mode: FrameworkMode;
  copy: Localized<QuestionTypeCopy>;
  recommendedFrameworkId: FrameworkId;
  alternativeFrameworkIds: FrameworkId[];
  generationHint: string;
}

export interface FrameworkSnapshot {
  id: FrameworkId;
  name: string;
  fullName: string;
  steps: FrameworkStep[];
}

export interface StepGuidance {
  stepLabel: string;
  prompt: string;
}

export function getFrameworkCopy(framework: Framework, language: Language): FrameworkCopy | undefined {
  return framework.copy[language];
}