import * as THREE from 'three';
import type { CameraRig } from '../core/CameraRig';
import type { Engine } from '../core/Engine';
import type { Player } from '../entities/Player';
import type { WorldGenerator } from '../world/WorldGenerator';

/**
 * Development-only console helpers (loaded via dynamic import in dev builds only):
 * stepping frames manually (works even when the tab is hidden), teleporting,
 * and saving canvas captures to .shots/ through the dev server.
 */
export function installDevTools(engine: Engine, world: WorldGenerator, player: Player, cameraRig: CameraRig): void {
  const tick = async (ms: number): Promise<void> => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      (engine as unknown as { frame: (t: number) => void }).frame(performance.now());
      await new Promise((r) => setTimeout(r, 16));
    }
  };
  const post = async (name: string): Promise<string> => {
    const url = engine.renderer.domElement.toDataURL('image/png');
    await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: url });
    const info = engine.renderer.info.render;
    return `${name}: ${info.calls} calls, ${Math.round(info.triangles / 1000)}k tris`;
  };
  const dev = {
    engine,
    world,
    player,
    cameraRig,
    tick,
    /** Teleport the player's feet to (x, z) (optionally at height y), then wait for the ground. */
    async tp(x: number, z: number, y?: number, facing?: number): Promise<void> {
      const ground = y ?? world.heightAt(x, z);
      player.teleport(new THREE.Vector3(x, ground + 0.75, z), facing ?? player.facing);
      for (let i = 0; i < 200 && !world.isPhysicsReady(x, z); i++) await tick(50);
      // Once the colliders are in, stand on top of whatever is there (a plaza slab, a pavement), not inside it.
      if (y === undefined) {
        const hit = engine.physics.raycast(new THREE.Vector3(x, ground + 2, z), new THREE.Vector3(0, -1, 0), 4, player.collider);
        if (hit) player.teleport(new THREE.Vector3(x, hit.point.y + 0.72, z), facing ?? player.facing);
      }
      await tick(900);
    },
    cam(yaw: number, pitch: number, distance: number): void {
      cameraRig.yaw = yaw;
      cameraRig.pitch = pitch;
      cameraRig.distance = distance;
    },
    /** Capture the follow-camera view. */
    async shot(name: string): Promise<string> {
      await tick(50);
      return post(name);
    },
    /** Capture from an arbitrary camera position looking at a target. */
    async free(name: string, pos: [number, number, number], look: [number, number, number]): Promise<string> {
      await tick(50);
      engine.camera.position.set(...pos);
      engine.camera.lookAt(...look);
      engine.graphics.follow(player.renderPosition);
      engine.graphics.render();
      return post(name);
    },
    /** What used to be the numbers at the bottom of the screen. */
    stats(): string[] {
      return [...engine.debug.values()].map((line) => line()).filter(Boolean);
    },
    hideHints(): void {
      document.querySelectorAll('.keys, .keys-btn').forEach((n) => n.setAttribute('hidden', ''));
    },
  };
  Object.assign(window, { __dev: dev, __wce: { engine, world, player, cameraRig } });
}
