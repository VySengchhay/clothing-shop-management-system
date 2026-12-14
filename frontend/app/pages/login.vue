<script setup lang="ts">
const route = useRoute();
const auth = useAuthStore();
const api = useApi();
useHead({ title: 'Sign in' });

const returnTo = computed(() => safeReturnTo(route.query.returnTo));
const isLocalhost = import.meta.client && ['localhost', '127.0.0.1'].includes(location.hostname);

const ERRORS: Record<string, string> = {
  cancelled: 'Sign-in was cancelled. You can try again.',
  expired: 'That sign-in link expired. Please try again.',
  email_unverified: 'Your Google email is not verified yet. Verify it with Google, then try again.',
  account_disabled: 'This account has been disabled. Please contact the shop.',
  google_failed: 'Google sign-in did not work. Please try again.',
  telegram_failed: 'Telegram sign-in did not work. Please try again.',
};
const error = computed(() => ERRORS[String(route.query.error ?? '')] ?? null);

const { data: telegram } = await useAsyncData('telegram-config', () =>
  api
    .get<{ enabled: boolean; botUsername: string | null }>('/auth/telegram/config')
    .catch(() => null),
);

// Already signed in: go on.
onMounted(async () => {
  await auth.ready();
  if (auth.status === 'signed-in') await navigateTo(returnTo.value);
});
</script>

<template>
  <section class="mx-auto flex max-w-sm flex-col px-4 pb-10 pt-4">
    <BackLink fallback="/" class="-ml-0.5 mb-6 self-start sm:mb-12" />
    <h1 class="display text-[64px]">Sign in</h1>
    <p class="mt-3 text-[15px] leading-relaxed">
      Sign in to pay for your order and see its pickup code. We only use your name and email.
    </p>

    <UAlert v-if="error" color="error" variant="soft" class="mt-6" :description="error" />

    <div class="mt-8 flex flex-col gap-3">
      <UButton
        :to="auth.googleUrl(returnTo)"
        external
        size="xl"
        block
        icon="i-simple-icons-google"
        label="Continue with Google"
      />
      <template v-if="telegram?.enabled && telegram.botUsername">
        <AuthTelegramLogin
          v-if="!isLocalhost"
          :bot-username="telegram.botUsername"
          :return-to="returnTo"
        />
        <p v-else class="text-center text-sm text-muted">
          Telegram sign-in works on the real website only, not on localhost.
        </p>
      </template>
    </div>
  </section>
</template>
