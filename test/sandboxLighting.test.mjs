import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSandboxLighting } from '../src/utils/sandboxLighting.js';

const defaults = { barrier: 0, ambient: 0, building: 0, street: 0 };

test('启动查询和连接事件共用一次初始化，手动抬杆关闭，三组灯点亮', async () => {
    const frames = [];
    const control = createSandboxLighting(data => frames.push(data), assert.fail);
    assert.deepEqual(control.lightSettings.value, { barrier: false, ambient: true, building: true, street: true });
    assert.equal(frames.length, 0);
    await Promise.all([control.initialize(), control.initialize()]);
    assert.deepEqual(frames, [defaults]);
});

test('启动时操作滑块按顺序生效，重连不覆盖手动设置或重发抬杆', async () => {
    const frames = [];
    const control = createSandboxLighting(data => frames.push(data), assert.fail);
    const { lightSettings, enqueueLightingUpdate, initialize } = control;
    initialize();
    lightSettings.value.street = false;
    enqueueLightingUpdate('street', false);
    lightSettings.value.barrier = true;
    await enqueueLightingUpdate('barrier', true);
    await initialize();
    assert.deepEqual(frames, [defaults, { ...defaults, street: 1 }, { ...defaults, street: 1, barrier: 1 }]);
    assert.deepEqual(lightSettings.value, { barrier: true, ambient: true, building: true, street: false });
});

test('初始化发送失败可重试，抬杆失败不会被其他灯光操作带出', async () => {
    const frames = [];
    const warnings = [];
    const control = createSandboxLighting(async data => {
        frames.push(data);
        if (frames.length === 1 || data.barrier) throw Error('offline');
    }, message => warnings.push(message));
    await control.initialize();
    await control.initialize();
    control.lightSettings.value.barrier = true;
    control.enqueueLightingUpdate('barrier', true);
    control.enqueueLightingUpdate('ambient', false);
    await control.enqueueLightingUpdate('building', false);
    assert.equal(warnings.length, 2);
    assert.equal(control.lightSettings.value.barrier, false);
    assert.deepEqual(frames, [defaults, defaults, { ...defaults, barrier: 1 },
        { ...defaults, ambient: 1 }, { ...defaults, ambient: 1, building: 1 }]);
});
