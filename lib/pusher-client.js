const Pusher = require('pusher');

const REQUIRED_ENV_VARS = [
    'PUSHER_APP_ID',
    'PUSHER_KEY',
    'PUSHER_SECRET',
    'PUSHER_CLUSTER'
];

let cachedPusher = null;
let cachedConfigSignature = '';

/**
 * Reads Pusher configuration from environment variables.
 * @returns {{ configured: true, appId: string, key: string, secret: string, cluster: string } | { configured: false, missing: string[] }}
 */
function getPusherConfig() {
    const missing = REQUIRED_ENV_VARS.filter((name) => {
        const val = process.env[name];
        return typeof val !== 'string' || val.trim() === '';
    });

    if (missing.length > 0) {
        return { configured: false, missing };
    }

    return {
        configured: true,
        appId: process.env.PUSHER_APP_ID.trim(),
        key: process.env.PUSHER_KEY.trim(),
        secret: process.env.PUSHER_SECRET.trim(),
        cluster: process.env.PUSHER_CLUSTER.trim()
    };
}

/**
 * Returns a cached Pusher server SDK instance, or null if env vars are missing.
 * @returns {Pusher | null}
 */
function getPusherInstance() {
    const config = getPusherConfig();
    if (!config.configured) {
        return null;
    }

    const signature = `${config.appId}:${config.key}:${config.cluster}`;
    if (!cachedPusher || cachedConfigSignature !== signature) {
        cachedPusher = new Pusher({
            appId: config.appId,
            key: config.key,
            secret: config.secret,
            cluster: config.cluster,
            useTLS: true
        });
        cachedConfigSignature = signature;
    }

    return cachedPusher;
}

/**
 * Parses JSON or URL-encoded bodies across Vercel Node runtime and raw streams.
 * @param {import('http').IncomingMessage & { body?: unknown }} req
 * @returns {Promise<Record<string, unknown>>}
 */
async function parseRequestBody(req) {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
        return req.body;
    }

    let raw = '';
    if (typeof req.body === 'string') {
        raw = req.body;
    } else if (Buffer.isBuffer(req.body)) {
        raw = req.body.toString('utf8');
    } else {
        raw = await new Promise((resolve, reject) => {
            const chunks = [];
            req.on('data', (chunk) => chunks.push(chunk));
            req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
            req.on('error', reject);
        });
    }

    if (!raw) {
        return {};
    }

    const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
    if (contentType.includes('application/x-www-form-urlencoded')) {
        return Object.fromEntries(new URLSearchParams(raw));
    }

    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        // Fallback for form-encoded payloads without explicit content-type
        if (raw.includes('=')) {
            return Object.fromEntries(new URLSearchParams(raw));
        }
        return {};
    }
}

/**
 * Ensures the HTTP method matches and sends a 405 response otherwise.
 */
function requireMethod(req, res, allowedMethod) {
    if (req.method !== allowedMethod) {
        res.setHeader('Allow', allowedMethod);
        res.status(405).json({ error: `Method ${req.method} not allowed.` });
        return false;
    }
    return true;
}

module.exports = {
    getPusherConfig,
    getPusherInstance,
    parseRequestBody,
    requireMethod
};
