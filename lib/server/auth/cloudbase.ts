const AUTHORIZED_ENV_ID = "fresh-bird-d9gul4kvh7a8b733f";
const PROVIDER_TIMEOUT_MS = 10_000;
const MAX_PROVIDER_BODY_BYTES = 64 * 1024;
const MAX_ACCESS_TOKEN_LENGTH = 4096;
const MAX_REFRESH_TOKEN_LENGTH = 128;

export class AuthError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export type SignInCredentials = {
  username: string;
  password: string;
  deviceId: string;
  captchaToken?: string;
};

export type SignInResult = {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
};

export type CurrentUser = {
  id: string;
  displayName: string;
  email?: string;
};

export type EmailVerificationRequest = {
  email: string;
  purpose: "signup" | "recovery";
  deviceId: string;
  captchaToken?: string;
};

export type EmailVerificationResult = {
  verificationId: string;
  expiresIn: number;
  isUser: boolean;
};

export type VerifiedEmailCode = {
  verificationToken: string;
  expiresIn: number;
};

export type EmailSignUpRequest = {
  email: string;
  password: string;
  verificationToken: string;
  deviceId: string;
  username?: string;
};

export type EmailPasswordResetRequest = Omit<EmailSignUpRequest, "username">;

export type CaptchaChallenge = {
  imageData: string;
  challengeToken: string;
  expiresIn: number;
};

export type VerifiedCaptcha = {
  captchaToken: string;
  expiresIn: number;
};

type ProviderObject = Record<string, unknown>;
type ProviderOperation = "sign-in" | "current-user" | "sign-out" | "send-email"
  | "verify-email" | "sign-up" | "reset-password" | "captcha-create"
  | "captcha-verify" | "refresh" | "revoke-all";

function providerUrl(pathname: string): string {
  if (process.env.CLOUDBASE_ENV_ID?.trim() !== AUTHORIZED_ENV_ID) {
    throw new AuthError(503, "AUTH_NOT_CONFIGURED", "账号服务尚未正确配置。", false);
  }
  // No caller-supplied host or redirect can receive credentials or user tokens.
  return `https://${AUTHORIZED_ENV_ID}.api.tcloudbasegateway.com${pathname}`;
}

function unavailable(): AuthError {
  return new AuthError(503, "AUTH_UNAVAILABLE", "账号服务暂时无法连接，请稍后重试。", true);
}

function invalidResponse(): AuthError {
  return new AuthError(502, "AUTH_PROVIDER_ERROR", "账号服务返回异常，请稍后重试。", true);
}

function authenticationRequired(): AuthError {
  return new AuthError(401, "AUTH_REQUIRED", "登录状态已失效，请重新登录。", false);
}

function isAccessToken(value: unknown): value is string {
  return typeof value === "string"
    && value.length > 0
    && value.length <= MAX_ACCESS_TOKEN_LENGTH
    && /^[A-Za-z0-9\-._~+/]+=*$/.test(value);
}

function isOpaqueToken(value: unknown, maximum = MAX_ACCESS_TOKEN_LENGTH): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maximum
    && /^[A-Za-z0-9\-._~+/]+=*$/.test(value);
}

function requireOpaqueToken(value: string): string {
  if (!isOpaqueToken(value)) {
    throw new AuthError(400, "AUTH_INVALID_REQUEST", "验证请求无效，请重新开始验证。", false);
  }
  return value;
}

function isExpiry(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647;
}

function sessionFromProvider(body: ProviderObject): SignInResult {
  if (body.token_type !== "Bearer" || !isAccessToken(body.access_token)
    || !isOpaqueToken(body.refresh_token, MAX_REFRESH_TOKEN_LENGTH) || !isExpiry(body.expires_in)) {
    throw invalidResponse();
  }
  return { accessToken: body.access_token, expiresIn: body.expires_in, refreshToken: body.refresh_token };
}

function safeDeviceId(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  if (!/^[A-Za-z0-9_-]{1,71}$/.test(value)) {
    throw new AuthError(400, "AUTH_INVALID_REQUEST", "登录请求无效。", false);
  }
  return value;
}

async function readProviderObject(response: Response, allowEmpty: boolean): Promise<ProviderObject> {
  if (!response.body) {
    if (allowEmpty) return {};
    throw invalidResponse();
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_PROVIDER_BODY_BYTES) {
        await reader.cancel();
        throw invalidResponse();
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  if (!text.trim() && allowEmpty) return {};
  let value: unknown;
  try { value = JSON.parse(text); }
  catch { throw invalidResponse(); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalidResponse();
  return value as ProviderObject;
}

function mapProviderError(status: number, body: ProviderObject, operation: ProviderOperation): AuthError {
  const rawCode = typeof body.code === "string" ? body.code
    : typeof body.error === "string" ? body.error : "";
  const code = rawCode.toLowerCase();
  if (code === "captcha_required") {
    return new AuthError(429, "AUTH_CAPTCHA_REQUIRED", "请先完成图片验证码。", true);
  }
  if (["invalid_captcha", "captcha_invalid", "captcha_expired", "captcha_used"].includes(code)
    || (operation === "captcha-verify" && code === "invalid_argument")) {
    return new AuthError(400, "AUTH_CAPTCHA_INVALID", "图片验证码错误或已过期，请重新验证。", false);
  }
  if (status === 429 || ["resource_exhausted", "invalid_status", "max_attempts_exceeded", "rate_limit_exceeded", "too_many_requests"].includes(code)) {
    return new AuthError(429, "AUTH_RETRY_LATER", "尝试次数过多或需要额外验证，请稍后重试。", true);
  }
  if (["verify-email", "sign-up", "reset-password"].includes(operation) && [
    "invalid_verification_code", "verification_code_expired", "expired_verification_code",
    "invalid_verification_token", "verification_expired", "code_expired",
  ].includes(code)) {
    return new AuthError(400, "AUTH_VERIFICATION_INVALID", "邮箱验证码错误、过期或已使用，请重新验证。", false);
  }
  if (code === "invalid_argument" && operation === "verify-email") {
    return new AuthError(400, "AUTH_VERIFICATION_INVALID", "邮箱验证码错误、过期或已使用，请重新验证。", false);
  }
  if (code === "invalid_argument" && ["sign-up", "reset-password"].includes(operation)) {
    return new AuthError(400, "AUTH_SUBMISSION_INVALID", "账号服务未接受本次提交，请检查填写信息。此错误不能确认验证码失效，请勿反复重发邮件。", false);
  }
  if (operation === "sign-up" && ["already_exists", "username_already_exists", "email_already_exists", "failed_precondition"].includes(code)) {
    return new AuthError(409, "AUTH_ACCOUNT_EXISTS", "此账号无法注册，请尝试登录或使用其他信息。", false);
  }
  if (["weak_password", "password_too_weak", "invalid_password"].includes(code) && operation !== "sign-in") {
    return new AuthError(400, "AUTH_PASSWORD_INVALID", "密码不符合账号服务要求，请使用更复杂的密码。", false);
  }
  if (operation === "send-email" && ["user_not_found", "not_found"].includes(code)) {
    return new AuthError(400, "AUTH_ACCOUNT_UNAVAILABLE", "当前账号无法进行此操作。", false);
  }
  if (operation === "sign-in" && (
    status === 401 || ["invalid_username_or_password", "invalid_credentials", "user_not_found"].includes(code)
  )) {
    return new AuthError(401, "AUTH_INVALID_CREDENTIALS", "用户名或密码不正确。", false);
  }
  if (operation !== "sign-in" && (
    status === 401 || body.error_code === 16 || [
      "invalid_token", "token_invalid", "token_expired", "invalid_access_token",
      "unauthenticated", "session_not_found", "user_not_found", "invalid_grant", "invalid_refresh_token",
    ].includes(code)
  )) return authenticationRequired();
  if (status === 403 || status === 501 || ["login_type_disabled", "unauthorized_client", "permission_denied", "provider_not_enabled", "unimplemented"].includes(code)) {
    return new AuthError(503, "AUTH_NOT_CONFIGURED", "账号服务当前不可用，请联系维护者。", false);
  }
  return invalidResponse();
}

async function providerRequest(
  pathname: string,
  operation: ProviderOperation,
  options: { method: "GET" | "POST" | "DELETE"; accessToken?: string; deviceId?: string; captchaToken?: string; body?: ProviderObject },
): Promise<ProviderObject> {
  const url = providerUrl(pathname);
  const headers = new Headers({ Accept: "application/json" });
  const deviceId = safeDeviceId(options.deviceId);
  if (deviceId) headers.set("x-device-id", deviceId);
  if (options.captchaToken !== undefined) headers.set("x-captcha-token", requireOpaqueToken(options.captchaToken));
  if (options.accessToken !== undefined) {
    if (!isAccessToken(options.accessToken)) throw authenticationRequired();
    headers.set("Authorization", `Bearer ${options.accessToken}`);
  }
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  let response: Response;
  let body: ProviderObject;
  try {
    response = await fetch(url, {
      method: options.method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    body = await readProviderObject(response, ["sign-out", "reset-password", "revoke-all"].includes(operation) && response.ok);
  } catch (error) {
    if (error instanceof AuthError) throw error;
    // Provider exceptions may contain response bodies, URLs, tokens or passwords.
    // Deliberately discard the original error instead of exposing it as a cause.
    throw unavailable();
  }
  if (!response.ok || body.error || body.code || (typeof body.error_code === "number" && body.error_code !== 0)) {
    throw mapProviderError(response.status, body, operation);
  }
  return body;
}

export async function signInWithPassword(credentials: SignInCredentials): Promise<SignInResult> {
  const body = await providerRequest("/auth/v1/signin", "sign-in", {
    method: "POST",
    deviceId: credentials.deviceId,
    captchaToken: credentials.captchaToken,
    body: { username: credentials.username, password: credentials.password },
  });
  return sessionFromProvider(body);
}

export async function getCurrentUser(accessToken: string, deviceId?: string): Promise<CurrentUser> {
  const body = await providerRequest("/auth/v1/user/me", "current-user", {
    method: "GET", accessToken, deviceId,
  });
  if (typeof body.sub !== "string" || !body.sub.trim() || body.sub.length > 128) throw invalidResponse();
  if (typeof body.status === "string" && body.status !== "ACTIVE") throw authenticationRequired();
  const displayName = typeof body.name === "string" && body.name.trim()
    ? body.name.trim().slice(0, 128)
    : typeof body.username === "string" && body.username.trim()
      ? body.username.trim().slice(0, 128) : "EclipSay用户";
  const email = typeof body.email === "string" && body.email.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) ? body.email : undefined;
  return { id: body.sub, displayName, ...(email ? { email } : {}) };
}

export async function signOut(accessToken: string, deviceId?: string): Promise<void> {
  await providerRequest("/auth/v1/user/signout", "sign-out", {
    method: "POST", accessToken, deviceId, body: {},
  });
}

export async function sendEmailVerification(request: EmailVerificationRequest): Promise<EmailVerificationResult> {
  if (request.purpose !== "signup" && request.purpose !== "recovery") {
    throw new AuthError(400, "AUTH_INVALID_REQUEST", "邮箱验证用途无效。", false);
  }
  const body = await providerRequest("/auth/v1/verification", "send-email", {
    method: "POST", deviceId: request.deviceId, captchaToken: request.captchaToken,
    body: {
      email: request.email,
      target: request.purpose === "signup" ? "ANY" : "USER",
      usage: request.purpose === "signup" ? "email" : "recovery",
    },
  });
  if (!isOpaqueToken(body.verification_id) || !isExpiry(body.expires_in)
    || (body.is_user !== undefined && typeof body.is_user !== "boolean")) throw invalidResponse();
  return { verificationId: body.verification_id, expiresIn: body.expires_in, isUser: body.is_user === true };
}

export async function verifyEmailCode(request: {
  verificationId: string; code: string; deviceId: string;
}): Promise<VerifiedEmailCode> {
  const body = await providerRequest("/auth/v1/verification/verify", "verify-email", {
    method: "POST", deviceId: request.deviceId,
    body: { verification_id: requireOpaqueToken(request.verificationId), verification_code: request.code },
  });
  if (!isOpaqueToken(body.verification_token) || !isExpiry(body.expires_in)) throw invalidResponse();
  return { verificationToken: body.verification_token, expiresIn: body.expires_in };
}

export async function signUpWithEmail(request: EmailSignUpRequest): Promise<SignInResult> {
  const body = await providerRequest("/auth/v1/signup", "sign-up", {
    method: "POST", deviceId: request.deviceId,
    body: {
      email: request.email, password: request.password,
      verification_token: requireOpaqueToken(request.verificationToken),
      ...(request.username === undefined ? {} : { username: request.username }),
    },
  });
  return sessionFromProvider(body);
}

export async function resetPasswordWithEmail(request: EmailPasswordResetRequest): Promise<void> {
  await providerRequest("/auth/v1/reset", "reset-password", {
    method: "POST", deviceId: request.deviceId,
    body: {
      email: request.email, new_password: request.password,
      verification_token: requireOpaqueToken(request.verificationToken),
    },
  });
}

export async function createCaptcha(deviceId: string): Promise<CaptchaChallenge> {
  const body = await providerRequest("/auth/v1/captcha/data", "captcha-create", {
    method: "POST", deviceId, body: {},
  });
  if (body.type !== "image" || typeof body.data !== "string"
    || !/^data:image\/(?:gif|png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(body.data)
    || !isOpaqueToken(body.token) || !isExpiry(body.expires_in)) throw invalidResponse();
  return { imageData: body.data, challengeToken: body.token, expiresIn: body.expires_in };
}

export async function verifyCaptcha(request: {
  challengeToken: string; key: string; deviceId: string;
}): Promise<VerifiedCaptcha> {
  const body = await providerRequest("/auth/v1/captcha/data/verify", "captcha-verify", {
    method: "POST", deviceId: request.deviceId,
    body: { token: requireOpaqueToken(request.challengeToken), key: request.key },
  });
  if (!isOpaqueToken(body.captcha_token) || !isExpiry(body.expires_in)) throw invalidResponse();
  return { captchaToken: body.captcha_token, expiresIn: body.expires_in };
}

export async function refreshSession(request: {
  refreshToken: string; deviceId: string;
}): Promise<SignInResult> {
  if (!isOpaqueToken(request.refreshToken, MAX_REFRESH_TOKEN_LENGTH)) throw authenticationRequired();
  const body = await providerRequest("/auth/v1/token", "refresh", {
    method: "POST", deviceId: request.deviceId,
    body: { grant_type: "refresh_token", refresh_token: request.refreshToken },
  });
  return sessionFromProvider(body);
}

export async function revokeAllDevices(accessToken: string, deviceId?: string): Promise<void> {
  await providerRequest("/auth/v1/user/revoke/all", "revoke-all", {
    method: "DELETE", accessToken, deviceId,
  });
}
