// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  modules: ['@nuxt/ui', '@pinia/nuxt'],
  css: ['~/assets/css/main.css'],
  devtools: { enabled: false },

  runtimeConfig: {
    // Server-side rendering inside Docker reaches the API by its service name (NUXT_API_BASE_SERVER);
    // empty = the same address the browser uses.
    apiBaseServer: '',
    public: {
      // Overridden at run time by NUXT_PUBLIC_API_BASE, NUXT_PUBLIC_SITE_URL, NUXT_PUBLIC_SHOP_NAME
      apiBase: 'http://localhost:4000/api/v1',
      siteUrl: 'http://localhost:3000',
      shopName: 'Chochic & Co',
    },
  },

  // The store is server-rendered (fast first page, link previews). Pages that depend on who is
  // signed in render in the browser only: the login lives in an httpOnly cookie of the API's
  // domain, which this server never sees.
  routeRules: {
    '/admin/**': { ssr: false },
    '/account/**': { ssr: false },
    '/checkout/**': { ssr: false },
    '/bag': { ssr: false },
    '/auth/**': { ssr: false },
    '/login': { ssr: false },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      titleTemplate: '%s',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#ffffff' },
      ],
      // Archivo with its width axis (62–125): the narrow, heavy category names of design A.
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&display=swap',
        },
      ],
    },
  },

  colorMode: { preference: 'light', fallback: 'light' },
  // Fonts come from the Google Fonts link above (the fonts module cannot load a width axis).
  ui: { fonts: false, theme: { colors: ['primary', 'neutral', 'error', 'warning', 'success'] } },
  typescript: { strict: true },
});
