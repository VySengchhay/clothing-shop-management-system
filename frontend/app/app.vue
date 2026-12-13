<template>
  <UApp :toaster="{ position: 'bottom-center' }">
    <NuxtLoadingIndicator color="#000" :height="2" />
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </UApp>
</template>
