import crypto, { type KeyObject } from "node:crypto";
import * as errors from "../errors";

export interface CasdoorBearerClaims extends Record<string, unknown> {
  sub: string;
  iss: string;
  aud: string | string[];
  exp: number;
  nbf?: number;
  tokenType: string;
  email?: string;
  name?: string;
  preferred_username?: string;
}

export interface CasdoorBearerVerifyResult {
  sub: string;
  claims: CasdoorBearerClaims;
}

export interface CasdoorBearerConfig {
  jwksUrl: string;
  allowedIssuers: string[];
  allowedAudiences: string[];
  cacheTtlMs?: number;
  refreshCooldownMs?: number;
  clockSkewSec?: number;
}

export interface CasdoorBearerDeps {
  config?: CasdoorBearerConfig;
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
  cache?: JwksCacheState;
}

interface JwkEntry {
  kid?: string;
  kty?: string;
  use?: string;
  alg?: string;
  n?: string;
  e?: string;
  [key: string]: unknown;
}

export interface JwksCacheState {
  keysByKid: Map<string, KeyObject>;
  allKeys: KeyObject[];
  fetchedAtMs: number;
  lastAttemptMs: number;
  inFlight: Promise<void> | null;
}

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;
const DEFAULT_REFRESH_COOLDOWN_MS = 30 * 1000;
const DEFAULT_CLOCK_SKEW_SEC = 30;
const JWKS_TIMEOUT_MS = 5000;

export function createJwksCacheState(): JwksCacheState {
  return {
    keysByKid: new Map(),
    allKeys: [],
    fetchedAtMs: 0,
    lastAttemptMs: 0,
    inFlight: null,
  };
}

const defaultJwksCache = createJwksCacheState();

export function resetDefaultJwksCache(): void {
  defaultJwksCache.keysByKid.clear();
  defaultJwksCache.allKeys = [];
  defaultJwksCache.fetchedAtMs = 0;
  defaultJwksCache.lastAttemptMs = 0;
  defaultJwksCache.inFlight = null;
}

function splitCsv(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function normalizeIssuer(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export function getCasdoorBearerConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): CasdoorBearerConfig {
  const endpoint = normalizeIssuer(env.CASDOOR_ENDPOINT || "");
  const jwksUrl = (env.CASDOOR_JWKS_URL || (endpoint ? `${endpoint}/.well-known/jwks` : "")).trim();
  const allowedIssuers = Array.from(
    new Set([endpoint, ...splitCsv(env.CASDOOR_ALLOWED_ISSUERS).map(normalizeIssuer)].filter(Boolean)),
  );
  const allowedAudiences = Array.from(
    new Set([...splitCsv(env.CASDOOR_ALLOWED_AUDIENCES), (env.CASDOOR_CLIENT_ID || "").trim()].filter(Boolean)),
  );

  return {
    jwksUrl,
    allowedIssuers,
    allowedAudiences,
  };
}

/**
 * Extracts a Bearer token from an HTTP Authorization header.
 * Returns `null` if no Authorization header is present.
 * Throws `BearerUnauthorized` if an Authorization header is present but not a valid Bearer token.
 */
export function extractBearerToken(authorizationHeader: string | null | undefined): string | null {
  if (authorizationHeader === null || authorizationHeader === undefined) {
    return null;
  }
  const trimmed = authorizationHeader.trim();
  if (!trimmed) {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
  if (!match || !match[1]) {
    throw errors.BearerUnauthorized();
  }
  return match[1];
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> {
  try {
    const raw = Buffer.from(segment, "base64url").toString("utf-8");
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("JWT segment must be an object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw errors.BearerUnauthorized();
  }
}

function validateJwtClaims(
  claims: Record<string, unknown>,
  config: CasdoorBearerConfig,
  nowSec: number,
  clockSkewSec: number,
): asserts claims is CasdoorBearerClaims {
  const sub = claims.sub;
  if (typeof sub !== "string" || !sub.trim()) {
    throw errors.BearerUnauthorized();
  }

  if (claims.tokenType !== "access-token") {
    throw errors.BearerUnauthorized();
  }

  const iss = claims.iss;
  if (typeof iss !== "string" || !config.allowedIssuers.includes(normalizeIssuer(iss))) {
    throw errors.BearerUnauthorized();
  }

  const aud = claims.aud;
  const audiences = Array.isArray(aud)
    ? aud.filter((item): item is string => typeof item === "string")
    : typeof aud === "string"
      ? [aud]
      : [];
  const hasAllowedAudience = audiences.some((item) => config.allowedAudiences.includes(item.trim()));
  if (!hasAllowedAudience) {
    throw errors.BearerUnauthorized();
  }

  const exp = claims.exp;
  if (typeof exp !== "number" || !Number.isFinite(exp) || nowSec > exp + clockSkewSec) {
    throw errors.BearerUnauthorized();
  }

  const nbf = claims.nbf;
  if (nbf !== undefined && (typeof nbf !== "number" || !Number.isFinite(nbf) || nowSec + clockSkewSec < nbf)) {
    throw errors.BearerUnauthorized();
  }
}

async function fetchAndStoreJwks(
  jwksUrl: string,
  cache: JwksCacheState,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<void> {
  if (cache.inFlight) {
    return cache.inFlight;
  }

  cache.lastAttemptMs = nowMs;
  cache.inFlight = (async () => {
    let resp: Response;
    try {
      resp = await fetchImpl(jwksUrl, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(JWKS_TIMEOUT_MS),
      });
    } catch {
      throw errors.IdentityProviderUnavailable();
    }

    if (!resp.ok) {
      throw errors.IdentityProviderUnavailable();
    }

    let body: unknown;
    try {
      body = await resp.json();
    } catch {
      throw errors.IdentityProviderUnavailable();
    }

    const keysRaw = (body as { keys?: unknown })?.keys;
    if (!Array.isArray(keysRaw)) {
      throw errors.IdentityProviderUnavailable();
    }

    const nextByKid = new Map<string, KeyObject>();
    const nextAll: KeyObject[] = [];
    for (const rawKey of keysRaw) {
      if (typeof rawKey !== "object" || rawKey === null) continue;
      const entry = rawKey as JwkEntry;
      if (entry.kty !== "RSA") continue;
      if (entry.use && entry.use !== "sig") continue;
      if (entry.alg && entry.alg !== "RS256") continue;
      if (typeof entry.n !== "string" || typeof entry.e !== "string") continue;

      try {
        const keyObject = crypto.createPublicKey({
          key: {
            kty: "RSA",
            n: entry.n,
            e: entry.e,
          },
          format: "jwk",
        });
        nextAll.push(keyObject);
        if (typeof entry.kid === "string" && entry.kid) {
          nextByKid.set(entry.kid, keyObject);
        }
      } catch {
        // Skip malformed individual JWK entries.
      }
    }

    if (nextAll.length === 0) {
      throw errors.IdentityProviderUnavailable();
    }

    cache.keysByKid = nextByKid;
    cache.allKeys = nextAll;
    cache.fetchedAtMs = nowMs;
  })().finally(() => {
    cache.inFlight = null;
  });

  return cache.inFlight;
}

async function resolveCandidateKeys(
  kid: string | undefined,
  config: CasdoorBearerConfig,
  cache: JwksCacheState,
  fetchImpl: typeof fetch,
  nowMs: number,
): Promise<KeyObject[]> {
  const ttlMs = config.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
  const cooldownMs = config.refreshCooldownMs ?? DEFAULT_REFRESH_COOLDOWN_MS;
  const cacheExpired = cache.allKeys.length === 0 || nowMs - cache.fetchedAtMs >= ttlMs;

  if (cacheExpired) {
    try {
      await fetchAndStoreJwks(config.jwksUrl, cache, fetchImpl, nowMs);
    } catch (err) {
      // Allow stale cached keys if IdP briefly fails, unless no keys are cached yet.
      if (cache.allKeys.length === 0) {
        throw err;
      }
    }
  }

  if (kid) {
    let key = cache.keysByKid.get(kid);
    if (!key && nowMs - cache.lastAttemptMs >= cooldownMs) {
      try {
        await fetchAndStoreJwks(config.jwksUrl, cache, fetchImpl, nowMs);
        key = cache.keysByKid.get(kid);
      } catch (err) {
        if (!key) throw err;
      }
    }
    return key ? [key] : [];
  }

  return cache.allKeys;
}

export async function verifyCasdoorBearerToken(
  token: string,
  deps: CasdoorBearerDeps = {},
): Promise<CasdoorBearerVerifyResult> {
  const config = deps.config ?? getCasdoorBearerConfigFromEnv();
  if (
    !config.jwksUrl ||
    config.allowedIssuers.length === 0 ||
    config.allowedAudiences.length === 0
  ) {
    throw errors.BearerUnauthorized();
  }

  const parts = token.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw errors.BearerUnauthorized();
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson(headerB64);
  if (header.alg !== "RS256") {
    throw errors.BearerUnauthorized();
  }
  const kid = typeof header.kid === "string" && header.kid.trim() ? header.kid.trim() : undefined;

  const claims = decodeBase64UrlJson(payloadB64);
  const nowMs = (deps.nowMs ?? Date.now)();
  const nowSec = Math.floor(nowMs / 1000);
  const clockSkewSec = config.clockSkewSec ?? DEFAULT_CLOCK_SKEW_SEC;

  validateJwtClaims(claims, config, nowSec, clockSkewSec);

  const cache = deps.cache ?? defaultJwksCache;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const candidateKeys = await resolveCandidateKeys(kid, config, cache, fetchImpl, nowMs);
  if (candidateKeys.length === 0) {
    throw errors.BearerUnauthorized();
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf-8");
  const signature = Buffer.from(signatureB64, "base64url");
  const verified = candidateKeys.some((key) => {
    try {
      return crypto.verify("RSA-SHA256", signingInput, key, signature);
    } catch {
      return false;
    }
  });

  if (!verified) {
    throw errors.BearerUnauthorized();
  }

  return {
    sub: claims.sub.trim(),
    claims,
  };
}
