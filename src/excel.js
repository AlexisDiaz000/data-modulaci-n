const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');

function nombreEvidencia(fila) {
    const base = path.basename(fila.ruta_imagen || '');
    return `${fila.id}_${base}`;
}

async function crearLibro(filas) {
    const libro = new ExcelJS.Workbook();
    libro.creator = 'Registro de modulaciones';
    const hoja = libro.addWorksheet('Modulaciones');
    hoja.columns = [
        { header: 'Fecha', key: 'fecha', width: 14 },
        { header: 'Hora', key: 'hora', width: 10 },
        { header: 'DT', key: 'dt', width: 20 },
        { header: 'Placa', key: 'placa', width: 14 },
        { header: 'Cliente', key: 'cliente', width: 28 },
        { header: 'Novedad', key: 'novedad', width: 55 },
        { header: 'Cantidad', key: 'cantidad', width: 22 },
        { header: 'Imagen', key: 'imagen', width: 32 },
        { header: 'Texto completo', key: 'texto', width: 60 },
        { header: 'Estado', key: 'estado', width: 14 },
        { header: 'Cómo entró', key: 'fuente', width: 16 }
    ];
    hoja.getRow(1).font = { bold: true };
    hoja.autoFilter = { from: 'A1', to: 'K1' };
    hoja.views = [{ state: 'frozen', ySplit: 1 }];

    for (const fila of filas) {
        const relativa = fila.ruta_imagen ? `evidencias/${nombreEvidencia(fila)}` : '';
        const agregada = hoja.addRow({
            fecha: fila.fecha || '',
            hora: fila.hora || '',
            dt: fila.dt || '',
            placa: fila.placa || '',
            cliente: fila.cliente || '',
            novedad: fila.novedad || '',
            cantidad: fila.cantidad || '',
            imagen: relativa ? 'Abrir imagen' : 'Sin imagen',
            texto: fila.texto_completo || '',
            estado: fila.estado || '',
            fuente: fila.fuente || ''
        });
        if (relativa) {
            agregada.getCell('imagen').value = { text: 'Abrir imagen', hyperlink: relativa };
        }
        agregada.alignment = { vertical: 'top', wrapText: true };
    }

    return libro.xlsx.writeBuffer();
}

async function exportarZip(filas) {
    const zip = new JSZip();
    const xlsx = await crearLibro(filas);
    zip.file('modulaciones.xlsx', Buffer.from(xlsx));
    const carpeta = zip.folder('evidencias');
    let imagenes = 0;
    for (const fila of filas) {
        if (!fila.ruta_imagen || !fs.existsSync(fila.ruta_imagen)) continue;
        carpeta.file(nombreEvidencia(fila), fs.readFileSync(fila.ruta_imagen));
        imagenes += 1;
    }
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    return { buffer, imagenes, registros: filas.length };
}

module.exports = { exportarZip };
