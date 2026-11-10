-- Restore the pre-014 callable wrapper. The early-completion implementation
-- remains under an unused name for audit and can be removed after verification.
ALTER FUNCTION public.eclipsay_training_action(text,text,jsonb)
  RENAME TO eclipsay_training_action_early_completion;
REVOKE ALL ON FUNCTION public.eclipsay_training_action_early_completion(text,text,jsonb) FROM PUBLIC,anon,authenticated;
ALTER FUNCTION public.eclipsay_training_action_g3(text,text,jsonb)
  RENAME TO eclipsay_training_action;
GRANT EXECUTE ON FUNCTION public.eclipsay_training_action(text,text,jsonb) TO authenticated;
