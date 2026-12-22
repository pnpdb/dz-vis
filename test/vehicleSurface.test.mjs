import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3, DoubleSide, Group, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getSandboxReferences } from '../src/components/Scene3D/sandboxModel.js';
import { alignVehicleSurface } from '../src/components/Scene3D/vehicleSurface.js';

async function load(name) {
    const file = readFileSync(new URL('../public/models/' + name + '.glb', import.meta.url));
    const end = 20 + file.readUInt32LE(12);
    const json = JSON.parse(file.subarray(20, end));
    json.materials = json.materials.map(({ name }) => ({ name }));
    file.fill(32, 20, end);
    Buffer.from(JSON.stringify(json)).copy(file, 20);
    return (await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.length), '')).scene;
}

const sandbox = await load('TY');
sandbox.scale.setScalar(4);
sandbox.position.set(0, 0.35, 2.34);
const { innerBounds, roadBounds } = getSandboxReferences(sandbox);
const ground = roadBounds.max.y;
const deck = sandbox.getObjectByName('Line199');
deck.material.side = DoubleSide;
const ray = new Raycaster();
ray.ray.direction.set(0, -1, 0);

const car = await load('car');
car.rotation.x = -Math.PI / 2;
car.updateMatrixWorld(true);
const bottom = new Box3().setFromObject(car, true).min.y;
const tires = [];
car.traverse(mesh => {
    if (!mesh.isMesh) return;
    const box = new Box3().setFromObject(mesh, true);
    if (box.min.y > bottom + 0.001) return;
    const contact = box.getCenter(new Vector3());
    contact.y = box.min.y;
    tires.push({ mesh, contact: mesh.worldToLocal(contact) });
});
assert.equal(tires.length, 4);
const model = new Group();
model.add(car);
sandbox.add(model);

function route(id) {
    const file = new URL('../public/routes/' + id + '.txt', import.meta.url);
    const size = innerBounds.getSize(new Vector3());
    return readFileSync(file, 'utf8').trim().split(/\r?\n/).map(row => {
        const [x, y, h] = row.split(',').map(Number);
        return {
            x: innerBounds.min.x + (x - 0.13) * size.x / 5.88,
            z: innerBounds.max.z - (y - 0.13) * size.z / 4.88,
            elevationZ: h * 0.375 / 0.302,
            multiLidar: true,
        };
    });
}

test('双向回放太原高架和地面道路，独立从世界坐标检查轮底接地点', () => {
    let maxGap = 0, maxStep = 0, count = 0;
    for (let id = 0; id <= 63; id++) {
        const points = route(id);
        const high = (id >= 44 && id <= 50) || (id >= 54 && id <= 59);
        let last;
        for (const [i, p] of points.entries()) {
            const prev = points[i - 1] ?? p;
            const next = points[i + 1] ?? p;
            const yaw = Math.atan2(prev.z - next.z, next.x - prev.x);
            model.position.set(p.x + 0.065 * Math.cos(yaw), 0, p.z - 0.065 * Math.sin(yaw));
            model.rotation.y = yaw - Math.PI / 2;
            alignVehicleSurface(model, sandbox, bottom, p, 0.2);
            model.updateMatrixWorld(true);
            const height = model.position.y + bottom - ground;
            if (!high) assert.ok(Math.abs(height) < 1e-6, '地面路段 ' + id);
            if (p.elevationZ > 0.36) assert.ok(height > 0.27);
            if (last != null) maxStep = Math.max(maxStep, Math.abs(height - last));
            last = height;
            for (const { mesh, contact } of tires) {
                const world = contact.clone().applyMatrix4(mesh.matrixWorld);
                ray.ray.origin.set(world.x, 3, world.z);
                const hit = high && ray.intersectObject(deck, false)[0];
                const floor = ground * 4 + sandbox.position.y;
                const gap = Math.abs(world.y - (hit ? Math.max(hit.point.y, floor) : floor)) / 4;
                maxGap = Math.max(maxGap, gap);
            }
            count++;
        }
    }
    console.log({ count, maxGap, maxStep });
    assert.ok(maxStep < 0.006);
    assert.ok(maxGap < 0.001);
});

test('同一位置可以走上下两层，桥上不直接套用实车高度，单线保持地面', () => {
    const p = route(48)[100];
    model.position.set(p.x, 0, p.z);
    alignVehicleSurface(model, sandbox, bottom, p, -0.2);
    assert.ok(Math.abs(model.position.y + bottom - ground - 0.302) < 0.001);
    assert.ok(Math.abs(model.rotation.x) < 1e-6);
    alignVehicleSurface(model, sandbox, bottom, { ...p, elevationZ: 0.02 });
    assert.ok(Math.abs(model.position.y + bottom - ground) < 1e-6);
    const ramp = route(50)[40];
    model.position.set(ramp.x, 0, ramp.z);
    model.rotation.y = -Math.PI / 2;
    alignVehicleSurface(model, sandbox, bottom, ramp);
    assert.ok(model.rotation.x < -0.2);
    alignVehicleSurface(model, sandbox, bottom, { ...ramp, multiLidar: false, elevationZ: 0 });
    assert.ok(Math.abs(model.position.y + bottom - ground) < 1e-6);
    assert.equal(model.rotation.x, 0);
});
