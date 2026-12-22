import { MathUtils, Spherical, Vector3 } from 'three';

// WebKitGTK 可能先识别整页手势。只取消默认动作，让指针事件继续传给 OrbitControls
export function preventPageZoom(view) {
    const options = { capture: true, passive: false };
    const prevent = event => {
        if (event.cancelable) event.preventDefault();
    };
    const onTouch = event => {
        if (event.touches.length > 1 || event.target?.matches?.('[data-scene3d-canvas]')) {
            prevent(event);
        }
    };
    const onWheel = event => {
        // 部分设备把捏合上报为 Ctrl + 滚轮
        if (event.ctrlKey) prevent(event);
    };
    const listeners = [
        ['touchstart', onTouch], ['touchmove', onTouch],
        ['gesturestart', prevent], ['gesturechange', prevent], ['gestureend', prevent],
        ['wheel', onWheel],
    ];
    for (const [type, fn] of listeners) view.addEventListener(type, fn, options);
    return () => {
        for (const [type, fn] of listeners) view.removeEventListener(type, fn, options);
    };
}

// 双指操作和系统取消都不能提交选点。第二指可能落在画布外，因此在窗口上跟踪
export function bindTouchSelection(view, canvas, { start, move, end, cancel }) {
    let active = false;
    const abort = () => {
        if (active) cancel();
        active = false;
    };
    const handle = event => {
        if (event.touches.length > 1 || event.type === 'touchcancel') {
            abort();
        } else if (event.type === 'touchstart' && event.target === canvas) {
            active = true;
            start(event);
        } else if (active && event.type === 'touchmove' && event.touches.length === 1) {
            move(event);
        } else if (active && event.type === 'touchend' && event.touches.length === 0) {
            active = false;
            end(event);
        }
    };
    const types = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
    const options = { capture: true, passive: false };
    for (const type of types) view.addEventListener(type, handle, options);
    view.addEventListener('blur', abort);
    return () => {
        for (const type of types) view.removeEventListener(type, handle, options);
        view.removeEventListener('blur', abort);
    };
}

// WebKitGTK 会发 TouchEvent 和模拟滚轮，却不一定发触摸 PointerEvent
// 能收到真实触摸指针时，仍交给 OrbitControls 自己处理
export function bindSceneGestures(view, canvas, controls) {
    const camera = controls.object;
    // 旧沙盘禁用了鼠标平移，仅在两个触摸指针按住时允许 OrbitControls 平移。
    const pointers = new Set();
    const originalPan = controls.enablePan;
    let active = false;
    let previous = null;
    let suppressUntil = 0;
    const offset = new Vector3();
    const shift = new Vector3();
    const spherical = new Spherical();
    const pointer = event => {
        if (event.pointerType !== 'touch') return;
        if (event.type === 'pointerdown') {
            if (event.target !== canvas || !controls.enabled) return;
            pointers.add(event.pointerId);
        } else {
            pointers.delete(event.pointerId);
        }
        controls.enablePan = originalPan || pointers.size === 2;
    };
    const reset = () => {
        pointers.clear();
        controls.enablePan = originalPan;
        active = false;
        previous = null;
    };
    const wheel = event => {
        if (event.target === canvas && (active || performance.now() < suppressUntil)) {
            if (event.cancelable) event.preventDefault();
            event.stopImmediatePropagation();
        }
    };
    const touch = event => {
        const touches = event.touches;
        if (event.type === 'touchstart' && touches.length === 1) active = event.target === canvas;
        if (!active) return;
        suppressUntil = performance.now() + 350;
        if (event.cancelable) event.preventDefault();
        if (event.type === 'touchcancel' || touches.length === 0) {
            reset();
            return;
        }
        if (pointers.size || !controls.enabled || !controls.enableZoom || touches.length > 2 ||
            Array.from(touches).some(t => t.target && t.target !== canvas)) {
            previous = null;
            return;
        }
        const a = touches[0], b = touches[1] || a;
        const sample = {
            count: touches.length,
            x: (a.clientX + b.clientX) / 2,
            y: (a.clientY + b.clientY) / 2,
            span: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        };
        const last = previous;
        previous = sample;
        // 手指数改变时只更新基准，松开一指不会让视角跳动
        if (!last || last.count !== sample.count || event.type !== 'touchmove' || !canvas.clientHeight) return;
        const dx = sample.x - last.x, dy = sample.y - last.y;
        offset.subVectors(camera.position, controls.target);
        if (sample.count === 1) {
            if (!controls.enableRotate) return;
            const scale = 2 * Math.PI * controls.rotateSpeed / canvas.clientHeight;
            spherical.setFromVector3(offset);
            spherical.theta -= dx * scale;
            spherical.phi = MathUtils.clamp(spherical.phi - dy * scale, controls.minPolarAngle, controls.maxPolarAngle);
            offset.setFromSpherical(spherical.makeSafe());
        } else {
            const distance = offset.length();
            const scale = 2 * distance * Math.tan(MathUtils.degToRad(camera.fov / 2)) / canvas.clientHeight;
            shift.set(-dx * scale, dy * scale, 0).applyQuaternion(camera.quaternion);
            controls.target.add(shift);
            if (last.span > 8 && sample.span > 8) {
                offset.setLength(MathUtils.clamp(distance * last.span / sample.span,
                    controls.minDistance, controls.maxDistance));
            }
        }
        camera.position.copy(controls.target).add(offset);
        controls.update();
    };
    const options = { capture: true, passive: false };
    const events = [['wheel', wheel], ['blur', reset],
        ...['pointerdown', 'pointerup', 'pointercancel'].map(t => [t, pointer]),
        ...['touchstart', 'touchmove', 'touchend', 'touchcancel'].map(t => [t, touch])];
    for (const [type, fn] of events) view.addEventListener(type, fn, options);
    return () => {
        for (const [type, fn] of events) view.removeEventListener(type, fn, options);
        reset();
    };
}
