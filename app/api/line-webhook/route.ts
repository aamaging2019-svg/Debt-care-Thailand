import { NextRequest, NextResponse } from "next/server";
import * as line from "@line/bot-sdk";
import { getFAQ, faqToText } from "@/lib/sheet";
import { askGemini } from "@/lib/gemini";

const DEFAULT_REPLY = "ขออภัยค่ะ เรื่องนี้ขอให้ทีมงานติดต่อกลับนะคะ";
const GEMINI_TIMEOUT_MS = 8_000;

function getClient() {
  return new line.messagingApi.MessagingApiClient({
    channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN ?? "",
  });
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout after ${ms}ms`)), ms)
    ),
  ]);
}

async function handleTextMessage(
  event: line.MessageEvent & { message: line.TextMessage }
): Promise<void> {
  const client = getClient();
  const userText = event.message.text;
  let replyText = DEFAULT_REPLY;

  try {
    const faq = await getFAQ();
    const faqText = faqToText(faq);
    const answer = await withTimeout(askGemini(faqText, userText), GEMINI_TIMEOUT_MS);
    if (answer) replyText = answer;
    else console.log(JSON.stringify({ event: "fallback", reason: "MAX_TOKENS" }));
  } catch (err) {
    console.error(JSON.stringify({ event: "error", message: String(err) }));
  }

  try {
    await client.replyMessage({
      replyToken: event.replyToken,
      messages: [{ type: "text", text: replyText }],
    });
  } catch (err) {
    console.error(JSON.stringify({ event: "reply_error", message: String(err) }));
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const channelSecret = process.env.LINE_CHANNEL_SECRET ?? "";
  const body = await req.text();
  const signature = req.headers.get("x-line-signature") ?? "";

  const isValid = line.validateSignature(body, channelSecret, signature);
  if (!isValid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const parsed: line.WebhookRequestBody = JSON.parse(body);

  await Promise.all(
    parsed.events.map(async (event) => {
      if (
        event.type === "message" &&
        event.message.type === "text"
      ) {
        await handleTextMessage(
          event as line.MessageEvent & { message: line.TextMessage }
        );
      }
    })
  );

  return NextResponse.json({ ok: true });
}
