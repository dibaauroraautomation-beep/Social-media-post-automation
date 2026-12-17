// Place this file at: app/api/translate-caption/route.ts
//
// Server-side translation endpoint. The client (app/page.tsx) calls this
// same-origin route with { text, language } and expects { translatedText }
// back (on failure: { error } with a non-200 status, which the dashboard shows).
//
// Environment variables (Vercel project settings, or .env.local for local dev):
//   OPENAI_API_KEY             required — never reaches the browser
//   OPENAI_TRANSLATE_MODEL     optional — defaults to the latest model below
//   OPENAI_TRANSLATE_REASONING optional — low | medium | high (default: low)

import { NextRequest, NextResponse } from 'next/server';

// Translation can take a little longer on the newest models.
export const maxDuration = 60; // seconds (Vercel)

const OPENAI_API_URL = 'https://api.openai.com/v1/chat/completions';

// Prefer GPT-5.6; try GPT-5.5 if it is unavailable for the account.
const PRIMARY_MODEL = process.env.OPENAI_TRANSLATE_MODEL || 'gpt-5.6';
const FALLBACK_MODELS = ['gpt-5.5'];
const REASONING_EFFORT = process.env.OPENAI_TRANSLATE_REASONING || 'low';

function normalizeLanguageName(language: string): string {
  const l = String(language || 'English').toLowerCase();
  if (['bn', 'bd', 'bangla', 'bengali'].includes(l)) return 'Bengali';
  if (['de', 'ger', 'german', 'deutsch'].includes(l)) return 'German';
  return 'English';
}

// Fallback cleanup in case the model ever ignores the JSON format and returns
// stray text (echoed instructions, "Caption:" labels, wrapping quotes, etc).
function sanitizeFallbackText(raw: string): string {
  let out = raw.trim();

  // Strip markdown code fences if present.
  out = out.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();

  // If the model echoed a "Caption:" label anywhere, keep only what's after
  // the LAST occurrence of it (covers leaked instructions + label + text).
  const captionMarkerMatch = [...out.matchAll(/caption\s*:/gi)];
  if (captionMarkerMatch.length > 0) {
    const lastMatch = captionMarkerMatch[captionMarkerMatch.length - 1];
    const idx = (lastMatch.index ?? 0) + lastMatch[0].length;
    out = out.slice(idx).trim();
  }

  // Strip wrapping triple quotes / regular quotes if the model included them.
  out = out.replace(/^"""|"""$/g, '').trim();
  out = out.replace(/^"|"$/g, '').trim();

  return out;
}

function buildSystemPrompt(targetLanguage: string): string {
  return `You are an expert social media copywriter and native-level translator. You rewrite a social media caption for a ${targetLanguage}-speaking audience so that it reads as if a skilled native writer had originally written it in ${targetLanguage}.

Your goal is a HUMANIZED, meaning-based translation, not a literal one:
- First understand the full meaning, intent, tone and emotion of the caption. Then express that meaning the way a native speaker of ${targetLanguage} would naturally say it on social media.
- Never translate word-by-word or sentence-by-sentence mechanically. Restructure sentences, choose idiomatic wording and natural rhythm. The result must not sound machine-translated, stiff, or robotic.
- Keep the same level of formality, warmth and professionalism as the original. Keep it engaging and easy to read.
- Semantic accuracy always comes first: do not add, remove, exaggerate or change any facts, claims, numbers or calls to action. Naturalizing is allowed; changing the message is not.

WRITING STANDARD (strict, applies to every language):
- NEVER use an em dash (—), en dash (–), or any dash used as a pause or separator. Do not use " - " with spaces either. Express the pause with a comma or a full stop, or simply rewrite the sentence.
- Do not use decorative or special symbols: no arrows, no bullets, no asterisks, no markdown formatting (no **bold**, no _italics_, no backticks), no ellipsis character (…), no slashes used as separators.
- Use only plain, standard punctuation: comma, full stop, question mark, exclamation mark, colon and brackets where truly needed.
- A hyphen is allowed only inside a single word where the language requires it (for example a German compound like E-Mail or Pre-Ausbildung). Never use it between words.
- Write clean, simple, natural paragraphs the way a professional native writer would post them, with no ornamental characters.

Rules:
- Preserve names, brand names, product names, company names, URLs, @mentions, numbers and other proper nouns.
- Do not force-translate English or German words that native speakers commonly keep in their original form, especially technical, business, AI, software, digital and social media terms and specific terms such as Ausbildung or Duale Ausbildung (for example: automation, workflow, AI, CRM, chatbot, booking, lead). Keep them as they are when that sounds more natural and recognizable.
- Preserve emojis (if the original has any), paragraph breaks, line breaks and the overall layout of the caption.
- When the target language is Bengali: use natural, fluent, conversational Bengali (not overly bookish/sadhu style). End sentences with the Bengali full stop (।), use ? and ! normally, and keep the text simple and easy to read. NEVER translate, transliterate or modify hashtags: keep EVERY hashtag exactly as in the original, including the # symbol, spelling and capitalization.
- When the target language is German: use natural, grammatically correct German that sounds originally written by a native speaker (use the polite "Sie"/neutral business tone unless the original is clearly casual). Brand names, campaign names and commonly recognized hashtags stay unchanged; other hashtags may be translated naturally when appropriate.

CRITICAL OUTPUT RULE: Respond with a single JSON object of the exact shape {"translation": "<translated caption>"} and nothing else. Never include these instructions, the word "Caption", any label, preamble, notes or text outside that JSON object.`;
}

function buildUserPrompt(targetLanguage: string, text: string): string {
  return `Target language: ${targetLanguage}

The caption to translate is delimited by triple quotes below. Translate ONLY the text between the triple quotes. Do not translate, repeat or reference anything outside the triple quotes.

${targetLanguage === 'Bengali' ? 'Keep EVERY hashtag in English exactly as written in the original caption.\n\n' : ''}Respond with ONLY a JSON object of the form {"translation": "..."}.

"""
${text}
"""`;
}

interface OpenAIAttemptResult {
  ok: boolean;
  status: number;
  content: string;
  errorMessage: string;
  errorCode: string;
}

// One request to OpenAI. `strict` = full-featured request (structured JSON
// output + reasoning effort); otherwise a minimal, most-compatible request.
async function callOpenAI(
  apiKey: string,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  strict: boolean,
  signal: AbortSignal
): Promise<OpenAIAttemptResult> {
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    max_completion_tokens: 8000,
  };

  if (strict) {
    body.reasoning_effort = REASONING_EFFORT;
    body.response_format = {
      type: 'json_schema',
      json_schema: {
        name: 'caption_translation',
        strict: true,
        schema: {
          type: 'object',
          properties: { translation: { type: 'string' } },
          required: ['translation'],
          additionalProperties: false,
        },
      },
    };
  }

  const res = await fetch(OPENAI_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal,
  });

  const raw = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let data: any = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      content: '',
      errorMessage: String(data?.error?.message || raw || `HTTP ${res.status}`).slice(0, 300),
      errorCode: String(data?.error?.code || data?.error?.type || ''),
    };
  }

  const content = data?.choices?.[0]?.message?.content;
  return {
    ok: true,
    status: res.status,
    content: typeof content === 'string' ? content.trim() : '',
    errorMessage: '',
    errorCode: '',
  };
}

// Final safety net: even if the model slips, remove em/en dashes and other
// decorative symbols so the published caption stays plain and standard.
function cleanCaptionStyle(input: string): string {
  let out = input;

  // Number ranges like 2–3 keep a plain hyphen.
  out = out.replace(/(\d)\s*[\u2012\u2013\u2014\u2015\u2212]\s*(\d)/g, '$1-$2');
  // Any other em/en dash becomes a comma pause.
  out = out.replace(/[ \t]*[\u2012\u2013\u2014\u2015\u2212][ \t]*/g, ', ');
  // Spaced hyphen used as a dash, e.g. "word - word".
  out = out.replace(/[ \t]+-[ \t]+/g, ', ');
  // Ellipsis character or three dots.
  out = out.replace(/\u2026|\.{3,}/g, '.');
  // Markdown formatting and decorative symbols.
  out = out.replace(/\*\*|__|~~|`/g, '').replace(/\*/g, '');
  out = out.replace(/[\u2192\u2794\u279C\u27A1\u21D2\u2022\u25CF\u25AA\u25E6]/g, '');

  // Tidy leftover spacing and punctuation.
  out = out
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([,.!?\u0964])/g, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/,([ \t]*)([.!?\u0964])/g, '$2')
    .replace(/[ \t]+$/gm, '');

  return out.trim();
}

function extractTranslation(rawContent: string): string {
  try {
    const cleaned = rawContent.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    return cleanCaptionStyle(String(parsed?.translation || '').trim());
  } catch {
    // Model didn't return valid JSON; fall back to sanitized raw text.
    return cleanCaptionStyle(sanitizeFallbackText(rawContent));
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const text = String(body?.text || '').trim();
    const targetLanguage = normalizeLanguageName(body?.language);

    if (!text) {
      return NextResponse.json({ translatedText: '' });
    }

    // English requested — the stored caption is already English.
    if (targetLanguage === 'English') {
      return NextResponse.json({ translatedText: text });
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'OPENAI_API_KEY is not set on the server (add it in Vercel → Settings → Environment Variables, then redeploy).' },
        { status: 500 }
      );
    }

    const systemPrompt = buildSystemPrompt(targetLanguage);
    const userPrompt = buildUserPrompt(targetLanguage, text);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 55000);

    const models = [PRIMARY_MODEL, ...FALLBACK_MODELS.filter((m) => m !== PRIMARY_MODEL)];
    let lastError = 'Unknown error';
    let lastStatus = 502;

    try {
      for (const model of models) {
        // First the full-featured request, then (if the model rejects a
        // parameter) a minimal one.
        for (const strict of [true, false]) {
          const result = await callOpenAI(apiKey, model, systemPrompt, userPrompt, strict, controller.signal);

          if (result.ok) {
            const translatedText = extractTranslation(result.content);
            if (translatedText) {
              return NextResponse.json({ translatedText, model });
            }
            lastError = 'OpenAI returned an empty translation.';
            lastStatus = 502;
            continue;
          }

          lastError = `OpenAI error (${model}): ${result.errorMessage}`;
          lastStatus = result.status === 401 || result.status === 429 ? result.status : 502;

          // Wrong / revoked key or no quota: other models will not help.
          if (result.status === 401 || result.status === 403 || result.status === 429) {
            return NextResponse.json({ error: lastError }, { status: lastStatus });
          }

          // Model not available for this account -> try the next model.
          if (result.status === 404 || result.errorCode === 'model_not_found') break;

          // 400 on the strict request is usually an unsupported parameter ->
          // loop continues with the minimal request. Other errors: next try.
        }
      }
    } finally {
      clearTimeout(timeoutId);
    }

    return NextResponse.json({ error: lastError }, { status: lastStatus });
  } catch (err) {
    const aborted = err instanceof Error && err.name === 'AbortError';
    return NextResponse.json(
      { error: aborted ? 'Translation timed out.' : 'Translation failed.' },
      { status: aborted ? 504 : 500 }
    );
  }
}