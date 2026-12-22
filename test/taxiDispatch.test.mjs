import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reactive } from 'vue';
import { sendAndObserve, withDeadline } from '../src/utils/taxiDispatch.js';

// 直接运行面板里的事件处理函数，用内存对象代替 Tauri、三维场景和网络
const source = readFileSync(new URL('../src/views/AutoDrive.vue', import.meta.url), 'utf8');
const actions = source.slice(source.indexOf('const callTaxi ='), source.indexOf('const startParking =')) +
    source.slice(source.indexOf('const clearDraft ='), source.indexOf('</script>'));
function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}
function panel(settings = Promise.resolve({})) {
    const pending = deferred();
    const trace = [];
    const carStore = reactive({
        taxiSubmitting: false, code: 1,
        taxi: { startCoords: { x: 1, z: 2 }, endCoords: { x: 3, z: 4 } },
        findNearestIdleVehicle(x, y, options) {
            this.options = options;
            return options.requireMultiLidar ? 2 : 1;
        },
        getVehicleNavigationStatus() { return { code: this.code }; },
        clearTaxiPoints() { this.taxi = {}; },
        addActiveTaxiRide() { trace.push('ride'); }
    });
    const env = {
        carStore, invoke: () => settings, withDeadline,
        sendAndObserve: (send, code) => sendAndObserve(send, code, 50),
        modelToVehicleCoordinates: (x, y) => ({ x, y }), mapPoint: (x, y) => ({ x, y }),
        socketManager: { generateOrderId: () => 'test',
            sendTaxiOrderToVehicle(...args) { carStore.sent = args; trace.push('send'); return pending.promise; } },
        Toast: { success() {}, info() {}, warning() { trace.push('warning'); }, error() { trace.push('error'); } },
        stopPointSelectionMode: () => trace.push('stop'),
        removeStartPointMarker: () => trace.push('start'),
        removeEndPointMarker: () => trace.push('end'),
        createTaxiMarkersForVehicle: () => trace.push('markers')
    };
    const handlers = new Function(...Object.keys(env), actions + '\nreturn { callTaxi, clearTaxiSelection };');
    return { ...handlers(...Object.values(env)), carStore, pending, trace };
}

test('高程阈值为零时，桥上起点或低坡终点都要求多线，发单保留确认时的精确坐标', async () => {
    for (const key of ['startCoords', 'endCoords']) {
        const p = panel(Promise.resolve({ elevation_z_threshold: 0 }));
        const point = p.carStore.taxi[key];
        point.map = { x: 0.5789554535603803, y: 0.5349889182799445 };
        point.elevationZ = key === 'startCoords' ? 0.3020241629191188 : 0.021;
        point.onDeck = key === 'endCoords';
        p.pending.resolve();
        await p.callTaxi();
        assert.equal(p.carStore.options.requireMultiLidar, true);
        assert.equal(p.carStore.sent[1], 2);
        const i = key === 'startCoords' ? 2 : 5;
        assert.deepEqual(p.carStore.sent.slice(i, i+3), [point.map.x, point.map.y, point.elevationZ]);
    }
});

test('清除按钮不受派单锁影响，配置未返回时清除不会发单', async () => {
    assert.doesNotMatch(source.match(/<button[^>]+@click="clearTaxiSelection"[^>]*>/)[0], /disabled/);
    const settings = deferred();
    const p = panel(settings.promise);
    const result = p.callTaxi();
    p.clearTaxiSelection();
    settings.resolve({});
    await result;
    assert.deepEqual(p.trace, ['stop', 'start', 'end']);
    assert.equal(p.carStore.taxiSubmitting, false);
});

test('重复点击只发送一次，已发送后清除不取消订单', async () => {
    const p = panel();
    const result = p.callTaxi();
    await p.callTaxi();
    await new Promise(setImmediate);
    p.clearTaxiSelection();
    assert.deepEqual(p.carStore.taxi, {});
    p.pending.resolve();
    await result;
    assert.deepEqual(p.trace, ['send', 'stop', 'start', 'end', 'ride', 'markers']);
    assert.equal(p.carStore.taxiSubmitting, false);
});

for (const code of [3, 9, 4, 10]) {
    test('后台未返回，车辆上报 ' + code + ' 可以解除派单锁', async () => {
        const p = panel();
        const result = p.callTaxi();
        await new Promise(setImmediate);
        p.carStore.code = code;
        await result;
        assert.equal(p.carStore.taxiSubmitting, false);
        assert.equal(p.trace.includes('ride'), code !== 10);
        assert.deepEqual(p.carStore.taxi, {});
    });
}

test('无确认时提示并解锁，迟到结果不清除新坐标', async () => {
    const p = panel();
    await p.callTaxi();
    assert.equal(p.carStore.taxiSubmitting, false);
    assert.ok(p.carStore.taxi.startCoords);
    p.carStore.taxi = { startCoords: { x: 8 } };
    p.pending.resolve();
    p.carStore.code = 3;
    await new Promise(setImmediate);
    assert.equal(p.carStore.taxi.startCoords.x, 8);
    assert.deepEqual(p.trace, ['send', 'warning']);
});

test('发送失败和设置超时均解锁并保留选点', async () => {
    await assert.rejects(sendAndObserve(async () => { throw Error('offline'); }, () => 1), /offline/);
    assert.equal(await withDeadline(new Promise(() => {}), 5, null), null);
    const p = panel(Promise.resolve(null));
    await p.callTaxi();
    assert.equal(p.carStore.taxiSubmitting, false);
    assert.ok(p.carStore.taxi.startCoords);
    assert.deepEqual(p.trace, ['warning']);
});
