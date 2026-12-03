import { getIronSession, type IronSession, type SessionOptions } from "iron-session";
import { and, eq, isNull } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { db } from "../db";
import { users } from "../db/schema";
import { AccountNotLinked, BearerUnauthorized, UserNotLogin } from "../errors";
import {
  extractBearerToken,
  verifyCasdoorBearerToken,
  type CasdoorBearerClaims,
  type CasdoorBearerVerifyResult,
} from "./bearer";

export interface SessionData {
  userId?: number;
  // Casdoor OAuth flow state
  casdoorOAuthState?: string;
  casdoorBindUserId?: number;
  casdoorReturnUrl?: string;
}

export type AuthContext =
  | {
      kind: "bearer";
      sub: string;
      claims: CasdoorBearerClaims;
      userId: number | null;
    }
  | {
      kind: "cookie";
      userId: number | null;
    };

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("SESSION_SECRET environment variable is required in production");
    }
    return "dev-only-fallback-secret-at-least-32-chars!!";
  }
  return secret;
}

function getSessionOptions(): SessionOptions {
  return {
    password: getSessionSecret(),
    cookieName: "session_id",
    cookieOptions: {
      httpOnly: process.env.NODE_ENV === "production",
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30, // 30 days
    },
  };
}

export async function getSession(): Promise<IronSession<SessionData>> {
  const cookieStore = await cookies();
  return getIronSession<SessionData>(cookieStore, getSessionOptions());
}

/**
 * Resolves the caller from `Authorization: Bearer <jwt>` first, or falls back to
 * the `iron-session` cookie when no `Authorization` header is supplied.
 */
export async function resolveAuthContext(): Promise<AuthContext> {
  const headerStore = await headers();
  const bearerToken = extractBearerToken(headerStore.get("authorization"));

  if (bearerToken !== null) {
    const verified = await verifyCasdoorBearerToken(bearerToken);
    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.casdoorSub, verified.sub), isNull(users.deletedAt)));
    return {
      kind: "bearer",
      sub: verified.sub,
      claims: verified.claims,
      userId: user?.id ?? null,
    };
  }

  const session = await getSession();
  return {
    kind: "cookie",
    userId: session.userId ?? null,
  };
}

export async function getUserId(): Promise<number | null> {
  const auth = await resolveAuthContext();
  return auth.userId;
}

export async function requireUserId(): Promise<number> {
  const auth = await resolveAuthContext();
  if (auth.userId) {
    return auth.userId;
  }
  if (auth.kind === "bearer") {
    throw AccountNotLinked();
  }
  throw UserNotLogin();
}

export async function requireCasdoorBearer(): Promise<CasdoorBearerVerifyResult> {
  const headerStore = await headers();
  const bearerToken = extractBearerToken(headerStore.get("authorization"));
  if (!bearerToken) {
    throw BearerUnauthorized();
  }
  return verifyCasdoorBearerToken(bearerToken);
}
