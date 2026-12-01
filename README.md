# SnapShip

A tiny phone-friendly web app for shipping one-off items:

1. **Snap a photo** of the item. Claude (vision) estimates its size, suggests packaging (poly mailer, box size, etc.) and guesses the packed weight.
2. **Fix the weight** with a real scale reading (a photo can't measure weight), and adjust dimensions if needed.
3. **Addresses.** Your ship-from address fills in automatically (from env vars, or saved on your phone). Enter the recipient; Shippo validates it.
4. **Pick a rate.** Rates from all your Shippo carriers, sorted cheapest first, with carrier, service and estimated days.
5. **Buy the label.** You get a printable 4x6 PDF label link and the tracking number.

Built with Next.js (App Router). API keys stay on the server and never reach the browser.

## Environment variables

Copy `.env.example` to `.env.local` for local development. On Vercel, set them in **Project → Settings → Environment Variables**.

| Variable | Required | What it is |
|---|---|---|
| `SHIPPO_API_KEY` | yes | Shippo API key. Start with your **test** key (`shippo_test_...`); the app shows a TEST MODE badge and labels are free. Switch to the live key when you're ready. |
| `ANTHROPIC_API_KEY` | yes | Anthropic API key, for the photo estimate. |
| `APP_PASSWORD` | yes | Password to unlock the app. Without it, nobody can get rates or buy labels on your account. Use something long. |
| `ANTHROPIC_MODEL` | no | Defaults to `claude-sonnet-5-5`. |
| `FROM_NAME`, `FROM_COMPANY`, `FROM_STREET1`, `FROM_STREET2`, `FROM_CITY`, `FROM_STATE`, `FROM_ZIP`, `FROM_COUNTRY`, `FROM_PHONE`, `FROM_EMAIL` | no | Default ship-from address. You can also type it in the app and tap **Save on this phone** (stored in the browser's local storage, which wins over the env vars). |

Never commit real keys. `.env*.local` and `.env` are git-ignored.

## Run locally

```bash
npm install
cp .env.example .env.local   # then fill in your keys
npm run dev
```

Open http://localhost:3000. To try it on your phone on the same Wi-Fi, open `http://<your-computer-ip>:3000` (the camera button opens the phone camera).

## Deploy to Vercel

1. Go to https://vercel.com/new and import the `snapship` GitHub repo. Vercel detects Next.js; keep the defaults.
2. Before (or after) the first deploy, add the environment variables above under **Settings → Environment Variables** (Production, and Preview if you use preview links).
3. Deploy. If you add or change variables later, redeploy (**Deployments → ⋯ → Redeploy**) so they take effect.
4. Open the URL on your phone and unlock with `APP_PASSWORD`. Tip: "Add to Home Screen" to make it feel like an app.

Or with the CLI: `npm i -g vercel && vercel` then `vercel env add SHIPPO_API_KEY` (and the others) and `vercel --prod`.

## Going live

1. Test the whole flow with the Shippo test key (test labels are free and not valid for mailing).
2. In Shippo, add a payment method and connect/enable the carriers you want.
3. Replace `SHIPPO_API_KEY` on Vercel with your live key and redeploy. The TEST MODE badge disappears, and **Buy label charges your Shippo account** (the app asks you to confirm first).

## How it works

| Route | Does |
|---|---|
| `POST /api/login` | Checks `APP_PASSWORD`, sets an httpOnly cookie (90 days). `DELETE` locks the app. |
| `GET /api/config` | Default from-address and whether Shippo is in test mode. |
| `POST /api/analyze` | Sends the (downsized) photo to Claude and returns structured size, packaging and weight estimates. |
| `POST /api/rates` | Validates the recipient address (`POST /addresses` with `validate: true`), then creates a Shippo shipment (`POST /shipments`, synchronous) and returns rates sorted by price. |
| `POST /api/buy` | Buys the chosen rate (`POST /transactions`, 4x6 PDF) and returns the label URL and tracking number. |

Every API route requires the password cookie. Photos are resized in the browser to 1280px before upload, which keeps requests small and under Vercel's request size limit.

If Claude declines a photo, the request automatically retries on a fallback model (`fallbacks: "default"`); if that also fails, you can still type the size and weight by hand.
