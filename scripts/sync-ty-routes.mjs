// 在 dz-vis 下运行 node scripts/sync-ty-routes.mjs [naviPointPath 目录]
// 保留车端的 XY、航向和编号，仅在显示副本中补入模型路面高度
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DoubleSide, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getSandboxReferences } from '../src/components/Scene3D/sandboxModel.js';
import { LOGICAL_DIMENSIONS } from '../src/utils/coordinateTransform.js';

const source = resolve(process.argv[2] ?? '../ty_maps/mid360-104/naviPointPath');
const file = readFileSync('public/models/TY.glb');
const end = 20 + file.readUInt32LE(12);
const json = JSON.parse(file.subarray(20, end));
json.materials = json.materials.map(({ name }) => ({ name }));
file.fill(32, 20, end);
Buffer.from(JSON.stringify(json)).copy(file, 20);
const { scene } = await new GLTFLoader().parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.length), ''
);
const { innerBounds, roadBounds } = getSandboxReferences(scene);
const size = innerBounds.getSize(new Vector3());
const deck = scene.getObjectByName('Line199');
deck.material.side = DoubleSide;
const ray = new Raycaster();
ray.ray.direction.set(0, -1, 0);
function height(x, y) {
    ray.ray.origin.set(
        innerBounds.min.x + (x - 0.13) * size.x / LOGICAL_DIMENSIONS.width,
        1,
        innerBounds.max.z - (y - 0.13) * size.z / LOGICAL_DIMENSIONS.depth
    );
    const hit = ray.intersectObject(deck, false)[0];
    return hit ? Math.max(0, hit.point.y - roadBounds.max.y) : 0;
}

const routes = new Map();
for (let id = 1; id <= 63; id++) {
    const rows = readFileSync(resolve(source, 'map', id + '.txt'), 'utf8').trim().split(/\r?\n/);
    const upper = (id >= 44 && id <= 50) || (id >= 54 && id <= 59);
    const points = rows.map(row => {
        const fields = row.split(',');
        const [x, y] = fields.map(Number);
        if (fields.length < 7 || !Number.isFinite(x + y)) throw Error('路段格式错误 ' + id);
        fields[2] = (upper ? height(x, y) : 0).toFixed(6);
        return fields.join(',');
    });
    routes.set(id, points.join('\n') + '\n');
}
// [0] 表示车辆自己的巡游文件，253 和 254 只在界面内部使用
routes.set(0, readFileSync('../dzrobot-humble-shapan-20260518/src/naviPointPath/mapping.txt', 'utf8'));
const xy = row => row.split(',').slice(0, 2).map(Number).join(',');
function addCruise(id, file, from, to) {
    const cruise = readFileSync(file, 'utf8').trim().split(/\r?\n/);
    // 整段匹配，桥下相同 XY 的点保留地面高度
    const bridge = [];
    for (let n = from; n <= to; n++) {
        bridge.push(...routes.get(n).trim().split('\n').slice(n === from ? 0 : 1));
    }
    const first = cruise.findIndex((row, i) => xy(row) === xy(bridge[0]) &&
        bridge.every((b, j) => cruise[i + j] && xy(cruise[i + j]) === xy(b)));
    if (first < 0) throw Error(`巡游线路已变更，请核对 ${from} 至 ${to} 号高架段`);
    cruise.splice(first, bridge.length, ...bridge);
    routes.set(id, cruise.join('\n') + '\n');
}
addCruise(254, resolve(source, 'mapping.txt'), 44, 50);
addCruise(253, resolve(process.argv[3] ?? '../ty_maps/mid360-105/mapping.txt'), 54, 59);
for (const [id, text] of routes) writeFileSync('public/routes/' + id + '.txt', text);
