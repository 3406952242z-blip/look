const defaultServerBaseUrl = "http://localhost:3001";

export function getServerBaseUrl() {
  // Must access process.env.NEXT_PUBLIC_* directly — webpack DefinePlugin
  // only replaces direct references, not indirect access via a variable.
  const raw = process.env.NEXT_PUBLIC_SERVER_BASE_URL;
  // Explicitly set to empty = same-origin mode (dev gateway / tunnel /
  // LAN access all work because requests hit whatever host serves the page).
  if (raw !== undefined && raw.trim() === "") return "";
  return raw?.trim() || defaultServerBaseUrl;
}


/**
 * Resolve a stored asset path into something an <img> can load.
 *
 * The server stores public-bucket paths as browser-relative strings
 * ("/storage/v1/object/public/<bucket>/<path>") so the same row works against
 * a cloud Supabase and against the local gateway. Relative paths must be
 * prefixed with the API base, otherwise the browser asks Next.js for them and
 * gets a 404 HTML page back.
 */
export function resolveAssetUrl(
  path: string | null | undefined,
): string | null {
  const raw = path?.trim();
  if (!raw) return null;
  if (/^(https?:|data:|blob:)/.test(raw)) return raw;
  const suffix = raw.startsWith("/") ? raw : `/${raw}`;
  // /storage/v1/* is served by Supabase Storage, not by the API server. Locally
  // that is the gateway (NEXT_PUBLIC_SUPABASE_URL); in the cloud it is the
  // Supabase project URL. Routing it through getServerBaseUrl() hits Next.js,
  // which has no /storage route and answers with a 404 HTML page.
  if (suffix.startsWith("/storage/v1/")) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    if (supabaseUrl) return `${supabaseUrl}${suffix}`;
  }
  return `${getServerBaseUrl()}${suffix}`;
}

export type WebEnv = {
  serverBaseUrl: string;
  supabaseAnonKey: string;
  supabaseUrl: string;
};

export function loadWebEnv(overrides: Partial<WebEnv> = {}): WebEnv {
  return {
    serverBaseUrl: overrides.serverBaseUrl ?? getServerBaseUrl(),
    supabaseUrl:
      overrides.supabaseUrl ??
      requireEnv(
        "NEXT_PUBLIC_SUPABASE_URL",
        process.env.NEXT_PUBLIC_SUPABASE_URL,
      ),
    supabaseAnonKey:
      overrides.supabaseAnonKey ??
      requireEnv(
        "NEXT_PUBLIC_SUPABASE_ANON_KEY",
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      ),
  };
}

function requireEnv(name: string, value: string | undefined) {
  const normalizedValue = value?.trim();

  if (!normalizedValue) {
    throw new Error(`Missing required browser env: ${name}`);
  }

  return normalizedValue;
}
