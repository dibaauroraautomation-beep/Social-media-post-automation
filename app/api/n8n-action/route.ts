import { NextRequest, NextResponse } from 'next/server';

const WEBHOOKS = {
  feedback: process.env.NEXT_PUBLIC_N8N_FEEDBACK_WEBHOOK,
  'post-now-morning': process.env.NEXT_PUBLIC_N8N_POST_NOW_MORNING_WEBHOOK,
  'post-now-evening': process.env.NEXT_PUBLIC_N8N_POST_NOW_EVENING_WEBHOOK,
  'approve-morning': process.env.NEXT_PUBLIC_N8N_APPROVE_MORNING_WEBHOOK,
  'approve-evening': process.env.NEXT_PUBLIC_N8N_APPROVE_EVENING_WEBHOOK,
  'improve-morning': process.env.NEXT_PUBLIC_N8N_IMPROVE_MORNING_WEBHOOK,
  'improve-evening': process.env.NEXT_PUBLIC_N8N_IMPROVE_EVENING_WEBHOOK,
} as const;

type Action = keyof typeof WEBHOOKS;

// Some n8n workflows can take a while, especially on mobile connections.
export const maxDuration = 200;

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as {
    action?: unknown;
    payload?: unknown;
  } | null;

  if (typeof body?.action !== 'string' || !Object.hasOwn(WEBHOOKS, body.action)) {
    return NextResponse.json({ error: 'A valid action is required.' }, { status: 400 });
  }

  const action = body.action as Action;
  const webhookUrl = WEBHOOKS[action];
  if (!webhookUrl) {
    return NextResponse.json({ error: `The ${action} webhook is not configured.` }, { status: 500 });
  }

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body.payload ?? {}),
      signal: AbortSignal.timeout(180_000),
      cache: 'no-store',
    });

    const raw = await response.text();
    let data: unknown = raw || null;
    try {
      data = raw ? JSON.parse(raw) : null;
    } catch {
      // Some workflows return plain text; keep the response readable to the client.
    }

    if (!response.ok) {
      return NextResponse.json(
        { error: `The n8n webhook responded with status ${response.status}.` },
        { status: 502 },
      );
    }

    return NextResponse.json(data);
  } catch (error) {
    const message = error instanceof Error && error.name === 'TimeoutError'
      ? 'The n8n webhook request timed out.'
      : 'Could not connect to the n8n webhook.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}