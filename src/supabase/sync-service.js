const fs = require('fs');
const db = require('../db');
const { crearCliente } = require('./client');
const { comprimirArchivo } = require('./image');
const { mapearModulacion } = require('./mapper');

const BUCKET = 'modulaciones-evidencias';

function detalleError(error) {
    return String(error?.message || error || 'Error desconocido').replace(/\s+/g, ' ').slice(0, 1000);
}

function exigirSinError(resultado, contexto) {
    if (resultado?.error) {
        throw new Error(`${contexto}: ${resultado.error.message || resultado.error}`);
    }
    return resultado;
}

class SyncService {
    constructor(opciones = {}) {
        const creado = opciones.cliente
            ? { cliente: opciones.cliente, configuracion: { habilitada: true } }
            : crearCliente(opciones.env || process.env);
        this.cliente = creado.cliente;
        this.configuracion = opciones.configuracion || creado.configuracion;
        this.repositorio = opciones.repositorio || db;
        this.intervaloMs = Math.max(
            10000,
            Number(opciones.intervaloMs || process.env.SUPABASE_SYNC_INTERVAL_MS) || 60000
        );
        this.temporizador = null;
        this.desuscribir = null;
        this.programado = null;
        this.activa = null;
        this.ultimoResumen = null;
    }

    estado() {
        return {
            habilitada: Boolean(this.cliente && this.configuracion?.habilitada),
            razon: this.configuracion?.razon || '',
            sincronizando: Boolean(this.activa),
            ultimoResumen: this.ultimoResumen,
            cola: this.repositorio.resumenSincronizacion()
        };
    }

    iniciar() {
        if (!this.cliente || !this.configuracion?.habilitada) return this.estado();
        if (this.temporizador) return this.estado();
        this.desuscribir = this.repositorio.onCambio(() => this.programar());
        this.temporizador = setInterval(() => {
            this.ejecutar({ limite: 50, origen: 'reintento-periodico' }).catch((error) => {
                console.log(`Sincronización periódica falló: ${detalleError(error)}`);
            });
        }, this.intervaloMs);
        this.temporizador.unref?.();
        this.programar(1000);
        return this.estado();
    }

    programar(esperaMs = 750) {
        if (!this.cliente || this.programado) return;
        this.programado = setTimeout(() => {
            this.programado = null;
            this.ejecutar({ limite: 50, origen: 'cambio-local' }).catch((error) => {
                console.log(`Supabase no respondió; la cola local se conserva: ${detalleError(error)}`);
            });
        }, esperaMs);
        this.programado.unref?.();
    }

    async detener() {
        if (this.programado) clearTimeout(this.programado);
        if (this.temporizador) clearInterval(this.temporizador);
        this.programado = null;
        this.temporizador = null;
        this.desuscribir?.();
        this.desuscribir = null;
        if (this.activa) await this.activa;
    }

    ejecutar(opciones = {}) {
        if (!this.cliente || !this.configuracion?.habilitada) {
            return Promise.resolve({
                habilitada: false,
                razon: this.configuracion?.razon || 'Supabase no está configurado.',
                cola: this.repositorio.resumenSincronizacion()
            });
        }
        if (this.activa) return this.activa;
        this.activa = this._ejecutar(opciones).finally(() => {
            this.activa = null;
        });
        return this.activa;
    }

    async _sincronizarFila(fila) {
        this.repositorio.marcarIntentoSincronizacion(fila.id);
        let evidencia = {};
        try {
            if (fila.ruta_imagen) {
                try {
                    if (!fs.existsSync(fila.ruta_imagen)) {
                        throw new Error(`No existe la evidencia local: ${fila.ruta_imagen}`);
                    }
                    evidencia = await comprimirArchivo(fila.ruta_imagen, { fecha: fila.fecha });
                    exigirSinError(
                        await this.cliente.storage.from(BUCKET).upload(
                            evidencia.ruta,
                            evidencia.buffer,
                            {
                                contentType: evidencia.mime,
                                cacheControl: '31536000',
                                upsert: true
                            }
                        ),
                        'No se pudo subir la evidencia'
                    );
                } catch (errorImagen) {
                    const detalle = detalleError(errorImagen);
                    const ilegible = /unsupported image format|Formato de evidencia no admitido|La evidencia está vacía/i.test(detalle);
                    if (!ilegible) throw errorImagen;
                    console.log(`Registro #${fila.id}: la imagen no se pudo convertir. Se sube el registro sin foto.`);
                    evidencia = {};
                    fila = { ...fila, sin_imagen: 1, fallo_descarga: 1, completo: 0 };
                }
            }
            const payload = mapearModulacion(fila, evidencia);
            exigirSinError(
                await this.cliente
                    .from('modulaciones')
                    .upsert(payload, { onConflict: 'message_id', ignoreDuplicates: false }),
                'No se pudo guardar la modulación'
            );
            this.repositorio.marcarSincronizada(fila.id, evidencia, fila.sync_version);
            return {
                ok: true,
                bytesOriginales: evidencia.bytesOriginales || 0,
                bytesComprimidos: evidencia.bytesComprimidos || 0,
                conEvidencia: Boolean(evidencia.ruta)
            };
        } catch (error) {
            this.repositorio.marcarErrorSincronizacion(
                fila.id,
                detalleError(error),
                fila.sync_version
            );
            return { ok: false, error: detalleError(error) };
        }
    }

    async _procesarEliminacion(pendiente) {
        try {
            exigirSinError(
                await this.cliente
                    .from('modulaciones')
                    .delete()
                    .eq('message_id', pendiente.message_id),
                'No se pudo eliminar la modulación remota'
            );
            if (pendiente.evidencia_remota) {
                exigirSinError(
                    await this.cliente.storage.from(BUCKET).remove([pendiente.evidencia_remota]),
                    'No se pudo eliminar la evidencia remota'
                );
            }
            this.repositorio.completarEliminacion(pendiente.message_id);
            return true;
        } catch (error) {
            this.repositorio.marcarIntentoEliminacion(pendiente.message_id, detalleError(error));
            return false;
        }
    }

    async _registrarEjecucion(resumen, origen) {
        const resultado = await this.cliente.from('ejecuciones_sincronizacion').insert({
            inicio_en: resumen.inicioEn,
            fin_en: resumen.finEn,
            origen,
            procesados: resumen.procesados,
            exitosos: resumen.exitosos,
            fallidos: resumen.fallidos,
            eliminados: resumen.eliminados,
            bytes_originales: resumen.bytesOriginales,
            bytes_comprimidos: resumen.bytesComprimidos,
            detalle: {
                evidencias: resumen.evidencias,
                cola_restante: resumen.cola
            }
        });
        if (resultado?.error) {
            console.log(`No se pudo registrar la ejecución de sincronización: ${detalleError(resultado.error)}`);
        }
    }

    async _ejecutar({ limite = 100, hastaVaciar = false, origen = 'manual' } = {}) {
        const inicioEn = new Date().toISOString();
        const resumen = {
            habilitada: true,
            inicioEn,
            finEn: null,
            procesados: 0,
            exitosos: 0,
            fallidos: 0,
            eliminados: 0,
            evidencias: 0,
            bytesOriginales: 0,
            bytesComprimidos: 0,
            errores: []
        };
        const tamanoLote = Math.min(500, Math.max(1, Number(limite) || 100));
        do {
            const filas = this.repositorio.listarPendientesSincronizacion(tamanoLote);
            if (!filas.length) break;
            let fallosDelLote = 0;
            for (const fila of filas) {
                const resultado = await this._sincronizarFila(fila);
                resumen.procesados += 1;
                if (resultado.ok) {
                    resumen.exitosos += 1;
                    resumen.evidencias += resultado.conEvidencia ? 1 : 0;
                    resumen.bytesOriginales += resultado.bytesOriginales;
                    resumen.bytesComprimidos += resultado.bytesComprimidos;
                } else {
                    resumen.fallidos += 1;
                    fallosDelLote += 1;
                    if (resumen.errores.length < 10) resumen.errores.push(resultado.error);
                }
            }
            if (!hastaVaciar || fallosDelLote > 0 || filas.length < tamanoLote) break;
        } while (true);

        for (const pendiente of this.repositorio.listarEliminacionesPendientes(tamanoLote)) {
            if (await this._procesarEliminacion(pendiente)) resumen.eliminados += 1;
            else resumen.fallidos += 1;
        }
        resumen.finEn = new Date().toISOString();
        resumen.cola = this.repositorio.resumenSincronizacion();
        this.ultimoResumen = resumen;
        await this._registrarEjecucion(resumen, origen);
        return resumen;
    }

    async verificar() {
        if (!this.cliente) return this.estado();
        const remoto = exigirSinError(
            await this.cliente.from('modulaciones').select('*', { count: 'exact', head: true }),
            'No se pudo contar la tabla remota'
        );
        const carpetas = exigirSinError(
            await this.cliente.storage.from(BUCKET).list('', { limit: 1000 }),
            'No se pudo consultar el bucket'
        );
        let archivos = 0;
        for (const carpeta of carpetas.data || []) {
            if (carpeta.id) {
                archivos += 1;
                continue;
            }
            const listado = exigirSinError(
                await this.cliente.storage.from(BUCKET).list(carpeta.name, { limit: 1000 }),
                `No se pudo consultar ${carpeta.name}`
            );
            archivos += (listado.data || []).filter((item) => item.id).length;
        }
        return {
            local: this.repositorio.resumenSincronizacion(),
            registrosRemotos: remoto.count || 0,
            archivosRemotos: archivos
        };
    }
}

module.exports = { SyncService, BUCKET, detalleError, exigirSinError };
