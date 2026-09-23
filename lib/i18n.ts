import type { PracticeMode, QuestionDifficulty } from "./practice-session";

export type Language = "zh" | "en";

export const LANGUAGES: Language[] = ["zh", "en"];

type FrameworkCopy = {
  title: string;
  steps: string[];
};

type ModeCopy = {
  name: string;
  description: string;
  flowLabel: string;
  startLabel: string;
  preparationHint: string;
  answerLabel: string;
  framework?: FrameworkCopy;
};

const MODE_COPY: Record<PracticeMode, Record<Language, ModeCopy>> = {
  impromptu: {
    zh: {
      name: "即兴表达",
      description: "围绕一个主题快速组织观点，把自己的想法讲清楚",
      flowLabel: "看到主题 → 组织表达 → 完成评分",
      startLabel: "开始即兴练习",
      preparationHint: "可以从「观点 · 原因 · 例子」开始组织",
      answerLabel: "开始回答",
      framework: { title: "推荐表达结构", steps: ["观点", "理由", "例子", "总结"] },
    },
    en: {
      name: "Impromptu Speaking",
      description: "Organize your opinion quickly and express it clearly around a topic",
      flowLabel: "Get a topic → structure → speak → score",
      startLabel: "Start impromptu practice",
      preparationHint: "Try structuring it as view, reason, and example",
      answerLabel: "Start speaking",
      framework: { title: "Suggested structure", steps: ["Point", "Reason", "Example", "Summary"] },
    },
  },
  concept: {
    zh: {
      name: "概念解释",
      description: "理解一个陌生概念，并尝试用简单的话解释清楚",
      flowLabel: "获得术语 → 查阅理解 → 解释 → 完成评分",
      startLabel: "开始概念练习",
      preparationHint: "允许查阅资料。理解后，请用自己的语言向完全不了解它的人解释。",
      answerLabel: "开始解释",
      framework: { title: "推荐表达结构", steps: ["定义", "通俗解释", "举例", "应用 / 边界"] },
    },
    en: {
      name: "Concept Explanation",
      description: "Understand an unfamiliar concept and explain it in clear language",
      flowLabel: "Get a term → review → explain → score",
      startLabel: "Start concept practice",
      preparationHint: "You may look things up. Explain it in your own words to someone who has never heard of it.",
      answerLabel: "Start explaining",
      framework: { title: "Suggested structure", steps: ["Definition", "Plain explanation", "Example", "Application / boundary"] },
    },
  },
  defense: {
    zh: {
      name: "模拟面试",
      description: "模拟真实求职面试，在连续追问中训练临场表达与应对能力",
      flowLabel: "进入面试 → 回答 → 5 轮连续追问",
      startLabel: "开始模拟面试",
      preparationHint: "先梳理真实经历中的背景、行动和结果，再组织回答",
      answerLabel: "开始回答",
    },
    en: {
      name: "Mock Interview",
      description: "Practice real job interviews and handle continuous follow-up questions",
      flowLabel: "Enter interview → answer → 5 follow-ups",
      startLabel: "Start mock interview",
      preparationHint: "Prepare the context, actions, and results from a real experience before answering",
      answerLabel: "Start answering",
    },
  },
};

const DIFFICULTY_COPY: Record<QuestionDifficulty, Record<Language, { label: string; description: string; stars: 1 | 2 | 3 }>> = {
  简单: {
    zh: { label: "简单", description: "熟悉主题，容易形成回答", stars: 1 },
    en: { label: "Easy", description: "Familiar topic that is easy to answer", stars: 1 },
  },
  普通: {
    zh: { label: "普通", description: "需要分析、举例和组织", stars: 2 },
    en: { label: "Normal", description: "Requires analysis, examples, and organization", stars: 2 },
  },
  困难: {
    zh: { label: "困难", description: "需要处理冲突、边界或质疑", stars: 3 },
    en: { label: "Hard", description: "Requires handling conflicts, trade-offs, or challenges", stars: 3 },
  },
};

const UI = {
  zh: {
    brandTitle: "即言",
    brandSubtitle: "",
    selectMode: "选择训练模式",
    practice: {
      loading: "正在准备练习…",
      exit: "退出练习",
      round: (round: number, total: number) => `第 ${round} / ${total} 轮`,
      aiFollowUp: "AI 动态追问",
      difficultySuffix: "难度",
      starLabel: (stars: number) => `${stars} 星难度`,
      conceptPrepTitle: "可以查阅资料，不限准备时间",
      conceptPrepBody: "当你认为已经理解这个概念后，再开始解释。请尽量使用自己的语言。",
      preparationTime: "准备时间",
      interviewFollowUpHint: "直接回应面试官的追问，补充具体细节",
      genericFollowUpHint: "围绕刚才的回答继续展开",
      requestingPermission: "正在请求权限…",
      answerFollowUp: "回答追问",
      changeConcept: "换一个概念",
      changeInterview: "换一道面试题",
      changeQuestion: "换一道题",
      recording: "正在录音 · 结束回答后显示转写结果",
      endAnswer: "结束回答",
      transcribing: "正在生成转写结果",
      transcribingFallback: "录音已经结束，请稍候…",
      recordedWithAudio: "录音完成",
      recordedWithoutAudio: "回答已结束",
      recordedHintWithAudio: "先试听录音，再检查自动识别的文字",
      recordedHintWithoutAudio: "请检查自动识别的文字，或重新录制",
      audioReview: "录音试听",
      audioUnsupported: "当前浏览器无法播放这段录音。",
      transcriptLabel: "语音转文字",
      transcriptPlaceholder: "没有识别到文字时，可以在这里手动补充。",
      transcriptManualPlaceholder: "当前浏览器无法处理录音，可以在这里手动输入。",
      recordingNotice: "录音保留在当前页面供试听；自动识别时会将录音发送给腾讯云语音识别服务。",
      retryRecognition: "重新识别",
      recordAgain: "重新录制",
      confirmContinue: "确认文字并继续",
      confirmHint: "确认后，AI 会结合完整对话生成下一次追问",
      saveAnswerHint: "本轮文字会保存为你的真实回答",
      recordOrEditHint: "请重新录制，或在转写框中补充文字后继续",
      feedbackNow: "正在整理本次反馈",
      interviewNext: "正在准备下一轮面试追问",
      generatingFollowUp: "正在根据你的回答生成追问",
      readingConversation: "AI 正在阅读完整对话，生成一个紧扣内容的问题",
      pleaseWait: "请稍候…",
      aiErrorTitle: "这次没有生成成功",
      regenerate: "重新生成",
      useFallback: "使用备用追问继续",
      noRecording: "这次没有生成可播放的录音，请重新录制。",
      micUnsupported: "当前浏览器不支持网页录音，请尝试使用最新版 Chrome 或 Edge。",
      micDenied: "没有获得麦克风权限。请在浏览器地址栏中允许麦克风后重试。",
      micNotFound: "没有检测到可用麦克风，请检查设备连接。",
      micError: "暂时无法启动麦克风，请检查浏览器权限后重试。",
      recorderError: "录音出现问题，请重新尝试。",
      stopError: "录音未能正常结束，但你仍可以检查转写文字或重新录制。",
      transcriptionUnsupported: "当前浏览器无法处理这段录音。录音已保留，你可以试听或重新录制。",
      transcriptionConversionFailed: "录音文件处理失败，请重新录制。原录音仍然保留，可以继续试听。",
      transcriptionFailed: "语音识别服务暂时不可用。录音已保留，你可以稍后重新识别。",
      transcribeStart: "正在处理录音…",
      retryingStatus: (attempt: number, max: number) => `语音识别请求失败，正在重新识别…（${attempt}/${max}）`,
      recognizing: "正在识别语音…",
      followUpError: "AI 暂时没有成功生成追问。",
      openingConcept: "本轮关键词",
      openingInterview: "面试问题",
      openingMain: "主问题",
      followUpLabel: (round: number) => `追问 ${round}`,
      prepareFollowUp: "准备回答这个追问",
      difficultyBadge: (label: string) => `${label}难度`,
    },
    feedback: {
      loading: "正在读取本次练习…",
      generating: "正在生成本次评分",
      analyzing: "AI 正在分析主回答和全部追问，请稍候…",
      errorTitle: "评分生成失败",
      regenerate: "重新生成评分",
      keepAnswer: "不需要重新完成训练，本次完整问答仍然保留。",
      completed: "AI 评分完成",
      score: "本次得分",
      summary: "AI 综合点评",
      dimensions: "四项能力评分",
      dimensionsSubtitle: "每项 25 分，共 100 分",
      strength: "做得不错",
      neutral: "本轮表现",
      emptyStrength: "暂未形成足够完整的回答，因此本轮没有识别出稳定的表达优势。",
      mainProblem: "最需改进",
      nextStep: "下一步这样练",
      conversation: "本轮完整对话",
      conversationSubtitle: (count: number) => `共 ${count} 轮，包含主问题和全部追问`,
      mainQuestion: "主问题",
      followUp: (round: number) => `追问 ${round}`,
      yourAnswer: "你的回答",
      emptyAnswer: "未形成有效回答",
      endPractice: "结束练习",
      tryAgain: "再来一题",
      tryAgainHint: "把这次最重要的改进动作带进下一轮。",
    },
  },
  en: {
    brandTitle: "EclipSay",
    brandSubtitle: "",
    selectMode: "Choose a training mode",
    practice: {
      loading: "Preparing your session…",
      exit: "Exit",
      round: (round: number, total: number) => `Round ${round} / ${total}`,
      aiFollowUp: "AI follow-up",
      difficultySuffix: "",
      starLabel: (stars: number) => `${stars} star difficulty`,
      conceptPrepTitle: "You may look things up — no time limit",
      conceptPrepBody: "Start only when you feel you understand the concept. Try to explain it in your own words.",
      preparationTime: "Preparation time",
      interviewFollowUpHint: "Answer the interviewer directly and add specific details",
      genericFollowUpHint: "Build on what you just said",
      requestingPermission: "Requesting permission…",
      answerFollowUp: "Answer",
      changeConcept: "Try another concept",
      changeInterview: "Try another question",
      changeQuestion: "Try another question",
      recording: "Recording · your transcript will appear after you stop",
      endAnswer: "End answer",
      transcribing: "Transcribing your answer",
      transcribingFallback: "Your recording has ended. Please wait…",
      recordedWithAudio: "Recording complete",
      recordedWithoutAudio: "Answer complete",
      recordedHintWithAudio: "Listen to the recording, then check the transcript",
      recordedHintWithoutAudio: "Check the transcript or record again",
      audioReview: "Audio review",
      audioUnsupported: "Your browser cannot play this recording.",
      transcriptLabel: "Transcript",
      transcriptPlaceholder: "If no text was recognized, you can add it here.",
      transcriptManualPlaceholder: "Your browser cannot process this audio. You can type your answer here.",
      recordingNotice: "The recording is kept on this page for review. Automatic transcription sends the audio to Tencent Cloud Speech Recognition.",
      retryRecognition: "Try again",
      recordAgain: "Record again",
      confirmContinue: "Confirm and continue",
      confirmHint: "After confirming, AI will use the full conversation to create the next follow-up",
      saveAnswerHint: "This answer will be saved as your final response",
      recordOrEditHint: "Record again or add text in the transcript box to continue",
      feedbackNow: "Preparing your feedback",
      interviewNext: "Preparing the next interview question",
      generatingFollowUp: "Generating a follow-up from your answer",
      readingConversation: "AI is reading the full conversation to create a question",
      pleaseWait: "Please wait…",
      aiErrorTitle: "This question could not be generated",
      regenerate: "Try again",
      useFallback: "Use a backup question",
      noRecording: "No playable recording was generated. Please record again.",
      micUnsupported: "This browser does not support web recording. Please use the latest Chrome or Edge.",
      micDenied: "Microphone permission was not granted. Please allow it in the browser address bar and try again.",
      micNotFound: "No microphone was detected. Please check your device.",
      micError: "Could not start the microphone. Please check browser permissions and try again.",
      recorderError: "Recording failed. Please try again.",
      stopError: "The recording did not end normally, but you can still check or edit the transcript.",
      transcriptionUnsupported: "This browser cannot process this recording. It is kept so you can review or record again.",
      transcriptionConversionFailed: "The recording could not be processed. It is still available for review.",
      transcriptionFailed: "Speech recognition is temporarily unavailable. The recording is kept so you can try again.",
      transcribeStart: "Processing recording…",
      retryingStatus: (attempt: number, max: number) => `Speech recognition failed. Retrying… (${attempt}/${max})`,
      recognizing: "Transcribing…",
      followUpError: "AI could not generate a follow-up question.",
      openingConcept: "This term",
      openingInterview: "Interview question",
      openingMain: "Main question",
      followUpLabel: (round: number) => `Follow-up ${round}`,
      prepareFollowUp: "Prepare your response.",
      difficultyBadge: (label: string) => label,
    },
    feedback: {
      loading: "Reading your session…",
      generating: "Generating your score",
      analyzing: "AI is analyzing your main answer and follow-ups. Please wait…",
      errorTitle: "Could not generate feedback",
      regenerate: "Generate again",
      keepAnswer: "You do not need to redo the practice. Your full conversation is saved.",
      completed: "AI feedback ready",
      score: "Total score",
      summary: "AI summary",
      dimensions: "Skill breakdown",
      dimensionsSubtitle: "25 points per skill, 100 points total",
      strength: "What went well",
      neutral: "This attempt",
      emptyStrength: "You did not yet form a complete answer, so no stable strength was identified.",
      mainProblem: "Key area to improve",
      nextStep: "Try this next",
      conversation: "Full conversation",
      conversationSubtitle: (count: number) => `${count} rounds, including the main question and all follow-ups`,
      mainQuestion: "Main question",
      followUp: (round: number) => `Follow-up ${round}`,
      yourAnswer: "Your answer",
      emptyAnswer: "No valid answer",
      endPractice: "End practice",
      tryAgain: "Try again",
      tryAgainHint: "Bring your most important improvement into the next round.",
    },
  },
};

const SCORING_NAMES: Record<PracticeMode, Record<Language, string[]>> = {
  impromptu: {
    zh: ["观点明确度", "结构清晰度", "论据充分度", "追问应对能力"],
    en: ["Clarity", "Structure", "Evidence", "Follow-up response"],
  },
  concept: {
    zh: ["理解准确度", "通俗解释能力", "例子恰当度", "理解稳定度"],
    en: ["Accuracy", "Clarity of explanation", "Use of examples", "Stability under follow-up"],
  },
  defense: {
    zh: ["回答质量", "结构与逻辑", "可信度与个人贡献", "追问应对"],
    en: ["Answer quality", "Structure & logic", "Credibility & ownership", "Follow-up response"],
  },
};

export function getScoringNames(mode: PracticeMode, language: Language) {
  return SCORING_NAMES[mode][language];
}

export function getModeCopy(mode: PracticeMode, language: Language) {
  return MODE_COPY[mode][language];
}

export function getDifficultyCopy(difficulty: QuestionDifficulty, language: Language) {
  return DIFFICULTY_COPY[difficulty][language];
}

export function getUi(language: Language) {
  return UI[language];
}
