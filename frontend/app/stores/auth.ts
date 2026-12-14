import { defineStore } from 'pinia';
import type { Session, User } from '~/types/api';

type Status = 'unknown' | 'signed-in' | 'guest';

/**
 * "This browser was signed in": a hint, not a secret (the login itself is the API's httpOnly
 * cookie). Without it a visitor is a guest at once — no refresh request, no 401, on every page.
 */
const HINT_KEY = 'auth:signed-in';
const hint = {
  get: () => {
    try {
      return localStorage.getItem(HINT_KEY) === '1';
    } catch {
      return true; // storage blocked: just ask the API
    }
  },
  set: (on: boolean) => {
    try {
      if (on) localStorage.setItem(HINT_KEY, '1');
      else localStorage.removeItem(HINT_KEY);
    } catch {
      // ignore
    }
  },
};

/**
 * Who is signed in. The access token lives in memory only (never localStorage); the refresh
 * token is an httpOnly cookie of the API that JavaScript cannot read. Reloading the page
 * restores the session with POST /auth/refresh.
 */
export const useAuthStore = defineStore('auth', () => {
  const config = useRuntimeConfig();
  const base = config.public.apiBase;

  const user = ref<User | null>(null);
  const accessToken = ref<string | null>(null);
  const status = ref<Status>('unknown');
  let refreshing: Promise<boolean> | null = null;

  const isStaff = computed(() => user.value?.role === 'ADMIN' || user.value?.role === 'STAFF');
  const isAdmin = computed(() => user.value?.role === 'ADMIN');

  function setSession(session: Session) {
    accessToken.value = session.accessToken;
    user.value = session.user;
    status.value = 'signed-in';
    hint.set(true);
  }

  function clear() {
    accessToken.value = null;
    user.value = null;
    status.value = 'guest';
    hint.set(false);
  }

  /** New access token from the refresh cookie. Shared: many 401s at once → one refresh. */
  function refresh(): Promise<boolean> {
    if (import.meta.server) return Promise.resolve(false);
    refreshing ??= (async () => {
      try {
        const res = await $fetch<{ data: Session }>(`${base}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
        });
        setSession(res.data);
        return true;
      } catch {
        clear();
        return false;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  /** Resolves once we know whether someone is signed in (first call restores the session). */
  async function ready(): Promise<void> {
    if (status.value !== 'unknown' || import.meta.server) return;
    if (!hint.get()) {
      status.value = 'guest';
      return;
    }
    await refresh();
  }

  async function logout() {
    await $fetch(`${base}/auth/logout`, { method: 'POST', credentials: 'include' }).catch(
      () => undefined,
    );
    clear();
  }

  /** Full-page redirect to Google, coming back to `returnTo` on this site. */
  function googleUrl(returnTo = '/') {
    return `${base}/auth/google?returnTo=${encodeURIComponent(safeReturnTo(returnTo))}`;
  }

  return {
    user,
    accessToken,
    status,
    isStaff,
    isAdmin,
    setSession,
    refresh,
    ready,
    logout,
    googleUrl,
  };
});

/** Only paths on this site, never another site ("//evil.com"). */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/';
  return value.slice(0, 300);
}
