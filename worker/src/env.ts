export interface Env {
  ASSETS: Fetcher;
  ROOMS: DurableObjectNamespace;
  PREP: DurableObjectNamespace;
  PLAN: DurableObjectNamespace;
  // vars
  DRIVE_ID: string;
  LIBRARY_FOLDER: string;
  READY_FOLDER: string;
  // secrets (.dev.vars locally, `wrangler secret put` in prod)
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  GOOGLE_REFRESH_TOKEN: string;
  HOST_PIN: string;
  /** HMAC key for host cookies and signed media URLs */
  SIGNING_KEY: string;
  LIVEKIT_URL: string;
  LIVEKIT_API_KEY: string;
  LIVEKIT_API_SECRET: string;
  /** shared secret the Mac prep helper sends as `x-prep-key` */
  PREP_KEY: string;
  /** GIPHY API key (optional: GIF tab hides when missing) */
  GIPHY_KEY?: string;
}

export const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    ...init,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...(init.headers || {}) },
  });

export const err = (status: number, message: string) => json({ error: message }, { status });
