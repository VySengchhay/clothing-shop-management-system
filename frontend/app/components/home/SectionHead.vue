<script setup lang="ts">
/** A home section's title, with "See all" on the right when there is more. */
defineProps<{ id: string; title: string; to?: string; tone?: 'alert' }>();
</script>

<template>
  <div class="flex items-end justify-between gap-4 px-4 sm:px-0">
    <h2
      :id="id"
      class="display text-[44px] sm:text-[64px]"
      :class="tone === 'alert' ? 'text-alert' : ''"
    >
      {{ title }}
    </h2>
    <NuxtLink
      v-if="to"
      :to="to"
      class="group mb-2 inline-flex shrink-0 items-center gap-1 text-[15px] font-medium"
    >
      <span class="underline decoration-1 underline-offset-[6px] group-hover:decoration-2"
        >See all</span
      >
      <UIcon
        name="i-lucide-arrow-right"
        class="size-4 transition-transform duration-200 group-hover:translate-x-0.5"
        aria-hidden="true"
      />
    </NuxtLink>
  </div>
</template>
