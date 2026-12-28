/**
 * Read-only questions any system may ask about the world, without
 * depending on how terrain is generated or streamed.
 */
export interface WorldQuery {
  /** Height of the water surface (sea, rivers and lakes share one level). */
  readonly waterLevel: number;
  /** Ground height at a world position (works even where no chunk is loaded). */
  heightAt(x: number, z: number): number;
  /** True once the ground under (x, z) has physics colliders. */
  isPhysicsReady(x: number, z: number): boolean;
  /** Always snowy here, whatever the weather (high in the mountains). */
  isSnowPeak(x: number, z: number): boolean;
}
