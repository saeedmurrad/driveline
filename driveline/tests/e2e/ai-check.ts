/**
 * Screenshot checks by Claude, for the parts of a case that code cannot judge well
 * ("does this band look light?", "is there a Fengate banner in these photos?").
 *
 * Each call sends one screenshot and one question, and gets back a fixed answer shape:
 * pass / fail / unsure, a reason and what Claude saw. The fixture in fixtures.ts saves the
 * screenshot, the exact question and this answer (with model, tokens and cost) to the test.
 *
 * Only public pages and made-up test data are ever sent. Model: DL_AI_MODEL, default Claude Opus 5.5.
 */
import Anthropic from '@anthropic-ai/sdk';

export const AI_MODEL = process.env.DL_AI_MODEL || 'claude-opus-5-5';

/** US dollars per million tokens (input, output), from Anthropic's model list on 5 Dec 2026. */
const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
};

export interface AiVerdict {
  verdict: 'pass' | 'fail' | 'unsure' | 'skipped' | 'error';
  reason: string;
  observed: string;
  question: string;
  model: string;
  servedBy?: string;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  ms?: number;
  requestId?: string;
}

const SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fail', 'unsure'] },
    reason: { type: 'string', description: 'One or two sentences: why this verdict.' },
    observed: { type: 'string', description: 'What the screenshot shows that matters for the question.' },
  },
  required: ['verdict', 'reason', 'observed'],
  additionalProperties: false,
};

const SYSTEM =
  'You check screenshots of a UK used-car dealer\'s website (DriveLine Car Sales) during an automated test run. ' +
  'Answer only from what is visible in the screenshot. If the screenshot does not let you decide, answer "unsure" and say what is missing.';

let client: Anthropic | undefined;

export async function aiCheck(image: Buffer, question: string, mediaType: 'image/png' | 'image/jpeg' = 'image/jpeg'): Promise<AiVerdict> {
  const base = { question, model: AI_MODEL, observed: '' };
  if (!process.env.ANTHROPIC_API_KEY) {
    return { ...base, verdict: 'skipped', reason: 'No Claude API key yet (ANTHROPIC_API_KEY in .env.test.local).' };
  }
  client ??= new Anthropic();
  const started = Date.now();
  const params = {
    model: AI_MODEL,
    max_tokens: 4000,
    system: SYSTEM,
    output_config: { format: { type: 'json_schema' as const, schema: SCHEMA } },
    messages: [
      {
        role: 'user' as const,
        content: [
          { type: 'image' as const, source: { type: 'base64' as const, media_type: mediaType, data: image.toString('base64') } },
          {
            type: 'text' as const,
            text: `Question: ${question}\n\nAnswer "pass" if the screenshot clearly shows this is true, "fail" if it clearly shows it is not, and "unsure" otherwise.`,
          },
        ],
      },
    ],
  };
  try {
    // Opus: if a safety check declines the request, the API re-runs it on a fallback model.
    // (Haiku 5.5 has no server-side fallback, so the plain call is used there.)
    const res: any = AI_MODEL.startsWith('claude-opus')
      ? await client.beta.messages.create({ ...(params as any), betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await client.messages.create(params as any);
    const usage = res.usage ?? {};
    const [pin, pout] = PRICES[AI_MODEL] ?? [0, 0];
    const inputTokens = (usage.input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0);
    const outputTokens = usage.output_tokens ?? 0;
    const meta = {
      servedBy: res.model,
      inputTokens,
      outputTokens,
      costUsd: Math.round(((inputTokens * pin + outputTokens * pout) / 1e6) * 10000) / 10000,
      ms: Date.now() - started,
      requestId: res._request_id ?? undefined,
    };
    if (res.stop_reason === 'refusal') return { ...base, ...meta, verdict: 'error', reason: 'The model declined to answer.' };
    if (res.stop_reason === 'max_tokens') return { ...base, ...meta, verdict: 'error', reason: 'The answer was cut off (max_tokens).' };
    const text = (res.content ?? []).find((b: any) => b.type === 'text')?.text ?? '';
    const answer = JSON.parse(text) as Pick<AiVerdict, 'verdict' | 'reason' | 'observed'>;
    return { ...base, ...meta, ...answer };
  } catch (e) {
    return { ...base, verdict: 'error', reason: String((e as Error).message ?? e).slice(0, 300), ms: Date.now() - started };
  }
}
