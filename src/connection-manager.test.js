const assert = require('node:assert/strict');
const test = require('node:test');
const { ConnectionManager } = require('./connection-manager');

function fakeClient({ initializeError = null, initializeDelay = 0 } = {}) {
    return {
        initialized: 0,
        destroyed: 0,
        async initialize() {
            this.initialized += 1;
            if (initializeDelay) {
                await new Promise((resolve) => setTimeout(resolve, initializeDelay));
            }
            if (initializeError) throw initializeError;
        },
        async destroy() {
            this.destroyed += 1;
        }
    };
}

test('varios arranques simultáneos crean un solo cliente', async () => {
    let created = 0;
    const manager = new ConnectionManager({
        createClient: async () => {
            created += 1;
            return fakeClient({ initializeDelay: 15 });
        }
    });

    await Promise.all([manager.start(), manager.start(), manager.start()]);
    assert.equal(created, 1);
    assert.equal(manager.client.initialized, 1);
    await manager.stop();
});

test('varios reinicios simultáneos se agrupan en uno', async () => {
    const clients = [];
    const manager = new ConnectionManager({
        createClient: async () => {
            const client = fakeClient({ initializeDelay: 10 });
            clients.push(client);
            return client;
        }
    });

    await manager.start();
    await Promise.all([manager.restart(), manager.restart(), manager.restart()]);
    assert.equal(clients.length, 2);
    assert.equal(clients[0].destroyed, 1);
    await manager.stop();
});

test('usa el proxy solo después de un error de red directo', async () => {
    const modes = [];
    const manager = new ConnectionManager({
        modes: ['direct', 'proxy'],
        shouldFallback: (error) => /ERR_NAME_NOT_RESOLVED/.test(error.message),
        createClient: async ({ mode }) => {
            modes.push(mode);
            return fakeClient({
                initializeError: mode === 'direct'
                    ? new Error('net::ERR_NAME_NOT_RESOLVED')
                    : null
            });
        }
    });

    await manager.start();
    assert.deepEqual(modes, ['direct', 'proxy']);
    assert.equal(manager.mode, 'proxy');
    await manager.stop();
});

test('un arranque directo colgado vence y permite el respaldo', async () => {
    const modes = [];
    const manager = new ConnectionManager({
        modes: ['direct', 'proxy'],
        initializeTimeoutMs: 15,
        shouldFallback: (error) => /límite/.test(error.message),
        createClient: async ({ mode }) => {
            modes.push(mode);
            if (mode === 'direct') {
                const client = fakeClient();
                client.initialize = () => new Promise(() => {});
                return client;
            }
            return fakeClient();
        }
    });

    await manager.start();
    assert.deepEqual(modes, ['direct', 'proxy']);
    await manager.stop();
});

test('detener cancela una reconexión pendiente', async () => {
    let created = 0;
    const manager = new ConnectionManager({
        reconnectDelays: [20],
        createClient: async () => {
            created += 1;
            return fakeClient();
        }
    });

    const client = await manager.start();
    manager.disconnected(client, 'CONFLICT');
    await manager.stop();
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(created, 1);
    assert.equal(manager.state, 'detenido');
});
