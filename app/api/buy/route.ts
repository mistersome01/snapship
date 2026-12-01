import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ShippoError, isTestMode, shippo } from "@/lib/shippo";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const denied = await requireAuth();
  if (denied) return denied;

  const { rateId } = (await req.json().catch(() => ({}))) as { rateId?: string };
  if (!rateId || !/^[a-f0-9]{32}$/i.test(rateId)) {
    return NextResponse.json({ error: "Missing or invalid rate." }, { status: 400 });
  }

  try {
    const tx = await shippo("/transactions/", {
      rate: rateId,
      label_file_type: "PDF_4x6",
      async: false,
    });
    if (tx.status !== "SUCCESS") {
      const msgs = (tx.messages ?? []).map((m: any) => m.text).filter(Boolean);
      return NextResponse.json(
        { error: `Label purchase ${String(tx.status).toLowerCase()}: ${msgs.join("; ") || "no details"}` },
        { status: 400 },
      );
    }
    return NextResponse.json({
      labelUrl: tx.label_url,
      trackingNumber: tx.tracking_number,
      trackingUrl: tx.tracking_url_provider,
      testMode: isTestMode(),
    });
  } catch (err) {
    if (err instanceof ShippoError) {
      return NextResponse.json({ error: err.message }, { status: err.status >= 500 ? 502 : 400 });
    }
    throw err;
  }
}
