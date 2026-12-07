import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readerFromEnv } from './config.ts';
import { INSTRUCTIONS, MODEL_RECEIPT_SCHEMA, openAiReader, suppliesPrompt } from './openai-reader.ts';
import { type KnownSupply, type ModelReceipt, ReaderFailed, toReceiptLines } from './reader.ts';

const bread: KnownSupply = { id: randomUUID(), name: 'White bread', unit: 'loaves' };
const tissue: KnownSupply = { id: randomUUID(), name: 'Tissue', unit: 'rolls' };
const known = [bread, tissue];

type ModelLine = ModelReceipt['lines'][number];
const line = (over: Partial<ModelLine>): ModelLine => ({
  text: 'ITEM',
  price: '1.00',
  kind: 'goods',
  supply: null,
  newSupply: null,
  quantity: 1,
  weighed: false,
  ...over,
});
const lines = (...l: ModelLine[]) => toReceiptLines({ readable: true, lines: l }, known);

describe('turning what the model said into receipt lines', () => {
  it('maps a Supply reference to the Supply’s id', () => {
    const [l] = lines(line({ text: 'GDN WHT BRD 400G', supply: 'S1', quantity: 2 }));
    expect(l).toMatchObject({ kind: 'goods', supplyId: bread.id, newSupply: null, quantity: 2 });
  });

  it('keeps a suggested new Supply, with a clean unit', () => {
    const [l] = lines(line({ text: 'FAIRY LEMON 900ML', newSupply: { name: ' Dishwashing  liquid ', unit: 'Bottles', expires: false } }));
    expect(l).toMatchObject({ supplyId: null, newSupply: { name: 'Dishwashing liquid', unit: 'bottles', expires: false } });
  });

  it('turns an unknown reference, or goods with neither, into a new Supply named from the line', () => {
    const [a, b] = lines(line({ text: 'MYSTERY 1', supply: 'S99' }), line({ text: 'MYSTERY 2' }));
    expect(a).toMatchObject({ supplyId: null, newSupply: { name: 'MYSTERY 1', unit: 'piece', expires: true } });
    expect(b?.newSupply?.name).toBe('MYSTERY 2');
  });

  it('never takes a size or a number as a unit', () => {
    const [l] = lines(line({ newSupply: { name: 'Rice', unit: '5kg', expires: true } }));
    expect(l?.newSupply?.unit).toBe('piece');
  });

  it('prefers the existing Supply when the model gave both', () => {
    const [l] = lines(line({ supply: 's2', newSupply: { name: 'Tissue', unit: 'rolls', expires: false }, quantity: 10 }));
    expect(l).toMatchObject({ supplyId: tissue.id, newSupply: null, quantity: 10 });
  });

  it('counts whole units of at least 1, and starts a weighed item at 1', () => {
    const [a, b, c] = lines(line({ text: 'A', quantity: 0 }), line({ text: 'B', quantity: 2.6 }), line({ text: 'C', quantity: 1.235, weighed: true }));
    expect([a?.quantity, b?.quantity, c?.quantity]).toEqual([1, 3, 1]);
    expect(c?.weighed).toBe(true);
  });

  it('makes one line per Supply, adding up quantities and prices', () => {
    const merged = lines(
      line({ text: 'GDN WHT BRD 400G', price: '4.20', newSupply: { name: 'White bread', unit: 'loaves', expires: true } }),
      line({ text: 'PLASTIC BAG', kind: 'not_goods', price: '0.20' }),
      line({ text: 'GDN WHT BRD 400G', price: '8.40', quantity: 2, newSupply: { name: 'white bread', unit: 'loaves', expires: true } }),
      line({ text: 'DAISY 10ROLLS', price: '15.90', supply: 'S2', quantity: 10 }),
      line({ text: 'TISSUE 4S', price: 'RM5', supply: 'S2', quantity: 4 }),
    );
    expect(merged.map((l) => [l.text, l.price, l.quantity])).toEqual([
      ['GDN WHT BRD 400G', '12.60', 3],
      ['PLASTIC BAG', '0.20', 1],
      ['DAISY 10ROLLS + TISSUE 4S', null, 14],
    ]);
  });

  it('never merges lines that aren’t goods', () => {
    const bag = line({ text: 'PLASTIC BAG', kind: 'not_goods' });
    expect(lines(bag, bag)).toHaveLength(2);
  });

  it('strips Supply details from lines that aren’t goods', () => {
    const [l] = lines(line({ text: 'PLASTIC BAG', kind: 'not_goods', supply: 'S1', quantity: 3, weighed: true }));
    expect(l).toEqual({ text: 'PLASTIC BAG', price: '1.00', kind: 'not_goods', supplyId: null, newSupply: null, quantity: 1, weighed: false });
  });
});

describe('reading settings', () => {
  it('is on only with both a key and a model', () => {
    expect(readerFromEnv({ OPENAI_API_KEY: 'k', OPENAI_MODEL: 'm' }).reader?.model).toBe('m');
    const noModel = readerFromEnv({ OPENAI_API_KEY: 'k' });
    expect(noModel.reader).toBeUndefined();
    expect(noModel.message).toContain('OPENAI_MODEL');
    expect(readerFromEnv({ OPENAI_API_KEY: ' ', OPENAI_MODEL: '' }).message).toContain('OPENAI_API_KEY and OPENAI_MODEL');
  });

  it('names the reasoning effort when one is set', () => {
    expect(readerFromEnv({ OPENAI_API_KEY: 'k', OPENAI_MODEL: 'm', OPENAI_REASONING_EFFORT: 'low' }).message).toContain('reasoning effort low');
  });

  it('never mentions the key itself', () => {
    expect(readerFromEnv({ OPENAI_API_KEY: 'sk-secret', OPENAI_MODEL: 'm' }).message).not.toContain('sk-secret');
  });
});

describe('the OpenAI reader, against a local stand-in for the API', () => {
  let api: FastifyInstance;
  let baseURL: string;
  let lastRequest: Record<string, unknown> | undefined;
  let reply: (req: Record<string, unknown>) => { status: number; body: unknown } = () => ({ status: 500, body: {} });

  const completion = (content: string | null, extra: Record<string, unknown> = {}) => ({
    status: 200,
    body: {
      id: 'c1',
      object: 'chat.completion',
      created: 0,
      model: 'test-model',
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content, refusal: null, ...extra } }],
      usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 },
    },
  });

  beforeAll(async () => {
    api = Fastify({ bodyLimit: 30 * 1024 * 1024 });
    api.post('/v1/chat/completions', async (req, res) => {
      lastRequest = req.body as Record<string, unknown>;
      const r = reply(lastRequest);
      return res.code(r.status).send(r.body);
    });
    await api.listen({ host: '127.0.0.1', port: 0 });
    const address = api.server.address();
    baseURL = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/v1`;
  });
  afterAll(() => api?.close());

  const reader = () => openAiReader({ apiKey: 'test-key', model: 'test-model', baseURL, timeoutMs: 5_000 });
  const photo = { mediaType: 'image/jpeg' as const, data: Buffer.from('jpeg bytes').toString('base64') };

  it('sends the instructions, the Supply list and every photo, and asks for the strict schema', async () => {
    reply = () => completion(JSON.stringify({ readable: true, lines: [line({ text: 'GDN WHT BRD', supply: 'S1' })] }));
    const result = await reader().read([photo, photo], known);

    expect(lastRequest?.model).toBe('test-model');
    const messages = lastRequest?.messages as { role: string; content: unknown }[];
    expect(messages[0]).toEqual({ role: 'system', content: INSTRUCTIONS });
    const parts = messages[1]?.content as { type: string; text?: string; image_url?: { url: string; detail: string } }[];
    expect(parts[0]).toEqual({ type: 'text', text: suppliesPrompt(known) });
    expect(parts.filter((p) => p.type === 'image_url')).toHaveLength(2);
    expect(parts[1]?.image_url).toEqual({ url: `data:image/jpeg;base64,${photo.data}`, detail: 'high' });
    expect(lastRequest?.response_format).toEqual({
      type: 'json_schema',
      json_schema: { name: 'receipt', strict: true, schema: MODEL_RECEIPT_SCHEMA },
    });

    expect(result).toEqual({
      readable: true,
      lines: [expect.objectContaining({ text: 'GDN WHT BRD', supplyId: bread.id })],
      usage: { inputTokens: 1200, outputTokens: 300 },
    });
  });

  it('asks for a reasoning effort only when one is set', async () => {
    reply = () => completion(JSON.stringify({ readable: true, lines: [line({})] }));
    await reader().read([photo], known);
    expect(lastRequest).not.toHaveProperty('reasoning_effort');
    await openAiReader({ apiKey: 'k', model: 'm', baseURL, reasoningEffort: 'low' }).read([photo], known);
    expect(lastRequest?.reasoning_effort).toBe('low');
  });

  it('lists the household’s Supplies by reference, or says there are none', () => {
    expect(suppliesPrompt(known)).toContain('S1: White bread, counted in loaves\nS2: Tissue, counted in rolls');
    expect(suppliesPrompt([])).toContain('no supplies yet');
  });

  it('reports a receipt it couldn’t read, or a refusal, as unreadable', async () => {
    reply = () => completion(JSON.stringify({ readable: false, lines: [] }));
    expect((await reader().read([photo], known)).readable).toBe(false);
    reply = () => completion(null, { refusal: 'I can’t help with that.' });
    expect((await reader().read([photo], known)).readable).toBe(false);
  });

  it('fails cleanly on a service error or a reply in the wrong shape', async () => {
    reply = () => ({ status: 400, body: { error: { message: 'bad model', type: 'invalid_request_error' } } });
    await expect(reader().read([photo], known)).rejects.toBeInstanceOf(ReaderFailed);
    reply = () => completion('{"not":"a receipt"}');
    await expect(reader().read([photo], known)).rejects.toBeInstanceOf(ReaderFailed);
  });
});
