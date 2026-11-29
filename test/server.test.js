const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const { createChatServer, MAX_MESSAGE_LENGTH } = require('../server');

function connectClient(port) {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}`);
        const queue = [];
        const waiters = [];

        ws.on('message', (raw) => {
            const parsed = JSON.parse(raw.toString());
            if (waiters.length > 0) {
                const { predicate, resolve: done } = waiters.shift();
                if (predicate(parsed)) {
                    done(parsed);
                    return;
                }
                // Put waiter back if predicate didn't match
                waiters.unshift({ predicate, resolve: done });
            }
            queue.push(parsed);
        });

        ws.nextMessage = (predicate = () => true, timeoutMs = 2000) => {
            const idx = queue.findIndex(predicate);
            if (idx !== -1) {
                return Promise.resolve(queue.splice(idx, 1)[0]);
            }
            return new Promise((res, rej) => {
                const timer = setTimeout(() => {
                    rej(new Error('Timed out waiting for WebSocket message'));
                }, timeoutMs);
                waiters.push({
                    predicate,
                    resolve: (msg) => {
                        clearTimeout(timer);
                        res(msg);
                    }
                });
            });
        };

        ws.once('open', () => resolve(ws));
        ws.once('error', reject);
    });
}

describe('WebSocket Chat Server', () => {
    let instance;
    let port;

    beforeEach(async () => {
        instance = createChatServer({ botDelayMs: 25, heartbeatIntervalMs: 60000 });
        await new Promise((resolve) => {
            instance.server.listen(0, '127.0.0.1', () => {
                port = instance.server.address().port;
                resolve();
            });
        });
    });

    afterEach(async () => {
        await instance.close();
    });

    it('serves frontend static files without exposing server.js', async () => {
        const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
        assert.equal(htmlRes.status, 200);
        const html = await htmlRes.text();
        assert.match(html, /Real-Time Chat/);

        const serverFileRes = await fetch(`http://127.0.0.1:${port}/server.js`);
        assert.equal(serverFileRes.status, 404);

        const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
        assert.equal(healthRes.status, 200);
        const health = await healthRes.json();
        assert.equal(health.status, 'ok');
    });

    it('handles join, broadcasts users list, and delivers messages between clients', async () => {
        const alice = await connectClient(port);
        alice.send(JSON.stringify({ type: 'join', username: 'Alice' }));

        const aliceJoined = await alice.nextMessage((m) => m.type === 'joined');
        assert.equal(aliceJoined.username, 'Alice');
        assert.ok(aliceJoined.clientId);

        const usersAfterAlice = await alice.nextMessage((m) => m.type === 'users');
        assert.equal(usersAfterAlice.count, 1);

        const bob = await connectClient(port);
        bob.send(JSON.stringify({ type: 'join', username: 'Bob' }));

        const bobJoined = await bob.nextMessage((m) => m.type === 'joined');
        assert.equal(bobJoined.username, 'Bob');

        const usersAfterBob = await alice.nextMessage((m) => m.type === 'users' && m.count === 2);
        assert.deepEqual(
            usersAfterBob.users.map((u) => u.username).sort(),
            ['Alice', 'Bob']
        );

        alice.send(JSON.stringify({ type: 'message', text: 'Hello Bob!' }));
        const msgAtBob = await bob.nextMessage((m) => m.type === 'message' && m.text === 'Hello Bob!');
        assert.equal(msgAtBob.username, 'Alice');
        assert.equal(msgAtBob.senderId, aliceJoined.clientId);
        assert.ok(!Number.isNaN(Date.parse(msgAtBob.timestamp)));

        alice.close();
        bob.close();
    });

    it('rejects duplicate or reserved usernames and invalid messages', async () => {
        const client1 = await connectClient(port);
        client1.send(JSON.stringify({ type: 'join', username: 'System' }));
        const reservedErr = await client1.nextMessage((m) => m.type === 'error');
        assert.equal(reservedErr.code, 'RESERVED_USERNAME');

        client1.send(JSON.stringify({ type: 'join', username: 'Zara' }));
        await client1.nextMessage((m) => m.type === 'joined');

        const client2 = await connectClient(port);
        client2.send(JSON.stringify({ type: 'join', username: 'zara' }));
        const takenErr = await client2.nextMessage((m) => m.type === 'error');
        assert.equal(takenErr.code, 'USERNAME_TAKEN');

        client1.send(JSON.stringify({ type: 'message', text: '   ' }));
        const emptyErr = await client1.nextMessage((m) => m.type === 'error');
        assert.equal(emptyErr.code, 'INVALID_MESSAGE');

        client1.send(JSON.stringify({ type: 'message', text: 'a'.repeat(MAX_MESSAGE_LENGTH + 1) }));
        const longErr = await client1.nextMessage((m) => m.type === 'error');
        assert.equal(longErr.code, 'INVALID_MESSAGE');

        client1.close();
        client2.close();
    });

    it('does not broadcast leave message for clients that never joined', async () => {
        const alice = await connectClient(port);
        alice.send(JSON.stringify({ type: 'join', username: 'Alice' }));
        await alice.nextMessage((m) => m.type === 'joined');
        await alice.nextMessage((m) => m.type === 'system');

        const unjoined = await connectClient(port);
        unjoined.close();

        // Trigger another message so we know the event loop flushed
        alice.send(JSON.stringify({ type: 'message', text: '/time' }));
        const botTime = await alice.nextMessage((m) => m.type === 'message' && m.isBot);
        assert.match(botTime.text, /Current server time/);

        // Ensure no "Anonymous left" was ever queued
        await assert.rejects(
            () => alice.nextMessage((m) => m.type === 'system' && m.message.includes('left'), 100),
            /Timed out/
        );

        alice.close();
    });

    it('broadcasts typing events and supports @bot replies', async () => {
        const alice = await connectClient(port);
        const bob = await connectClient(port);

        alice.send(JSON.stringify({ type: 'join', username: 'Alice' }));
        bob.send(JSON.stringify({ type: 'join', username: 'Bob' }));

        await alice.nextMessage((m) => m.type === 'joined');
        await bob.nextMessage((m) => m.type === 'joined');

        alice.send(JSON.stringify({ type: 'typing', isTyping: true }));
        const typingMsg = await bob.nextMessage((m) => m.type === 'typing');
        assert.equal(typingMsg.username, 'Alice');
        assert.equal(typingMsg.isTyping, true);

        alice.send(JSON.stringify({ type: 'message', text: 'Hey @bot what is up?' }));
        const botReply = await bob.nextMessage((m) => m.type === 'message' && m.isBot);
        assert.match(botReply.text, /Hi Alice, I received: "Hey\s+what is up\?"/);

        alice.close();
        bob.close();
    });
});
