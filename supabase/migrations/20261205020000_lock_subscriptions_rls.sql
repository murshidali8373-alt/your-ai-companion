-- Lock down public.subscriptions so authenticated users cannot self-upgrade plan/status via RLS.
DROP POLICY IF EXISTS "own subscription write" ON public.subscriptions;
REVOKE INSERT, UPDATE, DELETE ON public.subscriptions FROM authenticated;
GRANT SELECT ON public.subscriptions TO authenticated;
GRANT ALL ON public.subscriptions TO service_role;
