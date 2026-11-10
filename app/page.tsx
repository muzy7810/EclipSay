"use client";
import { useRouter } from "next/navigation";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, AudioLines, BookOpenText, Briefcase, FileText, Globe2, Presentation } from "lucide-react";
import { Button } from "@/components/ui/button";
import { nicknameError, nicknamePromptKey, profileRequest, type PublicProfile } from "@/lib/public-nickname";
import { AvatarBadge } from "@/components/avatar-settings";
import { useAuthState } from "@/components/auth-state-provider";
import { usePracticeOperation } from "@/hooks/use-practice-operation";
import { getModeCopy, getUi, type Language } from "@/lib/i18n";
import {
  MODE_CATALOG,
  createSession,
  saveSession,
  loadSession,
  isPracticeMode,
  requestGeneratedQuestion,
  type ModeProductConfig,
  type TrainingModeId,
} from "@/lib/practice-session";

import { loadIeltsSession } from "@/lib/ielts/session";
const modeIcons = {
  impromptu: AudioLines,
  concept: BookOpenText,
  defense: Briefcase,
  speech: Presentation,
  ielts: Globe2,
  thesis_defense: FileText,
};

function languageLabel(language: Language) {
  return language === "zh" ? "中文" : "EN";
}

export default function Home() {
  const router = useRouter();
  const t = getUi("zh");
  const { status, user, markAuthenticated } = useAuthState();
  const owner = user?.id;
  const [nicknamePromptOwner, setNicknamePromptOwner] = useState<string>();
  useEffect(() => {
    if (status !== "authenticated" || !owner) return;
    const key = nicknamePromptKey(owner);
    // Always read the persisted account nickname; the prompt dismissal only controls the hint.
    const controller = new AbortController();
    void profileRequest<PublicProfile>("/api/me", undefined, controller.signal).then((profile) => {
      if(controller.signal.aborted)return;
      markAuthenticated({id:owner,displayName:profile.displayName});
      if(!nicknameError(profile.displayName))return;
      try { if(localStorage.getItem(key))return; } catch { /* A missing preference never blocks the profile. */ }
      try { localStorage.setItem(key, "seen"); } catch { return; }
      setNicknamePromptOwner(owner);
    }).catch(() => { /* The account center can retry without blocking training. */ });
    return () => controller.abort();
  }, [owner, status, markAuthenticated]);
  const [trainingLanguages, setTrainingLanguages] = useState<Record<TrainingModeId, Language>>(() => Object.fromEntries(
    MODE_CATALOG.map((mode) => [mode.id, mode.defaultTrainingLanguage]),
  ) as Record<TrainingModeId, Language>);
  const [resumePath, setResumePath] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const language = sessionStorage.getItem("eclipsay:interview-language");
        if(language === "en" || language === "zh") setTrainingLanguages(current => ({...current,defense:language}));
      } catch { /* Language persistence is optional; entry remains usable. */ }
      const normal = loadSession(); const ielts = loadIeltsSession();
      setResumePath(ielts && ielts.phase !== "complete" ? "/ielts/practice" : normal && normal.stage !== "complete" ? "/practice" : null);
    },0);
    return () => window.clearTimeout(timer);
  }, []);
  const canTrain = status === "guest" || status === "authenticated";
  const startPendingRef = useRef(false);
  const operations = usePracticeOperation();
  const [startError, setStartError] = useState("");
  const [pendingMode, setPendingMode] = useState<TrainingModeId | null>(null);


  const basicModes = MODE_CATALOG.filter((mode) => mode.group === "basic");
  const specializedModes = MODE_CATALOG.filter((mode) => mode.group === "specialized");

  function setModeLanguage(modeId: TrainingModeId, language: Language) {
    setTrainingLanguages((current) => ({ ...current, [modeId]: language }));
    if(modeId === "defense") { try { sessionStorage.setItem("eclipsay:interview-language",language); } catch { /* Still carried in the entry URL. */ } }
  }

  async function startPractice(modeId: TrainingModeId) {
    if (!canTrain || startPendingRef.current) return;
    const mode = MODE_CATALOG.find((item) => item.id === modeId);
    if (!mode || mode.availability !== "available") return;

    if (modeId === "ielts") {
      router.push("/ielts/setup");
      return;
    }
    if (modeId === 'defense') {router.push(`/interview?language=${trainingLanguages[modeId]||'zh'}`);return;}
    if (!isPracticeMode(modeId)) return;

    const operation = operations.begin(45_000);
    if (!operation) return;
    startPendingRef.current = true;
    setPendingMode(modeId);
    setStartError("");
    const trainingLanguage = trainingLanguages[modeId] ?? mode.defaultTrainingLanguage;
    try {
      const generated = await requestGeneratedQuestion(modeId, trainingLanguage, undefined, operation.signal).catch((error) => {
        if (process.env.NODE_ENV === "development") console.error("question_generation_fallback", error);
        return undefined;
      });
      if (!operation.isCurrent()) return;
      saveSession(createSession(modeId, generated, trainingLanguage));
      router.push("/practice");
    } catch {
      if (operation.isCurrent()) setStartError("无法开始练习，请检查浏览器是否允许保存数据后重试。");
    } finally {
      operation.finish();
      startPendingRef.current = false;
      setPendingMode(null);
    }
  }

  function renderLanguageControl(mode: ModeProductConfig) {
    if (mode.supportedLanguages.length === 1) {
      return <span className={`inline-flex min-h-10 items-center rounded-lg border px-3 text-xs font-semibold ${mode.id === "ielts" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground"}`}>{languageLabel(mode.supportedLanguages[0])}</span>;
    }

    return (
      <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5 text-xs font-medium">
        {mode.supportedLanguages.map((language) => (
          <button
            key={language}
            type="button"
            disabled={mode.availability === "coming_soon"}
            onClick={() => setModeLanguage(mode.id, language)}
            aria-pressed={(trainingLanguages[mode.id] ?? mode.defaultTrainingLanguage) === language}
            className={`min-h-10 rounded-md px-3 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              (trainingLanguages[mode.id] ?? mode.defaultTrainingLanguage) === language
                ? "bg-primary text-primary-foreground"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {languageLabel(language)}
          </button>
        ))}
      </div>
    );
  }

  function renderModeCard(mode: ModeProductConfig) {
    const copy = getModeCopy(mode.id, "zh");
    const Icon = modeIcons[mode.id];
    const comingSoon = mode.availability === "coming_soon";
    const available = !comingSoon && (mode.id === "ielts" || isPracticeMode(mode.id));

    return (
      <article
        key={mode.id}
        onPointerDown={available ? (event) => {
          if (event.button !== 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
          const card = event.currentTarget;
          card.getAnimations().filter((animation) => animation.id === "card-press").forEach((animation) => animation.cancel());
          card.animate([
            { transform: "translateY(0) scale(1)", offset: 0 },
            { transform: "translateY(3px) scale(.975)", offset: .25 },
            { transform: "translateY(-3px) scale(1.005)", offset: .7 },
            { transform: "translateY(0) scale(1)", offset: 1 },
          ], { id: "card-press", duration: 360, easing: "ease-out" });
        } : undefined}
        className={`ds-card flex min-w-0 flex-col p-5 ${available ? "home-mode-interactive" : ""} ${comingSoon ? "bg-[var(--ds-surface-subtle)]" : ""}`}
      >
        <div className="flex items-start justify-between gap-4">
          <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${comingSoon ? "bg-[var(--ds-border)] text-[var(--ds-text-secondary)]" : "bg-[var(--ds-primary-subtle)] text-primary"}`}>
            <Icon className="size-5" />
          </span>
          {comingSoon ? <span className="text-xs font-medium text-muted-foreground">{t.comingSoon}</span> : null}
        </div>

        <h3 className="mt-3 text-xl font-semibold leading-7 tracking-tight text-foreground">{copy.name}</h3>
        <p className="mt-2 max-w-prose text-sm leading-7 text-muted-foreground">{copy.description}</p>

        <div className="mt-auto flex flex-col gap-3 pt-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-muted-foreground">{t.trainingLanguageLabel}</span>
            {renderLanguageControl(mode)}
          </div>
          <Button
            onClick={() => void startPractice(mode.id)}
            disabled={!available || !canTrain || pendingMode !== null}
            aria-busy={pendingMode === mode.id || undefined}
            size="default"
            className={`w-full ${available ? "ds-primary-button" : "bg-[var(--ds-border)] text-[var(--ds-text-secondary)]"}`}
          >
            {pendingMode === mode.id ? "正在准备题目…" : available ? copy.startLabel : t.comingSoon}
            {available && pendingMode !== mode.id ? <ArrowRight className="size-4" /> : null}
          </Button>
        </div>
      </article>
    );
  }

  return (
    <main className="ds-v1 home-page min-h-screen px-5 pb-16 pt-5 sm:px-8 sm:pb-20 sm:pt-6">
      {startError ? <p role="alert" className="mx-auto mb-4 max-w-6xl text-sm text-destructive">{startError}</p> : null}
      <div className="page-shell">
        <p role="status" className="sr-only">{pendingMode ? "正在准备题目，请稍候。" : ""}</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">开始表达训练</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">选择一个练习，围绕真实场景练习表达。</p>
        <section aria-label="开始使用" className="ds-card mt-5 flex min-h-[9rem] flex-col justify-start gap-2 px-4 py-3 sm:min-h-[5.5rem] sm:flex-row sm:items-center sm:justify-between">
          {status === "authenticated" && user ? <div className="flex min-h-12 min-w-0 items-center gap-3">
            <AvatarBadge key={user.id} owner={user.id} />
            <span className="break-words text-sm">你好，{nicknameError(user.displayName) ? "练习者" : user.displayName}</span>
          </div> : <p className="min-h-12 text-sm leading-6 text-muted-foreground">
            {status === "checking" ? "正在恢复使用身份…" : status === "guest" ? "游客记录仅保存在当前浏览器。" : status === "unavailable" ? "暂时无法确认使用身份，可以打开账号页重试。" : "登录保存训练记录，或先体验三轮练习。游客记录仅保存在当前浏览器。"}
          </p>}
          <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
            {canTrain ? <>
              {resumePath ? <Link href={resumePath} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline">继续上次未完成的训练</Link> : null}
              {status === "authenticated" ? <Link href="/account#nickname" className="inline-flex min-h-11 items-center text-sm text-primary underline">账号资料</Link> : <Link href="/history" className="inline-flex min-h-11 items-center text-sm text-primary underline">游客训练记录</Link>}
            </> : <>
              <Button asChild><Link href="/account">登录 / 注册</Link></Button>
              <Button asChild variant="outline"><Link href="/account#guest">游客体验</Link></Button>
            </>}
          </div>
        </section>
        <section className="mt-7" aria-label="表达训练">
          <div id="basic-training" className="scroll-mt-6">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold leading-7 tracking-tight text-foreground">{t.basicTraining}</h2>
              </div>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2 sm:gap-6">
              {basicModes.map((mode) => renderModeCard(mode))}
            </div>
          </div>

          <div className="mt-8">
            <div>
              <h2 className="text-xl font-semibold leading-7 tracking-tight text-foreground">{t.specializedTraining}</h2>
            </div>
            <div className="mt-5 grid gap-4 sm:gap-6 md:grid-cols-2">
              {specializedModes.map((mode) => renderModeCard(mode))}
            </div>
          </div>
        </section>
        {status === "authenticated" && owner && nicknamePromptOwner === owner ? <aside className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border bg-card px-4 py-2 text-sm">
          <p className="flex-1 basis-48">可以设置一个公开昵称，日后自愿加入训练榜时使用。</p>
          <Link href="/account#nickname" className="inline-flex min-h-11 items-center font-medium text-primary underline">设置昵称</Link>
          <Button variant="ghost" onClick={() => setNicknamePromptOwner(undefined)}>稍后</Button>
        </aside> : null}
      </div>
    </main>
  );
}
