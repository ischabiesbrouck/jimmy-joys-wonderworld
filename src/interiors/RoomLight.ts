import * as THREE from 'three';
import type { InteriorKit } from './InteriorKit';
import { ROOM_SUN } from './InteriorKit';
import { ChurchLight, type Quality } from './rooms/ChurchLight';
import type { RoomKind } from './rooms/RoomTypes';

/** Big public halls with polished floors: these mirror the room (high and ultra only). */
const GLOSSY: ReadonlySet<RoomKind> = new Set(['museum', 'mall', 'terminal', 'station', 'tower', 'hospital', 'police']);

/**
 * The churches' light, for every room: less flat studio reflection (so the
 * lamps, the sun and the window light shape the room), sunbeams with dust
 * through the windows on the sunny wall (medium and up, by day), and a
 * softly mirroring floor in the big halls (high and ultra). Returns the
 * per-frame update and the clean-up, or null when there is nothing to animate.
 */
export function roomDaylight(kit: InteriorKit, room: RoomKind, quality: Quality, camera: THREE.PerspectiveCamera | undefined, viewportHeight: number): { update(dt: number): void; dispose(): void } | null {
  // The churches set all of this up themselves.
  if (room === 'church') return null;
  // With windows the daylight comes from the sun and the sky through them; the studio reflection is only a hint.
  // (The studio map is very bright: at 0.22 it already matched the sun on the floor, so the patches vanished.)
  kit.setEnvIntensity(kit.shellInfo?.windows ? 0.07 : 0.34, kit.shellInfo?.windows ? 0.5 : 0.8);
  if (quality === 'low' || !kit.shellInfo) return null;
  const fx = new ChurchLight(kit, quality, camera, viewportHeight, ROOM_SUN);
  const day = fx.day;
  // Sunbeams: through the windows the sun shines in by (the +X wall, where the light travels inward).
  if (day > 0.15) {
    const max = quality === 'medium' ? 3 : 6;
    let n = 0;
    for (const w of kit.windows) {
      if (w.side < 0 || n >= max) continue;
      fx.shaft(new THREE.Vector3(w.x, w.y + w.h / 2, w.z), w.w, w.h, 'clear', 300 + n);
      n++;
    }
    fx.dustInShafts();
  }
  if (GLOSSY.has(room) && (quality === 'high' || quality === 'ultra')) {
    const s = kit.size;
    fx.reflectiveFloor(s.width - 0.2, s.depth - 0.2, 0, 0, 0.12);
  }
  return { update: (dt) => fx.update(dt), dispose: () => fx.dispose() };
}
