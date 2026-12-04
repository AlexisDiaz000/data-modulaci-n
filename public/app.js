const $ = (id) => document.getElementById(id);

const estadoWa = $('estado-wa');
const alerta = $('alerta');
const panelQr = $('panel-qr');
const qr = $('qr');
const metricas = $('metricas');
const cuerpo = $('cuerpo');
const vacio = $('vacio');
const detalle = $('detalle');
const notaRescate = $('nota-rescate');
const dialogo = $('ajustes');

const NOMBRES_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

let seleccion = null;
let grupos = [];
let filasVisibles = [];
let mesesActuales = [];
let firmaLista = '';
let ultimoErrorWa = '';
let enfocarFila = false;
let detalleToken = 0;

function fechaISO(fecha) {
    const mes = String(fecha.getMonth() + 1).padStart(2, '0');
    const dia = String(fecha.getDate()).padStart(2, '0');
    return `${fecha.getFullYear()}-${mes}-${dia}`;
}

function rangoDeMes(mes) {
    const [anio, numero] = mes.split('-').map(Number);
    const ultimo = String(new Date(anio, numero, 0).getDate()).padStart(2, '0');
    return { desde: `${mes}-01`, hasta: `${mes}-${ultimo}` };
}

function mesDelRango() {
    const desde = $('desde').value;
    const hasta = $('hasta').value;
    if (!/^\d{4}-\d{2}-01$/.test(desde)) return '';
    const mes = desde.slice(0, 7);
    return hasta === rangoDeMes(mes).hasta ? mes : '';
}

function fechaLarga(iso) {
    const [anio, mes, dia] = String(iso || '').split('-').map(Number);
    if (!anio || !mes || !dia) return iso || '';
    return new Intl.DateTimeFormat('es-CO', {
        day: 'numeric',
        month: 'long',
        timeZone: 'UTC'
    }).format(new Date(Date.UTC(anio, mes - 1, dia, 12)));
}

function diaSiguiente(iso) {
    const [anio, mes, dia] = String(iso || '').split('-').map(Number);
    const fecha = new Date(Date.UTC(anio, mes - 1, dia, 12));
    fecha.setUTCDate(fecha.getUTCDate() + 1);
    return fecha.toISOString().slice(0, 10);
}

function etiquetaMes(mes) {
    const [anio, numero] = String(mes || '').split('-');
    const nombre = NOMBRES_MES[Number(numero) - 1] || mes;
    const titulo = nombre.charAt(0).toUpperCase() + nombre.slice(1);
    return `${titulo} ${anio}`;
}

function mensajeClaro(texto) {
    if (/provider returned error|rate-limited|temporarily rate/i.test(String(texto || ''))) {
        return 'El modelo gratis está ocupado. Se intentó el de respaldo y esta modulación sigue sin revisar. Prueba de nuevo en un momento.';
    }
    return texto;
}

function texto(nodo, valor) {
    nodo.textContent = valor || '';
}

function mostrarAlerta(mensaje) {
    if (!mensaje) {
        alerta.hidden = true;
        texto(alerta, '');
        return;
    }
    alerta.hidden = false;
    texto(alerta, mensaje);
}

async function api(ruta, opciones) {
    const respuesta = await fetch(ruta, opciones);
    const tipo = respuesta.headers.get('content-type') || '';
    const cuerpoResp = tipo.includes('application/json') ? await respuesta.json() : null;
    if (!respuesta.ok) {
        throw new Error(mensajeClaro(cuerpoResp?.error || `Error ${respuesta.status}`));
    }
    return cuerpoResp;
}

function pintarEstado(whatsapp) {
    const mapa = {
        conectado: ['Conectado', 'ok'],
        qr: ['Esperando QR', ''],
        iniciando: ['Conectando…', ''],
        autenticando: ['Autenticando…', ''],
        reiniciando: ['Reiniciando…', ''],
        reintentando: ['Probando conexión alterna…', ''],
        reconectando: ['Reconectando…', ''],
        deteniendo: ['Cerrando WhatsApp…', ''],
        detenido: ['WhatsApp detenido', 'mal'],
        desconectado: ['Desconectado', 'mal'],
        error: ['Error de sesión', 'mal']
    };
    const [etiqueta, clase] = mapa[whatsapp.fase] || [whatsapp.fase, ''];
    texto(estadoWa, etiqueta);
    estadoWa.className = `pastilla ${clase}`.trim();
    const reiniciar = $('btn-reiniciar');
    if (reiniciar) {
        const ocupada = ['iniciando', 'autenticando', 'reiniciando', 'reintentando', 'reconectando', 'deteniendo']
            .includes(whatsapp.fase);
        reiniciar.disabled = ocupada || Boolean(whatsapp.rescate?.corriendo) || Boolean(whatsapp.jornada?.corriendo);
        reiniciar.textContent = ocupada ? 'WhatsApp trabajando…' : 'Reiniciar WhatsApp';
    }
    const errorWa = whatsapp.error || '';
    if (errorWa !== ultimoErrorWa) {
        if (errorWa) mostrarAlerta(errorWa);
        else if (alerta.textContent === ultimoErrorWa) mostrarAlerta('');
        ultimoErrorWa = errorWa;
    }
    const ayuda = document.getElementById('ayuda-conexion');
    if (whatsapp.qr) {
        panelQr.hidden = false;
        qr.src = whatsapp.qr;
        if (ayuda) ayuda.hidden = true;
    } else {
        panelQr.hidden = true;
        if (ayuda) ayuda.hidden = whatsapp.fase === 'conectado' || (whatsapp.fase === 'error' && !whatsapp.qr);
    }
    if (whatsapp.fase === 'conectado' && !whatsapp.grupoOrigenListo && !whatsapp.rescate?.nota) {
        texto(notaRescate, 'Elige el grupo principal en Ajustes. En ese grupo se archivan las fotos y los textos de devolución, avería o modulación, aunque no traigan la palabra exacta.');
    }
    if (whatsapp.jornada?.nota) {
        texto(notaRescate, whatsapp.jornada.nota);
    } else if (whatsapp.rescate?.nota) {
        const r = whatsapp.rescate;
        texto(
            notaRescate,
            `${r.nota} Revisados ${r.revisados}. Nuevos ${r.guardados}. Ya estaban ${r.duplicados}. Sin palabra clave ${r.noCandidatos}. Errores ${r.errores}.`
        );
    }
}

function pintarMetricas(resumen, ia, supabase) {
    const estadosNube = supabase?.cola?.porEstado || {};
    const enNube = Number(estadosNube.sincronizado || 0);
    const porSubir = Object.entries(estadosNube)
        .filter(([estado]) => estado !== 'sincronizado')
        .reduce((total, [, cantidad]) => total + Number(cantidad || 0), 0);
    const datos = [
        ['Registros', resumen.total],
        ['Pendientes', resumen.pendientes],
        ['IA revisó', resumen.iaRevisadas ?? 0],
        ['Sin revisar', resumen.iaSinRevisar ?? 0],
        ['En nube', enNube],
        ['Por subir', porSubir],
        ['Sin imagen', resumen.sinImagen],
        ['Sin DT', resumen.sinDt]
    ];
    metricas.replaceChildren();
    for (const [nombre, valor] of datos) {
        const caja = document.createElement('article');
        caja.className = 'metrica';
        const span = document.createElement('span');
        span.textContent = nombre;
        const strong = document.createElement('strong');
        strong.textContent = String(valor);
        caja.append(span, strong);
        metricas.append(caja);
    }
    const nota = ia.claveConfigurada
        ? `IA lista con ${ia.modelo}. Organizar la siguiente toma la más antigua que aún no se ha revisado.`
        : 'Sin clave de OpenRouter. Los campos se ordenan con reglas. Cuando tengas la clave, pégala en .env.';
    texto($('nota-ia'), nota);
    const botonNube = $('btn-supabase');
    if (botonNube) {
        botonNube.disabled = !supabase?.habilitada || Boolean(supabase?.sincronizando);
        botonNube.textContent = supabase?.sincronizando ? 'Sincronizando…' : 'Sincronizar nube';
        botonNube.title = supabase?.habilitada
            ? `${porSubir} registro(s) esperan sincronización.`
            : (supabase?.razon || 'Supabase aún no está configurado.');
    }
}

function pintarCobertura(resumen, whatsapp) {
    const hoy = whatsapp.hoy || '';
    const ultima = resumen.ultimaFecha || '';
    const titulo = $('texto-cobertura');
    const detalle = $('detalle-cobertura');
    const boton = $('btn-recolectar');
    const corriendo = Boolean(whatsapp.jornada?.corriendo);
    const conectado = whatsapp.fase === 'conectado';
    const huecos = (resumen.recientes || []).filter((dia) => dia.n === 0);
    if (!ultima) {
        titulo.textContent = 'Todavía no hay registros archivados.';
        detalle.textContent = 'Recolectar lee el grupo principal y guarda las modulaciones hasta hoy.';
    } else if (huecos.length) {
        titulo.textContent = `El día más nuevo es ${fechaLarga(ultima)}, y hay días sin registros.`;
        detalle.textContent = `Sin registros: ${huecos.map((dia) => fechaLarga(dia.fecha)).join(', ')}. Recolectar vuelve a leer los últimos 14 días.`;
    } else if (hoy && ultima < hoy) {
        titulo.textContent = `El archivo llega al ${fechaLarga(ultima)}.`;
        detalle.textContent = `No hay registros del ${fechaLarga(diaSiguiente(ultima))} al ${fechaLarga(hoy)}.`;
    } else {
        titulo.textContent = hoy ? `El archivo incluye hoy, ${fechaLarga(hoy)}.` : 'El archivo está al día.';
        detalle.textContent = 'Puedes volver a leer los últimos 14 días por si llegó algo mientras WhatsApp estaba cerrado.';
    }
    if (whatsapp.fase === 'iniciando' || whatsapp.fase === 'autenticando') {
        detalle.textContent = `${detalle.textContent} WhatsApp se está abriendo; el botón se activa al conectar.`;
    } else if (!conectado) {
        detalle.textContent = `${detalle.textContent} Conecta WhatsApp para leer el grupo.`;
    }
    boton.disabled = !conectado || corriendo;
    boton.textContent = corriendo
        ? 'Recolectando…'
        : (huecos.length || (ultima && hoy && ultima < hoy) ? 'Recolectar lo que falta' : 'Volver a leer los últimos días');
}

function pintarMeses(lista, hoy) {
    mesesActuales = Array.isArray(lista) ? lista : [];
    const mesHoy = String(hoy || '').slice(0, 7);
    if (mesHoy && !mesesActuales.some((item) => item.mes === mesHoy)) {
        mesesActuales = [{ mes: mesHoy, n: 0 }, ...mesesActuales];
    }
    const meses = $('meses');
    const activo = mesDelRango();
    meses.replaceChildren();
    for (const item of mesesActuales) {
        if (!item?.mes) continue;
        const boton = document.createElement('button');
        boton.type = 'button';
        boton.className = item.mes === activo ? 'activo' : '';
        boton.setAttribute('aria-pressed', item.mes === activo ? 'true' : 'false');
        boton.textContent = `${etiquetaMes(item.mes)} · ${item.n}`;
        boton.addEventListener('click', () => aplicarMes(item.mes));
        meses.append(boton);
    }
}

function limpiarAvisoFechas() {
    if (alerta.textContent.startsWith('Elige Desde y Hasta')) mostrarAlerta('');
}

function aplicarMes(mes) {
    if (mesDelRango() === mes) {
        $('desde').value = '';
        $('hasta').value = '';
    } else {
        const rango = rangoDeMes(mes);
        $('desde').value = rango.desde;
        $('hasta').value = rango.hasta;
    }
    limpiarAvisoFechas();
    pintarMeses(mesesActuales);
    cargarLista().catch((error) => mostrarAlerta(error.message));
}

function etiquetaEstado(fila) {
    const span = document.createElement('span');
    span.className = fila.estado === 'confirmada' ? 'etiqueta ok' : 'etiqueta';
    span.textContent = fila.estado === 'confirmada' ? 'Confirmada' : 'Pendiente';
    return span;
}

function etiquetaReenvio(fila) {
    const valor = String(fila.reenvio_estado || 'apagado');
    const span = document.createElement('span');
    const conocidos = {
        enviado: ['Enviado', 'ok'],
        'enviado-texto': ['Solo texto', ''],
        'fallo-imagen': ['Falló la imagen', 'mal'],
        apagado: ['Sin reenviar', ''],
        'sin-destino': ['Sin destino', 'mal'],
        'sin-palabra': ['Sin palabra', '']
    };
    if (valor.startsWith('error')) {
        span.className = 'etiqueta mal';
        span.textContent = 'Error';
        span.title = valor.replace(/^error:\s*/, '');
        return span;
    }
    const [textoEtiqueta, clase] = conocidos[valor] || [valor, ''];
    span.className = `etiqueta ${clase}`.trim();
    span.textContent = textoEtiqueta;
    return span;
}

function textoReenvio(valor) {
    const estado = String(valor || 'apagado');
    if (estado === 'enviado') return 'Reenvío: enviado al grupo de registros, con imagen.';
    if (estado === 'enviado-texto') return 'Reenvío: enviado solo el texto. Este mensaje no traía imagen.';
    if (estado === 'fallo-imagen') return 'Reenvío: no se envió. La imagen no se pudo descargar.';
    if (estado === 'apagado') return 'Reenvío: este registro entró con el reenvío apagado o por rescate de historial.';
    if (estado === 'sin-palabra') return 'Reenvío: no se envió. El mensaje no trae modulación, modulacion ni modulando.';
    if (estado.startsWith('error')) return `Reenvío: error. ${estado.replace(/^error:\s*/, '')}`;
    return `Reenvío: ${estado}`;
}

function textoRevision(estado) {
    if (estado === 'organizada') return 'Revisión: organizada. Ya no vuelve a enviarse a la IA.';
    if (estado === 'revision-manual') return 'Revisión: falta algún dato. Pueden completarla a mano o borrarla. La IA no la vuelve a pedir.';
    return 'Revisión: todavía no pasa por la IA.';
}

function etiquetaIA(fila) {
    const valor = String(fila.ia_estado || '');
    const span = document.createElement('span');
    if (valor === 'organizada') {
        span.className = 'etiqueta ok';
        span.textContent = 'Revisada';
        span.title = fila.ia_nota || 'La IA ya organizó este registro.';
    } else if (valor === 'revision-manual') {
        span.className = 'etiqueta';
        span.textContent = 'Falta dato';
        span.title = fila.ia_nota || 'La IA ya lo vio. Falta algún dato para darlo por organizado.';
    } else {
        span.className = 'etiqueta neutra';
        span.textContent = 'Sin revisar';
        span.title = 'La IA todavía no ha visto este registro.';
    }
    return span;
}

function etiquetaImagen(fila) {
    const span = document.createElement('span');
    if (fila.tiene_imagen) {
        span.className = 'etiqueta ok';
        span.textContent = 'Sí';
    } else if (fila.fallo_descarga) {
        span.className = 'etiqueta mal';
        span.textContent = 'Falló';
    } else {
        span.className = 'etiqueta';
        span.textContent = 'No';
    }
    return span;
}

function pintarTabla(filas) {
    cuerpo.replaceChildren();
    vacio.hidden = filas.length > 0;
    if (!filas.length && $('filtro-ia').value) {
        vacio.textContent = 'Ninguna modulación de este rango coincide con esa revisión de la IA.';
    } else if (!filas.length) {
        vacio.textContent = 'Todavía no hay modulaciones en este rango. Cuando llegue una al grupo principal, aparecerá aquí.';
    }
    for (const fila of filas) {
        const tr = document.createElement('tr');
        if (seleccion === fila.id) tr.className = 'activa';
        const celdas = [
            [fila.fecha, ''],
            [fila.hora, ''],
            [fila.dt || '—', ''],
            [fila.placa || '—', ''],
            [fila.cliente || '—', 'recorte'],
            [fila.cantidad || '—', ''],
            [fila.novedad || '—', 'novedad recorte']
        ];
        celdas.forEach(([valor, clase]) => {
            const td = document.createElement('td');
            td.textContent = valor;
            if (clase) td.className = clase;
            tr.append(td);
        });
        if (enfocarFila && seleccion === fila.id) {
            tr.scrollIntoView({ block: 'nearest' });
            enfocarFila = false;
        }
        const tdImg = document.createElement('td');
        tdImg.append(etiquetaImagen(fila));
        const tdReenvio = document.createElement('td');
        tdReenvio.append(etiquetaReenvio(fila));
        const tdIa = document.createElement('td');
        tdIa.append(etiquetaIA(fila));
        const tdEstado = document.createElement('td');
        tdEstado.append(etiquetaEstado(fila));
        tr.append(tdImg, tdReenvio, tdIa, tdEstado);
        tr.addEventListener('click', () => abrirDetalle(fila.id));
        cuerpo.append(tr);
    }
}

async function cargarLista() {
    const params = new URLSearchParams({
        q: $('buscar').value.trim(),
        estado: $('filtro-estado').value,
        ia: $('filtro-ia').value,
        desde: $('desde').value,
        hasta: $('hasta').value
    });
    const datos = await api(`/api/modulaciones?${params}`);
    filasVisibles = datos.filas || [];
    const firma = `${seleccion}|${JSON.stringify(datos.filas)}`;
    if (firma === firmaLista) return;
    firmaLista = firma;
    pintarTabla(datos.filas);
}

function campo(form, id, etiqueta, valor, tipo, placeholder) {
    const label = document.createElement('label');
    label.textContent = etiqueta;
    label.htmlFor = id;
    const input = tipo === 'area' ? document.createElement('textarea') : document.createElement('input');
    input.id = id;
    input.value = valor || '';
    if (placeholder) input.placeholder = placeholder;
    label.append(input);
    form.append(label);
    return input;
}

function indiceSeleccion() {
    return filasVisibles.findIndex((fila) => fila.id === seleccion);
}

function marcarRevision(abierta) {
    detalle.classList.toggle('abierta', abierta);
    document.body.classList.toggle('revisando', abierta);
}

function cerrarDetalle() {
    detalleToken += 1;
    seleccion = null;
    marcarRevision(false);
    detalle.replaceChildren();
    const aviso = document.createElement('p');
    aviso.className = 'vacio';
    aviso.textContent = 'Elige un registro para revisar la imagen y corregir los campos.';
    detalle.append(aviso);
    cargarLista().catch(() => {});
}

function moverSeleccion(delta) {
    if (!filasVisibles.length) return;
    const indice = indiceSeleccion();
    const destino = indice === -1
        ? filasVisibles[delta > 0 ? 0 : filasVisibles.length - 1]
        : filasVisibles[indice + delta];
    if (!destino) return;
    abrirDetalle(destino.id);
}

function leerArchivo(archivo) {
    return new Promise((resolve, reject) => {
        const lector = new FileReader();
        lector.onload = () => resolve(String(lector.result || ''));
        lector.onerror = () => reject(new Error('No se pudo leer la foto.'));
        lector.readAsDataURL(archivo);
    });
}

async function abrirDetalle(id) {
    const token = ++detalleToken;
    seleccion = id;
    enfocarFila = true;
    marcarRevision(true);
    let fila;
    try {
        fila = await api(`/api/modulaciones/${id}`);
    } catch (error) {
        if (token === detalleToken) mostrarAlerta(error.message);
        return;
    }
    if (token !== detalleToken) return;
    detalle.replaceChildren();

    const nav = document.createElement('div');
    nav.className = 'nav-registro';
    const volver = document.createElement('button');
    volver.type = 'button';
    volver.className = 'secundario volver';
    volver.textContent = 'Volver a la lista';
    volver.addEventListener('click', cerrarDetalle);
    const anterior = document.createElement('button');
    anterior.type = 'button';
    anterior.className = 'secundario';
    anterior.textContent = 'Anterior';
    const siguiente = document.createElement('button');
    siguiente.type = 'button';
    siguiente.textContent = 'Siguiente';
    const indice = indiceSeleccion();
    anterior.disabled = indice <= 0;
    siguiente.disabled = indice === -1 || indice >= filasVisibles.length - 1;
    const puesto = document.createElement('span');
    puesto.textContent = indice === -1 ? 'Fuera del filtro' : `${indice + 1} de ${filasVisibles.length}`;
    anterior.addEventListener('click', () => moverSeleccion(-1));
    siguiente.addEventListener('click', () => moverSeleccion(1));
    nav.append(volver, anterior, puesto, siguiente);
    detalle.append(nav);

    const titulo = document.createElement('h2');
    titulo.textContent = `${fila.fecha || ''} ${fila.hora || ''}`.trim() || `Registro ${fila.id}`;
    detalle.append(titulo);
    const reenvio = document.createElement('p');
    reenvio.className = 'nota';
    reenvio.textContent = textoReenvio(fila.reenvio_estado);
    detalle.append(reenvio);
    const revision = document.createElement('p');
    revision.className = 'nota';
    revision.textContent = textoRevision(fila.ia_estado);
    detalle.append(revision);

    if (fila.ruta_imagen) {
        const img = document.createElement('img');
        img.alt = 'Evidencia de la devolución';
        img.src = `/api/modulaciones/${fila.id}/imagen?t=${Date.now()}`;
        detalle.append(img);
    } else {
        const aviso = document.createElement('p');
        aviso.className = 'vacio';
        aviso.textContent = fila.fallo_descarga
            ? 'Este mensaje traía imagen, pero WhatsApp no dejó descargarla.'
            : 'Este mensaje llegó sin imagen.';
        detalle.append(aviso);
    }

    const form = document.createElement('form');
    campo(form, 'f-dt', 'DT', fila.dt);
    campo(form, 'f-placa', 'Placa', fila.placa);
    campo(form, 'f-cliente', 'Cliente', fila.cliente, '', 'Quien devolvió la mercancía');
    campo(form, 'f-cantidad', 'Cantidad', fila.cantidad);
    campo(form, 'f-novedad', 'Novedad', fila.novedad, 'area');
    const foto = document.createElement('label');
    foto.htmlFor = 'f-imagen';
    foto.textContent = 'Imagen';
    const archivo = document.createElement('input');
    archivo.id = 'f-imagen';
    archivo.type = 'file';
    archivo.accept = 'image/jpeg,image/png,image/webp';
    const ayudaFoto = document.createElement('p');
    ayudaFoto.className = 'ayuda';
    ayudaFoto.textContent = 'Si WhatsApp no descargó la foto, elige una de este computador. Reemplaza la imagen de este registro.';
    foto.append(archivo);
    form.append(foto, ayudaFoto);
    const textoCompleto = document.createElement('p');
    textoCompleto.className = 'ayuda';
    textoCompleto.textContent = fila.texto_completo || '';
    form.append(textoCompleto);
    if (fila.ia_nota) {
        const nota = document.createElement('p');
        nota.className = 'nota';
        nota.textContent = fila.ia_nota;
        form.append(nota);
    }

    const botones = document.createElement('div');
    botones.className = 'fila-botones';
    const guardar = document.createElement('button');
    guardar.type = 'button';
    guardar.textContent = 'Guardar';
    const confirmar = document.createElement('button');
    confirmar.type = 'button';
    confirmar.textContent = 'Confirmar';
    const ia = document.createElement('button');
    ia.type = 'button';
    ia.className = 'secundario';
    ia.textContent = fila.ia_estado ? 'Ya revisada' : 'Ordenar con IA';
    const iaImg = document.createElement('button');
    iaImg.type = 'button';
    iaImg.className = 'secundario';
    iaImg.textContent = 'IA con la imagen';
    iaImg.disabled = !fila.ruta_imagen;
    if (fila.ia_estado === 'organizada' || fila.ia_estado === 'revision-manual') {
        ia.disabled = true;
        iaImg.disabled = true;
    }
    botones.append(guardar, confirmar, ia, iaImg);
    form.append(botones);
    const zonaBorrar = document.createElement('div');
    zonaBorrar.className = 'fila-botones';
    const eliminar = document.createElement('button');
    eliminar.type = 'button';
    eliminar.className = 'peligro';
    eliminar.textContent = 'Eliminar';
    const cancelarBorrado = document.createElement('button');
    cancelarBorrado.type = 'button';
    cancelarBorrado.className = 'secundario';
    cancelarBorrado.textContent = 'Cancelar';
    cancelarBorrado.hidden = true;
    const avisoBorrado = document.createElement('p');
    avisoBorrado.className = 'ayuda';
    avisoBorrado.textContent = 'Eliminar lo quita de esta lista y borra la foto guardada aquí. El mensaje sigue en WhatsApp.';
    zonaBorrar.append(eliminar, cancelarBorrado);
    form.append(zonaBorrar, avisoBorrado);
    detalle.append(form);

    const leer = () => ({
        dt: $('f-dt').value,
        placa: $('f-placa').value,
        cliente: $('f-cliente').value,
        cantidad: $('f-cantidad').value,
        novedad: $('f-novedad').value
    });

    archivo.addEventListener('change', async () => {
        const elegido = archivo.files && archivo.files[0];
        if (!elegido) return;
        if (elegido.size > 8 * 1024 * 1024) {
            mostrarAlerta('La foto debe pesar menos de 8 MB.');
            archivo.value = '';
            return;
        }
        archivo.disabled = true;
        try {
            const dataUrl = await leerArchivo(elegido);
            const coincidencia = dataUrl.match(/^data:image\/(?:jpeg|png|webp);base64,(.+)$/);
            if (!coincidencia) throw new Error('Elige una foto jpg, png o webp.');
            await api(`/api/modulaciones/${fila.id}/imagen`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ imagenBase64: coincidencia[1] })
            });
            mostrarAlerta('');
            await refrescar();
            await abrirDetalle(fila.id);
        } catch (error) {
            mostrarAlerta(error.message);
            archivo.disabled = false;
        }
    });

    guardar.addEventListener('click', async () => {
        try {
            await api(`/api/modulaciones/${fila.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(leer())
            });
            mostrarAlerta('');
            await refrescar();
            await abrirDetalle(fila.id);
        } catch (error) {
            mostrarAlerta(error.message);
        }
    });

    confirmar.addEventListener('click', async () => {
        await api(`/api/modulaciones/${fila.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...leer(), estado: 'confirmada' })
        });
        await refrescar();
        await abrirDetalle(fila.id);
    });

    const pedirIA = async (usarImagen) => {
        ia.disabled = true;
        iaImg.disabled = true;
        try {
            await api(`/api/modulaciones/${fila.id}/ia`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ usarImagen })
            });
            await refrescar();
            await abrirDetalle(fila.id);
        } catch (error) {
            mostrarAlerta(error.message);
            ia.disabled = false;
            iaImg.disabled = !fila.ruta_imagen;
        }
    };
    ia.addEventListener('click', () => pedirIA(false));
    iaImg.addEventListener('click', () => pedirIA(true));
    eliminar.addEventListener('click', async () => {
        if (!eliminar.dataset.confirmar) {
            eliminar.dataset.confirmar = '1';
            eliminar.textContent = 'Sí, eliminar';
            cancelarBorrado.hidden = false;
            return;
        }
        eliminar.disabled = true;
        try {
            const indice = indiceSeleccion();
            const siguienteId = filasVisibles[indice + 1]?.id || filasVisibles[indice - 1]?.id || null;
            await api(`/api/modulaciones/${fila.id}`, { method: 'DELETE' });
            mostrarAlerta('');
            seleccion = null;
            await refrescar();
            if (siguienteId && filasVisibles.some((item) => item.id === siguienteId)) {
                await abrirDetalle(siguienteId);
            } else {
                cerrarDetalle();
            }
        } catch (error) {
            mostrarAlerta(error.message);
            eliminar.disabled = false;
        }
    });
    cancelarBorrado.addEventListener('click', () => {
        delete eliminar.dataset.confirmar;
        eliminar.textContent = 'Eliminar';
        cancelarBorrado.hidden = true;
    });
    await cargarLista();
}

function opcionGrupo(select, idActual, nombreActual) {
    select.replaceChildren();
    const vacia = document.createElement('option');
    vacia.value = '';
    vacia.textContent = 'Sin elegir';
    select.append(vacia);
    const ids = new Set(grupos.map((g) => g.id));
    if (idActual && !ids.has(idActual)) {
        const extra = document.createElement('option');
        extra.value = idActual;
        extra.textContent = nombreActual || idActual;
        select.append(extra);
    }
    for (const grupo of grupos) {
        const opcion = document.createElement('option');
        opcion.value = grupo.id;
        opcion.textContent = grupo.nombre || grupo.id;
        select.append(opcion);
    }
    select.value = idActual || '';
}

async function cargarAjustes() {
    const cfg = await api('/api/config');
    $('palabras').value = (cfg.palabrasClave || []).join(', ');
    $('reenvio').checked = Boolean(cfg.reenvioActivo);
    $('ia-auto').checked = Boolean(cfg.iaAutomatica);
    $('capturar-todo').checked = Boolean(cfg.capturarTodoElGrupo);
    $('dias').value = cfg.diasHistorial || 90;
    opcionGrupo($('grupo-origen'), cfg.grupoOrigenId, cfg.grupoOrigenNombre);
    opcionGrupo($('grupo-destino'), cfg.grupoDestinoId, cfg.grupoDestinoNombre);
}

async function recargarGrupos() {
    const datos = await api('/api/grupos');
    grupos = datos.grupos || [];
    await cargarAjustes();
}

async function refrescar() {
    const status = await api('/api/status');
    pintarEstado(status.whatsapp);
    pintarMetricas(status.resumen, status.ia, status.supabase);
    pintarCobertura(status.resumen, status.whatsapp);
    pintarMeses(status.resumen?.porMes, status.whatsapp.hoy);
    await cargarLista();
}

$('buscar').addEventListener('input', () => cargarLista().catch((error) => mostrarAlerta(error.message)));
$('filtro-estado').addEventListener('change', () => cargarLista());
$('filtro-ia').addEventListener('change', () => cargarLista().catch((error) => mostrarAlerta(error.message)));
$('desde').addEventListener('change', () => {
    limpiarAvisoFechas();
    pintarMeses(mesesActuales);
    cargarLista().catch((error) => mostrarAlerta(error.message));
});
$('hasta').addEventListener('change', () => {
    limpiarAvisoFechas();
    pintarMeses(mesesActuales);
    cargarLista().catch((error) => mostrarAlerta(error.message));
});

$('btn-recolectar').addEventListener('click', async () => {
    $('btn-recolectar').disabled = true;
    $('btn-recolectar').textContent = 'Recolectando…';
    try {
        await api('/api/recoleccion', { method: 'POST' });
        texto(notaRescate, 'Leyendo el grupo. Los días que faltan irán apareciendo en la lista.');
    } catch (error) {
        mostrarAlerta(error.message);
        $('btn-recolectar').disabled = false;
    }
});

$('btn-hoy').addEventListener('click', () => {
    const hoy = fechaISO(new Date());
    $('desde').value = hoy;
    $('hasta').value = hoy;
    limpiarAvisoFechas();
    pintarMeses(mesesActuales);
    cargarLista().catch((error) => mostrarAlerta(error.message));
});

$('btn-reenviar-dia').addEventListener('click', async () => {
    if (!$('desde').value || !$('hasta').value) {
        mostrarAlerta('Elige Desde y Hasta, o un mes, antes de cargar y reenviar.');
        return;
    }
    $('btn-reenviar-dia').disabled = true;
    try {
        await api('/api/reenvio/dia', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                desde: $('desde').value,
                hasta: $('hasta').value
            })
        });
        texto(notaRescate, 'Cargando el día y reenviando las que aún no han salido.');
    } catch (error) {
        mostrarAlerta(error.message);
    } finally {
        $('btn-reenviar-dia').disabled = false;
    }
});

$('btn-exportar').addEventListener('click', () => {
    const params = new URLSearchParams({
        desde: $('desde').value,
        hasta: $('hasta').value
    });
    window.location.href = `/api/export.zip?${params}`;
});

$('btn-rescate').addEventListener('click', async () => {
    $('btn-rescate').disabled = true;
    try {
        await api('/api/rescate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dias: Number($('dias').value) || 90 })
        });
        texto(notaRescate, 'Rescate en curso. Puede tardar: WhatsApp entrega el historial por partes.');
    } catch (error) {
        mostrarAlerta(error.message);
    } finally {
        $('btn-rescate').disabled = false;
    }
});

$('btn-ia-lote').addEventListener('click', async () => {
    $('btn-ia-lote').disabled = true;
    texto(notaRescate, 'Organizando la modulación más antigua que falta...');
    try {
        const resultado = await api('/api/ia/siguiente', { method: 'POST' });
        texto(notaRescate, resultado.nota || 'Listo.');
        await refrescar();
        if (resultado.fila?.id) await abrirDetalle(resultado.fila.id);
    } catch (error) {
        mostrarAlerta(error.message);
        texto(notaRescate, error.message);
    } finally {
        $('btn-ia-lote').disabled = false;
    }
});

$('btn-supabase').addEventListener('click', async () => {
    $('btn-supabase').disabled = true;
    $('btn-supabase').textContent = 'Sincronizando…';
    try {
        const resultado = await api('/api/supabase/sincronizar', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ hastaVaciar: false })
        });
        texto(
            notaRescate,
            `Nube actualizada: ${resultado.exitosos || 0} enviados, ${resultado.fallidos || 0} fallidos.`
        );
        await refrescar();
    } catch (error) {
        mostrarAlerta(error.message);
    } finally {
        $('btn-supabase').disabled = false;
        $('btn-supabase').textContent = 'Sincronizar nube';
    }
});

$('btn-ajustes').addEventListener('click', async () => {
    try {
        await recargarGrupos();
    } catch (error) {
        await cargarAjustes().catch(() => {});
        mostrarAlerta(error.message);
    }
    dialogo.showModal();
});

$('cerrar-ajustes').addEventListener('click', () => dialogo.close());

$('btn-grupos').addEventListener('click', async () => {
    try {
        await recargarGrupos();
    } catch (error) {
        mostrarAlerta(error.message);
    }
});

$('form-ajustes').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const origen = grupos.find((g) => g.id === $('grupo-origen').value);
    const destino = grupos.find((g) => g.id === $('grupo-destino').value);
    try {
        await api('/api/config', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                grupoOrigenId: $('grupo-origen').value,
                grupoOrigenNombre: origen?.nombre || '',
                grupoDestinoId: $('grupo-destino').value,
                grupoDestinoNombre: destino?.nombre || '',
                palabrasClave: $('palabras').value,
                reenvioActivo: $('reenvio').checked,
                iaAutomatica: $('ia-auto').checked,
                capturarTodoElGrupo: $('capturar-todo').checked,
                diasHistorial: Number($('dias').value) || 90
            })
        });
        dialogo.close();
        await refrescar();
    } catch (error) {
        mostrarAlerta(error.message);
    }
});

$('btn-aviso').addEventListener('click', async () => {
    try {
        await api('/api/aviso', { method: 'POST' });
        mostrarAlerta('');
        texto(notaRescate, 'Aviso publicado en el grupo.');
    } catch (error) {
        mostrarAlerta(error.message);
    }
});

$('btn-reiniciar').addEventListener('click', async () => {
    $('btn-reiniciar').disabled = true;
    $('btn-reiniciar').textContent = 'Reiniciando…';
    try {
        await api('/api/whatsapp/reiniciar', { method: 'POST' });
        mostrarAlerta('');
    } catch (error) {
        mostrarAlerta(error.message);
        $('btn-reiniciar').disabled = false;
        $('btn-reiniciar').textContent = 'Reiniciar WhatsApp';
    }
});

document.addEventListener('keydown', (evento) => {
    const etiqueta = evento.target?.tagName;
    if (etiqueta === 'INPUT' || etiqueta === 'TEXTAREA' || etiqueta === 'SELECT') return;
    if (evento.key === 'ArrowLeft') moverSeleccion(-1);
    if (evento.key === 'ArrowRight') moverSeleccion(1);
});

refrescar().catch((error) => mostrarAlerta(error.message));
setInterval(() => {
    refrescar().catch(() => {});
}, 4000);
