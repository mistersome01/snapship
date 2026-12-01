const BASE = "https://api.goshippo.com";

export type Address = {
  name: string;
  company?: string;
  street1: string;
  street2?: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  phone?: string;
  email?: string;
};

export type Parcel = {
  length: number;
  width: number;
  height: number;
  weight: number; // pounds
};

export class ShippoError extends Error {
  constructor(message: string, public status: number, public details?: unknown) {
    super(message);
  }
}

function key(): string {
  const k = process.env.SHIPPO_API_KEY;
  if (!k) throw new ShippoError("SHIPPO_API_KEY is not set on the server.", 500);
  return k;
}

export function isTestMode(): boolean {
  return (process.env.SHIPPO_API_KEY ?? "").startsWith("shippo_test_");
}

export async function shippo<T = any>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `ShippoToken ${key()}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch (err) {
    throw new ShippoError(`Couldn't reach Shippo: ${(err as Error).message}`, 502);
  }
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const msg =
      data?.detail ||
      (typeof data === "object" ? JSON.stringify(data).slice(0, 400) : String(text).slice(0, 400));
    throw new ShippoError(`Shippo error (${res.status}): ${msg}`, res.status, data);
  }
  return data as T;
}

export function clean(addr: Address) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(addr)) {
    if (typeof v === "string" && v.trim() !== "") out[k] = v.trim();
  }
  return out;
}
