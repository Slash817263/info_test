const { getCorsHeaders, verifyAdminToken, parseJwt, getLiveEnv, createErrorResponse, fetchAllSupabaseRows } = require('./_utils');
const { CANONICAL_CATEGORIES } = require('./_taxonomy');
const { fetchStudentPracticeProgress, buildStudentQuestionStatus, parseJsonSafe, isDetailCorrect } = require('./_studentHistory');

exports.handler = async function(event, context) {
    const corsHeaders = getCorsHeaders(event);
    if (event.httpMethod === 'OPTIONS') {
        return { statusCode: 200, headers: corsHeaders, body: '' };
    }

    const params = event.queryStringParameters || {};
    const username = params.username;
    if (!username) {
        return createErrorResponse(400, 'Lipsă parametru username', corsHeaders);
    }

    // Verify auth
    const isAdmin = verifyAdminToken(event);
    if (!isAdmin) {
        const decoded = parseJwt(event);
        if (!decoded || (decoded.username || '').toLowerCase() !== username.toLowerCase()) {
            return createErrorResponse(403, 'Neautorizat', corsHeaders);
        }
    }

    const supabaseUrl = getLiveEnv('SUPABASE_URL', process.env.SUPABASE_URL);
    const supabaseKey = getLiveEnv('SUPABASE_SERVICE_KEY', process.env.SUPABASE_SERVICE_KEY);

    if (!supabaseUrl || !supabaseKey) {
        return createErrorResponse(500, 'Eroare configurare Supabase', corsHeaders);
    }

    try {
        const encodedUsername = encodeURIComponent(username);
        const resUrl = `${supabaseUrl}/rest/v1/results?or=(student_username.ilike.${encodedUsername},student_name.ilike.${encodedUsername})&test_type=not.like.progress_*&test_type=neq.lead_diagnostic&select=test_type,score,created_at,details_json,answers_json&order=created_at.asc`;
        
        const [pastResults, practiceProgress, allQuestions] = await Promise.all([
            fetchAllSupabaseRows(resUrl, supabaseKey),
            fetchStudentPracticeProgress(supabaseUrl, supabaseKey, username),
            fetchAllSupabaseRows(`${supabaseUrl}/rest/v1/questions?select=id,category,subcategory`, supabaseKey)
        ]);

        const questionsMap = new Map();
        (allQuestions || []).forEach(q => {
            if (q && q.id !== undefined) questionsMap.set(Number(q.id), q);
        });

        const mastery = {};
        CANONICAL_CATEGORIES.forEach(cat => {
            mastery[cat] = { seen: 0, correct: 0, percentage: 0, subcategories: {} };
        });

        let lastActiveTimestamp = null;
        let lastScores = [];
        
        let hasDailyToday = false;
        const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit' });
        const todayRomaniaStr = formatter.format(new Date()); // "YYYY-MM-DD"

        const { questionStatusMap } = buildStudentQuestionStatus(pastResults, practiceProgress.row);

        // Compute activity metrics from results rows
        (pastResults || []).forEach(res => {
            if (!res) return;
            const resDate = new Date(res.created_at);
            if (!lastActiveTimestamp || resDate > lastActiveTimestamp) {
                lastActiveTimestamp = resDate;
            }
            
            const resDateStr = formatter.format(resDate);
            const rawType = (res.test_type || '').toLowerCase();
            if (rawType.includes('zilnic') && resDateStr === todayRomaniaStr) {
                hasDailyToday = true;
            }

            if (res.test_type && (res.test_type.startsWith('progress_') || res.test_type === 'category_coverage' || res.test_type === 'lead_diagnostic')) {
                return;
            }

            lastScores.push(res.score || 0);
        });

        // Aggregate unique questions into mastery
        questionStatusMap.forEach((status, qId) => {
            const qInfo = questionsMap.get(qId);
            const cat = (qInfo ? qInfo.category : '').trim();
            if (!cat || !mastery[cat]) return;

            mastery[cat].seen += 1;
            if (status.isCorrect) mastery[cat].correct += 1;

            const sub = (qInfo ? qInfo.subcategory : '').trim();
            if (sub) {
                if (!mastery[cat].subcategories[sub]) {
                    mastery[cat].subcategories[sub] = { seen: 0, correct: 0, percentage: 0 };
                }
                mastery[cat].subcategories[sub].seen += 1;
                if (status.isCorrect) mastery[cat].subcategories[sub].correct += 1;
            }
        });

        for (const cat in mastery) {
            mastery[cat].percentage = mastery[cat].seen > 0 
                ? Math.round((mastery[cat].correct / mastery[cat].seen) * 100) 
                : 0;
            
            for (const sub in mastery[cat].subcategories) {
                const subObj = mastery[cat].subcategories[sub];
                subObj.percentage = subObj.seen > 0 
                    ? Math.round((subObj.correct / subObj.seen) * 100) 
                    : 0;
            }
        }

        const daysSinceActive = lastActiveTimestamp 
            ? Math.floor((new Date() - lastActiveTimestamp) / (1000 * 60 * 60 * 24))
            : -1;

        const avgRecentScore = lastScores.slice(-2).reduce((a, b) => a + b, 0) / (Math.min(lastScores.length, 2) || 1);

        return {
            statusCode: 200,
            headers: corsHeaders,
            body: JSON.stringify({
                username,
                mastery,
                lastActiveTimestamp,
                daysSinceActive,
                avgRecentScore,
                totalTests: (pastResults || []).length,
                hasDailyToday
            })
        };
    } catch (e) {
        return createErrorResponse(500, 'Eroare la calcularea profilului', corsHeaders, e);
    }
};
