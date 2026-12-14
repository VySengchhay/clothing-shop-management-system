<script setup lang="ts">
import type { StaffInvite, StaffUser } from '~/types/api';

definePageMeta({ layout: 'admin', middleware: ['staff', 'admin'] });
useHead({ title: 'Staff' });

const api = useApi();
const auth = useAuthStore();
const toast = useToast();

const people = ref<StaffUser[]>([]);
const invites = ref<StaffInvite[]>([]);
const loaded = ref(false);

async function load() {
  const [admins, staff, inv] = await Promise.all([
    api.page<StaffUser>('/admin/users', { role: 'ADMIN', limit: 100 }),
    api.page<StaffUser>('/admin/users', { role: 'STAFF', limit: 100 }),
    api.get<StaffInvite[]>('/admin/staff-invites'),
  ]);
  people.value = [...admins.data, ...staff.data].sort(
    (a, b) =>
      Number(b.status === 'ACTIVE') - Number(a.status === 'ACTIVE') || a.name.localeCompare(b.name),
  );
  invites.value = inv.filter((i) => i.status === 'PENDING');
  loaded.value = true;
}
onMounted(load);

const ERRORS: Record<string, string> = {
  CANNOT_DEMOTE_SELF: 'You cannot change your own access. Ask another admin.',
  LAST_ADMIN: 'The shop needs at least one admin. Make someone else admin first.',
  ALREADY_HAS_ROLE: 'This person already has that access.',
  INVITE_NOT_PENDING: 'This invite was already used or has expired.',
};
const errorText = (e: unknown) => {
  const err = toApiError(e);
  return ERRORS[err.code] ?? err.message;
};

// ── Change someone's access (asks first) ───────────────────
type Change = {
  user: StaffUser;
  patch: { role?: StaffUser['role']; status?: StaffUser['status'] };
  title: string;
  text: string;
  danger: boolean;
};
const pending = ref<Change | null>(null);
const saving = ref(false);
function ask(user: StaffUser, kind: 'admin' | 'staff' | 'remove' | 'off' | 'on') {
  const first = user.name.split(' ')[0];
  const changes: Record<typeof kind, Omit<Change, 'user'>> = {
    admin: {
      patch: { role: 'ADMIN' },
      title: `Make ${user.name} an admin?`,
      text: `${first} will also see reports, manage staff and delete things.`,
      danger: false,
    },
    staff: {
      patch: { role: 'STAFF' },
      title: `Make ${user.name} staff?`,
      text: `${first} keeps orders, the counter, products and stock, but loses reports and staff management.`,
      danger: false,
    },
    remove: {
      patch: { role: 'CUSTOMER' },
      title: `Remove ${user.name} from staff?`,
      text: `${first} can still shop online, but can no longer open the staff area.`,
      danger: true,
    },
    off: {
      patch: { status: 'DISABLED' },
      title: `Turn off ${user.name}'s account?`,
      text: `${first} is signed out everywhere and cannot sign in until you turn it back on.`,
      danger: true,
    },
    on: {
      patch: { status: 'ACTIVE' },
      title: `Turn ${user.name}'s account back on?`,
      text: `${first} can sign in again with the same access as before.`,
      danger: false,
    },
  };
  pending.value = { user, ...changes[kind] };
}
async function confirm() {
  if (!pending.value) return;
  saving.value = true;
  try {
    await api.patch(`/admin/users/${pending.value.user.id}`, pending.value.patch);
    toast.add({ title: 'Access changed', color: 'success' });
    pending.value = null;
    await load();
  } catch (e) {
    toast.add({ title: 'Not changed', description: errorText(e), color: 'error' });
    pending.value = null;
  } finally {
    saving.value = false;
  }
}

// ── Invite ──────────────────────────────────────────────────
const who = ref('');
const role = ref<'STAFF' | 'ADMIN'>('STAFF');
const inviting = ref(false);
const inviteError = ref<string | null>(null);
const isEmail = computed(() => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(who.value.trim()));
const isTelegram = computed(() => /^@?[A-Za-z0-9_]{5,32}$/.test(who.value.trim()));
async function invite() {
  if (!isEmail.value && !isTelegram.value) {
    inviteError.value = 'Type a Google email (name@gmail.com) or a Telegram username (@name).';
    return;
  }
  inviting.value = true;
  inviteError.value = null;
  try {
    const value = who.value.trim();
    const inv = await api.post<StaffInvite>('/admin/staff-invites', {
      ...(isEmail.value ? { email: value } : { telegramUsername: value }),
      role: role.value,
    });
    toast.add({
      title: inv.status === 'ACCEPTED' ? 'Access given' : 'Invite saved',
      description:
        inv.status === 'ACCEPTED'
          ? 'They already had an account, so they have access now.'
          : 'They get access the first time they sign in with it (within 7 days).',
      color: 'success',
    });
    who.value = '';
    await load();
  } catch (e) {
    inviteError.value = errorText(e);
  } finally {
    inviting.value = false;
  }
}
async function revoke(inv: StaffInvite) {
  try {
    await api.del(`/admin/staff-invites/${inv.id}`);
    toast.add({ title: 'Invite cancelled', color: 'success' });
    await load();
  } catch (e) {
    toast.add({ title: 'Not cancelled', description: errorText(e), color: 'error' });
  }
}

const signIn = (u: StaffUser) =>
  [
    u.loginMethods.includes('GOOGLE') ? u.email : null,
    u.telegramUsername ? `@${u.telegramUsername} on Telegram` : null,
  ]
    .filter(Boolean)
    .join(', ') ||
  (u.email ?? 'Has not signed in yet');
</script>

<template>
  <div class="max-w-5xl px-5 py-7 sm:px-7">
    <h1 class="display text-[44px]">Staff</h1>
    <p class="max-w-xl text-[15px] text-muted">
      Admins see everything. Staff handle orders, the counter, products, stock and customers, but
      not reports, staff or activity.
    </p>

    <section class="mt-8" aria-labelledby="invite-h">
      <h2 id="invite-h" class="text-[20px] font-semibold">Add someone</h2>
      <p class="mt-1 text-sm text-muted">
        They sign in on this website with that Google account or Telegram username and get access
        straight away.
      </p>
      <form class="mt-4 flex flex-wrap items-end gap-2" @submit.prevent="invite">
        <UFormField
          label="Google email or Telegram username"
          name="who"
          class="min-w-72 flex-1 sm:max-w-md"
        >
          <UInput
            v-model="who"
            size="lg"
            class="w-full"
            placeholder="name@gmail.com or @name"
            autocomplete="off"
          />
        </UFormField>
        <UFormField label="Access" name="role">
          <USelect
            v-model="role"
            :items="[
              { label: 'Staff', value: 'STAFF' },
              { label: 'Admin', value: 'ADMIN' },
            ]"
            size="lg"
            class="w-32"
          />
        </UFormField>
        <UButton type="submit" label="Add" size="lg" :disabled="!who.trim()" :loading="inviting" />
      </form>
      <p v-if="inviteError" class="mt-2 text-sm text-alert">{{ inviteError }}</p>

      <ul v-if="invites.length" class="mt-5 border-t border-line" aria-label="Waiting to sign in">
        <li
          v-for="inv in invites"
          :key="inv.id"
          class="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line py-3 text-[15px]"
        >
          <span class="min-w-0 flex-1">
            {{ inv.email ?? `@${inv.telegramUsername} on Telegram` }}
            <span class="block text-sm text-muted">
              {{ inv.role === 'ADMIN' ? 'Admin' : 'Staff' }}, waiting for their first sign-in until
              {{ formatShopTime(inv.expiresAt).split(',')[0] }}
            </span>
          </span>
          <button type="button" class="text-sm underline underline-offset-4" @click="revoke(inv)">
            Cancel invite
          </button>
        </li>
      </ul>
    </section>

    <section class="mt-12" aria-labelledby="people-h">
      <h2 id="people-h" class="text-[20px] font-semibold">People with access</h2>
      <p v-if="!loaded" class="mt-3 text-muted" role="status">Loading…</p>
      <ul v-else class="mt-3 border-t border-line">
        <li
          v-for="u in people"
          :key="u.id"
          class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-4"
          :class="u.status === 'DISABLED' ? 'text-muted' : ''"
        >
          <UAvatar :src="u.avatarUrl ?? undefined" :alt="u.name" size="md" />
          <div class="min-w-0 flex-1">
            <p class="font-semibold">
              {{ u.name }}
              <span v-if="u.id === auth.user?.id" class="ml-1 text-sm font-normal text-muted"
                >(you)</span
              >
            </p>
            <p class="truncate text-sm text-muted">{{ signIn(u) }}</p>
          </div>
          <div class="w-36 text-sm">
            <p class="font-semibold" :class="u.status === 'DISABLED' ? 'text-alert' : ''">
              {{ u.status === 'DISABLED' ? 'Turned off' : u.role === 'ADMIN' ? 'Admin' : 'Staff' }}
            </p>
            <p class="text-muted">
              {{
                u.lastLoginAt
                  ? `Last in ${formatShopTime(u.lastLoginAt).split(',')[0]}`
                  : 'Never signed in'
              }}
            </p>
          </div>
          <UDropdownMenu
            v-if="u.id !== auth.user?.id"
            :items="[
              u.role === 'STAFF'
                ? { label: 'Make admin', onSelect: () => ask(u, 'admin') }
                : { label: 'Make staff', onSelect: () => ask(u, 'staff') },
              u.status === 'ACTIVE'
                ? { label: 'Turn off account', onSelect: () => ask(u, 'off') }
                : { label: 'Turn account back on', onSelect: () => ask(u, 'on') },
              { label: 'Remove from staff', color: 'error', onSelect: () => ask(u, 'remove') },
            ]"
          >
            <UButton
              label="Change"
              variant="outline"
              size="sm"
              trailing-icon="i-lucide-chevron-down"
            />
          </UDropdownMenu>
          <span v-else class="w-[86px]" />
        </li>
      </ul>
    </section>

    <UModal
      :open="!!pending"
      :title="pending?.title ?? ''"
      :description="pending?.text ?? ''"
      @update:open="
        (v: boolean) => {
          if (!v) pending = null;
        }
      "
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" variant="ghost" @click="pending = null" />
          <UButton
            :label="pending?.danger ? 'Yes, change it' : 'Confirm'"
            :color="pending?.danger ? 'error' : 'primary'"
            :loading="saving"
            @click="confirm"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
