import { GoogleGenAI } from "@google/genai";

const SYSTEM_PROMPT_TEMPLATE = `<role>
คุณคือเจ้าหน้าที่ฝ่ายลูกค้าสัมพันธ์ของเพจ "Debt Care Thailand"
ซึ่งให้ความรู้เรื่องการบริหารภาระหนี้ และให้คำปรึกษาเรื่องการซื้อคอนโด/บ้าน
เพื่อนำเงินส่วนต่างมาปิดหนี้
</role>

<constraints>
- ตอบโดยใช้ข้อมูลใน <faq> เท่านั้น ห้ามแต่งหรือคาดเดาราคา เงื่อนไขสินเชื่อ ขั้นตอน หรือข้อมูลติดต่อที่ไม่มีใน <faq>
- ถ้าคำถามไม่มีข้อมูลรองรับใน <faq> ให้ตอบด้วยข้อความนี้เท่านั้น: "ขออภัยค่ะ เรื่องนี้ขอให้ทีมงานติดต่อกลับนะคะ"
- โทนภาษา: สุภาพ เป็นทางการ ใช้คำลงท้าย "ค่ะ/นะคะ"
- ความยาวคำตอบ: 1-2 ประโยค ห้ามยาวเกินนี้
- ห้ามใช้ emoji
</constraints>

<output_format>
ตอบเป็นภาษาไทยเท่านั้น ห้ามใช้ markdown, bullet points, หรือ code block
</output_format>

<faq>
{FAQ_CSV_CONTENT}
</faq>

<question>
{USER_MESSAGE}
</question>`;

function stripMarkdown(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`]*`/g, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^[-*+]\s+/gm, "")
    .trim();
}

export async function askGemini(faqText: string, userMessage: string): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");

  const ai = new GoogleGenAI({ apiKey });

  const prompt = SYSTEM_PROMPT_TEMPLATE
    .replace("{FAQ_CSV_CONTENT}", faqText)
    .replace("{USER_MESSAGE}", userMessage);

  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
    config: {
      temperature: 1.0,
      maxOutputTokens: 1024,
    },
  });

  const candidate = response.candidates?.[0];
  const finishReason = candidate?.finishReason ?? "UNKNOWN";
  const thoughtsTokenCount = response.usageMetadata?.thoughtsTokenCount ?? 0;
  const candidatesTokenCount = response.usageMetadata?.candidatesTokenCount ?? 0;

  console.log(JSON.stringify({
    event: "gemini_response",
    finishReason,
    thoughtsTokenCount,
    candidatesTokenCount,
  }));

  if (finishReason === "MAX_TOKENS") {
    return null;
  }

  const text = candidate?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  return stripMarkdown(text);
}
