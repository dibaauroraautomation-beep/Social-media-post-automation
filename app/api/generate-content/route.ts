import { NextRequest, NextResponse } from 'next/server';

const MORNING_WEBHOOK = process.env.NEXT_PUBLIC_N8N_GENERATE_CONTENT_MORNING_WEBHOOK || '';
const EVENING_WEBHOOK = process.env.NEXT_PUBLIC_N8N_GENERATE_CONTENT_EVENING_WEBHOOK || '';

// Content-generation workflows can take a while to finish.
export const maxDuration = 200;

interface WebhookResult {
  ok: boolean;
  data: unknown;
  error?: string;
}

async function callWebhook(url: string, date: string): Promise<WebhookResult> {
  if (!url) {
    return { ok: false, data: null, error: 'Webhook URL is not configured.' };
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date }),
      signal: AbortSignal.timeout(180_000),
      cache: 'no-store',
    });

    const raw = await response.text();
    let data: unknown = null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      data = raw || null;
    }

    if (!response.ok) {
      return { ok: false, data: null, error: `Webhook responded with status ${response.status}.` };
    }

    return { ok: true, data };
  } catch (error) {
    const message = error instanceof Error && error.name === 'TimeoutError'
      ? 'Webhook request timed out.'
      : 'Could not connect to the webhook.';
    return { ok: false, data: null, error: message };
  }
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { date?: unknown; slot?: unknown } | null;
  const date = typeof body?.date === 'string' ? body.date.trim() : '';
  const slot = body?.slot;

  if (!date || (slot !== 'morning' && slot !== 'evening' && slot !== 'both')) {
    return NextResponse.json({ error: 'A date and valid slot are required.' }, { status: 400 });
  }

  const results: { morning?: WebhookResult; evening?: WebhookResult } = {};
  const requests: Promise<void>[] = [];

  if (slot === 'morning' || slot === 'both') {
    requests.push(callWebhook(MORNING_WEBHOOK, date).then((result) => { results.morning = result; }));
  }
  if (slot === 'evening' || slot === 'both') {
    requests.push(callWebhook(EVENING_WEBHOOK, date).then((result) => { results.evening = result; }));
  }

  await Promise.all(requests);
  const hasSuccess = Object.values(results).some((result) => result?.ok);
  const allFailed = Object.values(results).every((result) => !result?.ok);
  const errors = Object.values(results)
    .filter((result) => result && !result.ok)
    .map((result) => result?.error)
    .filter(Boolean);

  return NextResponse.json(
    { ...results, error: allFailed ? errors.join(' ') || 'Could not reach the webhooks.' : undefined },
    { status: hasSuccess ? 200 : 502 },
  );
}
