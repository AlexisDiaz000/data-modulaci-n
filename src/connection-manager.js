const { EventEmitter } = require('events');

class ConnectionManager extends EventEmitter {
    constructor({
        createClient,
        modes = ['direct'],
        shouldFallback = () => false,
        reconnectDelays = [8000, 16000, 24000],
        initializeTimeoutMs = 180000,
        destroyTimeoutMs = 15000
    }) {
        super();
        if (typeof createClient !== 'function') {
            throw new TypeError('createClient debe ser una función.');
        }
        this.createClient = createClient;
        this.modes = modes;
        this.shouldFallback = shouldFallback;
        this.reconnectDelays = reconnectDelays;
        this.initializeTimeoutMs = initializeTimeoutMs;
        this.destroyTimeoutMs = destroyTimeoutMs;
        this.client = null;
        this.mode = null;
        this.state = 'detenido';
        this.error = null;
        this.reconnectAttempt = 0;
        this.reconnectTimer = null;
        this.generation = 0;
        this.stopping = false;
        this.lifecycle = Promise.resolve();
        this.startInFlight = null;
        this.restartInFlight = null;
        this.stopInFlight = null;
    }

    snapshot() {
        return {
            state: this.state,
            error: this.error,
            mode: this.mode,
            reconnectAttempt: this.reconnectAttempt,
            reconnectPending: Boolean(this.reconnectTimer)
        };
    }

    owns(client) {
        return Boolean(client) && this.client === client;
    }

    setState(state, error = null) {
        this.state = state;
        this.error = error ? String(error.message || error) : null;
        this.emit('state', this.snapshot());
    }

    setClientState(client, state, error = null) {
        if (!this.owns(client)) return false;
        this.setState(state, error);
        return true;
    }

    markReady(client) {
        if (!this.owns(client)) return false;
        this.reconnectAttempt = 0;
        this.setState('conectado');
        return true;
    }

    serialize(task) {
        const run = this.lifecycle.then(task, task);
        this.lifecycle = run.catch(() => undefined);
        return run;
    }

    cancelReconnect() {
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
    }

    async destroyClient(client) {
        if (!client) return;
        const browser = client.pupBrowser;
        let timeout = null;
        try {
            await Promise.race([
                Promise.resolve(client.destroy()),
                new Promise((resolve, reject) => {
                    timeout = setTimeout(
                        () => reject(new Error('El navegador no cerró a tiempo.')),
                        this.destroyTimeoutMs
                    );
                })
            ]);
        } catch (error) {
            try {
                if (browser?.isConnected?.()) await browser.close();
            } catch (closeError) {
                const proceso = browser?.process?.();
                if (proceso && !proceso.killed) proceso.kill();
            }
        } finally {
            if (timeout) clearTimeout(timeout);
        }
    }

    async start() {
        if (this.startInFlight) return this.startInFlight;
        if (this.restartInFlight) return this.restartInFlight;
        this.cancelReconnect();
        this.startInFlight = this.serialize(() => this.startUnlocked())
            .finally(() => {
                this.startInFlight = null;
            });
        return this.startInFlight;
    }

    async startUnlocked() {
        if (this.client && ['iniciando', 'qr', 'autenticando', 'conectado'].includes(this.state)) {
            return this.client;
        }
        this.stopping = false;
        this.generation += 1;
        const generation = this.generation;
        let lastError = null;

        for (let index = 0; index < this.modes.length; index += 1) {
            const mode = this.modes[index];
            this.mode = mode;
            this.setState(index === 0 ? 'iniciando' : 'reintentando');
            const client = await this.createClient({ mode, generation });
            this.client = client;
            try {
                let timeout = null;
                try {
                    await Promise.race([
                        Promise.resolve(client.initialize()),
                        new Promise((resolve, reject) => {
                            timeout = setTimeout(
                                () => reject(new Error('WhatsApp no terminó de abrir antes del límite.')),
                                this.initializeTimeoutMs
                            );
                        })
                    ]);
                } finally {
                    if (timeout) clearTimeout(timeout);
                }
                return client;
            } catch (error) {
                lastError = error;
                if (this.client === client) this.client = null;
                await this.destroyClient(client);
                const hasNext = index < this.modes.length - 1;
                if (!hasNext || !this.shouldFallback(error, mode)) break;
            }
        }

        this.mode = null;
        this.setState('error', lastError || new Error('WhatsApp no pudo iniciar.'));
        throw lastError || new Error('WhatsApp no pudo iniciar.');
    }

    async restart() {
        if (this.restartInFlight) return this.restartInFlight;
        this.cancelReconnect();
        this.restartInFlight = this.serialize(async () => {
            await this.stopUnlocked({ final: false });
            return this.startUnlocked();
        }).finally(() => {
            this.restartInFlight = null;
        });
        return this.restartInFlight;
    }

    async stop() {
        if (this.stopInFlight) return this.stopInFlight;
        this.cancelReconnect();
        this.stopInFlight = this.serialize(() => this.stopUnlocked({ final: true }))
            .finally(() => {
                this.stopInFlight = null;
            });
        return this.stopInFlight;
    }

    async stopUnlocked({ final }) {
        this.stopping = true;
        this.generation += 1;
        const client = this.client;
        this.client = null;
        this.mode = null;
        if (client) {
            this.setState('deteniendo');
            await this.destroyClient(client);
        }
        this.setState(final ? 'detenido' : 'reiniciando');
        this.stopping = false;
    }

    disconnected(client, reason) {
        if (!this.owns(client) || this.stopping) return;
        this.client = null;
        this.mode = null;
        this.setState('desconectado', reason);
        this.destroyClient(client).catch(() => undefined);
        if (reason !== 'LOGOUT') this.scheduleReconnect();
    }

    scheduleReconnect() {
        if (this.stopping || this.reconnectTimer) return false;
        if (this.reconnectAttempt >= this.reconnectDelays.length) {
            this.setState('error', 'Se agotaron los reintentos automáticos.');
            return false;
        }
        const delay = this.reconnectDelays[this.reconnectAttempt];
        this.reconnectAttempt += 1;
        this.setState('reconectando');
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.restart().catch((error) => {
                this.setState('error', error);
                this.scheduleReconnect();
            });
        }, delay);
        return true;
    }
}

module.exports = { ConnectionManager };
