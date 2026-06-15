# บรีฟสำหรับ Claude Code: LINE Bot — Debt Care Thailand

## Context

- Next.js 14 App Router + TypeScript
- Deploy บน Vercel (มี production URL)
- Webhook endpoint = `/api/line-webhook`
- ใช้ `@line/bot-sdk` รับ event + ส่ง reply
- ใช้ `@google/genai` เรียก `gemini-3.5-flash`
- `temperature = 1.0` (default — อย่าปรับลด, Gemini 3.x จะเพี้ยน)
- `maxOutputTokens = 1024` (Gemini 3.x นับ thinking + output รวมกัน, 200 จะตัดประโยคกลางทาง)
- Log `finishReason` + `thoughtsTokenCount` + `candidatesTokenCount` ทุก request
- ถ้า `finishReason === MAX_TOKENS` → return `default_reply`
- FAQ ดึงจาก Google Sheet (CSV public URL, cache ใน memory 60 วิ)
- AI อ่าน FAQ → ตอบลูกค้าด้วยภาษาธรรมชาติ
- Env vars: `LINE_CHANNEL_ACCESS_TOKEN`, `LINE_CHANNEL_SECRET`, `GEMINI_API_KEY`, `SHEET_CSV_URL`

---

## ส่วนที่ 1: โครงไฟล์

```
app/
  api/
    line-webhook/
      route.ts          # webhook handler หลัก
lib/
  sheet.ts             # ดึง + cache FAQ จาก Google Sheet
  gemini.ts            # เรียก Gemini API + parse response
```

### `lib/sheet.ts`
- ฟังก์ชัน `getFAQ()`: ดึง CSV จาก `SHEET_CSV_URL`, parse เป็น array ของ `{question, answer}`
- in-memory cache 60 วินาที (เก็บ `timestamp` + `data` ใน module-level variable)
- ถ้า fetch fail และมี cache เก่า → ใช้ cache เก่าต่อ (stale-while-error)
- ถ้า fetch fail และไม่มี cache → throw error ให้ webhook จัดการ

### `lib/gemini.ts`
- ฟังก์ชัน `askGemini(faqText: string, userQuestion: string)`
- เรียก `gemini-3.5-flash` ผ่าน `@google/genai`
- config: `temperature: 1.0`, `maxOutputTokens: 1024`
- log `finishReason`, `thoughtsTokenCount`, `candidatesTokenCount` ทุกครั้ง (console.log แบบ structured)
- ถ้า `finishReason === "MAX_TOKENS"` → return `null` (ให้ webhook ใช้ default_reply)
- ถ้า `finishReason === "STOP"` → return ข้อความตอบ (trim, strip markdown)

### `app/api/line-webhook/route.ts`
- POST handler
- verify signature ด้วย `LINE_CHANNEL_SECRET`
- loop ผ่าน events, filter เฉพาะ `type === "message"` และ `message.type === "text"`
- เรียก `getFAQ()` → `askGemini()` → reply กลับด้วย `@line/bot-sdk`

---

## ส่วนที่ 2: Sheet Schema FAQ

| คอลัมน์ | คำอธิบาย |
|---|---|
| `question` | คำถามที่ลูกค้าอาจถาม (ใช้เป็น keyword/context) |
| `answer` | คำตอบที่ถูกต้อง (ราคา, เวลา, เงื่อนไข, ขั้นตอน) |
| `category` | (optional) หมวด เช่น "ปิดหนี้", "สินเชื่อ", "เอกสาร" |

Sheet ต้อง publish เป็น CSV: **File > Share > Publish to web > CSV**

---

## ส่วนที่ 3: System Prompt (สำคัญสุด)

```
<role>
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
</question>
```

**หมายเหตุการ implement:** ใส่ `<faq>` มาก่อน `<question>` เสมอ ตามโครง Google official (context ก่อน task)

---

## ส่วนที่ 4: LINE Webhook Flow

```
1. รับ POST request → verify signature (LINE_CHANNEL_SECRET)
   → ถ้า signature ไม่ตรง → return 401
2. parse body.events
3. สำหรับแต่ละ event ที่เป็น message/text:
   a. getFAQ() — ดึง FAQ (cache 60s)
   b. build prompt ด้วย FAQ + user message
   c. askGemini(prompt) — เรียก Gemini
      - ถ้า finishReason === MAX_TOKENS → ใช้ default_reply
      - ถ้า error/timeout → ใช้ default_reply
   d. replyMessage(event.replyToken, text) ผ่าน LINE SDK
4. return 200 OK ทันที (ต้อง reply ภายใน 10 วิ ตาม LINE spec)
```

**ข้อสำคัญ:** LINE ต้องได้ HTTP 200 เร็ว — ถ้า Gemini ช้า ให้ตั้ง timeout (เช่น 8 วิ) แล้ว fallback เป็น default_reply ทันที ไม่รอจน LINE timeout

---

## ส่วนที่ 5: Error Handling

| สถานการณ์ | การจัดการ |
|---|---|
| Sheet ดึงไม่ได้ + ไม่มี cache | reply ด้วย default_reply, log error |
| Sheet ดึงไม่ได้ + มี cache เก่า | ใช้ cache เก่าต่อ, log warning |
| Gemini timeout (>8s) | reply default_reply, log timeout |
| Gemini finishReason = MAX_TOKENS | reply default_reply, log token counts |
| Gemini error (4xx/5xx) | reply default_reply, log error |
| LINE replyMessage ส่งไม่ได้ | log error (replyToken ใช้ได้ครั้งเดียว, ส่งซ้ำไม่ได้ — แค่ log ไว้ debug) |
| signature verify fail | return 401, ไม่ process event |

**default_reply ใช้ทุกกรณีข้างบน:** `"ขออภัยค่ะ เรื่องนี้ขอให้ทีมงานติดต่อกลับนะคะ"`

---

## ปิดท้าย

1. `git add . && git commit -m "feat: LINE bot with Gemini FAQ assistant for Debt Care Thailand"`
2. `git push origin main`
3. ตรวจ Vercel deploy log → ตรวจ env vars 4 ตัวถูกตั้งใน Vercel project settings
4. ตั้ง webhook URL ใน LINE Developers Console = `https://[your-domain].vercel.app/api/line-webhook`
5. ทดสอบส่งข้อความจริงผ่าน LINE OA
