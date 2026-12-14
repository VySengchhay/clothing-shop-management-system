<script setup lang="ts">
import type { NuxtError } from '#app';

const props = defineProps<{ error: NuxtError }>();
const notFound = computed(() => props.error.statusCode === 404);
useHead({ title: notFound.value ? 'Not found' : 'Something went wrong' });
</script>

<template>
  <UApp>
    <NuxtLayout>
      <section class="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <p class="display text-[120px] sm:text-[180px]">{{ error.statusCode }}</p>
        <h1 class="mt-2 text-2xl font-semibold">
          {{
            notFound ? error.statusMessage || 'This page does not exist' : 'Something went wrong'
          }}
        </h1>
        <p class="mt-2 text-muted">
          {{
            notFound
              ? 'It may have been moved or sold out for good.'
              : 'Please try again in a moment.'
          }}
        </p>
        <div class="mt-8 flex flex-wrap gap-3">
          <UButton label="Back to the shop" size="lg" @click="clearError({ redirect: '/' })" />
          <UButton
            label="Search"
            size="lg"
            variant="outline"
            @click="clearError({ redirect: '/search' })"
          />
        </div>
      </section>
    </NuxtLayout>
  </UApp>
</template>
