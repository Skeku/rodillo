import { DataTexture, Mesh, type Sprite, Vector2, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { createCyclist } from '../src/valley/cyclist';

const T = { value: new DataTexture() },
  shared = { uBackground: { value: 0 }, uNoise: T, uShade: T, uSide: { value: new Vector2(1, 1) }, uTime: { value: 0 } };
const wheels = (c: ReturnType<typeof createCyclist>) => c.group.children[0]!.children.slice(1, 3) as Mesh[];
const meshes = () => {
  const c = createCyclist(shared),
    l: Mesh[] = [];
  c.group.traverse((o) => {
    if ((o as Mesh).isMesh) l.push(o as Mesh);
  });
  return { c, l, legs: l.slice(-10, -4), arms: l.slice(-4) };
};
test('throughout the pedal stroke the leg reaches the pedal and the knee bends forward', () => {
  const { c, legs } = meshes();
  for (let i = 0; i < 72; i++) {
    c.move(i, 60, 1 / 72);
    for (const k of [0, 3]) {
      const [thigh, calf, foot] = legs.slice(k, k + 3) as [Mesh, Mesh, Mesh],
        knee = new Vector3(0, -0.425, 0).applyQuaternion(thigh.quaternion).add(thigh.position),
        ankle = new Vector3(0, -0.415, 0).applyQuaternion(calf.quaternion).add(calf.position);
      expect(knee.distanceTo(calf.position)).toBeLessThan(0.003);
      expect(ankle.distanceTo(foot.position)).toBeLessThan(0.006);
      const t = thigh.position.clone().lerp(foot.position, 0.5);
      expect(knee.z).toBeLessThan(t.z);
      expect(foot.position.y).toBeGreaterThan(0.12);
    }
  }
});
test('without pedalling the legs stop and the wheels keep turning', () => {
  const { c, l, legs } = meshes(),
    q = legs[0]!.quaternion.clone(),
    r = wheels(c)[0]!.rotation.x;
  c.move(5, 0, 0.1);
  expect(legs[0]!.quaternion.equals(q)).toBe(true);
  expect(wheels(c)[0]!.rotation.x).not.toBe(r);
});
test('measures what a person on a bike does and stays lightweight', () => {
  const { l } = meshes();
  let high = 0,
    tris = 0;
  for (const o of l) {
    const g = o.geometry;
    g.computeBoundingBox();
    tris += g.index!.count / 3;
    expect([...g.getAttribute('position').array].every(Number.isFinite)).toBe(true);
    if (o.parent!.type === 'Group') high = Math.max(high, g.boundingBox!.max.y);
  }
  expect(high).toBeGreaterThan(1.6);
  expect(high).toBeLessThan(1.75);
  expect(tris).toBeLessThan(27000);
  expect(l.length).toBeLessThan(19);
});
test('seated, tucked or standing, hands and feet never come off the bike', () => {
  for (const pose of [
    { foot: 0, aero: 0 },
    { foot: 0, aero: 1 },
    { foot: 1, aero: 0 },
  ]) {
    const { c, legs, arms } = meshes();
    for (let i = 0; i < 60; i++) c.move(i, 80, 0.1, pose);
    const bike = c.group.children[0]!,
      handGrip = bike.children[4]!;
    for (let i = 0; i < 48; i++) {
      c.move(i, 60, 1 / 48, pose);
      c.group.updateMatrixWorld(true);
      for (const k of [0, 1]) {
        const [high, lowPart] = arms.slice(k * 2, k * 2 + 2) as [Mesh, Mesh],
          s = k ? 1 : -1,
          elbow = new Vector3(0, -0.27, 0).applyQuaternion(high.quaternion).add(high.position),
          hand = new Vector3(0, -0.25, 0).applyQuaternion(lowPart.quaternion).add(lowPart.position),
          openSlot = new Vector3(s * 0.205, 1.0, -0.435).applyMatrix4(handGrip.matrixWorld);
        expect(elbow.distanceTo(lowPart.position), JSON.stringify(pose)).toBeLessThan(0.004);
        expect(hand.distanceTo(openSlot), JSON.stringify(pose)).toBeLessThan(0.012);
        const [, calf, foot] = legs.slice(k * 3, k * 3 + 3) as [Mesh, Mesh, Mesh];
        expect(
          new Vector3(0, -0.415, 0).applyQuaternion(calf.quaternion).add(calf.position).distanceTo(foot.position),
          JSON.stringify(pose),
        ).toBeLessThan(0.02);
      }
    }
  }
});
test('without pedalling, the feet end up level', () => {
  const { c, legs } = meshes();
  for (let i = 0; i < 80; i++) c.move(i, 0, 0.05, { foot: 0, aero: 0 });
  expect(Math.abs(legs[2]!.position.y - legs[5]!.position.y)).toBeLessThan(0.03);
});
test('the rear light blinks while moving, never fully off or above three flashes per second, and stays steady when stopped', () => {
  const c = createCyclist(shared),
    light = c.group.getObjectByName('light') as Sprite,
    shine = () => light.material.opacity,
    dt = 1 / 30;
  let m = 0;
  const ve: number[] = [];
  for (let i = 0; i < 120; i++) {
    m += 7 * dt;
    c.move(m, 80, dt);
    ve.push(shine());
  }
  const max = Math.max(...ve),
    min = Math.min(...ve),
    flashes = ve.filter((q, i) => i && q > max * 0.8 && ve[i - 1]! <= max * 0.8).length / 4;
  expect(min).toBeGreaterThan(0);
  expect(max).toBeGreaterThan(min * 2);
  expect(flashes).toBeGreaterThan(0.7);
  expect(flashes).toBeLessThanOrEqual(3);
  const idleState: number[] = [];
  for (let i = 0; i < 90; i++) {
    c.move(m, 0, dt);
    if (i > 15) idleState.push(shine());
  }
  expect(new Set(idleState).size).toBe(1);
  expect(idleState[0]).toBeGreaterThan(min);
});
