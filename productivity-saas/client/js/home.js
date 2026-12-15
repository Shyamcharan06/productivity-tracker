/* =========================================================================
   home.js: the Today page: the daily log (see today.js), what's due, today's
   trackers (habits, numbers, ratings), and the headline scores.
   ========================================================================= */

let scoreBreakdown = null;
let scoreFetchTimer = null;

function scheduleScoreRefresh() {
    clearTimeout(scoreFetchTimer);
    scoreFetchTimer = setTimeout(async () => {
        try {
            scoreBreakdown = await apiCall('/analytics/score-breakdown');
            renderHomeScores();
        } catch (err) {
            console.error('Score breakdown failed:', err);
        }
    }, 400);
}

function scoreClass(score) {
    return score >= 75 ? 'score-good' : score >= 45 ? 'score-ok' : 'score-low';
}

// Fill the thin progress bar under a stat tile (pct 0-100, or null for empty)
function setKpiBar(el, pct, cls = '') {
    const bar = el?.closest('.kpi')?.querySelector('.kpi-bar span');
    if (!bar) return;
    bar.style.width = (pct === null || pct === undefined ? 0 : Math.max(0, Math.min(100, pct))) + '%';
    bar.className = cls;
}

function renderHomeScores() {
    if (!scoreBreakdown) return;
    const f = document.getElementById('homeFocusScore');
    const p = document.getElementById('homeProductivityScore');
    if (f) { f.textContent = scoreBreakdown.focus.score; f.className = 'stat-value ' + scoreClass(scoreBreakdown.focus.score); setKpiBar(f, scoreBreakdown.focus.score, scoreClass(scoreBreakdown.focus.score)); }
    if (p) { p.textContent = scoreBreakdown.productivity.score; p.className = 'stat-value ' + scoreClass(scoreBreakdown.productivity.score); setKpiBar(p, scoreBreakdown.productivity.score, scoreClass(scoreBreakdown.productivity.score)); }
}

async function showScoreBreakdown(which) {
    try {
        if (!scoreBreakdown) scoreBreakdown = await apiCall('/analytics/score-breakdown');
    } catch (err) {
        toast('Could not load score details: ' + err.message, 'error');
        return;
    }
    const data = scoreBreakdown[which];
    const isFocus = which === 'focus';
    const title = isFocus ? "Today's focus score" : "This week's productivity score";
    const intro = isFocus
        ? 'Starts at 50, rewards focused time and finished sessions, and subtracts for distractions and interruptions.'
        : 'A weighted mix of four things. Each bar shows how much of its share you earned.';

    const rows = (data.parts || []).map(part => {
        if (isFocus) {
            const sign = part.points > 0 && part.label !== 'Baseline' ? '+' : '';
            const cls = part.points < 0 ? 'neg' : part.label === 'Baseline' ? '' : 'pos';
            return `<div class="bd-row"><div><strong>${esc(part.label)}</strong><small>${esc(part.detail)}</small></div>
                    <span class="bd-points ${cls}">${sign}${part.points}</span></div>`;
        }
        const pct = Math.round(part.ratio * 100);
        return `<div class="bd-row bd-weighted">
                    <div><strong>${esc(part.label)}</strong> <small>${part.weight}% of score</small><small>${esc(part.detail)}</small>
                        <div class="bd-bar"><span style="width:${pct}%"></span></div></div>
                    <span class="bd-points">${part.points} / ${part.weight}</span></div>`;
    }).join('');

    // Point at the single biggest opportunity
    let tip = '';
    if (isFocus) {
        const worst = (data.parts || []).filter(x => x.points < 0).sort((a, b) => a.points - b.points)[0];
        if (worst) tip = `Biggest drag: <strong>${esc(worst.label.toLowerCase())}</strong> (${worst.points}).`;
        else if ((data.parts || []).length === 1) tip = 'Start a focus session to move this score.';
    } else if (data.parts?.length) {
        const gap = [...data.parts].sort((a, b) => (b.weight - b.points) - (a.weight - a.points))[0];
        tip = `Most room to grow: <strong>${esc(gap.label.toLowerCase())}</strong>, worth up to ${Math.round(gap.weight - gap.points)} more points.`;
    } else {
        tip = 'Add some tasks, habits or focus sessions to get a score.';
    }

    openModal(`
        <div class="modal-header">${title}</div>
        <div class="bd-score ${scoreClass(data.score)}">${data.score}<small>/100</small></div>
        <p class="bd-intro">${intro}</p>
        <div class="bd-list">${rows}</div>
        ${tip ? `<p class="bd-tip">${icon('lightbulb')}<span>${tip}</span></p>` : ''}`);
}

function renderHome() {
    const today = todayStr();
    const active = tasks.filter(t => t.status !== 'completed' && !pendingTaskDeletes.has(t._id));
    const overdue = sortTasks(active.filter(isOverdue));
    const dueToday = sortTasks(active.filter(t => !isOverdue(t) && taskDateStr(t) === today));
    const doneToday = tasks.filter(t => t.status === 'completed' && t.completedAt && getLocalDateStr(new Date(t.completedAt)) === today);

    const sessions = todaysSessions();
    const focusMin = sessions.reduce((s, x) => s + Math.floor(x.duration / 60), 0);
    const targets = habits.filter(trackerHasTarget);
    const habitsDone = targets.filter(h => habitDoneOn(h, today)).length;

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };

    const hour = new Date().getHours();
    const name = currentUser?.name ? currentUser.name.split(' ')[0] : '';
    set('homeGreeting', `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}${name ? ', ' + name : ''}`);
    set('homeDate', new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }));
    const remaining = overdue.length + dueToday.length;
    const chips = [
        [overdue.length ? 'alert' : 'tasks',
            remaining ? `${remaining} task${remaining === 1 ? '' : 's'} left${overdue.length ? ` · ${overdue.length} overdue` : ''}`
                : doneToday.length ? 'All tasks done' : 'Nothing due', overdue.length ? 'warn' : ''],
        ['timer', `${formatMinutes(focusMin)} focused`, ''],
        doneToday.length ? ['check', `${doneToday.length} completed`, ''] : null
    ].filter(Boolean);
    const summaryEl = document.getElementById('homeSummary');
    if (summaryEl) summaryEl.innerHTML = chips.map(([ic, text, cls]) => `<span class="meta-chip ${cls}">${icon(ic)}${esc(text)}</span>`).join('');

    // Goals hit today (habits and trackers that have a target)
    const goalsEl = document.getElementById('homeGoals');
    if (goalsEl) {
        const pct = targets.length ? Math.round(habitsDone / targets.length * 100) : null;
        goalsEl.textContent = targets.length ? `${habitsDone}/${targets.length}` : '—';
        goalsEl.className = 'stat-value ' + (pct === null ? '' : scoreClass(pct));
        setKpiBar(goalsEl, pct, pct === null ? '' : scoreClass(pct));
        set('homeGoalsSub', targets.length ? 'today' : 'add a tracker');
    }

    // Today's task list
    const todayEl = document.getElementById('homeTodayTasks');
    if (todayEl) {
        // Tasks already on today's plan are shown there, not twice
        const planned = new Set(dayLog && dayLog.date === today ? dayLog.plan.map(i => i.task).filter(Boolean) : []);
        const all = [...overdue, ...dueToday];
        const list = all.filter(t => !planned.has(t._id)).slice(0, 8);
        todayEl.innerHTML = list.length ? list.map(t => `
            <div class="mini-task ${isOverdue(t) ? 'overdue' : ''}">
                <div class="task-checkbox" role="checkbox" aria-checked="false" tabindex="0" onclick="toggleTask('${t._id}')"
                     onkeydown="if(event.key==='Enter') toggleTask('${t._id}')"></div>
                <span class="mini-task-title" onclick="openTaskModal('${t._id}')">${esc(t.title)}</span>
                ${isOverdue(t) ? `<span class="task-due due-late">${formatDue(t)}</span>` : `<span class="priority-badge priority-${t.priority}">${t.priority}</span>`}
                <button class="icon-btn" title="Focus on this" aria-label="Start a focus session for this task" onclick="startFocusOnTask('${t._id}')">${icon('play')}</button>
            </div>`).join('') + (all.filter(t => !planned.has(t._id)).length > 8 ? `<a href="#" class="see-all" onclick="navigateTo('tasks'); return false;">See all →</a>` : '')
            : `<div class="empty-state small">${all.length ? 'Everything due today is already in your plan.' : 'Nothing due today.'}</div>`;
    }

    // Today's trackers: tick habits, type numbers, tap a rating.
    // Skip the redraw while a number box here has focus, so typing isn't lost.
    const habitsEl = document.getElementById('homeHabits');
    const typing = document.activeElement?.tagName === 'INPUT' && habitsEl?.contains(document.activeElement);
    if (habitsEl && !typing) {
        habitsEl.innerHTML = habits.length ? sortedTrackers().map(h => {
            const done = habitDoneOn(h, today);
            if (!h.kind || h.kind === 'check') return `
            <button class="mini-habit ${done ? 'done' : ''}" style="--habit-color:${esc(h.color)}" onclick="toggleHabitDate('${h._id}', '${today}')">
                <span class="mini-habit-check">${done ? icon('check') : ''}</span>
                <span class="mini-habit-name">${esc(h.name)}</span>
                <span class="mini-habit-streak">${h.streak ? `${icon('flame')}${h.streak}` : ''}</span>
            </button>`;
            const target = trackerHasTarget(h);
            return `
            <div class="mini-habit mini-measure ${done ? 'done' : ''}" style="--habit-color:${esc(h.color)}">
                <span class="mini-habit-check" title="${target ? (done ? 'Goal hit' : esc(trackerGoalText(h))) : ''}">${done ? icon('check') : ''}</span>
                <span class="mini-habit-name" title="${esc(trackerGoalText(h))}">${esc(h.name)}</span>
                ${trackerInputHtml(h, today, { compact: true })}
            </div>`;
        }).join('') : `<div class="empty-state small">Track sleep, mood, money, workouts… <a href="#" onclick="navigateTo('habits'); return false;">Pick what to track</a></div>`;
    }

    updateFocusTaskLabel();
    renderHomeScores();
    scheduleScoreRefresh();

    // Daily log: load once, then just redraw (tasks/habits feed "actually did")
    if (!dayLog || !dayLogDate) loadDayLog(todayStr());
    else {
        if (syncLinkedPlanItems()) { dayLog.followThrough = followThroughOf(dayLog); dayLogHistory[dayLog.date] = dayLog.followThrough; }
        const typing = document.activeElement && document.getElementById('dayLog')?.contains(document.activeElement);
        if (!typing) renderDayLog();
    }
    renderHomeFollowThrough();
}
