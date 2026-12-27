// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { World } from './world';

it('reduces grass in place on a downgrade and frees its resources when disabled', () => {
  const grass = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 12000);
  const root = new THREE.Group();
  root.add(grass);
  const disposed = vi.fn();
  grass.addEventListener('dispose', disposed);
  grass.material.addEventListener('dispose', disposed);
  grass.geometry.addEventListener('dispose', disposed);
  // Exercise the level change without creating a WebGL context or loading the island.
  const world = Object.assign(Object.create(World.prototype), { grass });
  world.buildGrass(5000);
  expect(world.grass).toBe(grass);
  expect(grass.count).toBe(5000);
  expect(grass.parent).toBe(root);
  expect(disposed).not.toHaveBeenCalled();
  world.buildGrass(0);
  expect(world.grass).toBeNull();
  expect(grass.parent).toBeNull();
  expect(disposed).toHaveBeenCalledTimes(3);
});
