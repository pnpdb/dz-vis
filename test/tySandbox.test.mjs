import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { initTrafficLightManager, updateTrafficLights, destroyTrafficLightManager } from '../src/components/Scene3D/trafficLightManager.js';
import { initGateManager, updateGateMask, animateGates, destroyGateManager } from '../src/components/Scene3D/gateManager.js';

// Node 没有浏览器图片解码器，只去掉材质贴图引用，保留原模型节点、几何和动画
const bytes = readFileSync(new URL('../public/models/TY.glb', import.meta.url));
const end = 20 + bytes.readUInt32LE(12);
const json = JSON.parse(bytes.subarray(20, end).toString());
json.materials = json.materials.map(({ name }) => ({ name }));
const chunk = Buffer.from(JSON.stringify(json));
assert.ok(chunk.length <= end - 20);
bytes.fill(0x20, 20, end);
chunk.copy(bytes, 20);
const { scene, animations } = await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), ''
);
const mesh = name => scene.getObjectByName(name);

test('0x3001 按 H、L 排列，秒数变化不影响灯色', () => {
    const H = ['005', '009', '011', '008', '004'];
    const L = ['006', '010', '007', '003', '001'];
    for (const suffix of ['', '_L', '_Hong', '_Lv', '_Huang']) {
        assert.equal(mesh('MD_HongLvDeng' + suffix + '002'), undefined);
    }
    assert.equal(json.nodes.filter(node => /^MD_HongLvDeng\d{3}$/.test(node.name)).length, 10);
    assert.ok(mesh('ganzi002'));
    const original = mesh('MD_HongLvDeng_Hong005').material;
    function check(ids, code) {
        for (const id of ids) {
            for (const [i, name] of ['Hong', 'Lv', 'Huang'].entries()) {
                const lamp = mesh('MD_HongLvDeng_' + name + id);
                assert.equal(lamp.material.color.getHex(), code === i + 1 ? [0xff2418, 0x00ff55, 0xffcc00][i] : 0x24272b);
            }
        }
    }
    updateTrafficLights([{color: 1}, {color: 2}]);
    assert.ok(initTrafficLightManager(scene));
    check(H, 1);
    check(L, 2);
    for (const [h, l] of [[1, 3], [2, 1], [3, 1], [0, 0]]) {
        updateTrafficLights([{color: h, remaining: 2}, {color: l, remaining: 1}]);
        check(H, h);
        check(L, l);
    }
    destroyTrafficLightManager();
    assert.equal(mesh('MD_HongLvDeng_Hong005').material, original);
    assert.ok(initTrafficLightManager(scene));
    updateTrafficLights([{color: 2}, {color: 1}]);
    check(H, 2);
    check(L, 1);
    destroyTrafficLightManager();
});

test('0x3002 停车场双杆、高架单杆、全抬、反向和重新加载', () => {
    const relay = [3, 15, 0, 0, 1, 1, 6, 2];
    const rods = relay.map((_, i) => mesh('ganzi00' + (i + 1)));
    const height = rod => new Box3().setFromObject(rod, true).getCenter(new Vector3()).y;
    const closed = rods.map(height);
    function check(mask) {
        rods.forEach((rod, i) => {
            const rise = height(rod) - closed[i];
            assert.ok(mask & (1 << relay[i]) ? rise > 0.08 : Math.abs(rise) < 0.001, rod.name + ' ' + rise);
        });
    }
    updateGateMask(1, 0);
    initGateManager(scene, animations);
    check(1);
    let now = 0;
    for (const mask of [2, 4, 8, 64, 32768, 0x804f, 1, 0]) {
        updateGateMask(mask, now);
        updateGateMask(mask, now + 400);
        now += 1000;
        animateGates(now);
        check(mask);
    }
    updateGateMask(1, now);
    animateGates(now + 500);
    const angle = rods[2].rotation.x;
    assert.ok(angle > 0.7 && angle < 0.9);
    updateGateMask(0, now + 500);
    assert.equal(rods[2].rotation.x, angle);
    animateGates(now + 1000);
    updateGateMask(0x4001, now + 1000);
    animateGates(now + 2000);
    check(0);
    destroyGateManager();
});
