import * as THREE from 'three';
import { CITY } from '../../config/city';
import { AIRPORT } from '../../config/sites';
import type { SectorBuilders } from './Buildings';
import { facadeBox } from './Buildings';
import { FacadeStyle } from './FacadeAtlas';
import { G, type LandmarkOutput, at, solid } from './LandmarkKit';
import type { MeshBuilder } from './MeshBuilder';

const Y = G + 0.03;
const MARK = G + 0.05;
const WHITE = 0xf2f2ee;
const YELLOW = 0xf2c230;

function slab(b: MeshBuilder, x0: number, z0: number, x1: number, z1: number, y: number, tint: number, uv = 8): void {
  const u = (v: number): number => v / uv;
  b.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [[u(x0), u(z1)], [u(x1), u(z1)], [u(x1), u(z0)], [u(x0), u(z0)]], tint);
}

/** The same triangles facing the other way (to see a shell from inside). */
function inward(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (const name of ['position', 'normal', 'uv']) {
    const attr = g.getAttribute(name);
    if (!attr) continue;
    const n = attr.itemSize;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < attr.count; i += 3) {
      for (let k = 0; k < n; k++) {
        const t = arr[(i + 1) * n + k] ?? 0;
        arr[(i + 1) * n + k] = arr[(i + 2) * n + k] ?? 0;
        arr[(i + 2) * n + k] = t;
      }
    }
  }
  const normal = g.getAttribute('normal');
  if (normal) for (let i = 0; i < normal.array.length; i++) (normal.array as Float32Array)[i] = -(normal.array[i] ?? 0);
  return g;
}

/** Gate stands: yellow lead-in lines, stop bars and a jet bridge reaching to each parked plane's front door. */
function gates(b: SectorBuilders, out: LandmarkOutput): void {
  const a = AIRPORT.apron;
  for (const gx of AIRPORT.gates) {
    slab(b.markings, gx - 0.2, a.z0 + 6, gx + 0.2, a.z1, MARK, YELLOW, 1);
    slab(b.markings, gx - 2, AIRPORT.gateZ - 15.6, gx + 2, AIRPORT.gateZ - 15.2, MARK, YELLOW, 1);
    // Jet bridge on the plane's left side: a rotunda on the terminal, a corridor and a wheeled leg.
    const bx = gx - 3.6;
    const z0 = AIRPORT.terminal.z1 + 8;
    const z1 = AIRPORT.gateZ - 9;
    const y0 = G + 4.3;
    b.metal.box(bx - 1.3, y0, z0, bx + 1.3, y0 + 2.7, z1, 0xc8ccd2);
    b.glass.box(bx - 1.32, y0 + 1.2, z0 + 0.5, bx + 1.32, y0 + 2.1, z1 - 0.5, 0xffffff);
    b.detail.box(bx - 1.6, y0 - 0.1, z1 - 0.6, bx + 1.6, y0 + 2.9, z1 + 0.4, 0x3a3f45);
    b.metal.box(bx - 0.25, G, z1 - 2.2, bx + 0.25, y0, z1 - 1.6, 0x8e949a);
    b.detail.box(bx - 1.2, G, z1 - 2.6, bx + 1.2, G + 0.6, z1 - 1.2, 0x2a2c30);
    b.metal.geometry(new THREE.CylinderGeometry(2.2, 2.2, 3.2, 16), at(bx, y0 + 1.4, z0 - 1.2), 0xb8c0c8);
    solid(out, bx - 1.3, y0, z0, bx + 1.3, y0 + 2.7, z1);
    solid(out, bx - 0.4, G, z1 - 2.6, bx + 0.4, y0, z1 - 1.2);
    // Floodlight masts between the stands.
    for (const mx of [gx - 30, gx + 30]) {
      if (mx < a.x0 || mx > a.x1) continue;
      b.metal.geometry(new THREE.CylinderGeometry(0.22, 0.38, 22, 10), at(mx, G + 11, a.z0 + 4), 0x9aa0a8);
      b.metal.box(mx - 2, G + 22, a.z0 + 3.6, mx + 2, G + 22.6, a.z0 + 4.4, 0x3b4046);
      for (const dx of [-1.4, -0.45, 0.45, 1.4]) out.props.add('airport.light', mx + dx, G + 21.6, a.z0 + 4.6, 0, 1.6);
      solid(out, mx - 0.4, G, a.z0 + 3.6, mx + 0.4, G + 22, a.z0 + 4.4);
    }
  }
  // Gate numbers painted big on the apron in front of each stand (a white box per digit would be overkill: a disc marker).
  for (const gx of AIRPORT.gates) b.markings.geometry(new THREE.RingGeometry(1.4, 1.8, 24).rotateX(-Math.PI / 2), at(gx, MARK, AIRPORT.gateZ + 22), YELLOW);
}

/**
 * Two arched hangars, open at the west end so you can walk in. Inside: work
 * benches, tool chests, a painted work area and hanging lamps (a plane being
 * serviced and the technicians are added by systems/AirportLife).
 */
function hangars(b: SectorBuilders, out: LandmarkOutput): void {
  const a = AIRPORT.apron;
  const sy = 0.72;
  slab(b.asphalt, a.x1, a.z0 + 4, (AIRPORT.hangars[AIRPORT.hangars.length - 1] ?? 1990) + 52, a.z0 + 56, Y, 0xffffff);
  for (const hx of AIRPORT.hangars) {
    const hz = a.z0 + 30;
    // The half cylinder's open side (z ≥ 0) rotated to point up, then laid along X.
    const vault = new THREE.CylinderGeometry(22, 22, 50, 32, 1, true, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).rotateY(Math.PI / 2);
    vault.scale(1, sy, 1);
    b.metal.geometry(inward(vault), at(hx + 25, G, hz), 0xe8ecf0);
    b.metal.geometry(vault, at(hx + 25, G, hz), 0xb8c0c8);
    // Back wall (east end), both faces.
    const wall = new THREE.CircleGeometry(22, 32, 0, Math.PI).scale(1, sy, 1).rotateY(-Math.PI / 2);
    b.metal.geometry(wall.clone(), at(hx + 50, G, hz), 0xdfe3e8);
    b.metal.geometry(inward(wall), at(hx + 50, G, hz), 0xdfe3e8);
    // Front frame around the opening, with the big doors slid open to the sides.
    b.detail.box(hx - 0.6, G, hz - 22, hx + 0.6, G + 2.5, hz - 17, 0x3a3f45);
    b.detail.box(hx - 0.6, G, hz + 17, hx + 0.6, G + 2.5, hz + 22, 0x3a3f45);
    b.metal.box(hx - 1.2, G, hz - 22.5, hx - 0.6, G + 7, hz - 15, 0x7f8a96);
    b.metal.box(hx - 1.2, G, hz + 15, hx - 0.6, G + 7, hz + 22.5, 0x7f8a96);
    out.signs.push({ text: 'signHangar', x: hx - 0.3, y: G + 13, z: hz, rotY: -Math.PI / 2, width: 14, background: '#1f3f6f', foreground: '#ffffff' });
    // Floor: painted work area and a yellow safety line.
    b.markings.quad([hx + 4, MARK, hz + 18], [hx + 48, MARK, hz + 18], [hx + 48, MARK, hz - 18], [hx + 4, MARK, hz - 18], [[0, 0], [1, 0], [1, 1], [0, 1]], 0x8a96a2);
    slab(b.markings, hx + 3, hz - 18.4, hx + 48, hz - 18, MARK + 0.005, YELLOW, 1);
    slab(b.markings, hx + 3, hz + 18, hx + 48, hz + 18.4, MARK + 0.005, YELLOW, 1);
    // Work benches and red tool chests along the walls.
    for (let x = hx + 8; x < hx + 46; x += 9) {
      for (const side of [-1, 1]) {
        const z = hz + side * 19.5;
        b.detail.box(x - 1.5, G, z - 0.5, x + 1.5, G + 0.95, z + 0.5, 0x6b5a40);
        b.detail.box(x + 2, G, z - 0.4, x + 2.9, G + 1.2, z + 0.4, 0xd8322a);
        solid(out, x - 1.5, G, z - 0.5, x + 2.9, G + 1.2, z + 0.5);
      }
    }
    // Lamps hanging under the vault.
    for (let x = hx + 10; x < hx + 48; x += 12) {
      b.metal.geometry(new THREE.CylinderGeometry(0.04, 0.04, 3, 4), at(x, G + 14, hz), 0x3b4046);
      out.props.add('airport.light', x, G + 11.6, hz, 0, 2.5);
    }
    // Walls and roof for physics (the opening at the west end stays clear).
    solid(out, hx, G, hz - 22, hx + 50, G + 6, hz - 20.5);
    solid(out, hx, G, hz + 20.5, hx + 50, G + 6, hz + 22);
    solid(out, hx + 49.5, G, hz - 22, hx + 50.5, G + 16, hz + 22);
    solid(out, hx, G + 15.2, hz - 12, hx + 50, G + 16.5, hz + 12);
    solid(out, hx, G + 6, hz - 22, hx + 50, G + 12, hz - 17);
    solid(out, hx, G + 6, hz + 17, hx + 50, G + 12, hz + 22);
  }
}

/** The other towers: a radar mast (its dish spins, see AirportLife), a fire-watch tower with a little fire station, and approach-light towers. */
function towers(b: SectorBuilders, out: LandmarkOutput): void {
  // Radar: a lattice mast on a concrete pad.
  const { x: rx, z: rz } = AIRPORT.radar;
  b.concrete.box(rx - 4, G, rz - 4, rx + 4, G + 0.4, rz + 4, 0xc8c2b4);
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]] as const) {
    b.metal.geometry(new THREE.CylinderGeometry(0.15, 0.2, 18.4, 6).rotateZ(-dx * 0.03).rotateX(dz * 0.03), at(rx + dx * 0.75, G + 9.4, rz + dz * 0.75), 0xd8dde3);
  }
  for (let y = 3; y < 18; y += 3.2) b.metal.box(rx - 1.8, G + y, rz - 1.8, rx + 1.8, G + y + 0.15, rz + 1.8, 0xd8322a);
  b.metal.box(rx - 2.4, G + 18.4, rz - 2.4, rx + 2.4, G + 18.8, rz + 2.4, 0x3b4046);
  solid(out, rx - 2.2, G, rz - 2.2, rx + 2.2, G + 18.8, rz + 2.2);

  // Fire station: two garage bays facing the apron, and a striped watch tower with a lookout cabin.
  const { x: wx, z: wz } = AIRPORT.watchTower;
  const fx0 = wx - 70;
  const fx1 = wx - 22;
  const fz0 = wz - 50;
  const fz1 = wz - 20;
  facadeBox(b.facade, fx0, fz0, fx1, fz1, G, G + 8, FacadeStyle.Brick, 0xc8503a);
  b.roofFlat.box(fx0 - 0.5, G + 8, fz0 - 0.5, fx1 + 0.5, G + 8.6, fz1 + 0.5, 0x6b6f75);
  for (const dx of [12, 30]) {
    b.detail.box(fx0 + dx - 6, G, fz1 - 0.1, fx0 + dx + 6, G + 5.5, fz1 + 0.15, 0xd8322a);
    for (let y = 1; y < 5.5; y += 1.1) b.detail.box(fx0 + dx - 6, G + y, fz1 + 0.15, fx0 + dx + 6, G + y + 0.08, fz1 + 0.2, 0xa82a20);
  }
  out.signs.push({ text: 'signFire', x: (fx0 + fx1) / 2, y: G + 6.8, z: fz1 + 0.25, rotY: 0, width: 12, background: '#c8322a', foreground: '#ffffff' });
  solid(out, fx0, G, fz0, fx1, G + 8.6, fz1);
  for (let i = 0; i < 6; i++) {
    b.detail.box(wx - 1.6, G + i * 2.4, wz - 1.6, wx + 1.6, G + (i + 1) * 2.4, wz + 1.6, i % 2 === 0 ? 0xd8322a : 0xf4f4f0);
  }
  b.detail.box(wx - 2.6, G + 14.4, wz - 2.6, wx + 2.6, G + 14.8, wz + 2.6, 0x3a3f45);
  b.glass.box(wx - 2.4, G + 14.8, wz - 2.4, wx + 2.4, G + 17, wz + 2.4, 0xffffff);
  b.detail.geometry(new THREE.ConeGeometry(3.6, 1.8, 4).rotateY(Math.PI / 4), at(wx, G + 17.9, wz), 0xd8322a);
  b.metal.geometry(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), at(wx, G + 20, wz), 0xd0d4d8);
  out.props.add('airport.light', wx, G + 21.2, wz, 0, 1.5);
  solid(out, wx - 1.6, G, wz - 1.6, wx + 1.6, G + 18.8, wz + 1.6);

  // Approach-light towers beyond the east end of the runway: rising poles with a bar of lamps.
  const r = AIRPORT.runway;
  const zc = (r.z0 + r.z1) / 2;
  for (let i = 0; i < 3; i++) {
    const x = r.x1 + 25 + i * 30;
    const h = 2.5 + i * 2;
    b.metal.geometry(new THREE.CylinderGeometry(0.12, 0.16, h, 6), at(x, G + h / 2, zc), 0xd8dde3);
    b.metal.box(x - 0.15, G + h, zc - 6, x + 0.15, G + h + 0.2, zc + 6, 0x3b4046);
    for (let k = -2; k <= 2; k++) out.props.add('airport.light', x, G + h + 0.1, zc + k * 2.6, 0, 1.4);
  }
}

/** The shopping mall next to the terminal: shop windows below, glass above, a big sign and a canopy over the doors. */
function mall(b: SectorBuilders, out: LandmarkOutput): void {
  const m = AIRPORT.mall;
  const floor = CITY.floorHeight;
  facadeBox(b.facade, m.x0, m.z0, m.x1, m.z1, G, G + floor, FacadeStyle.Shop, 0xf4e6d0);
  facadeBox(b.facade, m.x0, m.z0, m.x1, m.z1, G + floor, G + floor * 2 + 1.5, FacadeStyle.Glass, 0xe0ecf4);
  b.roofFlat.box(m.x0 - 0.5, G + floor * 2 + 1.5, m.z0 - 0.5, m.x1 + 0.5, G + floor * 2 + 2.1, m.z1 + 0.5, 0x6b6f75);
  // Skylight dome on the roof.
  b.glass.geometry(new THREE.SphereGeometry(9, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.4, 1), at((m.x0 + m.x1) / 2, G + floor * 2 + 2.1, (m.z0 + m.z1) / 2), 0xffffff);
  const cx = (m.x0 + m.x1) / 2;
  b.metal.box(cx - 7, G + 4.2, m.z0 - 4, cx + 7, G + 4.6, m.z0, 0xff7eb6);
  for (const dx of [-6.6, 6.6]) b.metal.box(cx + dx - 0.12, G, m.z0 - 3.8, cx + dx + 0.12, G + 4.2, m.z0 - 3.5, 0x9aa0a8);
  b.glass.box(cx - 2, G, m.z0 - 0.1, cx + 2, G + 3.2, m.z0 + 0.1, 0xffffff);
  out.signs.push({ text: 'signMall', x: cx, y: G + floor + 2.2, z: m.z0 - 0.06, rotY: Math.PI, width: 22, background: '#ff7eb6', foreground: '#ffffff' });
  solid(out, m.x0, G, m.z0, m.x1, G + floor * 2 + 2.1, m.z1);
  out.pois({ kind: 'lobby', x: cx, y: G, z: m.z0 - 3, facing: 0 });
  out.pois({ kind: 'look', x: cx + 10, y: G, z: m.z0 - 4, facing: 0 });
}

/**
 * The airport: an east–west runway with threshold and centerline
 * markings, edge lights, a parallel taxiway with connectors, an apron
 * with four gate stands and jet bridges, a glass terminal, a control
 * tower, a radar mast, a fire station with a watch tower, walk-in
 * hangars, a shopping mall and a helipad. Planes and the helicopter are
 * parked here by the vehicle manager; airliners and ground crew are
 * animated by AirTraffic and AirportLife.
 */
export function buildAirport(b: SectorBuilders, out: LandmarkOutput): void {
  const { runway: r, taxiway: t, apron: a, terminal: term } = AIRPORT;
  slab(b.asphalt, r.x0, r.z0, r.x1, r.z1, Y, 0xffffff);
  slab(b.asphalt, t.x0, t.z0, t.x1, t.z1, Y, 0xffffff);
  slab(b.asphalt, a.x0, a.z0, a.x1, a.z1, Y, 0xffffff);
  for (const cx of AIRPORT.connectors) slab(b.asphalt, cx - 10, t.z1, cx + 10, r.z0, Y, 0xffffff);

  // Runway: edge lines, centerline dashes, threshold "piano keys".
  const zc = (r.z0 + r.z1) / 2;
  slab(b.markings, r.x0 + 4, r.z0 + 1, r.x1 - 4, r.z0 + 1.6, MARK, WHITE, 1);
  slab(b.markings, r.x0 + 4, r.z1 - 1.6, r.x1 - 4, r.z1 - 1, MARK, WHITE, 1);
  for (let x = r.x0 + 70; x < r.x1 - 70; x += 50) slab(b.markings, x, zc - 0.5, x + 30, zc + 0.5, MARK, WHITE, 1);
  for (const x of [r.x0 + 10, r.x1 - 40]) {
    for (let z = r.z0 + 4; z < r.z1 - 4; z += 4.2) slab(b.markings, x, z, x + 30, z + 2, MARK, WHITE, 1);
  }
  // Taxiway centerline and apron lead-in lines.
  slab(b.markings, t.x0, (t.z0 + t.z1) / 2 - 0.2, t.x1, (t.z0 + t.z1) / 2 + 0.2, MARK, YELLOW, 1);
  for (const cx of AIRPORT.connectors) slab(b.markings, cx - 0.2, t.z1, cx + 0.2, r.z0, MARK, YELLOW, 1);
  // Hold-short bar where departures wait before the runway.
  const hold = AIRPORT.connectors[AIRPORT.connectors.length - 1] ?? 2100;
  slab(b.markings, hold - 9, r.z0 - 9, hold + 9, r.z0 - 8.4, MARK, YELLOW, 1);
  // Service road for the baggage tugs, between the terminal and the parked noses.
  for (let x = a.x0 + 4; x < a.x1 - 4; x += 8) slab(b.markings, x, a.z0 + 1.9, x + 4, a.z0 + 2.1, MARK, WHITE, 1);

  // Edge lights (glow at night; the lens material is registered as a night light by the city).
  for (let x = r.x0; x <= r.x1; x += 30) {
    for (const z of [r.z0 - 1.5, r.z1 + 1.5]) out.props.add('airport.light', x, G, z, 0);
  }

  // Terminal: two glass floors under a floating roof.
  const top = G + CITY.floorHeight * 2 + 1;
  facadeBox(b.facade, term.x0, term.z0, term.x1, term.z1, G, top, FacadeStyle.Glass, 0xd8e6f0);
  b.metal.box(term.x0 - 4, top, term.z0 - 4, term.x1 + 4, top + 0.8, term.z1 + 8, 0xdfe3e8);
  for (let x = term.x0; x <= term.x1; x += 20) b.metal.box(x - 0.3, G, term.z1 + 7, x + 0.3, top, term.z1 + 7.6, 0xdfe3e8);
  solid(out, term.x0, G, term.z0, term.x1, top, term.z1);
  out.signs.push({ text: 'signAirport', x: (term.x0 + term.x1) / 2, y: top - 1.6, z: term.z0 - 0.05, rotY: Math.PI, width: 18, background: '#1f3f6f', foreground: '#ffffff' });
  for (const px of [-60, -20, 20, 60]) out.pois({ kind: 'lobby', x: (term.x0 + term.x1) / 2 + px, y: G, z: term.z0 - 3, facing: 0 });
  for (let x = term.x0 + 20; x < term.x1; x += 40) out.pois({ kind: 'look', x, y: G, z: term.z1 + 10, facing: 0 });

  // Parking lot in front of the terminal.
  slab(b.asphalt, term.x0, AIRPORT.zone.z0 + 2, term.x1, term.z0 - 8, Y, 0xffffff);
  for (let x = term.x0 + 6; x < term.x1; x += 3) slab(b.markings, x, AIRPORT.zone.z0 + 4, x + 0.12, AIRPORT.zone.z0 + 9, MARK, WHITE, 1);

  // Control tower.
  const { x: tx, z: tz } = AIRPORT.tower;
  b.detail.geometry(new THREE.CylinderGeometry(2.4, 3.2, 30, 20), at(tx, G + 15, tz), 0xe8e4dc);
  b.glass.geometry(new THREE.CylinderGeometry(5.2, 4.2, 4, 12, 1, true), at(tx, G + 32, tz), 0xffffff);
  b.metal.geometry(new THREE.CylinderGeometry(5.6, 5.6, 0.6, 12), at(tx, G + 30, tz), 0x3a3f45);
  b.metal.geometry(new THREE.CylinderGeometry(5.8, 5.4, 0.8, 12), at(tx, G + 34.3, tz), 0x3a3f45);
  b.metal.geometry(new THREE.CylinderGeometry(0.1, 0.1, 5, 6), at(tx, G + 37, tz), 0xd0d4d8);
  solid(out, tx - 3.2, G, tz - 3.2, tx + 3.2, G + 34, tz + 3.2);

  gates(b, out);
  hangars(b, out);
  towers(b, out);
  mall(b, out);

  // Helipad: a green circle with a white "H".
  const { x: hx, z: hz } = AIRPORT.helipad;
  b.markings.geometry(new THREE.CircleGeometry(11, 40).rotateX(-Math.PI / 2), at(hx, MARK - 0.01, hz), 0x3f7f4f);
  b.markings.geometry(new THREE.RingGeometry(9.5, 10.2, 40).rotateX(-Math.PI / 2), at(hx, MARK, hz), WHITE);
  slab(b.markings, hx - 3, hz - 4, hx - 1.8, hz + 4, MARK + 0.005, WHITE, 1);
  slab(b.markings, hx + 1.8, hz - 4, hx + 3, hz + 4, MARK + 0.005, WHITE, 1);
  slab(b.markings, hx - 3, hz - 0.6, hx + 3, hz + 0.6, MARK + 0.005, WHITE, 1);

  // Windsock.
  const wx = r.x0 + 60;
  const wz = r.z0 - 30;
  b.metal.geometry(new THREE.CylinderGeometry(0.08, 0.1, 7, 6), at(wx, G + 3.5, wz), 0xd0d4d8);
  b.detail.geometry(new THREE.CylinderGeometry(0.5, 0.25, 3, 10, 1, true).rotateZ(Math.PI / 2), at(wx + 1.6, G + 6.6, wz), 0xf07830);
}
