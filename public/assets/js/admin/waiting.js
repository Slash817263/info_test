/* ==================== INTREBARI IN ASTEPTATE (STAGING) ==================== */
function initWFilters() {
    const catSelect = document.getElementById('w-filter-cat');
    if (!catSelect || catSelect.children.length > 1) return;
    catSelect.innerHTML = '<option value="">Toate categoriile</option>';
    Object.keys(subcategoriesMap).forEach(cat => {
        const opt = document.createElement('option');
        opt.value = cat; opt.textContent = cat;
        catSelect.appendChild(opt);
    });
}

function updateWFilterSub() {
    const cat = document.getElementById('w-filter-cat').value;
    const subSelect = document.getElementById('w-filter-sub');
    subSelect.innerHTML = '<option value="">Toate subcategoriile</option>';
    if (cat && subcategoriesMap[cat]) {
        subcategoriesMap[cat].forEach(s => {
            const opt = document.createElement('option');
            opt.value = s; opt.textContent = s;
            subSelect.appendChild(opt);
        });
    }
}

async function loadWaitingQuestions() {
    try {
        initWFilters();
        const res = await fetchWithToken(API_FETCH_WAITING);
        if (!res.ok) throw new Error();
        waitingQuestionsData = await res.json();

        document.getElementById('loading-waiting').style.display = 'none';
        document.getElementById('badge-waiting-count').textContent = waitingQuestionsData.length;

        if (waitingQuestionsData.length === 0) {
            document.getElementById('empty-waiting').style.display = 'block';
            document.getElementById('wrapper-waiting').style.display = 'none';
        } else {
            document.getElementById('empty-waiting').style.display = 'none';
            document.getElementById('wrapper-waiting').style.display = 'flex';
            renderWaitingQuestions();
        }
    } catch (e) {
        console.error('Error loading waiting questions:', e);
        document.getElementById('loading-waiting').innerHTML = `<p style="color:var(--accent-red)">Eroare la încărcare întrebări în așteptare.</p>`;
    }
}

let waitingRenderLimit = 50;

function loadMoreWaitingQuestions() {
    waitingRenderLimit += 50;
    renderWaitingQuestions(true);
}
window.loadMoreWaitingQuestions = loadMoreWaitingQuestions;

function renderWaitingQuestions(keepLimit = false) {
    if (!keepLimit) waitingRenderLimit = 50;
    const container = document.getElementById('wrapper-waiting');
    const fExamEl = document.getElementById('w-filter-exam');
    const fExam = fExamEl ? fExamEl.value : '';
    const fCat = document.getElementById('w-filter-cat').value;
    const fSub = document.getElementById('w-filter-sub').value;
    const fDiff = document.getElementById('w-filter-diff').value;
    const fSearch = normalizeSearchText(document.getElementById('w-filter-search').value);

    const filtered = waitingQuestionsData.filter(q => {
        if (fExam && !(q.exam_type || 'Initial').toLowerCase().includes(fExam.toLowerCase())) return false;
        if (fCat && q.category !== fCat) return false;
        if (fSub && q.subcategory !== fSub) return false;
        if (fDiff && q.difficulty !== fDiff) return false;
        if (fSearch && !normalizeSearchText(q.text || '').includes(fSearch)) return false;
        return true;
    });

    if (filtered.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding:40px; color:var(--text-secondary);">Nicio întrebare în așteptare nu corespunde filtrelor.</div>`;
        return;
    }

    const R = window.AcaDeRenderer;
    const visibleItems = filtered.slice(0, waitingRenderLimit);
    const html = visibleItems.map((q, idx) => {
        const diffClass = q.difficulty === 'hard' ? 'badge-hard' : (q.difficulty === 'medium' ? 'badge-medium' : 'badge-easy');
        const diffLabel = q.difficulty === 'hard' ? 'Grea' : (q.difficulty === 'medium' ? 'Medie' : 'Ușoară');

        let opts = q.options_json;
        if (typeof opts === 'string') {
            try { opts = JSON.parse(opts); } catch (e) { opts = []; }
        }
        if (!Array.isArray(opts)) opts = [];

        const optCodeModes = (R && R.resolveOptionsCodeModes) ? R.resolveOptionsCodeModes(opts, q.type) : [];
        const optsHtml = opts.map((optText, optIdx) => {
            const isCorrect = q.correct_index === optIdx;
            const optLetter = String.fromCharCode(65 + optIdx);
            const isCodeOpt = optCodeModes.length > optIdx ? optCodeModes[optIdx] : (R ? R.isCodeOption(optText, q.type) : (q.type === 'code' || (optText && (optText.includes('\n') || optText.includes(';')))));
            const optInner = R ? R.renderOptionHtml(optText, q.type, q.subcategory, isCodeOpt) : escapeHtml(optText);
            return `
                        <div class="detail-opt ${isCorrect ? 'opt-correct' : ''} ${isCodeOpt ? 'code-option' : ''}" style="margin-top:6px;">
                            <span><strong>${optLetter}.</strong> ${optInner}</span>
                            ${isCorrect ? '<span class="detail-opt-tag tag-correct">Răspuns Corect</span>' : ''}
                        </div>
                    `;
        }).join('');

        const codeText = formatCodeText(q.code);
        const codeHtml = codeText ? `<div class="detail-code">${R ? R.renderCodeBlockHtml(codeText, { subcategory: q.subcategory }) : `<pre style="margin:0;">${escapeHtml(codeText)}</pre>`}</div>` : '';
        const qImgs = parseImageUrls(q.image_url);
        const imageHtml = qImgs.length > 0 ? `
            <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; margin:12px auto; text-align:center; width:100%;">
                ${qImgs.map(u => `<img src="${escapeHtml(u)}" style="max-height:200px; max-width:100%; border-radius:8px; display:block; margin:0 auto; box-shadow:0 4px 10px rgba(0,0,0,0.3); cursor:zoom-in;" onclick="openAdminLightbox(this.src)" title="Click pentru mărire">`).join('')}
            </div>` : '';

        const rawExam = q.exam_type || 'Initial';
        let selectedExam = 'Initial';
        if (rawExam.includes('Poli')) selectedExam = 'Poli';
        else if (rawExam.includes('Academie')) selectedExam = 'Academie';
        else if (rawExam.includes('BAC')) selectedExam = 'BAC';
        else if (rawExam.includes('Diverse')) selectedExam = 'Diverse';
        else if (rawExam.includes('Initial')) selectedExam = 'Initial';

        const hasHint = q.hint && q.hint.trim() !== '';
        const hintHtml = hasHint ? `
            <div style="margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.05); display: flex; flex-direction: column; align-items: flex-start;">
                <button type="button" class="btn-hint-inline" style="display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; font-size: 12px; font-weight: 700; border-radius: 6px; background: rgba(251, 191, 36, 0.12); border: 1px solid rgba(251, 191, 36, 0.35); color: #fbbf24; cursor: pointer; transition: all 0.2s;" onclick="toggleWaitingHint('waiting-hint-${q.id || idx}')">
                    <span>💡</span> Vezi Indiciu (Hint)
                </button>
                <div id="waiting-hint-${q.id || idx}" class="review-hint-box" style="display:none; width: 100%; box-sizing: border-box; margin-top: 8px; padding: 12px 14px; border-radius: 8px; background: rgba(251, 191, 36, 0.08); border-left: 3px solid #fbbf24; font-size: 13px; color: #e2e8f0; line-height: 1.5; animation: fadeIn 0.2s ease;">
                    <div style="font-weight: 700; color: #fbbf24; margin-bottom: 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px; display: flex; align-items: center; gap: 6px;">
                        <span>💡</span> Indiciu pentru Elev:
                    </div>
                    <div style="color: #cbd5e1; white-space: pre-wrap; font-size: 13px;">${R ? R.renderRichTextHtml(q.hint) : escapeHtml(q.hint)}</div>
                </div>
            </div>` : `
            <div style="margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.05); display: flex; flex-direction: column; align-items: flex-start;">
                <button type="button" class="btn-hint-inline" style="display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; font-size: 12px; font-weight: 600; border-radius: 6px; background: rgba(255, 255, 255, 0.03); border: 1px dashed rgba(255, 255, 255, 0.18); color: var(--text-muted); cursor: pointer; transition: all 0.2s;" onclick="toggleWaitingHint('waiting-hint-${q.id || idx}')">
                    <span>💡</span> Indiciu (Nesetat)
                </button>
                <div id="waiting-hint-${q.id || idx}" class="review-hint-box" style="display:none; width: 100%; box-sizing: border-box; margin-top: 8px; padding: 10px 14px; border-radius: 8px; background: rgba(255, 255, 255, 0.02); border-left: 3px solid rgba(255,255,255,0.2); font-size: 13px; color: var(--text-secondary); animation: fadeIn 0.2s ease;">
                    <em>Această întrebare nu are încă un indiciu setat. Poți adăuga unul din „✏️ Editează & Aprobă”.</em>
                </div>
            </div>`;

        return `
                    <div class="detail-card" style="border-left: 4px solid var(--accent-amber); background: rgba(15, 15, 40, 0.75);">
                        <div class="detail-header" style="flex-wrap: wrap; gap: 8px;">
                            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                                <span style="font-weight:700; color:var(--accent-amber); font-size:13px;">#${q.id || (idx + 1)}</span>
                                <span class="badge ${diffClass}">${diffLabel}</span>
                                <span class="badge" style="background:rgba(255,255,255,0.05); color:var(--text-secondary);">${escapeHtml(q.category || 'General')} • ${escapeHtml(q.subcategory || '')}</span>
                                <select class="form-control" style="width: 130px; min-width: 130px; padding: 4px 28px 4px 10px; font-size: 12px; font-weight: 600; height: 28px; border-color: var(--accent-purple); background-position: right 8px center; background-size: 12px; border-radius: 6px;" onchange="updateWaitingExamType(${q.id}, this.value)">
                                    <option value="Initial" ${selectedExam === 'Initial' ? 'selected' : ''}>Test Inițial</option>
                                    <option value="Poli" ${selectedExam === 'Poli' ? 'selected' : ''}>Poli</option>
                                    <option value="Academie" ${selectedExam === 'Academie' ? 'selected' : ''}>Academie</option>
                                    <option value="BAC" ${selectedExam === 'BAC' ? 'selected' : ''}>BAC</option>
                                    <option value="Diverse" ${selectedExam === 'Diverse' ? 'selected' : ''}>Diverse</option>
                                </select>
                            </div>
                            <div style="display:flex; gap:8px;">
                                <button class="btn btn-primary" style="padding:6px 14px; font-size:12px; background:linear-gradient(135deg, #34d399, #10b981);" onclick="approveWaitingQuestion(${q.id})">✔️ Aprobă</button>
                                <button class="btn btn-edit" style="padding:6px 12px; font-size:12px;" onclick="editAndApproveWaitingQuestion(${q.id})">✏️ Editează & Aprobă</button>
                                <button class="btn btn-danger" style="padding:6px 12px; font-size:12px;" onclick="rejectWaitingQuestion(${q.id})">🗑️ Respinge</button>
                            </div>
                        </div>
                        <div style="font-size:15px; font-weight:600; color:var(--text-primary); margin: 10px 0 6px; white-space:pre-wrap;">${R ? R.renderRichTextHtml(q.text || '') : escapeHtml(q.text || '')}</div>
                        ${codeHtml}
                        ${imageHtml}
                        <div style="margin-top:10px;">${optsHtml}</div>
                        ${hintHtml}
                    </div>
                `;
    }).join('');

    const loadMoreHtml = filtered.length > visibleItems.length
        ? `<div style="text-align:center; padding:16px;"><button type="button" class="btn btn-secondary" onclick="loadMoreWaitingQuestions()">⬇️ Încarcă mai multe (${filtered.length - visibleItems.length} rămase)</button></div>`
        : '';
    container.innerHTML = html + loadMoreHtml;
    if (R) R.enhanceContainer(container);
    else renderMath(container);
}

function toggleWaitingHint(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = (el.style.display === 'none' || el.style.display === '') ? 'block' : 'none';
}
window.toggleWaitingHint = toggleWaitingHint;

async function updateWaitingExamType(id, val) {
    const q = waitingQuestionsData.find(x => x.id === id);
    if (!q) return;
    const prevVal = q.exam_type;
    q.exam_type = val;
    try {
        const res = await fetchWithToken(`${API_MANAGE_WAITING}?id=${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ exam_type: val })
        });
        if (!res.ok) {
            q.exam_type = prevVal;
            renderWaitingQuestions();
            let errMsg = 'Eroare la salvarea tipului de examen.';
            try {
                const errData = await res.json();
                if (errData && errData.error) errMsg = errData.error;
            } catch (e) {}
            showToast(errMsg, true);
        } else {
            showToast('Tipul de examen a fost salvat.');
        }
    } catch (e) {
        q.exam_type = prevVal;
        renderWaitingQuestions();
        showToast('Eroare de rețea la salvarea tipului de examen.', true);
    }
}

async function approveWaitingQuestion(id) {
    const q = waitingQuestionsData.find(x => x.id === id);
    if (!q) return;

    try {
        const res = await fetchWithToken(`${API_MANAGE_WAITING}?id=${id}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'approve', question: q })
        });

        if (res.ok) {
            showToast('Întrebare aprobată și adăugată în baza de date principală!');
            waitingQuestionsData = waitingQuestionsData.filter(x => x.id !== id);
            document.getElementById('badge-waiting-count').textContent = waitingQuestionsData.length;
            renderWaitingQuestions();
            questionsData = []; // force reload on questions tab
        } else {
            const err = await res.json();
            showToast(err.error || 'Eroare la aprobare', true);
        }
    } catch (e) {
        showToast('Eroare de rețea la aprobare', true);
    }
}

async function approveAllWaitingQuestions() {
    if (waitingQuestionsData.length === 0) {
        showToast('Nu există întrebări în așteptare!', true);
        return;
    }
    if (!confirm(`Sigur doriți să aprobați TOATE cele ${waitingQuestionsData.length} întrebări? Ele vor fi adăugate în baza de date principală.`)) return;

    try {
        const res = await fetchWithToken(API_MANAGE_WAITING, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'approve_all' })
        });

        if (res.ok) {
            showToast('Toate întrebările au fost aprobate cu succes!');
            waitingQuestionsData = [];
            document.getElementById('badge-waiting-count').textContent = 0;
            document.getElementById('wrapper-waiting').style.display = 'none';
            document.getElementById('empty-waiting').style.display = 'block';
            questionsData = [];
        } else {
            showToast('Eroare la aprobarea în masă', true);
        }
    } catch (e) {
        showToast('Eroare de rețea la aprobarea în masă', true);
    }
}

async function deleteWaitingQuestionSilent(id) {
    try {
        const res = await fetchWithToken(`${API_MANAGE_WAITING}?id=${id}`, { method: 'DELETE' });
        if (res.ok) {
            waitingQuestionsData = waitingQuestionsData.filter(x => x.id !== id);
            const badge = document.getElementById('badge-waiting-count');
            if (badge) badge.textContent = waitingQuestionsData.length;
            renderWaitingQuestions();
        }
    } catch (e) {
        console.error('Error removing approved question from waiting list:', e);
    }
}

async function rejectWaitingQuestion(id) {
    if (!confirm('Sigur dorești să respingi (ștergi) această întrebare din lista de așteptare?')) return;
    try {
        const res = await fetchWithToken(`${API_MANAGE_WAITING}?id=${id}`, { method: 'DELETE' });
        if (res.ok) {
            showToast('Întrebare respinsă!');
            waitingQuestionsData = waitingQuestionsData.filter(x => x.id !== id);
            const badge = document.getElementById('badge-waiting-count');
            if (badge) badge.textContent = waitingQuestionsData.length;
            renderWaitingQuestions();
        } else {
            showToast('Eroare la respingere', true);
        }
    } catch (e) {
        showToast('Eroare de rețea', true);
    }
}


function editAndApproveWaitingQuestion(id) {
    const q = waitingQuestionsData.find(x => x.id === id);
    if (!q) return;

    let opts = q.options_json;
    if (typeof opts === 'string') {
        try { opts = JSON.parse(opts); } catch (e) { opts = []; }
    }
    if (!Array.isArray(opts)) opts = [];

    currentWaitingEditId = id;
    openQuestionModal({
        id: null,
        exam_type: q.exam_type,
        category: q.category ? q.category.trim() : '',
        subcategory: q.subcategory ? q.subcategory.trim() : '',
        difficulty: q.difficulty,
        type: q.type,
        text: q.text || '',
        code: q.code || '',
        image_url: q.image_url || '',
        options: opts,
        correct_index: q.correct_index,
        hint: q.hint || q.explanation || ''
    });
}



