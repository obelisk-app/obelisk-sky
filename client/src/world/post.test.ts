import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { Post, SceneGtao, setSamples } from './post';

describe('scene passes', () => {
  it('requests shadows once per due frame, even when GTAO draws the scene again', () => {
    const shadowMap = { enabled: true, autoUpdate: true, needsUpdate: false };
    const renderer = { getPixelRatio: () => 1, shadowMap } as unknown as THREE.WebGLRenderer;
    const post = new Post(renderer, new THREE.Scene(), new THREE.PerspectiveCamera(), new THREE.DirectionalLight());
    post.level = 'high';
    const draws: boolean[] = [];
    vi.spyOn(post.composer, 'render').mockImplementation(() => {
      // WebGLShadowMap consumes needsUpdate on the first draw.
      for (let pass = 0; pass < 2; pass++) {
        draws.push(shadowMap.autoUpdate || shadowMap.needsUpdate);
        shadowMap.needsUpdate = false;
      }
    });
    post.render(1 / 60);
    post.render(1 / 60);
    post.setNight(1);
    post.render(1 / 60);
    post.render(1 / 60);
    expect(draws).toEqual([true, false, true, false, false, false, true, false]);
  });

  it('reuses world matrices only during AO, even if the pass throws', () => {
    const scene = new THREE.Scene();
    const pass = new SceneGtao(scene, new THREE.PerspectiveCamera(), 1, 1);
    const target = new THREE.WebGLRenderTarget();
    const render = vi.spyOn(GTAOPass.prototype, 'render').mockImplementation(() => {
      expect(scene.matrixWorldAutoUpdate).toBe(false);
      throw new Error('lost context');
    });
    try {
      expect(() => pass.render({} as THREE.WebGLRenderer, target, target, 0, false)).toThrow('lost context');
      expect(scene.matrixWorldAutoUpdate).toBe(true);
    } finally {
      render.mockRestore();
    }
  });
});

describe('changing MSAA between quality levels', () => {
  it('multisamples only the scene and bypasses the extra target on low', () => {
    vi.stubGlobal('window', { devicePixelRatio: 1 });
    try {
      const renderer = { getPixelRatio: () => 1, shadowMap: {} } as unknown as THREE.WebGLRenderer;
      const post = new Post(renderer, new THREE.Scene(), new THREE.PerspectiveCamera(), new THREE.DirectionalLight());
      post.setSize(640, 360);
      for (const quality of ['high', 'low', 'medium'] as const) {
        post.configure({ ...post.settings, quality });
        expect(post.composer.readBuffer.samples).toBe(0);
        expect(post.composer.writeBuffer.samples).toBe(0);
        expect([post.sceneTarget.width, post.sceneTarget.height]).toEqual([640, 360]);
        if (quality === 'low') expect(post.sceneTarget).toBe(post.composer.readBuffer);
        else expect(post.sceneTarget.samples).toBe(4);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rebuilds every target whose sample count changes, and leaves the rest alone', () => {
    const a = new THREE.WebGLRenderTarget(4, 4, { samples: 4 });
    const b = a.clone();
    let disposed = 0;
    for (const t of [a, b]) t.addEventListener('dispose', () => { disposed++; });
    // Switching off MSAA releases the old storage.
    expect(setSamples([a, b], 0)).toBe(2);
    expect([a.samples, b.samples]).toEqual([0, 0]);
    expect(disposed).toBe(2);
    // Switching back rebuilds them again (this step used to throw).
    expect(setSamples([a, b], 4)).toBe(2);
    expect(disposed).toBe(4);
    expect(setSamples([a, b], 4)).toBe(0);
    expect(disposed).toBe(4);
  });
});

describe('the toy-town blur', () => {
  it('samples densely enough that a bright point blurs smooth, not into a grid of dots', async () => {
    const { TILT_MAX_RADIUS, TILT_STEP, TILT_TAPS } = await import('./post');
    // Neighbouring taps, at the strongest blur, in texels.
    expect(TILT_MAX_RADIUS * TILT_STEP).toBeLessThanOrEqual(3);
    // And the kernel still reaches about as far as before (±10 texels).
    expect(TILT_MAX_RADIUS * TILT_STEP * TILT_TAPS).toBeGreaterThan(10);
  });
});
