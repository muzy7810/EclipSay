"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, LoaderCircle, LogOut, Mail, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Mode = "login" | "register" | "recover";
type User = { id: string; displayName: string };
type ApiEnvelope = { data?: unknown; error?: { code?: string; message?: string } };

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

function isMissingSession(failure: unknown) {
  return failure instanceof AccountError && ["AUTH_REQUIRED", "UNAUTHENTICATED"].includes(failure.code);
}

async function loadCurrentUser(signal: AbortSignal) {
  try { return await accountRequest("/api/me", signal); }
  catch (failure) {
    if (!isMissingSession(failure)) throw failure;
    try { await accountRequest("/api/auth/refresh", signal, {}); }
    catch (refreshFailure) {
      if (!(refreshFailure instanceof AccountError) || refreshFailure.code !== "AUTH_REFRESH_BUSY") throw refreshFailure;
      // Another instance owns the one-use refresh. Poll only its published
      // result, never submit another refresh with the old token.
      for (const milliseconds of [500, 750, 1000, 1500, 2000, 3000, 4000, 5000]) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
        if (signal.aborted) throw new AccountError("登录恢复已中断，请刷新页面重试。", "AUTH_REFRESH_PENDING");
        try { return await accountRequest("/api/me", signal); }
        catch (pollFailure) { if (!isMissingSession(pollFailure)) throw pollFailure; }
      }
      throw new AccountError("另一页面仍在恢复登录，请稍后刷新此页重新确认。", "AUTH_REFRESH_PENDING");
    }
    // Exactly one bounded refresh attempt. The opaque Cookie stays server-owned.
    return accountRequest("/api/me", signal);
  }
}

const modeLabels: Record<Mode, string> = { login: "登录", register: "注册", recover: "找回账号" };
const modeTitles: Record<Mode, string> = { login: "登录 EclipSay", register: "创建你的账号", recover: "找回你的账号" };

export default function AccountPage() {
  const [mode, setMode] = useState<Mode>("login");
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [pending, setPending] = useState(false);
  const [username, setUsername] = useState("");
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
  const [captchaRequired, setCaptchaRequired] = useState(false);
  const [captchaImage, setCaptchaImage] = useState("");
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [captchaExpiresAt, setCaptchaExpiresAt] = useState(0);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const operationRef = useRef<AbortController | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    mountedRef.current = true;
    let disposed = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 40_000);
    void loadCurrentUser(controller.signal).then((data) => {
      if (!controller.signal.aborted) setUser(readUser(data));
    }).catch((failure: unknown) => {
      if (disposed) return;
      if (controller.signal.aborted) { setError("暂时无法确认登录状态，你可以重新登录或稍后重试。"); return; }
      // A missing/expired session is the normal initial state of this page.
      if (isMissingSession(failure)) return;
      setError(failure instanceof AccountError ? failure.message : "登录信息暂时无法读取，请重试。");
    }).finally(() => {
      window.clearTimeout(timer);
      if (!disposed) setChecking(false);
    });
    return () => {
      mountedRef.current = false;
      disposed = true;
      controller.abort();
      window.clearTimeout(timer);
      operationRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!cooldownUntil) return;
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
      setRemaining(seconds);
      if (seconds === 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  function clearSensitiveFields() {
    setCode("");
    setPassword("");
    setConfirmation("");
    setShowPassword(false);
  }

  function clearCaptcha() {
    setCaptchaRequired(false);
    setCaptchaImage("");
    setCaptchaAnswer("");
    setCaptchaExpiresAt(0);
  }

  function selectMode(next: Mode) {
    if (busyRef.current || mode === next) return;
    setMode(next);
    setVerificationReady(false);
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
    if (busyRef.current || remaining > 0 || !emailRef.current?.reportValidity()) return;
    const normalizedEmail = email.trim();
    void runAction(async (signal) => {
      const data = await accountRequest("/api/auth/verification", signal, { email: normalizedEmail, purpose: mode === "register" ? "register" : "recover" }) as { sent?: unknown; retryAfter?: unknown } | undefined;
      if (!data || data.sent !== true) throw new AccountError("验证码暂时没有发送成功，请重试。");
      const seconds = typeof data.retryAfter === "number" && Number.isFinite(data.retryAfter) ? Math.max(1, Math.min(300, Math.ceil(data.retryAfter))) : 60;
      setEmail(normalizedEmail);
      setVerificationReady(true);
      setRemaining(seconds);
      setCooldownUntil(Date.now() + seconds * 1000);
      setNotice(mode === "recover" ? "如果该邮箱已注册，你会收到验证码，请检查收件箱和垃圾邮件。" : "验证码已发送，请查看邮箱；未找到时也请检查垃圾邮件。");
      setCode("");
      clearCaptcha();
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    if (mode !== "login") {
      if (!verificationReady) { sendVerification(); return; }
      if (password !== confirmation) { setError("两次输入的密码不一致，请重新确认。"); return; }
      const kinds = [/[A-Z]/, /[a-z]/, /\d/, /[^A-Za-z0-9]/].filter((pattern) => pattern.test(password)).length;
      if (password.length < 8 || password.length > 32 || kinds < 3) {
        setError("密码需为8–32位，并包含大写字母、小写字母、数字、符号中的至少三类。");
        return;
      }
    }
    void runAction(async (signal) => {
      if (mode === "recover") {
        const data = await accountRequest("/api/auth/recover", signal, { code, password }) as { recovered?: unknown } | undefined;
        if (!data || data.recovered !== true) throw new AccountError("密码暂时没有重置成功，请重试。");
        setUsername(email);
        setMode("login");
        setVerificationReady(false);
        clearSensitiveFields();
        setNotice("密码已重置，请使用新密码登录。");
        clearCaptcha();
        return;
      }
      const data = await accountRequest(mode === "login" ? "/api/auth/sign-in" : "/api/auth/sign-up", signal,
        mode === "login" ? { username: username.trim(), password } : { code, password }) as { user?: unknown } | undefined;
      const authenticated = readUser(data?.user);
      setUser(authenticated);
      clearSensitiveFields();
      setVerificationReady(false);
      clearCaptcha();
      setNotice(mode === "register" ? "账号已创建，你已登录。" : "登录成功。");
    });
  }

  function logout() {
    void runAction(async (signal) => {
      const data = await accountRequest("/api/auth/sign-out", signal, {}) as { signedOut?: unknown } | undefined;
      if (!data || data.signedOut !== true) throw new AccountError("暂时无法退出，请重试。");
      setUser(null);
      setMode("login");
      clearSensitiveFields();
      clearCaptcha();
      setNotice("你已退出登录。");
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

  return (
    <main className="ds-v1 min-h-screen px-5 pb-14 pt-5 sm:px-8 sm:pt-6">
      <div className="page-shell">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
          <Link href="/" className="inline-flex min-h-11 items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" aria-label="EclipSay首页">
            <span className="brand-mark">E</span><span className="text-lg font-semibold tracking-tight">EclipSay</span>
          </Link>
          <Link href="/" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <ArrowLeft aria-hidden="true" className="size-4" />返回训练
          </Link>
        </header>

        <section className="mx-auto mt-9 w-full max-w-md sm:mt-14" aria-labelledby="account-title">
          <div className="mb-6 flex items-center gap-2 text-sm font-medium text-primary"><ShieldCheck aria-hidden="true" className="size-5" />你的 EclipSay 账号</div>
          <div className="ds-card p-5 sm:p-7">
            {checking ? <><h1 id="account-title" className="sr-only">EclipSay账号</h1><div role="status" className="flex items-center gap-3 py-8 text-sm text-muted-foreground">{busyIcon}正在确认登录状态…</div></> : user ? (
              <>
                <span className="mb-5 inline-flex size-12 items-center justify-center rounded-xl bg-[var(--ds-success-subtle)] text-[var(--ds-success)]"><CheckCircle2 aria-hidden="true" className="size-6" /></span>
                <h1 id="account-title" className="break-words text-2xl font-semibold leading-8 tracking-tight">你好，{user.displayName}</h1>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">你已登录，可以返回首页继续练习。</p>
                <div className="mt-7 flex flex-col gap-3">
                  <Button asChild variant="outline" className="w-full"><Link href="/history">训练历史与游客记录导入</Link></Button>
                  <Button asChild className="w-full ds-primary-button"><Link href="/">返回训练<ArrowRight aria-hidden="true" className="size-4" /></Link></Button>
                  <Button type="button" variant="outline" className="w-full" disabled={pending} onClick={logout}>{pending ? busyIcon : <LogOut aria-hidden="true" className="size-4" />}{pending ? "正在退出…" : "退出登录"}</Button>
                </div>
              </>
            ) : (
              <>
                <nav aria-label="账号操作" className="mb-7 grid grid-cols-3 gap-1 rounded-lg bg-[var(--ds-surface-subtle)] p-1">
                  {(["login", "register", "recover"] as const).map((item) => <button key={item} type="button" aria-pressed={mode === item} disabled={pending} onClick={() => selectMode(item)} className={`min-h-11 rounded-md px-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${mode === item ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>{modeLabels[item]}</button>)}
                </nav>
                <h1 id="account-title" className="text-2xl font-semibold leading-8 tracking-tight">{modeTitles[mode]}</h1>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{mode === "login" ? "使用邮箱或用户名登录。" : mode === "register" ? "先验证邮箱，再设置登录密码。" : "验证注册时使用的邮箱，重新设置密码。"}</p>
                <form className="mt-6 space-y-5" onSubmit={submit} aria-busy={pending} aria-describedby={error ? "account-error" : undefined}>
                  {mode === "login" ? <div className="space-y-2"><label htmlFor="account-username" className="text-sm font-medium">邮箱或用户名</label><Input id="account-username" name="username" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} required disabled={pending} className="h-11" placeholder="请输入邮箱或用户名" /></div> : (
                    <div className="space-y-2">
                      <label htmlFor="account-email" className="text-sm font-medium">邮箱</label>
                      <Input ref={emailRef} id="account-email" name="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} required disabled={pending} readOnly={verificationReady} className="h-11" placeholder="请输入你的邮箱" />
                      {verificationReady ? <button type="button" className="min-h-9 rounded px-1 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50" disabled={pending} onClick={() => { setVerificationReady(false); clearSensitiveFields(); setError(""); setNotice(""); emailRef.current?.focus(); }}>更换邮箱</button> : null}
                    </div>
                  )}

                  {showVerificationFields ? <div className="space-y-2"><label htmlFor="account-code" className="text-sm font-medium">邮箱验证码</label><div className="flex items-start gap-2"><Input id="account-code" name="code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} required disabled={pending} className="h-11 flex-1" placeholder="6 位验证码" aria-describedby="account-code-hint" /><Button type="button" variant="outline" className="shrink-0 px-3" disabled={pending || remaining > 0} onClick={sendVerification}>{remaining > 0 ? `${remaining} 秒` : "重新发送"}</Button></div><p id="account-code-hint" className="text-xs leading-5 text-muted-foreground">请输入邮件中的6位验证码。</p></div> : null}

                  {mode === "login" || showVerificationFields ? <>
                    <div className="space-y-2">
                      <label htmlFor="account-password" className="text-sm font-medium">{mode === "recover" ? "新密码" : "密码"}</label>
                      <div className="relative"><Input id="account-password" name="password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? undefined : 8} maxLength={mode === "login" ? 128 : 32} required disabled={pending} className="h-11 pr-12" aria-describedby={mode === "login" ? undefined : "account-password-hint"} /><button type="button" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "隐藏密码" : "显示密码"} aria-pressed={showPassword} disabled={pending} className="absolute inset-y-0 right-0 inline-flex min-w-11 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">{showPassword ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}</button></div>
                      {mode !== "login" ? <p id="account-password-hint" className="text-xs leading-5 text-muted-foreground">8–32位，包含大写字母、小写字母、数字、符号中的至少三类。</p> : null}
                    </div>
                    {mode !== "login" ? <div className="space-y-2"><label htmlFor="account-password-confirmation" className="text-sm font-medium">再次输入密码</label><Input id="account-password-confirmation" name="password-confirmation" type={showPassword ? "text" : "password"} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" minLength={8} maxLength={32} required disabled={pending} className="h-11" /></div> : null}
                  </> : null}

                  <Button type="submit" className="w-full ds-primary-button" disabled={pending || (mode !== "login" && !verificationReady && remaining > 0)}>{pending ? busyIcon : mode !== "login" && !verificationReady ? <Mail aria-hidden="true" className="size-4" /> : null}{pending ? "正在处理…" : mode !== "login" && !verificationReady ? remaining > 0 ? `${remaining}秒后可重新发送` : "发送邮箱验证码" : mode === "login" ? "登录" : mode === "register" ? "创建账号并登录" : "确认重置密码"}</Button>
                  {mode === "login" ? <button type="button" disabled={pending} onClick={() => selectMode("recover")} className="mx-auto block min-h-10 rounded px-2 text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">忘记密码？找回账号</button> : null}
                </form>
              </>
            )}

            <div className="mt-5 space-y-3">
              <div className="space-y-3" aria-live="polite" aria-atomic="true">
                {error ? <p id="account-error" role="alert" className="rounded-lg border border-destructive/20 bg-[var(--ds-error-subtle)] px-3 py-2.5 text-sm leading-6 text-destructive">{error}</p> : null}
                {notice ? <p role="status" className="rounded-lg border border-[var(--ds-success)]/20 bg-[var(--ds-success-subtle)] px-3 py-2.5 text-sm leading-6 text-[var(--ds-success)]">{notice}</p> : null}
              </div>
              {captchaRequired ? <section aria-labelledby="account-captcha-title" className="rounded-lg border border-border bg-[var(--ds-surface-subtle)] p-4">
                <h2 id="account-captcha-title" className="text-sm font-semibold">完成图片验证</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">验证后，请重新提交刚才的操作。</p>
                {captchaImage ? <form className="mt-4 space-y-3" onSubmit={verifyCaptcha} aria-busy={pending}>
                  <Image src={captchaImage} alt="图片验证码" unoptimized width={288} height={96} className="h-24 max-w-full rounded-md border border-border bg-white object-contain" />
                  <label htmlFor="account-captcha-answer" className="block text-sm font-medium">图片中的字符</label>
                  <Input id="account-captcha-answer" name="captcha-answer" value={captchaAnswer} onChange={(event) => setCaptchaAnswer(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} minLength={4} maxLength={8} required disabled={pending} className="h-11" placeholder="请输入4–8个字符" />
                  <div className="flex flex-wrap gap-2"><Button type="submit" disabled={pending}>{pending ? busyIcon : null}确认图片验证</Button><Button type="button" variant="outline" disabled={pending} onClick={loadCaptcha}>换一张</Button></div>
                </form> : <Button type="button" variant="outline" disabled={pending} onClick={loadCaptcha} className="mt-4">{pending ? busyIcon : null}获取验证图片</Button>}
              </section> : null}
            </div>
          </div>
          {!user && !checking ? <p className="mt-5 text-center text-sm leading-6 text-muted-foreground">也可以<Link href="/" className="ml-1 rounded text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">继续以游客身份练习</Link>。</p> : null}
        </section>
      </div>
    </main>
  );
}
