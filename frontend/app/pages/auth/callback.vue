<script setup lang="ts">
/** Google / Telegram come back here: the API has set the login cookie, now get a session. */
const route = useRoute();
const auth = useAuthStore();
useHead({ title: 'Signing in' });

onMounted(async () => {
  const ok = await auth.refresh();
  const returnTo = safeReturnTo(route.query.returnTo);
  if (!ok)
    return navigateTo({ path: '/login', query: { error: 'expired', returnTo } }, { replace: true });
  // Staff landing on the store home go to their work instead.
  const target = returnTo === '/' && auth.isStaff ? '/admin' : returnTo;
  return navigateTo(target, { replace: true });
});
</script>

<template>
  <p class="px-4 py-24 text-center text-muted" role="status">Signing you in…</p>
</template>
