const AUTHORIZED_ENV_ID = "fresh-bird-d9gul4kvh7a8b733f";
const PROVIDER_TIMEOUT_MS = 10_000;
const MAX_PROVIDER_BODY_BYTES = 64 * 1024;
const MAX_ACCESS_TOKEN_LENGTH = 4096;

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
};

export type SignInResult = {
  accessToken: string;
  expiresIn: number;
};

export type CurrentUser = {
  id: string;
  displayName: string;
};

type ProviderObject = Record<string, unknown>;
type ProviderOperation = "sign-in" | "current-user" | "sign-out";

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
  if (status === 429 || ["captcha_required", "resource_exhausted", "invalid_status", "max_attempts_exceeded"].includes(code)) {
    return new AuthError(429, "AUTH_RETRY_LATER", "尝试次数过多或需要额外验证，请稍后重试。", true);
  }
  if (operation === "sign-in" && (
    status === 401 || ["invalid_username_or_password", "invalid_credentials", "user_not_found"].includes(code)
  )) {
    return new AuthError(401, "AUTH_INVALID_CREDENTIALS", "用户名或密码不正确。", false);
  }
  if (operation !== "sign-in" && (
    status === 401 || body.error_code === 16 || [
      "invalid_token", "token_invalid", "token_expired", "invalid_access_token",
      "unauthenticated", "session_not_found", "user_not_found",
    ].includes(code)
  )) return authenticationRequired();
  if (status === 403 || status === 501 || ["login_type_disabled", "unauthorized_client", "permission_denied"].includes(code)) {
    return new AuthError(503, "AUTH_NOT_CONFIGURED", "账号服务当前不可用，请联系维护者。", false);
  }
  return invalidResponse();
}

async function providerRequest(
  pathname: string,
  operation: ProviderOperation,
  options: { method: "GET" | "POST"; accessToken?: string; deviceId?: string; body?: ProviderObject },
): Promise<ProviderObject> {
  const url = providerUrl(pathname);
  const headers = new Headers({ Accept: "application/json" });
  const deviceId = safeDeviceId(options.deviceId);
  if (deviceId) headers.set("x-device-id", deviceId);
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
    body = await readProviderObject(response, operation === "sign-out" && response.ok);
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
    body: { username: credentials.username, password: credentials.password },
  });
  if (body.token_type !== "Bearer" || !isAccessToken(body.access_token)
    || typeof body.expires_in !== "number" || !Number.isSafeInteger(body.expires_in)
    || body.expires_in <= 0 || body.expires_in > 2_147_483_647) {
    throw invalidResponse();
  }
  // This first slice intentionally neither persists nor uses refresh_token.
  return { accessToken: body.access_token, expiresIn: body.expires_in };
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
  return { id: body.sub, displayName };
}

export async function signOut(accessToken: string, deviceId?: string): Promise<void> {
  await providerRequest("/auth/v1/user/signout", "sign-out", {
    method: "POST", accessToken, deviceId, body: {},
  });
}
