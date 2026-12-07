import { inventoryFrom, MAX_RECEIPT_PHOTOS } from '@inventory/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router as mockRouter } from 'expo-router';
import { ApiError } from '../api/client';
import ReadReceipt from '../app/scan/receipt';

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), back: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../photos/receiptPhotos', () => ({
  takeReceiptPhoto: jest.fn(async () => ({ mediaType: 'image/jpeg', data: 'AAAA', preview: 'data:image/jpeg;base64,AAAA' })),
}));
const mockStore: Record<string, string> = {};
jest.mock('../session/store', () => ({
  phoneStore: {
    get: async (k: string) => mockStore[k] ?? null,
    set: async (k: string, v: string) => {
      mockStore[k] = v;
    },
  },
}));
const mockRead = jest.fn();
jest.mock('../api/client', () => {
  const actual = jest.requireActual('../api/client');
  return { ...actual, createApi: () => ({ readReceipt: (...a: unknown[]) => mockRead(...a) }) };
});
const mockInventory = inventoryFrom({ locations: [], supplies: [], barcodes: [], labels: [] });
jest.mock('../session/SessionProvider', () => ({ useSession: () => ({ inventory: mockInventory }) }));
const mockUpdate = jest.fn();
jest.mock('./BasketProvider', () => ({ useBasket: () => ({ update: mockUpdate }) }));

// Whole screens render and await many presses: on a slow CI runner one test can take several seconds.
jest.setTimeout(30_000);

beforeEach(() => {
  jest.clearAllMocks();
  for (const k of Object.keys(mockStore)) delete mockStore[k];
  Object.assign(mockStore, { server: 'http://192.168.1.10', device_key: 'key-1' });
});

describe('Read a receipt', () => {
  it(`takes up to ${MAX_RECEIPT_PHOTOS} photos, then reads them all as one receipt`, async () => {
    await render(<ReadReceipt />);
    await fireEvent.press(screen.getByText('Take a photo'));
    for (let i = 1; i < MAX_RECEIPT_PHOTOS; i++) await fireEvent.press(screen.getByText(i % 2 ? 'From gallery' : 'Take another'));
    expect(screen.getAllByLabelText('Remove photo')).toHaveLength(5);
    expect(screen.queryByText('Take another')).toBeNull();
    expect(screen.queryByText('From gallery')).toBeNull();

    mockRead.mockResolvedValue({ lines: [] });
    await fireEvent.press(screen.getByText('Read the receipt'));
    expect(mockRead).toHaveBeenCalledWith('http://192.168.1.10', 'key-1', { photos: Array(5).fill({ mediaType: 'image/jpeg', data: 'AAAA' }) });
    expect(mockUpdate).toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith('/scan/questions');
  });

  it('shows the OpenAI note until the first reading', async () => {
    await render(<ReadReceipt />);
    expect(await screen.findByText(/sent to OpenAI/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Take a photo'));
    mockRead.mockResolvedValue({ lines: [] });
    await fireEvent.press(screen.getByText('Read the receipt'));
    expect(mockStore.receipt_note_seen).toBe('1');
  });

  it('says receipts are read at home when the server can’t be reached, and offers Retake', async () => {
    await render(<ReadReceipt />);
    await fireEvent.press(screen.getByText('Take a photo'));
    mockRead.mockRejectedValue(new ApiError('unreachable', 'no'));
    await fireEvent.press(screen.getByText('Read the receipt'));
    expect(await screen.findByText(/Receipts are read at home/)).toBeTruthy();
    await fireEvent.press(screen.getByText('Retake'));
    expect(screen.queryByLabelText('Remove photo')).toBeNull();
    expect(screen.getByText('Scan items instead')).toBeTruthy();
  });

  it('explains an unreadable receipt in the server’s words', async () => {
    await render(<ReadReceipt />);
    await fireEvent.press(screen.getByText('Take a photo'));
    mockRead.mockRejectedValue(new ApiError('unreadable', 'Couldn’t read this receipt. Try a sharper photo.'));
    await fireEvent.press(screen.getByText('Read the receipt'));
    expect(await screen.findByText('Couldn’t read this receipt. Try a sharper photo.')).toBeTruthy();
    expect(screen.getByText('Try these photos again')).toBeTruthy();
  });
});
