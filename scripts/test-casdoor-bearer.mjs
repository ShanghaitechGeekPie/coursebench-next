import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import test from "node:test";
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Register a tiny ESM loader so extensionless relative TS imports inside `src/server/`
// work directly under Node 22's built-in TypeScript support without installing packages.
const loaderSource = `
import fs from "node:fs";
import path from "node:path";
import { stripTypeScriptTypes } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";

const rootDir = ${JSON.stringify(rootDir)};

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/") && !specifier.endsWith(".ts")) {
    const candidate = path.resolve(rootDir, "src", specifier.slice(2) + ".ts");
    if (fs.existsSync(candidate)) {
      return nextResolve(pathToFileURL(candidate).href, context);
    }
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    !specifier.endsWith(".ts") &&
    !specifier.endsWith(".js") &&
    !specifier.endsWith(".mjs") &&
    context.parentURL?.startsWith("file://")
  ) {
    const parentPath = fileURLToPath(context.parentURL);
    const candidate = path.resolve(path.dirname(parentPath), specifier + ".ts");
    if (fs.existsSync(candidate)) {
      return nextResolve(pathToFileURL(candidate).href, context);
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".ts")) {
    const source = fs.readFileSync(fileURLToPath(url), "utf8");
    const transformed = stripTypeScriptTypes(source, { mode: "transform" });
    return {
      format: "module",
      shortCircuit: true,
      source: transformed,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

const bearer = await import(pathToFileURL(path.join(rootDir, "src/server/auth/bearer.ts")).href);
const errors = await import(pathToFileURL(path.join(rootDir, "src/server/errors.ts")).href);

function makeKeyPair() {
  return crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "jwk" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
}

function signJwt({ header, payload, privateKeyPem }) {
  const encodedHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const input = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(input), privateKeyPem).toString("base64url");
  return `${input}.${signature}`;
}

const KEY_1 = makeKeyPair();
const KEY_2 = makeKeyPair();
const BASE_CONFIG = {
  jwksUrl: "https://auth.geekpie.club/.well-known/jwks",
  allowedIssuers: ["https://auth.geekpie.club"],
  allowedAudiences: ["833e27462c104f1f3406", "coursebench-web-client"],
  cacheTtlMs: 300_000,
  refreshCooldownMs: 30_000,
  clockSkewSec: 30,
};

function validClaims(nowSec, overrides = {}) {
  return {
    iss: "https://auth.geekpie.club",
    aud: "833e27462c104f1f3406",
    sub: "casdoor_user_123",
    exp: nowSec + 300,
    nbf: nowSec - 10,
    tokenType: "access-token",
    email: "alice@shanghaitech.edu.cn",
    name: "Alice",
    ...overrides,
  };
}

function jwksFetchMock(keys, onCall) {
  return async (url) => {
    if (onCall) onCall(url);
    return {
      ok: true,
      status: 200,
      async json() {
        return { keys };
      },
    };
  };
}

test("extractBearerToken parses valid headers and rejects malformed ones", () => {
  assert.equal(bearer.extractBearerToken(null), null);
  assert.equal(bearer.extractBearerToken("   "), null);
  assert.equal(bearer.extractBearerToken("Bearer abc.def.ghi"), "abc.def.ghi");
  assert.equal(bearer.extractBearerToken("bearer   tok_123 "), "tok_123");

  assert.throws(
    () => bearer.extractBearerToken("Basic dXNlcjpwYXNz"),
    (err) => err instanceof errors.AppError && err.statusCode === 401 && err.errno === "36",
  );
  assert.throws(
    () => bearer.extractBearerToken("Bearer "),
    (err) => err instanceof errors.AppError && err.statusCode === 401 && err.errno === "36",
  );
});

test("verifyCasdoorBearerToken accepts valid RS256 access token and caches JWKS", async () => {
  let nowMs = 1_700_000_000_000;
  let fetchCount = 0;
  const cache = bearer.createJwksCacheState();
  const fetchImpl = jwksFetchMock(
    [{ ...KEY_1.publicKey, kid: "kid-1", use: "sig", alg: "RS256" }],
    () => {
      fetchCount += 1;
    },
  );

  const token = signJwt({
    header: { alg: "RS256", typ: "JWT", kid: "kid-1" },
    payload: validClaims(Math.floor(nowMs / 1000)),
    privateKeyPem: KEY_1.privateKey,
  });

  const res1 = await bearer.verifyCasdoorBearerToken(token, {
    config: BASE_CONFIG,
    cache,
    fetchImpl,
    nowMs: () => nowMs,
  });
  assert.equal(res1.sub, "casdoor_user_123");
  assert.equal(fetchCount, 1);

  nowMs += 10_000;
  const res2 = await bearer.verifyCasdoorBearerToken(token, {
    config: BASE_CONFIG,
    cache,
    fetchImpl,
    nowMs: () => nowMs,
  });
  assert.equal(res2.sub, "casdoor_user_123");
  assert.equal(fetchCount, 1, "expected second verification within TTL to hit JWKS cache");
});

test("verifyCasdoorBearerToken refreshes JWKS on rotated kid after cooldown", async () => {
  let nowMs = 1_700_000_000_000;
  let jwksPhase = 1;
  let fetchCount = 0;
  const cache = bearer.createJwksCacheState();
  const fetchImpl = async () => {
    fetchCount += 1;
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          keys:
            jwksPhase === 1
              ? [{ ...KEY_1.publicKey, kid: "kid-1", use: "sig", alg: "RS256" }]
              : [
                  { ...KEY_1.publicKey, kid: "kid-1", use: "sig", alg: "RS256" },
                  { ...KEY_2.publicKey, kid: "kid-2", use: "sig", alg: "RS256" },
                ],
        };
      },
    };
  };

  const tok1 = signJwt({
    header: { alg: "RS256", kid: "kid-1" },
    payload: validClaims(Math.floor(nowMs / 1000)),
    privateKeyPem: KEY_1.privateKey,
  });
  await bearer.verifyCasdoorBearerToken(tok1, {
    config: BASE_CONFIG,
    cache,
    fetchImpl,
    nowMs: () => nowMs,
  });
  assert.equal(fetchCount, 1);

  jwksPhase = 2;
  nowMs += 31_000; // past refreshCooldownMs
  const tok2 = signJwt({
    header: { alg: "RS256", kid: "kid-2" },
    payload: validClaims(Math.floor(nowMs / 1000)),
    privateKeyPem: KEY_2.privateKey,
  });
  const res2 = await bearer.verifyCasdoorBearerToken(tok2, {
    config: BASE_CONFIG,
    cache,
    fetchImpl,
    nowMs: () => nowMs,
  });
  assert.equal(res2.sub, "casdoor_user_123");
  assert.equal(fetchCount, 2);
});

test("verifyCasdoorBearerToken rejects tampered, wrong alg, wrong aud/iss, id_token, and expired tokens", async () => {
  const nowMs = 1_700_000_000_000;
  const nowSec = Math.floor(nowMs / 1000);
  const fetchImpl = jwksFetchMock([{ ...KEY_1.publicKey, kid: "kid-1", use: "sig", alg: "RS256" }]);

  const cases = [
    signJwt({
      header: { alg: "RS256", kid: "kid-1" },
      payload: validClaims(nowSec),
      privateKeyPem: KEY_2.privateKey, // wrong key
    }),
    signJwt({
      header: { alg: "none", kid: "kid-1" },
      payload: validClaims(nowSec),
      privateKeyPem: KEY_1.privateKey,
    }),
    signJwt({
      header: { alg: "RS256", kid: "kid-1" },
      payload: validClaims(nowSec, { aud: "untrusted-client-id" }),
      privateKeyPem: KEY_1.privateKey,
    }),
    signJwt({
      header: { alg: "RS256", kid: "kid-1" },
      payload: validClaims(nowSec, { iss: "https://evil.example.com" }),
      privateKeyPem: KEY_1.privateKey,
    }),
    signJwt({
      header: { alg: "RS256", kid: "kid-1" },
      payload: validClaims(nowSec, { tokenType: "id-token" }),
      privateKeyPem: KEY_1.privateKey,
    }),
    signJwt({
      header: { alg: "RS256", kid: "kid-1" },
      payload: validClaims(nowSec, { exp: nowSec - 120 }),
      privateKeyPem: KEY_1.privateKey,
    }),
    signJwt({
      header: { alg: "RS256", kid: "kid-1" },
      payload: validClaims(nowSec, { nbf: nowSec + 120 }),
      privateKeyPem: KEY_1.privateKey,
    }),
    signJwt({
      header: { alg: "RS256", kid: "kid-1" },
      payload: validClaims(nowSec, { sub: "" }),
      privateKeyPem: KEY_1.privateKey,
    }),
  ];

  for (const badToken of cases) {
    await assert.rejects(
      () =>
        bearer.verifyCasdoorBearerToken(badToken, {
          config: BASE_CONFIG,
          cache: bearer.createJwksCacheState(),
          fetchImpl,
          nowMs: () => nowMs,
        }),
      (err) => err instanceof errors.AppError && err.statusCode === 401 && err.errno === "36",
    );
  }
});

test("verifyCasdoorBearerToken returns 503 when JWKS is cold and IdP is unreachable", async () => {
  const nowMs = 1_700_000_000_000;
  const token = signJwt({
    header: { alg: "RS256", kid: "kid-1" },
    payload: validClaims(Math.floor(nowMs / 1000)),
    privateKeyPem: KEY_1.privateKey,
  });

  await assert.rejects(
    () =>
      bearer.verifyCasdoorBearerToken(token, {
        config: BASE_CONFIG,
        cache: bearer.createJwksCacheState(),
        fetchImpl: async () => {
          throw new Error("network down");
        },
        nowMs: () => nowMs,
      }),
    (err) => err instanceof errors.AppError && err.statusCode === 503 && err.errno === "37",
  );
});

test("verifyCasdoorBearerToken fails closed when allowedAudiences is empty", async () => {
  const nowMs = 1_700_000_000_000;
  const token = signJwt({
    header: { alg: "RS256", kid: "kid-1" },
    payload: validClaims(Math.floor(nowMs / 1000)),
    privateKeyPem: KEY_1.privateKey,
  });

  await assert.rejects(
    () =>
      bearer.verifyCasdoorBearerToken(token, {
        config: { ...BASE_CONFIG, allowedAudiences: [] },
        cache: bearer.createJwksCacheState(),
        fetchImpl: jwksFetchMock([{ ...KEY_1.publicKey, kid: "kid-1", use: "sig", alg: "RS256" }]),
        nowMs: () => nowMs,
      }),
    (err) => err instanceof errors.AppError && err.statusCode === 401 && err.errno === "36",
  );
});
