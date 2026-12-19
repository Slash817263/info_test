const utils = require('./_utils');
const { fetchAssignedProgress } = require('./_studentHistory');

exports.handler = async function(event, context) {
    const headers = utils.getCorsHeaders(event);

    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers, body: '' };
    }

    if (event.httpMethod !== 'GET') {
        return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    const supabaseUrl = utils.getLiveEnv('SUPABASE_URL', process.env.SUPABASE_URL);
    const supabaseKey = utils.getLiveEnv('SUPABASE_SERVICE_KEY', process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY);

    if (!supabaseUrl || !supabaseKey) {
        return { statusCode: 500, headers, body: JSON.stringify({ error: 'Supabase env missing' }) };
    }

    const params = event.queryStringParameters || {};
    const student_username = params.student_username;
    const assigned_test_id = params.assigned_test_id;

    if (!student_username || !assigned_test_id) {
        return { statusCode: 400, headers, body: JSON.stringify({ error: 'Missing parameters' }) };
    }

    // Verify JWT
    const authHeader = (event.headers && (event.headers.authorization || event.headers.Authorization)) || '';
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Token lipsa' }) };
    }
    const jwtSecret = utils.getLiveEnv('JWT_SECRET', process.env.JWT_SECRET);
    if (!jwtSecret) {
        return { statusCode: 500, headers, body: JSON.stringify({ error: 'Eroare server: JWT_SECRET lipsă.' }) };
    }
    const decoded = utils.parseJwt(event);
    if (!decoded) {
        return { statusCode: 401, headers, body: JSON.stringify({ error: 'Token invalid sau expirat' }) };
    }
    if ((decoded.username || '').toLowerCase() !== (student_username || '').toLowerCase()) {
        return { statusCode: 403, headers, body: JSON.stringify({ error: 'Forbidden: Username mismatch' }) };
    }

    try {
        const rows = await fetchAssignedProgress(supabaseUrl, supabaseKey, {
            studentUsername: student_username,
            assignedTestId: assigned_test_id
        });

        if (rows.length > 0) {
            const p = rows[0];
            return {
                statusCode: 200,
                headers,
                body: JSON.stringify({
                    has_progress: true,
                    answers_json: p.answers_json,
                    current_index: p.current_index,
                    time_taken_ms: p.time_taken_ms,
                    questions_order: p.questions_order || null
                })
            };
        }

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({ has_progress: false })
        };
    } catch (error) {
        console.error('Error fetching progress:', error);
        return { statusCode: 500, headers, body: JSON.stringify({ error: 'Internal Server Error' }) };
    }
};
