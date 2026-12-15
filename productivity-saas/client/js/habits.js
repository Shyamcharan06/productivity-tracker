/* =========================================================================
   habits.js: the Track page. Everything in life you want to keep an eye on:
   yes/no habits (Exercise), numbers with an optional goal (Sleep 7 h,
   Spending at most ₹500) and 1-5 ratings (Mood). Full history, backfill,
   streaks for anything with a target, grouped by part of life.
   ========================================================================= */

const HABIT_COLORS = ['#8b5cf6', '#6366f1', '#3b82f6', '#06b6d4', '#10b981', '#84cc16', '#f59e0b', '#ef4444', '#ec4899'];
const HEATMAP_WEEKS = 17;

function habitDoneOn(habit, dateStr) {
    return (habit.completions || []).includes(dateStr);
}

function habitWeekCount(habit, ref = todayStr()) {
    const start = weekStartStr(ref);
    return (habit.completions || []).filter(d => d >= start && d <= ref).length;
}

// Completion rate over the last 30 days, measured against the habit's own target
function habitRate30(habit) {
    const today = todayStr();
    const from = addDaysStr(today, -29);
    // Start from creation, or earlier if days were filled in afterwards
    let start = getLocalDateStr(new Date(habit.createdAt));
    const first = [(habit.completions || [])[0], ...Object.keys(habit.values || {})].filter(Boolean).sort()[0];
    if (first && first < start) start = first;
    if (start < from) start = from;
    const days = Math.max(1, Math.round((new Date(today) - new Date(start)) / 86400000) + 1);
    const done = (habit.completions || []).filter(d => d >= start && d <= today).length;
    const expected = habit.targetPerWeek >= 7 ? days : Math.max(1, days * habit.targetPerWeek / 7);
    return Math.min(100, Math.round(done / expected * 100));
}

function habitHeatmapHtml(habit) {
    const today = todayStr();
    const start = addDaysStr(weekStartStr(today), -7 * (HEATMAP_WEEKS - 1));
    const set = new Set(habit.completions || []);
    let cells = '';
    for (let w = 0; w < HEATMAP_WEEKS; w++) {
        for (let d = 0; d < 7; d++) {
            const ds = addDaysStr(start, w * 7 + d);
            const future = ds > today;
            const on = set.has(ds);
            cells += `<div class="hh-cell ${on ? 'on' : ''} ${future ? 'future' : ''} ${ds === today ? 'today' : ''}"
                style="grid-column:${w + 1};grid-row:${d + 1}" title="${ds}${on ? ' (done)' : ''}"></div>`;
        }
    }
    return `<div class="habit-heatmap" style="--habit-color:${esc(habit.color)}">${cells}</div>`;
}

// ---------- Tracker types: habits, numbers, ratings ----------

const TRACKER_AREAS = {
    health: { label: 'Health', icon: 'heart' },
    mind: { label: 'Mind', icon: 'leaf' },
    growth: { label: 'Study & work', icon: 'book' },
    money: { label: 'Money', icon: 'wallet' },
    people: { label: 'People', icon: 'users' },
    other: { label: 'Other', icon: 'circle' }
};
const SCALE_LABELS = ['Very low', 'Low', 'Okay', 'Good', 'Great'];

// One-click starting points covering the main parts of life
const TRACKER_TEMPLATES = [
    { icon: 'moon', name: 'Sleep', kind: 'number', unit: 'h', goal: 7, goalType: 'atLeast', area: 'health', color: '#6366f1' },
    { icon: 'droplet', name: 'Water', kind: 'number', unit: 'glasses', goal: 8, goalType: 'atLeast', area: 'health', color: '#06b6d4' },
    { icon: 'activity', name: 'Exercise', kind: 'check', targetPerWeek: 4, area: 'health', color: '#10b981' },
    { icon: 'smile', name: 'Mood', kind: 'scale', area: 'mind', color: '#f59e0b' },
    { icon: 'zap', name: 'Energy', kind: 'scale', area: 'mind', color: '#84cc16' },
    { icon: 'leaf', name: 'Meditate', kind: 'check', targetPerWeek: 7, area: 'mind', color: '#8b5cf6' },
    { icon: 'phone', name: 'Screen time', kind: 'number', unit: 'h', goal: 3, goalType: 'atMost', area: 'mind', color: '#ef4444' },
    { icon: 'book', name: 'Reading', kind: 'number', unit: 'pages', goal: 10, goalType: 'atLeast', area: 'growth', color: '#3b82f6' },
    { icon: 'wallet', name: 'Spending', kind: 'number', unit: '₹', goal: 500, goalType: 'atMost', area: 'money', color: '#ec4899' },
    { icon: 'call', name: 'Called family or friends', kind: 'check', targetPerWeek: 2, area: 'people', color: '#f59e0b' }
];

// Grouped by part of life (Health, Mind, ...), oldest first within each
function sortedTrackers() {
    const order = Object.keys(TRACKER_AREAS);
    return [...habits].sort((a, b) =>
        order.indexOf(a.area || 'other') - order.indexOf(b.area || 'other') ||
        String(a.createdAt).localeCompare(String(b.createdAt)));
}

function trackerHasTarget(h) {
    return h.kind === 'check' || !h.kind || (h.kind === 'number' && h.goal !== null && h.goal !== undefined);
}

function trackerValue(h, dateStr) {
    const v = h.values ? h.values[dateStr] : undefined;
    return v === undefined || v === null ? null : v;
}

function trackerMeetsGoal(h, v) {
    if (h.kind !== 'number' || v === null || h.goal === null || h.goal === undefined) return false;
    return h.goalType === 'atMost' ? v <= h.goal : v >= h.goal;
}

function fmtNum(n) {
    return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

function formatTrackerValue(h, v, { short = false } = {}) {
    if (v === null) return '';
    if (h.kind === 'scale') return short ? String(v) : `${v}/5`;
    if (short) return fmtNum(v);
    return h.unit === '₹' || h.unit === '$' ? `${h.unit}${fmtNum(v)}` : `${fmtNum(v)}${h.unit ? ' ' + h.unit : ''}`;
}

function trackerGoalText(h) {
    if (h.kind === 'scale') return 'Rate 1–5 each day';
    if (h.kind === 'number') {
        if (h.goal === null || h.goal === undefined) return 'Just recording';
        const often = h.targetPerWeek >= 7 ? 'a day' : `a day, ${h.targetPerWeek}× per week`;
        return `Goal: ${h.goalType === 'atMost' ? 'at most' : 'at least'} ${formatTrackerValue(h, h.goal)} ${often}`;
    }
    return h.targetPerWeek >= 7 ? 'Every day' : `${h.targetPerWeek}× per week · ${habitWeekCount(h)}/${h.targetPerWeek} this week`;
}

// Average of the values recorded over the last n days (null if none)
function trackerAverage(h, n = 7) {
    const today = todayStr();
    const vals = Array.from({ length: n }, (_, i) => trackerValue(h, addDaysStr(today, -i))).filter(v => v !== null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

// The input for one day's value: a number box, or 1-5 buttons for ratings
function trackerInputHtml(h, dateStr, { compact = false } = {}) {
    const v = trackerValue(h, dateStr);
    if (h.kind === 'scale') {
        return `<div class="scale-input ${compact ? 'compact' : ''}" role="group" aria-label="${esc(h.name)} rating">
            ${SCALE_LABELS.map((label, i) => `<button class="scale-btn ${v === i + 1 ? 'on' : ''}" aria-pressed="${v === i + 1}"
                title="${i + 1}/5 · ${label}" onclick="setTrackerValue('${h._id}', '${dateStr}', ${v === i + 1 ? 'null' : i + 1})">${i + 1}</button>`).join('')}
        </div>`;
    }
    return `<label class="value-input ${compact ? 'compact' : ''} ${trackerMeetsGoal(h, v) ? 'met' : ''}">
        <input type="number" step="any" inputmode="decimal" class="input" value="${v === null ? '' : v}" placeholder="–"
            aria-label="${esc(h.name)}${h.unit ? ' in ' + esc(h.unit) : ''}"
            onchange="setTrackerValue('${h._id}', '${dateStr}', this.value)" onkeydown="if(event.key==='Enter') this.blur()">
        ${h.unit ? `<span>${esc(h.unit)}</span>` : ''}
    </label>`;
}

// Last 30 days of values as small bars (goal-met days in full colour)
function trackerBarsHtml(h) {
    const today = todayStr();
    const days = Array.from({ length: 30 }, (_, i) => addDaysStr(today, i - 29));
    const vals = days.map(d => trackerValue(h, d));
    const nums = vals.filter(v => v !== null);
    const max = h.kind === 'scale' ? 5 : Math.max(...nums, h.goal || 0, 1);
    const goalLine = h.kind === 'number' && h.goal !== null && h.goal !== undefined && max > 0
        ? `<i class="tb-goal" style="bottom:${h.goal / max * 100}%" title="Goal"></i>` : '';
    return `<div class="tracker-bars" aria-label="Last 30 days">${goalLine}${days.map((d, i) => {
        const v = vals[i];
        return `<span class="${v === null ? 'empty' : trackerHasTarget(h) && !trackerMeetsGoal(h, v) ? 'miss' : ''}"
            style="height:${v === null ? 0 : Math.max(4, Math.abs(v) / max * 100)}%"
            title="${new Date(d + 'T12:00:00').toDateString()}: ${v === null ? 'nothing recorded' : formatTrackerValue(h, v)}"></span>`;
    }).join('')}</div>`;
}

function trackerCardHtml(h, today, last7) {
    const target = trackerHasTarget(h);
    const unit = h.targetPerWeek >= 7 ? 'day' : 'week';
    const rate = target ? habitRate30(h) : 0;

    const head = `
        <div class="habit-head">
            <span class="habit-dot"></span>
            <div class="habit-name" title="${esc(h.description)}">${esc(h.name)}</div>
            <span class="area-tag" title="${TRACKER_AREAS[h.area || 'other'].label}">${icon(TRACKER_AREAS[h.area || 'other'].icon)}</span>
            <button class="icon-btn" title="Edit" aria-label="Edit ${esc(h.name)}" onclick="openHabitModal('${h._id}')">${icon('pencil')}</button>
        </div>
        <div class="habit-target">${trackerGoalText(h)}</div>`;

    const stats = target ? `
        <div class="habit-streak">
            <div class="streak-display">${h.streak || 0}<small> ${unit}${h.streak === 1 ? '' : 's'}</small></div>
            <div class="habit-sub">${icon('flame')} streak · best ${h.longestStreak || 0}</div>
        </div>
        <div class="habit-rate" title="Days you hit it over the last 30, against your target">
            <div class="rate-ring" style="--p:${rate}"><span>${rate}%</span></div>
            <div class="habit-sub">30 days</div>
        </div>` : `
        <div class="habit-streak">
            <div class="streak-display">${trackerAverage(h) === null ? '–' : h.kind === 'scale' ? fmtNum(trackerAverage(h)) : formatTrackerValue(h, Math.round(trackerAverage(h) * 10) / 10)}</div>
            <div class="habit-sub">7-day average</div>
        </div>`;

    if (!h.kind || h.kind === 'check') {
        const doneToday = habitDoneOn(h, today);
        return `
        <div class="card habit-card" style="--habit-color:${esc(h.color)}">
            ${head}
            <div class="habit-body">
                <button class="habit-check ${doneToday ? 'done' : ''}" aria-pressed="${doneToday}"
                        title="${doneToday ? 'Undo today' : 'Mark done for today'}"
                        onclick="toggleHabitDate('${h._id}', '${today}')">${doneToday ? icon('check') : ''}</button>
                ${stats}
            </div>
            <div class="habit-week">
                ${last7.map(ds => {
                    const on = habitDoneOn(h, ds);
                    const label = new Date(ds + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' });
                    return `<button class="week-dot ${on ? 'on' : ''} ${ds === today ? 'today' : ''}"
                        title="${new Date(ds + 'T12:00:00').toDateString()}: click to ${on ? 'undo' : 'mark done'}"
                        onclick="toggleHabitDate('${h._id}', '${ds}')"><span>${label}</span></button>`;
                }).join('')}
            </div>
            ${habitHeatmapHtml(h)}
        </div>`;
    }

    return `
        <div class="card habit-card" style="--habit-color:${esc(h.color)}">
            ${head}
            <div class="habit-body tracker-body">
                <div class="tracker-today"><small>Today</small>${trackerInputHtml(h, today)}</div>
                ${stats}
            </div>
            <div class="habit-week">
                ${last7.map(ds => {
                    const v = trackerValue(h, ds);
                    const on = v !== null && (!target || trackerMeetsGoal(h, v));
                    const day = new Date(ds + 'T12:00:00');
                    return `<button class="week-dot value-dot ${h.kind === 'scale' && v !== null ? 'face' : ''} ${on ? 'on' : ''} ${v !== null && !on ? 'logged' : ''} ${ds === today ? 'today' : ''}"
                        title="${day.toDateString()}: ${v === null ? 'nothing recorded' : formatTrackerValue(h, v)}. Click to edit"
                        onclick="openValueModal('${h._id}', '${ds}')"><span>${v === null ? day.toLocaleDateString(undefined, { weekday: 'narrow' }) : esc(formatTrackerValue(h, v, { short: true }))}</span></button>`;
                }).join('')}
            </div>
            ${trackerBarsHtml(h)}
        </div>`;
}

function renderHabits() {
    const el = document.getElementById('habitsList');
    if (!el) return;

    // Templates you haven't added yet
    const have = new Set(habits.map(h => h.name.toLowerCase()));
    const tplEl = document.getElementById('trackerTemplates');
    if (tplEl) {
        const left = TRACKER_TEMPLATES.filter(t => !have.has(t.name.toLowerCase()));
        tplEl.innerHTML = left.map(t => `
            <button class="tpl-chip" onclick="addTrackerTemplate('${t.name}')" title="Add ${t.name}">${icon(t.icon)}${t.name}</button>`).join('');
    }

    if (!habits.length) {
        el.innerHTML = `<div class="empty-state">
            <div class="empty-icon">${icon('track')}</div>Nothing tracked yet.<br>
            <small>Pick a few things above (sleep, mood, money, exercise) or make your own. Start with 2 or 3.</small></div>`;
        return;
    }

    const today = todayStr();
    const last7 = Array.from({ length: 7 }, (_, i) => addDaysStr(today, i - 6));
    el.innerHTML = `<div class="grid-3">${sortedTrackers().map(h => trackerCardHtml(h, today, last7)).join('')}</div>`;
}

async function setTrackerValue(id, dateStr, raw) {
    const h = habits.find(x => x._id === id);
    if (!h) return;
    const value = raw === null || raw === '' ? null : Number(raw);
    if (value !== null && !Number.isFinite(value)) { toast('Please enter a number', 'error'); return; }

    const before = { ...(h.values || {}) };
    const wasMet = (h.completions || []).includes(dateStr);
    h.values = { ...before };
    if (value === null) delete h.values[dateStr]; else h.values[dateStr] = value;
    renderHabitViews();

    try {
        const data = await apiCall(`/habits/${id}/value`, {
            method: 'PUT',
            body: JSON.stringify({ date: dateStr, value })
        });
        Object.assign(h, data.habit);
        renderHabitViews();
        if (data.met && !wasMet && dateStr === todayStr()) {
            toast([3, 7, 14, 21, 30, 50, 100, 365].includes(h.streak)
                ? `${h.streak}-${h.targetPerWeek >= 7 ? 'day' : 'week'} streak on “${h.name}”`
                : `${h.name}: goal hit for today`, 'success');
        }
    } catch (err) {
        h.values = before;
        renderHabitViews();
        toast('Could not save: ' + err.message, 'error');
    }
}

// Edit a past day's value from the 7-day row
function openValueModal(id, dateStr) {
    const h = habits.find(x => x._id === id);
    if (!h) return;
    const v = trackerValue(h, dateStr);
    const day = new Date(dateStr + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    openModal(`
        <div class="modal-header">${esc(h.name)} · ${day}</div>
        ${h.kind === 'scale' ? `
            <div class="scale-input big">${SCALE_LABELS.map((label, i) => `
                <button class="scale-btn ${v === i + 1 ? 'on' : ''}" onclick="closeModal(); setTrackerValue('${id}', '${dateStr}', ${i + 1})">${i + 1}<small>${label}</small></button>`).join('')}
            </div>` : `
            <form class="task-modal-form" onsubmit="event.preventDefault(); const x = document.getElementById('vmValue').value; closeModal(); setTrackerValue('${id}', '${dateStr}', x)">
                <label class="value-input big"><input type="number" step="any" inputmode="decimal" class="input" id="vmValue" value="${v === null ? '' : v}" autofocus>
                    ${h.unit ? `<span>${esc(h.unit)}</span>` : ''}</label>
                <div class="modal-actions">
                    <span style="flex:1"></span>
                    <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                    <button type="submit" class="btn">Save</button>
                </div>
            </form>`}
        ${v !== null ? `<button class="link-btn" onclick="closeModal(); setTrackerValue('${id}', '${dateStr}', null)">Clear this day</button>` : ''}`);
    setTimeout(() => document.getElementById('vmValue')?.focus(), 50);
}

async function toggleHabitDate(id, dateStr) {
    const habit = habits.find(h => h._id === id);
    if (!habit) return;

    // Optimistic update so the click feels instant
    const before = [...(habit.completions || [])];
    habit.completions = habitDoneOn(habit, dateStr)
        ? before.filter(d => d !== dateStr)
        : [...before, dateStr].sort();
    renderHabitViews();

    try {
        const data = await apiCall(`/habits/${id}/toggle`, {
            method: 'POST',
            body: JSON.stringify({ date: dateStr })
        });
        Object.assign(habit, data.habit);
        renderHabitViews();
        if (data.done && [3, 7, 14, 21, 30, 50, 100, 365].includes(habit.streak) && dateStr === todayStr()) {
            toast(`${habit.streak}-${habit.targetPerWeek >= 7 ? 'day' : 'week'} streak on “${habit.name}”`, 'success');
        }
    } catch (err) {
        habit.completions = before;
        renderHabitViews();
        toast('Failed to update habit: ' + err.message, 'error');
    }
}

// Kept for anything still calling the old name
function completeHabit(id) {
    return toggleHabitDate(id, todayStr());
}

function renderHabitViews() {
    // Don't redraw under someone typing a value; catch up when they leave the box
    const a = document.activeElement;
    if (a && a.tagName === 'INPUT' && a.closest('#habitsList')) {
        a.addEventListener('blur', () => setTimeout(renderHabitViews, 0), { once: true });
        if (currentPage() === 'home') renderHome();
        return;
    }
    if (currentPage() === 'habits') renderHabits();
    if (currentPage() === 'home') renderHome();
}

function colorSwatches(name, current) {
    return `<div class="swatches">${HABIT_COLORS.map(c => `
        <label class="swatch" style="--c:${c}">
            <input type="radio" name="${name}" value="${c}" ${c === current ? 'checked' : ''}><span></span>
        </label>`).join('')}</div>`;
}

function targetOptions(current = 7) {
    return [7, 6, 5, 4, 3, 2, 1].map(n =>
        `<option value="${n}" ${n === current ? 'selected' : ''}>${n === 7 ? 'Every day' : `${n}× per week`}</option>`).join('');
}

function openHabitModal(id, preset = {}) {
    const h = id ? habits.find(x => x._id === id) : null;
    const v = h || { kind: 'check', targetPerWeek: 7, area: 'other', goalType: 'atLeast', ...preset };
    const kind = v.kind || 'check';
    const kindLabels = { check: `${icon('check')}Yes / no`, number: `${icon('hash')}Number`, scale: `${icon('sliders')}Rating 1–5` };
    openModal(`
        <div class="modal-header">${h ? 'Edit tracker' : 'New tracker'}</div>
        <form class="task-modal-form" id="trackerForm" data-kind="${kind}" onsubmit="event.preventDefault(); saveHabitModal(${h ? `'${h._id}'` : 'null'})">
            ${h ? '' : `<div class="kind-picker" role="radiogroup" aria-label="Type">
                ${Object.entries(kindLabels).map(([k, label]) => `
                    <label><input type="radio" name="hmKind" value="${k}" ${k === kind ? 'checked' : ''}
                        onchange="document.getElementById('trackerForm').dataset.kind = this.value"><span>${label}</span></label>`).join('')}
            </div>`}
            <input class="input" id="hmName" placeholder="e.g. Sleep, Mood, Gym, Spending" value="${esc(v.name || '')}" required maxlength="80">
            <div class="only-number grid-cols-3">
                <label>Unit<input class="input" id="hmUnit" placeholder="h, km, ₹" value="${esc(v.unit || '')}" maxlength="20"></label>
                <label>Daily goal<select class="input" id="hmGoalType">
                    <option value="atLeast" ${v.goalType !== 'atMost' ? 'selected' : ''}>At least</option>
                    <option value="atMost" ${v.goalType === 'atMost' ? 'selected' : ''}>At most</option>
                </select></label>
                <label>&nbsp;<input class="input" id="hmGoal" type="number" step="any" placeholder="none" value="${v.goal ?? ''}"></label>
            </div>
            <label class="not-scale">How often<select class="input" id="hmTarget">${targetOptions(v.targetPerWeek || 7)}</select></label>
            <label>Part of life<select class="input" id="hmArea">${Object.entries(TRACKER_AREAS).map(([k, a]) =>
                `<option value="${k}" ${k === (v.area || 'other') ? 'selected' : ''}>${a.icon} ${a.label}</option>`).join('')}</select></label>
            <input class="input" id="hmDescription" placeholder="Why does this matter to you? (optional)" value="${esc(v.description || '')}" maxlength="300">
            <label>Colour</label>
            ${colorSwatches('hmColor', v.color || HABIT_COLORS[habits.length % HABIT_COLORS.length])}
            <p class="hint only-number">Leave the goal empty to just record it, like weight or hours worked.</p>
            <div class="modal-actions">
                ${h ? `<button type="button" class="btn btn-danger" onclick="deleteHabit('${h._id}')">Delete</button>` : ''}
                <span style="flex:1"></span>
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                <button type="submit" class="btn">${h ? 'Save' : 'Start tracking'}</button>
            </div>
        </form>`);
    setTimeout(() => document.getElementById('hmName')?.focus(), 50);
}

async function saveHabitModal(id) {
    const name = document.getElementById('hmName').value.trim();
    if (!name) { toast('Please enter a name', 'error'); return; }
    const kind = id ? habits.find(h => h._id === id)?.kind || 'check' : document.querySelector('input[name="hmKind"]:checked')?.value || 'check';
    const goalRaw = document.getElementById('hmGoal').value.trim();
    const payload = {
        name,
        description: document.getElementById('hmDescription').value.trim(),
        targetPerWeek: kind === 'scale' ? 7 : Number(document.getElementById('hmTarget').value),
        area: document.getElementById('hmArea').value,
        color: document.querySelector('input[name="hmColor"]:checked')?.value
    };
    if (kind === 'number') {
        payload.unit = document.getElementById('hmUnit').value.trim();
        payload.goal = goalRaw === '' ? null : Number(goalRaw);
        payload.goalType = document.getElementById('hmGoalType').value;
    }
    await saveTracker(id, id ? payload : { ...payload, kind });
}

async function saveTracker(id, payload) {
    try {
        if (id) {
            const data = await apiCall(`/habits/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
            Object.assign(habits.find(h => h._id === id), data.habit);
        } else {
            const data = await apiCall('/habits', { method: 'POST', body: JSON.stringify(payload) });
            habits.unshift(data.habit);
        }
        closeModal();
        renderHabitViews();
        toast(id ? 'Saved' : `Now tracking “${payload.name}”`);
    } catch (err) {
        toast('Could not save: ' + err.message, 'error');
    }
}

// One click on a template chip
function addTrackerTemplate(name) {
    const t = TRACKER_TEMPLATES.find(x => x.name === name);
    if (!t) return;
    const { icon, ...payload } = t;
    saveTracker(null, payload);
}

async function deleteHabit(id) {
    const h = habits.find(x => x._id === id);
    if (!h || !confirm(`Delete “${h.name}” and its whole history?`)) return;
    try {
        await apiCall(`/habits/${id}`, { method: 'DELETE' });
        habits = habits.filter(x => x._id !== id);
        closeModal();
        renderHabitViews();
        toast('Tracker deleted', 'info');
    } catch (err) {
        toast('Could not delete: ' + err.message, 'error');
    }
}
