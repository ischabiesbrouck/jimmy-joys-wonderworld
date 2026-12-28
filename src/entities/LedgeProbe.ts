import type { Collider } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { PLAYER } from '../config/gameplay';
import type { Physics } from '../core/Physics';

export interface LedgeHit {
  /** Standing point on top of the ledge (feet position). */
  top: THREE.Vector3;
  /** Ledge height above the probing feet position. */
  height: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const PLAYER_HEIGHT = 2 * (PLAYER.halfHeight + PLAYER.radius);
/** How far past the wall face the explorer ends up standing. */
const INSET = PLAYER.radius + 0.12;

/**
 * Finds a climbable ledge in front of the player with four raycasts:
 * 1. wall ahead near the knees,
 * 2. top surface found by casting down from above, within [minHeight, maxHeight],
 * 3. headroom above that surface,
 * 4. a clear path over the edge.
 */
export function probeLedge(
  physics: Physics,
  feet: THREE.Vector3,
  forward: THREE.Vector3,
  minHeight: number,
  maxHeight: number,
  exclude: Collider,
): LedgeHit | null {
  const kneeY = feet.y + Math.max(0.1, Math.min(0.3, minHeight - 0.1));
  const knee = new THREE.Vector3(feet.x, kneeY, feet.z);
  const wall = physics.raycast(knee, forward, PLAYER.radius + 0.5, exclude);
  if (!wall) return null;

  const inset = wall.distance + INSET;
  const castFromY = feet.y + maxHeight + 0.3;
  const above = new THREE.Vector3(feet.x + forward.x * inset, castFromY, feet.z + forward.z * inset);
  const down = physics.raycast(above, DOWN, castFromY - (feet.y + minHeight - 0.05), exclude);
  if (!down) return null;
  // A zero-distance hit means the ray started inside something taller: not climbable.
  const topY = castFromY - down.distance;
  const height = topY - feet.y;
  if (height < minHeight || height > maxHeight) return null;

  const standPoint = new THREE.Vector3(above.x, topY, above.z);
  const headroomStart = standPoint.clone().addScaledVector(UP, 0.05);
  if (physics.raycast(headroomStart, UP, PLAYER_HEIGHT, exclude)) return null;

  const overEdge = new THREE.Vector3(feet.x, topY + 0.35, feet.z);
  if (physics.raycast(overEdge, forward, inset, exclude)) return null;

  return { top: standPoint, height };
}
