/** The staff area (/admin): shop staff and admins only. */
export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return;
  const auth = useAuthStore();
  await auth.ready();
  if (auth.status !== 'signed-in') {
    return navigateTo({ path: '/login', query: { returnTo: to.fullPath } });
  }
  if (!auth.isStaff) {
    return navigateTo('/');
  }
});
