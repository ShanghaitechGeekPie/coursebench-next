import { NextResponse } from "next/server";
import { AppError } from "./errors";

export const PRIVATE_AUTH_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store",
  Vary: "Authorization, Cookie",
};

export function okResponse(data: unknown = null, init?: ResponseInit) {
  return NextResponse.json({ error: false, data }, init);
}

export function okPrivateResponse(data: unknown = null) {
  return NextResponse.json(
    { error: false, data },
    { headers: PRIVATE_AUTH_HEADERS },
  );
}

export function errorResponse(err: AppError) {
  const headers =
    err.statusCode === 401 || err.statusCode === 403 ? PRIVATE_AUTH_HEADERS : undefined;
  return NextResponse.json(
    {
      error: true,
      code: err.errno,
      msg: err.message,
      timestamp: new Date().toISOString(),
      full_msg: err.message,
    },
    { status: err.statusCode, headers },
  );
}

/**
 * Wraps an async route handler with error handling that matches the Go backend's response format.
 */
export function handleRoute(handler: () => Promise<NextResponse>): Promise<NextResponse> {
  return handler().catch((err) => {
    if (err instanceof AppError) {
      return errorResponse(err);
    }
    // Re-throw Next.js internal errors (prerender interrupts, bailouts, etc.)
    if (typeof err === "object" && err !== null && "digest" in err) {
      throw err;
    }
    console.error("Unhandled error:", err);
    return NextResponse.json(
      {
        error: true,
        code: "32", // UnCaughtError errno
        msg: "服务器内部错误",
        timestamp: new Date().toISOString(),
        full_msg: String(err),
      },
      { status: 500 },
    );
  });
}
