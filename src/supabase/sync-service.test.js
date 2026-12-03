const test = require('node:test');
const assert = require('node:assert/strict');
const { SyncService } = require('./sync-service');
const { leerConfiguracion } = require('./client');

class RepositorioFalso {
    constructor() {
        this.fila = {
            id: 1,
            message_id: 'mensaje-unico',
            fecha: '2026-12-02',
            hora: '08:30',
            fecha_hora: '2026-12-02T08:30',
            texto_completo: 'modulación de prueba',
            creado_en: '2026-12-02T13:30:00.000Z',
            sync_estado: 'pendiente'
        };
    }

    listarPendientesSincronizacion() {
        return this.fila.sync_estado === 'sincronizado' ? [] : [{ ...this.fila }];
    }

    marcarIntentoSincronizacion() {
        this.fila.sync_estado = 'sincronizando';
    }

    marcarErrorSincronizacion(id, error) {
        this.fila.sync_estado = 'error';
        this.fila.sync_error = error;
    }

    marcarSincronizada() {
        this.fila.sync_estado = 'sincronizado';
        this.fila.sync_error = '';
    }

    listarEliminacionesPendientes() {
        return [];
    }

    resumenSincronizacion() {
        return { porEstado: { [this.fila.sync_estado]: 1 }, eliminacionesPendientes: 0 };
    }

    onCambio() {
        return () => {};
    }
}

function clienteFalso() {
    const remotos = new Map();
    let fallarUnaVez = true;
    let upserts = 0;
    return {
        remotos,
        get upserts() {
            return upserts;
        },
        from(tabla) {
            if (tabla === 'ejecuciones_sincronizacion') {
                return { insert: async () => ({ error: null }) };
            }
            return {
                upsert: async (fila) => {
                    upserts += 1;
                    if (fallarUnaVez) {
                        fallarUnaVez = false;
                        return { error: new Error('red temporalmente caída') };
                    }
                    remotos.set(fila.message_id, fila);
                    return { error: null };
                }
            };
        },
        storage: {
            from() {
                return {
                    upload: async () => ({ error: null }),
                    remove: async () => ({ error: null })
                };
            }
        }
    };
}

test('conserva la cola si cae la red, reintenta y hace upsert idempotente', async () => {
    const repositorio = new RepositorioFalso();
    const cliente = clienteFalso();
    const servicio = new SyncService({ cliente, repositorio });

    const primerIntento = await servicio.ejecutar();
    assert.equal(primerIntento.fallidos, 1);
    assert.equal(repositorio.fila.sync_estado, 'error');
    assert.equal(cliente.remotos.size, 0);

    const segundoIntento = await servicio.ejecutar();
    assert.equal(segundoIntento.exitosos, 1);
    assert.equal(repositorio.fila.sync_estado, 'sincronizado');
    assert.equal(cliente.remotos.size, 1);

    repositorio.fila.sync_estado = 'pendiente';
    repositorio.fila.novedad = 'corregida';
    const tercerIntento = await servicio.ejecutar();
    assert.equal(tercerIntento.exitosos, 1);
    assert.equal(cliente.remotos.size, 1);
    assert.equal(cliente.remotos.get('mensaje-unico').novedad, 'corregida');
    assert.equal(cliente.upserts, 3);
});

test('rechaza usar la clave publicable como clave secreta', () => {
    const configuracion = leerConfiguracion({
        SUPABASE_URL: 'https://proyecto.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_publica',
        SUPABASE_SECRET_KEY: 'sb_publishable_publica'
    });
    assert.equal(configuracion.habilitada, false);
    assert.match(configuracion.razon, /publicable/i);
});
