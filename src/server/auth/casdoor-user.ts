import { randomInt, randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { users } from "../db/schema";
import * as errors from "../errors";
import { getUserByCasdoorSub, getUserByEmail } from "../db/queries";
import { readClaimAsString } from "./casdoor";
import { hashPassword } from "./password";

const INVITATION_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export function generateInvitationCode(): string {
  let code = "";
  for (let i = 0; i < 5; i++) {
    code += INVITATION_CHARS[randomInt(INVITATION_CHARS.length)];
  }
  return code;
}

export interface CasdoorIdentity {
  casdoorSub: string;
  email: string;
  nickname: string;
  realname: string;
}

export function extractCasdoorIdentity(claims: Record<string, unknown>): CasdoorIdentity {
  const casdoorSub = readClaimAsString(claims, "sub").trim();
  const email = readClaimAsString(claims, "email").toLowerCase().trim();
  let nickname = readClaimAsString(claims, "name").trim();
  if (!nickname) nickname = readClaimAsString(claims, "preferred_username").trim();
  const realname = nickname;
  return { casdoorSub, email, nickname, realname };
}

export async function bindCasdoorSubToUser(userId: number, casdoorSub: string): Promise<void> {
  const [existing] = await db
    .select()
    .from(users)
    .where(and(eq(users.casdoorSub, casdoorSub), isNull(users.deletedAt)));
  if (existing && existing.id !== userId) {
    throw errors.UserAlreadyExists();
  }
  await db.update(users).set({ casdoorSub }).where(eq(users.id, userId));
}

export interface FindOrCreateCasdoorResult {
  userId: number;
  created: boolean;
}

/**
 * Resolves an existing CourseBench user for the given Casdoor identity (`casdoorSub` first,
 * then verified `email`), or creates a new active account linked to `casdoorSub`.
 */
export async function findOrCreateCasdoorUser(
  claims: Record<string, unknown>,
): Promise<FindOrCreateCasdoorResult> {
  const { casdoorSub, email, nickname, realname } = extractCasdoorIdentity(claims);
  if (!casdoorSub) throw errors.InternalServerError();

  try {
    const existingBySub = await getUserByCasdoorSub(casdoorSub);
    return { userId: existingBySub.id, created: false };
  } catch (err) {
    if (!(err instanceof errors.AppError) || err.code !== "UserNotExists") {
      throw err;
    }
  }

  if (email) {
    try {
      const existingByEmail = await getUserByEmail(email);
      if (existingByEmail.casdoorSub && existingByEmail.casdoorSub !== casdoorSub) {
        throw errors.UserAlreadyExists();
      }
      await db
        .update(users)
        .set({ casdoorSub })
        .where(and(eq(users.id, existingByEmail.id), isNull(users.deletedAt)));
      return { userId: existingByEmail.id, created: false };
    } catch (err) {
      if (!(err instanceof errors.AppError) || err.code !== "UserNotExists") {
        throw err;
      }
    }
  }

  const hash = await hashPassword(randomUUID());
  const invCode = generateInvitationCode();
  const userEmail = email || `oauth_${casdoorSub.replace(/\//g, "_")}@invalid.local`;
  const nick = nickname || userEmail.split("@")[0];

  try {
    const [newUser] = await db
      .insert(users)
      .values({
        email: userEmail,
        casdoorSub,
        password: hash,
        nickName: nick,
        realName: realname || nick,
        isActive: true,
        isAdmin: false,
        invitationCode: invCode,
      })
      .returning({ id: users.id });
    return { userId: newUser.id, created: true };
  } catch (err) {
    // Handle race condition if two concurrent requests ensure the same user simultaneously.
    try {
      const racedBySub = await getUserByCasdoorSub(casdoorSub);
      return { userId: racedBySub.id, created: false };
    } catch {
      throw err;
    }
  }
}
