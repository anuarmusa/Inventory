import { inventoryFrom, type ReceiptLine, type SupplyRow } from '@inventory/shared';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { createContext, type ReactNode, useState } from 'react';
import { router as mockRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { answerReceiptLine, type Basket, fillFromReceipt, noDatesForAny } from './basket';
import Review from '../app/scan/review';

// ── The screen's surroundings, as small fakes ─────────────────────────────
let mockIds = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `cccccccc-cccc-4ccc-8ccc-${String(++mockIds).padStart(12, '0')}` }));
jest.mock('expo-router', () => ({ router: { dismissTo: jest.fn(), replace: jest.fn(), navigate: jest.fn() }, Redirect: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const mockToast = jest.fn();
jest.mock('../ui/Toast', () => ({ useToast: () => (t: unknown) => mockToast(t) }));

const PANTRY = '22222222-2222-4222-8222-222222222222';
const FRIDGE = '24242424-2424-4424-8424-242424242424';
const supplyRow = (i: number): SupplyRow => ({
  id: `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`,
  name: `Supply ${String(i).padStart(2, '0')}`,
  unit: 'packs',
  expires: false,
  usualLocationId: PANTRY,
  categoryId: null,
  minimum: null,
  restockTo: null,
  nearExpiryDays: null,
  createdAt: '',
  updatedAt: '',
  deletedAt: null,
});
const supplies = Array.from({ length: 18 }, (_, i) => supplyRow(i + 1));
const mockInventory = inventoryFrom({
  locations: [
    { id: PANTRY, name: 'Pantry', createdAt: '', deletedAt: null },
    { id: FRIDGE, name: 'Fridge', createdAt: '', deletedAt: null },
  ],
  supplies,
  barcodes: [],
  labels: [],
});

let mockActions = 0;
const mockRecord = jest.fn(async (body: { type: string }) => ({ ...body, id: `action-${++mockActions}` }));
jest.mock('../session/SessionProvider', () => ({
  useSession: () => ({ inventory: mockInventory, record: mockRecord, dropUnsent: jest.fn(async () => true) }),
}));

// The Basket lives in a test provider, so the screen's changes show on the next render.
const mockBasketContext = createContext<{ basket: Basket; update(c: (b: Basket) => Basket): void; clear(): void } | null>(null);
jest.mock('./BasketProvider', () => ({ useBasket: () => require('react').useContext(mockBasketContext) }));
function WithBasket({ initial, children }: { initial: Basket; children: ReactNode }) {
  const [basket, setBasket] = useState(initial);
  return (
    <mockBasketContext.Provider value={{ basket, update: (c) => setBasket(c), clear: () => setBasket({ lines: [], newSupplies: {}, newLocations: {} }) }}>
      {children}
    </mockBasketContext.Provider>
  );
}

/** A long Receipt: 18 lines matched to Supplies with a usual Location, 2 new Supplies without one. */
function longReceiptBasket(): Basket {
  const read: ReceiptLine[] = [
    ...supplies.map((s, i): ReceiptLine => ({ text: `ITEM ${i + 1}`, price: '1.00', kind: 'goods', supplyId: s.id, newSupply: null, quantity: 1, weighed: false })),
    { text: 'MASTERFOODS CAJUN 35G', price: '14.00', kind: 'goods', supplyId: null, newSupply: { name: 'Cajun seasoning', unit: 'packs', expires: true }, quantity: 1, weighed: false },
    { text: 'MELON BLACK BEAUTY KG', price: '8.54', kind: 'goods', supplyId: null, newSupply: { name: 'Watermelon', unit: 'pieces', expires: true }, quantity: 1, weighed: true },
    { text: 'PLASTIC BAG', price: '0.20', kind: 'not_goods', supplyId: null, newSupply: null, quantity: 1, weighed: false },
  ];
  let b = fillFromReceipt(read, mockInventory);
  b = answerReceiptLine(b, mockInventory, 'receipt:18', { newSupply: { supplyId: 'dddddddd-dddd-4ddd-8ddd-000000000001', name: 'Cajun seasoning', unit: 'packs', expires: true } });
  b = answerReceiptLine(b, mockInventory, 'receipt:19', { newSupply: { supplyId: 'dddddddd-dddd-4ddd-8ddd-000000000002', name: 'Watermelon', unit: 'pieces', expires: true } });
  return noDatesForAny(b);
}

const showReview = () =>
  render(
    <WithBasket initial={longReceiptBasket()}>
      <Review />
    </WithBasket>,
  );

// Whole screens render and await many presses: on a slow CI runner one test can take several seconds.
jest.setTimeout(30_000);

beforeEach(() => {
  jest.clearAllMocks();
  mockRecord.mockClear();
});

describe('the Put away screen, with a long Receipt', () => {
  it('scrolls: its content isn’t pinned to the screen’s height', async () => {
    await showReview();
    const content = StyleSheet.flatten(screen.getByTestId('put-away-list').props.contentContainerStyle);
    expect(content.flex).toBeUndefined();
    expect(content.flexGrow).toBe(1);
  });

  it('says what is ready, and lists the lines that need a Location first', async () => {
    await showReview();
    expect(screen.getByText(/18 lines ready · 2 lines need a Location/)).toBeTruthy();
    expect(screen.getByText('Where do these 2 go?')).toBeTruthy();
    const names = screen.getAllByText(/^(Supply \d+|Cajun seasoning|Watermelon)$/).map((t) => t.props.children);
    expect(names.slice(0, 2)).toEqual(['Cajun seasoning', 'Watermelon']);
    expect(names).toHaveLength(20);
    expect(screen.getByText('Sold by weight: check how many ▾')).toBeTruthy();
  });

  it('places every line without a Location with one tap', async () => {
    await showReview();
    await fireEvent.press(screen.getAllByText('Fridge')[0]!);
    expect(screen.queryByText(/need a Location/)).toBeNull();
    expect(screen.getByText('Put away 20 lines')).toBeTruthy();
  });

  it('puts away the ready lines and keeps the ones still without a Location on screen', async () => {
    await showReview();
    await fireEvent.press(screen.getByText('Put away 18 lines'));
    await screen.findByText(/0 lines ready · 2 lines need a Location/);
    // One Batch per ready line, nothing for the two still waiting.
    expect(mockRecord.mock.calls.map(([a]) => a.type)).toEqual(Array(18).fill('batch.added'));
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ text: '18 lines put away. 2 lines still need a Location.' }));
    expect(screen.getByText('Choose a Location first')).toBeTruthy();
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();

    // Then the last two: placed and put away, and the Basket is done.
    await fireEvent.press(screen.getAllByText('Pantry')[0]!);
    await fireEvent.press(screen.getByText('Put away 2 lines'));
    await screen.findByText(/Put away|Putting away/).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 0));
    const types = mockRecord.mock.calls.slice(18).map(([a]) => a.type);
    expect(types).toEqual(['supply.created', 'supply.created', 'batch.added', 'batch.added']);
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/');
  });

  it('opens a line with a tap, to change its Location or remove it', async () => {
    await showReview();
    expect(screen.queryByText('Goes in')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Supply 01, change'));
    expect(screen.getByText('Goes in')).toBeTruthy();
    await fireEvent.press(screen.getByText('Remove'));
    expect(screen.queryByText('Supply 01')).toBeNull();
    expect(screen.getByText(/17 lines ready/)).toBeTruthy();
  });

  it('keeps the skipped lines out of the way until asked for', async () => {
    await showReview();
    expect(screen.queryByText(/PLASTIC BAG/)).toBeNull();
    await fireEvent.press(screen.getByText(/1 line skipped/));
    expect(screen.getByText(/PLASTIC BAG/)).toBeTruthy();
  });
});
