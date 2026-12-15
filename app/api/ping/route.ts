import { generateText } from "ai";
import { model } from "@/lib/bedrock";

export const runtime = "nodejs";

export async function GET() {
  const { text } = await generateText({
    model,
    prompt: "Reply in exactly one sentence: confirm you are reachable.",
    maxOutputTokens: 64,
  });

  return Response.json({ reply: text });
}
