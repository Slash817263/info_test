const utils = require('./_utils');
const { CANONICAL_TAXONOMY } = require('./_taxonomy');
const { invalidateQuestionsCache } = require('./_questionsCache');

exports.handler = async function(event, context) {
    const headers = utils.getCorsHeaders(event);

    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers, body: '' };
    }

    if (!utils.verifyAdminToken(event)) {
        return utils.createErrorResponse(401, 'Unauthorized: Invalid Admin Token', headers);
    }

    const supabaseUrl = utils.getLiveEnv('SUPABASE_URL', process.env.SUPABASE_URL);
    const supabaseKey = utils.getLiveEnv('SUPABASE_SERVICE_KEY', process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY);

    if (!supabaseUrl || !supabaseKey) {
        return utils.createErrorResponse(500, 'Supabase environment variables are missing.', headers);
    }

    try {
        const method = event.httpMethod;
        const params = event.queryStringParameters || {};
        const qId = params.id ? String(params.id).trim() : null;

        const { normalizeExamType } = utils;

        function validateWaitingQuestion(q, { requireTaxonomy = true } = {}) {
            let opts = q.options_json !== undefined ? q.options_json : q.options;
            if (typeof opts === 'string') {
                try { opts = JSON.parse(opts); } catch (e) { return { error: 'options_json invalid JSON' }; }
            }
            if (!Array.isArray(opts) || opts.length < 2 || opts.some(o => typeof o !== 'string')) {
                return { error: 'Întrebarea trebuie să conțină cel puțin 2 variante valide de tip text.' };
            }
            const cIdx = Number(q.correct_index);
            if (!Number.isInteger(cIdx) || cIdx < 0 || cIdx >= opts.length) {
                return { error: `correct_index (${q.correct_index}) este invalid sau în afara opțiunilor.` };
            }
            if (requireTaxonomy || q.category !== undefined || q.subcategory !== undefined) {
                if (!q.category || !Object.prototype.hasOwnProperty.call(CANONICAL_TAXONOMY, q.category)) {
                    return { error: `Categoria '${q.category || ''}' este invalidă.` };
                }
                if (!q.subcategory || !CANONICAL_TAXONOMY[q.category].includes(q.subcategory)) {
                    return { error: `Subcategoria '${q.subcategory || ''}' este invalidă pentru categoria '${q.category}'.` };
                }
            }
            return { opts, correct_index: cIdx };
        }

        if (qId !== null && !/^\d+$/.test(qId)) {
            return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid question ID.' }) };
        }

        // APPROVE SINGLE OR ALL
        if (method === 'POST') {
            const body = JSON.parse(event.body || '{}');
            const action = body.action || 'approve';

            if (action === 'approve_all') {
                // Fetch ALL waiting questions with full pagination (avoids PostgREST 1,000-row cap)
                const questionsToApprove = await utils.fetchAllSupabaseRows(
                    `${supabaseUrl}/rest/v1/waiting_questions?select=*&order=id.asc`,
                    supabaseKey
                );

                if (!questionsToApprove || questionsToApprove.length === 0) {
                    return { statusCode: 200, headers, body: JSON.stringify({ message: 'No questions to approve.' }) };
                }

                // Validate every row before inserting any
                const insertPayload = [];
                const approvedWaitingIds = [];
                for (const q of questionsToApprove) {
                    const validation = validateWaitingQuestion(q, { requireTaxonomy: true });
                    if (validation.error) {
                        return {
                            statusCode: 400,
                            headers,
                            body: JSON.stringify({ error: `Întrebarea în așteptare #${q.id} este invalidă: ${validation.error}` })
                        };
                    }
                    if (q.id !== undefined && q.id !== null && /^\d+$/.test(String(q.id))) {
                        approvedWaitingIds.push(String(q.id));
                    }
                    insertPayload.push({
                        difficulty: q.difficulty,
                        type: q.type,
                        category: q.category,
                        subcategory: q.subcategory,
                        exam_type: normalizeExamType(q.exam_type),
                        text: q.text,
                        image_url: q.image_url || null,
                        code: q.code || null,
                        hint: q.hint || q.explanation || null,
                        options_json: validation.opts,
                        correct_index: validation.correct_index
                    });
                }

                const insRes = await fetch(`${supabaseUrl}/rest/v1/questions`, {
                    method: 'POST',
                    headers: {
                        'apikey': supabaseKey,
                        'Authorization': `Bearer ${supabaseKey}`,
                        'Content-Type': 'application/json',
                        'Prefer': 'return=representation'
                    },
                    body: JSON.stringify(insertPayload)
                });

                if (!insRes.ok) {
                    const errText = await insRes.text();
                    throw new Error(`Failed to insert questions into Supabase: ${errText}`);
                }

                // Delete ONLY the exact waiting question IDs that were just approved (in chunks of 100)
                // so concurrently inserted rows are never wiped.
                for (let i = 0; i < approvedWaitingIds.length; i += 100) {
                    const chunk = approvedWaitingIds.slice(i, i + 100);
                    await fetch(`${supabaseUrl}/rest/v1/waiting_questions?id=in.(${chunk.join(',')})`, {
                        method: 'DELETE',
                        headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
                    }).catch(e => console.error('Warning: Failed to clear approved waiting_questions chunk:', e));
                }

                invalidateQuestionsCache(supabaseUrl);

                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({ success: true, count: questionsToApprove.length })
                };
            }

            // APPROVE SINGLE
            if (action === 'approve') {
                const questionData = body.question;
                if (!questionData) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Missing question data.' }) };
                }

                const validation = validateWaitingQuestion(questionData, { requireTaxonomy: true });
                if (validation.error) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: validation.error }) };
                }

                // Insert into Supabase questions table
                const insRes = await fetch(`${supabaseUrl}/rest/v1/questions`, {
                    method: 'POST',
                    headers: {
                        'apikey': supabaseKey,
                        'Authorization': `Bearer ${supabaseKey}`,
                        'Content-Type': 'application/json',
                        'Prefer': 'return=representation'
                    },
                    body: JSON.stringify({
                        difficulty: questionData.difficulty,
                        type: questionData.type,
                        category: questionData.category,
                        subcategory: questionData.subcategory,
                        exam_type: normalizeExamType(questionData.exam_type),
                        text: questionData.text,
                        image_url: questionData.image_url || null,
                        code: questionData.code || null,
                        hint: questionData.hint || questionData.explanation || null,
                        options_json: validation.opts,
                        correct_index: validation.correct_index
                    })
                });

                if (!insRes.ok) {
                    const errText = await insRes.text();
                    throw new Error(`Failed to insert question into Supabase: ${errText}`);
                }

                const approvedData = await insRes.json();

                // Remove from waiting table
                const targetId = qId || (questionData.id !== undefined && questionData.id !== null ? String(questionData.id).trim() : null);
                if (targetId && /^\d+$/.test(targetId)) {
                    await fetch(`${supabaseUrl}/rest/v1/waiting_questions?id=eq.${targetId}`, {
                        method: 'DELETE',
                        headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
                    }).catch(e => console.error('Warning: Failed to remove question from waiting table:', e));
                }

                invalidateQuestionsCache(supabaseUrl);

                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({ success: true, approvedQuestion: approvedData[0] })
                };
            }
        }

        // REJECT (DELETE)
        if (method === 'DELETE') {
            if (!qId) {
                return { statusCode: 400, headers, body: JSON.stringify({ error: 'Missing question ID.' }) };
            }

            const delRes = await fetch(`${supabaseUrl}/rest/v1/waiting_questions?id=eq.${qId}`, {
                method: 'DELETE',
                headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
            });

            if (!delRes.ok) {
                 return { statusCode: 500, headers, body: JSON.stringify({ error: 'Failed to delete from DB.' }) };
            }

            return {
                statusCode: 200,
                headers,
                body: JSON.stringify({ success: true, message: 'Question rejected.' })
            };
        }

        // UPDATE WAITING QUESTION (PUT)
        if (method === 'PUT') {
            if (!qId) {
                return { statusCode: 400, headers, body: JSON.stringify({ error: 'Missing question ID.' }) };
            }
            const body = JSON.parse(event.body || '{}');

            const allowedFields = ['exam_type', 'difficulty', 'type', 'category', 'subcategory', 'text', 'image_url', 'code', 'options_json', 'correct_index', 'hint'];
            const safeBody = {};
            for (const key of allowedFields) {
                if (body[key] !== undefined) {
                    safeBody[key] = body[key];
                }
            }

            if (safeBody.hint === undefined && body.explanation !== undefined) {
                safeBody.hint = body.explanation;
            }

            if (safeBody.options_json && typeof safeBody.options_json === 'string') {
                try { safeBody.options_json = JSON.parse(safeBody.options_json); } catch(e) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: 'options_json invalid JSON.' }) };
                }
            }
            if (safeBody.correct_index !== undefined) {
                const cIdx = Number(safeBody.correct_index);
                if (!Number.isInteger(cIdx) || cIdx < 0) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: 'correct_index invalid.' }) };
                }
                if (Array.isArray(safeBody.options_json) && cIdx >= safeBody.options_json.length) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: 'correct_index în afara opțiunilor.' }) };
                }
                safeBody.correct_index = cIdx;
            }
            if (safeBody.category !== undefined || safeBody.subcategory !== undefined) {
                if (safeBody.category !== undefined && !Object.prototype.hasOwnProperty.call(CANONICAL_TAXONOMY, safeBody.category)) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: `Categoria '${safeBody.category}' este invalidă.` }) };
                }
                if (safeBody.category !== undefined && safeBody.subcategory !== undefined && !CANONICAL_TAXONOMY[safeBody.category].includes(safeBody.subcategory)) {
                    return { statusCode: 400, headers, body: JSON.stringify({ error: `Subcategoria '${safeBody.subcategory}' este invalidă pentru categoria '${safeBody.category}'.` }) };
                }
            }
            if (safeBody.exam_type !== undefined) {
                safeBody.exam_type = normalizeExamType(safeBody.exam_type);
            }

            if (Object.keys(safeBody).length === 0) {
                return { statusCode: 400, headers, body: JSON.stringify({ error: 'No valid fields provided for update.' }) };
            }

            const updRes = await fetch(`${supabaseUrl}/rest/v1/waiting_questions?id=eq.${qId}`, {
                method: 'PATCH',
                headers: { 
                    'apikey': supabaseKey, 
                    'Authorization': `Bearer ${supabaseKey}`, 
                    'Content-Type': 'application/json' 
                },
                body: JSON.stringify(safeBody)
            });

            if (!updRes.ok) {
                return { statusCode: 500, headers, body: JSON.stringify({ error: 'Failed to update in DB.' }) };
            }

            return {
                statusCode: 200,
                headers,
                body: JSON.stringify({ success: true, question: body })
            };
        }

        return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method not allowed' }) };

    } catch (error) {
        console.error('Error in manage-waiting-questions:', error);
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'Internal Server Error' })
        };
    }
};
