import { DoubleSide, MeshBasicMaterial } from 'three';

// 界面编号和 TCP 的发送顺序相反，模型按界面编号分组
const groups = [
    ['006', '010', '007', '003', '001'], // 0 东西 L
    ['005', '009', '011', '008', '004'], // 1 南北 H
];
const lenses = [
    { name: 'Hong', code: 1, on: 0xff2418 },
    { name: 'Lv', code: 2, on: 0x00ff55 },
    { name: 'Huang', code: 3, on: 0xffcc00 },
];
const off = 0x24272b;
const colors = [0, 0];
const bindings = [[], []];

function paint(group) {
    for (const { mesh, lens } of bindings[group]) {
        mesh.material.color.setHex(colors[group] === lens.code ? lens.on : off);
    }
}

export function initTrafficLightManager(model) {
    destroyTrafficLightManager();
    const missing = [];
    groups.forEach((ids, group) => {
        for (const id of ids) {
            for (const lens of lenses) {
                // 三块灯片和灯壳是同级节点，部分原材质还被其它灯共用
                const name = `MD_HongLvDeng_${lens.name}${id}`;
                const mesh = model.getObjectByName(name);
                if (!mesh?.isMesh) {
                    missing.push(name);
                    continue;
                }
                bindings[group].push({ mesh, original: mesh.material, lens });
                mesh.material = new MeshBasicMaterial({ color: off, side: DoubleSide, toneMapped: false });
            }
        }
        paint(group);
    });
    if (missing.length) console.warn('TY.glb 缺少灯片', missing);
    return !missing.length;
}

export function updateTrafficLightGroup(group, color) {
    if ((group !== 0 && group !== 1) || !Number.isInteger(color) || color < 0 || color > 3) return;
    if (colors[group] === color) return;
    colors[group] = color;
    paint(group);
}

// 0x3001 仍然带秒数，太原模型只显示颜色
export function updateTrafficLights(lights) {
    if (!Array.isArray(lights) || lights.length !== 2) return;
    updateTrafficLightGroup(1, lights[0]?.color);
    updateTrafficLightGroup(0, lights[1]?.color);
}

export function isInitialized() {
    return bindings.every(group => group.length > 0);
}

export function destroyTrafficLightManager() {
    for (const group of bindings) {
        for (const { mesh, original } of group) {
            mesh.material.dispose();
            mesh.material = original;
        }
        group.length = 0;
    }
}
