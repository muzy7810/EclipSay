export const DELIVERY_METRICS_VERSION = 1 as const;

export const SPEAKING_RATE_CONFIG = {
  zh: { slowBelow: 120, fastAbove: 220, unit: "chars_per_minute" as const },
  en: { slowBelow: 100, fastAbove: 180, unit: "words_per_minute" as const },
};

// V0.2 产品初始阈值，不代表医学或语言学诊断标准；后续应依据真实样本校准。
export const PAUSE_THRESHOLDS_MS = {
  natural: 300,
  noticeable: 800,
  long: 1500,
} as const;

export const FILLER_EXPRESSIONS = [
  "怎么说",
  "就是说",
  "我觉得",
  "那个",
  "就是",
  "然后",
  "嗯",
  "呃",
  "额",
  "um",
  "uh",
  "erm",
  "er",
] as const;

