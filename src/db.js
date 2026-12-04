const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const config = require('./config');
const { limpiarTexto, esInformeDeModulacion, parsearModulacion, normalizarPlaca } = require('./parser');

const ARCHIVO_DB = path.join(__dirname, '..', 'data', 'modulaciones.sqlite');
const CARPETA_EVIDENCIAS = path.join(__dirname, '..', 'archivo-modulaciones');

let db = null;
let SQL = null;
const cambios = new EventEmitter();

function persistir() {
    if (!db) return;
    const datos = db.export();
    fs.mkdirSync(path.dirname(ARCHIVO_DB), { recursive: true });
    fs.writeFileSync(ARCHIVO_DB, Buffer.from(datos));
}

async function abrir() {
    if (db) return db;
    const initSqlJs = require('sql.js');
    SQL = await initSqlJs();
    fs.mkdirSync(path.dirname(ARCHIVO_DB), { recursive: true });
    fs.mkdirSync(CARPETA_EVIDENCIAS, { recursive: true });
    if (fs.existsSync(ARCHIVO_DB)) {
        db = new SQL.Database(fs.readFileSync(ARCHIVO_DB));
    } else {
        db = new SQL.Database();
    }
    db.run(`
        CREATE TABLE IF NOT EXISTS modulaciones (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            message_id TEXT UNIQUE,
            fecha TEXT,
            hora TEXT,
            fecha_hora TEXT,
            dt TEXT DEFAULT '',
            placa TEXT DEFAULT '',
            cliente TEXT DEFAULT '',
            novedad TEXT DEFAULT '',
            cantidad TEXT DEFAULT '',
            texto_completo TEXT DEFAULT '',
            ruta_imagen TEXT,
            mime_imagen TEXT,
            chat_id TEXT,
            chat_nombre TEXT,
            sin_imagen INTEGER DEFAULT 0,
            fallo_descarga INTEGER DEFAULT 0,
            completo INTEGER DEFAULT 0,
            fuente TEXT,
            estado TEXT DEFAULT 'pendiente',
            reenvio_estado TEXT DEFAULT 'apagado',
            ia_nota TEXT DEFAULT '',
            ia_estado TEXT DEFAULT '',
            creado_en TEXT,
            sync_estado TEXT DEFAULT 'pendiente',
            sync_error TEXT DEFAULT '',
            sync_intentos INTEGER DEFAULT 0,
            sync_ultimo_intento TEXT,
            sync_sincronizado_en TEXT,
            evidencia_remota TEXT,
            evidencia_hash TEXT,
            evidencia_bytes_original INTEGER,
            evidencia_bytes_comprimida INTEGER,
            evidencia_mime_remota TEXT,
            sync_version INTEGER DEFAULT 1
        )
    `);
    const columnas = filas('PRAGMA table_info(modulaciones)').map((columna) => columna.name);
    if (!columnas.includes('ia_estado')) {
        db.run("ALTER TABLE modulaciones ADD COLUMN ia_estado TEXT DEFAULT ''");
    }
    if (!columnas.includes('cliente')) {
        db.run("ALTER TABLE modulaciones ADD COLUMN cliente TEXT DEFAULT ''");
    }
    const columnasSync = {
        sync_estado: "TEXT DEFAULT 'pendiente'",
        sync_error: "TEXT DEFAULT ''",
        sync_intentos: 'INTEGER DEFAULT 0',
        sync_ultimo_intento: 'TEXT',
        sync_sincronizado_en: 'TEXT',
        evidencia_remota: 'TEXT',
        evidencia_hash: 'TEXT',
        evidencia_bytes_original: 'INTEGER',
        evidencia_bytes_comprimida: 'INTEGER',
        evidencia_mime_remota: 'TEXT',
        sync_version: 'INTEGER DEFAULT 0'
    };
    for (const [nombre, definicion] of Object.entries(columnasSync)) {
        if (!columnas.includes(nombre)) {
            db.run(`ALTER TABLE modulaciones ADD COLUMN ${nombre} ${definicion}`);
        }
    }
    db.run(`
        CREATE TABLE IF NOT EXISTS sync_eliminaciones (
            message_id TEXT PRIMARY KEY,
            evidencia_remota TEXT,
            creado_en TEXT NOT NULL,
            intentos INTEGER DEFAULT 0,
            ultimo_intento TEXT,
            error TEXT DEFAULT ''
        )
    `);
    db.run("UPDATE modulaciones SET sync_estado = 'pendiente' WHERE sync_estado = 'sincronizando'");
    limpiarTextosGuardados();
    persistir();
    return db;
}

function dentroDeEvidencias(ruta) {
    if (!ruta) return false;
    const relativa = path.relative(CARPETA_EVIDENCIAS, ruta);
    return Boolean(relativa) && !relativa.startsWith('..') && !path.isAbsolute(relativa);
}

function limpiarTextosGuardados() {
    const palabras = config.leer().palabrasClave;
    const actuales = filas('SELECT id, message_id, texto_completo, dt, placa, cliente, novedad, cantidad, ruta_imagen, completo, ia_estado, evidencia_remota FROM modulaciones');
    const rutasConservadas = new Set();
    let cambios = 0;
    for (const fila of actuales) {
        const texto = limpiarTexto(fila.texto_completo);
        if (!esInformeDeModulacion(texto, palabras)) {
            encolarEliminacion(fila);
            db.run('DELETE FROM modulaciones WHERE id = ?', [fila.id]);
            cambios += 1;
            continue;
        }
        const campos = parsearModulacion(texto);
        const dt = String(fila.dt || '').trim() || campos.dt;
        const placa = normalizarPlaca(fila.placa) || campos.placa;
        const sinRevisar = !String(fila.ia_estado || '').trim() || fila.ia_estado === 'sin-revisar';
        let cliente = String(fila.cliente || '').trim() || campos.cliente;
        const cantidad = String(fila.cantidad || '').trim() || campos.cantidad;
        const lineasNovedad = String(fila.novedad || '').split(/\n/).map((linea) => linea.trim());
        const novedadRepiteDt = Boolean(campos.dt) && lineasNovedad.some((linea) => linea.replace(/\s+/g, '') === campos.dt);
        let novedad = !String(fila.novedad || '').trim() || novedadRepiteDt || /\/9j\//.test(String(fila.novedad || ''))
            ? campos.novedad
            : limpiarTexto(fila.novedad);
        const notaRepitePlaca = /\b(?:placa|plaka|veh[ií]culo|vh)\b/i.test(String(novedad || ''))
            && !/\b(?:placa|plaka|veh[ií]culo|vh)\b/i.test(String(campos.novedad || ''));
        const notaEmpiezaEnPalabra = /^modulaci/i.test(String(novedad || '')) && !/^modulaci/i.test(String(campos.novedad || ''));
        if (sinRevisar && campos.cliente !== String(fila.cliente || '').trim()) {
            cliente = campos.cliente;
            if (campos.novedad) novedad = campos.novedad;
        } else if (sinRevisar && (notaRepitePlaca || notaEmpiezaEnPalabra) && campos.novedad) {
            novedad = campos.novedad;
        } else if (!String(fila.cliente || '').trim() && campos.cliente && campos.novedad && String(novedad || '').includes(campos.cliente)) {
            novedad = campos.novedad;
        }
        const completo = Boolean(dt && placa && cliente && novedad && cantidad && fila.ruta_imagen) ? 1 : 0;
        const distinto = texto !== String(fila.texto_completo || '')
            || dt !== String(fila.dt || '')
            || placa !== String(fila.placa || '')
            || cliente !== String(fila.cliente || '')
            || cantidad !== String(fila.cantidad || '')
            || novedad !== String(fila.novedad || '')
            || Number(fila.completo) !== completo;
        if (distinto) {
            db.run(
                `UPDATE modulaciones
                 SET texto_completo = ?, dt = ?, placa = ?, cliente = ?, novedad = ?, cantidad = ?, completo = ?
                 WHERE id = ?`,
                [texto, dt, placa, cliente, novedad, cantidad, completo, fila.id]
            );
            cambios += 1;
        }
        if (fila.ruta_imagen) rutasConservadas.add(path.resolve(fila.ruta_imagen));
    }
    for (const fila of actuales) {
        if (!fila.ruta_imagen || !dentroDeEvidencias(fila.ruta_imagen)) continue;
        const absoluta = path.resolve(fila.ruta_imagen);
        if (rutasConservadas.has(absoluta) || !fs.existsSync(absoluta)) continue;
        fs.unlinkSync(absoluta);
    }
    if (cambios) persistir();
}

function filas(sql, params = []) {
    const stmt = db.prepare(sql);
    stmt.bind(params);
    const salida = [];
    while (stmt.step()) salida.push(stmt.getAsObject());
    stmt.free();
    return salida;
}

function existe(messageId) {
    return filas('SELECT id FROM modulaciones WHERE message_id = ?', [messageId]).length > 0;
}

function insertar(row) {
    db.run(
        `INSERT INTO modulaciones (
            message_id, fecha, hora, fecha_hora, dt, placa, cliente, novedad, cantidad, texto_completo,
            ruta_imagen, mime_imagen, chat_id, chat_nombre, sin_imagen, fallo_descarga, completo,
            fuente, estado, reenvio_estado, ia_nota, ia_estado, creado_en
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            row.message_id,
            row.fecha,
            row.hora,
            row.fecha_hora,
            row.dt || '',
            row.placa || '',
            row.cliente || '',
            row.novedad || '',
            row.cantidad || '',
            row.texto_completo || '',
            row.ruta_imagen || null,
            row.mime_imagen || null,
            row.chat_id || '',
            row.chat_nombre || '',
            row.sin_imagen ? 1 : 0,
            row.fallo_descarga ? 1 : 0,
            row.completo ? 1 : 0,
            row.fuente || 'tiempo-real',
            row.estado || 'pendiente',
            row.reenvio_estado || 'apagado',
            row.ia_nota || '',
            row.ia_estado || '',
            row.creado_en
        ]
    );
    const id = filas('SELECT last_insert_rowid() AS id')[0].id;
    persistir();
    cambios.emit('pendiente', { tipo: 'upsert', id });
    return obtener(id);
}

function obtener(id) {
    return filas('SELECT * FROM modulaciones WHERE id = ?', [id])[0] || null;
}

function eliminar(id) {
    const actual = obtener(id);
    if (!actual) return null;
    encolarEliminacion(actual);
    db.run('DELETE FROM modulaciones WHERE id = ?', [id]);
    persistir();
    cambios.emit('pendiente', { tipo: 'delete', messageId: actual.message_id });
    return actual;
}

function actualizar(id, campos) {
    const actual = obtener(id);
    if (!actual) return null;
    const permitidos = ['dt', 'placa', 'cliente', 'novedad', 'cantidad', 'estado', 'ia_nota', 'ia_estado', 'reenvio_estado', 'completo', 'ruta_imagen', 'mime_imagen', 'sin_imagen', 'fallo_descarga'];
    const sets = [];
    const valores = [];
    for (const clave of permitidos) {
        if (campos[clave] !== undefined) {
            sets.push(`${clave} = ?`);
            valores.push(campos[clave]);
        }
    }
    if (!sets.length) return actual;
    sets.push(
        "sync_estado = 'pendiente'",
        "sync_error = ''",
        'sync_version = COALESCE(sync_version, 0) + 1'
    );
    valores.push(id);
    db.run(`UPDATE modulaciones SET ${sets.join(', ')} WHERE id = ?`, valores);
    persistir();
    cambios.emit('pendiente', { tipo: 'upsert', id });
    return obtener(id);
}

function encolarEliminacion(fila) {
    if (!fila?.message_id) return;
    db.run(
        `INSERT INTO sync_eliminaciones (message_id, evidencia_remota, creado_en, intentos, error)
         VALUES (?, ?, ?, 0, '')
         ON CONFLICT(message_id) DO UPDATE SET
            evidencia_remota = excluded.evidencia_remota,
            creado_en = excluded.creado_en,
            error = ''`,
        [fila.message_id, fila.evidencia_remota || null, new Date().toISOString()]
    );
}

function listarPendientesSincronizacion(limite = 50) {
    return filas(
        `SELECT * FROM modulaciones
         WHERE sync_estado IS NULL OR sync_estado != 'sincronizado'
         ORDER BY COALESCE(sync_ultimo_intento, creado_en, '') ASC, id ASC
         LIMIT ?`,
        [Math.min(500, Math.max(1, Number(limite) || 50))]
    );
}

function marcarIntentoSincronizacion(id) {
    db.run(
        `UPDATE modulaciones
         SET sync_estado = 'sincronizando',
             sync_intentos = COALESCE(sync_intentos, 0) + 1,
             sync_ultimo_intento = ?,
             sync_error = ''
         WHERE id = ?`,
        [new Date().toISOString(), id]
    );
    persistir();
}

function marcarErrorSincronizacion(id, error, version) {
    db.run(
        `UPDATE modulaciones
         SET sync_estado = 'error', sync_error = ?
         WHERE id = ? AND COALESCE(sync_version, 0) = ?`,
        [String(error || 'Error desconocido').slice(0, 1000), id, Number(version) || 0]
    );
    persistir();
}

function marcarSincronizada(id, evidencia = {}, version = 0) {
    const ahora = new Date().toISOString();
    db.run(
        `UPDATE modulaciones
         SET sync_estado = 'sincronizado',
             sync_error = '',
             sync_sincronizado_en = ?,
             evidencia_remota = ?,
             evidencia_hash = ?,
             evidencia_bytes_original = ?,
             evidencia_bytes_comprimida = ?,
             evidencia_mime_remota = ?
         WHERE id = ? AND COALESCE(sync_version, 0) = ?`,
        [
            ahora,
            evidencia.ruta || null,
            evidencia.hash || null,
            evidencia.bytesOriginales ?? null,
            evidencia.bytesComprimidos ?? null,
            evidencia.mime || null,
            id,
            Number(version) || 0
        ]
    );
    persistir();
    return obtener(id);
}

function listarEliminacionesPendientes(limite = 50) {
    return filas(
        `SELECT * FROM sync_eliminaciones
         ORDER BY COALESCE(ultimo_intento, creado_en) ASC
         LIMIT ?`,
        [Math.min(500, Math.max(1, Number(limite) || 50))]
    );
}

function marcarIntentoEliminacion(messageId, error = null) {
    db.run(
        `UPDATE sync_eliminaciones
         SET intentos = COALESCE(intentos, 0) + 1,
             ultimo_intento = ?,
             error = ?
         WHERE message_id = ?`,
        [new Date().toISOString(), error ? String(error).slice(0, 1000) : '', messageId]
    );
    persistir();
}

function completarEliminacion(messageId) {
    db.run('DELETE FROM sync_eliminaciones WHERE message_id = ?', [messageId]);
    persistir();
}

function prepararBackfill() {
    db.run(
        `UPDATE modulaciones
         SET sync_estado = 'pendiente', sync_error = ''
         WHERE sync_estado IS NULL OR sync_estado != 'sincronizado'`
    );
    persistir();
}

function resumenSincronizacion() {
    const porEstado = filas(`
        SELECT COALESCE(sync_estado, 'pendiente') AS estado, COUNT(*) AS n
        FROM modulaciones
        GROUP BY COALESCE(sync_estado, 'pendiente')
    `);
    const eliminaciones = filas('SELECT COUNT(*) AS n FROM sync_eliminaciones')[0].n;
    return {
        porEstado: Object.fromEntries(porEstado.map((fila) => [fila.estado, fila.n])),
        eliminacionesPendientes: eliminaciones
    };
}

function onCambio(listener) {
    cambios.on('pendiente', listener);
    return () => cambios.off('pendiente', listener);
}

function listar({ q = '', estado = '', ia = '', desde = '', hasta = '', limite = 500 } = {}) {
    const where = [];
    const params = [];
    if (estado) {
        where.push('estado = ?');
        params.push(estado);
    }
    if (ia === 'sin-revisar') {
        where.push("(ia_estado IS NULL OR ia_estado = '' OR ia_estado = 'sin-revisar')");
    } else if (ia === 'revisada') {
        where.push("ia_estado IN ('organizada', 'revision-manual')");
    } else if (ia === 'organizada' || ia === 'revision-manual') {
        where.push('ia_estado = ?');
        params.push(ia);
    }
    if (desde) {
        where.push('fecha >= ?');
        params.push(desde);
    }
    if (hasta) {
        where.push('fecha <= ?');
        params.push(hasta);
    }
    if (q) {
        where.push('(dt LIKE ? OR placa LIKE ? OR cliente LIKE ? OR novedad LIKE ? OR cantidad LIKE ? OR texto_completo LIKE ?)');
        const like = `%${q}%`;
        params.push(like, like, like, like, like, like);
    }
    const sql = `
        SELECT id, message_id, fecha, hora, dt, placa, cliente, novedad, cantidad, sin_imagen, fallo_descarga,
               completo, fuente, estado, reenvio_estado, ia_estado, ia_nota, chat_nombre,
               CASE WHEN ruta_imagen IS NULL OR ruta_imagen = '' THEN 0 ELSE 1 END AS tiene_imagen
        FROM modulaciones
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY fecha_hora DESC, id DESC
        LIMIT ?
    `;
    params.push(Math.min(1000, Math.max(1, Number(limite) || 500)));
    return filas(sql, params);
}

function listarParaExportar({ desde = '', hasta = '' } = {}) {
    const where = [];
    const params = [];
    if (desde) {
        where.push('fecha >= ?');
        params.push(desde);
    }
    if (hasta) {
        where.push('fecha <= ?');
        params.push(hasta);
    }
    return filas(
        `SELECT * FROM modulaciones ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY fecha_hora ASC, id ASC`,
        params
    );
}

function ultimaFecha() {
    const fila = filas("SELECT MAX(fecha) AS fecha FROM modulaciones WHERE fecha IS NOT NULL AND fecha != ''")[0];
    return fila?.fecha || '';
}

function fechaBogota(fecha = new Date()) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bogota',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).format(fecha);
}

function restarDiasIso(iso, dias) {
    const [anio, mes, dia] = String(iso).split('-').map(Number);
    const fecha = new Date(Date.UTC(anio, mes - 1, dia));
    fecha.setUTCDate(fecha.getUTCDate() - dias);
    return fecha.toISOString().slice(0, 10);
}

function recientes(dias = 14) {
    const hoy = fechaBogota();
    const desde = restarDiasIso(hoy, dias - 1);
    const conteos = filas(
        `SELECT fecha, COUNT(*) AS n
         FROM modulaciones
         WHERE fecha >= ? AND fecha <= ?
         GROUP BY fecha`,
        [desde, hoy]
    );
    const mapa = new Map(conteos.map((fila) => [fila.fecha, fila.n]));
    const lista = [];
    for (let i = dias - 1; i >= 0; i -= 1) {
        const fecha = restarDiasIso(hoy, i);
        lista.push({ fecha, n: mapa.get(fecha) || 0 });
    }
    return lista;
}

function conteoPorMes() {
    return filas(`
        SELECT substr(fecha, 1, 7) AS mes, COUNT(*) AS n
        FROM modulaciones
        WHERE fecha IS NOT NULL AND fecha != ''
        GROUP BY mes
        ORDER BY mes DESC
    `).map((fila) => ({ mes: fila.mes, n: fila.n }));
}

function resumen() {
    const total = filas('SELECT COUNT(*) AS n FROM modulaciones')[0].n;
    const pendientes = filas("SELECT COUNT(*) AS n FROM modulaciones WHERE estado = 'pendiente'")[0].n;
    const confirmadas = filas("SELECT COUNT(*) AS n FROM modulaciones WHERE estado = 'confirmada'")[0].n;
    const sinImagen = filas('SELECT COUNT(*) AS n FROM modulaciones WHERE ruta_imagen IS NULL OR ruta_imagen = ""')[0].n;
    const sinDt = filas("SELECT COUNT(*) AS n FROM modulaciones WHERE dt IS NULL OR dt = ''")[0].n;
    const incompletas = filas('SELECT COUNT(*) AS n FROM modulaciones WHERE completo = 0')[0].n;
    const iaOrganizadas = filas("SELECT COUNT(*) AS n FROM modulaciones WHERE ia_estado = 'organizada'")[0].n;
    const iaManual = filas("SELECT COUNT(*) AS n FROM modulaciones WHERE ia_estado = 'revision-manual'")[0].n;
    const iaSinRevisar = filas(
        "SELECT COUNT(*) AS n FROM modulaciones WHERE ia_estado IS NULL OR ia_estado = '' OR ia_estado = 'sin-revisar'"
    )[0].n;
    return {
        total,
        pendientes,
        confirmadas,
        sinImagen,
        sinDt,
        incompletas,
        iaOrganizadas,
        iaManual,
        iaRevisadas: iaOrganizadas + iaManual,
        iaSinRevisar,
        ultimaFecha: ultimaFecha(),
        recientes: recientes(),
        porMes: conteoPorMes()
    };
}

function siguienteSinRevisar() {
    return filas(
        `SELECT * FROM modulaciones
         WHERE ia_estado IS NULL OR ia_estado = '' OR ia_estado = 'sin-revisar'
         ORDER BY fecha_hora ASC, id ASC
         LIMIT 1`
    )[0] || null;
}

function contarSinRevisar() {
    return filas(
        `SELECT COUNT(*) AS n FROM modulaciones
         WHERE ia_estado IS NULL OR ia_estado = '' OR ia_estado = 'sin-revisar'`
    )[0].n;
}

function incompletas(limite = 10) {
    return filas(
        `SELECT * FROM modulaciones
         WHERE completo = 0 AND texto_completo IS NOT NULL AND texto_completo != ''
         ORDER BY fecha_hora DESC
         LIMIT ?`,
        [limite]
    );
}

module.exports = {
    abrir,
    existe,
    insertar,
    obtener,
    eliminar,
    actualizar,
    listar,
    listarParaExportar,
    resumen,
    conteoPorMes,
    ultimaFecha,
    siguienteSinRevisar,
    contarSinRevisar,
    incompletas,
    listarPendientesSincronizacion,
    marcarIntentoSincronizacion,
    marcarErrorSincronizacion,
    marcarSincronizada,
    listarEliminacionesPendientes,
    marcarIntentoEliminacion,
    completarEliminacion,
    prepararBackfill,
    resumenSincronizacion,
    onCambio,
    CARPETA_EVIDENCIAS
};
