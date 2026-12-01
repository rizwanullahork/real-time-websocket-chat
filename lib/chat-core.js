const crypto = require('crypto');

const MAX_USERNAME_LENGTH = 24;
const MAX_MESSAGE_LENGTH = 1000;
const MAX_HISTORY = 50;
const HEARTBEAT_INTERVAL_MS = 30000;
const BOT_ID = 'server-bot';
const BOT_NAME = 'ServerBot 🤖';
const RESERVED_USERNAMES = new Set(['serverbot', 'serverbot 🤖', 'system', 'admin']);
const PRESENCE_CHANNEL = 'presence-chat';

/**
 * Validates a chat username against length, reserved names, and active users.
 * @param {unknown} rawUsername
 * @param {string[]} [activeUsernames=[]]
 * @returns {{ ok: true, username: string } | { ok: false, code: string, message: string }}
 */
function validateUsername(rawUsername, activeUsernames = []) {
    const username = typeof rawUsername === 'string' ? rawUsername.trim() : '';
    if (!username || username.length > MAX_USERNAME_LENGTH) {
        return {
            ok: false,
            code: 'INVALID_USERNAME',
            message: `Username must be between 1 and ${MAX_USERNAME_LENGTH} characters.`
        };
    }

    if (RESERVED_USERNAMES.has(username.toLowerCase())) {
        return {
            ok: false,
            code: 'RESERVED_USERNAME',
            message: 'That username is reserved. Please choose another.'
        };
    }

    const isTaken = activeUsernames.some(
        (existing) => existing.toLowerCase() === username.toLowerCase()
    );
    if (isTaken) {
        return {
            ok: false,
            code: 'USERNAME_TAKEN',
            message: `"${username}" is already in the chat. Please pick another name.`
        };
    }

    return { ok: true, username };
}

/**
 * Validates an outgoing chat message text.
 * @param {unknown} rawText
 * @returns {{ ok: true, text: string } | { ok: false, code: string, message: string }}
 */
function validateMessageText(rawText) {
    const text = typeof rawText === 'string' ? rawText.trim() : '';
    if (!text || text.length > MAX_MESSAGE_LENGTH) {
        return {
            ok: false,
            code: 'INVALID_MESSAGE',
            message: `Message must be between 1 and ${MAX_MESSAGE_LENGTH} characters.`
        };
    }
    return { ok: true, text };
}

/**
 * Builds a normalized user chat message payload.
 * @param {string} senderId
 * @param {string} username
 * @param {string} text
 */
function createChatMessage(senderId, username, text) {
    return {
        id: crypto.randomUUID(),
        type: 'message',
        senderId,
        username,
        text,
        timestamp: new Date().toISOString()
    };
}

/**
 * Builds a normalized ServerBot message payload.
 * @param {string} text
 */
function createBotMessage(text) {
    return {
        id: crypto.randomUUID(),
        type: 'message',
        senderId: BOT_ID,
        username: BOT_NAME,
        text,
        timestamp: new Date().toISOString(),
        isBot: true
    };
}

/**
 * Resolves slash commands handled locally by ServerBot.
 * @param {string} rawText
 * @param {string[]} onlineUsernames
 * @returns {{ text: string, privateOnly: true } | null}
 */
function resolveBotCommand(rawText, onlineUsernames = []) {
    const lower = rawText.toLowerCase();

    if (lower === '/help') {
        return {
            text: 'Commands: /help (show commands), /users (list online users), /time (server UTC time), or mention @bot in a message to chat with me.',
            privateOnly: true
        };
    }

    if (lower === '/users') {
        return {
            text: `Online (${onlineUsernames.length}): ${onlineUsernames.join(', ')}`,
            privateOnly: true
        };
    }

    if (lower === '/time') {
        return {
            text: `Current server time (UTC): ${new Date().toUTCString()}`,
            privateOnly: true
        };
    }

    return null;
}

/**
 * Determines whether ServerBot should automatically reply to a room message.
 * @param {string} text
 * @param {number} onlineCount
 */
function shouldBotAutoReply(text, onlineCount) {
    return /@bot\b/i.test(text) || onlineCount <= 1;
}

/**
 * Formats ServerBot's reply to a user message.
 * @param {string} username
 * @param {string} text
 */
function buildBotResponse(username, text) {
    const cleaned = text.replace(/@bot\b/gi, '').trim();
    if (!cleaned) {
        return `Hi ${username}! How can I help? Try /help for commands.`;
    }
    return `Hi ${username}, I received: "${cleaned}"`;
}

module.exports = {
    MAX_USERNAME_LENGTH,
    MAX_MESSAGE_LENGTH,
    MAX_HISTORY,
    HEARTBEAT_INTERVAL_MS,
    BOT_ID,
    BOT_NAME,
    RESERVED_USERNAMES,
    PRESENCE_CHANNEL,
    validateUsername,
    validateMessageText,
    createChatMessage,
    createBotMessage,
    resolveBotCommand,
    shouldBotAutoReply,
    buildBotResponse
};
