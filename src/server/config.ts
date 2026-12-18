import 'server-only';
import {Failure} from '../lib/contracts';

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Failure('unavailable', `${name} 설정이 필요합니다. .env.example을 참고해 서버 환경에 설정하세요.`);
  }
  return value;
}

function checkUnavailable(req: Request) {
  const mode = process.env.APP_MODE?.trim();
  if (!mode) return 'cfg:mode_missing';
  if (mode !== 'demo' && new URL(req.url).pathname === '/api/demo/session') return 'cfg:demo_path';

  const rawUrl = process.env.APP_URL?.trim();
  if (!rawUrl) return 'cfg:app_url_missing';
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return 'cfg:app_url_invalid';
  }
  if (process.env.VERCEL && url.protocol !== 'https:') return 'cfg:app_url_https';
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  ) {
    return 'cfg:app_url_parts';
  }

  if (mode !== 'live') return 'cfg:mode_not_live';
  const policy = process.env.IDENTITY_POLICY ?? 'production';
  if (policy !== 'production' && policy !== 'test_only') return 'cfg:policy_invalid';

  if (policy === 'test_only') {
    if (process.env.VERCEL_ENV === 'production') return 'cfg:test_in_prod';
    if (process.env.ISOLATED_TEST !== 'confirmed') return 'cfg:isolated_test';
    if (!process.env.TEST_SUPABASE_URL || !process.env.TEST_LIVEKIT_URL) return 'cfg:test_urls_missing';
    if (process.env.TEST_SUPABASE_URL !== process.env.NEXT_PUBLIC_SUPABASE_URL) return 'cfg:supabase_url_mismatch';
    if (process.env.TEST_LIVEKIT_URL !== process.env.LIVEKIT_URL) return 'cfg:livekit_url_mismatch';
  }

  const endpoint = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!endpoint) return 'cfg:endpoint_missing';
  try {
    if (new URL(endpoint).protocol !== 'https:') return 'cfg:endpoint_https';
  } catch {
    return 'cfg:endpoint_invalid';
  }

  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!key || !/^sb_publishable_[\w-]+$/.test(key)) return 'cfg:key_format';

  return null;
}

export function config(req: Request) {
  try {
    const mode = required('APP_MODE');
    if (mode !== 'demo' && new URL(req.url).pathname === '/api/demo/session') throw new Failure('not_found');
    const url = new URL(required('APP_URL'));
    if (process.env.VERCEL && url.protocol !== 'https:') throw new Failure('unavailable');
    if (
      !['https:', 'http:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    ) {
      throw new Failure('unavailable');
    }

    const origin = req.headers.get('origin');
    const allowedOrigins = new Set([url.origin]);
    if (process.env.VERCEL_ENV === 'preview') {
      for (const host of [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL]) {
        const normalized = host?.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
        if (normalized) allowedOrigins.add(`https://${normalized}`);
      }
    }
    if (req.method !== 'GET' && (!origin || !allowedOrigins.has(origin))) throw new Failure('forbidden');

    if (mode === 'demo') {
      if (
        process.env.VERCEL ||
        !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
        req.headers.get('host') !== url.host ||
        required('AI_MODE') !== 'off'
      ) {
        throw new Failure('forbidden');
      }
      return {mode} as const;
    }

    const policy = process.env.IDENTITY_POLICY ?? 'production';
    if (mode !== 'live' || (policy !== 'production' && policy !== 'test_only')) throw new Failure('unavailable');
    if (
      policy === 'test_only' &&
      (process.env.VERCEL_ENV === 'production' ||
        process.env.ISOLATED_TEST !== 'confirmed' ||
        !process.env.TEST_SUPABASE_URL ||
        !process.env.TEST_LIVEKIT_URL ||
        process.env.TEST_SUPABASE_URL !== process.env.NEXT_PUBLIC_SUPABASE_URL ||
        process.env.TEST_LIVEKIT_URL !== process.env.LIVEKIT_URL)
    ) {
      throw new Failure('unavailable');
    }

    const endpoint = required('NEXT_PUBLIC_SUPABASE_URL');
    const key = required('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
    if (!/^sb_publishable_[\w-]+$/.test(key) || new URL(endpoint).protocol !== 'https:') {
      throw new Failure('unavailable');
    }
    return {mode, endpoint, key, policy, origin: url.origin} as const;
  } catch (err) {
    if (err instanceof Failure && err.code === 'unavailable') {
      const tag = checkUnavailable(req);
      console.error('[config-check]', tag ?? 'cfg:unknown_unavailable', {
        hasMode: Boolean(process.env.APP_MODE?.trim()),
        hasUrl: Boolean(process.env.APP_URL?.trim()),
        policy: process.env.IDENTITY_POLICY ?? 'production',
        isolated: process.env.ISOLATED_TEST ?? null,
        sbMatch: process.env.TEST_SUPABASE_URL === process.env.NEXT_PUBLIC_SUPABASE_URL,
        lkMatch: process.env.TEST_LIVEKIT_URL === process.env.LIVEKIT_URL,
        hasEndpoint: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()),
        keyPrefix: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim().slice(0, 14) ?? null,
      });
    }
    throw err;
  }
}

export type LiveSettings = Extract<ReturnType<typeof config>, {mode: 'live'}>;