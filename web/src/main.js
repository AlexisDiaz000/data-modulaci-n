import { createClient } from '@supabase/supabase-js';
import '@fontsource-variable/space-grotesk';
import './styles.css';

const BUCKET = 'modulaciones-evidencias';
const CORREO_AUDITOR = 'auditor@consulta-modulaciones.app';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const COLUMNAS = 'id, fecha, hora, dt, placa, cliente, novedad, cantidad, estado, ia_estado, ia_nota, completo, sin_imagen, fallo_descarga, evidencia_ruta, evidencia_mime, fuente, campos_auditor';

const app = document.querySelector('#app');
const estado = {
    filas: [],
    seleccion: null,
    mes: '',
    busqueda: '',
    filtroEstado: '',
    soloSinImagen: false,
    soloVacios: false,
    desde: '',
    hasta: '',
    firmas: new Map(),
    sesion: null,
    creando: false,
    detalleClave: '',
    forzarDetalle: false,
    aviso: '',
    detalleToken: null,
    guardando: false
};

function elemento(etiqueta, clase, texto) {
    const nodo = document.createElement(etiqueta);
    if (clase) nodo.className = clase;
    if (texto !== undefined) nodo.textContent = texto;
    return nodo;
}

function trazo(svg, etiqueta, atributos) {
    const nodo = document.createElementNS('http://www.w3.org/2000/svg', etiqueta);
    for (const [nombre, valor] of Object.entries(atributos)) nodo.setAttribute(nombre, valor);
    svg.append(nodo);
}

function marca() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('marca-icono');
    const comun = { fill: 'none', stroke: 'currentColor', 'stroke-width': '3', 'stroke-linecap': 'square', 'stroke-linejoin': 'miter' };
    trazo(svg, 'path', { ...comun, d: 'M6 11h25v7h6l5 8v10h-5M11 36H6V11m25 7v18h-5m5-9h11' });
    trazo(svg, 'path', { ...comun, d: 'M12 18h13M12 25h9' });
    trazo(svg, 'circle', { ...comun, cx: '16', cy: '36', r: '4' });
    trazo(svg, 'circle', { ...comun, cx: '32', cy: '36', r: '4' });
    const caja = elemento('div', 'marca-caja');
    caja.append(svg);
    const nombres = elemento('div', 'marca-nombres');
    nombres.append(elemento('p', 'wordmark', 'Logistics'), elemento('p', 'rubro', 'Control operativo'));
    const bloque = elemento('div', 'marca');
    bloque.append(caja, nombres);
    return bloque;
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

function horaCorta(valor) {
    const coincidencia = String(valor || '').match(/^(\d{1,2}):(\d{2})/);
    if (!coincidencia) return '';
    return `${coincidencia[1].padStart(2, '0')}:${coincidencia[2]}`;
}

function texto(valor) {
    return String(valor || '').trim();
}

function tieneVacio(fila) {
    return !texto(fila.dt)
        || !texto(fila.placa)
        || !texto(fila.cliente)
        || !texto(fila.novedad)
        || !texto(fila.cantidad)
        || !fila.evidencia_ruta;
}

function faltantes(fila) {
    const lista = [];
    if (!texto(fila.dt)) lista.push('DT');
    if (!texto(fila.placa)) lista.push('placa');
    if (!texto(fila.cliente)) lista.push('cliente');
    if (!texto(fila.cantidad)) lista.push('cantidad');
    if (!texto(fila.novedad)) lista.push('novedad');
    if (!fila.evidencia_ruta) lista.push('foto');
    return lista;
}

function fraseFaltantes(lista) {
    if (!lista.length) return 'Este registro ya tiene los datos y la foto.';
    if (lista.length === 1) return `Falta ${lista[0]}.`;
    return `Faltan ${lista.slice(0, -1).join(', ')} y ${lista.at(-1)}.`;
}

function visibles() {
    const consulta = estado.busqueda.trim().toLocaleLowerCase('es');
    return estado.filas.filter((fila) => {
        if (estado.filtroEstado && fila.estado !== estado.filtroEstado) return false;
        if (estado.soloSinImagen && fila.evidencia_ruta) return false;
        if (estado.soloVacios && !tieneVacio(fila)) return false;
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

function cobertura(lista) {
    const fechas = lista.map((fila) => fila.fecha).filter(Boolean).sort();
    return fechas.length
        ? `Cobertura del ${fechaLarga(fechas[0])} al ${fechaLarga(fechas.at(-1))}.`
        : 'Todavía no hay fechas en el archivo.';
}

function pintarEtiqueta(valor, tipo) {
    return elemento('span', `etiqueta ${tipo || ''}`.trim(), valor);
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
        tr.setAttribute('aria-selected', !estado.creando && fila.id === estado.seleccion ? 'true' : 'false');
        const abrir = () => {
            estado.creando = false;
            estado.seleccion = fila.id;
            estado.aviso = '';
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
            horaCorta(fila.hora),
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
        if (fila.fuente === 'manual') revision.append(document.createTextNode(' '), pintarEtiqueta('Manual', 'ok'));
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

function campo(formulario, nombre, etiqueta, tipo, valor) {
    const label = elemento('label', '', etiqueta);
    const entrada = document.createElement(tipo === 'area' ? 'textarea' : 'input');
    entrada.name = nombre;
    if (tipo !== 'area') entrada.type = tipo;
    entrada.value = valor || '';
    if (tipo === 'date') entrada.required = true;
    label.append(entrada);
    formulario.append(label);
    return entrada;
}

function opcion(select, valor, textoOpcion, actual) {
    const nodo = document.createElement('option');
    nodo.value = valor;
    nodo.textContent = textoOpcion;
    nodo.selected = valor === actual;
    select.append(nodo);
}

function selector(formulario, nombre, etiqueta, pares, actual) {
    const label = elemento('label', '', etiqueta);
    const select = document.createElement('select');
    select.name = nombre;
    for (const [valor, textoOpcion] of pares) opcion(select, valor, textoOpcion, actual || '');
    label.append(select);
    formulario.append(label);
    return select;
}

function filaActual() {
    if (estado.creando) return null;
    return estado.filas.find((item) => item.id === estado.seleccion) || null;
}

function claveDetalle() {
    if (estado.creando) return 'nueva';
    return String(estado.seleccion || '');
}

async function pintarDetalle() {
    const detalle = document.querySelector('#detalle');
    const token = {};
    estado.detalleToken = token;
    const fila = filaActual();
    detalle.replaceChildren();
    if (!estado.creando && !fila) {
        detalle.append(elemento('p', 'vacio', 'No hay registros para esta búsqueda.'));
        return;
    }
    if (fila) estado.seleccion = fila.id;
    const titulo = estado.creando ? 'Nueva modulación' : (fila.dt || 'Sin DT');
    const encabezado = document.createElement('div');
    encabezado.append(elemento('h2', '', titulo));
    if (fila?.fuente === 'manual') encabezado.append(pintarEtiqueta('Añadida a mano', 'ok'));
    detalle.append(encabezado);
    detalle.append(elemento('p', 'ayuda', estado.creando
        ? 'Agrega la modulación que el recolector no trajo.'
        : fraseFaltantes(faltantes(fila))));
    if (estado.aviso) detalle.append(elemento('p', 'aviso', estado.aviso));

    if (!estado.sesion) {
        const datos = document.createElement('dl');
        dato(datos, 'Fecha', `${fechaLarga(fila.fecha)} ${horaCorta(fila.hora)}`.trim());
        dato(datos, 'Placa', fila.placa);
        dato(datos, 'Cliente', fila.cliente);
        dato(datos, 'Cantidad', fila.cantidad);
        dato(datos, 'Novedad', fila.novedad);
        dato(datos, 'Estado', textoEstado(fila.estado));
        dato(datos, 'Revisión', fila.ia_nota || textoRevision(fila.ia_estado));
        if (fila.fallo_descarga) dato(datos, 'Evidencia', 'La foto no se pudo descargar.');
        detalle.append(datos);
        detalle.append(elemento('p', 'ayuda', 'Entra con la clave del administrador para completar este registro o añadir otro.'));
        if (fila.evidencia_ruta) await mostrarImagen(detalle, fila, token);
        return;
    }

    const formulario = document.createElement('form');
    formulario.id = 'ficha';
    formulario.className = 'ficha';
    formulario.addEventListener('submit', (evento) => {
        evento.preventDefault();
        guardar(fila);
    });
    const parFecha = elemento('div', 'par');
    formulario.append(parFecha);
    const fecha = campo(parFecha, 'fecha', 'Fecha', 'date', fila?.fecha || '');
    const hora = campo(parFecha, 'hora', 'Hora', 'time', horaCorta(fila?.hora));
    const parIds = elemento('div', 'par');
    formulario.append(parIds);
    campo(parIds, 'dt', 'DT', 'text', fila?.dt || '');
    campo(parIds, 'placa', 'Placa', 'text', fila?.placa || '');
    campo(formulario, 'cliente', 'Cliente', 'text', fila?.cliente || '');
    campo(formulario, 'cantidad', 'Cantidad', 'text', fila?.cantidad || '');
    campo(formulario, 'novedad', 'Novedad', 'area', fila?.novedad || '');
    const parEstado = elemento('div', 'par');
    formulario.append(parEstado);
    selector(parEstado, 'estado', 'Estado', [['pendiente', 'Pendiente'], ['confirmada', 'Confirmada']], fila?.estado || 'pendiente');
    selector(parEstado, 'ia_estado', 'Revisión', [
        ['', 'Sin revisar'],
        ['revision-manual', 'Falta un dato'],
        ['organizada', 'Revisada']
    ], fila?.ia_estado || '');
    campo(formulario, 'ia_nota', 'Nota', 'area', fila?.ia_nota || '');
    const foto = campo(formulario, 'foto', fila?.evidencia_ruta ? 'Reemplazar foto' : 'Foto', 'file', '');
    foto.accept = 'image/jpeg,image/png,image/webp';
    const previa = document.createElement('img');
    previa.alt = '';
    previa.hidden = true;
    foto.addEventListener('change', () => {
        if (previa.dataset.local) URL.revokeObjectURL(previa.dataset.local);
        const archivo = foto.files?.[0];
        if (!archivo) {
            previa.hidden = true;
            return;
        }
        previa.dataset.local = URL.createObjectURL(archivo);
        previa.src = previa.dataset.local;
        previa.alt = 'Foto seleccionada';
        previa.hidden = false;
    });
    const acciones = elemento('div', 'ficha-acciones');
    const guardarBoton = elemento('button', 'primario', 'Guardar');
    guardarBoton.type = 'submit';
    guardarBoton.disabled = estado.guardando;
    acciones.append(guardarBoton);
    if (estado.creando) {
        const cancelar = elemento('button', '', 'Cancelar');
        cancelar.type = 'button';
        cancelar.addEventListener('click', () => {
            estado.creando = false;
            estado.aviso = '';
            estado.forzarDetalle = true;
            pintar();
        });
        acciones.append(cancelar);
    }
    formulario.append(acciones, previa);
    if (fila) {
        const quitarBoton = elemento('button', 'peligro', 'Quitar de la consulta');
        quitarBoton.type = 'button';
        quitarBoton.addEventListener('click', () => quitar(fila));
        formulario.append(quitarBoton);
    }
    detalle.append(formulario);
    if (estado.creando) fecha.focus();
    if (fila?.evidencia_ruta) await mostrarImagen(detalle, fila, token);
}

async function mostrarImagen(detalle, fila, token) {
    try {
        const imagen = document.createElement('img');
        imagen.alt = `Evidencia de ${fila.dt || 'la modulación'}`;
        imagen.src = await urlFirmada(fila.evidencia_ruta);
        if (estado.detalleToken !== token) return;
        detalle.append(imagen);
    } catch (error) {
        if (estado.detalleToken !== token) return;
        detalle.append(elemento('p', 'alerta', error.message));
    }
}

function pintarSesion() {
    const caja = document.querySelector('#acciones');
    caja.replaceChildren();
    if (estado.sesion) {
        const agregar = elemento('button', 'primario', 'Añadir modulación');
        agregar.type = 'button';
        agregar.addEventListener('click', () => {
            estado.creando = true;
            estado.aviso = '';
            estado.forzarDetalle = true;
            pintar();
        });
        const salir = elemento('button', '', 'Salir');
        salir.type = 'button';
        salir.addEventListener('click', async () => {
            await estado.cliente.auth.signOut();
            estado.sesion = null;
            estado.creando = false;
            estado.aviso = '';
            estado.forzarDetalle = true;
            pintarSesion();
            pintar();
        });
        caja.append(agregar, salir);
        return;
    }
    const clave = document.createElement('input');
    clave.type = 'password';
    clave.autocomplete = 'current-password';
    clave.placeholder = 'Clave del administrador';
    clave.setAttribute('aria-label', 'Clave del administrador');
    const entrar = elemento('button', 'primario', 'Entrar');
    entrar.type = 'button';
    const aviso = elemento('p', 'alerta', '');
    aviso.hidden = true;
    const enviar = async () => {
        aviso.hidden = true;
        entrar.disabled = true;
        const { data, error } = await estado.cliente.auth.signInWithPassword({
            email: CORREO_AUDITOR,
            password: clave.value
        });
        entrar.disabled = false;
        if (error || !data.session) {
            aviso.hidden = false;
            aviso.textContent = 'La clave del administrador no abre la edición.';
            return;
        }
        estado.sesion = data.session;
        estado.forzarDetalle = true;
        pintarSesion();
        pintar();
    };
    entrar.addEventListener('click', enviar);
    clave.addEventListener('keydown', (evento) => {
        if (evento.key === 'Enter') enviar();
    });
    caja.append(clave, entrar, aviso);
}

function pintar() {
    const lista = visibles();
    document.querySelector('#resumen').textContent = cobertura(estado.filas);
    pintarMeses();
    pintarTabla(lista);
    const clave = claveDetalle();
    if (estado.forzarDetalle || clave !== estado.detalleClave) {
        estado.forzarDetalle = false;
        estado.detalleClave = clave;
        pintarDetalle();
    }
}

function bloque(titulo, contenido) {
    const details = document.createElement('details');
    details.className = 'bloque';
    details.open = window.matchMedia('(min-width: 861px)').matches;
    const summary = document.createElement('summary');
    summary.textContent = titulo;
    details.append(summary, contenido);
    return details;
}

function construir() {
    const pagina = elemento('main', 'cascaron');
    const barra = elemento('aside', 'barra');
    barra.setAttribute('aria-label', 'Navegación del archivo');
    const acciones = elemento('div', 'acceso');
    acciones.id = 'acciones';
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
    for (const [valor, textoOpcion] of [['', 'Todos'], ['pendiente', 'Pendientes'], ['confirmada', 'Confirmadas']]) {
        opcion(estadoSelect, valor, textoOpcion, '');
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
    const tema = elemento('button', 'tema', 'Modo claro');
    tema.id = 'tema';
    tema.type = 'button';
    tema.addEventListener('click', () => {
        aplicarTema(document.documentElement.dataset.tema === 'claro' ? 'oscuro' : 'claro');
    });
    barra.append(
        marca(),
        tema,
        acciones,
        resumenNodo,
        bloque('Meses', meses),
        bloque('Filtros', filtros)
    );
    const lienzo = elemento('section', 'lienzo');
    const cabecera = elemento('header', 'cabecera');
    cabecera.append(
        elemento('h1', '', 'Consulta de modulaciones'),
        elemento('p', '', 'La extracción sigue en el computador. El administrador completa aquí lo que no se recogió.')
    );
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
    lienzo.append(cabecera, trabajo);
    pagina.append(barra, lienzo);
    app.replaceChildren(pagina);

    buscar.addEventListener('input', () => {
        estado.busqueda = buscar.value;
        pintar();
    });
    estadoSelect.addEventListener('change', () => {
        estado.filtroEstado = estadoSelect.value;
        estado.soloSinImagen = false;
        estado.soloVacios = false;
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
        estado.soloSinImagen = false;
        estado.soloVacios = false;
        estado.desde = '';
        estado.hasta = '';
        estado.mes = '';
        buscar.value = '';
        estadoSelect.value = '';
        desde.value = '';
        hasta.value = '';
        pintar();
    });
    pintarSesion();
    aplicarTema(document.documentElement.dataset.tema || 'oscuro');
    if (!document.querySelector('#confirmar-quitar')) document.body.append(dialogoQuitar());
}

function aplicarTema(tema) {
    const claro = tema === 'claro';
    document.documentElement.dataset.tema = claro ? 'claro' : 'oscuro';
    try {
        localStorage.setItem('consulta-tema', document.documentElement.dataset.tema);
    } catch {
        /* La preferencia se mantiene solo en esta visita. */
    }
    const boton = document.querySelector('#tema');
    if (!boton) return;
    boton.textContent = claro ? 'Modo noche' : 'Modo claro';
    boton.setAttribute('aria-pressed', claro ? 'true' : 'false');
}

function mostrarError(mensaje) {
    app.replaceChildren(elemento('main', 'pagina', ''));
    app.firstChild.append(
        elemento('h1', '', 'Consulta de modulaciones'),
        elemento('p', 'alerta', mensaje)
    );
}

function valorFormulario(formulario, nombre) {
    return texto(new FormData(formulario).get(nombre));
}

function registroDesdeFormulario(formulario, base) {
    const fecha = valorFormulario(formulario, 'fecha');
    const hora = horaCorta(valorFormulario(formulario, 'hora'));
    const dt = valorFormulario(formulario, 'dt');
    const placa = valorFormulario(formulario, 'placa');
    const cliente = valorFormulario(formulario, 'cliente');
    const cantidad = valorFormulario(formulario, 'cantidad');
    const novedad = valorFormulario(formulario, 'novedad');
    const marca = valorFormulario(formulario, 'estado') === 'confirmada' ? 'confirmada' : 'pendiente';
    const revision = valorFormulario(formulario, 'ia_estado');
    const nota = valorFormulario(formulario, 'ia_nota');
    const iaEstado = ['revision-manual', 'organizada'].includes(revision) ? revision : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Indica la fecha de la modulación.');
    if (!dt && !placa) throw new Error('Indica el DT o la placa.');
    return {
        fecha,
        hora,
        fecha_hora: hora ? `${fecha}T${hora}` : fecha,
        dt,
        placa,
        cliente,
        novedad,
        cantidad,
        estado: marca,
        ia_estado: iaEstado,
        ia_nota: nota,
        evidencia_ruta: base?.evidencia_ruta || null,
        evidencia_mime: base?.evidencia_mime || null,
        evidencia_sha256: null,
        evidencia_bytes_original: null,
        evidencia_bytes_comprimida: null,
        sin_imagen: !base?.evidencia_ruta,
        fallo_descarga: Boolean(base?.fallo_descarga),
        camposPrevios: Array.isArray(base?.campos_auditor) ? base.campos_auditor : []
    };
}

async function prepararFoto(archivo, fecha) {
    if (!archivo) return null;
    if (!archivo.type.startsWith('image/')) throw new Error('La evidencia tiene que ser una imagen.');
    const bitmap = await createImageBitmap(archivo);
    const escala = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(1, Math.round(bitmap.width * escala));
    lienzo.height = Math.max(1, Math.round(bitmap.height * escala));
    const contexto = lienzo.getContext('2d');
    contexto.drawImage(bitmap, 0, 0, lienzo.width, lienzo.height);
    bitmap.close?.();
    const blob = await new Promise((resolver) => lienzo.toBlob(resolver, 'image/webp', 0.72));
    if (!blob) throw new Error('Este navegador no pudo preparar la foto. Usa Chrome o Edge.');
    if (blob.size > 8 * 1024 * 1024) throw new Error('La foto sigue siendo demasiado pesada.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hash = [...new Uint8Array(digest)].map((parte) => parte.toString(16).padStart(2, '0')).join('');
    const ruta = `auditor/${fecha.slice(0, 7)}/${crypto.randomUUID()}.webp`;
    const { error } = await estado.cliente.storage.from(BUCKET).upload(ruta, blob, {
        contentType: 'image/webp',
        cacheControl: '31536000',
        upsert: false
    });
    if (error) throw new Error('No se pudo guardar la foto.');
    return {
        evidencia_ruta: ruta,
        evidencia_mime: 'image/webp',
        evidencia_sha256: hash,
        evidencia_bytes_original: archivo.size,
        evidencia_bytes_comprimida: blob.size,
        sin_imagen: false,
        fallo_descarga: false
    };
}

function camposCambiados(base, registro, fotoNueva) {
    const previos = new Set(registro.camposPrevios);
    const comparar = {
        fecha: registro.fecha,
        hora: registro.hora,
        dt: registro.dt,
        placa: registro.placa,
        cliente: registro.cliente,
        novedad: registro.novedad,
        cantidad: registro.cantidad,
        estado: registro.estado,
        ia_nota: registro.ia_nota,
        ia_estado: registro.ia_estado
    };
    if (!base) {
        for (const campoNombre of Object.keys(comparar)) previos.add(campoNombre);
        previos.add('fecha_hora');
        if (fotoNueva) previos.add('evidencia');
        return [...previos];
    }
    for (const [campoNombre, valor] of Object.entries(comparar)) {
        const anterior = campoNombre === 'hora' ? horaCorta(base[campoNombre]) : texto(base[campoNombre]);
        if (anterior !== texto(valor)) previos.add(campoNombre);
    }
    if (horaCorta(base.hora) !== registro.hora || texto(base.fecha) !== registro.fecha) previos.add('fecha_hora');
    if (fotoNueva) previos.add('evidencia');
    return [...previos];
}

function dialogoQuitar() {
    const dialogo = document.createElement('dialog');
    dialogo.id = 'confirmar-quitar';
    dialogo.className = 'confirmacion';
    dialogo.append(
        elemento('h2', '', 'Quitar esta modulación'),
        elemento('p', 'ayuda', 'Deja de verse en la consulta. Si el recolector sincroniza de nuevo este mensaje, no vuelve a publicarla.')
    );
    const referencia = elemento('p', 'referencia', '');
    referencia.id = 'confirmar-referencia';
    const error = elemento('p', 'alerta', '');
    error.id = 'confirmar-error';
    error.hidden = true;
    const acciones = elemento('div', 'ficha-acciones');
    const cancelar = elemento('button', '', 'Cancelar');
    cancelar.type = 'button';
    cancelar.dataset.cancelar = '1';
    const confirmar = elemento('button', 'peligro', 'Quitar');
    confirmar.type = 'button';
    confirmar.dataset.confirmar = '1';
    acciones.append(cancelar, confirmar);
    dialogo.append(referencia, error, acciones);
    return dialogo;
}

function pedirQuitar(fila) {
    const dialogo = document.querySelector('#confirmar-quitar');
    const referencia = dialogo.querySelector('#confirmar-referencia');
    const error = dialogo.querySelector('#confirmar-error');
    referencia.textContent = [fechaLarga(fila.fecha), fila.dt || 'Sin DT', fila.placa || 'sin placa'].filter(Boolean).join(' · ');
    error.hidden = true;
    dialogo.showModal();
    return new Promise((resolve) => {
        let cerrado = false;
        const terminar = (valor) => {
            if (cerrado) return;
            cerrado = true;
            dialogo.close();
            resolve(valor);
        };
        dialogo.querySelector('[data-cancelar]').onclick = () => terminar(false);
        dialogo.querySelector('[data-confirmar]').onclick = () => terminar(true);
        dialogo.oncancel = (evento) => {
            evento.preventDefault();
            terminar(false);
        };
    });
}

async function quitar(fila) {
    if (!fila || estado.guardando) return;
    const aceptar = await pedirQuitar(fila);
    if (!aceptar) return;
    estado.guardando = true;
    const { error } = await estado.cliente.from('modulaciones').update({ descartada: true }).eq('id', fila.id);
    estado.guardando = false;
    if (error) {
        estado.aviso = 'No se pudo quitar esta modulación.';
        estado.forzarDetalle = true;
        pintar();
        return;
    }
    estado.filas = estado.filas.filter((item) => item.id !== fila.id);
    estado.seleccion = estado.filas[0]?.id || null;
    estado.creando = false;
    estado.aviso = '';
    estado.forzarDetalle = true;
    pintar();
}

async function guardar(fila) {
    if (estado.guardando) return;
    const formulario = document.querySelector('#ficha');
    if (!formulario) return;
    const boton = formulario.querySelector('button.primario');
    estado.guardando = true;
    if (boton) {
        boton.disabled = true;
        boton.textContent = 'Guardando…';
    }
    try {
        const registro = registroDesdeFormulario(formulario, fila);
        const archivo = formulario.foto?.files?.[0];
        const foto = await prepararFoto(archivo, registro.fecha);
        if (foto) Object.assign(registro, foto);
        const completo = Boolean(
            registro.dt && registro.placa && registro.cliente && registro.novedad && registro.cantidad && registro.evidencia_ruta
        );
        const campos = camposCambiados(fila, registro, Boolean(foto));
        const payload = {
            fecha: registro.fecha,
            hora: registro.hora,
            fecha_hora: registro.fecha_hora,
            dt: registro.dt,
            placa: registro.placa,
            cliente: registro.cliente,
            novedad: registro.novedad,
            cantidad: registro.cantidad,
            estado: registro.estado,
            ia_estado: registro.ia_estado,
            ia_nota: registro.ia_nota,
            sin_imagen: registro.sin_imagen,
            fallo_descarga: registro.fallo_descarga,
            completo,
            campos_auditor: campos
        };
        if (foto) {
            payload.evidencia_ruta = registro.evidencia_ruta;
            payload.evidencia_mime = registro.evidencia_mime;
            payload.evidencia_sha256 = registro.evidencia_sha256;
            payload.evidencia_bytes_original = registro.evidencia_bytes_original;
            payload.evidencia_bytes_comprimida = registro.evidencia_bytes_comprimida;
        }
        let respuesta;
        if (!fila) {
            payload.message_id = `manual-${crypto.randomUUID()}`;
            payload.fuente = 'manual';
            payload.texto_completo = [registro.fecha, registro.hora, registro.dt, registro.placa, registro.cliente, registro.cantidad, registro.novedad]
                .filter(Boolean)
                .join(' · ');
            respuesta = await estado.cliente.from('modulaciones').insert(payload).select(COLUMNAS).single();
        } else {
            respuesta = await estado.cliente.from('modulaciones').update(payload).eq('id', fila.id).select(COLUMNAS).single();
        }
        if (respuesta.error || !respuesta.data) throw new Error('No se pudo guardar. Revisa los datos e inténtalo de nuevo.');
        const guardada = respuesta.data;
        estado.filas = [guardada, ...estado.filas.filter((item) => item.id !== guardada.id)];
        estado.filas.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')) || b.id - a.id);
        estado.seleccion = guardada.id;
        estado.creando = false;
        estado.aviso = 'Guardado.';
        if (guardada.evidencia_ruta) estado.firmas.delete(guardada.evidencia_ruta);
        estado.guardando = false;
        estado.forzarDetalle = true;
        pintar();
    } catch (error) {
        estado.guardando = false;
        if (boton) {
            boton.disabled = false;
            boton.textContent = 'Guardar';
        }
        let alerta = formulario.querySelector('.alerta');
        if (!alerta) {
            alerta = elemento('p', 'alerta', '');
            formulario.prepend(alerta);
        }
        alerta.textContent = error.message || 'No se pudo guardar.';
    }
}

async function cargar() {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const clave = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !clave || clave.startsWith('sb_secret_')) {
        mostrarError('Falta la configuración pública de Supabase.');
        return;
    }
    estado.cliente = createClient(url, clave, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
    const sesion = await estado.cliente.auth.getSession();
    estado.sesion = sesion.data.session;
    const { data, error } = await estado.cliente
        .from('consulta_modulaciones')
        .select(COLUMNAS)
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
