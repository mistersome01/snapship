import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isTestMode } from "@/lib/shippo";

export async function GET() {
  const denied = await requireAuth();
  if (denied) return denied;
  const e = process.env;
  const from = {
    name: e.FROM_NAME ?? "",
    company: e.FROM_COMPANY ?? "",
    street1: e.FROM_STREET1 ?? "",
    street2: e.FROM_STREET2 ?? "",
    city: e.FROM_CITY ?? "",
    state: e.FROM_STATE ?? "",
    zip: e.FROM_ZIP ?? "",
    country: e.FROM_COUNTRY || "US",
    phone: e.FROM_PHONE ?? "",
    email: e.FROM_EMAIL ?? "",
  };
  return NextResponse.json({
    from,
    testMode: isTestMode(),
    hasShippo: Boolean(e.SHIPPO_API_KEY),
    hasAnthropic: Boolean(e.ANTHROPIC_API_KEY),
  });
}
