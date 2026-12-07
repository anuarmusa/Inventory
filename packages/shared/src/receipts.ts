import { z } from 'zod';

/**
 * Reading a Receipt into a Basket (spec §14). The phone sends 1–5 photos of one Receipt; the home
 * server has them read and returns its lines. Nothing about the Receipt is kept: the photos travel
 * in the request and are never stored.
 */

/** A long supermarket Receipt can need several photos, top to bottom. */
export const MAX_RECEIPT_PHOTOS = 5;

export const ReceiptPhoto = z.object({
  mediaType: z.enum(['image/jpeg', 'image/png']),
  /** The photo, base64-encoded. Phones resize to 1600 px before sending (§13). */
  data: z.base64().min(1),
});
export type ReceiptPhoto = z.infer<typeof ReceiptPhoto>;

export const ReadReceiptRequest = z.object({
  photos: z.array(ReceiptPhoto).min(1).max(MAX_RECEIPT_PHOTOS),
});
export type ReadReceiptRequest = z.infer<typeof ReadReceiptRequest>;

/** A Supply the Receipt mentions that the household doesn't have yet, as the reader suggests it. */
export const SuggestedSupply = z.object({
  /** A plain general name ("White bread"), not the receipt's abbreviation. */
  name: z.string().min(1),
  /** The unit it is counted in, as a word: loaf, pack, bottle… */
  unit: z.string().min(1),
  expires: z.boolean(),
});
export type SuggestedSupply = z.infer<typeof SuggestedSupply>;

/** One line of a Receipt, as read. */
export const ReceiptLine = z.object({
  /** The line as printed, to help recognise it. */
  text: z.string(),
  /** The price as printed (e.g. "12.90"), shown only to help recognise the line; never stored. */
  price: z.string().nullable(),
  /** Goods are things bought; anything else (bags, discounts, rounding, tax, totals, a meal) is skipped. */
  kind: z.enum(['goods', 'not_goods']),
  /** Goods: an existing Supply… */
  supplyId: z.uuid().nullable(),
  /** …or a new one. Exactly one of the two is set on goods; neither on other lines. */
  newSupply: SuggestedSupply.nullable(),
  /** In the Supply's own unit where that can be told, else the count on the Receipt. */
  quantity: z.number().int().min(1),
  /** Sold by weight: the quantity starts at 1 and should be checked. */
  weighed: z.boolean(),
});
export type ReceiptLine = z.infer<typeof ReceiptLine>;

export const ReadReceiptResponse = z.object({
  lines: z.array(ReceiptLine),
});
export type ReadReceiptResponse = z.infer<typeof ReadReceiptResponse>;

export const ReceiptErrorCode = z.enum([
  /** The server has no reader set up (no key or model): the button should be hidden. */
  'reading_off',
  /** The photos couldn't be read as a receipt (blurry, cut off, not a receipt). */
  'unreadable',
  /** It was read, but nothing on it is goods. */
  'no_goods',
  /** The reading service failed or timed out. Trying again may work. */
  'reader_failed',
  'unknown_device',
  'device_removed',
  'invalid_request',
]);
export type ReceiptErrorCode = z.infer<typeof ReceiptErrorCode>;

export const ReceiptError = z.object({
  error: ReceiptErrorCode,
  message: z.string(),
});
export type ReceiptError = z.infer<typeof ReceiptError>;
