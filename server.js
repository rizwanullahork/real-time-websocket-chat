const crypto = require('crypto');
const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocket, WebSocketServer } = require('ws');

const MAX_USERNAME_LENGTH = 24;
const MAX_MESSAGE_LENGTH = 1000;
const MAX_HISTORY = 50;
const HEARTBEAT_INTERVAL_MS = 30000;
const BOT_ID = 'server-bot';
const BOT_NAME = 'ServerBot 🤖';
const RESERVED_USERNAMES = new Set(['serverbot', 'serverbot 🤖', 'system', 'admin']);

/**
 * Creates and configures the Express + WebSocket chat server.
 * @param {Object} [options]
 * @param {number} [options.botDelayMs=500] - Delay before ServerBot replies
 * @param {number} [options.heartbeatIntervalMs=30000] - WebSocket ping interval
 * @returns {{ app: import('express').Express, server: http.Server, wss: WebSocketServer, close: () => Promise<void> }}
 */
function createChatServer(options = {}) {
    const botDelayMs = options.botDelayMs ?? 500;
    const heartbeatIntervalMs = options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;

    const app = express();
    const publicDir = path.join(__dirname, 'public');
    app.use(express.static(publicDir));

    // Health check endpoint for deployments and monitoring
    app.get('/health', (_req, res) => {
        res.json({
            status: 'ok',
            onlineUsers: clients.size,
            uptimeSeconds: Math.floor(process.uptime())
        });
    });

    const server = http.createServer(app);
    const wss = new WebSocketServer({ server });

    // Map<WebSocket, { id: string, username: string, joinedAt: string }>
    const clients = new Map();
    const messageHistory = [];
    const activeTimers = new Set();

    function sendTo(client, payload) {
        if (client.readyState === WebSocket.OPEN) {
            client.send(JSON.stringify(payload));
        }
    }

    function broadcast(payload, excludeWs = null) {
        const serialized = JSON.stringify(payload);
        for (const client of clients.keys()) {
            if (client !== excludeWs && client.readyState === WebSocket.OPEN) {
                client.send(serialized);
            }
        }
    }

    function broadcastUsers() {
        const users = Array.from(clients.values()).map((c) => ({
            id: c.id,
            username: c.username
        }));
        broadcast({
            type: 'users',
            users,
            count: users.length
        });
    }

    function addHistoryMessage(msg) {
        messageHistory.push(msg);
        if (messageHistory.length > MAX_HISTORY) {
            messageHistory.shift();
        }
    }

    function scheduleBotReply(targetWs, username, text, privateOnly = false) {
        const timer = setTimeout(() => {
            activeTimers.delete(timer);
            const botMsg = {
                id: crypto.randomUUID(),
                type: 'message',
                senderId: BOT_ID,
                username: BOT_NAME,
                text,
                timestamp: new Date().toISOString(),
                isBot: true
            };

            if (privateOnly) {
                sendTo(targetWs, botMsg);
            } else {
                addHistoryMessage(botMsg);
                broadcast(botMsg);
            }
        }, botDelayMs);

        activeTimers.add(timer);
    }

    function handleBotCommand(ws, client, rawText) {
        const lower = rawText.toLowerCase();

        if (lower === '/help') {
            scheduleBotReply(
                ws,
                client.username,
                'Commands: /help (show commands), /users (list online users), /time (server UTC time), or mention @bot in a message to chat with me.',
                true
            );
            return true;
        }

        if (lower === '/users') {
            const names = Array.from(clients.values()).map((c) => c.username);
            scheduleBotReply(
                ws,
                client.username,
                `Online (${names.length}): ${names.join(', ')}`,
                true
            );
            return true;
        }

        if (lower === '/time') {
            scheduleBotReply(
                ws,
                client.username,
                `Current server time (UTC): ${new Date().toUTCString()}`,
                true
            );
            return true;
        }

        return false;
    }

    function buildBotResponse(username, text) {
        const cleaned = text.replace(/@bot\b/gi, '').trim();
        if (!cleaned) {
            return `Hi ${username}! How can I help? Try /help for commands.`;
        }
        return `Hi ${username}, I received: "${cleaned}"`;
    }

    wss.on('connection', (ws) => {
        ws.isAlive = true;

        ws.on('pong', () => {
            ws.isAlive = true;
        });

        ws.on('message', (rawMessage) => {
            let data;
            try {
                data = JSON.parse(rawMessage.toString());
            } catch {
                sendTo(ws, {
                    type: 'error',
                    code: 'INVALID_JSON',
                    message: 'Message must be valid JSON.'
                });
                return;
            }

            if (!data || typeof data !== 'object') {
                return;
            }

            if (data.type === 'join') {
                if (clients.has(ws)) {
                    return;
                }

                const username = typeof data.username === 'string' ? data.username.trim() : '';
                if (!username || username.length > MAX_USERNAME_LENGTH) {
                    sendTo(ws, {
                        type: 'error',
                        code: 'INVALID_USERNAME',
                        message: `Username must be between 1 and ${MAX_USERNAME_LENGTH} characters.`
                    });
                    return;
                }

                if (RESERVED_USERNAMES.has(username.toLowerCase())) {
                    sendTo(ws, {
                        type: 'error',
                        code: 'RESERVED_USERNAME',
                        message: 'That username is reserved. Please choose another.'
                    });
                    return;
                }

                const isTaken = Array.from(clients.values()).some(
                    (c) => c.username.toLowerCase() === username.toLowerCase()
                );
                if (isTaken) {
                    sendTo(ws, {
                        type: 'error',
                        code: 'USERNAME_TAKEN',
                        message: `"${username}" is already in the chat. Please pick another name.`
                    });
                    return;
                }

                const clientInfo = {
                    id: crypto.randomUUID(),
                    username,
                    joinedAt: new Date().toISOString()
                };
                clients.set(ws, clientInfo);

                // Acknowledge join and provide clientId + recent history
                sendTo(ws, {
                    type: 'joined',
                    clientId: clientInfo.id,
                    username: clientInfo.username,
                    history: messageHistory
                });

                broadcast({
                    type: 'system',
                    message: `${clientInfo.username} joined the chat.`,
                    timestamp: new Date().toISOString()
                });

                broadcastUsers();
                return;
            }

            const client = clients.get(ws);
            if (!client) {
                sendTo(ws, {
                    type: 'error',
                    code: 'NOT_JOINED',
                    message: 'You must join with a username before sending messages.'
                });
                return;
            }

            if (data.type === 'typing') {
                broadcast(
                    {
                        type: 'typing',
                        clientId: client.id,
                        username: client.username,
                        isTyping: Boolean(data.isTyping)
                    },
                    ws
                );
                return;
            }

            if (data.type === 'message') {
                const text = typeof data.text === 'string' ? data.text.trim() : '';
                if (!text || text.length > MAX_MESSAGE_LENGTH) {
                    sendTo(ws, {
                        type: 'error',
                        code: 'INVALID_MESSAGE',
                        message: `Message must be between 1 and ${MAX_MESSAGE_LENGTH} characters.`
                    });
                    return;
                }

                // Clear sender's typing indicator when message is sent
                broadcast(
                    {
                        type: 'typing',
                        clientId: client.id,
                        username: client.username,
                        isTyping: false
                    },
                    ws
                );

                // Handle local bot slash commands without broadcasting command clutter
                if (text.startsWith('/') && handleBotCommand(ws, client, text)) {
                    return;
                }

                const chatMessage = {
                    id: crypto.randomUUID(),
                    type: 'message',
                    senderId: client.id,
                    username: client.username,
                    text,
                    timestamp: new Date().toISOString()
                };

                addHistoryMessage(chatMessage);
                broadcast(chatMessage);

                // ServerBot replies when explicitly mentioned (@bot) or when testing solo
                const mentionsBot = /@bot\b/i.test(text);
                if (mentionsBot || clients.size === 1) {
                    scheduleBotReply(ws, client.username, buildBotResponse(client.username, text), false);
                }
            }
        });

        ws.on('close', () => {
            const client = clients.get(ws);
            if (!client) {
                return;
            }

            clients.delete(ws);

            broadcast({
                type: 'typing',
                clientId: client.id,
                username: client.username,
                isTyping: false
            });

            broadcast({
                type: 'system',
                message: `${client.username} left the chat.`,
                timestamp: new Date().toISOString()
            });

            broadcastUsers();
        });
    });

    // Heartbeat to detect and clean up stale connections
    const heartbeat = setInterval(() => {
        for (const ws of wss.clients) {
            if (ws.isAlive === false) {
                ws.terminate();
                continue;
            }
            ws.isAlive = false;
            ws.ping();
        }
    }, heartbeatIntervalMs);
    heartbeat.unref();

    function close() {
        clearInterval(heartbeat);
        for (const timer of activeTimers) {
            clearTimeout(timer);
        }
        activeTimers.clear();

        for (const ws of wss.clients) {
            ws.terminate();
        }

        return new Promise((resolve) => {
            wss.close(() => {
                server.close(() => resolve());
            });
        });
    }

    return { app, server, wss, close };
}

if (require.main === module) {
    const PORT = Number(process.env.PORT) || 3000;
    const { server } = createChatServer();
    server.listen(PORT, () => {
        console.log('\n=======================================');
        console.log('App is running!');
        console.log(`Open in browser: http://localhost:${PORT}`);
        console.log('=======================================\n');
    });
}

module.exports = {
    createChatServer,
    MAX_USERNAME_LENGTH,
    MAX_MESSAGE_LENGTH,
    MAX_HISTORY
};
