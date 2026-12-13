<script setup lang="ts">
/**
 * Telegram's own login button (their script draws it). It only works on the domain set with
 * @BotFather /setdomain — on localhost Telegram refuses, so it is hidden there.
 */
const props = defineProps<{ botUsername: string; returnTo: string }>();
const box = ref<HTMLElement | null>(null);
const config = useRuntimeConfig();

onMounted(() => {
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://telegram.org/js/telegram-widget.js?22';
  script.setAttribute('data-telegram-login', props.botUsername);
  script.setAttribute('data-size', 'large');
  script.setAttribute('data-radius', '0');
  script.setAttribute(
    'data-auth-url',
    `${config.public.apiBase}/auth/telegram/callback?returnTo=${encodeURIComponent(props.returnTo)}`,
  );
  script.setAttribute('data-request-access', 'write');
  box.value?.appendChild(script);
});
</script>

<template>
  <div ref="box" class="flex min-h-12 justify-center" />
</template>
