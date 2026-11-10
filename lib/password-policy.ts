export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 32;
export const PASSWORD_SPECIAL_CHARACTERS = "()!@#$%^&*|?><_-";

/**
 * Match the password policy enforced by the configured CloudBase account
 * service. Keeping this pure lets the browser and BFF use the same rule.
 */
export function passwordPolicyError(value: unknown): string | null {
  if (typeof value !== "string" || value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) {
    return `密码需为${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH}位。`;
  }
  if (!/^[A-Za-z0-9]/.test(value)) {
    return "密码需以字母或数字开头。";
  }
  const categories = [
    /[a-z]/.test(value),
    /[A-Z]/.test(value),
    /[0-9]/.test(value),
    /[()!@#$%^&*|?><_-]/.test(value),
  ].filter(Boolean).length;
  if (categories < 3) {
    return `密码需在大小写字母、数字和允许符号中至少使用三类。可用符号：${PASSWORD_SPECIAL_CHARACTERS}`;
  }
  return null;
}
