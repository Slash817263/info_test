/* ==================== ELEVI ==================== */
async function loadStudents() {
    try {
        const res = await fetchWithToken(`${API_MANAGE_STUDENTS}?action=list`);
        if (!res.ok) throw new Error();
        studentsData = await res.json();

        const loadingEl = document.getElementById('loading-students');
        if (loadingEl) loadingEl.style.display = 'none';

        if (studentsData.length === 0) {
            const emptyEl = document.getElementById('empty-students');
            if (emptyEl) emptyEl.style.display = 'block';
            const wrapEl = document.getElementById('wrapper-students');
            if (wrapEl) wrapEl.style.display = 'none';
        } else {
            const emptyEl = document.getElementById('empty-students');
            if (emptyEl) emptyEl.style.display = 'none';
            const wrapEl = document.getElementById('wrapper-students');
            if (wrapEl) wrapEl.style.display = 'block';
            renderStudents();
        }
    } catch (e) {
        const loadingEl = document.getElementById('loading-students');
        if (loadingEl) loadingEl.innerHTML = `<p style="color:var(--accent-red)">Eroare la încărcarea elevilor.</p>`;
    }
}

function getSubscriptionBadge(expiresAt) {
    if (!expiresAt) {
        return `<span style="background:rgba(124,106,255,0.15); color:var(--accent-purple); border:1px solid rgba(124,106,255,0.4); padding:2px 8px; border-radius:12px; font-size:11px; font-weight:700;">🟣 Nelimitat</span>`;
    }
    let exp;
    if (expiresAt.includes('/')) {
        const parts = expiresAt.split('/');
        if (parts.length === 3) {
            exp = new Date(`${parts[2]}-${parts[1]}-${parts[0]}T00:00:00Z`);
        } else {
            exp = new Date(expiresAt);
        }
    } else {
        exp = new Date(expiresAt);
    }

    if (isNaN(exp.getTime())) {
        return `<span style="color:var(--text-muted); font-size:11px;">-</span>`;
    }
    const diffMs = exp.getTime() - Date.now();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays <= 0) {
        return `<span style="background:rgba(239,68,68,0.2); color:#f87171; border:1px solid rgba(239,68,68,0.5); padding:2px 8px; border-radius:12px; font-size:11px; font-weight:700;">🔴 Expirat (${exp.toLocaleDateString('ro-RO')})</span>`;
    } else if (diffDays <= 5) {
        return `<span style="background:rgba(245,158,11,0.2); color:#fbbf24; border:1px solid rgba(245,158,11,0.5); padding:2px 8px; border-radius:12px; font-size:11px; font-weight:700;">⚠️ ${diffDays} zile rămase</span>`;
    } else {
        return `<span style="background:rgba(52,211,153,0.15); color:#34d399; border:1px solid rgba(52,211,153,0.4); padding:2px 8px; border-radius:12px; font-size:11px; font-weight:700;">🟢 Activ (${diffDays} zile)</span>`;
    }
}
window.getSubscriptionBadge = getSubscriptionBadge;

function renderStudents() {
    const tbody = document.getElementById('students-body');
    if (!tbody) return;

    const searchInput = document.getElementById('search-students-list');
    const searchVal = searchInput ? searchInput.value.toLowerCase().trim() : '';

    const filteredStudents = studentsData.filter(s => {
        if (!searchVal) return true;
        const u = s.username ? s.username.toLowerCase() : '';
        const p = s.phone_number ? s.phone_number.toLowerCase() : '';
        return u.includes(searchVal) || p.includes(searchVal);
    });

    if (filteredStudents.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; opacity:0.6; padding: 20px;">Nu s-au găsit elevi.</td></tr>';
        return;
    }

    const htmlArr = filteredStudents.map(s => {
        const dateStr = formatDate(s.created_at);
        const phoneStr = s.phone_number ? escapeHtml(s.phone_number) : '<span style="color:var(--accent-red); font-size:12px;">Nesetat</span>';
        const isHashed = s.is_password_hashed === true || (s.password && s.password.startsWith('$scrypt$'));
        const pwDisplay = isHashed
            ? '<span style="color:#34d399; font-size:11px; font-weight:700;">🔒 Securizată</span>'
            : (s.has_password ? '<span style="color:#fbbf24; font-size:11px; font-weight:700;">⚠️ Legacy</span>' : (s.password ? escapeHtml(s.password) : 'Nesetat'));
        const subBadge = getSubscriptionBadge(s.expires_at);

        let gdprBadge = '<span style="color:var(--text-muted); font-size:11px;">-</span>';
        if (s.gdpr_consent && (s.gdpr_consent.accepted === true || s.gdpr_consent.accepted === 'true')) {
            const cDate = s.gdpr_consent.consented_at ? formatDate(s.gdpr_consent.consented_at) : dateStr;
            const src = s.gdpr_consent.source || 'contract';
            const ver = s.gdpr_consent.policy_version || '1.0';
            const title = `Acord GDPR v${ver} (${src}) la data: ${cDate}`;
            gdprBadge = `<span title="${escapeHtml(title)}" style="background:rgba(16,185,129,0.15); color:#34d399; border:1px solid rgba(16,185,129,0.4); padding:2px 8px; border-radius:12px; font-size:11px; font-weight:700; cursor:help; white-space:nowrap;">🛡️ v${ver} (${cDate})</span>`;
        } else {
            gdprBadge = `<span style="background:rgba(239,68,68,0.15); color:#f87171; border:1px solid rgba(239,68,68,0.4); padding:2px 8px; border-radius:12px; font-size:11px; font-weight:700;">⚠️ Neconfirmat</span>`;
        }

        return `
                    <tr>
                        <td>${s.id}</td>
                        <td style="font-weight:600;">${escapeHtml(s.username)}</td>
                        <td>
                            ${phoneStr}
                            <button class="btn btn-secondary" style="padding: 2px 6px; font-size: 10px; margin-left: 6px;" onclick="promptEditPhoneById(${Number(s.id)})">✏️</button>
                        </td>
                        <td style="font-family: monospace; letter-spacing: 1px;">
                            <span id="pw-mask-${s.id}">••••••••</span>
                            <span id="pw-val-${s.id}" style="display:none; font-size:13px; font-weight:600; color:var(--accent-purple); letter-spacing:0;">${pwDisplay}</span>
                            <button class="btn btn-secondary" style="padding: 2px 6px; font-size: 10px; margin-left: 6px;" onclick="togglePassword(${s.id})">👁️</button>
                        </td>
                        <td>
                            ${subBadge}
                            <button class="btn btn-secondary" style="padding: 2px 6px; font-size: 10px; margin-left: 6px;" onclick="openSubscriptionModalById(${Number(s.id)})" title="Modifică Valabilitate">⏱️</button>
                        </td>
                        <td>${gdprBadge}</td>
                        <td style="color:var(--text-secondary); font-size:12px;">${dateStr}</td>
                        <td style="white-space: nowrap;">
                            <div style="display: inline-flex; align-items: center; gap: 6px;">
                                <button class="btn btn-secondary" style="padding: 6px 10px; font-size:12px;" onclick="promptResetPasswordById(${Number(s.id)})">🔑 Reset</button>
                                <button class="btn btn-secondary" style="padding: 6px 10px; font-size:12px; border-color: rgba(248,113,113,0.3); color: var(--accent-red);" onclick="deleteStudentById(${Number(s.id)})">Șterge</button>
                            </div>
                        </td>
                    </tr>
                `;
    });
    tbody.innerHTML = htmlArr.join('');
}

function togglePassword(id) {
    const mask = document.getElementById(`pw-mask-${id}`);
    const val = document.getElementById(`pw-val-${id}`);
    if (mask.style.display === 'none') {
        mask.style.display = 'inline';
        val.style.display = 'none';
    } else {
        mask.style.display = 'none';
        val.style.display = 'inline';
    }
}

function promptEditPhone(id, username, currentPhone) {
    document.getElementById('edit-phone-id').value = id;
    document.getElementById('edit-phone-username').value = username;
    document.getElementById('edit-phone-input').value = currentPhone;
    document.getElementById('modal-phone').style.display = 'flex';
}

function closePhoneModal() {
    document.getElementById('modal-phone').style.display = 'none';
}

async function handleEditPhoneSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('edit-phone-id').value;
    const username = document.getElementById('edit-phone-username').value;
    const newPhone = document.getElementById('edit-phone-input').value;

    try {
        const res = await fetchWithToken('/.netlify/functions/update-phone', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ student_id: id, username: username, phone_number: newPhone.trim() })
        });

        if (!res.ok) {
            const data = await res.json();
            throw new Error(data.error || 'Eroare la actualizarea numărului.');
        }

        // Close modal and refresh
        closePhoneModal();
        loadStudents();
    } catch (error) {
        showToast('Eroare: ' + error.message, true);
    }
}

/* ==================== SUBSCRIPTION MODAL (VALABILITATE) ==================== */
function formatSubDateEuropean(d) {
    if (!d || isNaN(d.getTime())) return '';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
}

function openSubscriptionModal(id, username, currentExpiresAt) {
    document.getElementById('sub-student-id').value = id;
    document.getElementById('sub-student-name').value = username;
    const dateInput = document.getElementById('sub-exact-date');
    if (currentExpiresAt) {
        let d;
        if (currentExpiresAt.includes('/')) {
            const parts = currentExpiresAt.split('/');
            if (parts.length === 3) {
                d = new Date(`${parts[2]}-${parts[1]}-${parts[0]}T00:00:00Z`);
            } else {
                d = new Date(currentExpiresAt);
            }
        } else {
            d = new Date(currentExpiresAt);
        }
        dateInput.value = formatSubDateEuropean(d);
    } else {
        dateInput.value = '';
    }
    document.getElementById('modal-subscription').style.display = 'flex';
}
window.openSubscriptionModal = openSubscriptionModal;

function closeSubscriptionModal() {
    document.getElementById('modal-subscription').style.display = 'none';
}
window.closeSubscriptionModal = closeSubscriptionModal;

function setSubDuration(days) {
    const targetDate = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    document.getElementById('sub-exact-date').value = formatSubDateEuropean(targetDate);
}
window.setSubDuration = setSubDuration;

function setSubUnlimited() {
    document.getElementById('sub-exact-date').value = '';
}
window.setSubUnlimited = setSubUnlimited;

async function handleEditSubscriptionSubmit(e) {
    e.preventDefault();
    const id = document.getElementById('sub-student-id').value;
    const dateVal = document.getElementById('sub-exact-date').value;
    const btn = document.getElementById('btn-save-sub');

    btn.disabled = true;
    btn.textContent = 'Se salvează...';

    let expiresAtIso = null;
    if (dateVal && dateVal.trim()) {
        const trimmed = dateVal.trim();
        let day, month, year;

        if (trimmed.includes('/')) {
            const parts = trimmed.split('/');
            if (parts.length === 3) {
                day = parseInt(parts[0], 10);
                month = parseInt(parts[1], 10) - 1;
                year = parseInt(parts[2], 10);
            }
        } else if (trimmed.includes('.')) {
            const parts = trimmed.split('.');
            if (parts.length === 3) {
                day = parseInt(parts[0], 10);
                month = parseInt(parts[1], 10) - 1;
                year = parseInt(parts[2], 10);
            }
        } else if (trimmed.includes('-')) {
            const parts = trimmed.split('-');
            if (parts.length === 3) {
                if (parts[0].length === 4) {
                    year = parseInt(parts[0], 10);
                    month = parseInt(parts[1], 10) - 1;
                    day = parseInt(parts[2], 10);
                } else {
                    day = parseInt(parts[0], 10);
                    month = parseInt(parts[1], 10) - 1;
                    year = parseInt(parts[2], 10);
                }
            }
        }

        if (day >= 1 && day <= 31 && !isNaN(month) && month >= 0 && month <= 11 && year >= 2020 && year <= 2100) {
            // Set expiration to 23:59:59 local/UTC
            const dateObj = new Date(year, month, day, 23, 59, 59);
            if (!isNaN(dateObj.getTime())) {
                expiresAtIso = dateObj.toISOString();
            } else {
                showToast('Data introdusă este invalidă!', true);
                btn.disabled = false;
                btn.textContent = 'Salvează Valabilitatea';
                return;
            }
        } else {
            showToast('Format dată invalid! Folosiți zz/ll/aaaa (ex: 25/09/2026)', true);
            btn.disabled = false;
            btn.textContent = 'Salvează Valabilitatea';
            return;
        }
    }

    try {
        const res = await fetchWithToken(API_MANAGE_STUDENTS, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'update_expiration',
                id: id,
                expires_at: expiresAtIso
            })
        });

        if (!res.ok) {
            const data = await res.json();
            throw new Error(data.error || 'Eroare la actualizarea abonamentului');
        }

        showToast('Valabilitate actualizată cu succes!');
        closeSubscriptionModal();
        loadStudents();
    } catch (err) {
        showToast(err.message, true);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Salvează Valabilitatea';
    }
}
window.handleEditSubscriptionSubmit = handleEditSubscriptionSubmit;

async function promptResetPassword(id, username) {
    const newPassword = prompt(`Introduceți o nouă parolă pentru ${username}:`);
    if (!newPassword || newPassword.trim() === '') return;

    try {
        const res = await fetchWithToken(API_MANAGE_STUDENTS, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'reset_password', id, new_password: newPassword.trim() })
        });

        if (!res.ok) {
            const data = await res.json();
            throw new Error(data.error || 'Eroare la resetare');
        }
        showToast(`Parola pentru ${username} a fost resetată!`);
        loadStudents();
    } catch (err) {
        showToast(err.message, true);
    }
}

function openStudentModal() {
    document.getElementById('new-student-username').value = '';
    document.getElementById('new-student-password').value = Math.random().toString(36).slice(-8);
    const phoneEl = document.getElementById('new-student-phone');
    if (phoneEl) phoneEl.value = '';
    const durEl = document.getElementById('new-student-duration');
    if (durEl) durEl.value = '30';
    document.getElementById('modal-student').style.display = 'flex';
}

function closeStudentModal() {
    document.getElementById('modal-student').style.display = 'none';
}

async function handleCreateStudent(e) {
    e.preventDefault();
    const btn = document.getElementById('btn-save-student');
    btn.disabled = true;
    btn.textContent = 'Se creează...';

    const username = document.getElementById('new-student-username').value.trim();
    const password = document.getElementById('new-student-password').value.trim();
    const phone = document.getElementById('new-student-phone') ? document.getElementById('new-student-phone').value.trim() : null;
    const duration = document.getElementById('new-student-duration') ? document.getElementById('new-student-duration').value : '30';

    let expiresAt = null;
    if (duration !== 'unlimited') {
        const days = parseInt(duration) || 30;
        expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
    }

    try {
        const res = await fetchWithToken(API_MANAGE_STUDENTS, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                action: 'create',
                username,
                password,
                phone_number: phone || null,
                expires_at: expiresAt
            })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Eroare la creare');

        showToast('Cont creat cu succes!');
        closeStudentModal();
        loadStudents();
    } catch (err) {
        showToast(err.message, true);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Creează Cont';
    }
}

async function deleteStudent(id, username) {
    if (!confirm(`Sigur dorești să ștergi elevul ${username}? Vor fi șterse definitiv TOATE datele acestuia (contul de elev, rezultatele din teste și temele asignate), conform dreptului GDPR de ștergere.`)) return;

    try {
        const res = await fetchWithToken(`${API_MANAGE_STUDENTS}?id=${encodeURIComponent(id)}`, {
            method: 'DELETE'
        });

        if (!res.ok) throw new Error();
        showToast('Elevul și toate datele asociate au fost șterse complet!');
        loadStudents();
    } catch (err) {
        showToast('Eroare la ștergerea elevului', true);
    }
}

function promptEditPhoneById(id) {
    const s = (studentsData || []).find(x => Number(x.id) === Number(id));
    if (!s) return;
    promptEditPhone(s.id, s.username || '', s.phone_number || '');
}
function openSubscriptionModalById(id) {
    const s = (studentsData || []).find(x => Number(x.id) === Number(id));
    if (!s) return;
    openSubscriptionModal(s.id, s.username || '', s.expires_at || '');
}
function promptResetPasswordById(id) {
    const s = (studentsData || []).find(x => Number(x.id) === Number(id));
    if (!s) return;
    promptResetPassword(s.id, s.username || '');
}
function deleteStudentById(id) {
    const s = (studentsData || []).find(x => Number(x.id) === Number(id));
    if (!s) return;
    deleteStudent(s.id, s.username || '');
}
window.promptEditPhoneById = promptEditPhoneById;
window.openSubscriptionModalById = openSubscriptionModalById;
window.promptResetPasswordById = promptResetPasswordById;
window.deleteStudentById = deleteStudentById;



