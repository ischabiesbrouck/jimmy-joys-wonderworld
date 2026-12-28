/**
 * Terrain Web Worker: runs the expensive noise sampling off the main thread.
 * Receives {@link ChunkRequest}, replies with a transferable {@link ChunkPayload}.
 */
import { BiomeMap } from './BiomeMap';
import { generateChunk, type ChunkRequest } from './ChunkGen';

const maps = new Map<number, BiomeMap>();

function mapFor(seed: number): BiomeMap {
  let map = maps.get(seed);
  if (!map) {
    map = new BiomeMap(seed);
    maps.set(seed, map);
  }
  return map;
}

self.onmessage = (event: MessageEvent<ChunkRequest>) => {
  const { id, seed, cx, cz } = event.data;
  try {
    const payload = generateChunk(mapFor(seed), seed, cx, cz);
    const transfer = [payload.heights, payload.normals, payload.colors, payload.surface, ...payload.vegetation].map(
      (a) => a.buffer as ArrayBuffer,
    );
    self.postMessage({ id, payload }, { transfer });
  } catch (err) {
    self.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
