import { type BarcodeRow, inventoryFrom, type ReceiptLine, type SupplyRow } from '@inventory/shared';
import {
  answerExpiry,
  answerReceiptLine,
  bringBack,
  expiryQuestionsLeft,
  fillFromReceipt,
  markAsAsset,
  nextQuestion,
  noDatesForAny,
  problems,
  putAway,
  putAwayReady,
  readyLines,
  setLocation,
  setLocationForUnplaced,
} from './basket';

const PANTRY = '22222222-2222-4222-8222-222222222222';
const RICE = '11111111-1111-4111-8111-111111111111';
const TP = '12121212-1212-4212-8212-121212121212';
const supply = (id: string, name: string, unit: string, expires: boolean) =>
  ({ id, name, unit, expires, usualLocationId: PANTRY, categoryId: null, minimum: null, restockTo: null, nearExpiryDays: null, createdAt: '', updatedAt: '', deletedAt: null }) as SupplyRow;
const inv = inventoryFrom({
  locations: [{ id: PANTRY, name: 'Pantry', createdAt: '', deletedAt: null }],
  supplies: [supply(RICE, 'Jasmine rice', 'packs', true), supply(TP, 'Toilet paper', 'rolls', false)],
  barcodes: [] as BarcodeRow[],
  labels: [],
});
let ids = 0;
const newId = () => `bbbbbbbb-bbbb-4bbb-8bbb-${String(++ids).padStart(12, '0')}`;

const goods = (over: Partial<ReceiptLine>): ReceiptLine => ({
  text: 'ITEM',
  price: '1.00',
  kind: 'goods',
  supplyId: null,
  newSupply: null,
  quantity: 1,
  weighed: false,
  ...over,
});
const read: ReceiptLine[] = [
  goods({ text: 'JASMINE RICE 5KG', price: '26.50', supplyId: RICE }),
  goods({ text: 'DAISY 10ROLLS', price: '15.90', supplyId: TP, quantity: 10 }),
  goods({ text: 'GDN WHT BRD', price: '12.60', quantity: 3, newSupply: { name: 'White bread', unit: 'loaves', expires: true } }),
  goods({ text: 'BANANA', price: '8.63', weighed: true, newSupply: { name: 'Bananas', unit: 'pieces', expires: true } }),
  { text: 'PLASTIC BAG', price: '0.20', kind: 'not_goods', supplyId: null, newSupply: null, quantity: 1, weighed: false },
];

describe('a Basket filled from a Receipt', () => {
  it('has one line per goods line, and keeps the rest as skipped', () => {
    const b = fillFromReceipt(read, inv);
    expect(b.lines.map((l) => [l.receipt?.text, l.scans, l.supplyId])).toEqual([
      ['JASMINE RICE 5KG', 1, RICE],
      ['DAISY 10ROLLS', 10, TP],
      ['GDN WHT BRD', 3, null],
      ['BANANA', 1, null],
    ]);
    expect(b.lines[3]?.receipt?.weighed).toBe(true);
    expect(b.receipt?.skipped).toEqual([{ text: 'PLASTIC BAG', price: '0.20', why: 'not_goods' }]);
  });

  it('asks to confirm suggested new Supplies, then the expiry of those that expire', () => {
    let b = fillFromReceipt(read, inv);
    // Rice is matched and expires; toilet paper doesn't expire, so it is ready.
    expect(nextQuestion(b, inv)).toEqual({ code: 'receipt:0', kind: 'expiry' });
    b = answerExpiry(b, 'receipt:0', null);
    expect(nextQuestion(b, inv)).toEqual({ code: 'receipt:2', kind: 'receipt' });
    const bread = { supplyId: newId(), name: 'White bread', unit: 'loaves', expires: true };
    b = answerReceiptLine(b, inv, 'receipt:2', { newSupply: bread });
    expect(b.lines[2]?.receipt?.suggested).toBeNull();
    expect(nextQuestion(b, inv)).toEqual({ code: 'receipt:2', kind: 'expiry' });
  });

  it('treats a Supply the phone doesn’t know as a new one to confirm', () => {
    const b = fillFromReceipt([goods({ supplyId: '99999999-9999-4999-8999-999999999999', newSupply: null })], inv);
    expect(nextQuestion(b, inv)?.kind).toBe('receipt');
  });

  it('answers every remaining expiry question at once with "No dates for any of these"', () => {
    let b = fillFromReceipt(read, inv);
    b = answerReceiptLine(b, inv, 'receipt:2', { supplyId: RICE });
    b = answerReceiptLine(b, inv, 'receipt:3', { newSupply: { supplyId: newId(), name: 'Bananas', unit: 'pieces', expires: true } });
    expect(expiryQuestionsLeft(b, inv)).toBe(3);
    b = noDatesForAny(b);
    expect(expiryQuestionsLeft(b, inv)).toBe(0);
    expect(nextQuestion(b, inv)).toBeNull();
  });

  it('can change a matched line to another Supply, forgetting a new Supply nobody uses', () => {
    let b = fillFromReceipt(read, inv);
    const bread = newId();
    b = answerReceiptLine(b, inv, 'receipt:2', { newSupply: { supplyId: bread, name: 'White bread', unit: 'loaves', expires: true } });
    expect(Object.keys(b.newSupplies)).toEqual([bread]);
    b = answerReceiptLine(b, inv, 'receipt:2', { supplyId: TP });
    expect(b.newSupplies).toEqual({});
    expect(b.lines[2]).toMatchObject({ supplyId: TP, expiryAnswered: true });
  });

  it('moves a line marked as an Asset to the skipped list, and can bring a skipped line back', () => {
    let b = fillFromReceipt(read, inv);
    b = markAsAsset(b, 'receipt:3');
    expect(b.lines).toHaveLength(3);
    expect(b.receipt?.skipped.map((s) => [s.text, s.why])).toEqual([
      ['PLASTIC BAG', 'not_goods'],
      ['BANANA', 'asset'],
    ]);
    b = bringBack(b, 1);
    expect(b.receipt?.skipped).toHaveLength(1);
    const back = b.lines.at(-1);
    expect(back).toMatchObject({ kind: 'receipt', scans: 1, supplyId: null, identified: false, receipt: { text: 'BANANA', suggested: null } });
  });

  it('puts away with the usual Actions only', () => {
    let b = fillFromReceipt(read.slice(0, 3), inv);
    const bread = newId();
    b = answerReceiptLine(b, inv, 'receipt:2', { newSupply: { supplyId: bread, name: 'White bread', unit: 'loaves', expires: true } });
    b = noDatesForAny(b);
    expect(problems(b, inv)).toEqual([{ code: 'receipt:2', problem: 'location' }]);
    b = setLocation(b, 'receipt:2', PANTRY);
    const actions = putAway(b, inv, newId);
    expect(actions.map((a) => a.type)).toEqual(['supply.created', 'batch.added', 'batch.added', 'batch.added']);
    expect(actions.filter((a) => a.type === 'batch.added').map((a) => (a.payload as { quantity: number }).quantity)).toEqual([1, 10, 3]);
  });

  it('places every line without a Location in one go, leaving placed lines alone', () => {
    let b = fillFromReceipt(read, inv);
    b = answerReceiptLine(b, inv, 'receipt:2', { newSupply: { supplyId: newId(), name: 'White bread', unit: 'loaves', expires: true } });
    b = answerReceiptLine(b, inv, 'receipt:3', { newSupply: { supplyId: newId(), name: 'Bananas', unit: 'pieces', expires: true } });
    b = noDatesForAny(b);
    const STORE = '23232323-2323-4323-8323-232323232323';
    expect(problems(b, inv).map((p) => p.code)).toEqual(['receipt:2', 'receipt:3']);
    b = setLocationForUnplaced(b, inv, STORE);
    expect(problems(b, inv)).toEqual([]);
    // Rice and toilet paper keep their usual Location.
    expect(b.lines.map((l) => l.locationId)).toEqual([null, null, STORE, STORE]);
  });

  it('puts away the ready lines and keeps the ones still without a Location', () => {
    let b = fillFromReceipt(read, inv);
    const bread = newId();
    const bananas = newId();
    b = answerReceiptLine(b, inv, 'receipt:2', { newSupply: { supplyId: bread, name: 'White bread', unit: 'loaves', expires: true } });
    b = answerReceiptLine(b, inv, 'receipt:3', { newSupply: { supplyId: bananas, name: 'Bananas', unit: 'pieces', expires: true } });
    b = noDatesForAny(b);
    b = setLocation(b, 'receipt:2', PANTRY);
    expect(readyLines(b, inv).map((l) => l.code)).toEqual(['receipt:0', 'receipt:1', 'receipt:2']);

    const { actions, rest, count } = putAwayReady(b, inv, newId);
    expect(count).toBe(3);
    expect(actions.map((a) => a.type)).toEqual(['supply.created', 'batch.added', 'batch.added', 'batch.added']);
    expect(rest.lines.map((l) => l.code)).toEqual(['receipt:3']);
    // Bread was created with its line; Bananas waits with its own.
    expect(Object.keys(rest.newSupplies)).toEqual([bananas]);
    expect(rest.receipt?.skipped).toHaveLength(1);
  });

  it('puts nothing away while no line is ready', () => {
    const b = fillFromReceipt(read.slice(2, 3), inv);
    expect(putAwayReady(b, inv, newId)).toEqual({ actions: [], rest: b, count: 0 });
  });
});

