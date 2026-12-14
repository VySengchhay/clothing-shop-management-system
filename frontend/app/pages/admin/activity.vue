<script setup lang="ts">
import type { ActivityEntry, StaffUser } from '~/types/api';

definePageMeta({ layout: 'admin', middleware: ['staff', 'admin'] });
useHead({ title: 'Activity' });

const route = useRoute();
const api = useApi();
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Each area is a filter the API understands (by entity, or by an action prefix). */
const AREAS: { label: string; value: string; query: Record<string, string> }[] = [
  { label: 'Everything', value: 'all', query: {} },
  { label: 'Orders', value: 'orders', query: { entity: 'order' } },
  { label: 'Products and photos', value: 'products', query: { entity: 'product' } },
  { label: 'Sizes and prices', value: 'variants', query: { entity: 'product_variant' } },
  { label: 'Customers', value: 'customers', query: { entity: 'customer' } },
  { label: 'Categories', value: 'categories', query: { entity: 'category' } },
  { label: 'Staff access', value: 'staff', query: { action: 'user.*' } },
  { label: 'Staff invites', value: 'invites', query: { entity: 'staff_invite' } },
  { label: 'Sign-ins', value: 'signins', query: { action: 'auth.*' } },
];

const people = ref<StaffUser[]>([]);
onMounted(async () => {
  const [a, s] = await Promise.all([
    api.page<StaffUser>('/admin/users', { role: 'ADMIN', limit: 100 }),
    api.page<StaffUser>('/admin/users', { role: 'STAFF', limit: 100 }),
  ]);
  people.value = [...a.data, ...s.data].sort((x, y) => x.name.localeCompare(y.name));
});
const personItems = computed(() => [
  { label: 'Anyone', value: 'all' },
  ...people.value.map((p) => ({ label: p.name, value: p.id })),
]);

const filters = computed(() => ({
  area: str(route.query.area) || 'all',
  user: str(route.query.user) || 'all',
  day: /^\d{4}-\d{2}-\d{2}$/.test(str(route.query.day)) ? str(route.query.day) : '',
}));
const setQuery = (patch: Record<string, string | undefined>) =>
  navigateTo({ query: { ...route.query, ...patch } }, { replace: true });
const areaModel = computed({
  get: () => filters.value.area,
  set: (v: string) => setQuery({ area: v === 'all' ? undefined : v }),
});
const userModel = computed({
  get: () => filters.value.user,
  set: (v: string) => setQuery({ user: v === 'all' ? undefined : v }),
});
const dayModel = computed({
  get: () => filters.value.day,
  set: (v: string) => setQuery({ day: v || undefined }),
});

const entries = ref<ActivityEntry[]>([]);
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
    const r = await api.page<ActivityEntry>('/admin/audit-logs', {
      ...AREAS.find((a) => a.value === f.area)?.query,
      userId: f.user === 'all' ? undefined : f.user,
      // the shop's day, Phnom Penh time
      from: f.day ? `${f.day}T00:00:00+07:00` : undefined,
      to: f.day ? `${f.day}T23:59:59.999+07:00` : undefined,
      page: page.value,
      limit: 50,
    });
    entries.value = reset ? r.data : [...entries.value, ...r.data];
    total.value = r.meta.total;
  } catch (e) {
    error.value = toApiError(e).message;
  } finally {
    loading.value = false;
  }
}
watch(filters, () => load(), { immediate: true });

/** Group by the shop's day, newest first. */
const groups = computed(() => {
  const out: { day: string; items: ActivityEntry[] }[] = [];
  for (const e of entries.value) {
    const day = formatShopTime(e.createdAt).split(',')[0]!;
    const last = out.at(-1);
    if (last?.day === day) last.items.push(e);
    else out.push({ day, items: [e] });
  }
  return out;
});
const time = (iso: string) => formatShopTime(iso).split(', ')[1] ?? '';
const open = ref<string | null>(null);
</script>

<template>
  <div class="max-w-5xl px-5 py-7 sm:px-7">
    <h1 class="display text-[44px]">Activity</h1>
    <p class="max-w-xl text-[15px] text-muted">
      Who did what, and when. Entries cannot be edited or deleted.
    </p>

    <div class="mt-6 flex flex-wrap items-end gap-2">
      <UFormField label="What" name="area">
        <USelect v-model="areaModel" :items="AREAS" size="lg" class="w-52" />
      </UFormField>
      <UFormField label="Who" name="who">
        <USelect v-model="userModel" :items="personItems" size="lg" class="w-48" />
      </UFormField>
      <UFormField label="Day" name="day">
        <UInput v-model="dayModel" type="date" size="lg" />
      </UFormField>
      <UButton
        v-if="filters.area !== 'all' || filters.user !== 'all' || filters.day"
        label="Clear"
        variant="ghost"
        size="lg"
        @click="navigateTo({ query: {} }, { replace: true })"
      />
    </div>

    <p class="mt-4 text-sm text-muted">
      {{ total.toLocaleString('en-US') }} {{ total === 1 ? 'entry' : 'entries' }}
    </p>
    <UAlert v-if="error" color="error" variant="soft" class="mt-4" :description="error" />
    <p v-else-if="!loading && !entries.length" class="py-10 text-muted">
      Nothing recorded for these filters.
    </p>

    <section v-for="g in groups" :key="g.day" class="mt-6" :aria-label="g.day">
      <h2 class="sticky top-0 z-[1] bg-white py-2 text-[13px] font-semibold">{{ g.day }}</h2>
      <ol class="border-t border-line">
        <li v-for="e in g.items" :key="e.id" class="border-b border-line">
          <div class="flex items-start gap-4 py-3 text-[15px]">
            <span class="w-12 shrink-0 pt-px text-sm tabular-nums text-muted">{{
              time(e.createdAt)
            }}</span>
            <div class="min-w-0 flex-1">
              <p>
                {{ describeActivity(e) }}
                <NuxtLink
                  v-if="activityLink(e)"
                  :to="activityLink(e)!"
                  class="ml-1 text-sm text-muted underline underline-offset-4"
                  >Open</NuxtLink
                >
              </p>
              <p class="text-sm text-muted">{{ e.user?.name ?? 'The system' }}</p>
              <dl
                v-if="open === e.id"
                class="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 bg-[#f6f6f6] p-3 text-sm"
              >
                <template v-for="c in activityChanges(e)" :key="c.field">
                  <dt class="text-muted">{{ c.field }}</dt>
                  <dd>{{ c.before }} → {{ c.after }}</dd>
                </template>
                <dt class="text-muted">Action</dt>
                <dd>{{ e.action }}</dd>
                <template v-if="e.ip">
                  <dt class="text-muted">From</dt>
                  <dd>{{ e.ip }}</dd>
                </template>
              </dl>
            </div>
            <button
              type="button"
              class="shrink-0 text-sm underline underline-offset-4"
              :aria-expanded="open === e.id"
              @click="open = open === e.id ? null : e.id"
            >
              {{ open === e.id ? 'Less' : 'Details' }}
            </button>
          </div>
        </li>
      </ol>
    </section>

    <div v-if="entries.length < total" class="mt-6 flex justify-center">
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
</template>
