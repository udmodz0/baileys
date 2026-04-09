"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.makeKeyedMutex = exports.makeMutex = void 0;
const makeMutex = () => {
    let task = Promise.resolve();
    let pendingCount = 0;
    return {
        mutex(code) {
            pendingCount++;
            const prev = task;
            task = (async () => {
                try {
                    await prev;
                }
                catch (_a) { }
                try {
                    return await code();
                } finally {
                    pendingCount--;
                }
            })();
            return task;
        },
        get pendingCount() {
            return pendingCount;
        }
    };
};
exports.makeMutex = makeMutex;
const makeKeyedMutex = () => {
    const map = new Map();
    return {
        mutex(key, task) {
            if (!map.has(key)) {
                map.set(key, makeMutex());
            }
            const mtx = map.get(key);
            return mtx.mutex(task).finally(() => {
                // Only delete entry when no more pending tasks remain
                if (mtx.pendingCount === 0) {
                    map.delete(key);
                }
            });
        }
    };
};
exports.makeKeyedMutex = makeKeyedMutex;
