try {
    var temaGuardado = localStorage.getItem('consulta-tema');
    if (temaGuardado === 'claro' || temaGuardado === 'oscuro') {
        document.documentElement.dataset.tema = temaGuardado;
    }
} catch (error) {
    /* Sin almacenamiento, la consulta abre en modo noche. */
}
