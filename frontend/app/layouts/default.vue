<script setup lang="ts">
const config = useRuntimeConfig();
const auth = useAuthStore();
const bag = useBagStore();
</script>

<template>
  <div class="flex min-h-dvh flex-col">
    <a
      href="#main"
      class="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:bg-white focus:px-3 focus:py-2"
      >Skip to content</a
    >
    <header class="sticky top-0 z-30 border-b border-transparent bg-white/95 backdrop-blur">
      <div class="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <NuxtLink to="/" class="wordmark text-[21px]">{{ config.public.shopName }}</NuxtLink>
        <nav aria-label="Shop" class="flex items-center gap-1">
          <UButton
            to="/search"
            icon="i-lucide-search"
            color="neutral"
            variant="ghost"
            size="lg"
            aria-label="Search"
          />
          <UButton
            :to="auth.status === 'signed-in' ? '/account' : '/login'"
            icon="i-lucide-user"
            color="neutral"
            variant="ghost"
            size="lg"
            :aria-label="auth.status === 'signed-in' ? 'Your account' : 'Sign in'"
          />
          <UButton
            to="/bag"
            icon="i-lucide-shopping-bag"
            color="neutral"
            variant="ghost"
            size="lg"
            class="relative"
            :aria-label="
              bag.count ? `Bag, ${bag.count} ${bag.count === 1 ? 'item' : 'items'}` : 'Bag'
            "
          >
            <ClientOnly>
              <span
                v-if="bag.count"
                class="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-ink px-1 text-[10px] font-bold text-white"
                aria-hidden="true"
                >{{ bag.count }}</span
              >
            </ClientOnly>
          </UButton>
        </nav>
      </div>
    </header>

    <main id="main" class="flex-1">
      <slot />
    </main>

    <footer class="mt-16 border-t border-line">
      <div
        class="mx-auto grid max-w-7xl gap-6 px-4 py-10 text-sm text-muted sm:grid-cols-[1fr_auto] sm:px-6"
      >
        <p class="max-w-md leading-relaxed">
          Pay with any Cambodian bank app through Bakong, then collect your order at the shop.
        </p>
        <p>© {{ new Date().getFullYear() }} {{ config.public.shopName }}</p>
      </div>
    </footer>
  </div>
</template>
