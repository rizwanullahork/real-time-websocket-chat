const {
    PRESENCE_CHANNEL,
    validateUsername,
    validateMessageText,
    createChatMessage,
    createBotMessage,
    resolveBotCommand,
    shouldBotAutoReply,
    buildBotResponse
} = require('../lib/chat-core');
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
                message: 'You must join with a username before sending messages.'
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

        const textCheck = validateMessageText(body.text);
        if (!textCheck.ok) {
            res.status(400).json({
                code: textCheck.code,
                message: textCheck.message
            });
            return;
        }

        const onlineUsernames = Array.isArray(body.onlineUsernames)
            ? body.onlineUsernames
                  .filter((name) => typeof name === 'string' && name.trim().length > 0)
                  .map((name) => name.trim())
            : [usernameCheck.username];

        if (textCheck.text.startsWith('/')) {
            const commandReply = resolveBotCommand(textCheck.text, onlineUsernames);
            if (commandReply) {
                res.status(200).json({
                    ok: true,
                    privateReply: createBotMessage(commandReply.text)
                });
                return;
            }
        }

        const chatMessage = createChatMessage(clientId, usernameCheck.username, textCheck.text);
        const batch = [
            {
                channel: PRESENCE_CHANNEL,
                name: 'typing',
                data: {
                    clientId,
                    username: usernameCheck.username,
                    isTyping: false
                },
                ...(socketId ? { socket_id: socketId } : {})
            },
            {
                channel: PRESENCE_CHANNEL,
                name: 'message',
                data: chatMessage
            }
        ];

        const onlineCount = onlineUsernames.length > 0 ? onlineUsernames.length : 1;
        if (shouldBotAutoReply(textCheck.text, onlineCount)) {
            batch.push({
                channel: PRESENCE_CHANNEL,
                name: 'message',
                data: createBotMessage(buildBotResponse(usernameCheck.username, textCheck.text))
            });
        }

        await pusher.triggerBatch(batch);

        res.status(200).json({
            ok: true,
            messageId: chatMessage.id
        });
    } catch (error) {
        console.error('Message broadcast error:', error);
        res.status(500).json({
            code: 'SEND_FAILED',
            message: 'Failed to send message.'
        });
    }
};
