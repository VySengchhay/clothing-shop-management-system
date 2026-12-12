import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';
import type { Env } from '../../../config/env.schema.js';
import { AuthProvider } from '../../../generated/prisma/enums.js';
import { REDIS } from '../../../infra/redis/redis.module.js';
import type { ExternalIdentity } from '../auth.service.js';

/**
 * Google's OpenID Connect endpoints. Fixed values (from
 * https://accounts.google.com/.well-known/openid-configuration) so the API does not need to call
 * Google at startup.
 */
const GOOGLE_SERVER: oidc.ServerMetadata = {
  issuer: 'https://accounts.google.com',
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs',
  userinfo_endpoint: 'https://openidconnect.googleapis.com/v1/userinfo',
};

const STATE_TTL_SECONDS = 600;

interface PendingLogin {
  codeVerifier: string;
  nonce: string;
  returnTo: string;
}

export class GoogleLoginError extends Error {
  constructor(
    readonly code: 'GOOGLE_NOT_CONFIGURED' | 'GOOGLE_STATE_INVALID' | 'GOOGLE_EMAIL_UNVERIFIED',
    message: string,
  ) {
    super(message);
  }
}

/**
 * Authorization Code flow with PKCE, state and nonce.
 * The code is exchanged on the server (the client secret never reaches the browser),
 * and the ID token's issuer, audience, expiry and nonce are validated by openid-client.
 */
@Injectable()
export class GoogleOidcService {
  private readonly logger = new Logger(GoogleOidcService.name);
  private readonly config: oidc.Configuration | null;
  private readonly redirectUri: string | undefined;

  constructor(
    config: ConfigService<Env, true>,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    const clientId = config.get('GOOGLE_CLIENT_ID', { infer: true });
    const clientSecret = config.get('GOOGLE_CLIENT_SECRET', { infer: true });
    this.redirectUri = config.get('GOOGLE_REDIRECT_URI', { infer: true });

    if (clientId && clientSecret && this.redirectUri) {
      this.config = new oidc.Configuration(GOOGLE_SERVER, clientId, clientSecret);
    } else {
      this.config = null;
      this.logger.warn('Google login is not configured (GOOGLE_CLIENT_ID / SECRET / REDIRECT_URI)');
    }
  }

  get enabled(): boolean {
    return this.config !== null;
  }

  /** Builds the Google sign-in URL and remembers the PKCE verifier and nonce under `state`. */
  async start(returnTo: string): Promise<{ url: string; state: string }> {
    const config = this.requireConfig();
    const state = randomBytes(24).toString('base64url');
    const nonce = randomBytes(24).toString('base64url');
    const codeVerifier = oidc.randomPKCECodeVerifier();

    const pending: PendingLogin = { codeVerifier, nonce, returnTo };
    await this.redis.set(this.key(state), JSON.stringify(pending), 'EX', STATE_TTL_SECONDS);

    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: this.redirectUri!,
      scope: 'openid email profile',
      response_type: 'code',
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    });
    return { url: url.href, state };
  }

  /**
   * Validates Google's answer and returns who signed in.
   * @param query the callback's query string (code, state, ...)
   * @param cookieState the state stored in this browser's cookie at start()
   */
  async finish(
    query: URLSearchParams,
    cookieState: string | undefined,
  ): Promise<{ identity: ExternalIdentity; returnTo: string }> {
    const config = this.requireConfig();
    const state = query.get('state');
    if (!state || !cookieState || state !== cookieState) {
      throw new GoogleLoginError('GOOGLE_STATE_INVALID', 'Login state does not match this browser');
    }

    // getdel: a state can be used once.
    const raw = await this.redis.getdel(this.key(state));
    if (!raw) {
      throw new GoogleLoginError('GOOGLE_STATE_INVALID', 'Login expired or already used');
    }
    const pending = JSON.parse(raw) as PendingLogin;

    // Rebuild the callback URL from the configured redirect URI (not from the Host header,
    // which is the load balancer's view), so it matches what Google expects byte for byte.
    const callbackUrl = new URL(this.redirectUri!);
    callbackUrl.search = query.toString();

    const tokens = await oidc.authorizationCodeGrant(config, callbackUrl, {
      pkceCodeVerifier: pending.codeVerifier,
      expectedState: state,
      expectedNonce: pending.nonce,
      idTokenExpected: true,
    });
    const claims = tokens.claims();
    if (!claims) {
      throw new GoogleLoginError('GOOGLE_STATE_INVALID', 'Google returned no ID token');
    }

    const email = typeof claims.email === 'string' ? claims.email : undefined;
    const emailVerified = claims.email_verified === true;
    if (!email || !emailVerified) {
      throw new GoogleLoginError('GOOGLE_EMAIL_UNVERIFIED', 'Google account email is not verified');
    }

    const name =
      (typeof claims.name === 'string' && claims.name.trim()) || email.split('@')[0] || 'Customer';

    return {
      returnTo: pending.returnTo,
      identity: {
        provider: AuthProvider.GOOGLE,
        providerUserId: claims.sub,
        email,
        emailVerified,
        name: name.slice(0, 100),
        avatarUrl: typeof claims.picture === 'string' ? claims.picture : undefined,
      },
    };
  }

  private requireConfig(): oidc.Configuration {
    if (!this.config) {
      throw new GoogleLoginError('GOOGLE_NOT_CONFIGURED', 'Google login is not configured');
    }
    return this.config;
  }

  private key(state: string): string {
    return `auth:google:state:${state}`;
  }
}
