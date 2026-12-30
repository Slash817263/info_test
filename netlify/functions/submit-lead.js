const utils = require('./_utils');

let rateLimitCache = {};
const RATE_LIMIT_MS = 60000;
const MAX_REQUESTS_PER_MIN = 10;

exports.handler = async function(event, context) {
    const headers = utils.getCorsHeaders(event);

    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers, body: '' };
    }

    const ip = utils.getClientIp(event);
    if (!utils.checkRateLimit(rateLimitCache, ip, RATE_LIMIT_MS, MAX_REQUESTS_PER_MIN).allowed) {
        return { statusCode: 429, headers, body: JSON.stringify({ error: 'Ai trimis prea multe cereri. Te rugăm să aștepți un minut.' }) };
    }

    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    const supabaseUrl = utils.getLiveEnv('SUPABASE_URL', process.env.SUPABASE_URL);
    const supabaseKey = utils.getLiveEnv('SUPABASE_SERVICE_KEY', process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY);

    if (!supabaseUrl || !supabaseKey) {
        return { statusCode: 500, headers, body: JSON.stringify({ error: 'Supabase credentials missing.' }) };
    }

    try {
        const body = JSON.parse(event.body || '{}');
        const {
            first_name,
            last_name,
            phone,
            time_taken_ms,
            blur_count,
            answers_json,
            question_ids,
            flagged_question_ids,
            gdpr_consent
        } = body;

        const flaggedIdSet = new Set(
            (Array.isArray(flagged_question_ids) ? flagged_question_ids : [])
                .map(id => Number(id))
                .filter(n => Number.isInteger(n) && n > 0)
        );

        // Validation
        const cleanFirst = (first_name || '').trim();
        const cleanLast = (last_name || '').trim();
        const fullName = `${cleanFirst} ${cleanLast}`.trim();
        let cleanPhone = (phone || '').trim().replace(/\s+/g, '').replace(/[-().]/g, '');

        if (!cleanFirst || !cleanLast) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Vă rugăm să introduceți atât numele, cât și prenumele.' })
            };
        }

        if (gdpr_consent !== true) {
            return {
                statusCode: 403,
                headers,
                body: JSON.stringify({ error: 'Acces interzis: Consimțământul pentru Politica de Confidențialitate este obligatoriu pentru susținerea și evaluarea testului.' })
            };
        }

        // Normalize phone number to 07...
        if (cleanPhone.startsWith('+40')) {
            cleanPhone = '0' + cleanPhone.substring(3);
        } else if (cleanPhone.startsWith('40') && cleanPhone.length === 11) {
            cleanPhone = '0' + cleanPhone.substring(2);
        } else if (cleanPhone.startsWith('7') && cleanPhone.length === 9) {
            cleanPhone = '0' + cleanPhone;
        }

        if (!cleanPhone || !/^07\d{8}$/.test(cleanPhone)) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Numărul de telefon trebuie să aibă exact 10 cifre și să înceapă cu 07 (ex: 07XXXXXXXX).' })
            };
        }

        if (!Array.isArray(answers_json) || !Array.isArray(question_ids) || question_ids.length === 0 || question_ids.length > 20 || answers_json.length !== question_ids.length) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Payload de răspunsuri invalid.' })
            };
        }

        const sanitizedIds = question_ids.map(id => String(id).trim());
        if (!sanitizedIds.every(id => /^\d+$/.test(id))) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Lista de întrebări conține ID-uri invalide.' })
            };
        }
        const uniqueIds = Array.from(new Set(sanitizedIds));
        if (uniqueIds.length !== sanitizedIds.length) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Lista de întrebări conține ID-uri duplicate.' })
            };
        }

        // Fetch strictly Initial questions from Supabase for server-side grading (prevents answer-key oracle abuse)
        const idsParam = uniqueIds.join(',');
        const qRes = await fetch(`${supabaseUrl}/rest/v1/questions?id=in.(${idsParam})&exam_type=ilike.*Initial*&select=id,text,code,options_json,correct_index,difficulty,category,subcategory,image_url,hint`, {
            headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
        });

        if (!qRes.ok) {
            throw new Error(`Failed to fetch questions for evaluation: ${await qRes.text()}`);
        }

        const questionsDb = await qRes.json();
        if (!Array.isArray(questionsDb) || questionsDb.length !== uniqueIds.length) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Setul de întrebări nu aparține testului inițial.' })
            };
        }
        // The public diagnostic must contain the full Initial set (min(20, pool)), otherwise a visitor
        // could submit a single known question and get an inflated score that later becomes an official result.
        let initialPool = 20;
        try {
            const countRes = await fetch(`${supabaseUrl}/rest/v1/questions?select=id&exam_type=ilike.*Initial*`, {
                method: 'HEAD',
                headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}`, 'Prefer': 'count=exact' }
            });
            const range = countRes.headers && countRes.headers.get ? countRes.headers.get('content-range') : '';
            const total = range && range.includes('/') ? parseInt(range.split('/')[1], 10) : NaN;
            if (!isNaN(total) && total > 0) initialPool = total;
        } catch (e) {
            console.warn('[submit-lead] Initial pool count fallback:', e);
        }
        if (uniqueIds.length !== Math.min(20, initialPool)) {
            return {
                statusCode: 400,
                headers,
                body: JSON.stringify({ error: 'Testul inițial trebuie trimis complet.' })
            };
        }

        const qMap = new Map();
        questionsDb.forEach(q => qMap.set(Number(q.id), q));

        let score = 0;
        let totalPoints = 100;
        const ptsPerQuestion = uniqueIds.length > 0 ? (100 / uniqueIds.length) : 0;
        const stats = {
            easy: { c: 0, t: 0 },
            medium: { c: 0, t: 0 },
            hard: { c: 0, t: 0 }
        };

        const categoryStatsJson = {};
        let flaggedCount = 0;

        const evaluatedDetails = question_ids.map((qid, idx) => {
            const q = qMap.get(Number(qid));
            if (!q) return null;

            let opts = q.options_json;
            if (typeof opts === 'string') {
                try { opts = JSON.parse(opts); } catch (e) { opts = []; }
            }

            const studentAns = answers_json[idx];
            const isCorrect = (studentAns !== null && studentAns !== undefined && studentAns !== '') && (Number(studentAns) === Number(q.correct_index));
            const diff = (q.difficulty || 'medium').toLowerCase();

            if (stats[diff]) stats[diff].t += 1;

            if (isCorrect) {
                score += ptsPerQuestion;
                if (stats[diff]) stats[diff].c += 1;
            }

            const catKey = q.category || 'Diverse';
            if (!categoryStatsJson[catKey]) categoryStatsJson[catKey] = { seen: 0, correct: 0 };
            categoryStatsJson[catKey].seen += 1;
            if (isCorrect) categoryStatsJson[catKey].correct += 1;

            const isFlagged = flaggedIdSet.has(Number(q.id));
            if (isFlagged) flaggedCount += 1;

            return {
                number: idx + 1,
                id: q.id,
                text: q.text,
                code: q.code,
                options: opts,
                studentAnswer: studentAns,
                correctAnswer: q.correct_index,
                isCorrect: isCorrect,
                difficulty: diff,
                category: q.category,
                subcategory: q.subcategory,
                image_url: q.image_url,
                hint: q.hint,
                flagged: isFlagged
            };
        }).filter(Boolean);

        if (flaggedCount > 0) {
            categoryStatsJson._meta = { flagged_count: flaggedCount };
        }

        score = Math.min(100, Math.max(0, Math.round(score)));
        const timeNum = Number(time_taken_ms) || 0;
        const blurNum = Number(blur_count) || 0;

        // Save into results table as a lead_diagnostic record
        const leadInsertBody = {
            student_name: fullName,
            student_username: cleanPhone,
            test_type: 'lead_diagnostic',
            score: score,
            total_points: totalPoints,
            time_taken_ms: timeNum,
            blur_count: blurNum,
            answers_json: answers_json,
            details_json: evaluatedDetails,
            category_stats_json: categoryStatsJson
        };
        let insertRes = await fetch(`${supabaseUrl}/rest/v1/results`, {
            method: 'POST',
            headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=representation'
            },
            body: JSON.stringify(leadInsertBody)
        });

        if (!insertRes.ok) {
            const firstErr = await insertRes.text();
            if (/category_stats_json|column/i.test(firstErr)) {
                const { category_stats_json, ...legacyLeadBody } = leadInsertBody;
                insertRes = await fetch(`${supabaseUrl}/rest/v1/results`, {
                    method: 'POST',
                    headers: {
                        'apikey': supabaseKey,
                        'Authorization': `Bearer ${supabaseKey}`,
                        'Content-Type': 'application/json',
                        'Prefer': 'return=representation'
                    },
                    body: JSON.stringify(legacyLeadBody)
                });
            } else {
                throw new Error(`Failed to save lead: ${firstErr}`);
            }
        }

        if (!insertRes.ok) {
            const errText = await insertRes.text();
            throw new Error(`Failed to save lead: ${errText}`);
        }

        const savedData = await insertRes.json();
        const leadRecord = savedData && savedData[0];

        // Trigger automatic email report delivery
        try {
            const emailHandler = require('./send-report-email.js').handler;
            const emailResponse = await emailHandler({
                httpMethod: 'POST',
                headers: { 
                    origin: headers['Access-Control-Allow-Origin'],
                    'x-internal-secret': utils.getLiveEnv('INTERNAL_API_SECRET', process.env.INTERNAL_API_SECRET || '')
                },
                body: JSON.stringify({
                    student_name: fullName,
                    phone: cleanPhone,
                    score: score,
                    total_points: totalPoints,
                    time_taken_ms: timeNum,
                    blur_count: blurNum,
                    details: evaluatedDetails,
                    stats: stats
                })
            }, {});
            
            if (emailResponse && emailResponse.statusCode === 200) {
                const resBody = JSON.parse(emailResponse.body || '{}');
                if (resBody.success) {
                    console.log(`[submit-lead] Email report dispatched successfully for ${fullName}`);
                } else {
                    console.warn(`[submit-lead] Email simulated or failed:`, resBody.warning || resBody.message, resBody.details || '');
                }
            } else {
                console.error(`[submit-lead] Email handler failed with status:`, emailResponse?.statusCode, emailResponse?.body);
            }
        } catch (e) {
            console.error('[submit-lead] Error invoking send-report-email:', e);
        }

        return {
            statusCode: 200,
            headers,
            body: JSON.stringify({
                success: true,
                message: 'Rezultatul a fost salvat cu succes!',
                lead_id: leadRecord ? leadRecord.id : null,
                student_name: fullName,
                phone: cleanPhone,
                score: score,
                totalPoints: totalPoints,
                stats: stats,
                evaluatedDetails: evaluatedDetails
            })
        };

    } catch (err) {
        console.error('submit-lead error:', err);
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'Eroare internă la salvarea lead-ului.' })
        };
    }
};
