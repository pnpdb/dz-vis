import { shallowRef } from 'vue';

export const tidalStatus = shallowRef(null);

export function updateTidalStatus(value) {
    if (![0, 1].includes(value?.direction) || ![0, 1, 2].includes(value.phase) ||
        !Number.isInteger(value.waiting) || value.waiting < 0 || value.waiting > 255) return;
    tidalStatus.value = { ...value, received: performance.now() };
}
