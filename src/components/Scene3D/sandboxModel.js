import { Box3, Matrix4 } from 'three';

export const SANDBOX_MODEL_URL = '/models/TY.glb';
export const SANDBOX_SCENE_SCALE = 4;

const sandboxReferences = new WeakMap();

export function getSandboxReferences(model) {
    let references = sandboxReferences.get(model);
    if (!references) {
        const innerFloor = model.getObjectByName('Rectangle161');
        const roadMesh = model.getObjectByName('Rectangle163');
        if (!innerFloor?.isMesh || !roadMesh?.isMesh) {
            throw new Error('TY.glb 缺少围挡内沿或道路基准网格');
        }

        model.updateWorldMatrix(true, true);
        const worldToModel = new Matrix4().copy(model.matrixWorld).invert();
        references = {
            innerBounds: new Box3().setFromObject(innerFloor, true).applyMatrix4(worldToModel),
            roadBounds: new Box3().setFromObject(roadMesh, true).applyMatrix4(worldToModel),
            modelBounds: new Box3().setFromObject(model, true).applyMatrix4(worldToModel),
            roadMesh
        };
        sandboxReferences.set(model, references);
    }
    return references;
}
