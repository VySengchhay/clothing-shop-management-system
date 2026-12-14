/**
 * In the browser: restore the session, then load the bag (a guest bag is merged into the
 * account right after sign-in). Pages that need the session wait for it in their middleware.
 */
export default defineNuxtPlugin(() => {
  const auth = useAuthStore();
  const bag = useBagStore();
  void auth.ready().then(() => bag.sync().catch(() => undefined));
  // Signing in or out later (same tab) reloads the bag.
  watch(
    () => auth.status,
    (now, before) => {
      if (before !== 'unknown' && now !== before) void bag.sync().catch(() => undefined);
    },
  );
});
