import { z } from 'zod';
import type { ReceiptLine, ReceiptPhoto } from '@inventory/shared';

/**
 * Reading a Receipt (spec §14). A ReceiptReader turns 1–5 photos into receipt lines. The real one
 * asks OpenAI (openai-reader.ts); tests use a fake. Swapping model or provider touches only a reader.
 */

/** A Supply the household already has, as the reader sees it. */
export interface KnownSupply {
  id: string;
  name: string;
  unit: string;
}

export interface ReaderUsage {
  inputTokens: number;
  outputTokens: number;
}

export type ReaderResult =
  | { readable: true; lines: ReceiptLine[]; usage?: ReaderUsage }
  | { readable: false; usage?: ReaderUsage };

export interface ReceiptReader {
  /** The model doing the reading, for logs and the manual script. */
  readonly model: string;
  /** Reads the photos. Throws ReaderFailed when the service fails. */
  read(photos: ReceiptPhoto[], supplies: KnownSupply[]): Promise<ReaderResult>;
}

/** The reading service failed or timed out; trying again may work. */
export class ReaderFailed extends Error {
  override name = 'ReaderFailed';
}

/**
 * What the model is asked to return. Supplies are referred to as S1, S2… rather than by id, so the
 * model never has to copy a UUID. Every field is required and nullable where optional, as strict
 * structured outputs need.
 */
export const ModelReceipt = z.object({
  readable: z.boolean(),
  lines: z.array(
    z.object({
      text: z.string(),
      price: z.string().nullable(),
      kind: z.enum(['goods', 'not_goods']),
      supply: z.string().nullable(),
      newSupply: z.object({ name: z.string(), unit: z.string(), expires: z.boolean() }).nullable(),
      quantity: z.number(),
      weighed: z.boolean(),
    }),
  ),
});
export type ModelReceipt = z.infer<typeof ModelReceipt>;

/** The reference the model uses for the nth known Supply. */
export const supplyRef = (index: number) => `S${index + 1}`;

const FALLBACK_UNIT = 'piece';

/** A unit is a word (pieces, packs…), never a number or a size like "400g". */
function cleanUnit(unit: string): string {
  const u = unit.trim().toLowerCase();
  return /^[a-z][a-z ]{0,23}$/.test(u) ? u : FALLBACK_UNIT;
}

function cleanName(name: string, fallback: string): string {
  const n = name.trim().replace(/\s+/g, ' ');
  return (n || fallback.trim() || 'Unnamed item').slice(0, 80);
}

/**
 * Turns what the model said into receipt lines the phone can trust: Supply references become ids
 * (an unknown reference becomes a new Supply), quantities become whole units of at least 1, a
 * weighed item starts at 1, and every goods line ends up with exactly one of Supply or new Supply.
 */
export function toReceiptLines(model: ModelReceipt, supplies: KnownSupply[]): ReceiptLine[] {
  const byRef = new Map(supplies.map((s, i) => [supplyRef(i), s]));
  return mergeSameSupply(model.lines.map((line): ReceiptLine => {
    const text = line.text.trim();
    const price = line.price?.trim() || null;
    if (line.kind === 'not_goods') {
      return { text, price, kind: 'not_goods', supplyId: null, newSupply: null, quantity: 1, weighed: false };
    }
    const quantity = line.weighed ? 1 : Math.max(1, Math.round(Number.isFinite(line.quantity) ? line.quantity : 1));
    const known = line.supply ? byRef.get(line.supply.trim().toUpperCase()) : undefined;
    if (known) {
      return { text, price, kind: 'goods', supplyId: known.id, newSupply: null, quantity, weighed: line.weighed };
    }
    const suggested = line.newSupply;
    return {
      text,
      price,
      kind: 'goods',
      supplyId: null,
      newSupply: {
        name: cleanName(suggested?.name ?? '', text),
        unit: cleanUnit(suggested?.unit ?? FALLBACK_UNIT),
        expires: suggested?.expires ?? true,
      },
      quantity,
      weighed: line.weighed,
    };
  }));
}

/** Which Supply a goods line fills: an existing one by id, a new one by name. */
const supplyKey = (l: ReceiptLine) => (l.supplyId ? `id:${l.supplyId}` : `new:${l.newSupply?.name.toLowerCase()}`);

const amount = (price: string | null) => (price && /^-?\d+(\.\d+)?$/.test(price) ? Number(price) : NaN);

/**
 * One Basket line per Supply: goods lines for the same Supply (bought twice on one receipt, or a new
 * Supply suggested twice) become one line, with quantities and prices added up. Otherwise the phone
 * would put away two lines, or create the same new Supply twice.
 */
export function mergeSameSupply(lines: ReceiptLine[]): ReceiptLine[] {
  const merged: ReceiptLine[] = [];
  const index = new Map<string, number>();
  for (const line of lines) {
    const key = line.kind === 'goods' ? supplyKey(line) : null;
    const at = key ? index.get(key) : undefined;
    if (at === undefined) {
      if (key) index.set(key, merged.length);
      merged.push(line);
      continue;
    }
    const first = merged[at]!;
    const total = amount(first.price) + amount(line.price);
    merged[at] = {
      ...first,
      text: first.text === line.text ? first.text : `${first.text} + ${line.text}`,
      price: Number.isNaN(total) ? null : total.toFixed(2),
      quantity: first.quantity + line.quantity,
      weighed: first.weighed || line.weighed,
    };
  }
  return merged;
}
