import type { Framework, FrameworkId } from "./types";

export const FRAMEWORK_LIBRARY: Record<FrameworkId, Framework> = {
  prep: {
    id: "prep",
    mode: "impromptu",
    copy: {
      zh: {
        name: "PREP",
        fullName: "Point → Reason → Example → Point",
        description: "适合快速表达立场，并用理由和例子完成论证。",
        bestFor: "观点论证型、是否题、利弊判断题",
        steps: [
          { label: "P", name: "Point｜明确观点", instruction: "先用一句话说明你的核心立场。" },
          { label: "R", name: "Reason｜解释理由", instruction: "聚焦 1—2 个最重要的原因，不要堆砌。" },
          { label: "E", name: "Example｜具体例子", instruction: "用真实场景、经历、数据或案例支撑理由。" },
          { label: "P", name: "Point｜收束观点", instruction: "回到最初观点，用一句话完成总结。" },
        ],
        example: "我认为……因为……例如……所以我的结论是……",
      },
    },
  },
  claim_reason_evidence: {
    id: "claim_reason_evidence",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Claim–Reason–Evidence",
        fullName: "Claim → Reason → Evidence → Conclusion",
        description: "比 PREP 更强调论证链条和证据支撑。",
        bestFor: "需要说服力的观点题、社会议题",
        steps: [
          { label: "C", name: "Claim｜提出主张", instruction: "明确说出你的核心判断。" },
          { label: "R", name: "Reason｜解释理由", instruction: "说明这个判断背后的逻辑。" },
          { label: "E", name: "Evidence｜提供证据", instruction: "补充案例、数据、经历或反例。" },
          { label: "C", name: "Conclusion｜完成结论", instruction: "回到主张，说明论证最终落在哪里。" },
        ],
        example: "我的主张是……这是因为……一个典型证据是……因此可以得出结论……",
      },
    },
  },
  pros_cons_judgment: {
    id: "pros_cons_judgment",
    mode: "impromptu",
    copy: {
      zh: {
        name: "正反权衡",
        fullName: "Pros → Cons → Judgment → Conclusion",
        description: "先看支持面，再看反对面，最后形成自己的判断。",
        bestFor: "争议性强、没有简单对错的问题",
        steps: [
          { label: "P", name: "Pros｜支持面", instruction: "先说明这个问题有哪些支持理由。" },
          { label: "C", name: "Cons｜反对面", instruction: "再说明有哪些反对理由或风险。" },
          { label: "J", name: "Judgment｜权衡", instruction: "给出你的判断标准，并说明为什么这样权衡。" },
          { label: "C", name: "Conclusion｜结论", instruction: "用一句话说明你的最终立场和适用条件。" },
        ],
        example: "支持它的理由是……反对它的理由是……如果以……为标准，我更倾向于……",
      },
    },
  },
  cause_tree: {
    id: "cause_tree",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Cause Tree",
        fullName: "现象 → 原因1 → 原因2 → 原因3 → 核心原因",
        description: "从多个角度拆解原因，最后收敛到最关键的原因。",
        bestFor: "为什么会发生、为什么越来越普遍",
        steps: [
          { label: "1", name: "现象｜描述现象", instruction: "先说明你观察到的现象是什么。" },
          { label: "2", name: "原因一｜直接原因", instruction: "说出最直接、最容易想到的原因。" },
          { label: "3", name: "原因二｜环境原因", instruction: "补充外部环境或群体层面的因素。" },
          { label: "4", name: "原因三｜更深原因", instruction: "再往深处看，寻找制度、文化或心理层面的因素。" },
          { label: "5", name: "核心｜收束判断", instruction: "从多个原因中指出你认为最关键的一项。" },
        ],
        example: "这个现象之所以出现，直接原因是……更深层还和……有关，但我认为最核心的是……",
      },
    },
  },
  individual_environment_system: {
    id: "individual_environment_system",
    mode: "impromptu",
    copy: {
      zh: {
        name: "个人–环境–系统",
        fullName: "Individual → Environment → System",
        description: "从个人、环境和系统结构三个层次分析社会现象。",
        bestFor: "社会现象、群体行为、公共议题",
        steps: [
          { label: "I", name: "Individual｜个人因素", instruction: "个人选择、认知或行为起了什么作用。" },
          { label: "E", name: "Environment｜环境因素", instruction: "家庭、同伴、组织或舆论环境有什么影响。" },
          { label: "S", name: "System｜系统因素", instruction: "制度、资源分配或社会结构如何塑造结果。" },
          { label: "J", name: "Judgment｜综合判断", instruction: "说明不同层次之间的关系和你的总体判断。" },
        ],
        example: "从个人层面看……从环境层面看……从系统层面看……三者共同造成了……",
      },
    },
  },
  five_whys: {
    id: "five_whys",
    mode: "impromptu",
    copy: {
      zh: {
        name: "5 Whys（简化版）",
        fullName: "现象 → 第一层原因 → 深层原因 → 根本原因",
        description: "用连续追问的方式找到更深层原因，但不强制回答五次。",
        bestFor: "原因分析、问题复盘、寻找根因",
        steps: [
          { label: "1", name: "现象｜描述问题", instruction: "先把要分析的现象说清楚。" },
          { label: "2", name: "第一层｜直接原因", instruction: "回答最直接的原因是什么。" },
          { label: "3", name: "深层｜继续追问", instruction: "继续追问这个原因为什么会出现。" },
          { label: "4", name: "根因｜找到关键", instruction: "说出你认为更根本的原因，并解释判断依据。" },
        ],
        example: "表面上看是因为……继续追问会发现……更根本的原因可能是……",
      },
    },
  },
  problem_cause_solution: {
    id: "problem_cause_solution",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Problem–Cause–Solution",
        fullName: "Problem → Cause → Solution",
        description: "先定义问题，再解释原因，最后给出解决方案。",
        bestFor: "如何减少、如何提高、如何改善类问题",
        steps: [
          { label: "P", name: "Problem｜定义问题", instruction: "说明问题是什么，以及它为什么值得解决。" },
          { label: "C", name: "Cause｜分析原因", instruction: "找出造成问题的关键原因。" },
          { label: "S", name: "Solution｜提出方案", instruction: "给出具体、可执行的解决方式。" },
          { label: "A", name: "Action｜行动重点", instruction: "指出最应该先做的一步。" },
        ],
        example: "这个问题主要表现为……核心原因在于……可以从……入手，其中最关键的是……",
      },
    },
  },
  problem_impact_solution: {
    id: "problem_impact_solution",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Problem–Impact–Solution",
        fullName: "Problem → Impact → Solution",
        description: "先说明问题的严重影响，再提出解决办法，适合说服听众行动。",
        bestFor: "需要强调紧迫性的公共问题、组织问题",
        steps: [
          { label: "P", name: "Problem｜指出问题", instruction: "直接说明问题是什么。" },
          { label: "I", name: "Impact｜说明影响", instruction: "解释问题会带来哪些具体影响。" },
          { label: "S", name: "Solution｜给出方案", instruction: "提出解决问题的主要办法。" },
          { label: "R", name: "Result｜预期结果", instruction: "说明执行后可能带来什么改变。" },
        ],
        example: "这个问题会造成……因此我们需要……如果这样做，结果是……",
      },
    },
  },
  goal_obstacle_action: {
    id: "goal_obstacle_action",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Goal–Obstacle–Action",
        fullName: "Goal → Obstacle → Action",
        description: "围绕目标、障碍和行动组织回答，适合行动方案类问题。",
        bestFor: "如何实现目标、如何推进计划",
        steps: [
          { label: "G", name: "Goal｜明确目标", instruction: "先说明我们真正想达到的结果。" },
          { label: "O", name: "Obstacle｜指出障碍", instruction: "说明实现目标时最大的阻力是什么。" },
          { label: "A", name: "Action｜提出行动", instruction: "给出跨过障碍的具体行动。" },
          { label: "C", name: "Check｜检验标准", instruction: "说明怎样判断行动是否有效。" },
        ],
        example: "我们的目标是……主要障碍是……因此需要……可以用……来判断是否有效。",
      },
    },
  },
  what_so_what_now_what: {
    id: "what_so_what_now_what",
    mode: "impromptu",
    copy: {
      zh: {
        name: "What–So What–Now What",
        fullName: "What → So What → Now What",
        description: "先描述现象，再解释意义，最后讨论下一步意味着什么。",
        bestFor: "趋势、变化、新现象分析",
        steps: [
          { label: "1", name: "What｜发生了什么", instruction: "先客观描述你观察到的现象或变化。" },
          { label: "2", name: "So What｜为什么重要", instruction: "解释这个现象为什么值得关注。" },
          { label: "3", name: "Now What｜接下来怎么办", instruction: "说明它对个人、组织或社会意味着什么。" },
        ],
        example: "现在正在发生的是……这件事重要在于……因此接下来更需要关注……",
      },
    },
  },
  scqa: {
    id: "scqa",
    mode: "impromptu",
    copy: {
      zh: {
        name: "SCQA",
        fullName: "Situation → Complication → Question → Answer",
        description: "从背景和变化切入，再提出核心问题并给出回答。",
        bestFor: "有明确背景变化、矛盾或冲突的问题",
        steps: [
          { label: "S", name: "Situation｜背景", instruction: "先交代大家熟悉的背景。" },
          { label: "C", name: "Complication｜变化", instruction: "说明出现了什么变化或冲突。" },
          { label: "Q", name: "Question｜核心问题", instruction: "把冲突收束成一个关键问题。" },
          { label: "A", name: "Answer｜回答", instruction: "给出你的核心回答和判断。" },
        ],
        example: "过去我们通常认为……但最近出现了……这引出一个问题……我的回答是……",
      },
    },
  },
  past_present_future: {
    id: "past_present_future",
    mode: "impromptu",
    copy: {
      zh: {
        name: "过去–现在–未来",
        fullName: "Past → Present → Future",
        description: "用时间轴梳理一个现象如何演变，以及未来可能走向哪里。",
        bestFor: "趋势演变、行业变化、长期现象",
        steps: [
          { label: "P", name: "Past｜过去", instruction: "说明过去的状态或主流做法。" },
          { label: "N", name: "Present｜现在", instruction: "描述当前发生了什么变化。" },
          { label: "F", name: "Future｜未来", instruction: "判断接下来可能朝什么方向发展。" },
          { label: "J", name: "Judgment｜判断", instruction: "给出你对这种变化的总体评价。" },
        ],
        example: "过去……现在……未来更可能……因此我认为……",
      },
    },
  },
  criteria_comparison: {
    id: "criteria_comparison",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Criteria-Based Comparison",
        fullName: "标准 → A 方案 → B 方案 → 综合判断",
        description: "先提出比较标准，再逐项比较，避免只凭感觉下结论。",
        bestFor: "两个选项的比较与选择",
        steps: [
          { label: "1", name: "Criteria｜比较标准", instruction: "先说明你准备从哪些维度比较。" },
          { label: "2", name: "Option A｜方案 A", instruction: "按标准说明 A 的优势和代价。" },
          { label: "3", name: "Option B｜方案 B", instruction: "按同一组标准说明 B 的优势和代价。" },
          { label: "4", name: "Judgment｜综合判断", instruction: "结合标准给出你的选择或条件化结论。" },
        ],
        example: "我会从……三个标准比较。A 的优势是……B 的优势是……综合来看……",
      },
    },
  },
  compare_contrast_conclusion: {
    id: "compare_contrast_conclusion",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Compare–Contrast–Conclusion",
        fullName: "共同点 → 差异 → 适用条件 → 结论",
        description: "先找共同点，再分析差异，最后给出结论。",
        bestFor: "比较两个概念、方法或现象",
        steps: [
          { label: "1", name: "共同点｜相似之处", instruction: "先说明两者有哪些共同点。" },
          { label: "2", name: "差异｜关键不同", instruction: "指出最重要的差异是什么。" },
          { label: "3", name: "条件｜各自适用", instruction: "说明它们分别在什么情况下更合适。" },
          { label: "4", name: "结论｜综合判断", instruction: "给出你的比较结论。" },
        ],
        example: "两者都……但最大的不同是……因此在不同场景下……",
      },
    },
  },
  tradeoff: {
    id: "tradeoff",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Trade-off Framework",
        fullName: "方案 A 优势/代价 → 方案 B 优势/代价 → 关键权衡 → 条件化结论",
        description: "不简单判断谁好谁坏，而是说明每个选择分别付出什么代价。",
        bestFor: "没有绝对正确答案的选择题",
        steps: [
          { label: "A", name: "Option A｜优势与代价", instruction: "说明选择 A 能得到什么，又会失去什么。" },
          { label: "B", name: "Option B｜优势与代价", instruction: "说明选择 B 能得到什么，又会失去什么。" },
          { label: "T", name: "Trade-off｜关键权衡", instruction: "指出最关键的取舍点。" },
          { label: "C", name: "Conclusion｜条件化结论", instruction: "说明在什么条件下你会选哪一边。" },
        ],
        example: "A 的收益是……代价是……B 相反……关键取决于……因此如果……我会选择……",
      },
    },
  },
  star: {
    id: "star",
    mode: "impromptu",
    copy: {
      zh: {
        name: "STAR",
        fullName: "Situation → Task → Action → Result",
        description: "用情境、任务、行动、结果完整讲清一段经历。",
        bestFor: "经历型、故事型、行为面试题",
        steps: [
          { label: "S", name: "Situation｜情境", instruction: "交代事情发生的背景和具体场景。" },
          { label: "T", name: "Task｜任务", instruction: "说明你当时需要完成什么或解决什么。" },
          { label: "A", name: "Action｜行动", instruction: "重点说你具体做了什么，而不只是团队做了什么。" },
          { label: "R", name: "Result｜结果", instruction: "说明结果、影响，以及你从中学到了什么。" },
        ],
        example: "当时的情况是……我的任务是……我具体做了……最后结果是……",
      },
    },
  },
  car: {
    id: "car",
    mode: "impromptu",
    copy: {
      zh: {
        name: "CAR",
        fullName: "Challenge → Action → Result",
        description: "比 STAR 更简洁，适合时间较短的口头经历表达。",
        bestFor: "简短经历、挑战与复盘",
        steps: [
          { label: "C", name: "Challenge｜挑战", instruction: "直接说明你遇到的挑战是什么。" },
          { label: "A", name: "Action｜行动", instruction: "说明你采取了哪些关键行动。" },
          { label: "R", name: "Result｜结果", instruction: "说明行动带来的结果和你的反思。" },
        ],
        example: "我遇到的挑战是……于是我……最后结果是……",
      },
    },
  },
  sar: {
    id: "sar",
    mode: "impromptu",
    copy: {
      zh: {
        name: "SAR",
        fullName: "Situation → Action → Result",
        description: "用最精简的结构讲清楚一段经历。",
        bestFor: "短回答、快速举例、经历补充",
        steps: [
          { label: "S", name: "Situation｜情境", instruction: "用一两句话交代背景。" },
          { label: "A", name: "Action｜行动", instruction: "说明你做了什么。" },
          { label: "R", name: "Result｜结果", instruction: "说明结果或影响。" },
        ],
        example: "当时的情况是……我做了……结果是……",
      },
    },
  },
  definition_reason_example_boundary: {
    id: "definition_reason_example_boundary",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Definition–Reason–Example–Boundary",
        fullName: "自己的定义 → 为什么 → 例子 → 边界/反例",
        description: "适合解释你对某个抽象概念或价值判断的理解。",
        bestFor: "什么才算、你如何理解、你认为什么是",
        steps: [
          { label: "D", name: "Definition｜自己的定义", instruction: "先说你对这个概念的理解和定义。" },
          { label: "R", name: "Reason｜解释原因", instruction: "说明为什么你会这样定义。" },
          { label: "E", name: "Example｜举例", instruction: "用具体例子说明你的定义。" },
          { label: "B", name: "Boundary｜边界/反例", instruction: "说明什么情况不算，或者这个定义有什么边界。" },
        ],
        example: "我理解的自律是……因为它……例如……但如果……可能就不算真正自律。",
      },
    },
  },
  point_elaboration_example_implication: {
    id: "point_elaboration_example_implication",
    mode: "impromptu",
    copy: {
      zh: {
        name: "Point–Elaboration–Example–Implication",
        fullName: "观点 → 展开 → 例子 → 意义",
        description: "从一个观点出发，逐层展开并说明它带来的意义。",
        bestFor: "观点解释、价值观表达、深入展开",
        steps: [
          { label: "P", name: "Point｜观点", instruction: "先说出你的核心观点。" },
          { label: "E", name: "Elaboration｜展开", instruction: "解释这个观点包含哪些层面的意思。" },
          { label: "E", name: "Example｜例子", instruction: "用具体场景说明这个观点。" },
          { label: "I", name: "Implication｜意义", instruction: "说明这个观点对现实有什么启发。" },
        ],
        example: "我认为……这意味着……例如……所以它对我们的启示是……",
      },
    },
  },
  deea: {
    id: "deea",
    mode: "concept",
    copy: {
      zh: {
        name: "DEEA",
        fullName: "Definition → Explanation → Example → Application",
        description: "概念解释的基础框架，适合大多数常见概念。",
        bestFor: "普通概念、基础经济/商业/心理概念",
        steps: [
          { label: "D", name: "Definition｜定义", instruction: "先用一句话给出概念的核心定义。" },
          { label: "E", name: "Explanation｜通俗解释", instruction: "用自己的话解释它到底是什么意思。" },
          { label: "E", name: "Example｜举例", instruction: "给出一个具体、生活化的例子。" },
          { label: "A", name: "Application｜应用/边界", instruction: "说明它在什么场景中有用，以及有什么边界。" },
        ],
        example: "简单来说，它是指……更通俗地说……例如……在实际中它常用来解释……",
      },
    },
  },
  feynman: {
    id: "feynman",
    mode: "concept",
    copy: {
      zh: {
        name: "Feynman Framework",
        fullName: "一句话定义 → 普通语言解释 → 类比/例子 → 检查盲点",
        description: "假装听众完全不了解这个领域，用最简单的话讲清楚。",
        bestFor: "抽象概念、复杂概念、专业术语",
        steps: [
          { label: "1", name: "一句话定义", instruction: "先不用术语，用一句话说出它是什么。" },
          { label: "2", name: "普通语言解释", instruction: "假设听众完全不懂，用日常语言继续解释。" },
          { label: "3", name: "类比/例子", instruction: "用熟悉的事物或真实场景帮助理解。" },
          { label: "4", name: "检查盲点", instruction: "指出最容易误解的地方，或者回答一个常见疑问。" },
        ],
        example: "如果用最简单的话说，它是……你可以把它想成……最容易误解的是……",
      },
    },
  },
  analogy: {
    id: "analogy",
    mode: "concept",
    copy: {
      zh: {
        name: "Analogy Framework",
        fullName: "概念 → 熟悉事物 → 对应关系 → 类比边界",
        description: "用熟悉的事物映射陌生概念，再说明类比哪里不完全准确。",
        bestFor: "技术概念、难以直接感知的概念",
        steps: [
          { label: "1", name: "Concept｜概念", instruction: "先说明这个概念是什么。" },
          { label: "2", name: "Analogy｜熟悉事物", instruction: "找一个听众熟悉的事物来类比。" },
          { label: "3", name: "Mapping｜对应关系", instruction: "说明类比中的各个部分分别对应什么。" },
          { label: "4", name: "Boundary｜类比边界", instruction: "指出这个类比在哪些地方不准确。" },
        ],
        example: "你可以把它想象成……其中……就像……不过这个类比不能完全说明……",
      },
    },
  },
  contrast: {
    id: "contrast",
    mode: "concept",
    copy: {
      zh: {
        name: "Contrast Framework",
        fullName: "当前概念 → 邻近概念 → 核心区别 → 使用场景",
        description: "通过与最容易混淆的概念对比，讲清楚当前概念的独特点。",
        bestFor: "易混淆概念、相近术语、容易望文生义的概念",
        steps: [
          { label: "A", name: "Current｜当前概念", instruction: "先定义当前概念。" },
          { label: "B", name: "Nearby｜邻近概念", instruction: "指出最容易和它混淆的另一个概念。" },
          { label: "D", name: "Difference｜核心区别", instruction: "说明两者最关键的区别。" },
          { label: "U", name: "Use｜使用场景", instruction: "举例说明分别在什么场景下使用。" },
        ],
        example: "它和……经常被混在一起，但前者强调……后者强调……所以……",
      },
    },
  },
  mechanism: {
    id: "mechanism",
    mode: "concept",
    copy: {
      zh: {
        name: "Mechanism Framework",
        fullName: "现象/输入 → 内部机制 → 输出/结果 → 为什么产生这个结果",
        description: "不只解释它是什么，还要解释它为什么会这样运作。",
        bestFor: "机制型概念、系统、算法、经济现象",
        steps: [
          { label: "1", name: "Input｜现象/输入", instruction: "先说明系统开始时有什么条件或输入。" },
          { label: "2", name: "Mechanism｜内部机制", instruction: "解释中间发生了什么，各部分如何相互作用。" },
          { label: "3", name: "Output｜输出/结果", instruction: "说明最终产生了什么结果。" },
          { label: "4", name: "Why｜解释因果", instruction: "把机制和结果连接起来，解释为什么会这样。" },
        ],
        example: "当……发生时，系统内部会……因此最后会出现……关键原因在于……",
      },
    },
  },
  first_principles: {
    id: "first_principles",
    mode: "concept",
    copy: {
      zh: {
        name: "First Principles",
        fullName: "复杂概念 → 拆成基本组成 → 解释各部分 → 重新组合",
        description: "把复杂概念拆到最基本的部分，再重新组合理解。",
        bestFor: "困难科技、商业、经济概念",
        steps: [
          { label: "1", name: "Complex｜复杂概念", instruction: "先说明要解释的复杂概念是什么。" },
          { label: "2", name: "Parts｜基本组成", instruction: "把它拆成几个最基本、最容易理解的组成部分。" },
          { label: "3", name: "Explain｜分别解释", instruction: "逐一说清每个部分的作用。" },
          { label: "4", name: "Rebuild｜重新组合", instruction: "再把它们组合起来，说明整体如何运作。" },
        ],
        example: "它看起来复杂，但可以拆成……三个部分：……把它们组合起来，就形成……",
      },
    },
  },
};

export const ALL_FRAMEWORK_IDS = Object.keys(FRAMEWORK_LIBRARY) as FrameworkId[];

export function getFramework(id: FrameworkId): Framework {
  return FRAMEWORK_LIBRARY[id];
}