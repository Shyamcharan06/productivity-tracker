/* =========================================================================
   home.js: the dashboard: today's tasks & habits at a glance, plus the two
   headline scores with an explanation of how each was calculated.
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

function renderHomeScores() {
    if (!scoreBreakdown) return;
    const f = document.getElementById('homeFocusScore');
    const p = document.getElementById('homeProductivityScore');
    if (f) { f.textContent = scoreBreakdown.focus.score; f.className = 'stat-value ' + scoreClass(scoreBreakdown.focus.score); }
    if (p) { p.textContent = scoreBreakdown.productivity.score; p.className = 'stat-value ' + scoreClass(scoreBreakdown.productivity.score); }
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
        ${tip ? `<p class="bd-tip">💡 ${tip}</p>` : ''}`);
}

function renderHome() {
    const today = todayStr();
    const active = tasks.filter(t => t.status !== 'completed' && !pendingTaskDeletes.has(t._id));
    const overdue = sortTasks(active.filter(isOverdue));
    const dueToday = sortTasks(active.filter(t => !isOverdue(t) && taskDateStr(t) === today));
    const doneToday = tasks.filter(t => t.status === 'completed' && t.completedAt && getLocalDateStr(new Date(t.completedAt)) === today);

    const sessions = todaysSessions();
    const focusMin = sessions.reduce((s, x) => s + Math.floor(x.duration / 60), 0);
    const habitsDone = habits.filter(h => habitDoneOn(h, today)).length;

    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('homeFocusMinutes', formatMinutes(focusMin));
    set('homeSessions', `${sessions.length} session${sessions.length === 1 ? '' : 's'} today`);
    set('homeHabitsDone', `${habitsDone}/${habits.length}`);

    const hour = new Date().getHours();
    const name = currentUser?.name ? currentUser.name.split(' ')[0] : '';
    set('homeGreeting', `${hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'}${name ? ', ' + name : ''}`);
    const remaining = overdue.length + dueToday.length;
    set('homeSummary', remaining
        ? `${remaining} task${remaining === 1 ? '' : 's'} left for today${overdue.length ? ` (${overdue.length} overdue)` : ''} · ${doneToday.length} done`
        : doneToday.length ? `All clear for today: ${doneToday.length} task${doneToday.length === 1 ? '' : 's'} done 🎉` : 'Nothing due today. Plan something or start a focus session.');

    // Today's task list
    const todayEl = document.getElementById('homeTodayTasks');
    if (todayEl) {
        const list = [...overdue, ...dueToday].slice(0, 8);
        todayEl.innerHTML = list.length ? list.map(t => `
            <div class="mini-task ${isOverdue(t) ? 'overdue' : ''}">
                <div class="task-checkbox" role="checkbox" aria-checked="false" tabindex="0" onclick="toggleTask('${t._id}')"
                     onkeydown="if(event.key==='Enter') toggleTask('${t._id}')"></div>
                <span class="mini-task-title" onclick="openTaskModal('${t._id}')">${esc(t.title)}</span>
                ${isOverdue(t) ? `<span class="task-due due-late">${formatDue(t)}</span>` : `<span class="priority-badge priority-${t.priority}">${t.priority}</span>`}
                <button class="icon-btn" title="Focus on this" onclick="startFocusOnTask('${t._id}')">▶</button>
            </div>`).join('') + (overdue.length + dueToday.length > 8 ? `<a href="#" class="see-all" onclick="navigateTo('tasks'); return false;">See all →</a>` : '')
            : '<div class="empty-state small">Nothing due today ✨</div>';
    }

    // Today's habits
    const habitsEl = document.getElementById('homeHabits');
    if (habitsEl) {
        habitsEl.innerHTML = habits.length ? habits.map(h => {
            const done = habitDoneOn(h, today);
            return `
            <button class="mini-habit ${done ? 'done' : ''}" style="--habit-color:${esc(h.color)}" onclick="toggleHabitDate('${h._id}', '${today}')">
                <span class="mini-habit-check">${done ? '✓' : ''}</span>
                <span class="mini-habit-name">${esc(h.name)}</span>
                <span class="mini-habit-streak">${h.streak ? `🔥 ${h.streak}` : ''}</span>
            </button>`;
        }).join('') : `<div class="empty-state small">No habits yet. <a href="#" onclick="navigateTo('habits'); return false;">Add one</a></div>`;
    }

    updateFocusTaskLabel();
    renderHomeScores();
    scheduleScoreRefresh();
}
