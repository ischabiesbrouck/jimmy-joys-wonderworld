import type { StringKey } from '../core/I18n';

/** Cars the dealer sells (all drive like a car; they differ in speed, size and grip off the road). */
export type CarModelId = 'sedan' | 'hatchback' | 'sports' | 'jeep' | 'van';

export interface CarModelDef {
  id: CarModelId;
  name: StringKey;
  emoji: string;
  /** Spec tweaks on top of the standard car. */
  maxSpeed: number;
  accel: number;
  turnRate: number;
  half: { x: number; y: number; z: number };
  cameraDistance: number;
  offroad: number;
  /** What it costs (coins). */
  price: number;
}

export const CAR_MODELS: readonly CarModelDef[] = [
  { id: 'sedan', name: 'carSedan', emoji: '🚗', maxSpeed: 22, accel: 7, turnRate: 1.5, half: { x: 0.92, y: 0.62, z: 2.15 }, cameraDistance: 4, offroad: 0.55, price: 50 },
  { id: 'hatchback', name: 'carHatchback', emoji: '🚙', maxSpeed: 21, accel: 8, turnRate: 1.7, half: { x: 0.92, y: 0.62, z: 2.0 }, cameraDistance: 4, offroad: 0.55, price: 40 },
  { id: 'sports', name: 'carSports', emoji: '🏎️', maxSpeed: 32, accel: 12, turnRate: 1.8, half: { x: 0.95, y: 0.5, z: 2.25 }, cameraDistance: 4.2, offroad: 0.45, price: 120 },
  { id: 'jeep', name: 'carJeep', emoji: '🛻', maxSpeed: 20, accel: 7, turnRate: 1.5, half: { x: 1.0, y: 0.8, z: 2.15 }, cameraDistance: 4.6, offroad: 0.95, price: 80 },
  { id: 'van', name: 'carVan', emoji: '🚐', maxSpeed: 18, accel: 6, turnRate: 1.3, half: { x: 1.0, y: 1.1, z: 2.45 }, cameraDistance: 5.5, offroad: 0.6, price: 60 },
];

/** Paint colors on offer (with a swatch for the phone). */
export const DEALER_COLORS: readonly number[] = [0xd8322a, 0xf07830, 0xf2c230, 0x2f8f5b, 0x2ab0b0, 0x2f6fd6, 0x7b4f9d, 0xff7eb6, 0xf4f4f0, 0x30343a];

/** Seconds from "order" to the car floating down at your side. */
export const DELIVERY_TIME = 8;
