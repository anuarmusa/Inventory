import { File } from 'expo-file-system';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import type { ReceiptPhoto } from '@inventory/shared';
import { resizeFor } from './photos';

/**
 * A photo of a Receipt (spec §14): resized to 1600 px like every photo, but kept only in memory and
 * sent inside the read request. It is never queued for upload or kept in the photos folder.
 */
export interface TakenReceiptPhoto extends ReceiptPhoto {
  /** For showing the photo on the screen. */
  preview: string;
}

/** Takes or picks a photo of a Receipt. Null when the person cancelled. */
export async function takeReceiptPhoto(source: 'camera' | 'library'): Promise<TakenReceiptPhoto | null> {
  const permission =
    source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) throw new Error(source === 'camera' ? 'The camera is needed to photograph the receipt.' : 'Photos access is needed to pick one.');
  const picked =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
  if (picked.canceled || !picked.assets[0]) return null;
  const { uri, width, height } = picked.assets[0];
  const resize = resizeFor(width, height);
  const result = await manipulateAsync(uri, resize ? [{ resize }] : [], { compress: 0.8, format: SaveFormat.JPEG, base64: true });
  // The resized copy was only needed for its bytes.
  try {
    new File(result.uri).delete();
  } catch {
    // It sits in the cache folder, which the system clears anyway.
  }
  if (!result.base64) throw new Error('Couldn’t read the photo.');
  return { mediaType: 'image/jpeg', data: result.base64, preview: `data:image/jpeg;base64,${result.base64}` };
}
