import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reactive, computed } from 'vue';
import { dashboardReading, speedMagnitude } from '../src/utils/dashboardReading.js';
import { LOGICAL_DIMENSIONS, vehicleToMapPercent } from '../src/utils/coordinateTransform.js';

function car(speed, x) {
    return {
        connection: { isOnline: true },
        state: { timestamp: 1, speed, position: { x, y: 2 }, gear: 'D' }
    };
}

test('1 号停车，2 号行驶，两车仪表和定位点各自独立', () => {
    const cars = reactive(new Map([[1, car(0, 1)], [2, car(0.5, 4)]]));
    const first = computed(() => dashboardReading(cars, 1));
    assert.equal(first.value.speed, 0);
    cars.set(2, car(0.56, 4.2));
    assert.equal(first.value.speed, 0);
    assert.equal(first.value.position.x, 1);
    assert.equal(dashboardReading(cars, 2).speed, 0.56);
    cars.get(1).state.speed = 0.35;
    assert.equal(first.value.speed, 0.35);
    cars.get(1).connection.isOnline = false;
    assert.equal(first.value.speed, null);
    assert.equal(first.value.position, null);
    cars.get(1).state.timestamp = null;
    cars.get(1).connection.isOnline = true;
    assert.equal(first.value.speed, null);
    assert.equal(dashboardReading(cars, 3).position, null);
});

test('车速取大小，倒车有读数，大于 1 m/s 不截断', () => {
    assert.equal(speedMagnitude(-0.21), 0.21);
    assert.equal(speedMagnitude(1.18), 1.18);
    assert.equal(speedMagnitude(NaN), 0);
});

test('太原小地图每像素一厘米，坐标从左下角起算', () => {
    const png = readFileSync(new URL('../public/Image/ty-minimap.png', import.meta.url));
    const { width, depth } = LOGICAL_DIMENSIONS;
    assert.equal(png.readUInt32BE(16), Math.round(width * 100));
    assert.equal(png.readUInt32BE(20), Math.round(depth * 100));
    for (const x of [0, 0.5, 1]) {
        for (const y of [0, 0.5, 1]) {
            assert.deepEqual(vehicleToMapPercent(x * width, y * depth), { x: x * 100, y: 100 - y * 100 });
        }
    }
    for (const [y, row] of [[3.73447, 115], [3.375833, 150]]) {
        const point = vehicleToMapPercent(4.55386, y);
        assert.equal(Math.round(point.x * 588 / 100), 455);
        assert.equal(Math.round(point.y * 488 / 100), row);
    }
});
