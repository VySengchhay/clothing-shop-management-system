/** Pages for signed-in people: guests go to /login and come back afterwards. */
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return;
  const auth = useAuthStore();
  await auth.ready();
  if (auth.status !== 'signed-in') {
    return navigateTo({ path: '/login', query: { returnTo: to.fullPath } });
  }
});
