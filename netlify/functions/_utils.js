const crypto = require('crypto');
const jwt = require('jsonwebtoken');

function safeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getCorsHeaders(event) {
    const origin = (event && event.headers && (event.headers.origin || event.headers.Origin)) || '';
    
    const allowedOrigins = ['http://localhost:8888', 'http://127.0.0.1:8888', 'https://acadeinformatica.netlify.app'];
    const corsOrigin = allowedOrigins.includes(origin) ? origin : 'https://acadeinformatica.netlify.app';

    return {
        'Access-Control-Allow-Origin': corsOrigin,
        'Vary': 'Origin',
        'Access-Control-Allow-Headers': 'Content-Type, x-admin-token, X-Admin-Token, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Content-Type': 'application/json'
    };
}

function verifyAdminToken(event) {
    if (!event || !event.headers) return false;

    let adminToken = event.headers['x-admin-token'] || event.headers['X-Admin-Token'];

    if (!adminToken && event.headers.authorization) {
        const auth = event.headers.authorization;
        if (auth.startsWith('Bearer ')) adminToken = auth.substring(7).trim();
    } else if (!adminToken && event.headers.Authorization) {
        const auth = event.headers.Authorization;
        if (auth.startsWith('Bearer ')) adminToken = auth.substring(7).trim();
    }

    if (!adminToken) {
        const cookieHeader = event.headers.cookie || event.headers.Cookie || '';
        const match = cookieHeader.match(/(?:^|;\s*)admin_token=([^;]+)/);
        if (match) {
            adminToken = decodeURIComponent(match[1]).trim();
        }
    }

    if (!adminToken) return false;

    const expectedToken = getLiveEnv('ADMIN_SECRET', process.env.ADMIN_SECRET);
    if (!expectedToken) return false;

    // Constant-time direct secret match
    if (safeEqual(adminToken, expectedToken)) return true;

    // JWT verification (explicit HS256 to prevent algorithm confusion)
    try {
        const decoded = jwt.verify(adminToken, expectedToken, { algorithms: ['HS256'] });
        return decoded && decoded.role === 'admin';
    } catch(e) {
        return false;
    }
}

function parseJwt(event) {
    if (!event || !event.headers) return null;
    const authHeader = event.headers.authorization || event.headers.Authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return null;
    }
    const token = authHeader.substring(7);
    const jwtSecret = getLiveEnv('JWT_SECRET', process.env.JWT_SECRET);
    if (!jwtSecret) return null;
    try {
        return jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch (e) {
        return null;
    }
}

let cachedDotEnv = null;

function loadDotEnvOnce() {
    if (cachedDotEnv !== null) return cachedDotEnv;
    cachedDotEnv = {};
    try {
        const fs = require('fs');
        const path = require('path');
        const envCandidates = [
            path.resolve(__dirname, '../../.env'),
            path.resolve(__dirname, '../.env'),
            path.resolve(process.cwd(), '.env')
        ];
        for (const envPath of envCandidates) {
            if (fs.existsSync(envPath)) {
                const content = fs.readFileSync(envPath, 'utf-8');
                for (const line of content.split(/\r?\n/)) {
                    const trimmed = line.trim();
                    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
                    const idx = trimmed.indexOf('=');
                    const k = trimmed.slice(0, idx).trim();
                    let v = trimmed.slice(idx + 1).trim();
                    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
                        v = v.slice(1, -1);
                    }
                    if (!(k in cachedDotEnv)) cachedDotEnv[k] = v;
                }
                break;
            }
        }
    } catch (e) {
        // ignore
    }
    return cachedDotEnv;
}

// Bypasses cached netlify dev env vars using an in-memory .env cache loaded once per cold start
function getLiveEnv(key, fallback = '') {
    const map = loadDotEnvOnce();
    if (map && Object.prototype.hasOwnProperty.call(map, key) && map[key] !== '') {
        return map[key];
    }
    return process.env[key] || fallback;
}

function hashPassword(password) {
    if (!password) return '';
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return `$scrypt$${salt}$${hash}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !password) return false;
    // All active accounts use scrypt; reject legacy plaintext hashes.
    if (typeof storedHash !== 'string' || !storedHash.startsWith('$scrypt$')) {
        return false;
    }
    try {
        const parts = storedHash.split('$');
        if (parts.length !== 4) return false;
        const salt = parts[2];
        const originalHash = parts[3];
        const verifyHash = crypto.scryptSync(password, salt, 64).toString('hex');
        const origBuf = Buffer.from(originalHash, 'hex');
        const verBuf = Buffer.from(verifyHash, 'hex');
        if (origBuf.length !== verBuf.length) return false;
        return crypto.timingSafeEqual(origBuf, verBuf);
    } catch(e) {
        return false;
    }
}

function parseExpirationDate(expiresAt) {
    if (!expiresAt) return null;
    let y, m, d;
    if (expiresAt.includes('/')) {
        const parts = expiresAt.split('/');
        if (parts.length === 3) {
            d = parseInt(parts[0], 10);
            m = parseInt(parts[1], 10);
            y = parseInt(parts[2], 10);
        }
    } else if (expiresAt.includes('-')) {
        const parts = expiresAt.split('T')[0].split('-');
        if (parts.length === 3) {
            y = parseInt(parts[0], 10);
            m = parseInt(parts[1], 10);
            d = parseInt(parts[2], 10);
        }
    }
    if (!y || !m || !d || isNaN(y) || isNaN(m) || isNaN(d)) return null;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() + 1 !== m || dt.getUTCDate() !== d) return null;
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

async function isStudentSubscriptionActive(supabaseUrl, supabaseKey, username, expectedHashPrefix = null) {
    if (!username) return false;
    try {
        const cleanUsername = username.trim().toLowerCase().replace(/[%_]/g, '\\$&');
        let res = await fetch(`${supabaseUrl}/rest/v1/students?username=ilike.${encodeURIComponent(cleanUsername)}&select=expires_at,password`, {
            headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
        });
        
        let data = [];
        if (res.ok) {
            data = await res.json();
        } else {
            // Fallback: password or expires_at column might not be selected/present in mock
            res = await fetch(`${supabaseUrl}/rest/v1/students?username=ilike.${encodeURIComponent(cleanUsername)}&select=expires_at`, {
                headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
            });
            if (res.ok) {
                data = await res.json();
            } else {
                res = await fetch(`${supabaseUrl}/rest/v1/students?username=ilike.${encodeURIComponent(cleanUsername)}&select=id`, {
                    headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
                });
                if (!res.ok) return false;
                data = await res.json();
                // If user exists but no expires_at column, they are active
                if (data && data.length > 0) return true;
            }
        }

        if (!data || data.length === 0) return false;

        // Revoke JWTs immediately after password reset when hashPrefix is present on token & row
        if (expectedHashPrefix && data[0].password) {
            const currentPrefix = String(data[0].password).substring(0, 15);
            if (!safeEqual(currentPrefix, String(expectedHashPrefix))) {
                return false;
            }
        }

        const expiresAt = data[0].expires_at;
        if (!expiresAt) return true; // Nelimitat dacă nu are expires_at
        
        const expStr = parseExpirationDate(expiresAt);
        if (!expStr) return false; // Fail closed on malformed non-empty date

        const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' });
        const todayStr = formatter.format(new Date());

        return expStr >= todayStr;
    } catch(e) {
        console.error('Eroare verificare abonament', e);
        return false;
    }
}

function createErrorResponse(statusCode, message, corsHeaders, error = null) {
    if (error) console.error(`[API Error ${statusCode}]`, message, error);
    return {
        statusCode,
        headers: corsHeaders,
        body: JSON.stringify({ error: message })
    };
}

async function fetchAllSupabaseRows(baseEndpoint, supabaseKey) {
    let all = [];
    let from = 0;
    const chunkSize = 1000;
    while (true) {
        let url = baseEndpoint;
        const separator = url.includes('?') ? '&' : '?';
        url += `${separator}offset=${from}&limit=${chunkSize}`;
        
        const res = await fetch(url, {
            headers: {
                'apikey': supabaseKey,
                'Authorization': 'Bearer ' + supabaseKey
            }
        });
        if (!res.ok) {
            const errText = await res.text();
            throw new Error(`Supabase fetch failed: ${res.status} - ${errText}`);
        }
        const chunk = await res.json();
        all = all.concat(chunk);
        if (chunk.length < chunkSize) break;
        from += chunkSize;
    }
    return all;
}

function getClientIp(event) {
    if (!event || !event.headers) return 'unknown';
    const forwarded = event.headers['x-forwarded-for'] || event.headers['X-Forwarded-For'];
    const forwardedIp = forwarded ? forwarded.split(',')[0].trim() : null;
    return event.headers['x-nf-client-connection-ip'] ||
           event.headers['X-Nf-Client-Connection-Ip'] ||
           forwardedIp ||
           event.headers['client-ip'] ||
           'unknown';
}

function normalizeRoPhone(rawPhone) {
    if (!rawPhone) return null;
    let clean = String(rawPhone).trim().replace(/\s+/g, '').replace(/[-().]/g, '');
    if (!clean) return null;
    if (clean.startsWith('+40')) clean = '0' + clean.substring(3);
    else if (clean.startsWith('40') && clean.length === 11) clean = '0' + clean.substring(2);
    else if (clean.startsWith('7') && clean.length === 9) clean = '0' + clean;
    return clean;
}

function normalizeExamType(et) {
    if (!et) return 'Diverse';
    const types = Array.from(new Set(String(et).split(',').map(s => s.trim()).filter(Boolean)));
    if (types.length === 0) return 'Diverse';
    if (types.length === 1 && types[0] === 'Initial') return 'Initial,Diverse';
    return types.join(',');
}

function shuffleArray(array) {
    let currentIndex = array.length;
    while (currentIndex !== 0) {
        const randomIndex = Math.floor(Math.random() * currentIndex);
        currentIndex--;
        [array[currentIndex], array[randomIndex]] = [array[randomIndex], array[currentIndex]];
    }
    return array;
}

function getBucharestDateString(date = new Date()) {
    const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Bucharest',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    });
    return formatter.format(date instanceof Date ? date : new Date(date));
}

function checkRateLimit(cache, ip, windowMs = 60000, maxRequests = 15) {
    const now = Date.now();
    if (!cache[ip] || now - cache[ip].first > windowMs) {
        cache[ip] = { count: 1, first: now };
    } else {
        cache[ip].count++;
    }
    if (Object.keys(cache).length > 200) {
        for (const k of Object.keys(cache)) {
            if (now - cache[k].first > windowMs) delete cache[k];
        }
    }
    return { allowed: cache[ip].count <= maxRequests, count: cache[ip].count };
}

module.exports = {
    safeEqual,
    escapeHtml,
    getCorsHeaders,
    verifyAdminToken,
    parseJwt,
    getLiveEnv,
    createErrorResponse,
    isStudentSubscriptionActive,
    fetchAllSupabaseRows,
    hashPassword,
    verifyPassword,
    parseExpirationDate,
    getClientIp,
    normalizeRoPhone,
    normalizeExamType,
    shuffleArray,
    getBucharestDateString,
    checkRateLimit
};
