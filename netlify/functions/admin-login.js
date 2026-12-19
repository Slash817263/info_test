const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const utils = require('./_utils');

const rateLimitCache = {};

exports.handler = async function(event, context) {
    const origin = (event.headers && (event.headers.origin || event.headers.Origin)) || '';
    const headers = utils.getCorsHeaders(event);

    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers, body: '' };
    }

    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    try {
        const body = JSON.parse(event.body || '{}');
        const { password } = body;
        const adminSecret = utils.getLiveEnv('ADMIN_SECRET', process.env.ADMIN_SECRET || '');

        const clientIp = utils.getClientIp(event);
        const now = Date.now();
        if (Object.keys(rateLimitCache).length > 200) {
            for (const k of Object.keys(rateLimitCache)) {
                const entry = rateLimitCache[k];
                if (!entry || (entry.lockUntil <= now && entry.attempts < 5)) {
                    delete rateLimitCache[k];
                }
            }
            const remainingKeys = Object.keys(rateLimitCache);
            if (remainingKeys.length > 500) {
                for (const k of remainingKeys.slice(0, remainingKeys.length - 500)) {
                    delete rateLimitCache[k];
                }
            }
        }
        if (!rateLimitCache[clientIp]) rateLimitCache[clientIp] = { attempts: 0, lockUntil: 0 };
        const record = rateLimitCache[clientIp];

        if (record.lockUntil > now) {
            return { statusCode: 429, headers, body: JSON.stringify({ error: 'Prea multe încercări. Așteaptă.' }) };
        }

        const providedBuf = Buffer.from(password || '');
        const secretBuf = Buffer.from(adminSecret);
        let isMatch = false;

        if (providedBuf.length === secretBuf.length && secretBuf.length > 0) {
            isMatch = crypto.timingSafeEqual(providedBuf, secretBuf);
        }

        if (!isMatch) {
            record.attempts++;
            if (record.attempts >= 5) {
                record.lockUntil = now + 15 * 60 * 1000;
            }
            return {
                statusCode: 401,
                headers,
                body: JSON.stringify({ error: 'Parolă incorectă' })
            };
        }

        record.attempts = 0;
        record.lockUntil = 0;

        const token = jwt.sign({ role: 'admin' }, adminSecret, { expiresIn: '24h' });
        
        const isHttps = origin.startsWith('https') || (event.headers && event.headers['x-forwarded-proto'] === 'https');
        const secureFlag = isHttps ? 'Secure; ' : '';
        const cookieStr = `admin_token=${token}; HttpOnly; ${secureFlag}SameSite=Lax; Path=/; Max-Age=86400`;

        return {
            statusCode: 200,
            headers: {
                ...headers,
                'Set-Cookie': cookieStr
            },
            body: JSON.stringify({ success: true, message: 'Autentificare cu succes' })
        };
    } catch (e) {
        console.error('Error in admin-login:', e);
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'Eroare server' })
        };
    }
};
