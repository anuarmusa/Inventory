import type { ActionBody, CalendarDate, ReceiptLine, SuggestedSupply } from '@inventory/shared';
import type { Inventory } from '@inventory/shared';
import type { Scanned } from './identify';
import type { FoundProduct, Lookup } from './openFoodFacts';

/**
 * "I bought some": the shopping basket (spec §6.2). Each scan adds a line; scanning the same code
 * again adds that Barcode's units per scan. After "Done scanning", only the lines that need it get
 * questions, one per screen; then a review where the Location can change, and "Put away" records
 * the Actions. Pure: the screens keep a Basket in state and call these functions.
 *
 * A Basket can instead be filled by reading a Receipt (spec §14): one line per Supply on it, then the
 * same questions, review and Put away. A Receipt's Basket holds only that Receipt's goods.
 */

export interface NewSupply {
  supplyId: string;
  name: string;
  unit: string;
  expires: boolean;
}

/** What the household says about a product Barcode it hasn't seen before. */
export interface NewProduct {
  productName: string | null;
  brand: string | null;
  packSize: string | null;
  /** Whether the details came from Open Food Facts. */
  fromOpenFoodFacts: boolean;
}

/** Where a line read from a Receipt came from, shown to help recognise it. Prices are never stored. */
export interface FromReceipt {
  text: string;
  price: string | null;
  /** Sold by weight: the quantity starts at 1 and should be checked. */
  weighed: boolean;
  /** The new Supply the reader suggested, until the household confirms which Supply it is. */
  suggested: SuggestedSupply | null;
}

/** A Receipt line left out of the Basket: not goods, or an Asset to add by hand. */
export interface SkippedLine {
  text: string;
  price: string | null;
  why: 'not_goods' | 'asset';
}

export interface Line {
  /** The scanned code, or `receipt:<n>` for a line read from a Receipt. */
  code: string;
  kind: 'known' | 'new' | 'weighed' | 'receipt';
  scans: number;
  /** The Supply it adds to: one in the inventory, or one created in this basket. Null until answered. */
  supplyId: string | null;
  unitsPerScan: number;
  /** For new products: the Open Food Facts lookup, while it runs and after. */
  lookup: Lookup | 'pending' | null;
  product: NewProduct | null;
  /** True once the new-product or shop-weighed question is answered (always true for known ones). */
  identified: boolean;
  /** True once the expiry question is answered, or the Supply doesn't expire. */
  expiryAnswered: boolean;
  expiry: CalendarDate | null;
  /** Split: part of the line with a second expiry date, making a second Batch. */
  split: { quantity: number; expiry: CalendarDate | null } | null;
  /** Null: the Supply's usual Location. */
  locationId: string | null;
  /** For lines read from a Receipt. */
  receipt?: FromReceipt;
}

export interface Basket {
  lines: Line[];
  /** Supplies created in this basket, by id. */
  newSupplies: Record<string, NewSupply>;
  /** Locations created in this basket: id → name. */
  newLocations: Record<string, string>;
  /** Set when the Basket was filled from a Receipt: the lines left out, which can be brought back. */
  receipt?: { skipped: SkippedLine[] };
}

export const emptyBasket = (): Basket => ({ lines: [], newSupplies: {}, newLocations: {} });

export interface SupplyInfo {
  id: string;
  name: string;
  unit: string;
  expires: boolean;
  usualLocationId: string | null;
}

/** The Supply a line adds to, whether it is in the inventory or new in this basket. */
export function supplyOf(basket: Basket, inv: Inventory, supplyId: string | null): SupplyInfo | null {
  if (!supplyId) return null;
  const made = basket.newSupplies[supplyId];
  if (made) return { id: made.supplyId, name: made.name, unit: made.unit, expires: made.expires, usualLocationId: null };
  const s = inv.supplies[supplyId];
  return s ? { id: s.id, name: s.name, unit: s.unit, expires: s.expires, usualLocationId: s.usualLocationId } : null;
}

export const lineQuantity = (line: Line) => line.scans * line.unitsPerScan;

function replaceLine(basket: Basket, code: string, change: (line: Line) => Line): Basket {
  return { ...basket, lines: basket.lines.map((l) => (l.code === code ? change(l) : l)) };
}

/** Adds a scanned product to the basket. Returns the basket and a short message for the screen. */
export function addScan(basket: Basket, scanned: Scanned, inv: Inventory): { basket: Basket; message: string } {
  if (scanned.kind !== 'product' && scanned.kind !== 'new_product' && scanned.kind !== 'weighed') {
    return { basket, message: '' };
  }
  const existing = basket.lines.find((l) => l.code === scanned.code);
  if (existing) {
    const next = replaceLine(basket, scanned.code, (l) => ({ ...l, scans: l.scans + 1 }));
    const line = next.lines.find((l) => l.code === scanned.code)!;
    const supply = supplyOf(next, inv, line.supplyId);
    return {
      basket: next,
      message: supply ? `+${line.unitsPerScan} ${supply.name} (now ${lineQuantity(line)})` : `Scanned again (${line.scans} times)`,
    };
  }
  const base = { code: scanned.code, scans: 1, split: null, expiry: null, locationId: null, product: null };
  if (scanned.kind === 'product') {
    const line: Line = {
      ...base,
      kind: 'known',
      supplyId: scanned.supply.id,
      unitsPerScan: scanned.barcode.unitsPerScan,
      lookup: null,
      identified: true,
      expiryAnswered: !scanned.supply.expires,
    };
    return { basket: { ...basket, lines: [...basket.lines, line] }, message: `+${line.unitsPerScan} ${scanned.supply.unit} of ${scanned.supply.name}` };
  }
  const line: Line = {
    ...base,
    kind: scanned.kind === 'weighed' ? 'weighed' : 'new',
    supplyId: null,
    unitsPerScan: 1,
    lookup: scanned.kind === 'new_product' ? 'pending' : null,
    identified: false,
    expiryAnswered: false,
  };
  return {
    basket: { ...basket, lines: [...basket.lines, line] },
    message: scanned.kind === 'weighed' ? 'Shop-weighed item added' : 'New product added',
  };
}

/** Stores the Open Food Facts result on a new product's line. */
export function setLookup(basket: Basket, code: string, lookup: Lookup): Basket {
  return replaceLine(basket, code, (l) => ({ ...l, lookup }));
}

export function foundProduct(line: Line): FoundProduct | null {
  return line.lookup && line.lookup !== 'pending' && line.lookup.status === 'found' ? line.lookup.product : null;
}

export type Question = { code: string; kind: 'new_product' | 'weighed' | 'receipt' | 'expiry' };

/** The next question after "Done scanning", or null when every line is ready for the review. */
export function nextQuestion(basket: Basket, inv: Inventory): Question | null {
  for (const line of basket.lines) {
    if (!line.identified) {
      return { code: line.code, kind: line.kind === 'weighed' ? 'weighed' : line.kind === 'receipt' ? 'receipt' : 'new_product' };
    }
    const supply = supplyOf(basket, inv, line.supplyId);
    if (supply?.expires && !line.expiryAnswered) return { code: line.code, kind: 'expiry' };
  }
  return null;
}

export type SupplyChoice = { supplyId: string } | { newSupply: Omit<NewSupply, 'supplyId'> & { supplyId: string } };

function chooseSupply(basket: Basket, choice: SupplyChoice): { basket: Basket; supplyId: string } {
  if ('supplyId' in choice) return { basket, supplyId: choice.supplyId };
  const made = choice.newSupply;
  return { basket: { ...basket, newSupplies: { ...basket.newSupplies, [made.supplyId]: made } }, supplyId: made.supplyId };
}

/** Answers the new-product question: the name on the pack, which Supply it is, and units per scan. */
export function answerNewProduct(
  basket: Basket,
  inv: Inventory,
  code: string,
  answer: { choice: SupplyChoice; product: NewProduct; unitsPerScan: number },
): Basket {
  const { basket: withSupply, supplyId } = chooseSupply(basket, answer.choice);
  const expires = supplyOf(withSupply, inv, supplyId)?.expires ?? false;
  return replaceLine(withSupply, code, (l) => ({
    ...l,
    supplyId,
    product: answer.product,
    unitsPerScan: Math.max(1, Math.floor(answer.unitsPerScan)),
    identified: true,
    expiryAnswered: !expires,
  }));
}

/** Answers the shop-weighed question: which Supply it is. Each scan adds 1 unit. */
export function answerWeighed(basket: Basket, inv: Inventory, code: string, choice: SupplyChoice): Basket {
  const { basket: withSupply, supplyId } = chooseSupply(basket, choice);
  const expires = supplyOf(withSupply, inv, supplyId)?.expires ?? false;
  return replaceLine(withSupply, code, (l) => ({ ...l, supplyId, identified: true, expiryAnswered: !expires }));
}

/**
 * Answers the expiry question. `expiry` null is "No date on the pack". A Split gives `quantity` of
 * the line a second date; it must leave at least one with the first date.
 */
export function answerExpiry(
  basket: Basket,
  code: string,
  expiry: CalendarDate | null,
  split: { quantity: number; expiry: CalendarDate | null } | null = null,
): Basket {
  return replaceLine(basket, code, (l) => {
    const total = lineQuantity(l);
    const validSplit = split && split.quantity >= 1 && split.quantity < total ? split : null;
    return { ...l, expiry, split: validSplit, expiryAnswered: true };
  });
}

/**
 * "No dates for any of these": every line still waiting for its expiry question gets "No date on the
 * pack". A date can still be given to a line later, from the review.
 */
export function noDatesForAny(basket: Basket): Basket {
  return {
    ...basket,
    lines: basket.lines.map((l) => (l.identified && !l.expiryAnswered ? { ...l, expiry: null, split: null, expiryAnswered: true } : l)),
  };
}

/** How many lines still wait for their expiry question. */
export function expiryQuestionsLeft(basket: Basket, inv: Inventory): number {
  return basket.lines.filter((l) => l.identified && !l.expiryAnswered && supplyOf(basket, inv, l.supplyId)?.expires).length;
}

export function setLocation(basket: Basket, code: string, locationId: string): Basket {
  return replaceLine(basket, code, (l) => ({ ...l, locationId }));
}

/** "Put these in…": every line with no Location yet (no choice and no usual one) goes to this one. */
export function setLocationForUnplaced(basket: Basket, inv: Inventory, locationId: string): Basket {
  return { ...basket, lines: basket.lines.map((l) => (lineLocation(basket, inv, l) ? l : { ...l, locationId })) };
}

export function addLocation(basket: Basket, locationId: string, name: string): Basket {
  return { ...basket, newLocations: { ...basket.newLocations, [locationId]: name } };
}

/** Changes how many times a line was scanned (from the review). A Split is kept only while it still fits. */
export function setScans(basket: Basket, code: string, scans: number): Basket {
  return replaceLine(basket, code, (l) => {
    const next = { ...l, scans: Math.max(1, Math.floor(scans)) };
    if (next.split && next.split.quantity >= lineQuantity(next)) next.split = null;
    return next;
  });
}

export function removeLine(basket: Basket, code: string): Basket {
  return { ...basket, lines: basket.lines.filter((l) => l.code !== code) };
}

/** Where a line goes: the chosen Location, else the Supply's usual one; null when neither is set. */
export function lineLocation(basket: Basket, inv: Inventory, line: Line): string | null {
  return line.locationId ?? supplyOf(basket, inv, line.supplyId)?.usualLocationId ?? null;
}

/** Lines that can't be put away yet, and why. */
export interface LineProblem {
  code: string;
  problem: 'questions' | 'location';
}

export function problems(basket: Basket, inv: Inventory): LineProblem[] {
  return basket.lines.flatMap((line): LineProblem[] => {
    if (!line.identified || !line.expiryAnswered) return [{ code: line.code, problem: 'questions' }];
    if (!lineLocation(basket, inv, line)) return [{ code: line.code, problem: 'location' }];
    return [];
  });
}

/** Lines with nothing left to answer, which Put away can record now. */
export function readyLines(basket: Basket, inv: Inventory): Line[] {
  const waiting = new Set(problems(basket, inv).map((p) => p.code));
  return basket.lines.filter((l) => !waiting.has(l.code));
}

/**
 * Puts away the lines that are ready and keeps the rest in the Basket (e.g. a line still without a
 * Location), so a long Receipt can go away in parts. New Supplies and Locations are created with the
 * first lines that use them; lines left behind then find them in the inventory.
 */
export function putAwayReady(basket: Basket, inv: Inventory, newId: () => string): { actions: ActionBody[]; rest: Basket; count: number } {
  const ready = readyLines(basket, inv);
  if (!ready.length) return { actions: [], rest: basket, count: 0 };
  const readyCodes = new Set(ready.map((l) => l.code));
  const actions = putAway({ ...basket, lines: ready }, inv, newId);
  const created = new Set(
    actions.flatMap((a) => (a.type === 'supply.created' ? [a.payload.supplyId] : a.type === 'location.created' ? [a.payload.locationId] : [])),
  );
  const rest: Basket = {
    ...basket,
    lines: basket.lines.filter((l) => !readyCodes.has(l.code)),
    newSupplies: Object.fromEntries(Object.entries(basket.newSupplies).filter(([id]) => !created.has(id))),
    newLocations: Object.fromEntries(Object.entries(basket.newLocations).filter(([id]) => !created.has(id))),
  };
  return { actions, rest, count: ready.length };
}

/**
 * Put away: the Actions the basket records, in order. New Locations, then new Supplies (usually kept
 * where their first line goes), then new Barcodes, then one Batch per line, or two for a Split.
 */
export function putAway(basket: Basket, inv: Inventory, newId: () => string): ActionBody[] {
  if (problems(basket, inv).length) throw new Error('Some lines still need answers.');
  const actions: ActionBody[] = [];
  const usedLocations = new Set(basket.lines.map((l) => lineLocation(basket, inv, l)!));
  for (const [locationId, name] of Object.entries(basket.newLocations)) {
    if (usedLocations.has(locationId)) actions.push({ type: 'location.created', payload: { locationId, name } });
  }
  const created = new Set<string>();
  for (const line of basket.lines) {
    const made = basket.newSupplies[line.supplyId!];
    if (made && !created.has(made.supplyId)) {
      created.add(made.supplyId);
      actions.push({
        type: 'supply.created',
        payload: {
          supplyId: made.supplyId,
          name: made.name,
          unit: made.unit,
          categoryId: null,
          usualLocationId: lineLocation(basket, inv, line),
          minimum: null,
          restockTo: null,
          expires: made.expires,
          nearExpiryDays: null,
        },
      });
    }
  }
  for (const line of basket.lines) {
    if (line.kind !== 'new' || !line.product) continue;
    actions.push({
      type: 'barcode.attached',
      payload: {
        code: line.code,
        supplyId: line.supplyId!,
        brand: line.product.brand,
        productName: line.product.productName,
        packSize: line.product.packSize,
        photoId: null,
        unitsPerScan: line.unitsPerScan,
        source: line.product.fromOpenFoodFacts ? 'open_food_facts' : 'household',
      },
    });
  }
  for (const line of basket.lines) {
    const locationId = lineLocation(basket, inv, line)!;
    const total = lineQuantity(line);
    const splitQuantity = line.split?.quantity ?? 0;
    const batch = (quantity: number, expiry: CalendarDate | null): ActionBody => ({
      type: 'batch.added',
      payload: { batchId: newId(), supplyId: line.supplyId!, quantity, expiry, locationId },
    });
    actions.push(batch(total - splitQuantity, line.expiry));
    if (line.split) actions.push(batch(splitQuantity, line.split.expiry));
  }
  return actions;
}

/**
 * Fills an empty Basket from a read Receipt (spec §14). Goods matched to a Supply the phone knows are
 * ready (apart from their expiry); a suggested new Supply waits for the household to confirm it.
 * Everything else is kept as skipped, so it can be brought back.
 */
export function fillFromReceipt(lines: ReceiptLine[], inv: Inventory): Basket {
  const skipped: SkippedLine[] = [];
  const basketLines: Line[] = [];
  lines.forEach((r, i) => {
    if (r.kind !== 'goods') {
      skipped.push({ text: r.text, price: r.price, why: 'not_goods' });
      return;
    }
    const known = r.supplyId ? inv.supplies[r.supplyId] : undefined;
    const usable = known && !known.deletedAt ? known : undefined;
    basketLines.push(receiptLine(`receipt:${i}`, r, usable ? { id: usable.id, expires: usable.expires } : null));
  });
  return { ...emptyBasket(), lines: basketLines, receipt: { skipped } };
}

type ReadLine = Pick<ReceiptLine, 'text' | 'price' | 'quantity' | 'weighed' | 'newSupply'>;

function receiptLine(code: string, r: ReadLine, known: { id: string; expires: boolean } | null): Line {
  return {
    code,
    kind: 'receipt',
    scans: Math.max(1, Math.floor(r.quantity)),
    unitsPerScan: 1,
    supplyId: known?.id ?? null,
    lookup: null,
    product: null,
    identified: Boolean(known),
    expiryAnswered: known ? !known.expires : false,
    expiry: null,
    split: null,
    locationId: null,
    receipt: { text: r.text, price: r.price, weighed: r.weighed, suggested: known ? null : r.newSupply },
  };
}

/** Confirms or changes which Supply a Receipt line fills (from its question, or "change" on the review). */
export function answerReceiptLine(basket: Basket, inv: Inventory, code: string, choice: SupplyChoice): Basket {
  const { basket: withSupply, supplyId } = chooseSupply(basket, choice);
  const expires = supplyOf(withSupply, inv, supplyId)?.expires ?? false;
  const next = replaceLine(withSupply, code, (l) => {
    // A different Supply may change whether the expiry question applies.
    const same = l.supplyId === supplyId && l.expiryAnswered;
    return {
      ...l,
      supplyId,
      identified: true,
      expiryAnswered: same || !expires,
      expiry: same ? l.expiry : null,
      split: same ? l.split : null,
      receipt: l.receipt ? { ...l.receipt, suggested: null } : l.receipt,
    };
  });
  return dropUnusedNewSupplies(next);
}

/** New Supplies no line uses any more are forgotten, so Put away never creates them. */
function dropUnusedNewSupplies(basket: Basket): Basket {
  const used = new Set(basket.lines.map((l) => l.supplyId));
  const kept = Object.fromEntries(Object.entries(basket.newSupplies).filter(([id]) => used.has(id)));
  return Object.keys(kept).length === Object.keys(basket.newSupplies).length ? basket : { ...basket, newSupplies: kept };
}

/** "This is an Asset": the line leaves the Basket, with a note to add the Asset by hand. */
export function markAsAsset(basket: Basket, code: string): Basket {
  const line = basket.lines.find((l) => l.code === code);
  if (!line?.receipt) return basket;
  const skipped: SkippedLine = { text: line.receipt.text, price: line.receipt.price, why: 'asset' };
  return dropUnusedNewSupplies({
    ...basket,
    lines: basket.lines.filter((l) => l.code !== code),
    receipt: { skipped: [...(basket.receipt?.skipped ?? []), skipped] },
  });
}

/** Brings a skipped Receipt line back into the Basket, as goods whose Supply still needs choosing. */
export function bringBack(basket: Basket, index: number): Basket {
  const skipped = basket.receipt?.skipped[index];
  if (!skipped) return basket;
  const line = receiptLine(
    `receipt:back-${index}-${basket.lines.length}`,
    { text: skipped.text, price: skipped.price, quantity: 1, weighed: false, newSupply: null },
    null,
  );
  return {
    ...basket,
    lines: [...basket.lines, line],
    receipt: { skipped: basket.receipt!.skipped.filter((_, i) => i !== index) },
  };
}
