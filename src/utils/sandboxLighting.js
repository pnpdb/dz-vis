import { ref } from 'vue';
import { SANDBOX_LIGHTING_PROTOCOL } from '../constants/messageTypes.js';

// 太原板上的三路照明低电平点亮，手动抬杆高电平有效。
function encode({ barrier, ambient, building, street }) {
    return {
        barrier: barrier ? SANDBOX_LIGHTING_PROTOCOL.STATUS_ON : SANDBOX_LIGHTING_PROTOCOL.STATUS_OFF,
        ambient: ambient ? 0 : 1,
        building: building ? 0 : 1,
        street: street ? 0 : 1,
    };
}

export function createSandboxLighting(send, warn) {
    const lightSettings = ref({ barrier: false, ambient: true, building: true, street: true });
    let lastSent = { ...lightSettings.value };
    let queue = Promise.resolve();
    let synchronized = false;
    const pending = new Map();

    // 每次只合入一个变更，失败的抬杆请求不能混入随后的照明指令。
    function enqueueLightingUpdate(key, enabled) {
        const change = { enabled };
        pending.set(key, change);
        queue = queue.then(async () => {
            const next = { ...lastSent, [key]: enabled };
            try {
                await send(encode(next));
                lastSent = next;
                synchronized = true;
            } catch {
                warn(key === 'barrier' ? '发送道闸控制指令失败' : '发送灯光控制指令失败');
            } finally {
                if (pending.get(key) === change) {
                    pending.delete(key);
                    lightSettings.value[key] = lastSent[key];
                }
            }
        });
        return queue;
    }

    // 连接通知和启动查询可能同时到达。首次成功后不在重连时重放道闸指令。
    function initialize() {
        queue = queue.then(async () => {
            if (synchronized) return;
            try {
                await send(encode(lastSent));
                synchronized = true;
            } catch {
                warn('沙盘灯光和道闸初始状态同步失败');
            }
        });
        return queue;
    }

    return { lightSettings, enqueueLightingUpdate, initialize };
}
