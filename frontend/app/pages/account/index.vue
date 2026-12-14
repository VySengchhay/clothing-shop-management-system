<script setup lang="ts">
definePageMeta({ middleware: 'auth' });
useHead({ title: 'Your account' });
const auth = useAuthStore();

async function signOut() {
  await auth.logout();
  await navigateTo('/');
}
</script>

<template>
  <section class="mx-auto max-w-3xl px-4 pt-4 sm:px-6">
    <BackLink class="-ml-0.5" fallback="/" />
    <h1 class="display text-[56px]">Your account</h1>
    <div v-if="auth.user" class="mt-6 flex items-center gap-4">
      <UAvatar :src="auth.user.avatarUrl ?? undefined" :alt="auth.user.name" size="xl" />
      <div>
        <p class="font-semibold">{{ auth.user.name }}</p>
        <p class="text-muted">{{ auth.user.email }}</p>
      </div>
    </div>
    <div class="mt-8 flex flex-wrap gap-3">
      <UButton to="/account/orders" label="Your orders" size="lg" />
      <UButton v-if="auth.isStaff" to="/admin" label="Staff area" size="lg" variant="outline" />
      <UButton label="Sign out" size="lg" variant="ghost" @click="signOut" />
    </div>
  </section>
</template>
