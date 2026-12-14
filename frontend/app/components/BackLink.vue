<script setup lang="ts">
/**
 * "Back": to the page the shopper came from on this site (keeping its filters and scroll),
 * or — when they arrived from outside (a shared link, Google) — to a sensible parent page.
 */
/** `direct`: always go to `fallback` (e.g. leaving the payment page must not reopen checkout). */
const props = defineProps<{ fallback: string; label?: string; direct?: boolean }>();
const router = useRouter();

function goBack() {
  const cameFromHere =
    !props.direct && import.meta.client && typeof window.history.state?.back === 'string';
  if (cameFromHere) router.back();
  else navigateTo(props.fallback);
}
</script>

<template>
  <a
    :href="fallback"
    class="inline-flex h-11 items-center gap-1.5 pr-3 text-[15px] hover:underline"
    @click.prevent="goBack"
  >
    <UIcon name="i-lucide-arrow-left" class="size-5" aria-hidden="true" />
    {{ label ?? 'Back' }}
  </a>
</template>
