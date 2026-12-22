import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { prepareSandboxRendering } from '../src/components/Scene3D/sandboxRendering.js';

test('太原静态批次保留几何、拾取、灯片、道闸和道路基准', async () => {
    const bytes = readFileSync(new URL('../public/models/TY.glb', import.meta.url));
    // Node 环境跳过图片解码，保留 GLB 的物理材质和材质共享关系
    const loader = new GLTFLoader();
    loader.register(() => ({ name: 'testTexture', loadTexture: async () => null }));
    const { scene, animations } = await loader.parseAsync(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), ''
    );
    scene.scale.setScalar(4);
    scene.position.set(1, 0, 2);
    scene.updateMatrixWorld(true);
    function measure() {
        let meshes = 0, indices = 0;
        scene.traverseVisible(o => {
            if (!o.isMesh) return;
            meshes++;
            indices += o.geometry.index.count;
        });
        return { meshes, indices };
    }
    function pick() {
        const hits = [];
        const ray = new Raycaster();
        ray.ray.direction.set(0, -1, 0);
        for (let x = -10; x <= 10; x += 2) {
            for (let z = -9; z <= 9; z += 2) {
                ray.ray.origin.copy(new Vector3(x, 20, z));
                const hit = ray.intersectObject(scene)[0];
                hits.push([hit?.object.id, hit?.distance]);
            }
        }
        return hits;
    }
    const before = measure();
    const originalHits = pick();
    prepareSandboxRendering(scene, animations);
    scene.updateMatrixWorld(true);
    const after = measure();
    assert.equal(after.indices, before.indices);
    assert.ok(after.meshes < before.meshes * 0.6);
    assert.deepEqual(pick(), originalHits);
    assert.equal(scene.getObjectByName('Rectangle160').material.transmission, 0);
    for (const name of ['Rectangle161', 'Rectangle163', 'Line199']) {
        assert.ok(scene.getObjectByName(name).visible);
    }
    const visible = [];
    scene.traverseVisible(o => visible.push(o.name));
    assert.equal(visible.filter(n => /^ganzi00[1-8]$/.test(n)).length, 8);
    assert.equal(visible.filter(n => /^MD_HongLvDeng_(Hong|Huang|Lv)\d+$/.test(n)).length, 30);
    prepareSandboxRendering(scene, animations);
    assert.deepEqual(measure(), after);
});
