const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const configHandler = require('../api/config');
const healthHandler = require('../api/health');
const authHandler = require('../api/pusher-auth');
const messageHandler = require('../api/message');
const typingHandler = require('../api/typing');
const {
    validateUsername,
    validateMessageText,
    resolveBotCommand,
    buildBotResponse
} = require('../lib/chat-core');

function createMockRes() {
    const res = {
        statusCode: 200,
        headers: {},
        body: null,
        setHeader(name, value) {
            this.headers[name] = value;
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        }
    };
    return res;
}

describe('Chat Core Validation & Bot Helpers', () => {
    it('validates usernames properly', () => {
        assert.deepEqual(validateUsername('  Alice  '), { ok: true, username: 'Alice' });
        assert.equal(validateUsername('').code, 'INVALID_USERNAME');
        assert.equal(validateUsername('System').code, 'RESERVED_USERNAME');
        assert.equal(validateUsername('zara', ['Zara']).code, 'USERNAME_TAKEN');
    });

    it('validates messages and bot commands', () => {
        assert.equal(validateMessageText('   ').code, 'INVALID_MESSAGE');
        assert.deepEqual(validateMessageText(' hello '), { ok: true, text: 'hello' });

        const usersReply = resolveBotCommand('/users', ['Alice', 'Bob']);
        assert.match(usersReply.text, /Online \(2\): Alice, Bob/);
        assert.equal(usersReply.privateOnly, true);

        assert.equal(buildBotResponse('Alice', 'Hey @bot test'), 'Hi Alice, I received: "Hey  test"');
    });
});

describe('Vercel Serverless API Handlers', () => {
    const savedEnv = {};
    const envKeys = ['PUSHER_APP_ID', 'PUSHER_KEY', 'PUSHER_SECRET', 'PUSHER_CLUSTER'];

    beforeEach(() => {
        for (const key of envKeys) {
            savedEnv[key] = process.env[key];
            delete process.env[key];
        }
    });

    afterEach(() => {
        for (const key of envKeys) {
            if (savedEnv[key] === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = savedEnv[key];
            }
        }
    });

    it('returns unconfigured state when Pusher env vars are missing', async () => {
        const res = createMockRes();
        await configHandler({ method: 'GET' }, res);
        assert.equal(res.statusCode, 503);
        assert.equal(res.body.mode, 'unconfigured');
        assert.deepEqual(res.body.missing, envKeys);

        const healthRes = createMockRes();
        await healthHandler({ method: 'GET' }, healthRes);
        assert.equal(healthRes.statusCode, 200);
        assert.equal(healthRes.body.configured, false);
    });

    it('returns pusher config when env vars are present', async () => {
        process.env.PUSHER_APP_ID = '123456';
        process.env.PUSHER_KEY = 'test-key';
        process.env.PUSHER_SECRET = 'test-secret';
        process.env.PUSHER_CLUSTER = 'ap2';

        const res = createMockRes();
        await configHandler({ method: 'GET' }, res);
        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.body, {
            mode: 'pusher',
            key: 'test-key',
            cluster: 'ap2',
            channel: 'presence-chat'
        });
    });

    it('rejects unsupported HTTP methods with 405', async () => {
        const res = createMockRes();
        await messageHandler({ method: 'GET' }, res);
        assert.equal(res.statusCode, 405);
        assert.equal(res.headers.Allow, 'POST');
    });

    it('authorizes valid presence-chat requests and rejects invalid usernames', async () => {
        process.env.PUSHER_APP_ID = '123456';
        process.env.PUSHER_KEY = 'test-key';
        process.env.PUSHER_SECRET = 'test-secret';
        process.env.PUSHER_CLUSTER = 'ap2';

        const badRes = createMockRes();
        await authHandler(
            {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded' },
                body: 'socket_id=123.456&channel_name=presence-chat&username=Admin'
            },
            badRes
        );
        assert.equal(badRes.statusCode, 400);
        assert.equal(badRes.body.code, 'RESERVED_USERNAME');

        const okRes = createMockRes();
        await authHandler(
            {
                method: 'POST',
                headers: { 'content-type': 'application/x-www-form-urlencoded' },
                body: 'socket_id=123.456&channel_name=presence-chat&username=Alice&clientId=user-1'
            },
            okRes
        );
        assert.equal(okRes.statusCode, 200);
        assert.ok(typeof okRes.body.auth === 'string' && okRes.body.auth.startsWith('test-key:'));
        assert.match(okRes.body.channel_data, /"user_id":"user-1"/);
    });

    it('returns private bot replies for slash commands without calling Pusher trigger', async () => {
        process.env.PUSHER_APP_ID = '123456';
        process.env.PUSHER_KEY = 'test-key';
        process.env.PUSHER_SECRET = 'test-secret';
        process.env.PUSHER_CLUSTER = 'ap2';

        const res = createMockRes();
        await messageHandler(
            {
                method: 'POST',
                body: {
                    clientId: 'user-1',
                    username: 'Alice',
                    text: '/help',
                    onlineUsernames: ['Alice']
                }
            },
            res
        );
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.ok, true);
        assert.equal(res.body.privateReply.isBot, true);
        assert.match(res.body.privateReply.text, /Commands: \/help/);
    });

    it('validates typing requests cleanly', async () => {
        process.env.PUSHER_APP_ID = '123456';
        process.env.PUSHER_KEY = 'test-key';
        process.env.PUSHER_SECRET = 'test-secret';
        process.env.PUSHER_CLUSTER = 'ap2';

        const res = createMockRes();
        await typingHandler({ method: 'POST', body: { username: 'Alice' } }, res);
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.code, 'NOT_JOINED');
    });
});
