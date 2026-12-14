<script setup lang="ts">
const config = useRuntimeConfig();
const auth = useAuthStore();
const route = useRoute();

const links = [
  { label: 'Overview', to: '/admin', exact: true },
  { label: 'Counter sale', to: '/admin/pos' },
  { label: 'Orders', to: '/admin/orders' },
  { label: 'Products', to: '/admin/products' },
  { label: 'Stock', to: '/admin/stock' },
  { label: 'Customers', to: '/admin/customers' },
  { label: 'Reports', to: '/admin/reports', admin: true },
  { label: 'Staff', to: '/admin/staff', admin: true },
  { label: 'Activity', to: '/admin/activity', admin: true },
];
const visible = computed(() => links.filter((l) => !l.admin || auth.isAdmin));
const isActive = (l: { to: string; exact?: boolean }) =>
  l.exact ? route.path === l.to : route.path.startsWith(l.to);

async function signOut() {
  await auth.logout();
  await navigateTo('/login');
}
</script>

<template>
  <div class="flex min-h-dvh flex-wrap">
    <nav
      aria-label="Staff"
      class="flex w-full flex-col gap-0.5 border-b border-line p-3 md:sticky md:top-0 md:h-dvh md:w-56 md:border-b-0 md:border-r md:p-4"
    >
      <NuxtLink to="/admin" class="wordmark px-2.5 pb-4 pt-1 text-[21px]">{{
        config.public.shopName
      }}</NuxtLink>
      <div class="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
        <NuxtLink
          v-for="link in visible"
          :key="link.to"
          :to="link.to"
          :aria-current="isActive(link) ? 'page' : undefined"
          class="flex h-10 shrink-0 items-center px-2.5 text-[15px]"
          :class="
            isActive(link) ? 'bg-[#f2f2f2] font-semibold text-ink' : 'text-muted hover:text-ink'
          "
          >{{ link.label }}</NuxtLink
        >
      </div>
      <div
        v-if="auth.user"
        class="mt-auto hidden border-t border-line px-2.5 pt-3 text-sm md:block"
      >
        <p class="font-medium">{{ auth.user.name }}</p>
        <p class="text-muted">{{ auth.user.role === 'ADMIN' ? 'Admin' : 'Staff' }}</p>
        <div class="mt-2 flex gap-3">
          <NuxtLink to="/" class="underline underline-offset-2">Store</NuxtLink>
          <button type="button" class="underline underline-offset-2" @click="signOut">
            Sign out
          </button>
        </div>
      </div>
    </nav>
    <main id="main" class="min-w-0 flex-[999_1_560px]">
      <slot />
    </main>
  </div>
</template>
