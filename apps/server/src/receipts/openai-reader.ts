import OpenAI from 'openai';
import type { ReceiptPhoto } from '@inventory/shared';
import { type KnownSupply, ModelReceipt, ReaderFailed, type ReaderResult, type ReceiptReader, supplyRef, toReceiptLines } from './reader.ts';

/**
 * Reads a Receipt with the OpenAI API (spec §14): the photos and the household's Supply list go
 * in, and the reply is held to a strict JSON schema. The model is the household's choice
 * (OPENAI_MODEL): one that reads images and supports structured outputs.
 */

export const INSTRUCTIONS = `You read shop receipts for a household inventory app in Malaysia.

The photos all show ONE receipt (a long receipt may be split across photos, possibly overlapping: never list the same line twice).

Return every printed item line, in order: every product bought, including fresh meat, fish, fruit and vegetables sold by weight, and every other line with an amount. A line that only gives a quantity or weight and a unit price (like "2 X 4.20", "3 @ 7.15" or "1.235 KG @ 6.99/KG") belongs to the item printed next to it, above or below: fold it into that item and never list it on its own. Each line has:
- text: the item as printed (join a wrapped item name into one line; leave out the price).
- price: the line's amount as printed, e.g. "12.90", or null.
- kind: "goods" for a thing bought that a household keeps and uses up (food, drinks, toiletries, cleaning supplies, household items). "not_goods" for everything else: plastic bag charges, discounts, vouchers, rounding adjustments, SST/service tax, subtotals, totals, payments, change, loyalty points, deposits, and things not kept at home such as a meal eaten in, a service or a ticket.
- supply: for goods, the reference (S1, S2, …) of the household's existing supply that this is, whatever the brand or pack size, or null when none of them fits. Only use a reference from the list. Match on what the thing is: "GDN WHT BRD 400G" is the supply "White bread"; "MILO 1KG" is "Milo"; a different product is not a match just because it shares a word.
- newSupply: for goods with supply null, a supply to create: name is a plain general name in English, title case, no brand, size or abbreviation ("White bread", "Dishwashing liquid", "Jasmine rice"); unit is the plural word it is counted in ("loaves", "packs", "bottles", "cans", "rolls", "pieces"), never a size like "400g"; expires is true for anything that goes off or has a use-by date (all food and drink, including bread, eggs, milk, fruit, vegetables, meat, rice, noodles and tinned food; medicine; toothpaste and most toiletries) and false only for things that keep for years (tissue, toilet paper, soap bars, detergent, batteries, foil, bin bags). Otherwise null.
- quantity: how many units were bought, as a whole number, counted in the supply's own unit where you can tell. "2 x MILO 1KG" is 2. "TISSUE 10 ROLLS x1" for a supply counted in rolls is 10. When unsure, use the count printed on the receipt.
- weighed: true for items sold by weight (a weight like "1.235 kg" printed on the line, loose fruit, vegetables, meat, fish); then quantity is 1.

For not_goods lines: supply and newSupply are null, quantity is 1, weighed is false.

Set readable to false, with no lines, when the photos aren't a shop receipt or are too blurry or cut off to read the items. Never guess at items you can't read.

Before answering, check that every line in the photos that has an amount appears exactly once in your list, including each item sold by weight.`;

/** The household's Supplies, as the model is shown them. */
export function suppliesPrompt(supplies: KnownSupply[]): string {
  if (supplies.length === 0) return 'The household has no supplies yet: every goods line is a new supply.';
  return `The household's existing supplies (reference: name, counted in):\n${supplies.map((s, i) => `${supplyRef(i)}: ${s.name}, counted in ${s.unit}`).join('\n')}`;
}

const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: 'null' }] });

/** ModelReceipt as a strict JSON schema (all fields required; optional ones nullable). */
export const MODEL_RECEIPT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['readable', 'lines'],
  properties: {
    readable: { type: 'boolean' },
    lines: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['text', 'price', 'kind', 'supply', 'newSupply', 'quantity', 'weighed'],
        properties: {
          text: { type: 'string' },
          price: nullable({ type: 'string' }),
          kind: { type: 'string', enum: ['goods', 'not_goods'] },
          supply: nullable({ type: 'string' }),
          newSupply: nullable({
            type: 'object',
            additionalProperties: false,
            required: ['name', 'unit', 'expires'],
            properties: { name: { type: 'string' }, unit: { type: 'string' }, expires: { type: 'boolean' } },
          }),
          quantity: { type: 'integer' },
          weighed: { type: 'boolean' },
        },
      },
    },
  },
} as const;

export interface OpenAiReaderOptions {
  apiKey: string;
  model: string;
  /** How long one reading may take before it counts as failed. */
  timeoutMs?: number;
  /** Another address for the OpenAI API; tests point it at a local stand-in. */
  baseURL?: string;
  /**
   * For reasoning models only (e.g. "low"): less reasoning reads faster and costs less. Left out of
   * the request when unset, since models without reasoning refuse it.
   */
  reasoningEffort?: string;
}

export function openAiReader({ apiKey, model, timeoutMs = 90_000, baseURL, reasoningEffort }: OpenAiReaderOptions): ReceiptReader {
  const client = new OpenAI({ apiKey, timeout: timeoutMs, maxRetries: 1, ...(baseURL ? { baseURL } : {}) });
  return {
    model,
    async read(photos: ReceiptPhoto[], supplies: KnownSupply[]): Promise<ReaderResult> {
      let completion: OpenAI.Chat.Completions.ChatCompletion;
      try {
        completion = await client.chat.completions.create({
          model,
          ...(reasoningEffort ? { reasoning_effort: reasoningEffort as OpenAI.ReasoningEffort } : {}),
          messages: [
            { role: 'system', content: INSTRUCTIONS },
            {
              role: 'user',
              content: [
                { type: 'text', text: suppliesPrompt(supplies) },
                ...photos.map((p) => ({
                  type: 'image_url' as const,
                  image_url: { url: `data:${p.mediaType};base64,${p.data}`, detail: 'high' as const },
                })),
              ],
            },
          ],
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'receipt', strict: true, schema: MODEL_RECEIPT_SCHEMA },
          },
        });
      } catch (err) {
        throw new ReaderFailed(err instanceof Error ? err.message : String(err));
      }
      const usage = completion.usage
        ? { inputTokens: completion.usage.prompt_tokens, outputTokens: completion.usage.completion_tokens }
        : undefined;
      const message = completion.choices[0]?.message;
      // A refusal means the model wouldn't read it (e.g. it isn't a receipt).
      if (!message || message.refusal) return { readable: false, usage };
      if (completion.choices[0]?.finish_reason === 'length') throw new ReaderFailed('The reply was cut off.');
      let parsed: ModelReceipt;
      try {
        parsed = ModelReceipt.parse(JSON.parse(message.content ?? ''));
      } catch {
        throw new ReaderFailed('The reply was not a receipt in the expected shape.');
      }
      if (!parsed.readable) return { readable: false, usage };
      return { readable: true, lines: toReceiptLines(parsed, supplies), usage };
    },
  };
}
