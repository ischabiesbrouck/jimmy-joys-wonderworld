import * as THREE from 'three';
import { Random } from '../core/Random';
import { MocapLibrary } from '../entities/MocapLibrary';
import { randomLook } from '../entities/npc/CrowdPlanner';
import { type NpcLook, type NpcPose, NpcRenderer } from '../entities/npc/NpcRenderer';

/**
 * Development only (nothing in the game imports it): townspeople on an empty floor in chosen poses, saved to
 * .shots/ through the dev server, to judge shapes and movement without loading the city. In the browser console:
 * `const s = await (await import('/src/dev/npcStage.ts')).npcStage(); await s.shot('name', [{ look: s.adult[0], pose: { stride: 1, phase: 1 } }])`
 */
export interface StagePerson {
  look: NpcLook;
  pose?: Partial<NpcPose>;
  facing?: number;
  y?: number;
}

export async function npcStage(width = 1500, height = 640) {
  await MocapLibrary.load();
  const gl = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  gl.setSize(width, height);
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = THREE.PCFSoftShadowMap;
  gl.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xbfd4e6);
  scene.add(new THREE.HemisphereLight(0xcfe4ff, 0x8a7a66, 1.6));
  const sun = new THREE.DirectionalLight(0xfff2dc, 3);
  sun.position.set(4, 8, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 5, bottom: -5 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9a9a94 }));
  floor.receiveShadow = true;
  const grid = new THREE.GridHelper(40, 160, 0x777777, 0x888888);
  grid.position.y = 0.002;
  scene.add(floor, grid);
  const people = new NpcRenderer(40);
  scene.add(people.group);
  const camera = new THREE.PerspectiveCamera(28, width / height, 0.1, 100);
  const rng = new Random(5);
  const looks = Array.from({ length: 60 }, () => randomLook(rng));
  const pose = (p?: Partial<NpcPose>): NpcPose => ({ phase: 0, stride: 0, sit: 0, wave: 0, photo: 0, talk: 0, fall: 0, ride: 0, time: 3, ...p });
  return {
    people,
    scene,
    camera,
    adult: looks.filter((l) => l.scale > 0.8 && !l.skirt),
    kid: looks.filter((l) => l.scale < 0.8),
    skirt: looks.filter((l) => l.skirt && l.scale > 0.8),
    async shot(name: string, list: StagePerson[], o: { facing?: number; gap?: number; dist?: number; h?: number; ty?: number; override?: THREE.Material } = {}): Promise<string> {
      people.begin();
      list.forEach((e, i) => people.add(new THREE.Vector3((i - (list.length - 1) / 2) * (o.gap ?? 0.95), e.y ?? 0, 0), e.facing ?? o.facing ?? 0.5, e.look, pose(e.pose)));
      people.commit();
      camera.position.set(0, o.h ?? 1.3, o.dist ?? 11);
      camera.lookAt(0, o.ty ?? 0.85, 0);
      scene.overrideMaterial = o.override ?? null;
      // (Twice: how detailed people are drawn follows from where the camera was.)
      gl.render(scene, camera);
      people.begin();
      list.forEach((e, i) => people.add(new THREE.Vector3((i - (list.length - 1) / 2) * (o.gap ?? 0.95), e.y ?? 0, 0), e.facing ?? o.facing ?? 0.5, e.look, pose(e.pose)));
      people.commit();
      gl.render(scene, camera);
      await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: gl.domElement.toDataURL('image/png') });
      return `${name}: ${gl.info.render.triangles} tris, ${gl.info.render.calls} calls`;
    },
  };
}
