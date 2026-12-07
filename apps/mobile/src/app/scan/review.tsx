import { type Action, ActionBody, formatDate, type Inventory } from '@inventory/shared';
import { randomUUID } from 'expo-crypto';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  addLocation,
  answerReceiptLine,
  type Basket,
  bringBack,
  type Line,
  lineLocation,
  lineQuantity,
  markAsAsset,
  problems,
  putAwayReady,
  removeLine,
  setLocation,
  setLocationForUnplaced,
  setScans,
  supplyOf,
  type SupplyChoice,
} from '../../scan/basket';
import { useBasket } from '../../scan/BasketProvider';
import { LocationPicker, Stepper, SupplyPicker } from '../../scan/pickers';
import { useSession } from '../../session/SessionProvider';
import { colors, shadow, ui } from '../../ui/styles';
import { useToast } from '../../ui/Toast';

/** How long the Undo toast shows; the sync waits for it, so Undo leaves nothing in history. */
const UNDO_MS = 6_000;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The Basket before Put away. Lines that still need a Location come first, with one picker to place
 * them all; ready lines are one compact row each, opened with a tap to change them. Put away records
 * the ready lines and keeps any still without a Location, so a long Receipt can go away in parts.
 */
export default function Review() {
  const { inventory, record, dropUnsent } = useSession();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { basket, update, clear } = useBasket();
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);

  if (!basket.lines.length && !basket.receipt) return <Redirect href="/scan" />;
  const unplaced = new Set(problems(basket, inventory).map((p) => p.code));
  const ready = basket.lines.length - unplaced.size;
  // Lines that need something first, then the rest in their order.
  const lines = [...basket.lines.filter((l) => unplaced.has(l.code)), ...basket.lines.filter((l) => !unplaced.has(l.code))];
  const skipped = basket.receipt?.skipped ?? [];
  const assets = skipped.filter((k) => k.why === 'asset');

  const leave = () =>
    Alert.alert('Leave the basket?', 'Nothing left in it is put away.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () => {
          clear();
          router.dismissTo('/');
        },
      },
    ]);

  const save = async () => {
    setSaving(true);
    try {
      // Check every Action first, so the ready lines are never half put away.
      const { actions, rest, count } = putAwayReady(basket, inventory, randomUUID);
      const checked = actions.map((a) => ActionBody.parse(a));
      const recorded: Action[] = [];
      for (const action of checked) recorded.push(await record(action, { syncDelayMs: UNDO_MS }));
      setOpen(null);
      if (rest.lines.length) update(() => rest);
      else {
        clear();
        router.dismissTo('/');
      }
      toast({
        text: `${plural(count, 'line')} put away.${rest.lines.length ? ` ${plural(rest.lines.length, 'line')} still need a Location.` : ''}`,
        actionLabel: 'Undo',
        ms: UNDO_MS,
        onAction: () => {
          // Still unsent: dropping them leaves nothing in history.
          void Promise.all([...recorded].reverse().map((a) => dropUnsent(a.id))).then((dropped) =>
            toast({ text: dropped.every(Boolean) ? 'Undone.' : 'Already synced: undo it from Recent activity.' }),
          );
        },
      });
    } catch (e) {
      Alert.alert('Couldn’t put it away', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView testID="put-away-list" contentContainerStyle={[ui.scroll, { paddingTop: 48, gap: 10 }]} keyboardShouldPersistTaps="handled">
        <Text style={ui.title}>Put away</Text>
        <Text style={ui.mute}>
          {plural(ready, 'line')} ready
          {unplaced.size ? ` · ${plural(unplaced.size, 'line')} need${unplaced.size === 1 ? 's' : ''} a Location` : ''}
          {basket.lines.length > 1 ? ' · tap a line to change it' : ''}
        </Text>

        {unplaced.size > 0 && (
          <View style={[styles.card, styles.attention]}>
            <Text style={[ui.body, { fontWeight: '700' }]}>Where do {unplaced.size === 1 ? 'this' : `these ${unplaced.size}`} go?</Text>
            <Text style={ui.mute}>Put {unplaced.size === 1 ? 'it' : 'them all'} in one place now, or choose per line below.</Text>
            <LocationPicker
              inventory={inventory}
              basket={basket}
              value={null}
              usualId={null}
              onPick={(id) => update((b) => setLocationForUnplaced(b, inventory, id))}
              onNew={(id, name) => update((b) => setLocationForUnplaced(addLocation(b, id, name), inventory, id))}
            />
          </View>
        )}

        {lines.map((line) => (
          <LineCard
            key={line.code}
            line={line}
            basket={basket}
            inventory={inventory}
            needsLocation={unplaced.has(line.code)}
            open={open === line.code}
            onToggle={() => setOpen(open === line.code ? null : line.code)}
            update={update}
          />
        ))}

        {basket.receipt && (
          <View style={{ gap: 8, marginTop: 4 }}>
            {assets.length > 0 && (
              <View style={ui.note}>
                <Text style={ui.noteText}>Add Assets by hand on the Assets tab: {assets.map((k) => k.text).join(', ')}.</Text>
              </View>
            )}
            {skipped.length > 0 && (
              <Pressable onPress={() => setShowSkipped(!showSkipped)} style={{ paddingVertical: 4 }}>
                <Text style={{ color: colors.accent, fontWeight: '600' }}>
                  {showSkipped ? '▾' : '▸'} {plural(skipped.length, 'line')} skipped (bags, discounts, totals…)
                </Text>
              </Pressable>
            )}
            {showSkipped &&
              skipped.map((k, i) => (
                <View key={`${k.text}-${i}`} style={styles.skipped}>
                  <Text style={[ui.mute, { flex: 1 }]}>
                    {k.text}
                    {k.price ? ` · RM ${k.price}` : ''}
                  </Text>
                  <Pressable
                    hitSlop={8}
                    onPress={() => {
                      update((b) => bringBack(b, i));
                      router.replace('/scan/questions');
                    }}
                  >
                    <Text style={{ color: colors.accent }}>Bring back</Text>
                  </Pressable>
                </View>
              ))}
          </View>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: 16 + insets.bottom }]}>
        {unplaced.size > 0 && ready > 0 && (
          <Text style={ui.mute}>{unplaced.size === 1 ? 'The line' : `The ${unplaced.size} lines`} without a Location stay here until you choose one.</Text>
        )}
        <Pressable
          style={[ui.primary, (saving || ready === 0) && { opacity: 0.4 }]}
          disabled={saving || ready === 0}
          onPress={() => void save()}
          accessibilityLabel="Put away"
        >
          <Text style={ui.primaryText}>
            {saving ? 'Putting away…' : ready === 0 ? 'Choose a Location first' : `Put away ${plural(ready, 'line')}`}
          </Text>
        </Pressable>
        {basket.receipt ? (
          <Pressable onPress={leave} style={{ alignItems: 'center', padding: 6 }}>
            <Text style={ui.mute}>Cancel</Text>
          </Pressable>
        ) : (
          <Pressable onPress={() => router.navigate('/scan')} style={{ alignItems: 'center', padding: 6 }}>
            <Text style={ui.mute}>Scan more</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

/** One line: a compact summary; tapped open, its Location, Supply and removal. */
function LineCard({
  line,
  basket,
  inventory,
  needsLocation,
  open,
  onToggle,
  update,
}: {
  line: Line;
  basket: Basket;
  inventory: Inventory;
  needsLocation: boolean;
  open: boolean;
  onToggle(): void;
  update(change: (b: Basket) => Basket): void;
}) {
  const [changing, setChanging] = useState(false);
  const supply = supplyOf(basket, inventory, line.supplyId);
  const where = lineLocation(basket, inventory, line);
  const whereName = where ? (inventory.locations[where]?.name ?? basket.newLocations[where]) : null;
  const total = lineQuantity(line);
  const expiry = supply?.expires
    ? line.split
      ? `${total - line.split.quantity} exp ${formatDate(line.expiry)}, ${line.split.quantity} exp ${formatDate(line.split.expiry)}`
      : line.expiry
        ? `exp ${formatDate(line.expiry)}`
        : 'no date'
    : 'doesn’t expire';

  return (
    <View style={[styles.card, needsLocation && styles.attention]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable onPress={onToggle} style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`${supply?.name}, change`}>
          <Text style={[ui.body, { fontWeight: '700' }]} numberOfLines={1}>
            {supply?.name}
          </Text>
          {line.receipt && (
            <Text style={[ui.mute, { fontSize: 12 }]} numberOfLines={1}>
              {line.receipt.text}
              {line.receipt.price ? ` · RM ${line.receipt.price}` : ''}
            </Text>
          )}
        </Pressable>
        <Stepper
          value={line.scans}
          unit={line.unitsPerScan > 1 ? `× ${line.unitsPerScan}` : supply?.unit}
          onChange={(n) => update((b) => setScans(b, line.code, n))}
        />
      </View>
      <Pressable onPress={onToggle}>
        <Text style={{ color: needsLocation ? colors.bad : colors.mute, fontSize: 13 }}>
          {needsLocation ? 'Choose a Location' : `${whereName}${line.locationId ? '' : ' (usual)'}`} · {expiry}
          {line.unitsPerScan > 1 ? ` · ${total} ${supply?.unit}` : ''}
          {line.receipt?.weighed ? '' : open ? '  ▴' : '  ▾'}
        </Text>
        {line.receipt?.weighed && <Text style={{ color: colors.warn, fontWeight: '600', fontSize: 13 }}>Sold by weight: check how many {open ? '▴' : '▾'}</Text>}
      </Pressable>

      {open && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Text style={ui.label}>Goes in</Text>
          <LocationPicker
            inventory={inventory}
            basket={basket}
            value={where}
            usualId={supply?.usualLocationId ?? null}
            onPick={(id) => update((b) => setLocation(b, line.code, id))}
            onNew={(id, name) => update((b) => setLocation(addLocation(b, id, name), line.code, id))}
          />
          {line.receipt &&
            (changing ? (
              <ChangeSupply
                onPick={(choice) => {
                  update((b) => answerReceiptLine(b, inventory, line.code, choice));
                  setChanging(false);
                  // A Supply that expires asks its expiry question first.
                  router.replace('/scan/questions');
                }}
              />
            ) : (
              <Pressable onPress={() => setChanging(true)}>
                <Text style={{ color: colors.accent }}>Not {supply?.name}? Change the Supply</Text>
              </Pressable>
            ))}
          <View style={{ flexDirection: 'row', gap: 20 }}>
            <Pressable hitSlop={8} onPress={() => update((b) => removeLine(b, line.code))}>
              <Text style={{ color: colors.bad }}>Remove</Text>
            </Pressable>
            {line.receipt && (
              <Pressable hitSlop={8} onPress={() => update((b) => markAsAsset(b, line.code))}>
                <Text style={{ color: colors.accent }}>It’s an Asset</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

/** Picks another Supply for a Receipt line. */
function ChangeSupply({ onPick }: { onPick(choice: SupplyChoice): void }) {
  const { inventory } = useSession();
  const { basket } = useBasket();
  const [choice, setChoice] = useState<SupplyChoice | null>(null);
  return (
    <View style={{ gap: 8 }}>
      <SupplyPicker inventory={inventory} basket={basket} suggestion="" value={choice} onChange={setChoice} />
      <Pressable style={[ui.primary, !choice && { opacity: 0.4 }]} disabled={!choice} onPress={() => choice && onPick(choice)}>
        <Text style={ui.primaryText}>Use this Supply</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 10, gap: 4, ...shadow },
  attention: { borderColor: colors.bad, borderWidth: 1.5 },
  skipped: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  footer: { padding: 16, gap: 8, borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: '#fff' },
});
