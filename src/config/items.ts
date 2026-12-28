import type { StringKey } from '../core/I18n';
import type { ShopKind } from '../interiors/rooms/RoomTypes';

export type ItemId = 'apple' | 'water' | 'icecream' | 'bread' | 'cookie' | 'ball' | 'balloon' | 'teddy' | 'book' | 'flower' | 'bone';
export type ItemUse = 'eat' | 'drink' | 'throw' | 'give';

export interface ItemDef {
  id: ItemId;
  name: StringKey;
  emoji: string;
  /** What you can do with it besides holding it. */
  uses: ItemUse[];
  /** Stamina restored when eaten / drunk (0..1). */
  energy?: number;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  apple: { id: 'apple', name: 'itemApple', emoji: '🍎', uses: ['eat', 'give'], energy: 0.5 },
  water: { id: 'water', name: 'itemWater', emoji: '💧', uses: ['drink'], energy: 0.7 },
  icecream: { id: 'icecream', name: 'itemIceCream', emoji: '🍦', uses: ['eat', 'give'], energy: 0.6 },
  bread: { id: 'bread', name: 'itemBread', emoji: '🥖', uses: ['eat', 'give'], energy: 0.6 },
  cookie: { id: 'cookie', name: 'itemCookie', emoji: '🍪', uses: ['eat', 'give'], energy: 0.35 },
  ball: { id: 'ball', name: 'itemBall', emoji: '⚽', uses: ['throw'] },
  balloon: { id: 'balloon', name: 'itemBalloon', emoji: '🎈', uses: ['give'] },
  teddy: { id: 'teddy', name: 'itemTeddy', emoji: '🧸', uses: ['give'] },
  book: { id: 'book', name: 'itemBook', emoji: '📖', uses: ['give'] },
  flower: { id: 'flower', name: 'itemFlower', emoji: '🌷', uses: ['give'] },
  bone: { id: 'bone', name: 'itemBone', emoji: '🦴', uses: ['give'] },
};

/** Rooms where you get a present on the way in: every shop, and the mall. */
export type GiftRoom = ShopKind | 'mall';

/** What each shopkeeper hands a young visitor (one gift per shop visit). */
export const SHOP_GIFTS: Record<GiftRoom, ItemId[]> = {
  mall: ['balloon', 'icecream', 'teddy', 'cookie'],
  toyshop: ['ball', 'teddy', 'balloon'],
  bakery: ['bread', 'cookie'],
  icecream: ['icecream'],
  bookshop: ['book'],
  grocery: ['apple', 'water'],
  petshop: ['bone'],
  flowers: ['flower'],
  sports: ['ball', 'water'],
};

/** A new explorer starts with a snack and a drink. */
export const STARTER_ITEMS: ReadonlyArray<[ItemId, number]> = [['apple', 1], ['water', 1]];
