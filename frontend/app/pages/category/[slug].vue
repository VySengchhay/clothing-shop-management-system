<script setup lang="ts">
import type { Category } from '~/types/api';

const route = useRoute();
const slug = computed(() => String(route.params.slug));
const { data: categories } = await useCategories();

/** The category, and its parent when it is a sub-category ("Dresses" under "Women"). */
const found = computed(() => {
  for (const top of categories.value ?? []) {
    if (top.slug === slug.value) return { category: top, parent: null as Category | null };
    const child = top.children?.find((c) => c.slug === slug.value);
    if (child) return { category: child, parent: top };
  }
  return null;
});
if (!found.value) {
  throw createError({
    statusCode: 404,
    statusMessage: 'This category does not exist',
    fatal: true,
  });
}

const top = computed(() => found.value!.parent ?? found.value!.category);
const subcategories = computed(() => top.value.children ?? []);
const title = computed(() =>
  found.value!.parent
    ? shortName(found.value!.category, found.value!.parent)
    : found.value!.category.name,
);

const config = useRuntimeConfig();
useHead({ title: () => `${found.value!.category.name} · ${config.public.shopName}` });
useSeoMeta({
  description: () =>
    found.value!.category.description ??
    `${found.value!.category.name} at ${config.public.shopName}. Order online, pick up at the shop.`,
});
</script>

<template>
  <div class="mx-auto max-w-7xl px-4 sm:px-6">
    <nav v-if="found!.parent" aria-label="Breadcrumb" class="pt-2 text-sm">
      <NuxtLink :to="`/category/${found!.parent.slug}`" class="text-muted hover:text-ink">{{
        found!.parent.name
      }}</NuxtLink>
    </nav>
    <h1 class="display mt-1 text-[64px] sm:text-[104px]">{{ title }}</h1>

    <nav
      v-if="subcategories.length"
      aria-label="Sub-categories"
      class="-mx-4 mt-4 flex gap-5 overflow-x-auto px-4 pb-1 text-[15px] [scrollbar-width:none] sm:mx-0 sm:px-0"
    >
      <NuxtLink
        :to="`/category/${top.slug}`"
        class="shrink-0 pb-1"
        :class="
          slug === top.slug ? 'border-b-2 border-ink font-semibold' : 'text-muted hover:text-ink'
        "
        :aria-current="slug === top.slug ? 'page' : undefined"
        >All {{ top.name.toLowerCase() }}</NuxtLink
      >
      <NuxtLink
        v-for="child in subcategories"
        :key="child.id"
        :to="`/category/${child.slug}`"
        class="shrink-0 pb-1"
        :class="
          slug === child.slug ? 'border-b-2 border-ink font-semibold' : 'text-muted hover:text-ink'
        "
        :aria-current="slug === child.slug ? 'page' : undefined"
        >{{ shortName(child, top) }}</NuxtLink
      >
    </nav>

    <StoreProductBrowser :key="slug" :base="{ category: slug }" class="mt-6" />
  </div>
</template>
