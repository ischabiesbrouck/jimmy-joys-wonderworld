/**
 * Points of interest that city builders record and pedestrians visit.
 * `facing` is the yaw a visitor should face while there (0 = +Z).
 */
export type PoiKind =
  | 'bench' // sit down
  | 'busstop' // wait for the bus
  | 'door' // a home: go inside (or come out)
  | 'shop' // window-shopping at a storefront
  | 'lobby' // office/tower entrance (morning commute)
  | 'fountain' // look, chat, take a photo
  | 'park' // stroll, jog, chat
  | 'look'; // any sight worth pausing at (zoo pens, museum steps, harbor edge)

export interface Poi {
  kind: PoiKind;
  x: number;
  y: number;
  z: number;
  facing: number;
}

export type PoiSink = (poi: Poi) => void;
