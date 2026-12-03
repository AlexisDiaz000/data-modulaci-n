const { createClient } = require('@supabase/supabase-js');
const WebSocket = require('ws');

function leerConfiguracion(env = process.env) {
    const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const publishableKey = String(env.SUPABASE_PUBLISHABLE_KEY || '').trim();
    const secretKey = String(env.SUPABASE_SECRET_KEY || '').trim();

    if (!url || !secretKey) {
        return {
            habilitada: false,
            razon: 'Faltan SUPABASE_URL o SUPABASE_SECRET_KEY en .env.',
            url,
            publishableKey
        };
    }
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
        return { habilitada: false, razon: 'SUPABASE_URL no es válida.', url, publishableKey };
    }
    if (secretKey === publishableKey || /^sb_publishable_/i.test(secretKey)) {
        return {
            habilitada: false,
            razon: 'SUPABASE_SECRET_KEY no puede ser la clave publicable.',
            url,
            publishableKey
        };
    }
    return { habilitada: true, url, publishableKey, secretKey };
}

function crearCliente(env = process.env) {
    const configuracion = leerConfiguracion(env);
    if (!configuracion.habilitada) return { cliente: null, configuracion };
    const cliente = createClient(configuracion.url, configuracion.secretKey, {
        auth: {
            autoRefreshToken: false,
            detectSessionInUrl: false,
            persistSession: false
        },
        global: {
            headers: { 'X-Client-Info': 'bot-reenvio/2.0' }
        },
        realtime: {
            transport: WebSocket
        }
    });
    return { cliente, configuracion };
}

module.exports = { leerConfiguracion, crearCliente };
