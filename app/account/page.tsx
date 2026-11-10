"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Eye, EyeOff, LoaderCircle, LogOut, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { nicknameError, nicknamePromptKey } from "@/lib/public-nickname";
import { AuthWelcome } from "@/components/auth-welcome";
import welcomeStyles from "@/components/auth-welcome.module.css";
import { AvatarSettings } from "@/components/avatar-settings";
import { NicknameSettings } from "@/components/nickname-settings";
import { Input } from "@/components/ui/input";
import { useAuthState } from "@/components/auth-state-provider";

import { safeReturnPath } from "@/lib/entry-flow";
import { clearAccountSensitiveBrowserState } from "@/lib/auth-client";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PASSWORD_SPECIAL_CHARACTERS, passwordPolicyError } from "@/lib/password-policy";

type Mode = "login" | "register" | "recover";
type User = { id: string; displayName: string };
type ApiEnvelope = { data?: unknown; error?: { code?: string; message?: string } };
type FieldName = "nickname" | "username" | "email" | "code" | "password" | "confirmation";
type FieldErrors = Partial<Record<FieldName, string>>;
const ACCOUNT_FLOW_KEY = "eclipsay:account-flow:v1";
const fieldIds: Record<FieldName, string> = {
  nickname: "account-nickname",
  username: "account-username",
  email: "account-email",
  code: "account-code",
  password: "account-password",
  confirmation: "account-password-confirmation",
};

class AccountError extends Error {
  constructor(message: string, readonly code = "") { super(message); }
}

async function accountRequest(pathname: string, signal: AbortSignal, body?: Record<string, unknown>) {
  let response: Response;
  try {
    response = await fetch(pathname, {
      method: body ? "POST" : "GET",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal,
      ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new AccountError(signal.aborted ? "请求已中断或超时，请重试。" : "暂时无法连接，请检查网络后重试。");
  }
  let payload: ApiEnvelope;
  try { payload = await response.json() as ApiEnvelope; }
  catch { throw new AccountError("账号服务暂时不可用，请稍后重试。"); }
  if (!response.ok) {
    const safeMessage = typeof payload.error?.message === "string" && payload.error.message.length <= 240
      ? payload.error.message : "本次操作没有完成，请稍后重试。";
    throw new AccountError(safeMessage, payload.error?.code);
  }
  return payload.data;
}

function readUser(value: unknown): User {
  if (!value || typeof value !== "object") throw new AccountError("登录信息暂时无法读取，请重试。");
  const user = value as Partial<User>;
  if (typeof user.id !== "string" || !user.id || typeof user.displayName !== "string") {
    throw new AccountError("登录信息暂时无法读取，请重试。");
  }
  return { id: user.id, displayName: user.displayName || "EclipSay用户" };
}

const modeLabels: Record<Mode, string> = { login: "登录", register: "注册", recover: "找回账号" };
const modeTitles: Record<Mode, string> = { login: "登录", register: "创建账号", recover: "找回账号" };
const modeDescriptions: Record<Mode, string> = {
  login: "继续你的表达训练。",
  register: "验证邮箱后，建立你的训练档案。",
  recover: "验证邮箱，设置一个新的登录密码。",
};

function emailFieldError(value: string) {
  const normalized = value.trim();
  if (!normalized) return "请输入邮箱地址。";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return "请输入有效的邮箱地址，例如 name@example.com。";
  return "";
}

export default function AccountPage() {
  const router = useRouter();
  const { status, user, error: authError, markAuthenticated, enterGuest, signOut } = useAuthState();
  const [mode, setMode] = useState<Mode>("login");
  const [pending, setPending] = useState(false);
  const [username, setUsername] = useState("");
  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [verificationReady, setVerificationReady] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [remaining, setRemaining] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (notice !== "你已退出登录。") return;
    const timer = window.setTimeout(() => setNotice(current => current === "你已退出登录。" ? "" : current), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [captchaImage, setCaptchaImage] = useState("");
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [captchaExpiresAt, setCaptchaExpiresAt] = useState(0);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [returnTarget, setReturnTarget] = useState("");
  const [welcome, setWelcome] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const operationRef = useRef<AbortController | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const flowRestoredRef = useRef(false);
  const checking = status === "checking";

  useEffect(() => {
    mountedRef.current = true;
    const targetTimer = window.setTimeout(() => {
      const next = new URLSearchParams(location.search).get("next");
      if (next) setReturnTarget(safeReturnPath(next));
    }, 0);
    return () => {
      mountedRef.current = false;
      window.clearTimeout(targetTimer);
      operationRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (status === "authenticated" && returnTarget && !welcome) {
      router.replace(returnTarget);
      router.refresh();
    }
  }, [returnTarget, router, status, welcome]);

  useEffect(() => {
    if (!cooldownUntil) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  useEffect(() => {
    if (status === "checking" || flowRestoredRef.current) return;
    const timer = window.setTimeout(() => {
      flowRestoredRef.current = true;
      if (status === "authenticated") {
        try { sessionStorage.removeItem(ACCOUNT_FLOW_KEY); } catch { /* Account state remains authoritative. */ }
        return;
      }
      try {
        const raw = sessionStorage.getItem(ACCOUNT_FLOW_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as { mode?: unknown; email?: unknown; verificationReady?: unknown; expiresAt?: unknown; cooldownUntil?: unknown };
        const valid = (saved.mode === "register" || saved.mode === "recover")
          && typeof saved.email === "string"
          && (!saved.email.trim() || !emailFieldError(saved.email))
          && typeof saved.verificationReady === "boolean"
          && typeof saved.expiresAt === "number" && saved.expiresAt > Date.now();
        if (!valid) {
          sessionStorage.removeItem(ACCOUNT_FLOW_KEY);
          return;
        }
        const savedCooldown = typeof saved.cooldownUntil === "number" && Number.isFinite(saved.cooldownUntil)
          ? Math.max(0, saved.cooldownUntil) : 0;
        setMode(saved.mode as "register" | "recover");
        setEmail(saved.email as string);
        setVerificationReady(saved.verificationReady === true);
        setCooldownUntil(savedCooldown);
        setRemaining(savedCooldown > Date.now() ? Math.ceil((savedCooldown - Date.now()) / 1000) : 0);
        if (saved.verificationReady) setNotice("已恢复邮箱验证步骤，请输入刚才收到的验证码。");
      } catch {
        try { sessionStorage.removeItem(ACCOUNT_FLOW_KEY); } catch { /* Ignore unavailable storage. */ }
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    if (status === "checking" || status === "authenticated") return;
    try {
      if (mode === "login") {
        sessionStorage.removeItem(ACCOUNT_FLOW_KEY);
        return;
      }
      sessionStorage.setItem(ACCOUNT_FLOW_KEY, JSON.stringify({
        mode,
        email,
        verificationReady,
        expiresAt: Date.now() + 10 * 60 * 1000,
        cooldownUntil,
      }));
    } catch {
      // The active form remains usable when Storage is unavailable.
    }
  }, [cooldownUntil, email, mode, status, verificationReady]);

  function clearSensitiveFields() {
    setCode("");
    setPassword("");
    setConfirmation("");
    setShowPassword(false);
  }

  function clearFieldError(field: FieldName) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function setFieldError(field: FieldName, message: string) {
    setFieldErrors((current) => ({ ...current, [field]: message }));
  }

  function clearCaptcha() {
    setCaptchaRequired(false);
    setCaptchaImage("");
    setCaptchaAnswer("");
    setCaptchaExpiresAt(0);
  }

  function selectMode(next: Mode) {
    if (busyRef.current || mode === next) return;
    try { sessionStorage.removeItem(ACCOUNT_FLOW_KEY); } catch { /* Form state still resets below. */ }
    setMode(next);
    setVerificationReady(false);
    setFieldErrors({});
    clearSensitiveFields();
    setError("");
    setNotice("");
    clearCaptcha();
  }

  async function runAction(action: (signal: AbortSignal) => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setPending(true);
    setError("");
    setNotice("");
    const controller = new AbortController();
    operationRef.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 40_000);
    try { await action(controller.signal); }
    catch (failure) {
      if (mountedRef.current) {
        setError(failure instanceof AccountError ? failure.message : "本次操作没有完成，请重试。");
        if (failure instanceof AccountError && ["AUTH_CAPTCHA_REQUIRED", "AUTH_CAPTCHA_INVALID"].includes(failure.code)) {
          setCaptchaRequired(true);
          if (failure.code === "AUTH_CAPTCHA_INVALID") {
            setCaptchaImage("");
            setCaptchaAnswer("");
            setCaptchaExpiresAt(0);
            setError("图片验证已失效，请重新获取验证图片后再试。");
          }
        }
      }
    } finally {
      window.clearTimeout(timer);
      busyRef.current = false;
      operationRef.current = null;
      if (mountedRef.current) setPending(false);
    }
  }

  function sendVerification() {
    if (busyRef.current || remaining > 0) return;
    const normalizedEmail = email.trim();
    const emailMessage = emailFieldError(normalizedEmail);
    if (emailMessage) {
      setFieldError("email", emailMessage);
      emailRef.current?.focus();
      return;
    }
    void runAction(async (signal) => {
      const data = await accountRequest("/api/auth/verification", signal, { email: normalizedEmail, purpose: mode === "register" ? "register" : "recover" }) as { sent?: unknown; retryAfter?: unknown } | undefined;
      if (!data || data.sent !== true) throw new AccountError("验证码暂时没有发送成功，请重试。");
      const seconds = typeof data.retryAfter === "number" && Number.isFinite(data.retryAfter) ? Math.max(1, Math.min(300, Math.ceil(data.retryAfter))) : 60;
      setEmail(normalizedEmail);
      setVerificationReady(true);
      setRemaining(seconds);
      setCooldownUntil(Date.now() + seconds * 1000);
      setNotice(mode === "recover" ? "已提交找回申请；仅已注册邮箱会收到邮件。当前由腾讯云认证服务代发，请检查收件箱和垃圾邮件。" : "验证码发送请求已受理，实际到达可能延迟。当前由腾讯云认证服务代发，请检查收件箱和垃圾邮件。");
      setCode("");
      clearCaptcha();
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    if (mode !== "login" && !verificationReady) {
      sendVerification();
      return;
    }
    const nextErrors: FieldErrors = {};
    if (mode === "register" && nicknameError(nickname)) nextErrors.nickname = nicknameError(nickname);
    if (mode === "login") {
      if (!username.trim()) nextErrors.username = "请输入邮箱或用户名。";
      if (!password) nextErrors.password = "请输入登录密码。";
    } else {
      if (!/^[0-9]{6}$/.test(code)) nextErrors.code = "请输入6位邮箱验证码。";
      const passwordMessage = passwordPolicyError(password);
      if (passwordMessage) nextErrors.password = passwordMessage;
      if (password !== confirmation) nextErrors.confirmation = "两次输入的密码不一致，请重新确认。";
    }
    if (Object.keys(nextErrors).length) {
      const firstInvalid = Object.keys(nextErrors)[0] as FieldName | undefined;
      if (firstInvalid) document.getElementById(fieldIds[firstInvalid])?.focus();
      setFieldErrors(nextErrors);
      setError("");
      return;
    }
    void runAction(async (signal) => {
      if (mode === "recover") {
        const data = await accountRequest("/api/auth/recover", signal, { code, password }) as { recovered?: unknown } | undefined;
        if (!data || data.recovered !== true) throw new AccountError("密码暂时没有重置成功，请重试。");
        setUsername(email);
        setMode("login");
        setVerificationReady(false);
        try { sessionStorage.removeItem(ACCOUNT_FLOW_KEY); } catch { /* Completed recovery no longer needs local flow state. */ }
        setFieldErrors({});
        clearSensitiveFields();
        setNotice("密码已重置，请使用新密码登录。");
        clearCaptcha();
        return;
      }
      const data = await accountRequest(mode === "login" ? "/api/auth/sign-in" : "/api/auth/sign-up", signal,
        mode === "login" ? { username: username.trim(), password } : { code, password, nickname: nickname.trim() }) as { user?: unknown; profileWarning?: string } | undefined;
      const authenticated = readUser(data?.user);
      clearAccountSensitiveBrowserState();
      if (mode === "register") setWelcome(true);
      markAuthenticated(authenticated);
      try { sessionStorage.removeItem(ACCOUNT_FLOW_KEY); } catch { /* Session transition already succeeded. */ }
      clearSensitiveFields();
      setVerificationReady(false);
      setFieldErrors({});
      clearCaptcha();
      setNotice(mode === "register" ? data?.profileWarning || "账号已创建，你已登录。" : "登录成功。");
      if (mode === "login") continueTraining();
    });
  }

  function continueTraining() {
    if (welcome && user) {
      try { localStorage.setItem(nicknamePromptKey(user.id), "seen"); } catch { /* Training remains available. */ }
    }
    router.replace(safeReturnPath(new URLSearchParams(location.search).get("next")));
    router.refresh();
  }

  function logout() {
    void runAction(async (signal) => {
      if (signal.aborted) throw new AccountError("退出请求已中断，请重试。");
      await signOut();
      setMode("login");
      setFieldErrors({});
      clearSensitiveFields();
      clearCaptcha();
      setNotice("你已退出登录。");
    });
  }

  function enterAsGuest() {
    void runAction(async (signal) => {
      // Explicit consent can leave a stale login; paid APIs still reject stale
      // credentials unless this normal sign-out has completed successfully.
      if (signal.aborted) throw new AccountError("切换游客身份的请求已中断，请重试。");
      await signOut();
      clearSensitiveFields();
      enterGuest();
      const target = safeReturnPath(new URLSearchParams(location.search).get("next"));
      router.replace(target.split("?")[0] === "/leaderboard" ? "/" : target);
      router.refresh();
    });
  }

  function loadCaptcha() {
    void runAction(async (signal) => {
      const data = await accountRequest("/api/auth/captcha", signal, {}) as { imageData?: unknown; expiresIn?: unknown } | undefined;
      if (!data || typeof data.imageData !== "string" || !/^data:image\/(gif|png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(data.imageData)
        || data.imageData.length > 200_000 || typeof data.expiresIn !== "number" || !Number.isFinite(data.expiresIn) || data.expiresIn <= 0) {
        throw new AccountError("验证图片暂时无法读取，请重新获取。");
      }
      setCaptchaImage(data.imageData);
      setCaptchaAnswer("");
      setCaptchaExpiresAt(Date.now() + Math.min(data.expiresIn, 600) * 1000);
    });
  }

  function verifyCaptcha(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    if (!captchaImage || captchaExpiresAt <= Date.now()) {
      setCaptchaImage("");
      setCaptchaAnswer("");
      setError("验证图片已过期，请重新获取。");
      return;
    }
    const answer = captchaAnswer.trim();
    if (answer.length < 4 || answer.length > 8) { setError("请输入图片中的4–8个字符。"); return; }
    void runAction(async (signal) => {
      const data = await accountRequest("/api/auth/captcha/verify", signal, { answer }) as { verified?: unknown } | undefined;
      if (!data || data.verified !== true) throw new AccountError("图片验证没有通过，请检查后重试。");
      clearCaptcha();
      setNotice("图片验证已完成，请重新提交刚才的操作。");
    });
  }

  const busyIcon = <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />;
  const showVerificationFields = mode !== "login" && verificationReady;
  const selectedModeTab: "login" | "register" = mode === "register" ? "register" : "login";
  const displayError = error || (status === "unavailable" ? authError : "");

  return (
    <main className={`ds-v1 account-page product-page ${!user ? welcomeStyles.entry : ""}`}>
      <div className="product-container">


        <div className={user ? "account-layout account-layout--member mx-auto grid w-full gap-7 product-container--narrow" : welcomeStyles.layout}>
          {!user ? <AuthWelcome /> : null}
        <section className={user ? "w-full min-w-0 mx-auto" : welcomeStyles.form} aria-labelledby="account-title">
          <div className={`account-card p-5 sm:p-7 ${user ? "account-card--member" : ""}`}>
            {checking ? <><h1 id="account-title" className="sr-only">EclipSay账号</h1><div role="status" className="flex min-h-56 items-center justify-center gap-3 text-sm text-muted-foreground">{busyIcon}正在确认登录状态…</div></> : user ? (
              <>
                <header className="product-heading"><h1 id="account-title">{welcome ? "账号已创建" : "账号中心"}</h1><p>已登录账号</p></header>
                {notice ? <p role="status" className="mt-3 text-sm">{notice}</p> : null}
                {displayError ? <p role="alert" className="mt-3 text-sm text-destructive">{displayError}</p> : null}
                <div className="mt-5"><NicknameSettings key={user.id} onContinue={welcome ? continueTraining : undefined} /></div>
                <AvatarSettings key={`avatar:${user.id}`} />
                {!welcome ? <>
                  <section className="account-data-links mt-6 flex flex-wrap items-start justify-between gap-3" aria-labelledby="account-data-links">
                    <div><h2 id="account-data-links" className="text-base font-semibold">数据与隐私</h2><p className="mt-1 text-sm text-muted-foreground">查看或下载账号学习数据，管理此浏览器的游客记录。</p></div>
                    <Button asChild variant="outline"><Link href="/account/data">我的数据</Link></Button>
                  </section>
                  <div className="account-actions mt-6 flex flex-wrap items-center gap-3 border-t pt-5">
                    <Button asChild className="ds-primary-button"><Link href="/">继续训练<ArrowRight aria-hidden="true" className="size-4" /></Link></Button>
                    <Button type="button" variant="ghost" disabled={pending} onClick={logout}>{pending ? busyIcon : <LogOut aria-hidden="true" className="size-4" />}{pending ? "正在退出…" : "退出登录"}</Button>
                  </div>
                </> : null}
              </>
            ) : (
              <>
                {returnTarget ? <div className="account-return-note"><ArrowLeft aria-hidden="true" className="size-4" /><p>{returnTarget.split("?")[0] === "/leaderboard" ? "每周训练榜仅向已登录账号开放。登录后会返回榜单。" : "登录或选择游客体验后，将返回刚才要访问的页面。"}</p></div> : null}
                {status === "guest" ? <div className="account-identity-note mb-5"><div><strong>当前以游客身份使用</strong><span>记录只保存在当前浏览器，不会自动同步到账号。</span></div></div> : null}
                <nav aria-label="账号操作" className="account-mode-tabs mb-6 grid grid-cols-2">
                  {(["login", "register"] as const).map((item) => <button key={item} type="button" data-active={selectedModeTab === item} aria-pressed={selectedModeTab === item} disabled={pending} onClick={() => selectMode(item)} className="account-mode-tab">{modeLabels[item]}</button>)}
                </nav>
                <div className="account-form-heading">
                  <h1 id="account-title" className="account-form-title">{modeTitles[mode]}</h1>
                  <p className="account-form-description">{modeDescriptions[mode]}</p>
                </div>
                <form id="account-form" className="account-form mt-6 space-y-5" onSubmit={submit} aria-busy={pending} aria-labelledby="account-title" aria-describedby={displayError ? "account-error" : undefined} noValidate>
                  {mode === "login" ? <div className="account-field"><label htmlFor="account-username" className="account-field-label">邮箱或用户名</label><Input id="account-username" name="username" value={username} onChange={(event) => { setUsername(event.target.value); clearFieldError("username"); }} onBlur={() => { if (!username.trim()) setFieldError("username", "请输入邮箱或用户名。"); }} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required disabled={pending} className="account-input" placeholder="name@example.com 或用户名" aria-invalid={Boolean(fieldErrors.username)} aria-describedby={fieldErrors.username ? "account-username-error" : undefined} />{fieldErrors.username ? <p id="account-username-error" className="account-field-error">{fieldErrors.username}</p> : null}</div> : (
                    <div className="account-field">
                      <div className="flex min-h-6 items-center justify-between gap-3">
                        <label htmlFor="account-email" className="account-field-label">邮箱</label>
                        {verificationReady ? <button type="button" className="account-inline-action" disabled={pending} onClick={() => { setVerificationReady(false); setCooldownUntil(0); setRemaining(0); setFieldErrors({}); clearSensitiveFields(); setError(""); setNotice(""); try { sessionStorage.removeItem(ACCOUNT_FLOW_KEY); } catch { /* Keep the active form usable. */ } emailRef.current?.focus(); }}>更换邮箱</button> : null}
                      </div>
                      <Input ref={emailRef} id="account-email" name="email" type="email" value={email} onChange={(event) => { setEmail(event.target.value); clearFieldError("email"); }} onBlur={() => { const message = emailFieldError(email); if (!email.trim() && !verificationReady) clearFieldError("email"); else if (message) setFieldError("email", message); else clearFieldError("email"); }} autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required disabled={pending} readOnly={verificationReady} className="account-input" placeholder="name@example.com" aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? "account-email-error" : undefined} />
                      {fieldErrors.email ? <p id="account-email-error" className="account-field-error">{fieldErrors.email}</p> : null}
                    </div>
                  )}

                  {mode === "register" ? <div className="account-field"><label htmlFor="account-nickname" className="account-field-label">昵称</label><Input id="account-nickname" name="nickname" value={nickname} onChange={event=>{setNickname(event.target.value);clearFieldError("nickname");}} autoComplete="nickname" maxLength={64} disabled={pending} required placeholder="设置你的训练昵称" aria-invalid={Boolean(fieldErrors.nickname)} aria-describedby={fieldErrors.nickname ? "account-nickname-hint account-nickname-error" : "account-nickname-hint"} /><p id="account-nickname-hint" className="account-field-hint">请勿使用邮箱或电话号码；账号中心可修改。</p>{fieldErrors.nickname ? <p id="account-nickname-error" role="alert" className="account-field-error">{fieldErrors.nickname}</p> : null}</div> : null}
                  {showVerificationFields ? <div className="account-field">
                    <label htmlFor="account-code" className="account-field-label">邮箱验证码</label>
                    <div className="account-code-row">
                      <Input id="account-code" name="code" value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); clearFieldError("code"); }} onBlur={() => { if (code && code.length !== 6) setFieldError("code", "请输入6位邮箱验证码。"); }} autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required disabled={pending} className="account-input min-w-0 flex-1" placeholder="6 位验证码" aria-invalid={Boolean(fieldErrors.code)} aria-describedby={`account-code-hint${fieldErrors.code ? " account-code-error" : ""}`} />
                      <Button type="button" variant="outline" className="account-secondary-button h-12 shrink-0 px-3" disabled={pending || remaining > 0} onClick={sendVerification}>{remaining > 0 ? `${remaining} 秒` : "重新发送"}</Button>
                    </div>
                    <p id="account-code-hint" className="account-field-hint">未收到时请先检查垃圾邮件，倒计时结束后可重发。</p>
                    {fieldErrors.code ? <p id="account-code-error" className="account-field-error">{fieldErrors.code}</p> : null}
                  </div> : null}

                  {mode === "login" || showVerificationFields ? <>
                    <div className="account-field">
                      <label htmlFor="account-password" className="account-field-label">{mode === "recover" ? "新密码" : "密码"}</label>
                      <div className="relative"><Input id="account-password" name="password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => { setPassword(event.target.value); clearFieldError("password"); if (mode !== "login") clearFieldError("confirmation"); }} onBlur={() => { if (mode === "login") { if (!password) setFieldError("password", "请输入登录密码。"); else clearFieldError("password"); } else if (password) { const message = passwordPolicyError(password); if (message) setFieldError("password", message); else clearFieldError("password"); } else clearFieldError("password"); }} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? undefined : PASSWORD_MIN_LENGTH} maxLength={mode === "login" ? 128 : PASSWORD_MAX_LENGTH} required disabled={pending} className="account-input pr-12" placeholder={mode === "login" ? "输入登录密码" : "设置至少 8 位密码"} aria-invalid={Boolean(fieldErrors.password)} aria-describedby={mode === "login" ? fieldErrors.password ? "account-password-error" : undefined : `account-password-hint${fieldErrors.password ? " account-password-error" : ""}`} /><button type="button" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "隐藏密码" : "显示密码"} aria-pressed={showPassword} disabled={pending} className="account-password-toggle">{showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}</button></div>
                      {mode !== "login" ? <p id="account-password-hint" className="account-field-hint">8–32位，以字母或数字开头；大小写字母、数字和符号至少满足三类。可用符号：{PASSWORD_SPECIAL_CHARACTERS}</p> : null}
                      {fieldErrors.password ? <p id="account-password-error" className="account-field-error">{fieldErrors.password}</p> : null}
                    </div>
                    {mode !== "login" ? <div className="account-field"><label htmlFor="account-password-confirmation" className="account-field-label">再次输入密码</label><Input id="account-password-confirmation" name="password-confirmation" type={showPassword ? "text" : "password"} value={confirmation} onChange={(event) => { setConfirmation(event.target.value); clearFieldError("confirmation"); }} onBlur={() => { if (confirmation && confirmation !== password) setFieldError("confirmation", "两次输入的密码不一致，请重新确认。"); else clearFieldError("confirmation"); }} autoComplete="new-password" minLength={PASSWORD_MIN_LENGTH} maxLength={PASSWORD_MAX_LENGTH} required disabled={pending} className="account-input" placeholder="再次输入密码" aria-invalid={Boolean(fieldErrors.confirmation)} aria-describedby={fieldErrors.confirmation ? "account-confirmation-error" : undefined} />{fieldErrors.confirmation ? <p id="account-confirmation-error" className="account-field-error">{fieldErrors.confirmation}</p> : null}</div> : null}
                  </> : null}

                  <div className="space-y-2 empty:hidden" aria-live="polite" aria-atomic="true">
                    {displayError ? <p id="account-error" className="account-feedback account-feedback-error">{displayError}</p> : null}
                    {notice ? <p role="status" className="account-feedback account-feedback-success">{notice}</p> : null}
                  </div>

                  {mode === "register" ? <p className="account-legal">注册即表示你已阅读并同意<Link href="/terms" className="mx-1 text-primary underline underline-offset-2">使用条款</Link>和<Link href="/privacy" className="mx-1 text-primary underline underline-offset-2">隐私说明</Link>。</p> : null}
                  <Button type="submit" className="account-primary-cta w-full ds-primary-button" disabled={pending || (mode !== "login" && !verificationReady && remaining > 0)}>{pending ? busyIcon : mode !== "login" && !verificationReady ? <Mail aria-hidden="true" className="size-4" /> : null}{pending ? "正在处理…" : mode !== "login" && !verificationReady ? remaining > 0 ? `${remaining}秒后可重新发送` : "发送邮箱验证码" : mode === "login" ? "登录" : mode === "register" ? "创建账号并登录" : "确认重置密码"}</Button>
                  {mode === "login" ? <button type="button" disabled={pending} onClick={() => selectMode("recover")} className="account-text-action">忘记密码？找回账号</button> : mode === "recover" ? <button type="button" className="account-text-action text-primary" onClick={() => selectMode("login")}>返回登录</button> : null}
                </form>
              </>
            )}

            <div className="mt-5 space-y-3">
              {captchaRequired ? <section aria-labelledby="account-captcha-title" className="rounded-lg border border-border bg-[var(--ds-surface-subtle)] p-4">
                <h2 id="account-captcha-title" className="text-sm font-semibold">完成图片验证</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">验证后，请重新提交刚才的操作。</p>
                {captchaImage ? <form className="mt-4 space-y-3" onSubmit={verifyCaptcha} aria-busy={pending}>
                  <Image src={captchaImage} alt="图片验证码" unoptimized width={288} height={96} className="h-24 max-w-full rounded-md border border-border bg-white object-contain" />
                  <label htmlFor="account-captcha-answer" className="block text-sm font-medium">图片中的字符</label>
                  <Input id="account-captcha-answer" name="captcha-answer" value={captchaAnswer} onChange={(event) => setCaptchaAnswer(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} minLength={4} maxLength={8} required disabled={pending} className="account-input" placeholder="请输入4–8个字符" />
                  <div className="flex flex-wrap gap-2"><Button type="submit" disabled={pending}>{pending ? busyIcon : null}确认图片验证</Button><Button type="button" variant="outline" disabled={pending} onClick={loadCaptcha}>换一张</Button></div>
                </form> : <Button type="button" variant="outline" disabled={pending} onClick={loadCaptcha} className="mt-4">{pending ? busyIcon : null}获取验证图片</Button>}
              </section> : null}
            </div>
            {!user && !checking ? <div className="account-guest-entry mt-5">
              <button id="guest" type="button" disabled={pending} onClick={enterAsGuest} className="account-guest-button">{pending ? "正在处理…" : "先以游客身份体验"}<ArrowRight aria-hidden="true" className="size-4" /></button>
              <p>无需注册，记录仅保存在当前浏览器。</p>
            </div> : null}
          </div>
        </section>
        </div>
      </div>
    </main>
  );
}
