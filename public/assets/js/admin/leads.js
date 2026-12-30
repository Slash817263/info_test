/* ==================== LEADS & TESTE GRATUITE (MODUL 2) ==================== */

async function loadLeads() {
    const loading = document.getElementById('loading-leads');
    const empty = document.getElementById('empty-leads');
    const wrapper = document.getElementById('wrapper-leads');
    const badge = document.getElementById('badge-leads-count');

    if (loading) loading.style.display = 'block';
    if (empty) empty.style.display = 'none';
    if (wrapper) wrapper.style.display = 'none';

    try {
        const res = await fetchWithToken(API_MANAGE_LEADS + '?action=list_leads');
        if (!res.ok) throw new Error(await res.text());
        allLeads = await res.json();

        if (badge) badge.textContent = allLeads.length;

        if (loading) loading.style.display = 'none';

        if (allLeads.length === 0) {
            if (empty) empty.style.display = 'block';
        } else {
            if (wrapper) wrapper.style.display = 'block';
            renderLeads();
        }
    } catch (e) {
        console.error('loadLeads error:', e);
        if (loading) loading.style.display = 'none';
        showToast('Eroare la încărcarea lead-urilor: ' + e.message, true);
    }
}
window.loadLeads = loadLeads;

function extractWeakTopics(detailList) {
    if (!Array.isArray(detailList) || detailList.length === 0) return ['Grafuri', 'Struct'];
    function toFriendlyName(subcat, cat) {
        const s = (subcat || '').toLowerCase();
        const c = (cat || '').toLowerCase();
        if (s.includes('struct')) return 'Struct';
        if (s.includes('siruri') || s.includes('șiruri')) return 'Șiruri de caractere';
        if (s.includes('matrice')) return 'Matrice';
        if (s.includes('vector')) return 'Vectori';
        if (s.includes('recursiv')) return 'Recursivitate';
        if (s.includes('valoare') || s.includes('referinta') || s.includes('referință')) return 'Subprograme';
        if (s.includes('graf') || c.includes('graf') || c.includes('arbori')) return 'Grafuri';
        if (c.includes('backtracking') || s.includes('backtracking')) return 'Backtracking';
        if (s.includes('complexit')) return 'Complexități';
        if (s.includes('pseudocod')) return 'Pseudocod';
        if (s.includes('operator')) return 'Operatori';
        if (s.includes('control')) return 'Structuri de control';
        return subcat || cat || 'Grafuri';
    }
    const mistakeCounts = {};
    detailList.forEach(d => {
        const isCor = d && (d.isCorrect === true || d.is_correct === true || d.correct === true || (d.studentAnswer !== null && d.studentAnswer !== undefined && d.studentAnswer === d.correctAnswer));
        if (!isCor) {
            const topic = toFriendlyName(d.subcategory, d.category);
            mistakeCounts[topic] = (mistakeCounts[topic] || 0) + 1;
        }
    });
    const sorted = Object.entries(mistakeCounts).sort((a, b) => b[1] - a[1]).map(e => e[0]);
    if (sorted.length >= 2) return [sorted[0], sorted[1]];
    if (sorted.length === 1) return [sorted[0], sorted[0] === 'Grafuri' ? 'Struct' : 'Grafuri'];
    return ['Grafuri', 'Struct'];
}

function renderLeads() {
    const tbody = document.getElementById('leads-table-body');
    if (!tbody) return;

    tbody.innerHTML = allLeads.map(lead => {
        const total = lead.total_points || 20;
        const score = lead.score || 0;
        const pct = (total === 100) ? Math.round(score) : Math.round((score / total) * 100);
        let badgeClass = 'badge-beginner';
        if (pct >= 80) badgeClass = 'badge-expert';
        else if (pct >= 60) badgeClass = 'badge-advanced';
        else if (pct >= 35) badgeClass = 'badge-intermediate';

        let leadDetails = lead.details_json;
        if (typeof leadDetails === 'string') {
            try { leadDetails = JSON.parse(leadDetails); } catch (e) { leadDetails = []; }
        }
        if (!Array.isArray(leadDetails)) leadDetails = [];

        const [cat1, cat2] = extractWeakTopics(leadDetails);
        const flaggedCount = leadDetails.filter(d => d && (d.flagged === true || d.isFlagged === true)).length;
        const flaggedPillHtml = flaggedCount > 0
            ? `<button class="btn btn-secondary btn-flagged-pill" onclick="openLeadDetails(${lead.id}, 'flagged')" title="Vezi întrebările marcate cu steguleț de lead">🚩 ${flaggedCount}</button>`
            : '';

        const phoneClean = (lead.student_username || '').replace(/[^0-9+]/g, '');
        const waNumber = phoneClean.startsWith('+') ? phoneClean.substring(1) : (phoneClean.startsWith('0') ? '40' + phoneClean.substring(1) : phoneClean);
        const cleanStudentName = (lead.student_name || 'Elev').replace(/\s*\(Test\s+Introductiv\)/gi, '').trim();
        const prenume = cleanStudentName.split(/\s+/)[0] || 'Elev';
        const waText = `Salut, ${prenume}! Sunt Tudor de la AcaDe-Informatica.\nAm aruncat un ochi peste raportul tău. Ai obținut [${pct}/100] la testul de diagnosticare.\nPartea bună este că ai logică de bază. Partea riscantă este că ai căzut exact în capcanele de la ${cat1} si ${cat2} care fac diferența dintre candidații la admitere.\nHai să intrăm 30 de minute într-un scurt video-call gratuit. Îți dau share screen pe lucrarea ta, vedem împreună ce ți-a creat dificultăți și cum se rezolvau exercițiile mai simplu.\nCum stai cu programul? Ești liber mâine la ora 12:00?`;
        const waMsg = encodeURIComponent(waText);
        const waUrl = `https://wa.me/${waNumber}?text=${waMsg}`;

        const timeStr = formatTime(lead.time_taken_ms || 0);
        const blurCount = lead.blur_count || 0;
        const dateStr = formatEuropeanDateTime(lead.created_at);

        return `
            <tr>
                <td style="padding-left: 20px;">
                    <div style="font-weight: 700; color: #fff; font-size: 14px;">${escapeHtml(lead.student_name || 'Fără nume')}</div>
                    <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">Lead ID: #${lead.id}</div>
                </td>
                <td style="text-align: center;">
                    <div style="display: inline-flex; align-items: center; justify-content: center; gap: 8px;">
                        <span style="font-family: monospace; font-weight: 600; color: #e2e8f0; font-size: 13px;">${escapeHtml(lead.student_username || '-')}</span>
                        <a href="${waUrl}" target="_blank" class="btn btn-secondary" style="padding: 4px 10px; font-size: 11px; color: #22c55e; border-color: rgba(34, 197, 94, 0.4); text-decoration: none; display: inline-flex; align-items: center; gap: 4px; border-radius: 6px;" title="Deschide WhatsApp">
                            <span>💬 WhatsApp</span>
                        </a>
                    </div>
                </td>
                <td style="text-align: center;">
                    <span class="badge ${badgeClass}" style="font-weight: 800; font-size: 13px; padding: 4px 12px; display: inline-block;">${score} / ${total} (${pct}%)</span>
                </td>
                <td style="text-align: center;">
                    <div style="font-size: 13px; font-weight: 600;">⏱️ ${timeStr}</div>
                    ${blurCount > 0 ? `<div style="font-size: 11px; color: var(--accent-amber); margin-top: 2px;">⚠️ ${blurCount} abateri focus</div>` : '<div style="font-size: 11px; color: var(--accent-green); margin-top: 2px;">🔒 Focus 100%</div>'}
                </td>
                <td style="text-align: center; font-size: 12px; color: var(--text-secondary);">${dateStr}</td>
                <td style="text-align: center; padding-right: 20px;">
                    <div style="display: inline-flex; align-items: center; justify-content: center; gap: 8px;">
                        ${flaggedPillHtml}
                        <button class="btn btn-secondary" onclick="openLeadDetails(${lead.id})" style="padding: 6px 12px; font-size: 12px;" title="Vezi detalii întrebări">
                            👁️ Detalii
                        </button>
                        <button class="btn btn-primary" onclick="openConvertLeadModal(${lead.id})" style="padding: 6px 14px; font-size: 12px; background: linear-gradient(135deg, #7c6aff, #38bdf8); font-weight: 600;" title="Creează Cont Elev">
                            🎓 Creează Cont
                        </button>
                        <button class="btn btn-secondary" onclick="deleteLead(${lead.id})" style="padding: 6px 10px; font-size: 12px; color: var(--accent-red); border-color: rgba(239, 68, 68, 0.3);" title="Șterge Lead">
                            🗑️
                        </button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function openLeadDetails(leadId, defaultFilter = 'all') {
    const lead = allLeads.find(l => l.id === leadId);
    if (!lead) return;

    currentSelectedResult = lead;
    currentDetailsFilter = defaultFilter;

    const modal = document.getElementById('modal-details');
    const modalTitle = document.getElementById('details-student-name') || document.getElementById('details-modal-title');
    const subtitle = document.getElementById('details-student-meta') || document.getElementById('details-modal-subtitle');

    let details = lead.details_json;
    if (typeof details === 'string') {
        try { details = JSON.parse(details); } catch (e) { details = []; }
    }
    if (!Array.isArray(details)) details = [];

    const totalQs = details.length;
    const correctQs = details.filter(d => d && (d.isCorrect === true || d.is_correct === true || d.correct === true || (d.studentAnswer !== null && d.studentAnswer !== undefined && d.studentAnswer === d.correctAnswer))).length;
    const wrongQs = totalQs - correctQs;
    const flaggedQs = details.filter(d => d && (d.flagged === true || d.isFlagged === true)).length;
    const flaggedMeta = flaggedQs > 0 ? ` • 🚩 ${flaggedQs} ${flaggedQs === 1 ? 'marcată' : 'marcate'}` : '';

    if (modalTitle) modalTitle.textContent = `Raport Lead: ${lead.student_name || 'Fără nume'}`;
    if (subtitle) subtitle.textContent = `Telefon: ${lead.student_username || '-'} • Scor: ${lead.score || 0}/${lead.total_points || 20}${flaggedMeta} • Timp: ${formatTime(lead.time_taken_ms || 0)} • ${lead.blur_count || 0} pierderi focus`;

    const countAllEl = document.getElementById('count-all');
    const countWrongEl = document.getElementById('count-wrong');
    const countCorrectEl = document.getElementById('count-correct');
    const countFlaggedEl = document.getElementById('count-flagged');
    const filterBtnFlagged = document.getElementById('filter-btn-flagged');
    if (countAllEl) countAllEl.textContent = totalQs;
    if (countWrongEl) countWrongEl.textContent = wrongQs;
    if (countCorrectEl) countCorrectEl.textContent = correctQs;
    if (countFlaggedEl) countFlaggedEl.textContent = flaggedQs;
    if (filterBtnFlagged) filterBtnFlagged.style.display = '';

    // Reset filter buttons UI
    document.querySelectorAll('.details-filter-btn').forEach(btn => btn.classList.remove('active'));
    const defaultFilterBtn = document.getElementById('filter-btn-' + defaultFilter);
    if (defaultFilterBtn) defaultFilterBtn.classList.add('active');

    renderDetailsList(details, defaultFilter);
    if (modal) modal.style.display = 'flex';
}
window.openLeadDetails = openLeadDetails;

function openConvertLeadModal(leadId) {
    const lead = allLeads.find(l => l.id === leadId);
    if (!lead) return;

    document.getElementById('convert-lead-id').value = lead.id;
    document.getElementById('convert-lead-fullname').value = lead.student_name || '';

    // Generate suggested username (e.g., prenume.nume or phone)
    const nameParts = (lead.student_name || '').trim().toLowerCase().split(/\s+/);
    let suggestedUsername = nameParts.length >= 2 ? `${nameParts[0]}.${nameParts[1]}` : (nameParts[0] || 'elev');
    suggestedUsername = normalizeSearchText(suggestedUsername).replace(/[^a-z0-9.]/g, '');

    document.getElementById('convert-lead-username').value = suggestedUsername;
    document.getElementById('convert-lead-password').value = 'Elev' + Math.floor(1000 + Math.random() * 9000);

    const modal = document.getElementById('modal-convert-lead');
    if (modal) modal.style.display = 'flex';
}
window.openConvertLeadModal = openConvertLeadModal;

function closeConvertLeadModal() {
    const modal = document.getElementById('modal-convert-lead');
    if (modal) modal.style.display = 'none';
}
window.closeConvertLeadModal = closeConvertLeadModal;

async function handleConvertLeadSubmit(event) {
    event.preventDefault();
    const leadId = document.getElementById('convert-lead-id').value;
    const fullName = document.getElementById('convert-lead-fullname').value.trim();
    const username = document.getElementById('convert-lead-username').value.trim();
    const password = document.getElementById('convert-lead-password').value.trim();
    const duration = document.getElementById('convert-lead-duration') ? document.getElementById('convert-lead-duration').value : '30';
    const btn = document.getElementById('btn-submit-convert-lead');

    if (!leadId || !username || !password) {
        showToast('Completează toate câmpurile.', true);
        return;
    }

    btn.disabled = true;
    btn.textContent = 'Se creează contul...';

    try {
        const res = await fetchWithToken(API_MANAGE_LEADS, {
            method: 'POST',
            body: JSON.stringify({
                action: 'convert_lead',
                lead_id: leadId,
                username: username,
                password: password,
                full_name: fullName,
                duration: duration
            })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Eroare la crearea contului.');

        showToast(data.message || 'Contul a fost creat și testul asociat cu succes!');
        closeConvertLeadModal();

        // Refresh leads, reload students, results & situatie
        loadLeads();
        loadStudents();
        loadResults();
        loadSituatie();

    } catch (e) {
        console.error('handleConvertLeadSubmit error:', e);
        showToast(e.message, true);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Creează & Asociază Test';
    }
}
window.handleConvertLeadSubmit = handleConvertLeadSubmit;

async function deleteLead(leadId) {
    if (!confirm('Sigur dorești să ștergi acest lead?')) return;

    try {
        const res = await fetchWithToken(API_MANAGE_LEADS, {
            method: 'POST',
            body: JSON.stringify({
                action: 'delete_lead',
                lead_id: leadId
            })
        });

        if (!res.ok) throw new Error(await res.text());

        showToast('Lead șters cu succes!');
        loadLeads();
    } catch (e) {
        showToast('Eroare la ștergerea lead-ului: ' + e.message, true);
    }
}
window.deleteLead = deleteLead;

