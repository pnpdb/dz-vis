import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reactive, watch } from 'vue';
import { withDeadline } from '../src/utils/taxiDispatch.js';

const source = readFileSync(new URL('../src/views/AutoDrive.vue', import.meta.url), 'utf8');
const action = source.slice(source.indexOf('const startParking ='), source.indexOf('const pickupCar ='));
function panel(code) {
    const trace = [];
    const store = reactive({
        code, online: true, carList: [], parkingRequests: new Set(),
        getVehicleNavigationStatus() { return { code: this.code }; },
        getActiveTaxiRide() { return this.ride; },
        isParkingSlotOccupied() { return false; }
    });
    const env = {
        watch, carStore: store, parking: { value: { car: 1, slotId: 2 } },
        withDeadline: (task, ms, fallback) => withDeadline(task, 50, fallback),
        socketManager: {
            isVehicleConnected: () => store.online,
            async sendAvpParking(car, slot) { trace.push(['send', car, slot]); }
        },
        Toast: Object.fromEntries(['success','error','warning'].map(kind => [kind, text => trace.push([kind, text])]))
    };
    const start = new Function(...Object.keys(env), action + '\nreturn startParking;')(...Object.values(env));
    return { trace, store, start };
}

test('打车各阶段忽略泊车，送客后不自动补发', async () => {
    for (const code of [3, 9, 4, 10]) {
        const p = panel(code);
        await p.start();
        p.store.code = 1;
        assert.deepEqual(p.trace, [['warning', '1号车正在执行接送客任务，本次泊车请求已忽略']]);
        assert.equal(p.store.parkingRequests.size, 0);
    }
});
test('接单前后的空闲帧不能插入泊车，其他车辆不受影响', async () => {
    const p = panel(1);
    p.store.dispatchingVehicleId = 1;
    await p.start();
    p.store.dispatchingVehicleId = 2;
    p.store.ride = {timestamp: Date.now()};
    await p.start();
    assert.deepEqual(p.trace.map(r => r[0]), ['warning', 'warning']);
    p.store.ride = null;
    const pending = p.start();
    assert.deepEqual(p.trace.at(-1), ['send', 1, 2]);
    p.store.code = 7;
    await pending;
    assert.equal(p.trace.at(-1)[0], 'success');
});
test('仅发送一次，短暂状态 0 后收到泊车状态才确认成功', async () => {
    const p = panel(2);
    const pending = p.start();
    await p.start();
    p.store.code = 0;
    assert.deepEqual(p.trace.map(r => r[0]), ['send','warning']);
    p.store.code = 13;
    await pending;
    assert.equal(p.trace.at(-1)[0], 'success');
    assert.equal(p.store.parkingRequests.size, 0);
});
test('车辆离线、超时或其他任务都不提示泊车成功', async () => {
    for (const mode of ['offline', 'timeout', 'taxi']) {
        const p = panel(1);
        const pending = p.start();
        if (mode === 'offline') p.store.online = false;
        if (mode === 'taxi') p.store.code = 3;
        await pending;
        p.store.code = 7;
        assert.deepEqual(p.trace.map(r => r[0]), ['send','warning']);
        assert.equal(p.store.parkingRequests.size, 0);
    }
});

const router = readFileSync(new URL('../src/router/index.js', import.meta.url), 'utf8');
const guard = router.slice(router.indexOf('router.beforeEach('),router.indexOf('export default router'));
test('平行驾驶按后台连接和选择的车号发送，忽略过期缓存', async () => {
    for (const connected of [true, false]) {
        let enter;
        const calls = [];
        const store = {
            selectedCarId: 1, sandboxConnected: !connected, isVehicleOnline: id => id === 2,
            setSandboxConnected(value) { this.sandboxConnected = value; },
            setVehicleReady() {}, isManualCameraEnabled: () => true
        };
        const env = {
            router: { beforeEach(fn) { enter = fn; } }, useCarStore: () => store,
            invoke: async (cmd, arg) => { calls.push([cmd, arg]); return connected; },
            Toast: { warning: reason => calls.push(reason) }
        };
        new Function(...Object.keys(env), guard)(...Object.values(env));
        await enter({name:'ParallelDriving',query:{vehicleId:'2'}}, {}, result => calls.push(result));
        assert.equal(store.sandboxConnected, connected);
        assert.deepEqual(calls, [['is_sandbox_connected', undefined],
            connected ? ['send_sandbox_control', {vehicleId:2}] : '沙盘服务离线',
            connected ? undefined : false]);
    }
});
