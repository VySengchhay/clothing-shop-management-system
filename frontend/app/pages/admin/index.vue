<script setup lang="ts">
definePageMeta({ layout: 'admin', middleware: 'staff' });
useHead({ title: 'Overview' });
const api = useApi();
const auth = useAuthStore();

interface Counts {
  toPrepare: number;
  readyForPickup: number;
  overdue: number;
  issues: number;
  awaitingPayment: number;
}
const { data: counts, error } = await useAsyncData('admin-counts', () =>
  api.get<Counts>('/admin/orders/counts'),
);
const rows = computed(() =>
  counts.value
    ? [
        { label: 'To prepare', value: counts.value.toPrepare, to: '/admin/orders?tab=prepare' },
        {
          label: 'Ready for pickup',
          value: counts.value.readyForPickup,
          to: '/admin/orders?tab=ready',
        },
        { label: 'Not collected', value: counts.value.overdue, to: '/admin/orders?tab=overdue' },
        {
          label: 'Needs attention',
          value: counts.value.issues,
          to: '/admin/orders?tab=issues',
          alert: true,
        },
      ]
    : [],
);
</script>

<template>
  <div class="px-5 py-7 sm:px-7">
    <h1 class="display text-[44px]">Hello, {{ auth.user?.name.split(' ')[0] }}</h1>
    <UAlert v-if="error" color="error" variant="soft" class="mt-6" :description="error.message" />
    <ul class="mt-8 grid max-w-3xl grid-cols-2 border-l border-t border-line sm:grid-cols-4">
      <li v-for="row in rows" :key="row.label" class="border-b border-r border-line">
        <NuxtLink :to="row.to" class="block p-4 hover:bg-[#f6f6f6]">
          <span
            class="display block text-[40px]"
            :class="row.alert && row.value ? 'text-alert' : ''"
            >{{ row.value }}</span
          >
          <span class="text-sm" :class="row.alert && row.value ? 'text-alert' : 'text-muted'">{{
            row.label
          }}</span>
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
