const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('./config');
const db = require('./db');
const { revisarModulacion, estadoClave } = require('./ai');
const { exportarZip } = require('./excel');
const whatsapp = require('./whatsapp');
const cloudSync = require('./supabase');

const PORT = Number(process.env.PORT) || 3780;
const app = express();
let httpServer = null;
let shuttingDown = null;

app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

function camposCompletos(row) {
    return Boolean(row.dt && row.placa && row.cliente && row.novedad && row.cantidad && row.ruta_imagen);
}

function revisionTrasEdicion(actual, siguiente) {
    const completo = camposCompletos(siguiente);
    let iaEstado = actual.ia_estado || '';
    let iaNota = actual.ia_nota || '';
    if (iaEstado === 'revision-manual' && completo) {
        iaEstado = 'organizada';
        iaNota = 'Completada a mano. Ya no vuelve a la IA.';
    } else if (iaEstado === 'organizada' && !completo) {
        iaEstado = 'revision-manual';
        iaNota = 'Revisión manual. Falta algún dato después de la corrección.';
    }
    return { completo: completo ? 1 : 0, ia_estado: iaEstado, ia_nota: iaNota };
}

function textoCampo(cuerpo, clave, actual) {
    return cuerpo[clave] !== undefined ? String(cuerpo[clave]).trim() : String(actual[clave] || '');
}

function dentroDeEvidencias(ruta) {
    if (!ruta) return false;
    const raiz = path.resolve(db.CARPETA_EVIDENCIAS);
    const archivo = path.resolve(ruta);
    return archivo.startsWith(raiz + path.sep);
}

function tipoDeImagen(buffer) {
    if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
        return { mime: 'image/jpeg', ext: 'jpg' };
    }
    if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
        return { mime: 'image/png', ext: 'png' };
    }
    if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
        return { mime: 'image/webp', ext: 'webp' };
    }
    return null;
}

app.get('/api/status', (req, res) => {
    res.json({
        whatsapp: whatsapp.getEstado(),
        resumen: db.resumen(),
        ia: estadoClave(),
        supabase: cloudSync.estado()
    });
});

app.get('/api/config', (req, res) => {
    res.json({ ...config.leer(), ia: estadoClave() });
});

app.post('/api/config', (req, res) => {
    const guardado = config.guardar(req.body || {});
    res.json({ ...guardado, ia: estadoClave() });
});

app.get('/api/grupos', async (req, res) => {
    try {
        const grupos = await whatsapp.listarGrupos();
        res.json({ grupos });
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.get('/api/modulaciones', (req, res) => {
    res.json({
        filas: db.listar({
            q: req.query.q || '',
            estado: req.query.estado || '',
            ia: req.query.ia || '',
            desde: req.query.desde || '',
            hasta: req.query.hasta || '',
            limite: req.query.limite || 500
        })
    });
});

app.get('/api/modulaciones/:id', (req, res) => {
    const fila = db.obtener(Number(req.params.id));
    if (!fila) return res.status(404).json({ error: 'No existe ese registro.' });
    res.json(fila);
});

app.get('/api/modulaciones/:id/imagen', (req, res) => {
    const fila = db.obtener(Number(req.params.id));
    if (!fila?.ruta_imagen) return res.status(404).end();
    const archivo = path.resolve(fila.ruta_imagen);
    if (!dentroDeEvidencias(archivo)) return res.status(403).end();
    res.sendFile(archivo);
});

app.patch('/api/modulaciones/:id', (req, res) => {
    const actual = db.obtener(Number(req.params.id));
    if (!actual) return res.status(404).json({ error: 'No existe ese registro.' });
    const cuerpo = req.body || {};
    const dt = textoCampo(cuerpo, 'dt', actual);
    const placa = textoCampo(cuerpo, 'placa', actual);
    const cliente = textoCampo(cuerpo, 'cliente', actual);
    const novedad = textoCampo(cuerpo, 'novedad', actual);
    const cantidad = textoCampo(cuerpo, 'cantidad', actual);
    const estado = cuerpo.estado === 'confirmada' ? 'confirmada' : cuerpo.estado === 'pendiente' ? 'pendiente' : actual.estado;
    const marca = revisionTrasEdicion(actual, { ...actual, dt, placa, cliente, novedad, cantidad });
    const actualizado = db.actualizar(actual.id, {
        dt,
        placa,
        cliente,
        novedad,
        cantidad,
        estado,
        completo: marca.completo,
        ia_estado: marca.ia_estado,
        ia_nota: marca.ia_nota
    });
    res.json(actualizado);
});

app.delete('/api/modulaciones/:id', (req, res) => {
    const actual = db.eliminar(Number(req.params.id));
    if (!actual) return res.status(404).json({ error: 'No existe ese registro.' });
    if (actual.ruta_imagen && dentroDeEvidencias(actual.ruta_imagen) && fs.existsSync(actual.ruta_imagen)) {
        fs.unlinkSync(actual.ruta_imagen);
    }
    res.json({ ok: true });
});

app.post('/api/modulaciones/:id/imagen', (req, res) => {
    const actual = db.obtener(Number(req.params.id));
    if (!actual) return res.status(404).json({ error: 'No existe ese registro.' });
    const crudo = String(req.body?.imagenBase64 || '').replace(/\s+/g, '');
    if (!crudo) return res.status(400).json({ error: 'Elige una foto de este computador.' });
    let buffer;
    try {
        buffer = Buffer.from(crudo, 'base64');
    } catch (error) {
        return res.status(400).json({ error: 'La foto no se pudo leer.' });
    }
    if (!buffer.length || buffer.length > 8 * 1024 * 1024) {
        return res.status(400).json({ error: 'La foto debe pesar menos de 8 MB.' });
    }
    const tipo = tipoDeImagen(buffer);
    if (!tipo) return res.status(400).json({ error: 'Elige una foto jpg, png o webp.' });
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(actual.fecha || '') ? actual.fecha : new Date().toISOString().slice(0, 10);
    const carpeta = path.join(db.CARPETA_EVIDENCIAS, fecha.slice(0, 7));
    fs.mkdirSync(carpeta, { recursive: true });
    const ruta = path.join(carpeta, `${fecha}_manual_${actual.id}_${Date.now()}.${tipo.ext}`);
    fs.writeFileSync(ruta, buffer);
    const anterior = actual.ruta_imagen;
    if (anterior && anterior !== ruta && dentroDeEvidencias(anterior) && fs.existsSync(anterior)) {
        fs.unlinkSync(anterior);
    }
    const marca = revisionTrasEdicion(actual, { ...actual, ruta_imagen: ruta });
    const actualizado = db.actualizar(actual.id, {
        ruta_imagen: ruta,
        mime_imagen: tipo.mime,
        sin_imagen: 0,
        fallo_descarga: 0,
        completo: marca.completo,
        ia_estado: marca.ia_estado,
        ia_nota: marca.ia_nota
    });
    res.json(actualizado);
});

function guardarRevision(fila, resultado) {
    return db.actualizar(fila.id, {
        dt: resultado.campos.dt,
        placa: resultado.campos.placa,
        cliente: resultado.campos.cliente,
        novedad: resultado.campos.novedad,
        cantidad: resultado.campos.cantidad,
        completo: resultado.completo ? 1 : 0,
        ia_nota: resultado.ia_nota,
        ia_estado: resultado.ia_estado
    });
}

async function organizarSiguiente() {
    const fila = db.siguienteSinRevisar();
    if (!fila) {
        return { ok: true, vacio: true, quedan: 0, nota: 'No quedan modulaciones sin revisar.' };
    }
    const resultado = await revisarModulacion(fila);
    if (!resultado.ok) {
        return {
            ok: false,
            id: fila.id,
            detener: Boolean(resultado.detener),
            error: resultado.error,
            quedan: db.contarSinRevisar()
        };
    }
    const actualizado = guardarRevision(fila, resultado);
    return {
        ok: true,
        vacio: false,
        fila: actualizado,
        quedan: db.contarSinRevisar(),
        nota: `${resultado.ia_nota} Quedan ${db.contarSinRevisar()} sin revisar.`
    };
}

app.post('/api/modulaciones/:id/ia', async (req, res) => {
    const actual = db.obtener(Number(req.params.id));
    if (!actual) return res.status(404).json({ error: 'No existe ese registro.' });
    if (actual.ia_estado === 'organizada' || actual.ia_estado === 'revision-manual') {
        return res.json(actual);
    }
    const usarImagen = Boolean(req.body?.usarImagen) && actual.ruta_imagen;
    let imagen = {};
    if (usarImagen) {
        const fs = require('fs');
        if (fs.existsSync(actual.ruta_imagen)) {
            imagen = {
                imagenBase64: fs.readFileSync(actual.ruta_imagen).toString('base64'),
                mime: actual.mime_imagen || 'image/jpeg'
            };
        }
    }
    const resultado = await revisarModulacion(actual, imagen);
    if (!resultado.ok) return res.status(400).json(resultado);
    res.json(guardarRevision(actual, resultado));
});

app.post('/api/ia/siguiente', async (req, res) => {
    const resultado = await organizarSiguiente();
    if (!resultado.ok) return res.status(400).json(resultado);
    res.json(resultado);
});

app.post('/api/ia/pendientes', async (req, res) => {
    const resultado = await organizarSiguiente();
    if (!resultado.ok) return res.status(400).json(resultado);
    res.json(resultado);
});

app.post('/api/recoleccion/diagnostico', async (req, res) => {
    try {
        const informe = await whatsapp.diagnosticar(req.body?.desde);
        res.json(informe);
    } catch (error) {
        res.status(400).json({ error: error.message });
    }
});

app.post('/api/recoleccion', (req, res) => {
    whatsapp.recolectarFaltante()
        .then((jornada) => res.json(jornada))
        .catch((error) => res.status(400).json({ error: error.message }));
});

app.post('/api/supabase/sincronizar', async (req, res) => {
    try {
        const resumen = await cloudSync.ejecutar({
            limite: 100,
            hastaVaciar: Boolean(req.body?.hastaVaciar),
            origen: 'interfaz-local'
        });
        res.json(resumen);
    } catch (error) {
        res.status(503).json({ error: error.message });
    }
});

app.post('/api/reenvio/dia', (req, res) => {
    whatsapp.reenviarDia(req.body?.desde, req.body?.hasta)
        .then((jornada) => res.json(jornada))
        .catch((error) => res.status(400).json({ error: error.message }));
});

app.post('/api/rescate', (req, res) => {
    whatsapp.rescatar(req.body?.dias)
        .then((rescate) => res.json(rescate))
        .catch((error) => res.status(400).json({ error: error.message }));
});

app.post('/api/aviso', (req, res) => {
    whatsapp.publicarAviso()
        .then(() => res.json({ ok: true }))
        .catch((error) => res.status(400).json({ error: error.message }));
});

app.post('/api/whatsapp/reiniciar', (req, res) => {
    const actual = whatsapp.getEstado();
    if (actual.rescate?.corriendo || actual.jornada?.corriendo) {
        return res.status(409).json({ error: 'Espera a que termine la recolección antes de reiniciar WhatsApp.' });
    }
    whatsapp.reiniciar().catch((error) => {
        console.log(`Reinicio de WhatsApp falló: ${error.message}`);
    });
    res.status(202).json({ ok: true, estado: 'reiniciando' });
});

app.get('/api/export.zip', async (req, res) => {
    try {
        const filas = db.listarParaExportar({
            desde: req.query.desde || '',
            hasta: req.query.hasta || ''
        });
        const zip = await exportarZip(filas);
        const nombre = `modulaciones-${req.query.desde || 'inicio'}-a-${req.query.hasta || 'hoy'}.zip`;
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
        res.send(zip.buffer);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.use((req, res) => {
    if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'Ruta no encontrada.' });
    }
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

async function cerrarServidor() {
    if (!httpServer?.listening) return;
    await new Promise((resolve) => httpServer.close(() => resolve()));
}

async function apagar(signal) {
    if (shuttingDown) return shuttingDown;
    shuttingDown = (async () => {
        console.log(`Cerrando el registro (${signal})...`);
        const force = setTimeout(() => {
            console.error('El cierre tardó demasiado; se fuerza la salida.');
            process.exit(1);
        }, 25000);
        force.unref();
        await whatsapp.detener().catch((error) => {
            console.error(`No se pudo cerrar WhatsApp limpiamente: ${error.message}`);
        });
        await cloudSync.detener().catch((error) => {
            console.error(`No se pudo cerrar la sincronización limpiamente: ${error.message}`);
        });
        await cerrarServidor();
        clearTimeout(force);
        console.log('Registro cerrado sin dejar la sesión abierta.');
    })();
    return shuttingDown;
}

async function main() {
    require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
    await db.abrir();
    const estadoSupabase = cloudSync.iniciar();
    console.log(estadoSupabase.habilitada
        ? 'Supabase conectado: la cola se sincroniza sin bloquear WhatsApp.'
        : `Supabase pendiente: ${estadoSupabase.razon}`);
    await new Promise((resolve, reject) => {
        httpServer = app.listen(PORT, '127.0.0.1', () => {
            console.log(`Registro de modulaciones: http://127.0.0.1:${PORT}`);
            console.log('Abre esa dirección en el navegador de esta PC.');
            resolve();
        });
        httpServer.once('error', reject);
    });
    if (process.env.SKIP_WHATSAPP === '1') {
        console.log('WhatsApp omitido en esta ejecución.');
        return;
    }
    whatsapp.iniciar().catch((error) => {
        console.log(`WhatsApp no arrancó: ${error.message}`);
    });
}

process.once('SIGINT', () => apagar('Ctrl+C').catch((error) => {
    console.error(error);
    process.exitCode = 1;
}));
process.once('SIGTERM', () => apagar('SIGTERM').catch((error) => {
    console.error(error);
    process.exitCode = 1;
}));

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
