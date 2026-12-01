const crypto = require('crypto');
const { PRESENCE_CHANNEL, validateUsername } = require('../lib/chat-core');
const { getPusherInstance, parseRequestBody, requireMethod } = require('../lib/pusher-client');

module.exports = async function handler(req, res) {
    if (!requireMethod(req, res, 'POST')) {
        return;
    }

    const pusher = getPusherInstance();
    if (!pusher) {
        res.status(503).json({
            code: 'PUSHER_NOT_CONFIGURED',
            message: 'Server Pusher credentials are missing.'
        });
        return;
    }

    try {
        const body = await parseRequestBody(req);
        const socketId = typeof body.socket_id === 'string' ? body.socket_id.trim() : '';
        const channelName = typeof body.channel_name === 'string' ? body.channel_name.trim() : '';

        if (!socketId || channelName !== PRESENCE_CHANNEL) {
            res.status(403).json({
                code: 'FORBIDDEN_CHANNEL',
                message: 'Invalid socket_id or channel_name.'
            });
            return;
        }

        const usernameCheck = validateUsername(body.username);
        if (!usernameCheck.ok) {
            res.status(400).json({
                code: usernameCheck.code,
                message: usernameCheck.message
            });
            return;
        }

        const rawClientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
        const clientId = rawClientId && rawClientId.length <= 64 ? rawClientId : crypto.randomUUID();

        const authResponse = pusher.authorizeChannel(socketId, channelName, {
            user_id: clientId,
            user_info: {
                username: usernameCheck.username
            }
        });

        res.status(200).json(authResponse);
    } catch (error) {
        console.error('Pusher auth error:', error);
        res.status(400).json({
            code: 'AUTH_FAILED',
            message: 'Unable to authorize chat connection.'
        });
    }
};
