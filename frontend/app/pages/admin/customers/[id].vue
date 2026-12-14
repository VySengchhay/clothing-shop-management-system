<script setup lang="ts">
import type { CustomerDetail } from '~/types/api';

definePageMeta({ layout: 'admin', middleware: 'staff' });

const route = useRoute();
const api = useApi();
const auth = useAuthStore();
const toast = useToast();
const id = computed(() => String(route.params.id));

const customer = ref<CustomerDetail | null>(null);
const error = ref<string | null>(null);
const form = reactive({ name: '', phone: '', email: '', note: '' });
const original = ref('');
useHead({ title: () => customer.value?.name ?? 'Customer' });

async function load() {
  try {
    const c = await api.get<CustomerDetail>(`/admin/customers/${id.value}`);
    customer.value = c;
    Object.assign(form, {
      name: c.name,
      phone: c.phoneDisplay ?? '',
      email: c.email ?? '',
      note: c.note ?? '',
    });
    original.value = JSON.stringify(form);
  } catch (e) {
    const err = toApiError(e);
    error.value = err.status === 404 ? 'This customer does not exist.' : err.message;
  }
}
watch(id, load, { immediate: true });

const dirty = computed(() => JSON.stringify(form) !== original.value);
const saving = ref(false);
async function save() {
  if (!dirty.value || !form.name.trim() || !customer.value) return;
  const before = JSON.parse(original.value) as typeof form;
  const patch: Record<string, unknown> = {};
  if (form.name.trim() !== before.name) patch.name = form.name.trim();
  if (form.phone.trim() !== before.phone) patch.phone = form.phone.trim() || null;
  if (form.email.trim() !== before.email) patch.email = form.email.trim() || null;
  if (form.note.trim() !== before.note) patch.note = form.note.trim() || null;
  if (!Object.keys(patch).length) return;
  saving.value = true;
  try {
    await api.patch(`/admin/customers/${id.value}`, patch);
    toast.add({ title: 'Saved', color: 'success' });
    await load();
  } catch (e) {
    const err = toApiError(e);
    toast.add({
      title: 'Not saved',
      description:
        err.code === 'PHONE_IN_USE'
          ? 'Another customer already has this phone number.'
          : err.message,
      color: 'error',
    });
  } finally {
    saving.value = false;
  }
}

const deleteOpen = ref(false);
const deleting = ref(false);
async function remove() {
  deleting.value = true;
  try {
    await api.del(`/admin/customers/${id.value}`);
    toast.add({ title: `${customer.value?.name} deleted`, color: 'success' });
    await navigateTo('/admin/customers');
  } catch (e) {
    const err = toApiError(e);
    const messages: Record<string, string> = {
      CUSTOMER_HAS_ORDERS: 'This customer has orders, so they stay in the records.',
      CUSTOMER_HAS_ACCOUNT:
        'This customer shops online with their own account, so they cannot be deleted here.',
    };
    toast.add({
      title: 'Not deleted',
      description: messages[err.code] ?? err.message,
      color: 'error',
    });
  } finally {
    deleting.value = false;
    deleteOpen.value = false;
  }
}
</script>

<template>
  <div class="max-w-4xl px-5 py-7 sm:px-7">
    <BackLink fallback="/admin/customers" label="Customers" class="-ml-0.5" />

    <p v-if="error" class="mt-6">{{ error }}</p>
    <p v-else-if="!customer" class="mt-6 text-muted" role="status">Loading…</p>

    <template v-else>
      <div class="mt-1 flex items-center gap-4">
        <UAvatar
          v-if="customer.avatarUrl"
          :src="customer.avatarUrl"
          :alt="customer.name"
          size="xl"
        />
        <div>
          <h1 class="display text-[44px] leading-none">{{ customer.name }}</h1>
          <p class="mt-2 text-sm text-muted">
            {{ customer.type === 'ONLINE' ? 'Shops online' : 'Shops at the counter' }}, customer
            since
            {{ formatShopTime(customer.createdAt).split(',')[0] }}
          </p>
        </div>
      </div>

      <dl class="mt-8 grid max-w-xl grid-cols-3 gap-px bg-line">
        <div class="bg-white py-3 pr-4">
          <dt class="text-[13px] text-muted">Orders</dt>
          <dd class="text-[28px] font-bold tabular-nums">{{ customer.orderCount }}</dd>
        </div>
        <div class="bg-white px-4 py-3">
          <dt class="text-[13px] text-muted">Spent</dt>
          <dd class="text-[28px] font-bold tabular-nums">{{ formatUSD(customer.totalSpent) }}</dd>
        </div>
        <div class="bg-white px-4 py-3">
          <dt class="text-[13px] text-muted">Last order</dt>
          <dd class="pt-2 text-[17px] font-semibold">
            {{
              customer.lastOrderAt ? formatShopTime(customer.lastOrderAt).split(',')[0] : 'None yet'
            }}
          </dd>
        </div>
      </dl>

      <section class="mt-12" aria-labelledby="orders-h">
        <h2 id="orders-h" class="text-[20px] font-semibold">Recent orders</h2>
        <p v-if="!customer.recentOrders.length" class="mt-3 text-muted">No orders yet.</p>
        <ul v-else class="mt-3 border-t border-line">
          <li v-for="o in customer.recentOrders" :key="o.id">
            <NuxtLink
              :to="`/admin/orders?tab=all&order=${o.id}`"
              class="flex items-center gap-4 border-b border-line py-3 hover:bg-[#f6f6f6]"
            >
              <span class="w-48 font-semibold">{{ o.orderNo }}</span>
              <span class="flex-1 text-muted">
                {{ o.channel === 'POS' ? 'Counter' : 'Online' }},
                {{
                  staffStatus({
                    status: o.status,
                    channel: o.channel,
                    pickupOverdue: false,
                  }).label.toLowerCase()
                }}
              </span>
              <span class="hidden text-muted sm:block">{{
                formatShopTime(o.createdAt).split(',')[0]
              }}</span>
              <span class="w-20 text-right tabular-nums">{{ formatUSD(o.total) }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>

      <section class="mt-12" aria-labelledby="details-h">
        <h2 id="details-h" class="text-[20px] font-semibold">Details</h2>
        <p v-if="customer.type === 'ONLINE'" class="mt-1 text-sm text-muted">
          They can also change their name and phone in their own account.
        </p>
        <form class="mt-4 grid max-w-xl gap-4 sm:grid-cols-2" novalidate @submit.prevent="save">
          <UFormField label="Name" name="name" required class="sm:col-span-2">
            <UInput v-model="form.name" size="lg" class="w-full" maxlength="100" />
          </UFormField>
          <UFormField label="Phone" name="phone">
            <UInput v-model="form.phone" type="tel" inputmode="tel" size="lg" class="w-full" />
          </UFormField>
          <UFormField label="Email" name="email">
            <UInput v-model="form.email" type="email" size="lg" class="w-full" />
          </UFormField>
          <UFormField
            label="Note"
            name="note"
            description="Only staff see this."
            class="sm:col-span-2"
          >
            <UTextarea v-model="form.note" :rows="2" class="w-full" maxlength="500" />
          </UFormField>
          <div class="sm:col-span-2">
            <UButton
              type="submit"
              label="Save changes"
              :disabled="!dirty || !form.name.trim()"
              :loading="saving"
            />
          </div>
        </form>
      </section>

      <section
        v-if="auth.isAdmin && customer.type === 'WALK_IN' && customer.orderCount === 0"
        class="mt-12 border-t border-line pt-6"
      >
        <UButton
          label="Delete customer"
          color="error"
          variant="outline"
          @click="deleteOpen = true"
        />
        <UModal
          v-model:open="deleteOpen"
          :title="`Delete ${customer.name}?`"
          description="This cannot be undone."
        >
          <template #footer>
            <div class="flex w-full justify-end gap-2">
              <UButton label="Keep" variant="ghost" @click="deleteOpen = false" />
              <UButton label="Delete" color="error" :loading="deleting" @click="remove" />
            </div>
          </template>
        </UModal>
      </section>
    </template>
  </div>
</template>
