const fs = require('fs');
const path = require('path');
const config = require('./config');
const { limpiarTexto, tienePalabraActivacion, parsearModulacion, normalizarPlaca } = require('./parser');

const ARCHIVO_DB = path.join(__dirname, '..', 'data', 'modulaciones.sqlite');
const CARPETA_EVIDENCIAS = path.join(__dirname, '..', 'archivo-modulaciones');

let db = null;
let SQL = null;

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
            creado_en TEXT
        )
    `);
    const columnas = filas('PRAGMA table_info(modulaciones)').map((columna) => columna.name);
    if (!columnas.includes('ia_estado')) {
        db.run("ALTER TABLE modulaciones ADD COLUMN ia_estado TEXT DEFAULT ''");
    }
    if (!columnas.includes('cliente')) {
        db.run("ALTER TABLE modulaciones ADD COLUMN cliente TEXT DEFAULT ''");
    }
    limpiarTextosGuardados();
    return db;
}

function dentroDeEvidencias(ruta) {
    if (!ruta) return false;
    const relativa = path.relative(CARPETA_EVIDENCIAS, ruta);
    return Boolean(relativa) && !relativa.startsWith('..') && !path.isAbsolute(relativa);
}

function limpiarTextosGuardados() {
    const palabras = config.leer().palabrasClave;
    const actuales = filas('SELECT id, texto_completo, dt, placa, cliente, novedad, cantidad, ruta_imagen, completo, ia_estado FROM modulaciones');
    const rutasConservadas = new Set();
    let cambios = 0;
    for (const fila of actuales) {
        const texto = limpiarTexto(fila.texto_completo);
        if (!tienePalabraActivacion(texto, palabras)) {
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
    return obtener(id);
}

function obtener(id) {
    return filas('SELECT * FROM modulaciones WHERE id = ?', [id])[0] || null;
}

function eliminar(id) {
    const actual = obtener(id);
    if (!actual) return null;
    db.run('DELETE FROM modulaciones WHERE id = ?', [id]);
    persistir();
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
    valores.push(id);
    db.run(`UPDATE modulaciones SET ${sets.join(', ')} WHERE id = ?`, valores);
    persistir();
    return obtener(id);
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
    CARPETA_EVIDENCIAS
};
