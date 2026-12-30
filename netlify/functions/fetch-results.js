const utils = require('./_utils');
const { isMissingRelationOrColumnError } = require('./_studentHistory');

exports.handler = async function(event, context) {
    const headers = utils.getCorsHeaders(event);

    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers, body: '' };
    }

    if (event.httpMethod !== 'GET') {
        return utils.createErrorResponse(405, 'Method Not Allowed', headers);
    }

    const isAdmin = utils.verifyAdminToken(event);
    const params = event.queryStringParameters || {};
    const requestedUsername = params.username ? params.username.trim() : '';
    let authenticatedUsername = null;

    if (!isAdmin) {
        const decoded = utils.parseJwt(event);
        if (!decoded || !decoded.username) {
            return utils.createErrorResponse(401, 'Autentificare necesară.', headers);
        }
        authenticatedUsername = decoded.username.trim();

        if (requestedUsername && requestedUsername.toLowerCase() !== authenticatedUsername.toLowerCase()) {
            return utils.createErrorResponse(403, 'Forbidden: Nu ai permisiunea de a accesa rezultatele altui elev.', headers);
        }
    }

    const supabaseUrl = utils.getLiveEnv('SUPABASE_URL', process.env.SUPABASE_URL);
    const supabaseKey = utils.getLiveEnv('SUPABASE_SERVICE_KEY', process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY);

    if (!supabaseUrl || !supabaseKey) {
        return utils.createErrorResponse(500, 'Supabase environment variables are missing.', headers);
    }

    try {
        // Enforce student ownership: an authenticated non-admin can only ever view their own data
        const targetUsername = isAdmin ? requestedUsername : authenticatedUsername;

        if (params.id) {
            let singleUrl = `${supabaseUrl}/rest/v1/results?id=eq.${encodeURIComponent(params.id)}&select=*&limit=1`;
            if (!isAdmin && targetUsername) {
                const safeUser = targetUsername.toLowerCase().replace(/[%_]/g, '\\$&');
                singleUrl += `&or=(student_username.ilike.${encodeURIComponent(safeUser)},student_name.ilike.${encodeURIComponent(safeUser)})`;
            }

            const response = await fetch(singleUrl, {
                headers: {
                    'apikey': supabaseKey,
                    'Authorization': `Bearer ${supabaseKey}`
                }
            });
            if (!response.ok) {
                const errorText = await response.text();
                throw new Error(`Supabase query failed: ${response.status} - ${errorText}`);
            }
            const data = await response.json();
            if (!data || data.length === 0) {
                return utils.createErrorResponse(404, 'Rezultatul nu a fost găsit.', headers);
            }
            const rawSingle = data[0];
            let singleDetails = rawSingle.details_json;
            if (typeof singleDetails === 'string') {
                try { singleDetails = JSON.parse(singleDetails); } catch (e) { singleDetails = []; }
            }
            const singleFlaggedCount = Array.isArray(singleDetails)
                ? singleDetails.filter(d => d && (d.flagged === true || d.isFlagged === true)).length
                : ((rawSingle.category_stats_json && rawSingle.category_stats_json._meta && Number.isFinite(Number(rawSingle.category_stats_json._meta.flagged_count)))
                    ? Number(rawSingle.category_stats_json._meta.flagged_count)
                    : 0);
            const singleRes = {
                ...rawSingle,
                flagged_count: singleFlaggedCount,
                is_discussed: rawSingle.is_discussed === true || rawSingle.student_email === 'discussed' || rawSingle.student_email === 'discutat'
            };
            return {
                statusCode: 200,
                headers,
                body: JSON.stringify(singleRes)
            };
        }

        // List query: only admin can query without targetUsername (all results)
        if (!isAdmin && !targetUsername) {
            return utils.createErrorResponse(401, 'Unauthorized: Trebuie să fii admin.', headers);
        }

        const isSummary = params.summary === 'true' || (!targetUsername && params.full !== 'true');
        const buildSelectUrl = (mode) => {
            // mode: 'light' (no details_json — uses precomputed category_stats_json), 'legacy_discussed', 'legacy_basic'
            let cols = '*';
            if (isSummary) {
                if (mode === 'light') {
                    cols = 'id,student_name,student_username,score,total_points,time_taken_ms,blur_count,test_type,created_at,student_email,is_discussed,category_stats_json,assigned_test_id';
                } else if (mode === 'legacy_discussed') {
                    cols = 'id,student_name,student_username,score,total_points,time_taken_ms,blur_count,test_type,created_at,student_email,is_discussed,details_json';
                } else {
                    cols = 'id,student_name,student_username,score,total_points,time_taken_ms,blur_count,test_type,created_at,student_email,details_json';
                }
            }
            let qUrl = `${supabaseUrl}/rest/v1/results?test_type=not.in.(category_coverage,lead_diagnostic)&test_type=not.like.progress_*&select=${encodeURIComponent(cols)}&order=created_at.desc`;
            if (targetUsername) {
                const safeUser = targetUsername.toLowerCase().replace(/[%_]/g, '\\$&');
                qUrl += `&or=(student_username.ilike.${encodeURIComponent(safeUser)},student_name.ilike.${encodeURIComponent(safeUser)})`;
            }
            return qUrl;
        };

        let data;
        try {
            data = await utils.fetchAllSupabaseRows(buildSelectUrl('light'), supabaseKey);
        } catch (err) {
            const msg = String(err && err.message ? err.message : err);
            const statusMatch = msg.match(/Supabase fetch failed:\s*(\d+)/);
            const errStatus = statusMatch ? Number(statusMatch[1]) : 400;
            if (isSummary && (isMissingRelationOrColumnError(errStatus, msg) || /category_stats_json|assigned_test_id|is_discussed/i.test(msg))) {
                try {
                    data = await utils.fetchAllSupabaseRows(buildSelectUrl('legacy_discussed'), supabaseKey);
                } catch (err2) {
                    const msg2 = String(err2 && err2.message ? err2.message : err2);
                    const statusMatch2 = msg2.match(/Supabase fetch failed:\s*(\d+)/);
                    const errStatus2 = statusMatch2 ? Number(statusMatch2[1]) : 400;
                    if (isMissingRelationOrColumnError(errStatus2, msg2) || /is_discussed/i.test(msg2)) {
                        data = await utils.fetchAllSupabaseRows(buildSelectUrl('legacy_basic'), supabaseKey);
                    } else {
                        throw err2;
                    }
                }
            } else {
                throw err;
            }
        }
        let filteredData = data.filter(d => !d.test_type || (!d.test_type.startsWith('progress_') && d.test_type !== 'category_coverage' && d.test_type !== 'lead_diagnostic'));

        if (isSummary) {
            filteredData = filteredData.map(r => {
                let catStats = null;
                let flaggedCount = 0;
                if (r.category_stats_json && typeof r.category_stats_json === 'object' && !Array.isArray(r.category_stats_json)) {
                    const { _meta, ...pureCatStats } = r.category_stats_json;
                    catStats = pureCatStats;
                    if (_meta && Number.isFinite(Number(_meta.flagged_count))) {
                        flaggedCount = Number(_meta.flagged_count);
                    }
                } else {
                    catStats = {};
                    let details = r.details_json;
                    if (typeof details === 'string') {
                        try { details = JSON.parse(details); } catch (e) { details = []; }
                    }
                    if (Array.isArray(details)) {
                        details.forEach(d => {
                            if (d && (d.flagged === true || d.isFlagged === true)) {
                                flaggedCount++;
                            }
                            if (d && d.category) {
                                if (!catStats[d.category]) catStats[d.category] = { seen: 0, correct: 0 };
                                catStats[d.category].seen++;
                                if (d.isCorrect === true || d.is_correct === true || d.correct === true || (d.studentAnswer !== null && d.studentAnswer !== undefined && d.correctAnswer !== undefined && d.studentAnswer === d.correctAnswer)) {
                                    catStats[d.category].correct++;
                                }
                            }
                        });
                    }
                }
                const { details_json, category_stats_json, ...rest } = r;
                return {
                    ...rest,
                    flagged_count: flaggedCount,
                    is_discussed: r.is_discussed === true || r.student_email === 'discussed' || r.student_email === 'discutat',
                    category_stats: catStats
                };
            });
        } else {
            filteredData = filteredData.map(r => {
                let details = r.details_json;
                if (typeof details === 'string') {
                    try { details = JSON.parse(details); } catch (e) { details = []; }
                }
                const flaggedCount = Array.isArray(details)
                    ? details.filter(d => d && (d.flagged === true || d.isFlagged === true)).length
                    : ((r.category_stats_json && r.category_stats_json._meta && Number.isFinite(Number(r.category_stats_json._meta.flagged_count)))
                        ? Number(r.category_stats_json._meta.flagged_count)
                        : 0);
                return {
                    ...r,
                    flagged_count: flaggedCount,
                    is_discussed: r.is_discussed === true || r.student_email === 'discussed' || r.student_email === 'discutat'
                };
            });
        }

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify(filteredData)
        };
    } catch (error) {
        console.error('Error fetching results:', error);
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'Internal Server Error' })
        };
    }
};
