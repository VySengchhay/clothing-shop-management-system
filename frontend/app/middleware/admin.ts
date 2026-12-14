/** Admin-only pages (reports, staff, activity). Use after the "staff" middleware. */
export default defineNuxtRouteMiddleware(async () => {
  if (import.meta.server) return;
  const auth = useAuthStore();
  await auth.ready();
  if (!auth.isAdmin) return navigateTo('/admin');
});
