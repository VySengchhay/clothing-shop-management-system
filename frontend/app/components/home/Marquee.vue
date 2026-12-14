<script setup lang="ts">
/**
 * Big words sliding slowly across the page. Stops when hovered, and stands still for people
 * who turn motion off. The text is read once by screen readers (the copy is hidden).
 */
defineProps<{ items: string[] }>();
</script>

<template>
  <div class="marquee group overflow-hidden border-y border-ink py-4">
    <div class="marquee-track flex w-max group-hover:[animation-play-state:paused]">
      <ul
        v-for="copy in 2"
        :key="copy"
        class="flex shrink-0"
        :aria-hidden="copy === 2 ? 'true' : undefined"
      >
        <li
          v-for="item in items"
          :key="item"
          class="display flex items-center text-[48px] sm:text-[72px]"
        >
          <span class="px-6 sm:px-10">{{ item }}</span>
          <span class="size-3 shrink-0 bg-ink sm:size-4" aria-hidden="true" />
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.marquee-track {
  animation: marquee 48s linear infinite;
}
@keyframes marquee {
  to {
    transform: translateX(-50%);
  }
}
@media (prefers-reduced-motion: reduce) {
  .marquee-track {
    animation: none;
  }
}
</style>
