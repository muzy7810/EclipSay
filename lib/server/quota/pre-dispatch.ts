// Only use this when no supplier request in the operation was dispatched.
export class QuotaNotExecutedError extends Error {}
export class PreviewBudgetExhaustedError extends QuotaNotExecutedError {}

export function isPreviewBudgetRejection(error: unknown): boolean {
  if (process.env.NODE_ENV !== "development" || !(error instanceof Error)) return false;
  const isBudgetError = (value: unknown) => value instanceof Error &&
    (("code" in value && value.code === "ECLIPSAY_PREVIEW_BUDGET") ||
      value.message === "10 CNY acceptance budget exhausted");
  return isBudgetError(error) || isBudgetError(error.cause);
}
