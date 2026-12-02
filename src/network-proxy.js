const dns = require('dns').promises;
const http = require('http');
const net = require('net');

const PROXY_HOST = '127.0.0.1';
const PROXY_PORT = 3781;

function modosConexion(valor = process.env.WHATSAPP_PROXY_MODE) {
    const mode = String(valor || 'auto').trim().toLowerCase();
    if (mode === 'always' || mode === 'siempre') return ['proxy'];
    if (mode === 'off' || mode === 'direct' || mode === 'directa') return ['direct'];
    return ['direct', 'proxy'];
}

function esErrorDeRed(error) {
    return /ERR_(?:NAME_NOT_RESOLVED|CONNECTION|EMPTY_RESPONSE|TUNNEL|TIMED_OUT)|ENOTFOUND|ETIMEOUT|ECONN|Navigation timeout|Page\.navigate timed out|no terminó de abrir antes del límite/i
        .test(String(error?.message || error || ''));
}

class NetworkProxy {
    constructor({ host = PROXY_HOST, port = PROXY_PORT } = {}) {
        this.host = host;
        this.port = port;
        this.server = null;
        this.starting = null;
        this.sockets = new Set();
        this.cache = new Map();
    }

    url() {
        return `http://${this.host}:${this.port}`;
    }

    async addresses(host) {
        if (net.isIP(host)) return [host];
        const cached = this.cache.get(host);
        if (cached && cached.until > Date.now()) return cached.ips;

        const lists = [];
        try {
            lists.push(await dns.resolve4(host));
        } catch (error) {
            // La red local puede bloquear DNS; se prueban resolutores HTTPS.
        }
        const queries = [
            `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=A&edns_client_subnet=0.0.0.0/0`,
            `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`
        ];
        const doh = await Promise.all(queries.map(async (url) => {
            try {
                const response = await fetch(url, {
                    headers: { accept: 'application/dns-json' },
                    signal: AbortSignal.timeout(6000)
                });
                const body = await response.json();
                return (body.Answer || [])
                    .filter((answer) => answer.type === 1 && net.isIP(answer.data))
                    .map((answer) => answer.data);
            } catch (error) {
                return [];
            }
        }));
        lists.push(...doh);
        const ips = [...new Set(lists.flat().filter((ip) => net.isIP(ip)))];
        if (!ips.length) throw new Error(`No se pudo resolver ${host}.`);
        this.cache.set(host, { ips, until: Date.now() + 60000 });
        return ips;
    }

    connectFirst(ips, port) {
        return new Promise((resolve, reject) => {
            let winner = null;
            let pending = ips.length;
            const attempts = [];
            const fail = (socket) => {
                if (socket.__finished) return;
                socket.__finished = true;
                socket.destroy();
                pending -= 1;
                if (!winner && pending === 0) reject(new Error(`Sin ruta hacia ${ips.join(', ')}.`));
            };
            for (const ip of ips) {
                const socket = net.connect({ host: ip, port });
                attempts.push(socket);
                socket.setTimeout(8000);
                socket.once('timeout', () => fail(socket));
                socket.once('error', () => fail(socket));
                socket.once('connect', () => {
                    if (winner || socket.__finished) {
                        fail(socket);
                        return;
                    }
                    winner = socket;
                    socket.__finished = true;
                    socket.setTimeout(0);
                    for (const other of attempts) {
                        if (other !== socket) other.destroy();
                    }
                    resolve(socket);
                });
            }
        });
    }

    async open(host, port) {
        const ips = await this.addresses(host);
        return this.connectFirst(ips, port);
    }

    async start() {
        if (this.server?.listening) return this.url();
        if (this.starting) return this.starting;
        this.starting = new Promise((resolve, reject) => {
            const server = http.createServer((req, res) => {
                res.writeHead(405);
                res.end();
            });
            this.server = server;
            server.on('connection', (socket) => {
                this.sockets.add(socket);
                socket.once('close', () => this.sockets.delete(socket));
            });
            server.on('connect', async (req, socket) => {
                const [host, rawPort] = String(req.url || '').split(':');
                const port = Number(rawPort) || 443;
                try {
                    const target = await this.open(host, port);
                    if (socket.destroyed) {
                        target.destroy();
                        return;
                    }
                    this.sockets.add(target);
                    target.once('close', () => this.sockets.delete(target));
                    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
                    target.pipe(socket);
                    socket.pipe(target);
                    target.once('error', () => socket.destroy());
                } catch (error) {
                    if (!socket.destroyed) socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
                }
            });
            server.once('error', reject);
            server.listen(this.port, this.host, () => resolve(this.url()));
        }).finally(() => {
            this.starting = null;
        });
        return this.starting;
    }

    async close() {
        for (const socket of this.sockets) socket.destroy();
        this.sockets.clear();
        const server = this.server;
        this.server = null;
        if (!server?.listening) return;
        await new Promise((resolve) => server.close(() => resolve()));
    }
}

module.exports = {
    NetworkProxy,
    modosConexion,
    esErrorDeRed,
    PROXY_HOST,
    PROXY_PORT
};
