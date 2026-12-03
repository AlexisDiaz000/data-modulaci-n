const { SyncService } = require('./sync-service');

const servicio = new SyncService();

module.exports = servicio;
module.exports.SyncService = SyncService;
