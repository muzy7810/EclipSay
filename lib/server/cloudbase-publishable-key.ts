/** EdgeOne limits individual environment values to 1,000 bytes. */
export function cloudbasePublishableKey(): string | undefined {
  const prefix = process.env.CLOUDBASE_PUBLISHABLE_KEY;
  const suffix = process.env.CLOUDBASE_PUBLISHABLE_KEY_SUFFIX;
  if (!prefix || suffix === "") return undefined;
  const token = prefix + (suffix ?? "");
  if (token.length > 4096 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) return undefined;
  return token;
}
