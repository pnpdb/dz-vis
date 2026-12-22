import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three';
import { getSandboxReferences } from '../src/components/Scene3D/sandboxModel.js';
import { mapPoint, parkingSlotAt, setCoordinateOffset, updateSandboxBounds, worksPayload } from '../src/utils/coordinateTransform.js';

const bytes = readFileSync(new URL('../public/models/TY.glb', import.meta.url));
const end = 20 + bytes.readUInt32LE(12);
const json = JSON.parse(bytes.subarray(20, end));
json.materials = json.materials.map(({ name, doubleSided }) => ({ name, doubleSided }));
bytes.fill(32, 20, end);
Buffer.from(JSON.stringify(json)).copy(bytes, 20);
const sandbox = (await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '')).scene;
sandbox.scale.setScalar(4);
sandbox.position.set(0, .35, 2.34);
const { innerBounds, roadBounds } = getSandboxReferences(sandbox);
updateSandboxBounds(innerBounds);
setCoordinateOffset(-.13, -.13);
const source = readFileSync(new URL('../src/components/Scene3D/index.js', import.meta.url), 'utf8');
const camera = new PerspectiveCamera(55, 1.6, .01, 1000);
const rect = { left: 84, top: 31, width: 1440, height: 900 };
const env = { models: new Map([['sandbox', sandbox]]), camera, mouse: new Vector2(), raycaster: new Raycaster(),
    Vector3, Plane, getSandboxReferences, renderer: { domElement: { getBoundingClientRect: () => rect } } };
const pick = new Function(...Object.keys(env), source.slice(source.indexOf('function roadHit('), source.indexOf('let pickedDeck')) + 'return roadHit;')(...Object.values(env));

test('实际模型缩放和平移后，图标、车位和施工消息仍对应同一位置', () => {
    const size = innerBounds.getSize(new Vector3());
    for (const [x, y, slot, deck] of [[4.68386, 3.86447, 1, false], [4.68386, 3.505833, 2, false],
        [.57895545, .53498892, 0, true], [3.575, 2.294, 0, false], [4.99, 4.788, 0, true]]) {
        const p = new Vector3(innerBounds.min.x+(x-.13)*size.x/5.88, roadBounds.max.y, innerBounds.max.z-(y-.13)*size.z/4.88);
        const world = sandbox.localToWorld(p);
        if (deck) {
            const ray = new Raycaster(world.clone().add(new Vector3(0, 10, 0)), new Vector3(0,-1,0));
            world.copy(ray.intersectObject(sandbox.getObjectByName('Line199'))[0].point);
        }
        for (const zoom of [1, 3, 6]) {
            camera.zoom = zoom;
            camera.position.copy(world).add(new Vector3(1.2, 8, 2.1));
            camera.lookAt(world.clone().add(new Vector3(.3,0,.1)));
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld();
            const v = world.clone().project(camera);
            const hit = pick(rect.left+(v.x+1)*rect.width/2, rect.top+(1-v.y)*rect.height/2, !!slot);
            assert.equal(hit.elevated, deck);
            const local = sandbox.worldToLocal(hit.point);
            const map = mapPoint(local.x,local.z);
            assert.ok(Math.hypot(map.x-x,map.y-y) < 1e-6);
            if (slot) assert.equal(parkingSlotAt(local.x, local.z), slot);
            const elevationZ = Math.max(0, local.y-roadBounds.max.y);
            assert.deepEqual(worksPayload([{ id: 1, map, elevationZ }]), [{ id: 1, x: map.x, z: map.y, elevationZ }]);
        }
    }
});
