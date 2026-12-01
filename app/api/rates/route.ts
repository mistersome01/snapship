import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Address, Parcel, ShippoError, clean, shippo } from "@/lib/shippo";

export const runtime = "nodejs";
export const maxDuration = 60;

function validParcel(p: Parcel) {
  return [p.length, p.width, p.height, p.weight].every((n) => typeof n === "number" && n > 0 && n < 1000);
}

export async function POST(req: Request) {
  const denied = await requireAuth();
  if (denied) return denied;

  const { from, to, parcel } = (await req.json().catch(() => ({}))) as {
    from?: Address;
    to?: Address;
    parcel?: Parcel;
  };
  if (!from || !to || !parcel || !validParcel(parcel)) {
    return NextResponse.json({ error: "Missing from/to address or package size and weight." }, { status: 400 });
  }

  try {
    // 1. Validate the destination address with Shippo.
    const toAddr = await shippo("/addresses/", { ...clean(to), validate: true });
    const vr = toAddr.validation_results ?? {};
    const validation = {
      isValid: vr.is_valid !== false,
      messages: (vr.messages ?? []).map((m: any) => m.text).filter(Boolean) as string[],
      suggested: {
        street1: toAddr.street1,
        street2: toAddr.street2,
        city: toAddr.city,
        state: toAddr.state,
        zip: toAddr.zip,
        country: toAddr.country,
      },
    };
    if (vr.is_valid === false) {
      return NextResponse.json({ validation, rates: [] });
    }

    // 2. Create the shipment and get rates (synchronous).
    const shipment = await shippo("/shipments/", {
      address_from: clean(from),
      address_to: toAddr.object_id,
      parcels: [
        {
          length: String(parcel.length),
          width: String(parcel.width),
          height: String(parcel.height),
          distance_unit: "in",
          weight: String(parcel.weight),
          mass_unit: "lb",
        },
      ],
      async: false,
    });

    const rates = (shipment.rates ?? [])
      .map((r: any) => ({
        id: r.object_id as string,
        carrier: r.provider as string,
        service: r.servicelevel?.name as string,
        amount: Number(r.amount),
        currency: r.currency as string,
        days: (r.estimated_days ?? null) as number | null,
        durationTerms: (r.duration_terms ?? "") as string,
        attributes: (r.attributes ?? []) as string[],
        logo: (r.provider_image_75 ?? null) as string | null,
      }))
      .sort((a: { amount: number }, b: { amount: number }) => a.amount - b.amount);

    const messages = (shipment.messages ?? [])
      .map((m: any) => `${m.source ?? ""}: ${m.text ?? ""}`.trim())
      .filter(Boolean);

    return NextResponse.json({ validation, rates, messages, shipmentId: shipment.object_id });
  } catch (err) {
    if (err instanceof ShippoError) {
      return NextResponse.json({ error: err.message }, { status: err.status >= 500 ? 502 : 400 });
    }
    throw err;
  }
}
