-- Operational rollback: pair with the previous application code. Run in one transaction.
-- Keep avatar_png, all user data and the migration ledger. Never silently replay 013.
-- Preserve leaderboard privacy/counting fixes; they are compatible with the old client.
REVOKE ALL ON FUNCTION public.eclipsay_data_avatar_get() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.eclipsay_data_avatar_patch(text,bigint) FROM PUBLIC,anon,authenticated;
-- Forward recovery after verification: GRANT EXECUTE for these two signatures TO authenticated.
