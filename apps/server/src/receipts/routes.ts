import { asc, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { MAX_RECEIPT_PHOTOS, ReadReceiptRequest, type ReadReceiptResponse, type ReceiptError, type ReceiptErrorCode } from '@inventory/shared';
import type { Db } from '../db/client.ts';
import { supplies } from '../db/schema.ts';
import { authenticateDevice } from '../sync/auth.ts';
import { MAX_PHOTO_BYTES } from '../photo-routes.ts';
import { ReaderFailed, type ReceiptReader } from './reader.ts';

/**
 * `POST /receipts/read` (spec §14): a phone sends 1–5 photos of one Receipt and gets its lines back.
 * The photos travel in the request and are never written to disk, so nothing about the Receipt is
 * kept. Without a reader (no key or model set up) every request answers `reading_off`.
 */

const STATUS: Record<ReceiptErrorCode, number> = {
  reading_off: 503,
  unreadable: 422,
  no_goods: 422,
  reader_failed: 502,
  unknown_device: 401,
  device_removed: 401,
  invalid_request: 400,
};

const MESSAGES: Record<Exclude<ReceiptErrorCode, 'invalid_request'>, string> = {
  reading_off: 'Reading receipts isn’t set up on the home server.',
  unreadable: 'Couldn’t read this receipt. Try a sharper photo in good light, with the whole receipt in view.',
  no_goods: 'Nothing on this receipt looks like something to put away.',
  reader_failed: 'Couldn’t reach the receipt reader. Try again in a moment.',
  unknown_device: 'This phone is not connected to this home server.',
  device_removed: 'This phone is not connected to this home server.',
};

function refuse(reply: FastifyReply, error: ReceiptErrorCode, message = MESSAGES[error as keyof typeof MESSAGES]) {
  const body: ReceiptError = { error, message };
  return reply.code(STATUS[error]).send(body);
}

/** Room for MAX_RECEIPT_PHOTOS photos of up to MAX_PHOTO_BYTES each, base64-encoded in JSON. */
export const MAX_READ_BODY_BYTES = Math.ceil((MAX_RECEIPT_PHOTOS * MAX_PHOTO_BYTES * 4) / 3) + 64 * 1024;

export function registerReceiptRoutes(app: FastifyInstance, { db, reader }: { db: Db; reader?: ReceiptReader }): void {
  app.post('/receipts/read', { bodyLimit: MAX_READ_BODY_BYTES }, async (req, reply) => {
    const auth = await authenticateDevice(db, req.headers.authorization);
    if ('error' in auth) return refuse(reply, auth.error === 'device_removed' ? 'device_removed' : 'unknown_device');
    if (!reader) return refuse(reply, 'reading_off');

    const body = ReadReceiptRequest.safeParse(req.body);
    if (!body.success) return refuse(reply, 'invalid_request', body.error.message);

    const known = await db
      .select({ id: supplies.id, name: supplies.name, unit: supplies.unit })
      .from(supplies)
      .where(isNull(supplies.deletedAt))
      .orderBy(asc(supplies.name));

    let result;
    try {
      result = await reader.read(body.data.photos, known);
    } catch (err) {
      if (!(err instanceof ReaderFailed)) throw err;
      req.log.warn({ model: reader.model, err: err.message }, 'receipt reading failed');
      return refuse(reply, 'reader_failed');
    }
    req.log.info({ model: reader.model, device: auth.device.id, usage: result.usage }, 'receipt read');
    if (!result.readable) return refuse(reply, 'unreadable');
    if (!result.lines.some((l) => l.kind === 'goods')) return refuse(reply, 'no_goods');

    const response: ReadReceiptResponse = { lines: result.lines };
    return response;
  });
}
