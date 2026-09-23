import type {
  ConceptQuestionTypeId,
  FrameworkId,
  ImpromptuQuestionTypeId,
  QuestionTypeDefinition,
  QuestionTypeId,
} from "./types";

export const QUESTION_TYPES: Record<QuestionTypeId, QuestionTypeDefinition> = {
  opinion_argument: {
    id: "opinion_argument",
    mode: "impromptu",
    copy: {
      zh: {
        name: "观点论证型",
        description: "围绕一个明确立场给出理由、证据和结论。",
      },
    },
    recommendedFrameworkId: "prep",
    alternativeFrameworkIds: ["claim_reason_evidence", "pros_cons_judgment"],
    generationHint: "生成一个需要用户明确表态并给出理由的开放问题，适合快速组织观点和论证。",
  },
  cause_analysis: {
    id: "cause_analysis",
    mode: "impromptu",
    copy: {
      zh: {
        name: "原因分析型",
        description: "解释某种现象为什么会出现，并从多个角度寻找原因。",
      },
    },
    recommendedFrameworkId: "cause_tree",
    alternativeFrameworkIds: ["individual_environment_system", "five_whys"],
    generationHint: "生成一个以“为什么”为核心的开放问题，让用户分析多个可能原因并形成核心判断。",
  },
  problem_solution: {
    id: "problem_solution",
    mode: "impromptu",
    copy: {
      zh: {
        name: "问题解决型",
        description: "围绕一个具体问题提出原因分析和可执行方案。",
      },
    },
    recommendedFrameworkId: "problem_cause_solution",
    alternativeFrameworkIds: ["problem_impact_solution", "goal_obstacle_action"],
    generationHint: "生成一个“如何减少、如何提高、如何改善”的问题，让用户提出具体行动方案。",
  },
  trend_analysis: {
    id: "trend_analysis",
    mode: "impromptu",
    copy: {
      zh: {
        name: "现象 / 趋势分析型",
        description: "观察一种正在发生的变化，并解释它的意义和走向。",
      },
    },
    recommendedFrameworkId: "what_so_what_now_what",
    alternativeFrameworkIds: ["scqa", "past_present_future"],
    generationHint: "生成一个需要分析新现象、新趋势或社会变化的开放问题，让用户说明现象、意义和判断。",
  },
  comparison_choice: {
    id: "comparison_choice",
    mode: "impromptu",
    copy: {
      zh: {
        name: "比较 / 选择型",
        description: "在多个选项之间建立比较标准，并给出选择或判断。",
      },
    },
    recommendedFrameworkId: "criteria_comparison",
    alternativeFrameworkIds: ["compare_contrast_conclusion", "tradeoff"],
    generationHint: "生成一个需要在两个方向、两个选择或两种做法之间比较和判断的问题。",
  },
  experience_story: {
    id: "experience_story",
    mode: "impromptu",
    copy: {
      zh: {
        name: "经历 / 故事型",
        description: "讲清楚一段真实经历中的情境、行动、结果和反思。",
      },
    },
    recommendedFrameworkId: "star",
    alternativeFrameworkIds: ["car", "sar"],
    generationHint: "生成一个“请讲一次……”的问题，让用户从真实经历中选择素材并完整叙述。",
  },
  idea_deepening: {
    id: "idea_deepening",
    mode: "impromptu",
    copy: {
      zh: {
        name: "解释观点 / 深入展开型",
        description: "解释一个抽象概念、价值判断或观点，并说明它的边界。",
      },
    },
    recommendedFrameworkId: "definition_reason_example_boundary",
    alternativeFrameworkIds: ["point_elaboration_example_implication"],
    generationHint: "生成一个“什么才算……”“你如何理解……”的问题，让用户解释观点并说明边界。",
  },
  general_concept: {
    id: "general_concept",
    mode: "concept",
    copy: {
      zh: {
        name: "普通概念",
        description: "日常生活中常见、可以用基础结构解释清楚的概念。",
      },
    },
    recommendedFrameworkId: "deea",
    alternativeFrameworkIds: ["feynman", "analogy"],
    generationHint: "选择一个日常生活中常见、理解门槛较低的概念，适合用定义、解释、例子和应用来讲解。",
  },
  abstract_concept: {
    id: "abstract_concept",
    mode: "concept",
    copy: {
      zh: {
        name: "抽象概念",
        description: "难以直接感知，需要用通俗语言或类比帮助理解的概念。",
      },
    },
    recommendedFrameworkId: "feynman",
    alternativeFrameworkIds: ["analogy", "deea"],
    generationHint: "选择一个抽象程度较高、容易让听众听不懂的概念，需要用通俗语言和类比解释。",
  },
  confusable_concept: {
    id: "confusable_concept",
    mode: "concept",
    copy: {
      zh: {
        name: "易混淆概念",
        description: "容易和相邻概念混在一起，需要通过对比讲清区别。",
      },
    },
    recommendedFrameworkId: "contrast",
    alternativeFrameworkIds: ["deea", "feynman"],
    generationHint: "选择一个容易与相邻概念混淆的术语，适合通过对比和边界说明来讲解。",
  },
  mechanism_concept: {
    id: "mechanism_concept",
    mode: "concept",
    copy: {
      zh: {
        name: "机制型概念",
        description: "需要解释内在机制、因果关系或运行过程的概念。",
      },
    },
    recommendedFrameworkId: "mechanism",
    alternativeFrameworkIds: ["first_principles", "deea"],
    generationHint: "选择一个需要解释输入、机制、输出和因果关系的概念，不能只停留在定义。",
  },
};

export const IMPROMPTU_QUESTION_TYPE_IDS: ImpromptuQuestionTypeId[] = [
  "opinion_argument",
  "cause_analysis",
  "problem_solution",
  "trend_analysis",
  "comparison_choice",
  "experience_story",
  "idea_deepening",
];

export const CONCEPT_QUESTION_TYPE_IDS: ConceptQuestionTypeId[] = [
  "general_concept",
  "abstract_concept",
  "confusable_concept",
  "mechanism_concept",
];

export function getQuestionType(id: QuestionTypeId): QuestionTypeDefinition {
  return QUESTION_TYPES[id];
}

export function getRecommendedFrameworkId(id: QuestionTypeId): FrameworkId {
  return QUESTION_TYPES[id].recommendedFrameworkId;
}