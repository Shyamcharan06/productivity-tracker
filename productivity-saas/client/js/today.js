/* =========================================================================
   today.js: the daily log on the Today page.
   Plan the day, then record how each planned item went (done / partly /
   skipped). The "what actually happened" side fills itself in from tasks,
   habits and focus sessions, plus anything unplanned you add. Follow-through
   = share of the plan you kept (partly counts as half).
   ========================================================================= */

let dayLogDate = null;        // 'YYYY-MM-DD' being viewed
let dayLog = null;            // { date, plan, extra, reflection, followThrough }
let dayLogHistory = {};       // date -> followThrough (last 14 days)
let dayLogSaveChain = Promise.resolve();
let reflectionTimer = null;

const PLAN_STATUS = {
    done: { icon: 'check', label: 'Done' },
    partial: { icon: 'half', label: 'Partly' },
    skipped: { icon: 'x', label: "Didn't" }
};

function followThroughOf(log) {
    const plan = log?.plan || [];
    if (!plan.length) return null;
    const pts = plan.reduce((s, i) => s + (i.status === 'done' ? 1 : i.status === 'partial' ? 0.5 : 0), 0);
    return Math.round((pts / plan.length) * 100);
}

async function loadDayLog(date = dayLogDate || todayStr()) {
    dayLogDate = date;
    const el = document.getElementById('dayLog');
    if (el && (!dayLog || dayLog.date !== date)) el.innerHTML = skeleton(4);
    try {
        const [{ log }, history] = await Promise.all([
            apiCall(`/logs/${date}`),
            apiCall(`/logs?from=${addDaysStr(todayStr(), -13)}&to=${todayStr()}`)
        ]);
        if (date !== dayLogDate) return;   // user navigated away meanwhile
        dayLog = log;
        dayLogHistory = Object.fromEntries(history.logs.map(l => [l.date, l.followThrough]));
        syncLinkedPlanItems();
        renderDayLog();
        renderHomeFollowThrough();
        if (currentPage() === 'home') renderHome();   // "Due today" hides planned tasks
    } catch (err) {
        if (el) el.innerHTML = `<div class="empty-state small">Couldn't load your log: ${esc(err.message)}</div>`;
    }
}

function changeLogDay(delta) {
    const next = addDaysStr(dayLogDate || todayStr(), delta);
    if (next > addDaysStr(todayStr(), 1)) return;   // plan at most one day ahead
    loadDayLog(next);
}

// Linked plan items on today's log follow their task (the server does the
// same when a task is completed, so this just keeps the screen in step).
function syncLinkedPlanItems() {
    if (!dayLog || dayLog.date !== todayStr()) return false;
    let changed = false;
    dayLog.plan.forEach(item => {
        if (!item.task) return;
        const task = tasks.find(t => t._id === item.task);
        if (!task) return;
        if (task.status === 'completed' && item.status !== 'done') { item.status = 'done'; changed = true; }
        if (task.status !== 'completed' && item.status === 'done') { item.status = 'open'; changed = true; }
    });
    return changed;
}

function saveDayLog() {
    const snapshot = {
        date: dayLog.date,
        body: JSON.stringify({ plan: dayLog.plan, extra: dayLog.extra, reflection: dayLog.reflection })
    };
    dayLog.followThrough = followThroughOf(dayLog);
    dayLogHistory[dayLog.date] = dayLog.followThrough;
    // Saves run one after another so a slow request can't overwrite a newer one
    dayLogSaveChain = dayLogSaveChain.then(async () => {
        try {
            const { log } = await apiCall(`/logs/${snapshot.date}`, { method: 'PUT', body: snapshot.body });
            // Keep server ids for new items
            if (dayLog && dayLog.date === log.date && dayLog.plan.length === log.plan.length) {
                dayLog.plan.forEach((item, i) => { item._id = log.plan[i]._id; });
            }
        } catch (err) {
            toast('Could not save your log: ' + err.message, 'error');
        }
    });
    if (currentPage() === 'home') renderHomeFollowThrough();
    return dayLogSaveChain;
}

// ---------- Plan ----------

function addPlanItem() {
    const input = document.getElementById('planInput');
    const text = input.value.trim();
    if (!text) return;
    if (dayLog.plan.length >= 30) { toast('That is a lot for one day. 30 items max.', 'error'); return; }
    dayLog.plan.push({ text, status: 'open', task: null });
    input.value = '';
    saveDayLog();
    renderDayLog();
    document.getElementById('planInput')?.focus();
}

function addTasksToPlan() {
    const linked = new Set(dayLog.plan.map(i => i.task).filter(Boolean));
    const due = sortTasks(tasks.filter(t => t.status !== 'completed' && !linked.has(t._id) &&
        (taskDateStr(t) === dayLogDate || (dayLogDate === todayStr() && isOverdue(t)))));
    if (!due.length) { toast('No open tasks due on this day'); return; }
    due.slice(0, 30 - dayLog.plan.length).forEach(t => dayLog.plan.push({ text: t.title, status: 'open', task: t._id }));
    saveDayLog();
    renderDayLog();
}

async function setPlanStatus(index, status) {
    const item = dayLog.plan[index];
    if (!item) return;
    if (dayLogDate > todayStr()) { toast("You can mark this once the day comes"); return; }
    item.status = item.status === status ? 'open' : status;   // click again to clear
    renderDayLog();
    await saveDayLog();
    // Marking a linked item done completes the task too
    const task = item.task && tasks.find(t => t._id === item.task);
    if (task && item.status === 'done' && task.status !== 'completed') toggleTask(task._id);
}

function removePlanItem(index) {
    dayLog.plan.splice(index, 1);
    saveDayLog();
    renderDayLog();
}

// ---------- What actually happened ----------

function addExtraItem() {
    const input = document.getElementById('extraInput');
    const text = input.value.trim();
    if (!text) return;
    dayLog.extra.push({ text });
    input.value = '';
    saveDayLog();
    renderDayLog();
    document.getElementById('extraInput')?.focus();
}

function removeExtraItem(index) {
    dayLog.extra.splice(index, 1);
    saveDayLog();
    renderDayLog();
}

function onReflectionInput(value) {
    dayLog.reflection = value;
    clearTimeout(reflectionTimer);
    reflectionTimer = setTimeout(saveDayLog, 600);
}

// Activity recorded elsewhere in the app on this day
function autoActivity(date) {
    const planned = new Set(dayLog.plan.map(i => i.task).filter(Boolean));
    const doneTasks = tasks.filter(t => t.status === 'completed' && t.completedAt &&
        getLocalDateStr(new Date(t.completedAt)) === date && !planned.has(t._id));
    const doneHabits = habits.filter(h => (!h.kind || h.kind === 'check') && habitDoneOn(h, date));
    const measured = habits.filter(h => h.kind && h.kind !== 'check' && trackerValue(h, date) !== null);
    const sessions = focusSessions.filter(s => getLocalDateStr(new Date(s.startedAt)) === date);
    const minutes = sessions.reduce((s, x) => s + Math.floor(x.duration / 60), 0);
    return { doneTasks, doneHabits, measured, sessions, minutes };
}

// ---------- Rendering ----------

function followClass(v) {
    return v === null || v === undefined ? '' : v >= 80 ? 'score-good' : v >= 50 ? 'score-ok' : 'score-low';
}

function renderDayLog() {
    const el = document.getElementById('dayLog');
    if (!el || !dayLog) return;
    const date = dayLog.date;
    const today = todayStr();
    const isFuture = date > today;
    const d = new Date(date + 'T00:00:00');
    const dayName = date === today ? 'Today' : date === addDaysStr(today, -1) ? 'Yesterday'
        : date === addDaysStr(today, 1) ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'long' });
    const ft = followThroughOf(dayLog);
    const act = autoActivity(date);

    const planRows = dayLog.plan.map((item, i) => `
        <div class="plan-item status-${item.status}">
            <span class="plan-text">${item.task ? `<span class="linked" title="Linked to a task">${icon('link')}</span>` : ''}${esc(item.text)}</span>
            <div class="plan-status" role="group" aria-label="How did it go?">
                ${Object.entries(PLAN_STATUS).map(([key, s]) => `
                    <button class="ps-btn ps-${key} ${item.status === key ? 'on' : ''}" title="${s.label}" aria-pressed="${item.status === key}"
                        ${isFuture ? 'disabled' : ''} onclick="setPlanStatus(${i}, '${key}')">${icon(s.icon)}</button>`).join('')}
            </div>
            <button class="icon-btn" title="Remove" aria-label="Remove" onclick="removePlanItem(${i})">${icon('x')}</button>
        </div>`).join('');

    const autoRows = [
        ...act.doneTasks.map(t => `<div class="did-item auto">${icon('tasks')}<span>${esc(t.title)}</span></div>`),
        ...act.doneHabits.map(h => `<div class="did-item auto">${icon('repeat')}<span>${esc(h.name)}</span></div>`),
        ...act.measured.map(h => `<div class="did-item auto">${icon('gauge')}<span>${esc(h.name)}: ${esc(formatTrackerValue(h, trackerValue(h, date)))}${habitDoneOn(h, date) ? ' · goal hit' : ''}</span></div>`),
        act.sessions.length ? `<div class="did-item auto">${icon('timer')}<span>${formatMinutes(act.minutes)} focused · ${act.sessions.length} session${act.sessions.length === 1 ? '' : 's'}</span></div>` : ''
    ].join('');
    const extraRows = dayLog.extra.map((x, i) => `
        <div class="did-item">${icon('plus')}<span>${esc(x.text)}</span>
            <button class="icon-btn" title="Remove" aria-label="Remove" onclick="removeExtraItem(${i})">${icon('x')}</button></div>`).join('');

    const strip = Array.from({ length: 14 }, (_, k) => addDaysStr(today, k - 13)).map(day => {
        const v = date === day ? ft : dayLogHistory[day];
        const has = v !== null && v !== undefined;
        const label = new Date(day + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'narrow' });
        return `<button class="ft-day ${day === date ? 'current' : ''}" onclick="loadDayLog('${day}')"
                    title="${new Date(day + 'T00:00:00').toDateString()}: ${has ? v + '% of plan kept' : 'no plan'}">
                    <span class="ft-bar"><span class="${followClass(v)}" style="height:${has ? Math.max(6, v) : 0}%"></span></span>
                    <span class="ft-label">${label}</span></button>`;
    }).join('');

    el.innerHTML = `
        <div class="daylog-head">
            <button class="icon-btn" onclick="changeLogDay(-1)" aria-label="Previous day">${icon('chevron-left')}</button>
            <div class="daylog-title">
                <h2>${dayName}</h2>
                <small>${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })}</small>
            </div>
            <button class="icon-btn" onclick="changeLogDay(1)" aria-label="Next day" ${date >= addDaysStr(today, 1) ? 'disabled' : ''}>${icon('chevron-right')}</button>
            <div class="daylog-score ${followClass(ft)}" title="Share of your plan you kept">
                ${ft === null ? '—' : ft + '%'}<small>follow-through</small>
            </div>
        </div>

        <div class="daylog-cols">
            <section>
                <h3>Planned</h3>
                <div class="plan-list">${planRows || `<div class="empty-state small">${isFuture ? 'Plan tomorrow tonight, so you start with a clear head.' : 'What do you want to get done? Keep it realistic.'}</div>`}</div>
                <div class="inline-add">
                    <input class="input" id="planInput" maxlength="200" placeholder="Add to the plan…" onkeydown="if(event.key==='Enter') addPlanItem()">
                    <button class="btn btn-small" onclick="addPlanItem()">Add</button>
                </div>
                <button class="link-btn" onclick="addTasksToPlan()">+ Add tasks due ${date === today ? 'today' : 'this day'}</button>
            </section>
            <section>
                <h3>Actually did</h3>
                ${isFuture ? '<div class="empty-state small">Fill this in at the end of the day.</div>' : `
                <div class="did-list">${autoRows + extraRows || '<div class="empty-state small">Nothing recorded yet. Completed tasks, tracked habits and numbers, and focus time show up here on their own.</div>'}</div>
                <div class="inline-add">
                    <input class="input" id="extraInput" maxlength="200" placeholder="Something you did that wasn't planned…" onkeydown="if(event.key==='Enter') addExtraItem()">
                    <button class="btn btn-small" onclick="addExtraItem()">Add</button>
                </div>`}
            </section>
        </div>

        ${isFuture ? '' : `<textarea class="textarea daylog-reflection" rows="2" maxlength="2000"
            placeholder="How did it go? What got in the way?" oninput="onReflectionInput(this.value)">${esc(dayLog.reflection || '')}</textarea>`}

        <div class="ft-strip" aria-label="Follow-through, last 14 days">${strip}</div>`;
}

function renderHomeFollowThrough() {
    const el = document.getElementById('homeFollowThrough');
    if (!el) return;
    const v = dayLog && dayLog.date === todayStr() ? followThroughOf(dayLog) : dayLogHistory[todayStr()];
    el.textContent = v === null || v === undefined ? '—' : v + '%';
    el.className = 'stat-value ' + followClass(v);
    setKpiBar(el, v, followClass(v));
}
