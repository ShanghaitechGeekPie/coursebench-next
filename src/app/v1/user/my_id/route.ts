import { handleRoute, okPrivateResponse } from "@/server/response";
import { getUserId } from "@/server/auth/session";

export async function GET() {
  return handleRoute(async () => {
    const id = await getUserId();
    return okPrivateResponse({ id: id ?? 0 });
  });
}
