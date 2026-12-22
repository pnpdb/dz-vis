// 键为太原 COM1 的实际输出号，停车场每路带两根杆
const rodsByRelay = {
    0: ['ganzi003', 'ganzi004'], // 停车场内侧
    1: ['ganzi005', 'ganzi006'], // 停车场外侧
    2: ['ganzi008'],            // 南侧 A 上坡
    15: ['ganzi002'],           // 南侧 A 下坡
    6: ['ganzi007'],            // 北侧 B 上坡
    3: ['ganzi001'],            // 北侧 B 下坡
};

const rods = [];
let lastMask = null;

function pose(rod, time) {
    rod.time = time;
    rod.mesh.quaternion.fromArray(rod.rotation.evaluate(time));
}

export function initGateManager(model, animations) {
    destroyGateManager();
    const tracks = new Map(animations.flatMap(clip => clip.tracks.map(track => [track.name, track])));
    for (const [relay, names] of Object.entries(rodsByRelay)) {
        for (const name of names) {
            const mesh = model.getObjectByName(name);
            const track = tracks.get(name + '.quaternion');
            if (!mesh || !track) {
                console.warn('TY.glb 缺少杆件或旋转轨道', name);
                continue;
            }
            // Take 001 的 0、1、2 秒依次是落下、抬起、落下
            // 每根杆独立采样前半段，动作途中收到反向指令就从当前位置往回走
            const bit = 1 << relay;
            const time = lastMask & bit ? 1 : 0;
            const rod = { mesh, bit, rotation: track.createInterpolant(), target: time, updated: 0 };
            pose(rod, time);
            rods.push(rod);
        }
    }
}

export function updateGateMask(mask, now = performance.now()) {
    if (!Number.isInteger(mask) || mask < 0 || mask > 0xffff || (mask & ~0x804f)) return;
    if (lastMask === mask) return;
    animateGates(now);
    lastMask = mask;
    for (const rod of rods) {
        rod.target = mask & rod.bit ? 1 : 0;
        rod.updated = now;
    }
}

export function animateGates(now) {
    for (const rod of rods) {
        if (rod.time === rod.target || now <= rod.updated) continue;
        const delta = (now - rod.updated) / 1000;
        pose(rod, rod.target ? Math.min(1, rod.time + delta) : Math.max(0, rod.time - delta));
        rod.updated = now;
    }
}

export function destroyGateManager() {
    rods.length = 0;
}
