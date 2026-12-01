"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Address = {
  name: string;
  company: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
  phone: string;
  email: string;
};

type Estimate = {
  item: string;
  item_length_in: number;
  item_width_in: number;
  item_height_in: number;
  package_type: string;
  package_length_in: number;
  package_width_in: number;
  package_height_in: number;
  estimated_weight_lb: number;
  confidence: "low" | "medium" | "high";
  notes: string;
};

type Rate = {
  id: string;
  carrier: string;
  service: string;
  amount: number;
  currency: string;
  days: number | null;
  durationTerms: string;
  attributes: string[];
  logo: string | null;
};

type Validation = {
  isValid: boolean;
  messages: string[];
  suggested: Partial<Address>;
};

type Label = { labelUrl: string; trackingNumber: string; trackingUrl?: string; testMode: boolean };

const EMPTY: Address = {
  name: "",
  company: "",
  street1: "",
  street2: "",
  city: "",
  state: "",
  zip: "",
  country: "US",
  phone: "",
  email: "",
};

const FROM_KEY = "snapship.from";

const PACKAGE_LABELS: Record<string, string> = {
  poly_mailer: "Poly mailer",
  padded_envelope: "Padded envelope",
  small_box: "Small box",
  medium_box: "Medium box",
  large_box: "Large box",
  tube: "Tube",
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) throw new AuthError();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

class AuthError extends Error {}

/** Shrinks a photo to max 1280px JPEG so uploads are fast and fit Vercel's request size limit. */
function shrinkImage(file: File, maxSide = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Canvas not supported"));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Couldn't read that image. Try a JPEG or PNG."));
    };
    img.src = url;
  });
}

function AddressFields({
  value,
  onChange,
  showContact,
}: {
  value: Address;
  onChange: (a: Address) => void;
  showContact?: boolean;
}) {
  const set = (k: keyof Address) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...value, [k]: e.target.value });
  return (
    <>
      <label>Name</label>
      <input value={value.name} onChange={set("name")} autoComplete="name" />
      <label>Company (optional)</label>
      <input value={value.company} onChange={set("company")} autoComplete="organization" />
      <label>Street</label>
      <input value={value.street1} onChange={set("street1")} autoComplete="address-line1" />
      <label>Apt / suite (optional)</label>
      <input value={value.street2} onChange={set("street2")} autoComplete="address-line2" />
      <div className="row3">
        <div>
          <label>City</label>
          <input value={value.city} onChange={set("city")} autoComplete="address-level2" />
        </div>
        <div>
          <label>State</label>
          <input value={value.state} onChange={set("state")} autoComplete="address-level1" />
        </div>
        <div>
          <label>ZIP</label>
          <input value={value.zip} onChange={set("zip")} autoComplete="postal-code" inputMode="numeric" />
        </div>
      </div>
      <label>Country</label>
      <input value={value.country} onChange={set("country")} autoComplete="country" maxLength={2} />
      {showContact && (
        <div className="row">
          <div>
            <label>Phone</label>
            <input value={value.phone} onChange={set("phone")} autoComplete="tel" inputMode="tel" />
          </div>
          <div>
            <label>Email</label>
            <input value={value.email} onChange={set("email")} autoComplete="email" inputMode="email" />
          </div>
        </div>
      )}
    </>
  );
}

function oneLine(a: Address) {
  return [a.name, a.street1, a.city, a.state, a.zip].filter(Boolean).join(", ");
}

export default function Home() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [testMode, setTestMode] = useState(false);

  const [from, setFrom] = useState<Address>(EMPTY);
  const [editFrom, setEditFrom] = useState(false);
  const [to, setTo] = useState<Address>(EMPTY);

  const [photo, setPhoto] = useState<string | null>(null);
  const [hint, setHint] = useState("");
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [dims, setDims] = useState({ length: "", width: "", height: "", weight: "" });

  const [validation, setValidation] = useState<Validation | null>(null);
  const [rates, setRates] = useState<Rate[] | null>(null);
  const [shipMsgs, setShipMsgs] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [label, setLabel] = useState<Label | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  const handle = useCallback(async (what: string, fn: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof AuthError) setAuthed(false);
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }, []);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await api<{ from: Address; testMode: boolean }>("/api/config");
      setAuthed(true);
      setTestMode(cfg.testMode);
      let saved: Address | null = null;
      try {
        const raw = localStorage.getItem(FROM_KEY);
        if (raw) saved = { ...EMPTY, ...JSON.parse(raw) };
      } catch {}
      const initial = saved ?? { ...EMPTY, ...cfg.from };
      setFrom(initial);
      setEditFrom(!initial.street1);
    } catch (e) {
      if (e instanceof AuthError) setAuthed(false);
      else {
        setAuthed(false);
        setError(e instanceof Error ? e.message : String(e));
      }
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const login = () =>
    handle("login", async () => {
      await api("/api/login", { method: "POST", body: JSON.stringify({ password }) }).catch((e) => {
        if (e instanceof AuthError) throw new Error("Wrong password");
        throw e;
      });
      setPassword("");
      await loadConfig();
    });

  const logout = async () => {
    await fetch("/api/login", { method: "DELETE" });
    setAuthed(false);
  };

  const saveFrom = () => {
    try {
      localStorage.setItem(FROM_KEY, JSON.stringify(from));
    } catch {}
    setEditFrom(false);
  };

  const resetShipment = () => {
    setRates(null);
    setSelected(null);
    setValidation(null);
    setLabel(null);
    setShipMsgs([]);
  };

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    handle("photo", async () => {
      const dataUrl = await shrinkImage(file);
      setPhoto(dataUrl);
      setEstimate(null);
      resetShipment();
    });
  };

  const analyze = () =>
    handle("analyze", async () => {
      const { estimate } = await api<{ estimate: Estimate }>("/api/analyze", {
        method: "POST",
        body: JSON.stringify({ image: photo, hint }),
      });
      setEstimate(estimate);
      setDims({
        length: String(estimate.package_length_in),
        width: String(estimate.package_width_in),
        height: String(estimate.package_height_in),
        weight: String(estimate.estimated_weight_lb),
      });
      resetShipment();
    });

  const parcel = {
    length: parseFloat(dims.length),
    width: parseFloat(dims.width),
    height: parseFloat(dims.height),
    weight: parseFloat(dims.weight),
  };
  const parcelOk = Object.values(parcel).every((n) => Number.isFinite(n) && n > 0);
  const addrOk = (a: Address) => a.name && a.street1 && a.city && a.zip && a.country;

  const getRates = () =>
    handle("rates", async () => {
      resetShipment();
      const data = await api<{ validation: Validation; rates: Rate[]; messages?: string[] }>("/api/rates", {
        method: "POST",
        body: JSON.stringify({ from, to, parcel }),
      });
      setValidation(data.validation);
      setRates(data.rates);
      setShipMsgs(data.messages ?? []);
    });

  const buy = () => {
    const rate = rates?.find((r) => r.id === selected);
    if (!rate) return;
    const ok = window.confirm(
      `Buy ${rate.carrier} ${rate.service} for $${rate.amount.toFixed(2)}?${
        testMode ? "\n\n(Test mode: you won't be charged.)" : "\n\nThis charges your Shippo account."
      }`,
    );
    if (!ok) return;
    handle("buy", async () => {
      const data = await api<Label>("/api/buy", { method: "POST", body: JSON.stringify({ rateId: rate.id }) });
      setLabel(data);
    });
  };

  const startOver = () => {
    setPhoto(null);
    setHint("");
    setEstimate(null);
    setDims({ length: "", width: "", height: "", weight: "" });
    setTo(EMPTY);
    resetShipment();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (authed === null) {
    return (
      <main>
        <p className="muted">Loading…</p>
      </main>
    );
  }

  if (!authed) {
    return (
      <main>
        <header>
          <h1>📦 SnapShip</h1>
        </header>
        <div className="card">
          <h2>Enter password</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              login();
            }}
          >
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              autoFocus
            />
            <button disabled={!password || busy === "login"}>{busy === "login" ? "Checking…" : "Unlock"}</button>
          </form>
          {error && <div className="error">{error}</div>}
        </div>
      </main>
    );
  }

  return (
    <main>
      <header>
        <h1>📦 SnapShip</h1>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {testMode && <span className="badge">TEST MODE</span>}
          <button className="link" onClick={logout}>
            Lock
          </button>
        </div>
      </header>

      {/* Step 1: photo */}
      <section className="card">
        <div className="step">Step 1</div>
        <h2>Photo of the item</h2>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />
        <input ref={uploadRef} type="file" accept="image/*" hidden onChange={onFile} />
        <div className="row">
          <button onClick={() => cameraRef.current?.click()} disabled={!!busy}>
            📷 Take photo
          </button>
          <button className="secondary" onClick={() => uploadRef.current?.click()} disabled={!!busy}>
            Upload
          </button>
        </div>
        {photo && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="Item" className="photo" />
            <label>Anything the AI should know? (optional)</label>
            <input
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="e.g. ceramic mug, fragile; or the box is 12in long"
            />
            <button onClick={analyze} disabled={!!busy}>
              {busy === "analyze" ? "Estimating…" : estimate ? "Estimate again" : "Estimate size & weight"}
            </button>
          </>
        )}
        <p className="muted" style={{ marginBottom: 0 }}>
          Tip: put something of known size (a hand, a credit card, a sheet of paper) next to the item.
        </p>
      </section>

      {/* Step 2: package */}
      <section className="card">
        <div className="step">Step 2</div>
        <h2>Package size & weight</h2>
        {estimate && (
          <div className="ok">
            <strong>{estimate.item}</strong> · {PACKAGE_LABELS[estimate.package_type] ?? estimate.package_type}
            <div className="muted">
              Item about {estimate.item_length_in} × {estimate.item_width_in} × {estimate.item_height_in} in ·{" "}
              {estimate.confidence} confidence
            </div>
            <div className="muted" style={{ marginTop: 4 }}>
              {estimate.notes}
            </div>
          </div>
        )}
        <div className="row">
          <div>
            <label>Length (in)</label>
            <input inputMode="decimal" value={dims.length} onChange={(e) => setDims({ ...dims, length: e.target.value })} />
          </div>
          <div>
            <label>Width (in)</label>
            <input inputMode="decimal" value={dims.width} onChange={(e) => setDims({ ...dims, width: e.target.value })} />
          </div>
          <div>
            <label>Height (in)</label>
            <input inputMode="decimal" value={dims.height} onChange={(e) => setDims({ ...dims, height: e.target.value })} />
          </div>
        </div>
        <label>Weight (lb) {estimate && <span>· AI guess, replace with your scale reading</span>}</label>
        <input inputMode="decimal" value={dims.weight} onChange={(e) => setDims({ ...dims, weight: e.target.value })} />
        {estimate && (
          <div className="warn">A photo can&apos;t measure weight. Weigh the packed item for an accurate rate.</div>
        )}
      </section>

      {/* Step 3: addresses */}
      <section className="card">
        <div className="step">Step 3</div>
        <h2>Addresses</h2>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <strong>Ship from</strong>
          {!editFrom && (
            <button className="link" onClick={() => setEditFrom(true)}>
              Edit
            </button>
          )}
        </div>
        {editFrom ? (
          <>
            <AddressFields value={from} onChange={setFrom} showContact />
            <button className="secondary" onClick={saveFrom} disabled={!addrOk(from)}>
              Save on this phone
            </button>
          </>
        ) : (
          <p className="muted" style={{ marginTop: 4 }}>
            {oneLine(from)}
          </p>
        )}

        <div style={{ marginTop: 14 }}>
          <strong>Ship to</strong>
        </div>
        <AddressFields value={to} onChange={(a) => setTo(a)} />
        <details>
          <summary>Recipient phone / email (some carriers need these)</summary>
          <div className="row">
            <div>
              <label>Phone</label>
              <input value={to.phone} onChange={(e) => setTo({ ...to, phone: e.target.value })} inputMode="tel" />
            </div>
            <div>
              <label>Email</label>
              <input value={to.email} onChange={(e) => setTo({ ...to, email: e.target.value })} inputMode="email" />
            </div>
          </div>
        </details>
        <button onClick={getRates} disabled={!!busy || !parcelOk || !addrOk(from) || !addrOk(to)}>
          {busy === "rates" ? "Checking address & rates…" : "Get rates"}
        </button>
        {!parcelOk && <p className="muted">Fill in package size and weight first.</p>}
      </section>

      {/* Step 4: rates */}
      {validation && (
        <section className="card">
          <div className="step">Step 4</div>
          <h2>Pick a rate</h2>
          {!validation.isValid && (
            <div className="error">
              Shippo couldn&apos;t verify this address.
              {validation.messages.length > 0 && <div>{validation.messages.join(" ")}</div>}
            </div>
          )}
          {validation.isValid && validation.messages.length > 0 && (
            <div className="warn">{validation.messages.join(" ")}</div>
          )}
          {validation.isValid &&
            validation.suggested.zip &&
            validation.suggested.zip !== to.zip &&
            validation.suggested.street1 && (
              <div className="warn">
                Shippo suggests: {validation.suggested.street1}, {validation.suggested.city}, {validation.suggested.state}{" "}
                {validation.suggested.zip}
                <button
                  className="secondary"
                  onClick={() => setTo({ ...to, ...(validation.suggested as Address) })}
                >
                  Use suggested address
                </button>
              </div>
            )}
          {rates && rates.length === 0 && validation.isValid && (
            <div className="error">
              No rates came back. {shipMsgs.length > 0 ? shipMsgs.join(" ") : "Check the addresses and package size."}
            </div>
          )}
          {rates?.map((r) => (
            <div
              key={r.id}
              className={`rate ${selected === r.id ? "selected" : ""}`}
              onClick={() => setSelected(r.id)}
              role="radio"
              aria-checked={selected === r.id}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {r.logo ? <img src={r.logo} alt="" /> : <div style={{ width: 36 }} />}
              <div className="info">
                <div className="svc">
                  {r.carrier} {r.service}
                  {r.attributes.includes("CHEAPEST") && <span className="tag">Cheapest</span>}
                  {r.attributes.includes("FASTEST") && <span className="tag">Fastest</span>}
                </div>
                <div className="muted">
                  {r.days != null ? `${r.days} day${r.days === 1 ? "" : "s"}` : r.durationTerms || "Delivery time n/a"}
                </div>
              </div>
              <div className="price">
                {r.currency === "USD" ? "$" : `${r.currency} `}
                {r.amount.toFixed(2)}
              </div>
            </div>
          ))}
          {rates && rates.length > 0 && !label && (
            <button onClick={buy} disabled={!selected || !!busy}>
              {busy === "buy" ? "Buying label…" : "Buy label"}
            </button>
          )}
        </section>
      )}

      {/* Step 5: label */}
      {label && (
        <section className="card">
          <div className="step">Done</div>
          <h2>Your label</h2>
          {label.testMode && <div className="warn">Test label: not valid for real shipping.</div>}
          <a className="big-link" href={label.labelUrl} target="_blank" rel="noopener noreferrer">
            Open label PDF to print
          </a>
          <p className="muted">
            Tracking:{" "}
            {label.trackingUrl ? (
              <a href={label.trackingUrl} target="_blank" rel="noopener noreferrer">
                {label.trackingNumber}
              </a>
            ) : (
              label.trackingNumber
            )}
          </p>
          <button className="secondary" onClick={startOver}>
            Ship another item
          </button>
        </section>
      )}

      {error && <div className="error">{error}</div>}
    </main>
  );
}
