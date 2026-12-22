import { watch } from 'vue';

export async function withDeadline(promise, ms, fallback) {
    let timer;
    try {
        return await Promise.race([
            promise,
            new Promise(resolve => { timer = setTimeout(() => resolve(fallback), ms); })
        ]);
    } finally {
        clearTimeout(timer);
    }
}

// TCP 可能已写出，但后台保存订单还没有返回。只观察本次选中的车，不重发
export async function sendAndObserve(send, navigationCode, timeoutMs = 5000) {
    let stop;
    const progress = new Promise(resolve => {
        stop = watch(navigationCode, code => {
            if ([3, 9, 4, 10].includes(code)) resolve('progress');
        }, { flush: 'sync' });
    });
    try {
        return await withDeadline(Promise.race([
            send().then(() => 'sent'),
            progress
        ]), timeoutMs, 'unknown');
    } finally {
        stop();
    }
}
