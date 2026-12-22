import { Mesh } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const prepared = new WeakSet();
const fixedReferences = new Set(['Rectangle160', 'Rectangle161', 'Rectangle163', 'Line199']);

// 射线拾取仍走原网格，合并后的副本只负责绘制
function skipPicking() {}

function simplifyGlass(model) {
    const glass = model.getObjectByName('Rectangle160')?.material;
    if (!(glass?.transmission > 0)) return;

    // 四周围挡共用这块薄玻璃，物理透射会让整个场景多画一遍
    glass.opacity = 1 - glass.transmission;
    glass.transmission = 0;
    glass.transparent = true;
    glass.depthWrite = false;
    glass.forceSinglePass = true;
    glass.needsUpdate = true;
}

function collectStaticMeshes(model, animations) {
    const animated = new Set(animations.flatMap(clip => clip.tracks.map(t => t.name.split('.')[0])));
    const groups = new Map();
    model.traverseVisible(mesh => {
        const { material, geometry } = mesh;
        if (!mesh.isMesh || mesh.children.length || mesh.isSkinnedMesh || mesh.isInstancedMesh ||
            mesh.morphTargetInfluences || !geometry?.index || geometry.groups.length ||
            !material || Array.isArray(material) || material.transparent || material.transmission ||
            mesh.matrixWorld.determinant() <= 0) return;

        for (let node = mesh; node !== model; node = node.parent) {
            if (animated.has(node.name) || fixedReferences.has(node.name) ||
                /^(ganzi|MD_HongLvDeng_(Hong|Huang|Lv))/.test(node.name)) return;
        }

        // 同材质的部件也可能缺少 UV 或顶点色，分开处理以保留贴图
        const layout = Object.keys(geometry.attributes).sort().join(',');
        const key = [material.id, layout, mesh.renderOrder, mesh.layers.mask].join(':');
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(mesh);
    });
    return groups;
}

export function prepareSandboxRendering(model, animations = []) {
    if (prepared.has(model)) return;
    prepared.add(model);
    simplifyGlass(model);
    model.updateWorldMatrix(true, true);
    const inverse = model.matrixWorld.clone().invert();

    for (const group of collectStaticMeshes(model, animations).values()) {
        if (group.length < 2) continue;
        const parts = [];
        try {
            for (const mesh of group) {
                const local = inverse.clone().multiply(mesh.matrixWorld);
                parts.push(mesh.geometry.clone().applyMatrix4(local));
            }
            const geometry = mergeGeometries(parts);
            if (!geometry) continue;
            const first = group[0];
            const batch = new Mesh(geometry, first.material);
            batch.name = 'TY_static_' + batch.id;
            batch.renderOrder = first.renderOrder;
            batch.layers.mask = first.layers.mask;
            batch.raycast = skipPicking;
            model.add(batch);
            for (const mesh of group) mesh.visible = false;
        } catch (error) {
            console.warn('静态网格合并失败，保留原网格', group[0].name, error);
        } finally {
            for (const part of parts) part.dispose();
        }
    }
}
