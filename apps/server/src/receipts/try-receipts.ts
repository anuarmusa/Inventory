// Reads real (or mock) receipt photos with the configured OpenAI model and prints what was read,
// to tune the instructions and compare models (spec §14). Costs money: it calls the OpenAI API.
//
//   pnpm --filter @inventory/server receipts:try [folder] [--price-in <$ per 1M>] [--price-out <$ per 1M>]
//
// The folder defaults to test-receipts/ (git-ignored). Photos named like giant-1.jpg, giant-2.jpg are
// read together as one receipt. Supplies come from the dev database when it's reachable, so matching
// can be tried against them; otherwise every line is a new Supply. Prices are the model's $ per
// million tokens from platform.openai.com/pricing; without them only token counts are shown.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { asc, isNull } from 'drizzle-orm';
import type { ReceiptPhoto } from '@inventory/shared';
import { createDb } from '../db/client.ts';
import { supplies } from '../db/schema.ts';
import { loadDevEnv } from '../env.ts';
import { readerFromEnv } from './config.ts';
import type { KnownSupply } from './reader.ts';

loadDevEnv();
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'price-in': { type: 'string' }, 'price-out': { type: 'string' } },
});
const priceIn = Number(values['price-in'] ?? NaN);
const priceOut = Number(values['price-out'] ?? NaN);

const { reader, message } = readerFromEnv(process.env);
if (!reader) {
  console.error(message);
  process.exit(1);
}

const folder = resolve(import.meta.dirname, '../../../..', positionals[0] ?? 'test-receipts');
const MEDIA: Record<string, ReceiptPhoto['mediaType']> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };

/** Photos grouped into receipts: "giant-1.jpg" and "giant-2.jpg" are one receipt, "giant". */
function receiptsIn(dir: string): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  const walk = (d: string) => {
    for (const name of readdirSync(d).sort()) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (MEDIA[extname(name).toLowerCase()]) {
        const key = join(d, basename(name, extname(name)).replace(/-\d+$/, ''));
        groups.set(key, [...(groups.get(key) ?? []), path]);
      }
    }
  };
  walk(dir);
  return groups;
}

async function householdSupplies(): Promise<KnownSupply[]> {
  if (!process.env.DATABASE_URL) return [];
  try {
    const { db, pool } = createDb(process.env.DATABASE_URL);
    const rows = await db.select({ id: supplies.id, name: supplies.name, unit: supplies.unit }).from(supplies).where(isNull(supplies.deletedAt)).orderBy(asc(supplies.name));
    await pool.end();
    return rows;
  } catch {
    return [];
  }
}

const receipts = receiptsIn(folder);
if (receipts.size === 0) {
  console.error(`No .jpg or .png photos in ${folder}`);
  process.exit(1);
}
const known = await householdSupplies();
const nameOf = new Map(known.map((s) => [s.id, `${s.name} (${s.unit})`]));
console.log(`Model ${reader.model}; ${known.length} Supplies from the dev database; ${receipts.size} receipt(s) in ${folder}\n`);

let totalIn = 0;
let totalOut = 0;
for (const [receipt, paths] of receipts) {
  const photos = paths.map((p) => ({ mediaType: MEDIA[extname(p).toLowerCase()]!, data: readFileSync(p).toString('base64') }));
  const started = Date.now();
  console.log(`── ${basename(receipt)} (${paths.length} photo${paths.length > 1 ? 's' : ''})`);
  try {
    const result = await reader.read(photos, known);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    totalIn += result.usage?.inputTokens ?? 0;
    totalOut += result.usage?.outputTokens ?? 0;
    if (!result.readable) console.log('   unreadable');
    else {
      for (const l of result.lines) {
        const what =
          l.kind === 'not_goods'
            ? 'skipped'
            : l.supplyId
              ? `= ${nameOf.get(l.supplyId)}`
              : `+ NEW ${l.newSupply?.name} (${l.newSupply?.unit}${l.newSupply?.expires ? '' : ', doesn’t expire'})`;
        const qty = l.kind === 'goods' ? `${l.quantity}${l.weighed ? ' (weighed, check)' : ''}` : '';
        console.log(`   ${l.text.padEnd(28).slice(0, 28)} ${(l.price ?? '').padStart(7)}  ${qty.padEnd(18)} ${what}`);
      }
    }
    console.log(`   ${seconds}s, ${result.usage?.inputTokens ?? '?'} tokens in, ${result.usage?.outputTokens ?? '?'} out\n`);
  } catch (err) {
    console.log(`   FAILED: ${err instanceof Error ? err.message : err}\n`);
  }
}

const cost = Number.isFinite(priceIn) && Number.isFinite(priceOut) ? (totalIn * priceIn + totalOut * priceOut) / 1e6 : null;
console.log(`Total: ${totalIn} tokens in, ${totalOut} out${cost === null ? ' (pass --price-in and --price-out for the cost)' : `, about US$${cost.toFixed(4)} (US$${(cost / receipts.size).toFixed(4)} per receipt)`}`);
process.exit(0);
