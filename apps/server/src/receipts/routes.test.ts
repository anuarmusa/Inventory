import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ReceiptLine, ReceiptPhoto } from '@inventory/shared';
import { buildApp } from '../app.ts';
import { devices, supplies } from '../db/schema.ts';
import { hashDeviceKey, newDeviceKey } from '../sync/auth.ts';
import { createTestDatabase, databaseAvailable, type TestDatabase } from '../test/database.ts';
import { type KnownSupply, ReaderFailed, type ReaderResult, type ReceiptReader } from './reader.ts';

const canRun = await databaseAvailable();

/** A reader that answers whatever the test sets, and remembers what it was asked. */
function fakeReader() {
  const calls: { photos: ReceiptPhoto[]; supplies: KnownSupply[] }[] = [];
  let next: () => ReaderResult = () => ({ readable: false });
  const reader: ReceiptReader = {
    model: 'fake',
    async read(photos, known) {
      calls.push({ photos, supplies: known });
      return next();
    },
  };
  return { reader, calls, answer: (fn: () => ReaderResult) => (next = fn) };
}

const goods = (over: Partial<ReceiptLine> = {}): ReceiptLine => ({
  text: 'GDN WHT BRD 400G',
  price: '4.20',
  kind: 'goods',
  supplyId: null,
  newSupply: { name: 'White bread', unit: 'loaves', expires: true },
  quantity: 1,
  weighed: false,
  ...over,
});
const bag: ReceiptLine = { text: 'PLASTIC BAG', price: '0.20', kind: 'not_goods', supplyId: null, newSupply: null, quantity: 1, weighed: false };

describe.skipIf(!canRun)('reading a Receipt', () => {
  let testDb: TestDatabase;
  let app: FastifyInstance;
  let off: FastifyInstance;
  const fake = fakeReader();
  const key = newDeviceKey();
  const rice = randomUUID();
  const photo: ReceiptPhoto = { mediaType: 'image/jpeg', data: Buffer.from('jpeg').toString('base64') };

  beforeAll(async () => {
    testDb = await createTestDatabase();
    app = buildApp({ db: testDb.db, receiptReader: fake.reader });
    off = buildApp({ db: testDb.db });
    await testDb.db.insert(devices).values({ id: randomUUID(), name: 'Kitchen phone', keyHash: hashDeviceKey(key) });
    await testDb.db.insert(supplies).values([
      { id: rice, name: 'Jasmine rice', unit: 'packs' },
      { id: randomUUID(), name: 'Old soap', unit: 'bars', deletedAt: new Date() },
    ]);
  });
  afterAll(async () => {
    await app?.close();
    await off?.close();
    await testDb?.close();
  });

  const read = (payload: unknown, server = app, authorization = `Bearer ${key}`) =>
    server.inject({ method: 'POST', url: '/receipts/read', headers: { authorization }, payload: payload as object });

  it('reads the photos with the household’s Supplies and returns the lines', async () => {
    fake.answer(() => ({ readable: true, lines: [goods({ supplyId: rice, newSupply: null, quantity: 2 }), bag] }));
    const res = await read({ photos: [photo, photo] });
    expect(res.statusCode).toBe(200);
    expect(res.json().lines).toHaveLength(2);
    const call = fake.calls.at(-1);
    expect(call?.photos).toHaveLength(2);
    // Deleted Supplies aren't offered for matching.
    expect(call?.supplies).toEqual([{ id: rice, name: 'Jasmine rice', unit: 'packs' }]);
  });

  it('needs a Device key', async () => {
    expect((await read({ photos: [photo] }, app, 'Bearer nope')).statusCode).toBe(401);
  });

  it('answers reading_off when the server has no reader', async () => {
    const res = await read({ photos: [photo] }, off);
    expect(res.statusCode).toBe(503);
    expect(res.json().error).toBe('reading_off');
  });

  it('takes 1 to 5 photos, as JPEG or PNG', async () => {
    expect((await read({ photos: [] })).statusCode).toBe(400);
    expect((await read({ photos: Array(6).fill(photo) })).statusCode).toBe(400);
    fake.answer(() => ({ readable: true, lines: [goods()] }));
    expect((await read({ photos: Array(5).fill(photo) })).statusCode).toBe(200);
    expect((await read({ photos: [{ mediaType: 'image/gif', data: photo.data }] })).statusCode).toBe(400);
  });

  it('says when the receipt couldn’t be read, or had no goods', async () => {
    fake.answer(() => ({ readable: false }));
    expect((await read({ photos: [photo] })).json().error).toBe('unreadable');
    fake.answer(() => ({ readable: true, lines: [bag] }));
    const res = await read({ photos: [photo] });
    expect(res.statusCode).toBe(422);
    expect(res.json().error).toBe('no_goods');
  });

  it('says when the reading service failed', async () => {
    fake.answer(() => {
      throw new ReaderFailed('timeout');
    });
    const res = await read({ photos: [photo] });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: 'reader_failed', message: expect.any(String) });
  });

  it('tells phones on every pull whether reading is on', async () => {
    const pull = (server: FastifyInstance) =>
      server.inject({ method: 'GET', url: '/sync/pull?since=0', headers: { authorization: `Bearer ${key}` } });
    expect((await pull(app)).json().receiptReading).toBe(true);
    expect((await pull(off)).json().receiptReading).toBe(false);
  });
});
