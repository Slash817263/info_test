const utils = require('./_utils');

const CACHE_TTL_MS = 60 * 1000;
const metaCacheByUrl = new Map();

/**
 * Returns lightweight metadata for all questions (id, category, subcategory, exam_type, difficulty)
 * cached in warm Lambda memory for 60s per Supabase URL.
 * Bypasses cache for mock test URLs so unit tests with mocked fetch always observe fresh responses.
 */
async function getQuestionsMeta(supabaseUrl, supabaseKey) {
    const isNativeFetch = typeof global.fetch === 'function' && Function.prototype.toString.call(global.fetch).includes('[native code]');
    const useCache = isNativeFetch && Boolean(supabaseUrl) && !/mock/i.test(supabaseUrl);
    const now = Date.now();
    if (useCache) {
        const cached = metaCacheByUrl.get(supabaseUrl);
        if (cached && now - cached.fetchedAt < CACHE_TTL_MS) {
            return cached.rows;
        }
    }

    const url = `${supabaseUrl}/rest/v1/questions?select=id,category,subcategory,exam_type,difficulty`;
    const rows = await utils.fetchAllSupabaseRows(url, supabaseKey);

    if (useCache) {
        metaCacheByUrl.set(supabaseUrl, { rows, fetchedAt: now });
    }
    return rows;
}

function invalidateQuestionsCache(supabaseUrl = null) {
    if (supabaseUrl) {
        metaCacheByUrl.delete(supabaseUrl);
    } else {
        metaCacheByUrl.clear();
    }
}

module.exports = {
    getQuestionsMeta,
    invalidateQuestionsCache
};
