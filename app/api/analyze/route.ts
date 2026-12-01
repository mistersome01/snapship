import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";

export const runtime = "nodejs";
export const maxDuration = 60;

const Estimate = z.object({
  item: z.string().describe("Short name of the item in the photo"),
  item_length_in: z.number().describe("Item's longest side in inches"),
  item_width_in: z.number(),
  item_height_in: z.number(),
  package_type: z
    .enum(["poly_mailer", "padded_envelope", "small_box", "medium_box", "large_box", "tube"])
    .describe("Best packaging for this item"),
  package_length_in: z.number().describe("Recommended package length in inches, including padding"),
  package_width_in: z.number(),
  package_height_in: z.number(),
  estimated_weight_lb: z.number().describe("Estimated packed weight in pounds, including packaging"),
  confidence: z.enum(["low", "medium", "high"]),
  notes: z.string().describe("One or two short sentences: what scale cues you used, packing tips"),
});

const SYSTEM = `You help a small seller ship items. From a single photo, estimate the item's real-world dimensions and recommend packaging.
Use scale cues in the photo (hands, coins, paper, furniture, door frames, known product sizes) to judge size. If there are no cues, use typical sizes for this kind of item and say confidence is low.
Package dimensions should add about 1-2 inches per side for padding where the item is fragile or boxed, and less for soft goods in a poly mailer. Use common stock box sizes when reasonable.
The weight is only a guess because a photo can't measure mass; include the packaging weight. Round dimensions to the nearest 0.5 inch and weight to 0.1 lb.`;

const MEDIA = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type Media = (typeof MEDIA)[number];

export async function POST(req: Request) {
  const denied = await requireAuth();
  if (denied) return denied;
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "ANTHROPIC_API_KEY is not set on the server." }, { status: 500 });
  }

  const { image, hint } = (await req.json().catch(() => ({}))) as { image?: string; hint?: string };
  const match = image?.match(/^data:(image\/[a-z]+);base64,(.+)$/);
  if (!match || !MEDIA.includes(match[1] as Media)) {
    return NextResponse.json({ error: "Send the photo as a JPEG, PNG, WebP or GIF data URL." }, { status: 400 });
  }

  const client = new Anthropic();
  try {
    const msg = await client.beta.messages.parse({
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
      max_tokens: 4000,
      // If the model declines, the API retries on a fallback model automatically.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(Estimate) },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: match[1] as Media, data: match[2] } },
            {
              type: "text",
              text: hint?.trim()
                ? `Estimate size, packaging and packed weight for this item. Seller's note: ${hint.trim().slice(0, 300)}`
                : "Estimate size, packaging and packed weight for this item.",
            },
          ],
        },
      ],
    });

    if (msg.stop_reason === "refusal" || !msg.parsed_output) {
      return NextResponse.json(
        { error: "Couldn't estimate from this photo. Enter the size and weight by hand." },
        { status: 422 },
      );
    }
    return NextResponse.json({ estimate: msg.parsed_output });
  } catch (err) {
    if (err instanceof Anthropic.APIError) {
      return NextResponse.json({ error: `AI error (${err.status}): ${err.message}` }, { status: 502 });
    }
    throw err;
  }
}
