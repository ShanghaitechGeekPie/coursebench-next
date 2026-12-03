import { NextResponse } from "next/server";
import { handleRoute } from "@/server/response";
import { getSession } from "@/server/auth/session";
import {
  getCasdoorOAuthToken,
  parseJWTClaims,
  readClaimAsString,
  buildFrontendOAuthCallbackURL,
} from "@/server/auth/casdoor";
import { bindCasdoorSubToUser, findOrCreateCasdoorUser } from "@/server/auth/casdoor-user";
import * as errors from "@/server/errors";

export async function GET(req: Request) {
  return handleRoute(async () => {
    const url = new URL(req.url);
    const state = url.searchParams.get("state") || "";
    const code = url.searchParams.get("code") || "";

    const session = await getSession();
    const storedState = session.casdoorOAuthState || "";

    if (!state || state !== storedState) throw errors.InvalidArgument();
    if (!code) throw errors.InvalidArgument();

    const token = await getCasdoorOAuthToken(code);
    if (!token.access_token) throw errors.InternalServerError();

    const claims = parseJWTClaims(token.access_token);
    const casdoorSub = readClaimAsString(claims, "sub").trim();
    if (!casdoorSub) throw errors.InternalServerError();

    const bindUserId = session.casdoorBindUserId;
    let userId: number;

    if (bindUserId) {
      await bindCasdoorSubToUser(bindUserId, casdoorSub);
      userId = bindUserId;
    } else {
      const resolved = await findOrCreateCasdoorUser(claims);
      userId = resolved.userId;
    }

    // Set session
    session.userId = userId;
    session.casdoorOAuthState = undefined;
    session.casdoorBindUserId = undefined;
    const returnUrl = session.casdoorReturnUrl || "/";
    session.casdoorReturnUrl = undefined;
    await session.save();

    const redirectURL = buildFrontendOAuthCallbackURL(returnUrl);
    return NextResponse.redirect(redirectURL, 302);
  });
}
