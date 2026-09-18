"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { type Language } from "@/lib/i18n";

type LanguageContextValue = {
  language: Language;
  setLanguage: (language: Language) => void;
  feedbackLanguage: Language;
  setFeedbackLanguage: (language: Language) => void;
};

const LanguageContext = createContext<LanguageContextValue | null>(null);

const STORAGE_KEY = "eclipsay-language";

type StoredLanguage = {
  language: Language;
  feedbackLanguage: Language;
};

function readStoredLanguage(): StoredLanguage | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as StoredLanguage | null;
    if (parsed && (parsed.language === "zh" || parsed.language === "en")) {
      return {
        language: parsed.language,
        feedbackLanguage: parsed.feedbackLanguage === "en" || parsed.feedbackLanguage === "zh"
          ? parsed.feedbackLanguage
          : parsed.language,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguageState] = useState<Language>(() => readStoredLanguage()?.language ?? "zh");
  const [feedbackLanguage, setFeedbackLanguageState] = useState<Language>(() => readStoredLanguage()?.feedbackLanguage ?? "zh");

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ language, feedbackLanguage }));
  }, [language, feedbackLanguage]);

  function setLanguage(next: Language) {
    setLanguageState(next);
    setFeedbackLanguageState(next);
  }

  function setFeedbackLanguage(next: Language) {
    setFeedbackLanguageState(next);
  }

  return (
    <LanguageContext.Provider value={{ language, setLanguage, feedbackLanguage, setFeedbackLanguage }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useLanguage must be used within LanguageProvider");
  return context;
}