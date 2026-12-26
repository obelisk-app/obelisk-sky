// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Overlay } from './overlay';

it('positions signs at the resized canvas centre without forcing a layout read every frame', () => {
  const root = document.createElement('div');
  const width = vi.spyOn(root, 'clientWidth', 'get');
  const height = vi.spyOn(root, 'clientHeight', 'get');
  const overlay = new Overlay(root, new THREE.PerspectiveCamera());
  overlay.setSign('a', new THREE.Vector3(0, 0, -5), 'House', 'chat', () => {});
  const sign = root.querySelector<HTMLElement>('.sign')!;
  overlay.setSize(800, 600);
  overlay.update();
  expect(sign.style.transform).toContain('translate(400px, 300px)');
  overlay.setSize(600, 800);
  overlay.update();
  expect(sign.style.transform).toContain('translate(300px, 400px)');
  expect(width).not.toHaveBeenCalled();
  expect(height).not.toHaveBeenCalled();
});
