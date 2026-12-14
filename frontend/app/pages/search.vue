<script setup lang="ts">
const route = useRoute();
const config = useRuntimeConfig();
const { data: categories } = await useCategories();

const q = computed(() => (typeof route.query.q === 'string' ? route.query.q.trim() : ''));
const input = ref(q.value);
watch(q, (value) => (input.value = value));

function submit() {
  const value = input.value.trim();
  navigateTo({ query: { ...route.query, q: value || undefined } }, { replace: !!q.value });
}

useHead({
  title: () =>
    q.value ? `“${q.value}” · ${config.public.shopName}` : `Search · ${config.public.shopName}`,
});
// Search results are not worth indexing; the category pages are.
useSeoMeta({ robots: 'noindex' });
</script>

<template>
  <div class="mx-auto max-w-7xl px-4 sm:px-6">
    <BackLink class="-ml-0.5" fallback="/" />
    <form role="search" class="pt-2" @submit.prevent="submit">
      <label for="search-input" class="sr-only">Search the shop</label>
      <div class="flex items-center gap-2 border-b-2 border-ink">
        <UIcon name="i-lucide-search" class="size-6 shrink-0" aria-hidden="true" />
        <input
          id="search-input"
          v-model="input"
          type="search"
          name="q"
          autocomplete="off"
          enterkeyhint="search"
          placeholder="Shirts, dresses, jeans…"
          :autofocus="!q"
          class="display h-20 min-w-0 flex-1 bg-transparent text-[40px] outline-none placeholder:text-[#bdbdbd] sm:text-[64px]"
        />
        <UButton v-if="input" type="submit" label="Search" size="lg" />
      </div>
    </form>

    <StoreProductBrowser v-if="q" :key="q" :base="{ search: q }" class="mt-6">
      <template #empty>
        <p class="text-[15px]">
          Nothing found for “{{ q }}”. Try another word, or browse a category:
        </p>
        <ul class="mt-4 flex flex-wrap gap-x-6 gap-y-2">
          <li v-for="category in categories ?? []" :key="category.id">
            <NuxtLink
              :to="`/category/${category.slug}`"
              class="display text-[40px] hover:underline"
              >{{ category.name }}</NuxtLink
            >
          </li>
        </ul>
      </template>
    </StoreProductBrowser>

    <div v-else class="mt-10">
      <h2 class="text-[15px] font-semibold">Browse</h2>
      <ul class="mt-3 flex flex-wrap gap-x-6 gap-y-2">
        <li v-for="category in categories ?? []" :key="category.id">
          <NuxtLink
            :to="`/category/${category.slug}`"
            class="display text-[48px] hover:underline"
            >{{ category.name }}</NuxtLink
          >
        </li>
      </ul>
    </div>
  </div>
</template>
