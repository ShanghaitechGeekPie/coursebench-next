import { handleRoute, okPrivateResponse } from "@/server/response";
import { requireCasdoorBearer } from "@/server/auth/session";
import { findOrCreateCasdoorUser } from "@/server/auth/casdoor-user";
import { buildProfileResponse } from "@/server/db/queries";

export async function POST() {
  return handleRoute(async () => {
    const { claims } = await requireCasdoorBearer();
    const { userId } = await findOrCreateCasdoorUser(claims);
    const profile = await buildProfileResponse(userId, userId);
    return okPrivateResponse(profile);
  });
}
