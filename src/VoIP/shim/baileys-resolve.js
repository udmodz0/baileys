let cachedModule = null;

export async function resolveBaileysModule() {
    if (cachedModule) return cachedModule;
    try {
        cachedModule = await import('../../index.js');
    } catch {
        const [binary, utils, proto] = await Promise.all([
            import('../../WABinary/index.js'),
            import('../../Utils/index.js'),
            import('../../../WAProto/index.js').catch(() => import('../../WAProto/index.js'))
        ]);
        cachedModule = {
            ...binary,
            ...utils,
            proto: proto.proto || proto.default?.proto || proto
        };
    }
    return cachedModule;
}
