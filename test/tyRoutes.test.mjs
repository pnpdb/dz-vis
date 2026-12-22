import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function read(name) {
    return readFileSync(new URL('../public/routes/' + name + '.txt', import.meta.url), 'utf8')
        .trim().split(/\r?\n/).map(row => row.split(',').slice(0, 3).map(Number));
}
const routes = Array.from({ length: 64 }, (_, id) => read(id));

test('太原各路段和三个巡游文件连续，只有桥面及坡道升高', () => {
    for (const id of [...routes.keys(), 253, 254]) {
        const points = routes[id] ?? read(id);
        const bridge = (id >= 44 && id <= 50) || (id >= 54 && id <= 59) || id === 253 || id === 254;
        assert.equal(points.some(p => p[2] > 0.05), bridge, String(id));
        for (const [i, p] of points.entries()) {
            assert.ok(p.every(Number.isFinite) && p[2] >= 0 && p[2] <= 0.31);
            if (i) assert.ok(Math.hypot(...p.map((x, k) => x - points[i - 1][k])) <= 0.05);
        }
        if (!id || id === 253 || id === 254) assert.deepEqual(points.at(-1), points[0]);
    }
});

test('回放收到的路段编号，逐个检查接缝', () => {
    for (const ids of [
        [5,6,7,8,9,10,36,23,24,25,26,37,38],
        [31,5,6,7,8,9,10,11,12,13,14,1],
        [14,1,2,3,15,16,17,18,19,20,21,34,12,13,14],
        [1,2,3,4,5,6],
        [37,38,39,40,42,21,34,12,13,14,1,2,3,15,16,17,18,19,20,21,22,23,24,25,26,37],
        [51,1,2,3,4,5,6,7,8,9,10,36,23,63,44,45,46,47,48,49,50,51],
        [53,54,55,56,57,58,59],
    ]) {
        for (let i = 1; i < ids.length; ++i) {
            assert.deepEqual(routes[ids[i - 1]].at(-1), routes[ids[i]][0], ids.slice(i - 1, i + 1).join(' → '));
        }
    }
});
test('3 号车沿 B 到 A 方向过桥，2 号车沿 A 到 B 方向过桥', () => {
    for (const [file, first, last] of [[253, 54, 59], [254, 44, 50]]) {
        const path = read(file);
        const bridge = routes.slice(first, last + 1).flatMap((r, i) => i ? r.slice(1) : r);
        const start = path.findIndex(p => p.every((x, k) => x === bridge[0][k]));
        assert.ok(start >= 0);
        assert.deepEqual(path.slice(start, start + bridge.length), bridge);
        assert.ok(path.slice(0, start).concat(path.slice(start + bridge.length)).every(p => p[2] === 0));
    }
    assert.deepEqual(read(253)[0], read(254)[0]);
});
