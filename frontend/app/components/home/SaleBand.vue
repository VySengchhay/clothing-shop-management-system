<script setup lang="ts">
/**
 * The sale, loud and short: "Sale", up to how much off, and a live countdown to the end.
 * The one bold, coloured moment on the home page.
 */
const props = defineProps<{ upToPercent: number; endsAt: string | null; products: number }>();

// Ticks in the browser only: the server's clock would not match the browser's (hydration).
const now = ref<number | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  now.value = Date.now();
  timer = setInterval(() => (now.value = Date.now()), 1000);
});
onBeforeUnmount(() => clearInterval(timer));

const parts = computed(() => {
  if (!props.endsAt) return null;
  if (now.value === null)
    return ['days', 'hours', 'min', 'sec'].map((unit) => ({ value: null, unit }));
  const s = Math.max(0, Math.floor((Date.parse(props.endsAt) - now.value) / 1000));
  return [
    { value: Math.floor(s / 86400), unit: 'days' },
    { value: Math.floor((s % 86400) / 3600), unit: 'hours' },
    { value: Math.floor((s % 3600) / 60), unit: 'min' },
    { value: s % 60, unit: 'sec' },
  ];
});
const endsText = computed(() => (props.endsAt ? formatShopTime(props.endsAt) : ''));
</script>

<template>
  <div class="bg-alert text-white">
    <div
      class="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[1fr_auto] lg:items-end"
    >
      <div>
        <p class="display text-[96px] leading-[0.85] sm:text-[180px]">Sale</p>
        <p class="mt-3 text-xl font-semibold sm:text-2xl">
          Up to {{ upToPercent }}% off {{ products }} {{ products === 1 ? 'piece' : 'pieces' }}
        </p>
      </div>
      <div class="flex flex-col gap-5 lg:items-end">
        <div v-if="parts" :aria-label="`Ends ${endsText}`" role="timer">
          <p class="text-sm opacity-90">Ends in</p>
          <ol class="mt-1 flex gap-4 sm:gap-6" aria-hidden="true">
            <li v-for="p in parts" :key="p.unit" class="text-center">
              <span class="display block text-[44px] tabular-nums sm:text-[56px]">{{
                p.value === null ? '--' : String(p.value).padStart(2, '0')
              }}</span>
              <span class="text-[12px] opacity-90">{{ p.unit }}</span>
            </li>
          </ol>
        </div>
        <NuxtLink
          to="/shop/sale"
          class="inline-flex h-12 items-center gap-2 self-start bg-white px-6 text-[15px] font-semibold text-ink transition-colors hover:bg-[#f2f2f2] lg:self-end"
        >
          Shop the sale
          <UIcon name="i-lucide-arrow-right" class="size-4" aria-hidden="true" />
        </NuxtLink>
      </div>
    </div>
  </div>
</template>
