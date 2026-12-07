import { MAX_RECEIPT_PHOTOS } from '@inventory/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError, createApi } from '../../api/client';
import { type TakenReceiptPhoto, takeReceiptPhoto } from '../../photos/receiptPhotos';
import { fillFromReceipt } from '../../scan/basket';
import { useBasket } from '../../scan/BasketProvider';
import { KEYS } from '../../session/session';
import { useSession } from '../../session/SessionProvider';
import { phoneStore } from '../../session/store';
import { colors, ui } from '../../ui/styles';

const api = createApi();

/** What to say when a Receipt couldn't be read (spec §14). */
function problemText(e: unknown): string {
  if (!(e instanceof ApiError)) return 'Something went wrong reading the receipt.';
  switch (e.reason) {
    case 'unreachable':
      return 'Receipts are read at home. Keep the receipt and try when you’re back.';
    case 'reading_off':
      return 'Reading receipts isn’t set up on the home server.';
    default:
      return e.message;
  }
}

/**
 * Read a receipt (spec §14): up to 3 photos of one Receipt, from the camera or the gallery, read by
 * the home server into the Basket. Then the usual questions, review and Put away.
 */
export default function ReadReceipt() {
  const { inventory } = useSession();
  const { update } = useBasket();
  const insets = useSafeAreaInsets();
  const [photos, setPhotos] = useState<TakenReceiptPhoto[]>([]);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [noteSeen, setNoteSeen] = useState(true);

  useEffect(() => {
    void phoneStore.get(KEYS.receiptNoteSeen).then((seen) => setNoteSeen(Boolean(seen)));
  }, []);

  const add = async (source: 'camera' | 'library') => {
    try {
      const photo = await takeReceiptPhoto(source);
      if (photo) {
        setPhotos((p) => [...p, photo].slice(0, MAX_RECEIPT_PHOTOS));
        setProblem(null);
      }
    } catch (e) {
      Alert.alert('No photo', (e as Error).message);
    }
  };

  const read = async () => {
    setReading(true);
    setProblem(null);
    try {
      const [server, key] = await Promise.all([phoneStore.get(KEYS.server), phoneStore.get(KEYS.deviceKey)]);
      if (!server || !key) throw new ApiError('unknown_device', 'This phone is not connected to a home server.');
      if (!noteSeen) {
        await phoneStore.set(KEYS.receiptNoteSeen, '1');
        setNoteSeen(true);
      }
      const { lines } = await api.readReceipt(server, key, { photos: photos.map(({ mediaType, data }) => ({ mediaType, data })) });
      update(() => fillFromReceipt(lines, inventory));
      // The photos have done their job; nothing of them is kept.
      setPhotos([]);
      router.replace('/scan/questions');
    } catch (e) {
      setProblem(problemText(e));
    } finally {
      setReading(false);
    }
  };

  if (reading) {
    return (
      <View style={ui.centered}>
        <ActivityIndicator size="large" color={colors.accent} />
        <Text style={ui.body}>Reading your receipt…</Text>
        <Text style={ui.mute}>This usually takes 10–30 seconds.</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={[ui.screen, { paddingTop: 48 }]}>
        <Text style={ui.title}>Read a receipt</Text>
        <Text style={ui.body}>
          Photograph the whole receipt, flat and in good light. A long one can take up to {MAX_RECEIPT_PHOTOS} photos, top to bottom.
        </Text>
        {!noteSeen && (
          <View style={ui.note}>
            <Text style={ui.noteText}>The photo is sent to OpenAI to be read. Nothing about the receipt is kept.</Text>
          </View>
        )}
        {problem && (
          <View style={ui.error}>
            <Text style={ui.errorText}>{problem}</Text>
          </View>
        )}
        <View style={styles.photos}>
          {photos.map((p, i) => (
            <View key={i} style={styles.photo}>
              <Image source={{ uri: p.preview }} style={styles.image} resizeMode="cover" />
              <Pressable onPress={() => setPhotos((all) => all.filter((_, j) => j !== i))} style={styles.remove} accessibilityLabel="Remove photo">
                <Text style={{ color: '#fff', fontWeight: '700' }}>×</Text>
              </Pressable>
            </View>
          ))}
        </View>
        {photos.length < MAX_RECEIPT_PHOTOS && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable style={[ui.secondary, { flex: 1 }]} onPress={() => void add('camera')}>
              <Text style={ui.secondaryText}>{photos.length ? 'Take another' : 'Take a photo'}</Text>
            </Pressable>
            <Pressable style={[ui.secondary, { flex: 1 }]} onPress={() => void add('library')}>
              <Text style={ui.secondaryText}>From gallery</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
      <View style={{ padding: 16, paddingBottom: 16 + insets.bottom, gap: 8, borderTopWidth: 1, borderTopColor: colors.line }}>
        {problem ? (
          <>
            <Pressable
              style={ui.primary}
              onPress={() => {
                setPhotos([]);
                setProblem(null);
              }}
            >
              <Text style={ui.primaryText}>Retake</Text>
            </Pressable>
            {photos.length > 0 && (
              <Pressable style={ui.secondary} onPress={() => void read()}>
                <Text style={ui.secondaryText}>Try these photos again</Text>
              </Pressable>
            )}
          </>
        ) : (
          <Pressable style={[ui.primary, !photos.length && { opacity: 0.4 }]} disabled={!photos.length} onPress={() => void read()}>
            <Text style={ui.primaryText}>Read the receipt</Text>
          </Pressable>
        )}
        <Pressable onPress={() => router.back()} style={{ alignItems: 'center', padding: 6 }}>
          <Text style={ui.mute}>Scan items instead</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  photos: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  photo: { width: 100, height: 140, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.line },
  image: { width: '100%', height: '100%' },
  remove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
