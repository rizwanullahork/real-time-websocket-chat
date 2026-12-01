const { getPusherConfig, requireMethod } = require('../lib/pusher-client');

module.exports = async function handler(req, res) {
    if (!requireMethod(req, res, 'GET')) {
        return;
    }

    const config = getPusherConfig();
    res.status(200).json({
        status: 'ok',
        mode: 'pusher',
        configured: config.configured,
        missing: config.configured ? [] : config.missing,
        uptimeSeconds: Math.floor(process.uptime())
    });
};
