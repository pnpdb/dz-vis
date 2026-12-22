import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TOUCH, PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { preventPageZoom, bindTouchSelection, bindSceneGestures } from '../src/utils/touchGestures.js';

function surface() {
    const view = new EventTarget();
    const canvas = Object.assign(new EventTarget(), {
        matches: selector => selector === '[data-scene3d-canvas]',
        clientHeight: 900, clientWidth: 1600, style: {},
        getRootNode: () => view,
        setPointerCapture() {}, releasePointerCapture() {},
    });
    const dispose = preventPageZoom(view);
    function emit(type, count, target = canvas, ctrlKey = false) {
        const event = new Event(type, { cancelable: true });
        Object.defineProperty(event, 'target', { value: target });
        Object.assign(event, { touches: Array(count), ctrlKey });
        view.dispatchEvent(event);
        return event.defaultPrevented;
    }
    return { view, canvas, emit, dispose };
}

test('画布拦截原生手势，列表保留单指滚动，Ctrl 滚轮不缩放页面', () => {
    const { emit, dispose } = surface();
    for (const type of ['touchstart', 'touchmove']) {
        assert.equal(emit(type, 1), true);
        assert.equal(emit(type, 1, {}), false);
        assert.equal(emit(type, 2, {}), true);
    }
    assert.equal(emit('wheel', 0, {}), false);
    assert.equal(emit('wheel', 0, {}, true), true);
    assert.equal(emit('gesturestart', 0), true);
    dispose();
    assert.equal(emit('gesturestart', 0), false);
});

test('第二指落在画布外、触摸取消或窗口失焦都不提交，下一次单指仍可选点', () => {
    const { view, canvas, emit, dispose } = surface();
    const trace = [];
    const release = bindTouchSelection(view, canvas, Object.fromEntries(
        ['start', 'move', 'end', 'cancel'].map(key => [key, () => trace.push(key)])
    ));
    emit('touchstart', 1);
    emit('touchstart', 2, {});
    emit('touchend', 1);
    emit('touchend', 0);
    emit('touchstart', 1);
    emit('touchcancel', 0);
    emit('touchstart', 1);
    emit('blur', 0);
    emit('touchstart', 1);
    emit('touchmove', 1);
    emit('touchend', 0);
    release();
    emit('touchstart', 1);
    assert.deepEqual(trace, ['start', 'cancel', 'start', 'cancel', 'start', 'cancel', 'start', 'move', 'end']);
    dispose();
});

test('OrbitControls 单指旋转、双指捏合和平移，松手后保留原有鼠标操作', () => {
    const { view, canvas, dispose } = surface();
    const camera = new PerspectiveCamera(21, 16 / 9, 0.1, 1000);
    camera.position.set(0, 40, 50);
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.touches.ONE = TOUCH.ROTATE;
    controls.touches.TWO = TOUCH.DOLLY_PAN;
    const release = bindSceneGestures(view, canvas, controls);
    function send(type, id, x, mouse = false) {
        const event = Object.assign(new Event(type, { cancelable: true }), {
            pointerType: mouse ? 'mouse' : 'touch', pointerId: id, pageX: x, pageY: 300,
            clientX: x, clientY: 300, button: 1, deltaMode: 0, deltaY: -100,
        });
        Object.defineProperty(event, 'target', { value: canvas });
        view.dispatchEvent(event);
        canvas.dispatchEvent(event);
    }
    send('pointerdown', 1, 300);
    send('pointermove', 1, 350);
    assert.ok(Math.abs(camera.position.x) > 1);
    send('pointerdown', 2, 550);
    const distance = controls.getDistance();
    send('pointermove', 1, 300);
    send('pointermove', 2, 600);
    assert.ok(controls.getDistance() < distance);
    send('pointermove', 1, 350);
    send('pointermove', 2, 550);
    assert.ok(Math.abs(controls.getDistance() - distance) < 1e-8);
    const target = controls.target.clone();
    const angle = controls.getAzimuthalAngle();
    send('pointermove', 1, 400);
    send('pointermove', 2, 600);
    assert.ok(controls.target.distanceTo(target) > 0.01);
    assert.ok(Math.abs(controls.getDistance() - distance) < 1e-8);
    assert.ok(Math.abs(controls.getAzimuthalAngle() - angle) < 1e-8);
    send('pointerup', 2, 600);
    send('pointerup', 1, 400);
    const before = controls.getDistance();
    send('wheel', 3, 400, true);
    assert.ok(controls.getDistance() < before);
    assert.equal(controls.enablePan, false);
    send('pointerdown', 4, 300);
    send('pointerdown', 5, 600);
    assert.equal(controls.enablePan, true);
    send('pointercancel', 5, 600);
    assert.equal(controls.enablePan, false);
    send('pointerup', 4, 300);
    release();
    controls.dispose();
    dispose();
});

test('WebKit 仅上报 TouchEvent 时旋转、平移、捏合，屏蔽伴随的滚轮', () => {
    const { view, canvas, dispose } = surface();
    const camera = new PerspectiveCamera(21, 16 / 9, 3, 300);
    camera.position.set(0, 40, 50);
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.minDistance = 20;
    controls.maxDistance = 200;
    const release = bindSceneGestures(view, canvas, controls);
    function send(type, ...xs) {
        const e = new Event(type, { cancelable: true });
        Object.defineProperty(e, 'target', { value: canvas });
        e.touches = xs.map(clientX => ({ clientX, clientY: 300, target: canvas }));
        view.dispatchEvent(e);
        return e.defaultPrevented;
    }
    const initial = controls.getDistance();
    send('touchstart', 300);
    send('touchmove', 400);
    assert.ok(Math.abs(camera.position.x) > 1);
    assert.ok(send('wheel'));
    send('touchstart', 400, 600);
    send('touchmove', 350, 650);
    assert.ok(Math.abs(controls.getDistance() - initial * 2 / 3) < 1e-7);
    const target = controls.target.clone();
    send('touchmove', 400, 700);
    assert.ok(controls.target.distanceTo(target) > .1);
    assert.ok(Math.abs(controls.getDistance() - initial * 2 / 3) < 1e-7);
    send('touchmove', 0, 1200);
    assert.ok(Math.abs(controls.getDistance() - 20) < 1e-7);
    send('touchend', 100);
    send('touchend');
    controls.enableZoom = false;
    const saved = camera.position.clone();
    send('touchstart', 100);
    send('touchmove', 500);
    send('touchcancel');
    assert.ok(saved.equals(camera.position));
    release();
    assert.equal(send('wheel'), false);
    controls.dispose();
    dispose();
});
