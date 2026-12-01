import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const AUTH_COOKIE = "snapship_auth";

function token(password: string): string {
  return createHmac("sha256", password).update("snapship-session-v1").digest("hex");
}

export function passwordMatches(input: string): boolean {
  const expected = process.env.APP_PASSWORD;
  if (!expected) return false;
  const a = Buffer.from(token(input));
  const b = Buffer.from(token(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function sessionToken(): string {
  return token(process.env.APP_PASSWORD ?? "");
}

/** Returns a 401/500 response if the request isn't authorized, otherwise null. */
export async function requireAuth(): Promise<NextResponse | null> {
  if (!process.env.APP_PASSWORD) {
    return NextResponse.json(
      { error: "APP_PASSWORD is not set on the server. Add it to your environment variables." },
      { status: 500 },
    );
  }
  const jar = await cookies();
  const value = jar.get(AUTH_COOKIE)?.value ?? "";
  const expected = sessionToken();
  const ok =
    value.length === expected.length &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected));
  return ok ? null : NextResponse.json({ error: "unauthorized" }, { status: 401 });
}
