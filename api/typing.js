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
        const clientId = typeof body.clientId === 'string' ? body.clientId.trim() : '';
        const socketId = typeof body.socketId === 'string' ? body.socketId.trim() : '';

        if (!clientId) {
            res.status(400).json({
                code: 'NOT_JOINED',
                message: 'Client ID is required.'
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

        await pusher.trigger(
            PRESENCE_CHANNEL,
            'typing',
            {
                clientId,
                username: usernameCheck.username,
                isTyping: Boolean(body.isTyping)
            },
            socketId ? { socket_id: socketId } : undefined
        );

        res.status(200).json({ ok: true });
    } catch (error) {
        console.error('Typing event error:', error);
        res.status(500).json({
            code: 'TYPING_FAILED',
            message: 'Failed to send typing status.'
        });
    }
};
