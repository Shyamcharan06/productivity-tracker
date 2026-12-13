/* =========================================================================
   habits.js: habit tracking with full history: check in / undo, backfill
   recent days, weekly targets, per-habit heatmap and completion rates.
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
    const created = getLocalDateStr(new Date(habit.createdAt));
    const start = created > from ? created : from;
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
                style="grid-column:${w + 1};grid-row:${d + 1}" title="${ds}${on ? ' ✓' : ''}"></div>`;
        }
    }
    return `<div class="habit-heatmap" style="--habit-color:${esc(habit.color)}">${cells}</div>`;
}

function renderHabits() {
    const el = document.getElementById('habitsList');
    if (!el) return;

    if (!habits.length) {
        el.innerHTML = `<div class="empty-state" style="grid-column: 1/-1;">
            <div class="empty-icon">🌱</div>No habits yet.<br><small>Start small: “Drink water”, “Read 10 pages”, “Walk 20 min”.</small></div>`;
        return;
    }

    const today = todayStr();
    const last7 = Array.from({ length: 7 }, (_, i) => addDaysStr(today, i - 6));

    el.innerHTML = habits.map(h => {
        const daily = h.targetPerWeek >= 7;
        const doneToday = habitDoneOn(h, today);
        const weekCount = habitWeekCount(h);
        const unit = daily ? 'day' : 'week';

        return `
        <div class="card habit-card" style="--habit-color:${esc(h.color)}">
            <div class="habit-head">
                <span class="habit-dot"></span>
                <div class="habit-name" title="${esc(h.description)}">${esc(h.name)}</div>
                <button class="icon-btn" title="Edit habit" onclick="openHabitModal('${h._id}')">✎</button>
            </div>
            <div class="habit-target">${daily ? 'Every day' : `${h.targetPerWeek}× per week · ${weekCount}/${h.targetPerWeek} this week`}</div>

            <div class="habit-body">
                <button class="habit-check ${doneToday ? 'done' : ''}" aria-pressed="${doneToday}"
                        title="${doneToday ? 'Undo today' : 'Mark done for today'}"
                        onclick="toggleHabitDate('${h._id}', '${today}')">${doneToday ? '✓' : ''}</button>
                <div class="habit-streak">
                    <div class="streak-display">${h.streak || 0}<small> ${unit}${h.streak === 1 ? '' : 's'}</small></div>
                    <div class="habit-sub">🔥 streak · best ${h.longestStreak || 0}</div>
                </div>
                <div class="habit-rate" title="Completion over the last 30 days, against your target">
                    <div class="rate-ring" style="--p:${habitRate30(h)}"><span>${habitRate30(h)}%</span></div>
                    <div class="habit-sub">30 days</div>
                </div>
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
    }).join('');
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
            toast(`🔥 ${habit.streak}-${habit.targetPerWeek >= 7 ? 'day' : 'week'} streak on “${habit.name}”!`, 'success');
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
    if (currentPage() === 'habits') renderHabits();
    if (currentPage() === 'home') renderHome();
    if (currentPage() === 'calendar') renderCalendar();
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

function openHabitModal(id) {
    const h = id ? habits.find(x => x._id === id) : null;
    openModal(`
        <div class="modal-header">${h ? 'Edit habit' : 'New habit'}</div>
        <form class="task-modal-form" onsubmit="event.preventDefault(); saveHabitModal(${h ? `'${h._id}'` : 'null'})">
            <input class="input" id="hmName" placeholder="e.g. Read 10 pages" value="${h ? esc(h.name) : ''}" required maxlength="80">
            <input class="input" id="hmDescription" placeholder="Why does this matter to you? (optional)" value="${h ? esc(h.description) : ''}" maxlength="300">
            <label>How often<select class="input" id="hmTarget">${targetOptions(h?.targetPerWeek || 7)}</select></label>
            <label>Colour</label>
            ${colorSwatches('hmColor', h?.color || HABIT_COLORS[habits.length % HABIT_COLORS.length])}
            <div class="modal-actions">
                ${h ? `<button type="button" class="btn btn-danger" onclick="deleteHabit('${h._id}')">Delete</button>` : ''}
                <span style="flex:1"></span>
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                <button type="submit" class="btn">${h ? 'Save' : 'Add habit'}</button>
            </div>
        </form>`);
}

async function saveHabitModal(id) {
    const name = document.getElementById('hmName').value.trim();
    if (!name) { toast('Please enter a habit name', 'error'); return; }
    const payload = {
        name,
        description: document.getElementById('hmDescription').value.trim(),
        targetPerWeek: Number(document.getElementById('hmTarget').value),
        color: document.querySelector('input[name="hmColor"]:checked')?.value
    };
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
        toast(id ? 'Habit saved' : 'Habit added');
    } catch (err) {
        toast('Failed to save habit: ' + err.message, 'error');
    }
}

// Inline add form on the Habits page
async function addHabit() {
    const input = document.getElementById('habitName');
    const name = input.value.trim();
    if (!name) {
        toast('Please enter a habit name', 'error');
        input.focus();
        return;
    }
    try {
        const data = await apiCall('/habits', {
            method: 'POST',
            body: JSON.stringify({
                name,
                targetPerWeek: Number(document.getElementById('habitTarget').value),
                color: HABIT_COLORS[habits.length % HABIT_COLORS.length]
            })
        });
        habits.unshift(data.habit);
        input.value = '';
        renderHabitViews();
        toast('Habit added');
    } catch (err) {
        toast('Failed to add habit: ' + err.message, 'error');
    }
}

async function deleteHabit(id) {
    const h = habits.find(x => x._id === id);
    if (!h || !confirm(`Delete “${h.name}” and its whole history?`)) return;
    try {
        await apiCall(`/habits/${id}`, { method: 'DELETE' });
        habits = habits.filter(x => x._id !== id);
        closeModal();
        renderHabitViews();
        toast('Habit deleted', 'info');
    } catch (err) {
        toast('Failed to delete habit: ' + err.message, 'error');
    }
}
