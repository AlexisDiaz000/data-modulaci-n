const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PROJECT_REF = 'zxmlaupumlrdrgygnlma';
const PROJECT_URL = `https://${PROJECT_REF}.supabase.co`;
const PUBLISHABLE_KEY = 'sb_publishable_D4Rpv45i7wCwLQ1FMP2D5w_UmE8hpYh';
const ENV_PATH = path.join(__dirname, '..', '.env');

function asignar(texto, nombre, valor) {
    const linea = `${nombre}=${valor}`;
    const patron = new RegExp(`^${nombre}=.*$`, 'm');
    if (patron.test(texto)) return texto.replace(patron, linea);
    return `${texto.replace(/\s*$/, '')}\n${linea}\n`;
}

function extraerClaves(salida) {
    const datos = JSON.parse(salida);
    const lista = Array.isArray(datos) ? datos : (datos.data || datos.keys || []);
    const valor = (item) => item.api_key || item.apiKey || item.key || item.value || '';
    const secreta = lista.find((item) =>
        item.type === 'secret' || item.name === 'service_role' || item.role === 'service_role'
    );
    if (!secreta || !valor(secreta)) {
        throw new Error('Supabase no devolvió una clave secreta administrable.');
    }
    return { secreta: valor(secreta) };
}

function obtenerClaves() {
    const ejecutable = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    const resultado = spawnSync(
        ejecutable,
        [
            'supabase',
            'projects',
            'api-keys',
            `--remote=${PROJECT_REF}`,
            '--reveal',
            '--output',
            'json'
        ],
        {
            cwd: path.join(__dirname, '..'),
            encoding: 'utf8',
            windowsHide: true
        }
    );
    if (resultado.status !== 0) {
        const detalle = String(resultado.stderr || resultado.stdout || '').trim();
        throw new Error(detalle || 'No se pudieron consultar las claves de Supabase.');
    }
    return extraerClaves(resultado.stdout);
}

function main() {
    const { secreta } = obtenerClaves();
    let contenido = fs.existsSync(ENV_PATH) ? fs.readFileSync(ENV_PATH, 'utf8') : '';
    contenido = asignar(contenido, 'SUPABASE_URL', PROJECT_URL);
    contenido = asignar(contenido, 'SUPABASE_PUBLISHABLE_KEY', PUBLISHABLE_KEY);
    contenido = asignar(contenido, 'SUPABASE_SECRET_KEY', secreta);
    fs.writeFileSync(ENV_PATH, contenido, 'utf8');
    console.log('Supabase quedó configurado en .env; no se mostró ni versionó la clave secreta.');
}

try {
    main();
} catch (error) {
    console.error(`Configuración cancelada: ${error.message}`);
    process.exitCode = 1;
}
