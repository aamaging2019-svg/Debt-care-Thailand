interface FAQItem {
  question: string;
  answer: string;
  category?: string;
}

interface Cache {
  timestamp: number;
  data: FAQItem[];
}

let cache: Cache | null = null;
const CACHE_TTL_MS = 60_000;

function parseCSV(csv: string): FAQItem[] {
  const lines = csv.trim().split("\n");
  if (lines.length < 2) return [];

  const headers = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
  const questionIdx = headers.indexOf("question");
  const answerIdx = headers.indexOf("answer");
  const categoryIdx = headers.indexOf("category");

  if (questionIdx === -1 || answerIdx === -1) return [];

  return lines.slice(1).map((line) => {
    const cols = line.match(/(".*?"|[^,]+|(?<=,)(?=,)|(?<=,)$|^(?=,))/g) ?? [];
    const clean = (v: string | undefined) => (v ?? "").replace(/^"|"$/g, "").trim();
    return {
      question: clean(cols[questionIdx]),
      answer: clean(cols[answerIdx]),
      ...(categoryIdx !== -1 ? { category: clean(cols[categoryIdx]) } : {}),
    };
  }).filter((item) => item.question && item.answer);
}

export async function getFAQ(): Promise<FAQItem[]> {
  const now = Date.now();

  if (cache && now - cache.timestamp < CACHE_TTL_MS) {
    return cache.data;
  }

  const url = process.env.SHEET_CSV_URL;
  if (!url) throw new Error("SHEET_CSV_URL is not set");

  try {
    const res = await fetch(url, { next: { revalidate: 0 } });
    if (!res.ok) throw new Error(`Sheet fetch failed: ${res.status}`);
    const text = await res.text();
    const data = parseCSV(text);
    cache = { timestamp: now, data };
    return data;
  } catch (err) {
    if (cache) {
      console.warn("[sheet] fetch failed, using stale cache:", err);
      return cache.data;
    }
    throw err;
  }
}

export function faqToText(faq: FAQItem[]): string {
  return faq
    .map((item) =>
      item.category
        ? `[${item.category}] Q: ${item.question}\nA: ${item.answer}`
        : `Q: ${item.question}\nA: ${item.answer}`
    )
    .join("\n\n");
}
