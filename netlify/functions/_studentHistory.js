const utils = require('./_utils');

function isMissingRelationOrColumnError(status, errText = '') {
    if (status !== 404 && status !== 400) return false;
    return /PGRST205|PGRST204|42P01|42703|does not exist|Could not find the (table|column)/i.test(String(errText || ''));
}

function parseJsonSafe(val, fallback) {
    if (val === null || val === undefined) return fallback;
    if (typeof val === 'string') {
        try {
            return JSON.parse(val);
        } catch (e) {
            return fallback;
        }
    }
    return val;
}

function normalizeWrongEntries(raw) {
    const parsed = parseJsonSafe(raw, []);
    const result = [];
    if (Array.isArray(parsed)) {
        for (const item of parsed) {
            if (!item || typeof item !== 'object') continue;
            const rawId = item.id !== undefined ? item.id : item.question_id;
            const qId = Number(rawId);
            if (!isNaN(qId) && qId > 0) {
                const stAns = item.studentAnswer !== undefined ? item.studentAnswer : item.selected_index;
                result.push({
                    id: qId,
                    studentAnswer: stAns !== undefined ? stAns : null,
                    updated_at: item.updated_at || null
                });
            }
        }
    } else if (parsed && typeof parsed === 'object') {
        for (const [key, val] of Object.entries(parsed)) {
            const qId = Number(key);
            if (!isNaN(qId) && qId > 0) {
                const stAns = (typeof val === 'object' && val !== null) ? val.studentAnswer : val;
                result.push({
                    id: qId,
                    studentAnswer: stAns !== undefined ? stAns : null,
                    updated_at: (typeof val === 'object' && val !== null && val.updated_at) ? val.updated_at : null
                });
            }
        }
    }
    return result;
}

function parseWrongAnswersList(raw) {
    const parsed = parseJsonSafe(raw, []);
    if (Array.isArray(parsed)) return parsed;
    return normalizeWrongEntries(parsed);
}

function buildIlikeUserFilter(username) {
    const safeUser = String(username || '').trim().toLowerCase().replace(/[%_]/g, '\\$&');
    return encodeURIComponent(safeUser);
}

async function fetchLegacyCoverageRow(supabaseUrl, supabaseKey, studentUsername) {
    const encodedUser = buildIlikeUserFilter(studentUsername);
    const covRes = await fetch(
        `${supabaseUrl}/rest/v1/results?or=(student_username.ilike.${encodedUser},student_name.ilike.${encodedUser})&test_type=eq.category_coverage&select=id,student_username,details_json,answers_json,total_points,created_at&limit=1`,
        { headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` } }
    );
    if (!covRes.ok) return null;
    const covData = await covRes.json().catch(() => []);
    return (Array.isArray(covData) && covData.length > 0) ? covData[0] : null;
}

async function fetchStudentPracticeProgress(supabaseUrl, supabaseKey, studentUsername) {
    if (!studentUsername) {
        return { source: 'none', tableAvailable: true, row: null, legacyRowId: null };
    }
    const encodedUser = buildIlikeUserFilter(studentUsername);
    let tableAvailable = true;

    try {
        const res = await fetch(
            `${supabaseUrl}/rest/v1/student_practice_progress?student_username=ilike.${encodedUser}&select=*&limit=1`,
            { headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` } }
        );
        if (res.ok) {
            const data = await res.json().catch(() => []);
            if (Array.isArray(data) && data.length > 0) {
                const r = data[0];
                const mastered = parseJsonSafe(r.mastered_ids, []);
                return {
                    source: 'normalized',
                    tableAvailable: true,
                    legacyRowId: null,
                    row: {
                        id: r.id,
                        student_username: r.student_username,
                        mastered_ids: Array.isArray(mastered) ? mastered : [],
                        wrong_answers: normalizeWrongEntries(r.wrong_answers),
                        raw_wrong_answers: parseWrongAnswersList(r.wrong_answers),
                        total_points: r.total_points || 0,
                        updated_at: r.updated_at || null
                    }
                };
            }
        } else {
            const errText = await res.text().catch(() => '');
            if (isMissingRelationOrColumnError(res.status, errText)) {
                tableAvailable = false;
            }
        }
    } catch (e) {
        // Fall through to legacy lookup
    }

    const legacy = await fetchLegacyCoverageRow(supabaseUrl, supabaseKey, studentUsername);
    if (legacy) {
        const mastered = parseJsonSafe(legacy.details_json, []);
        return {
            source: 'legacy',
            tableAvailable,
            legacyRowId: legacy.id,
            row: {
                id: legacy.id,
                student_username: legacy.student_username,
                mastered_ids: Array.isArray(mastered) ? mastered : [],
                wrong_answers: normalizeWrongEntries(legacy.answers_json),
                raw_wrong_answers: parseWrongAnswersList(legacy.answers_json),
                total_points: legacy.total_points || 0,
                updated_at: legacy.created_at || null
            }
        };
    }

    return { source: 'none', tableAvailable, row: null, legacyRowId: null };
}

async function saveStudentPracticeProgress(supabaseUrl, supabaseKey, {
    studentUsername,
    masteredIds,
    wrongAnswers,
    totalPoints,
    legacyRowId
}) {
    const cleanMastered = Array.isArray(masteredIds) ? masteredIds : [];
    const cleanWrongs = Array.isArray(wrongAnswers) ? wrongAnswers : [];

    const normUser = String(studentUsername || '').trim().toLowerCase();
    const normRes = await fetch(
        `${supabaseUrl}/rest/v1/student_practice_progress?on_conflict=student_username`,
        {
            method: 'POST',
            headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Content-Type': 'application/json',
                'Prefer': 'resolution=merge-duplicates,return=representation'
            },
            body: JSON.stringify({
                student_username: normUser,
                mastered_ids: cleanMastered,
                wrong_answers: cleanWrongs,
                total_points: totalPoints || 0,
                updated_at: new Date().toISOString()
            })
        }
    );

    if (normRes.ok) {
        return { source: 'normalized', ok: true };
    }

    const normErr = await normRes.text().catch(() => '');
    if (!isMissingRelationOrColumnError(normRes.status, normErr)) {
        throw new Error(`student_practice_progress upsert failed: ${normRes.status} - ${normErr}`);
    }

    // Legacy fallback in results (category_coverage)
    let resolvedLegacyId = legacyRowId;
    if (!resolvedLegacyId) {
        const legacy = await fetchLegacyCoverageRow(supabaseUrl, supabaseKey, studentUsername);
        if (legacy) resolvedLegacyId = legacy.id;
    }

    if (resolvedLegacyId) {
        const patchRes = await fetch(`${supabaseUrl}/rest/v1/results?id=eq.${resolvedLegacyId}`, {
            method: 'PATCH',
            headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Content-Type': 'application/json',
                'Prefer': 'return=representation'
            },
            body: JSON.stringify({
                score: cleanMastered.length,
                details_json: cleanMastered,
                answers_json: cleanWrongs
            })
        });
        if (!patchRes.ok) {
            throw new Error(`Legacy coverage PATCH failed: ${patchRes.status} - ${await patchRes.text().catch(() => '')}`);
        }
        return { source: 'legacy', ok: true };
    }

    const postRes = await fetch(`${supabaseUrl}/rest/v1/results`, {
        method: 'POST',
        headers: {
            'apikey': supabaseKey,
            'Authorization': `Bearer ${supabaseKey}`,
            'Content-Type': 'application/json',
            'Prefer': 'return=representation'
        },
        body: JSON.stringify({
            student_username: studentUsername,
            student_name: studentUsername,
            test_type: 'category_coverage',
            score: cleanMastered.length,
            total_points: totalPoints || 0,
            time_taken_ms: 0,
            blur_count: 0,
            answers_json: cleanWrongs,
            details_json: cleanMastered
        })
    });
    if (!postRes.ok) {
        throw new Error(`Legacy coverage POST failed: ${postRes.status} - ${await postRes.text().catch(() => '')}`);
    }
    return { source: 'legacy', ok: true };
}

async function fetchAssignedProgress(supabaseUrl, supabaseKey, { studentUsername, assignedTestId } = {}) {
    const byKey = new Map();
    const encodedUser = studentUsername ? buildIlikeUserFilter(studentUsername) : null;

    let normUrl = `${supabaseUrl}/rest/v1/assigned_test_progress?select=*`;
    if (encodedUser) normUrl += `&student_username=ilike.${encodedUser}`;
    if (assignedTestId) normUrl += `&assigned_test_id=eq.${encodeURIComponent(assignedTestId)}&limit=1`;

    let normFound = false;
    try {
        const normRes = await fetch(normUrl, {
            headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
        });
        if (normRes.ok) {
            const rows = await normRes.json().catch(() => []);
            if (Array.isArray(rows)) {
                for (const r of rows) {
                    const order = parseJsonSafe(r.questions_order, []);
                    const item = {
                        source: 'normalized',
                        assigned_test_id: String(r.assigned_test_id),
                        student_username: r.student_username,
                        answers_json: parseJsonSafe(r.answers_json, []),
                        current_index: r.current_index || 0,
                        time_taken_ms: r.time_taken_ms || 0,
                        questions_order: (Array.isArray(order) && order.length > 0) ? order : null,
                        updated_at: r.updated_at || null
                    };
                    byKey.set(`${String(r.student_username || '').toLowerCase()}::${item.assigned_test_id}`, item);
                    normFound = true;
                }
            }
        } else {
            const errText = await normRes.text().catch(() => '');
            if (!isMissingRelationOrColumnError(normRes.status, errText)) {
                console.error('fetchAssignedProgress normalized query failed:', normRes.status, errText);
            }
        }
    } catch (e) {
        console.error('fetchAssignedProgress normalized error:', e);
    }

    // For single lookup, skip legacy query if normalized already found the row
    if (assignedTestId && normFound) {
        return Array.from(byKey.values());
    }

    let legUrl = assignedTestId
        ? `${supabaseUrl}/rest/v1/results?test_type=eq.progress_${encodeURIComponent(assignedTestId)}&select=student_username,test_type,answers_json,score,time_taken_ms,created_at,details_json&limit=1`
        : `${supabaseUrl}/rest/v1/results?test_type=like.progress_*&select=student_username,test_type,answers_json,score,time_taken_ms,created_at,details_json`;

    if (encodedUser) {
        legUrl = assignedTestId
            ? `${supabaseUrl}/rest/v1/results?student_username=ilike.${encodedUser}&test_type=eq.progress_${encodeURIComponent(assignedTestId)}&select=student_username,test_type,answers_json,score,time_taken_ms,created_at,details_json&limit=1`
            : `${supabaseUrl}/rest/v1/results?student_username=ilike.${encodedUser}&test_type=like.progress_*&select=student_username,test_type,answers_json,score,time_taken_ms,created_at,details_json`;
    }

    try {
        const legRes = await fetch(legUrl, {
            headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
        });
        if (legRes.ok) {
            const legRows = await legRes.json().catch(() => []);
            if (Array.isArray(legRows)) {
                for (const r of legRows) {
                    const testIdFromType = (r.test_type && r.test_type.startsWith('progress_'))
                        ? r.test_type.slice('progress_'.length)
                        : String(assignedTestId || '');
                    const key = `${String(r.student_username || '').toLowerCase()}::${testIdFromType}`;
                    if (byKey.has(key)) continue;
                    const order = parseJsonSafe(r.details_json, []);
                    byKey.set(key, {
                        source: 'legacy',
                        assigned_test_id: testIdFromType,
                        student_username: r.student_username,
                        answers_json: parseJsonSafe(r.answers_json, []),
                        current_index: r.score || 0,
                        time_taken_ms: r.time_taken_ms || 0,
                        questions_order: (Array.isArray(order) && order.length > 0) ? order : null,
                        updated_at: r.created_at || null
                    });
                }
            }
        }
    } catch (e) {
        console.error('fetchAssignedProgress legacy error:', e);
    }

    return Array.from(byKey.values());
}

async function upsertAssignedProgress(supabaseUrl, supabaseKey, {
    studentUsername,
    assignedTestId,
    answersJson,
    currentIndex,
    timeTakenMs,
    questionsOrder
}) {
    const cleanAnswers = answersJson || [];
    const cleanOrder = Array.isArray(questionsOrder) ? questionsOrder : [];
    const cleanIndex = currentIndex || 0;
    const cleanTime = timeTakenMs || 0;

    const normUser = String(studentUsername || '').trim().toLowerCase();
    const normRes = await fetch(
        `${supabaseUrl}/rest/v1/assigned_test_progress?on_conflict=student_username,assigned_test_id`,
        {
            method: 'POST',
            headers: {
                'apikey': supabaseKey,
                'Authorization': `Bearer ${supabaseKey}`,
                'Content-Type': 'application/json',
                'Prefer': 'resolution=merge-duplicates,return=representation'
            },
            body: JSON.stringify({
                student_username: normUser,
                assigned_test_id: String(assignedTestId),
                answers_json: cleanAnswers,
                questions_order: cleanOrder,
                current_index: cleanIndex,
                time_taken_ms: cleanTime,
                updated_at: new Date().toISOString()
            })
        }
    );

    if (normRes.ok) {
        return { source: 'normalized', ok: true };
    }

    const errText = await normRes.text().catch(() => '');
    if (!isMissingRelationOrColumnError(normRes.status, errText)) {
        throw new Error(`assigned_test_progress upsert failed: ${normRes.status} - ${errText}`);
    }

    // Legacy fallback: DELETE + INSERT in results
    const encodedUser = encodeURIComponent(studentUsername);
    const deleteUrl = `${supabaseUrl}/rest/v1/results?student_username=ilike.${encodedUser}&test_type=eq.progress_${assignedTestId}`;
    await fetch(deleteUrl, {
        method: 'DELETE',
        headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
    });

    const insertRes = await fetch(`${supabaseUrl}/rest/v1/results`, {
        method: 'POST',
        headers: {
            'apikey': supabaseKey,
            'Authorization': `Bearer ${supabaseKey}`,
            'Content-Type': 'application/json',
            'Prefer': 'return=representation'
        },
        body: JSON.stringify({
            student_name: studentUsername,
            student_username: studentUsername,
            score: cleanIndex,
            total_points: 0,
            time_taken_ms: cleanTime,
            test_type: `progress_${assignedTestId}`,
            blur_count: 0,
            answers_json: cleanAnswers,
            details_json: cleanOrder
        })
    });

    if (!insertRes.ok) {
        const legacyErr = await insertRes.text().catch(() => '');
        throw new Error(`Supabase insert failed: ${insertRes.status} - ${legacyErr}`);
    }

    return { source: 'legacy', ok: true };
}

async function deleteAssignedProgress(supabaseUrl, supabaseKey, { assignedTestId }) {
    if (!assignedTestId) return;
    const encodedId = encodeURIComponent(assignedTestId);

    await fetch(`${supabaseUrl}/rest/v1/assigned_test_progress?assigned_test_id=eq.${encodedId}`, {
        method: 'DELETE',
        headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
    }).catch(() => {});

    await fetch(`${supabaseUrl}/rest/v1/results?test_type=eq.progress_${encodedId}`, {
        method: 'DELETE',
        headers: { 'apikey': supabaseKey, 'Authorization': `Bearer ${supabaseKey}` }
    }).catch(e => console.error('Error cleaning progress row:', e));
}

function isDetailCorrect(d) {
    return !!(
        d.isCorrect === true ||
        d.is_correct === true ||
        d.correct === true ||
        (d.studentAnswer !== null && d.studentAnswer !== undefined && d.correctAnswer !== undefined && d.studentAnswer === d.correctAnswer)
    );
}

function buildStudentQuestionStatus(pastResults = [], practiceProgressRow = null, options = {}) {
    const includeCoverage = options.includeCoverage !== false;
    const questionStatusMap = new Map();
    const masteredSet = new Set();
    const wrongSet = new Set();
    const lastQuestionStatus = {};

    const applyMastered = (id) => {
        const qId = Number(id);
        if (!isNaN(qId) && qId > 0) {
            masteredSet.add(qId);
            wrongSet.delete(qId);
            questionStatusMap.set(qId, { isCorrect: true, studentAnswer: null });
            lastQuestionStatus[qId] = true;
        }
    };

    const applyWrong = (id, studentAnswer) => {
        const qId = Number(id);
        if (!isNaN(qId) && qId > 0) {
            if (!masteredSet.has(qId)) {
                wrongSet.add(qId);
                questionStatusMap.set(qId, { isCorrect: false, studentAnswer: studentAnswer !== undefined ? studentAnswer : null });
                lastQuestionStatus[qId] = false;
            }
        }
    };

    if (includeCoverage && practiceProgressRow) {
        const masteredList = Array.isArray(practiceProgressRow.mastered_ids)
            ? practiceProgressRow.mastered_ids
            : parseJsonSafe(practiceProgressRow.mastered_ids, []);
        if (Array.isArray(masteredList)) {
            masteredList.forEach(applyMastered);
        }
        const wrongEntries = normalizeWrongEntries(
            practiceProgressRow.raw_wrong_answers !== undefined
                ? practiceProgressRow.raw_wrong_answers
                : practiceProgressRow.wrong_answers
        );
        wrongEntries.forEach(item => applyWrong(item.id, item.studentAnswer));
    }

    for (const res of (pastResults || [])) {
        if (!res) continue;
        if (res.test_type && (res.test_type.startsWith('progress_') || res.test_type === 'lead_diagnostic')) {
            continue;
        }

        if (res.test_type === 'category_coverage') {
            if (!includeCoverage) continue;
            const masteredList = parseJsonSafe(res.details_json, []);
            if (Array.isArray(masteredList)) {
                masteredList.forEach(applyMastered);
            }
            const wrongEntries = normalizeWrongEntries(res.answers_json);
            wrongEntries.forEach(item => applyWrong(item.id, item.studentAnswer));
            continue;
        }

        const details = parseJsonSafe(res.details_json, []);
        if (!Array.isArray(details)) continue;

        for (const d of details) {
            if (!d || (d.id === undefined && d.number === undefined)) continue;
            const qId = Number(d.id !== undefined ? d.id : d.number);
            if (isNaN(qId) || qId <= 0) continue;

            const isCor = isDetailCorrect(d);
            const prev = questionStatusMap.get(qId);
            if (isCor) {
                masteredSet.add(qId);
                wrongSet.delete(qId);
                questionStatusMap.set(qId, { isCorrect: true, studentAnswer: d.studentAnswer });
                lastQuestionStatus[qId] = true;
            } else if (!prev || !prev.isCorrect) {
                wrongSet.add(qId);
                questionStatusMap.set(qId, { isCorrect: false, studentAnswer: d.studentAnswer });
                lastQuestionStatus[qId] = false;
            }
        }
    }

    return {
        masteredSet,
        wrongSet,
        questionStatusMap,
        lastQuestionStatus
    };
}

module.exports = {
    isMissingRelationOrColumnError,
    parseJsonSafe,
    parseWrongAnswersList,
    normalizeWrongEntries,
    buildIlikeUserFilter,
    fetchStudentPracticeProgress,
    saveStudentPracticeProgress,
    fetchAssignedProgress,
    upsertAssignedProgress,
    deleteAssignedProgress,
    buildStudentQuestionStatus,
    isDetailCorrect,
    // Also re-export for convenience if needed
    fetchAllSupabaseRows: utils.fetchAllSupabaseRows
};
