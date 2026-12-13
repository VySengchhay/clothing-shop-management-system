// Loaded by the e2e config after dotenv: test-only values for settings a developer's .env may not have.
process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET ??= 'e2e-only-secret-e2e-only-secret-e2e-only-secret';
process.env.GOOGLE_CLIENT_ID ??= 'e2e-client-id.apps.googleusercontent.com';
process.env.GOOGLE_CLIENT_SECRET ??= 'GOCSPX-e2e-only';
process.env.GOOGLE_REDIRECT_URI ??= 'http://localhost:4000/api/v1/auth/google/callback';
process.env.TELEGRAM_BOT_TOKEN ??= '123456789:e2e-only-telegram-bot-token';
process.env.TELEGRAM_BOT_USERNAME ??= 'e2e_shop_bot';
process.env.JOBS_ENABLED = 'false'; // tests call the payment service directly
process.env.BAKONG_MODE = 'mock';
// Many requests from one IP in a few seconds: limits have their own test (rate-limit.e2e-spec.ts).
process.env.RATE_LIMIT_ENABLED = 'false';
