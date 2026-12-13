/** Restore the session as the app starts in the browser (pages that need it wait in middleware). */
export default defineNuxtPlugin(() => {
  void useAuthStore().ready();
});
