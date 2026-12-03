const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const db = require('../src/db');
const { SyncService } = require('../src/supabase/sync-service');

async function main() {
    const argumentos = new Set(process.argv.slice(2));
    await db.abrir();
    const servicio = new SyncService();

    if (argumentos.has('--dry-run') || argumentos.has('--simular')) {
        console.log(JSON.stringify({
            modo: 'simulacion',
            estado: servicio.estado(),
            nota: 'No se enviaron registros ni archivos.'
        }, null, 2));
        return;
    }

    if (!servicio.estado().habilitada) {
        throw new Error(servicio.estado().razon);
    }

    if (argumentos.has('--validate') || argumentos.has('--validar')) {
        console.log(JSON.stringify(await servicio.verificar(), null, 2));
        return;
    }

    db.prepararBackfill();
    const resumen = await servicio.ejecutar({
        limite: 100,
        hastaVaciar: true,
        origen: 'backfill-cli'
    });
    const verificacion = await servicio.verificar();
    console.log(JSON.stringify({ resumen, verificacion }, null, 2));
    if (resumen.fallidos > 0) process.exitCode = 2;
}

main().catch((error) => {
    console.error(`Sincronización cancelada: ${error.message}`);
    process.exitCode = 1;
});
