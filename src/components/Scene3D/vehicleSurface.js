import { Box3, DoubleSide, MathUtils, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { getSandboxReferences } from './sandboxModel.js';

const surfaces = new WeakMap();
const onBridge = new WeakSet();
const suspensions = new WeakMap();

// car.glb 转正后车头指向局部 -Z，前后轮轴距 15 cm，轮距 11.12 cm
const frontZ = -0.080;
const rearZ = 0.070;
const halfTrack = 0.0556;
const wheelOffsets = [
    [-halfTrack, frontZ], [halfTrack, frontZ],
    [-halfTrack, rearZ], [halfTrack, rearZ],
];

// 只移动每辆车自己的车轮，保留网格原点，回到平路后不累积偏移
function getSuspension(model) {
    if (!suspensions.has(model)) {
        model.updateWorldMatrix(true, true);
        const wheels = ['empty_3', 'empty_5', 'empty_2', 'empty_4'].map(name => {
            const mesh = model.getObjectByName(name);
            if (!mesh?.isMesh) return null;
            const up = new Vector3(0, 1, 0).transformDirection(model.matrixWorld);
            up.transformDirection(mesh.parent.matrixWorld.clone().invert());
            return { mesh, origin: mesh.position.clone(), up };
        });
        suspensions.set(model, wheels);
    }
    return suspensions.get(model);
}

function getSurface(sandbox) {
    if (surfaces.has(sandbox)) return surfaces.get(sandbox);
    const ground = getSandboxReferences(sandbox).roadBounds.max.y;
    const source = sandbox.getObjectByName('Line199');
    if (!source?.isMesh) return null;

    // 射线和车辆都在沙盘局部坐标系内，不受场景平移、旋转和缩放影响
    // 只检测路面，避免采到收费站、道闸、护栏或车身
    source.updateWorldMatrix(true, false);
    const deck = new Mesh(source.geometry, new MeshBasicMaterial({ side: DoubleSide }));
    deck.matrixAutoUpdate = false;
    deck.matrix.copy(sandbox.matrixWorld).invert().multiply(source.matrixWorld);
    const top = new Box3().setFromObject(deck, true).max.y;
    const ray = new Raycaster();
    ray.ray.direction.set(0, -1, 0);
    const hits = [];
    const surface = {
        ground, top,
        height(x, z) {
            ray.ray.origin.set(x, top + 0.1, z);
            hits.length = 0;
            ray.intersectObject(deck, false, hits);
            return hits.length ? Math.max(ground, hits[0].point.y) : ground;
        }
    };
    surfaces.set(sandbox, surface);
    return surface;
}

// 调用前已设置模型的 X、Z 和航向，返回值只影响渲染
export function alignVehicleSurface(model, sandbox, bottom, position, pitch = 0) {
    const ground = getSandboxReferences(sandbox).roadBounds.max.y;
    const elevation = Number.isFinite(position.elevationZ) ? position.elevationZ : 0;
    const surface = position.multiLidar ? getSurface(sandbox) : null;
    const { x, z } = model.position;
    const yaw = model.rotation.y;
    const wheels = surface ? getSuspension(model) : suspensions.get(model);
    wheels?.forEach(w => w?.mesh.position.copy(w.origin));
    if (!surface) {
        onBridge.delete(model);
        model.position.y = ground - bottom + elevation;
        model.rotation.set(Number.isFinite(pitch) ? pitch : 0, yaw, 0, 'YXZ');
        return;
    }

    // 太原只有高架平段下方有通行道路。这里用实车高程区分楼层，坡脚则让前轮先接触坡面
    const center = surface.height(x, z);
    const upper = elevation > (onBridge.has(model) ? 0.08 : 0.15);
    model.rotation.set(0, yaw, 0, 'YXZ');
    model.position.y = ground - bottom;
    if (center >= surface.top - 0.005 && !upper) {
        onBridge.delete(model);
        return;
    }

    const wheel = new Vector3();
    const heights = [];
    const supports = [];
    // 倾斜后轮底的水平投影也会变。按新姿态重新落点，避免在弧形坡道上穿模
    for (let pass = 0; pass < 4; pass++) {
        for (let i = 0; i < wheelOffsets.length; i++) {
            const [side, along] = wheelOffsets[i];
            wheel.set(side, bottom, along).applyQuaternion(model.quaternion);
            let y = surface.height(x + wheel.x, z + wheel.z);
            // 最陡坡上轮底与车心的高差也不到 8 cm，超出说明该轮越过了网格边界
            if (Math.abs(y - center) > 0.08) y = center;
            heights[i] = y;
            supports[i] = y - wheel.y;
        }
        const [fl, fr, rl, rr] = heights;
        if (pass === 3 || (pass === 0 && Math.max(...heights) - Math.min(...heights) < 1e-7)) break;
        const tilt = Math.asin(MathUtils.clamp((fl + fr - rl - rr) / (2 * (rearZ - frontZ)), -0.5, 0.5));
        const bank = Math.asin(MathUtils.clamp((fr + rr - fl - rl) / (4 * halfTrack * Math.cos(tilt)), -0.5, 0.5));
        model.rotation.set(tilt, yaw, bank, 'YXZ');
    }
    // 弯坡上四个轮底不一定共面，车身取平均支撑高度，轮子各自补偿剩余的毫米级间隙
    model.position.y = supports.reduce((sum, y) => sum + y, 0) / supports.length;
    const vertical = Math.cos(model.rotation.x) * Math.cos(model.rotation.z);
    wheels.forEach((w, i) => {
        if (!w) return;
        const travel = (supports[i] - model.position.y) / vertical;
        w.mesh.position.addScaledVector(w.up, MathUtils.clamp(travel, -0.005, 0.005));
    });
    if (center > ground + 0.05) onBridge.add(model);
    else onBridge.delete(model);
}
