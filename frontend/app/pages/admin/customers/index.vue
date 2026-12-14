<script setup lang="ts">
import type { CustomerDetail } from '~/types/api';

definePageMeta({ layout: 'admin', middleware: 'staff' });
useHead({ title: 'Customers' });

const route = useRoute();
const api = useApi();
const toast = useToast();
const str = (v: unknown) => (typeof v === 'string' ? v : '');

const search = ref(str(route.query.q));
const TYPES = [
  { label: 'Everyone', value: 'all' },
  { label: 'Shop online', value: 'ONLINE' },
  { label: 'Counter only', value: 'WALK_IN' },
];
const SORTS = [
  { label: 'Newest', value: 'newest' },
  { label: 'Spent the most', value: 'top_spenders' },
  { label: 'Name', value: 'name' },
];
const filters = computed(() => ({
  q: str(route.query.q),
  type: str(route.query.type) || 'all',
  sort: str(route.query.sort) || 'newest',
}));

const customers = ref<CustomerDetail[]>([]);
const total = ref(0);
const page = ref(1);
const loading = ref(false);
const error = ref<string | null>(null);
async function load(reset = true) {
  loading.value = true;
  error.value = null;
  if (reset) page.value = 1;
  try {
    const f = filters.value;
    const r = await api.page<CustomerDetail>('/admin/customers', {
      search: f.q,
      type: f.type === 'all' ? undefined : f.type,
      sort: f.sort,
      page: page.value,
      limit: 40,
    });
    customers.value = reset ? r.data : [...customers.value, ...r.data];
    total.value = r.meta.total;
  } catch (e) {
    error.value = toApiError(e).message;
  } finally {
    loading.value = false;
  }
}
watch(filters, () => load(), { immediate: true });

const setQuery = (patch: Record<string, string | undefined>) =>
  navigateTo({ query: { ...route.query, ...patch } }, { replace: true });
const typeModel = computed({
  get: () => filters.value.type,
  set: (v: string) => setQuery({ type: v === 'all' ? undefined : v }),
});
const sortModel = computed({
  get: () => filters.value.sort,
  set: (v: string) => setQuery({ sort: v === 'newest' ? undefined : v }),
});

// New customer (e.g. someone who wants to be remembered at the counter)
const addOpen = ref(false);
const draft = reactive({ name: '', phone: '', email: '', note: '' });
const adding = ref(false);
const addError = ref<string | null>(null);
async function add() {
  if (!draft.name.trim()) return;
  adding.value = true;
  addError.value = null;
  try {
    const c = await api.post<CustomerDetail>('/admin/customers', {
      name: draft.name.trim(),
      phone: draft.phone.trim() || undefined,
      email: draft.email.trim() || undefined,
      note: draft.note.trim() || undefined,
    });
    toast.add({ title: `${c.name} added`, color: 'success' });
    addOpen.value = false;
    Object.assign(draft, { name: '', phone: '', email: '', note: '' });
    await navigateTo(`/admin/customers/${c.id}`);
  } catch (e) {
    const err = toApiError(e);
    addError.value =
      err.code === 'PHONE_IN_USE' ? 'Another customer already has this phone number.' : err.message;
  } finally {
    adding.value = false;
  }
}
</script>

<template>
  <div class="px-5 py-7 sm:px-7">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <h1 class="display text-[44px]">Customers</h1>
      <UButton label="New customer" icon="i-lucide-plus" size="lg" @click="addOpen = true" />
    </div>

    <div class="mt-5 flex flex-wrap gap-2">
      <form
        role="search"
        class="min-w-60 flex-1 sm:max-w-sm"
        @submit.prevent="setQuery({ q: search.trim() || undefined })"
      >
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Name, phone or email"
          aria-label="Search customers"
          size="lg"
          class="w-full"
        />
      </form>
      <USelect v-model="typeModel" :items="TYPES" size="lg" class="w-40" aria-label="Who" />
      <USelect v-model="sortModel" :items="SORTS" size="lg" class="w-44" aria-label="Sort" />
    </div>

    <p class="mt-4 text-sm text-muted">{{ total }} {{ total === 1 ? 'customer' : 'customers' }}</p>
    <UAlert v-if="error" color="error" variant="soft" class="mt-4" :description="error" />
    <p v-else-if="!loading && !customers.length" class="py-10 text-[15px] text-muted">
      No customers match.
    </p>

    <div v-else class="mt-2 overflow-x-auto">
      <table class="w-full min-w-[680px] border-collapse text-[14px]">
        <thead>
          <tr class="text-left text-[12px] text-muted">
            <th class="h-9 pr-3 font-medium">Name</th>
            <th class="h-9 pr-3 font-medium">Phone</th>
            <th class="h-9 pr-3 font-medium">Shops</th>
            <th class="h-9 pr-3 text-right font-medium">Orders</th>
            <th class="h-9 pr-3 text-right font-medium">Spent</th>
            <th class="h-9 font-medium">Last order</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="c in customers"
            :key="c.id"
            class="cursor-pointer border-t border-[#ececec] hover:bg-[#f6f6f6]"
            @click="navigateTo(`/admin/customers/${c.id}`)"
          >
            <td class="h-12 pr-3">
              <NuxtLink
                :to="`/admin/customers/${c.id}`"
                class="font-semibold hover:underline"
                @click.stop
                >{{ c.name }}</NuxtLink
              >
            </td>
            <td class="pr-3">{{ c.phoneDisplay ?? '—' }}</td>
            <td class="pr-3 text-muted">{{ c.type === 'ONLINE' ? 'Online' : 'At the counter' }}</td>
            <td class="pr-3 text-right tabular-nums">{{ c.orderCount }}</td>
            <td class="pr-3 text-right tabular-nums">{{ formatUSD(c.totalSpent) }}</td>
            <td class="text-muted">
              {{ c.lastOrderAt ? formatShopTime(c.lastOrderAt).split(',')[0] : '—' }}
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="customers.length < total" class="mt-6 flex justify-center">
        <UButton
          label="Show more"
          variant="outline"
          :loading="loading"
          @click="
            page++;
            load(false);
          "
        />
      </div>
    </div>

    <UModal v-model:open="addOpen" title="New customer" description="Only the name is needed.">
      <template #body>
        <form class="flex flex-col gap-4" @submit.prevent="add">
          <UFormField label="Name" name="name" required>
            <UInput v-model="draft.name" size="lg" class="w-full" maxlength="100" autofocus />
          </UFormField>
          <UFormField label="Phone" name="phone">
            <UInput
              v-model="draft.phone"
              type="tel"
              inputmode="tel"
              placeholder="012 345 678"
              size="lg"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Email" name="email">
            <UInput v-model="draft.email" type="email" size="lg" class="w-full" />
          </UFormField>
          <UFormField label="Note" name="note">
            <UTextarea v-model="draft.note" :rows="2" class="w-full" maxlength="500" />
          </UFormField>
          <p v-if="addError" class="text-sm text-alert">{{ addError }}</p>
          <div class="flex justify-end gap-2">
            <UButton label="Cancel" variant="ghost" @click="addOpen = false" />
            <UButton
              type="submit"
              label="Add customer"
              :disabled="!draft.name.trim()"
              :loading="adding"
            />
          </div>
        </form>
      </template>
    </UModal>
  </div>
</template>
