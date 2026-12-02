const fs = require('fs');
const path = require('path');

const RUTA = path.join(__dirname, '..', 'data', 'config.json');

const DEFECTO = {
    grupoOrigenId: '',
    grupoOrigenNombre: '',
    grupoDestinoId: '',
    grupoDestinoNombre: '',
    palabrasClave: ['modulación', 'modulacion', 'modulando'],
    reenvioActivo: false,
    iaAutomatica: true,
    capturarTodoElGrupo: false,
    diasHistorial: 90
};

function asegurarCarpeta() {
    fs.mkdirSync(path.dirname(RUTA), { recursive: true });
}

function leer() {
    asegurarCarpeta();
    if (!fs.existsSync(RUTA)) {
        fs.writeFileSync(RUTA, JSON.stringify(DEFECTO, null, 2), 'utf8');
        return { ...DEFECTO, palabrasClave: [...DEFECTO.palabrasClave] };
    }
    try {
        const guardado = JSON.parse(fs.readFileSync(RUTA, 'utf8'));
        return {
            ...DEFECTO,
            ...guardado,
            palabrasClave: Array.isArray(guardado.palabrasClave) && guardado.palabrasClave.length
                ? guardado.palabrasClave
                : [...DEFECTO.palabrasClave]
        };
    } catch (error) {
        return { ...DEFECTO, palabrasClave: [...DEFECTO.palabrasClave] };
    }
}

function guardar(parcial) {
    const actual = leer();
    const siguiente = { ...actual, ...parcial };
    if (typeof siguiente.palabrasClave === 'string') {
        siguiente.palabrasClave = siguiente.palabrasClave
            .split(',')
            .map((p) => p.trim())
            .filter(Boolean);
    }
    if (!Array.isArray(siguiente.palabrasClave) || siguiente.palabrasClave.length === 0) {
        siguiente.palabrasClave = [...DEFECTO.palabrasClave];
    }
    siguiente.reenvioActivo = Boolean(siguiente.reenvioActivo);
    siguiente.iaAutomatica = Boolean(siguiente.iaAutomatica);
    siguiente.capturarTodoElGrupo = Boolean(siguiente.capturarTodoElGrupo);
    siguiente.diasHistorial = Math.min(180, Math.max(1, Number(siguiente.diasHistorial) || 90));
    fs.writeFileSync(RUTA, JSON.stringify(siguiente, null, 2), 'utf8');
    return siguiente;
}

module.exports = { leer, guardar, DEFECTO };
