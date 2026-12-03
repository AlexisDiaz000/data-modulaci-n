import { createClient } from '@supabase/supabase-js';
import './styles.css';

const BUCKET = 'modulaciones-evidencias';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const app = document.querySelector('#app');
const estado = {
    filas: [],
    seleccion: null,
    mes: '',
    busqueda: '',
    filtroEstado: '',
    desde: '',
    hasta: '',
    firmas: new Map()
};

function elemento(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

function fechaLarga(iso) {
    const [anio, mes, dia] = String(iso || '').split('-').map(Number);
    if (!anio || !mes || !dia) return 'sin fecha';
    return new Intl.DateTimeFormat('es-CO', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC'
    }).format(new Date(Date.UTC(anio, mes - 1, dia, 12)));
}

function etiquetaMes(mes) {
    const [anio, numero] = String(mes || '').split('-');
    const nombre = MESES[Number(numero) - 1] || mes;
    return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${anio}`;
}

function textoEstado(valor) {
    return valor === 'confirmada' ? 'Confirmada' : 'Pendiente';
}

function textoRevision(valor) {
    if (valor === 'organizada') return 'Revisada';
    if (valor === 'revision-manual') return 'Falta un dato';
    return 'Sin revisar';
}

function visibles() {
    const consulta = estado.busqueda.trim().toLocaleLowerCase('es');
    return estado.filas.filter((fila) => {
        if (estado.filtroEstado && fila.estado !== estado.filtroEstado) return false;
        if (estado.desde && String(fila.fecha || '') < estado.desde) return false;
        if (estado.hasta && String(fila.fecha || '') > estado.hasta) return false;
        if (estado.mes && !String(fila.fecha || '').startsWith(estado.mes)) return false;
        if (!consulta) return true;
        return [fila.dt, fila.placa, fila.cliente, fila.novedad, fila.cantidad]
            .join(' ')
            .toLocaleLowerCase('es')
            .includes(consulta);
    });
}

function resumen(lista) {
    const pendientes = lista.filter((fila) => fila.estado !== 'confirmada').length;
    const sinImagen = lista.filter((fila) => !fila.evidencia_ruta).length;
    const fechas = lista.map((fila) => fila.fecha).filter(Boolean).sort();
    const cobertura = fechas.length
        ? `Cobertura del ${fechaLarga(fechas[0])} al ${fechaLarga(fechas.at(-1))}.`
        : 'Todavía no hay fechas en el archivo.';
    return `${lista.length} registros · ${pendientes} pendientes · ${sinImagen} sin imagen. ${cobertura}`;
}

function pintarEtiqueta(valor, tipo) {
    const span = elemento('span', `etiqueta ${tipo || ''}`.trim(), valor);
    return span;
}

function pintarMeses() {
    const conteo = new Map();
    for (const fila of estado.filas) {
        const mes = String(fila.fecha || '').slice(0, 7);
        if (mes) conteo.set(mes, (conteo.get(mes) || 0) + 1);
    }
    const caja = document.querySelector('#meses');
    caja.replaceChildren();
    for (const [mes, cantidad] of [...conteo.entries()].sort().reverse()) {
        const boton = elemento('button', '', `${etiquetaMes(mes)} · ${cantidad}`);
        boton.type = 'button';
        boton.setAttribute('aria-pressed', estado.mes === mes ? 'true' : 'false');
        boton.addEventListener('click', () => {
            estado.mes = estado.mes === mes ? '' : mes;
            pintar();
        });
        caja.append(boton);
    }
}

function pintarTabla(lista) {
    const cuerpo = document.querySelector('#cuerpo');
    const vacio = document.querySelector('#vacio');
    cuerpo.replaceChildren();
    vacio.hidden = lista.length > 0;
    for (const fila of lista) {
        const tr = document.createElement('tr');
        tr.tabIndex = 0;
        tr.setAttribute('aria-selected', fila.id === estado.seleccion ? 'true' : 'false');
        const abrir = () => {
            estado.seleccion = fila.id;
            pintar();
        };
        tr.addEventListener('click', abrir);
        tr.addEventListener('keydown', (evento) => {
            if (evento.key === 'Enter' || evento.key === ' ') {
                evento.preventDefault();
                abrir();
            }
        });
        const celdas = [
            fila.fecha || '',
            fila.hora || '',
            fila.dt || 'Sin DT',
            fila.placa || '',
            fila.cliente || '',
            fila.cantidad || ''
        ];
        for (const valor of celdas) tr.append(elemento('td', '', valor));
        const imagen = document.createElement('td');
        imagen.append(pintarEtiqueta(fila.evidencia_ruta ? 'Sí' : 'No', fila.evidencia_ruta ? 'ok' : 'mal'));
        const revision = document.createElement('td');
        revision.append(pintarEtiqueta(textoRevision(fila.ia_estado), fila.ia_estado === 'organizada' ? 'ok' : ''));
        tr.append(imagen, revision);
        cuerpo.append(tr);
    }
}

async function urlFirmada(ruta) {
    if (!ruta) return '';
    const guardada = estado.firmas.get(ruta);
    if (guardada && guardada.vence > Date.now()) return guardada.url;
    const { data, error } = await estado.cliente.storage.from(BUCKET).createSignedUrl(ruta, 300);
    if (error || !data?.signedUrl) throw new Error('No se pudo abrir la evidencia.');
    estado.firmas.set(ruta, { url: data.signedUrl, vence: Date.now() + 240000 });
    return data.signedUrl;
}

function dato(lista, nombre, valor) {
    lista.append(elemento('dt', '', nombre), elemento('dd', '', valor || '—'));
}

async function pintarDetalle(lista) {
    const detalle = document.querySelector('#detalle');
    const fila = lista.find((item) => item.id === estado.seleccion) || lista[0] || null;
    detalle.replaceChildren();
    if (!fila) {
        detalle.append(elemento('p', 'vacio', 'No hay registros para esta búsqueda.'));
        return;
    }
    estado.seleccion = fila.id;
    detalle.append(elemento('h2', '', fila.dt || 'Sin DT'));
    const datos = document.createElement('dl');
    dato(datos, 'Fecha', `${fechaLarga(fila.fecha)} ${fila.hora || ''}`.trim());
    dato(datos, 'Placa', fila.placa);
    dato(datos, 'Cliente', fila.cliente);
    dato(datos, 'Cantidad', fila.cantidad);
    dato(datos, 'Novedad', fila.novedad);
    dato(datos, 'Estado', textoEstado(fila.estado));
    dato(datos, 'Revisión', fila.ia_nota || textoRevision(fila.ia_estado));
    if (fila.fallo_descarga) dato(datos, 'Evidencia', 'La foto no se pudo descargar.');
    detalle.append(datos);
    if (!fila.evidencia_ruta) {
        detalle.append(elemento('p', 'ayuda', 'Este registro no tiene imagen.'));
        return;
    }
    try {
        const imagen = document.createElement('img');
        imagen.alt = `Evidencia de ${fila.dt || 'la modulación'}`;
        imagen.src = await urlFirmada(fila.evidencia_ruta);
        detalle.append(imagen);
    } catch (error) {
        detalle.append(elemento('p', 'alerta', error.message));
    }
}

function pintar() {
    const lista = visibles();
    document.querySelector('#resumen').textContent = resumen(estado.filas);
    pintarMeses();
    pintarTabla(lista);
    pintarDetalle(lista);
}

function construir() {
    const pagina = elemento('main', 'pagina');
    const cabecera = elemento('header', 'cabecera');
    const titulo = document.createElement('div');
    titulo.append(
        elemento('h1', '', 'Consulta de modulaciones'),
        elemento('p', '', 'Solo lectura. Los cambios se hacen en el registro local.')
    );
    cabecera.append(titulo);
    const resumenNodo = elemento('p', 'resumen', 'Cargando el archivo…');
    resumenNodo.id = 'resumen';
    const meses = elemento('nav', 'meses');
    meses.id = 'meses';
    meses.setAttribute('aria-label', 'Meses archivados');
    const filtros = elemento('form', 'filtros');
    filtros.addEventListener('submit', (evento) => evento.preventDefault());
    const buscar = document.createElement('input');
    buscar.id = 'buscar';
    buscar.type = 'search';
    buscar.placeholder = 'DT, placa, cliente o producto';
    const etiquetaBuscar = elemento('label', '', 'Buscar');
    etiquetaBuscar.append(buscar);
    const estadoSelect = document.createElement('select');
    estadoSelect.id = 'estado';
    for (const [valor, texto] of [['', 'Todos'], ['pendiente', 'Pendientes'], ['confirmada', 'Confirmadas']]) {
        const opcion = document.createElement('option');
        opcion.value = valor;
        opcion.textContent = texto;
        estadoSelect.append(opcion);
    }
    const etiquetaEstado = elemento('label', '', 'Estado');
    etiquetaEstado.append(estadoSelect);
    const desde = document.createElement('input');
    desde.type = 'date';
    const hasta = document.createElement('input');
    hasta.type = 'date';
    const etiquetaDesde = elemento('label', '', 'Desde');
    const etiquetaHasta = elemento('label', '', 'Hasta');
    etiquetaDesde.append(desde);
    etiquetaHasta.append(hasta);
    const limpiar = elemento('button', '', 'Limpiar');
    limpiar.type = 'button';
    filtros.append(etiquetaBuscar, etiquetaEstado, etiquetaDesde, etiquetaHasta, limpiar);
    const trabajo = elemento('section', 'trabajo');
    const tabla = elemento('div', 'tabla-wrap');
    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const encabezado = document.createElement('tr');
    for (const nombre of ['Fecha', 'Hora', 'DT', 'Placa', 'Cliente', 'Cantidad', 'Imagen', 'Revisión']) {
        encabezado.append(elemento('th', '', nombre));
    }
    thead.append(encabezado);
    const cuerpo = document.createElement('tbody');
    cuerpo.id = 'cuerpo';
    table.append(thead, cuerpo);
    const vacio = elemento('p', 'vacio', 'No hay modulaciones para esta búsqueda.');
    vacio.id = 'vacio';
    vacio.hidden = true;
    tabla.append(table, vacio);
    const detalle = elemento('aside', 'detalle');
    detalle.id = 'detalle';
    trabajo.append(tabla, detalle);
    pagina.append(cabecera, resumenNodo, meses, filtros, trabajo);
    app.replaceChildren(pagina);

    buscar.addEventListener('input', () => {
        estado.busqueda = buscar.value;
        pintar();
    });
    estadoSelect.addEventListener('change', () => {
        estado.filtroEstado = estadoSelect.value;
        pintar();
    });
    desde.addEventListener('change', () => {
        estado.desde = desde.value;
        pintar();
    });
    hasta.addEventListener('change', () => {
        estado.hasta = hasta.value;
        pintar();
    });
    limpiar.addEventListener('click', () => {
        estado.busqueda = '';
        estado.filtroEstado = '';
        estado.desde = '';
        estado.hasta = '';
        estado.mes = '';
        buscar.value = '';
        estadoSelect.value = '';
        desde.value = '';
        hasta.value = '';
        pintar();
    });
}

function mostrarError(mensaje) {
    app.replaceChildren(elemento('main', 'pagina', ''));
    app.firstChild.append(
        elemento('h1', '', 'Consulta de modulaciones'),
        elemento('p', 'alerta', mensaje)
    );
}

async function cargar() {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const clave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !clave || clave.startsWith('sb_secret_')) {
        mostrarError('Falta la configuración pública de Supabase.');
        return;
    }
    estado.cliente = createClient(url, clave, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
    const { data, error } = await estado.cliente
        .from('consulta_modulaciones')
        .select('id, fecha, hora, dt, placa, cliente, novedad, cantidad, estado, ia_estado, ia_nota, completo, sin_imagen, fallo_descarga, evidencia_ruta, evidencia_mime')
        .order('fecha', { ascending: false })
        .order('id', { ascending: false })
        .limit(1000);
    if (error) {
        mostrarError('No se pudo leer el archivo. Revisa la conexión e inténtalo de nuevo.');
        return;
    }
    estado.filas = data || [];
    estado.seleccion = estado.filas[0]?.id || null;
    construir();
    pintar();
}

cargar().catch(() => mostrarError('No se pudo abrir la consulta.'));
