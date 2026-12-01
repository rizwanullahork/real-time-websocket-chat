const { PRESENCE_CHANNEL } = require('../lib/chat-core');
const { getPusherConfig, requireMethod } = require('../lib/pusher-client');

module.exports = async function handler(req, res) {
    if (!requireMethod(req, res, 'GET')) {
        return;
    }

    const config = getPusherConfig();
    if (!config.configured) {
        res.status(503).json({
            mode: 'unconfigured',
            missing: config.missing,
            message: `Pusher environment variables are not configured (${config.missing.join(', ')}).`
        });
        return;
    }

    res.status(200).json({
        mode: 'pusher',
        key: config.key,
        cluster: config.cluster,
        channel: PRESENCE_CHANNEL
    });
};
