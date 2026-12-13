/* =========================================================================
   tasks.js: task list & Kanban board, filters, edit modal, subtasks,
   recurring tasks, and links into the focus timer.
   ========================================================================= */

let taskView = localStorage.getItem('taskView') || 'list';
const taskFilter = { search: '', tag: '', priority: '' };
let showCompletedTasks = false;
let editingSubtasks = [];
const pendingTaskDeletes = new Map();

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 };
const STATUS_LABELS = { todo: 'To do', in_progress: 'In progress', completed: 'Done' };

// "Write report #school !high" → { title: 'Write report', tags: ['school'], priority: 'high' }
function parseQuickTask(text) {
    const tags = [];
    let priority = null;
    const title = text
        .replace(/(^|\s)#([\w-]+)/g, (_, sp, tag) => { tags.push(tag.toLowerCase()); return sp; })
        .replace(/(^|\s)!(high|h|medium|med|m|low|l)\b/gi, (_, sp, p) => {
            priority = { h: 'high', high: 'high', m: 'medium', med: 'medium', medium: 'medium', l: 'low', low: 'low' }[p.toLowerCase()];
            return sp;
        })
        .replace(/\s+/g, ' ')
        .trim();
    return { title, tags, priority };
}

function visibleTasks() {
    const q = taskFilter.search.trim().toLowerCase();
    return tasks.filter(t => {
        if (pendingTaskDeletes.has(t._id)) return false;
        if (taskFilter.tag && !(t.tags || []).includes(taskFilter.tag)) return false;
        if (taskFilter.priority && t.priority !== taskFilter.priority) return false;
        if (q) {
            const hay = [t.title, t.description, ...(t.tags || []), ...(t.subtasks || []).map(s => s.title)].join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });
}

function sortTasks(list) {
    return list.sort((a, b) => {
        const da = a.dueDate ? new Date(a.dueDate) : Infinity;
        const db = b.dueDate ? new Date(b.dueDate) : Infinity;
        if (da - db !== 0) return da - db;
        return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
    });
}

// ---------- Rendering ----------

function renderTaskToolbar() {
    const allTags = [...new Set(tasks.flatMap(t => t.tags || []))].sort();
    const tagsEl = document.getElementById('taskTagFilters');
    if (tagsEl) {
        tagsEl.innerHTML = allTags.length ? [
            `<button class="chip ${!taskFilter.tag ? 'active' : ''}" onclick="setTaskTag('')">All</button>`,
            ...allTags.map(tag => `<button class="chip ${taskFilter.tag === tag ? 'active' : ''}" onclick="setTaskTag('${esc(tag)}')">#${esc(tag)}</button>`)
        ].join('') : '';
    }
    document.querySelectorAll('[data-task-view]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.taskView === taskView);
    });
}

function taskMeta(task) {
    const parts = [];
    const subs = task.subtasks || [];
    if (subs.length) {
        const done = subs.filter(s => s.done).length;
        parts.push(`<span class="meta ${done === subs.length ? 'meta-good' : ''}" title="Subtasks">☑ ${done}/${subs.length}</span>`);
    }
    if (task.focusMinutes || task.estimatedMinutes) {
        const over = task.estimatedMinutes && task.focusMinutes > task.estimatedMinutes;
        const est = task.estimatedMinutes ? ` / ${formatMinutes(task.estimatedMinutes)}` : '';
        parts.push(`<span class="meta ${over ? 'meta-warn' : ''}" title="Focus time logged${est ? ' / estimate' : ''}">⏱ ${formatMinutes(task.focusMinutes)}${est}</span>`);
    }
    if (task.recurrence && task.recurrence !== 'none') {
        parts.push(`<span class="meta" title="Repeats ${task.recurrence}">🔁 ${task.recurrence}</span>`);
    }
    (task.tags || []).forEach(tag => parts.push(`<span class="tag" onclick="event.stopPropagation(); setTaskTag('${esc(tag)}')">#${esc(tag)}</span>`));
    return parts.join('');
}

function taskRowHtml(task) {
    const done = task.status === 'completed';
    const subs = task.subtasks || [];
    const pct = subs.length ? Math.round(subs.filter(s => s.done).length / subs.length * 100) : null;
    return `
        <div class="task-item ${isOverdue(task) ? 'overdue' : ''} ${task.status === 'in_progress' ? 'in-progress' : ''}" onclick="openTaskModal('${task._id}')">
            <div class="task-checkbox ${done ? 'checked' : ''}" role="checkbox" aria-checked="${done}" tabindex="0"
                 onclick="event.stopPropagation(); toggleTask('${task._id}')"
                 onkeydown="if(event.key==='Enter'){event.stopPropagation(); toggleTask('${task._id}')}"></div>
            <div class="task-main">
                <div class="task-title ${done ? 'completed' : ''}">${esc(task.title)}</div>
                <div class="task-meta">${taskMeta(task)}</div>
                ${pct !== null && !done ? `<div class="mini-progress"><span style="width:${pct}%"></span></div>` : ''}
            </div>
            <span class="priority-badge priority-${task.priority}">${task.priority}</span>
            <span class="task-due ${isOverdue(task) ? 'due-late' : ''}">${formatDue(task)}</span>
            ${!done ? `<button class="icon-btn" title="Start a focus session on this task" onclick="event.stopPropagation(); startFocusOnTask('${task._id}')">▶</button>` : ''}
            <button class="icon-btn" title="Delete" onclick="event.stopPropagation(); deleteTask('${task._id}')">🗑️</button>
        </div>`;
}

function taskGroupHtml(title, list, cls = '') {
    if (!list.length) return '';
    return `<div class="task-group ${cls}"><div class="task-group-title">${title} <span>${list.length}</span></div>${list.map(taskRowHtml).join('')}</div>`;
}

function renderTasks() {
    renderTaskToolbar();
    const listEl = document.getElementById('taskListView');
    const boardEl = document.getElementById('taskBoardView');
    if (!listEl || !boardEl) return;

    listEl.classList.toggle('hidden', taskView !== 'list');
    boardEl.classList.toggle('hidden', taskView !== 'board');

    const vis = visibleTasks();
    const filtered = taskFilter.search || taskFilter.tag || taskFilter.priority;

    if (taskView === 'board') {
        boardEl.innerHTML = ['todo', 'in_progress', 'completed'].map(status => {
            const col = sortTasks(vis.filter(t => t.status === status));
            return `
                <div class="board-col" data-status="${status}"
                     ondragover="event.preventDefault(); this.classList.add('drag-over')"
                     ondragleave="this.classList.remove('drag-over')"
                     ondrop="dropTask(event, '${status}')">
                    <div class="board-col-title">${STATUS_LABELS[status]} <span>${col.length}</span></div>
                    ${col.map(t => `
                        <div class="board-card ${isOverdue(t) ? 'overdue' : ''}" draggable="true"
                             ondragstart="event.dataTransfer.setData('text/plain', '${t._id}'); this.classList.add('dragging')"
                             ondragend="this.classList.remove('dragging')"
                             onclick="openTaskModal('${t._id}')">
                            <div class="board-card-top">
                                <span class="priority-badge priority-${t.priority}">${t.priority}</span>
                                <span class="task-due ${isOverdue(t) ? 'due-late' : ''}">${formatDue(t)}</span>
                            </div>
                            <div class="task-title ${t.status === 'completed' ? 'completed' : ''}">${esc(t.title)}</div>
                            <div class="task-meta">${taskMeta(t)}</div>
                        </div>`).join('') || '<div class="board-empty">Drop tasks here</div>'}
                </div>`;
        }).join('');
        return;
    }

    const today = todayStr();
    const active = sortTasks(vis.filter(t => t.status !== 'completed'));
    const overdue = active.filter(isOverdue);
    const dueToday = active.filter(t => !isOverdue(t) && taskDateStr(t) === today);
    const upcoming = active.filter(t => !isOverdue(t) && taskDateStr(t) !== today);
    const completed = vis.filter(t => t.status === 'completed')
        .sort((a, b) => new Date(b.completedAt || b.updatedAt) - new Date(a.completedAt || a.updatedAt));

    let html = taskGroupHtml('Overdue', overdue, 'group-late')
        + taskGroupHtml('Today', dueToday)
        + taskGroupHtml('Upcoming', upcoming);

    if (!active.length) {
        html = filtered
            ? '<div class="empty-state">No tasks match these filters. <a href="#" onclick="clearTaskFilters(); return false;">Clear filters</a></div>'
            : `<div class="empty-state"><div class="empty-icon">🎉</div>Nothing on your plate.<br><small>Add a task above, or press <kbd>N</kbd>. Try “Read chapter 4 #study !high”.</small></div>`;
    }

    if (completed.length) {
        html += `
            <div class="task-group">
                <button class="task-group-title toggle" onclick="showCompletedTasks = !showCompletedTasks; renderTasks()">
                    ${showCompletedTasks ? '▾' : '▸'} Completed <span>${completed.length}</span>
                </button>
                ${showCompletedTasks ? completed.map(taskRowHtml).join('') : ''}
            </div>`;
    }
    listEl.innerHTML = html;
}

function setTaskTag(tag) {
    taskFilter.tag = tag;
    if (currentPage() !== 'tasks') navigateTo('tasks'); else renderTasks();
}

function clearTaskFilters() {
    taskFilter.search = ''; taskFilter.tag = ''; taskFilter.priority = '';
    const s = document.getElementById('taskSearch'); if (s) s.value = '';
    const p = document.getElementById('taskPriorityFilter'); if (p) p.value = '';
    renderTasks();
}

function toggleTaskView(view) {
    taskView = view || (taskView === 'list' ? 'board' : 'list');
    localStorage.setItem('taskView', taskView);
    renderTasks();
}

// ---------- Mutations ----------

function refreshTaskViews() {
    if (currentPage() === 'tasks') renderTasks();
    if (currentPage() === 'calendar') renderCalendar();
    if (currentPage() === 'home') renderHome();
    refreshFocusTaskOptions();
}

async function reloadTasks() {
    const data = await apiCall('/tasks');
    tasks = data.tasks || [];
    refreshTaskViews();
}

async function createTask(payload) {
    const data = await apiCall('/tasks', { method: 'POST', body: JSON.stringify(payload) });
    tasks.unshift({ ...data.task, focusMinutes: 0 });
    refreshTaskViews();
    return data.task;
}

async function updateTask(id, changes) {
    const data = await apiCall(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(changes) });
    const i = tasks.findIndex(t => t._id === id);
    if (i >= 0) tasks[i] = { ...tasks[i], ...data.task };
    if (data.nextTask) {
        tasks.unshift({ ...data.nextTask, focusMinutes: 0 });
        toast(`🔁 Next one scheduled for ${formatDue(data.nextTask)}`, 'info');
    }
    refreshTaskViews();
    return data;
}

// Inline add form on the Tasks page
async function addTask() {
    const input = document.getElementById('taskName');
    const parsed = parseQuickTask(input.value);
    const date = document.getElementById('taskDate').value || todayStr();
    const time = document.getElementById('taskTime').value;

    if (!parsed.title) {
        toast('Please enter a task name', 'error');
        input.focus();
        return;
    }

    try {
        await createTask({
            title: parsed.title,
            priority: parsed.priority || document.getElementById('taskPriority').value,
            tags: parsed.tags,
            dueDate: localDueISO(date, time)
        });
        input.value = '';
        document.getElementById('taskTime').value = '';
        toast('Task added');
        input.focus();
    } catch (err) {
        toast('Failed to add task: ' + err.message, 'error');
    }
}

// Quick add on the Home page (due today)
async function quickAddTask() {
    const input = document.getElementById('quickTaskInput');
    const parsed = parseQuickTask(input.value);
    if (!parsed.title) return;

    try {
        await createTask({
            title: parsed.title,
            priority: parsed.priority || 'medium',
            tags: parsed.tags,
            dueDate: localDueISO(todayStr())
        });
        input.value = '';
        toast('✅ Task added for today');
    } catch (err) {
        toast('Failed to add task: ' + err.message, 'error');
    }
}

async function toggleTask(id) {
    const task = tasks.find(t => t._id === id);
    if (!task) return;
    const completing = task.status !== 'completed';
    try {
        await updateTask(id, { status: completing ? 'completed' : 'todo' });
        if (completing) toast('✅ Nice, task done!');
    } catch (err) {
        toast('Failed to update task: ' + err.message, 'error');
    }
}

async function dropTask(event, status) {
    event.preventDefault();
    event.currentTarget.classList.remove('drag-over');
    const id = event.dataTransfer.getData('text/plain');
    const task = tasks.find(t => t._id === id);
    if (!task || task.status === status) return;
    try {
        await updateTask(id, { status });
    } catch (err) {
        toast('Failed to move task: ' + err.message, 'error');
    }
}

// Delete with a 5-second undo window instead of a confirm() dialog
function deleteTask(id) {
    const task = tasks.find(t => t._id === id);
    if (!task) return;
    closeModal();

    const timer = setTimeout(async () => {
        pendingTaskDeletes.delete(id);
        try {
            await apiCall(`/tasks/${id}`, { method: 'DELETE' });
            tasks = tasks.filter(t => t._id !== id);
            refreshTaskViews();
        } catch (err) {
            toast('Failed to delete task: ' + err.message, 'error');
            refreshTaskViews();
        }
    }, 5000);

    pendingTaskDeletes.set(id, timer);
    refreshTaskViews();
    toastAction(`Deleted “${task.title}”`, 'Undo', () => {
        clearTimeout(pendingTaskDeletes.get(id));
        pendingTaskDeletes.delete(id);
        refreshTaskViews();
    });
}

// ---------- Task modal (create + edit) ----------

function openTaskModal(id) {
    const task = id ? tasks.find(t => t._id === id) : null;
    const due = task ? taskDateStr(task) : todayStr();
    let time = '';
    if (task && !isLegacyDateOnly(task.dueDate)) {
        const d = new Date(task.dueDate);
        if (!(d.getHours() === 23 && d.getMinutes() === 59)) {
            time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        }
    }
    editingSubtasks = task ? (task.subtasks || []).map(s => ({ title: s.title, done: s.done })) : [];

    const opt = (value, label, current) => `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`;

    openModal(`
        <div class="modal-header">${task ? 'Edit task' : 'New task'}</div>
        <form class="task-modal-form" onsubmit="event.preventDefault(); saveTaskModal(${task ? `'${task._id}'` : 'null'})">
            <input class="input" id="tmTitle" placeholder="What needs to be done?" value="${task ? esc(task.title) : ''}" required maxlength="200">
            <textarea class="textarea" id="tmDescription" rows="3" placeholder="Notes (optional)">${task ? esc(task.description) : ''}</textarea>

            <div class="form-row">
                <label>Priority<select class="input" id="tmPriority">
                    ${opt('low', 'Low', task?.priority || 'medium')}${opt('medium', 'Medium', task?.priority || 'medium')}${opt('high', 'High', task?.priority || 'medium')}
                </select></label>
                ${task ? `<label>Status<select class="input" id="tmStatus">
                    ${opt('todo', 'To do', task.status)}${opt('in_progress', 'In progress', task.status)}${opt('completed', 'Done', task.status)}
                </select></label>` : ''}
            </div>
            <div class="form-row">
                <label>Due date<input type="date" class="input" id="tmDate" value="${due}" required></label>
                <label>Time (optional)<input type="time" class="input" id="tmTime" value="${time}"></label>
            </div>
            <div class="form-row">
                <label>Estimate (min)<input type="number" min="0" step="5" class="input" id="tmEstimate" value="${task?.estimatedMinutes ?? ''}" placeholder="e.g. 50"></label>
                <label>Repeat<select class="input" id="tmRecurrence">
                    ${opt('none', 'Never', task?.recurrence || 'none')}${opt('daily', 'Daily', task?.recurrence)}${opt('weekly', 'Weekly', task?.recurrence)}${opt('monthly', 'Monthly', task?.recurrence)}
                </select></label>
            </div>
            <label>Tags<input class="input" id="tmTags" placeholder="study, work" value="${esc((task?.tags || []).join(', '))}"></label>

            <div class="subtask-section">
                <div class="modal-section-title">Subtasks</div>
                <div id="tmSubtasks"></div>
                <div class="subtask-add">
                    <input class="input" id="tmNewSubtask" placeholder="Add a step and press Enter"
                           onkeydown="if(event.key==='Enter'){event.preventDefault(); addEditingSubtask()}">
                    <button type="button" class="btn btn-secondary btn-small" onclick="addEditingSubtask()">Add</button>
                </div>
            </div>

            ${task && (task.focusMinutes || task.focusSessions) ? `
                <div class="task-focus-summary">⏱ ${formatMinutes(task.focusMinutes)} focused across ${task.focusSessions} session${task.focusSessions === 1 ? '' : 's'}
                ${task.estimatedMinutes ? ` · ${Math.round(task.focusMinutes / task.estimatedMinutes * 100)}% of estimate` : ''}</div>` : ''}

            <div class="modal-actions">
                ${task ? `<button type="button" class="btn btn-danger" onclick="deleteTask('${task._id}')">Delete</button>` : ''}
                ${task && task.status !== 'completed' ? `<button type="button" class="btn btn-secondary" onclick="closeModal(); startFocusOnTask('${task._id}')">▶ Focus on this</button>` : ''}
                <span style="flex:1"></span>
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                <button type="submit" class="btn">${task ? 'Save' : 'Add task'}</button>
            </div>
        </form>`, { wide: true });
    renderEditingSubtasks();
}

function renderEditingSubtasks() {
    const el = document.getElementById('tmSubtasks');
    if (!el) return;
    el.innerHTML = editingSubtasks.map((s, i) => `
        <div class="subtask-row">
            <input type="checkbox" ${s.done ? 'checked' : ''} onchange="editingSubtasks[${i}].done = this.checked; renderEditingSubtasks()">
            <span class="${s.done ? 'completed' : ''}">${esc(s.title)}</span>
            <button type="button" class="icon-btn" aria-label="Remove subtask" onclick="editingSubtasks.splice(${i}, 1); renderEditingSubtasks()">×</button>
        </div>`).join('');
}

function addEditingSubtask() {
    const input = document.getElementById('tmNewSubtask');
    const title = input.value.trim();
    if (!title) return;
    editingSubtasks.push({ title, done: false });
    input.value = '';
    renderEditingSubtasks();
    input.focus();
}

async function saveTaskModal(id) {
    const title = document.getElementById('tmTitle').value.trim();
    const date = document.getElementById('tmDate').value;
    if (!title || !date) {
        toast('Please fill in a title and due date', 'error');
        return;
    }
    // A subtask typed but not yet added is almost certainly meant to be kept
    if (document.getElementById('tmNewSubtask').value.trim()) addEditingSubtask();

    const estimate = document.getElementById('tmEstimate').value;
    const payload = {
        title,
        description: document.getElementById('tmDescription').value,
        priority: document.getElementById('tmPriority').value,
        dueDate: localDueISO(date, document.getElementById('tmTime').value),
        estimatedMinutes: estimate === '' ? null : Number(estimate),
        recurrence: document.getElementById('tmRecurrence').value,
        tags: document.getElementById('tmTags').value.split(',').map(t => t.trim().replace(/^#/, '')).filter(Boolean),
        subtasks: editingSubtasks
    };
    const statusEl = document.getElementById('tmStatus');
    if (statusEl) payload.status = statusEl.value;

    try {
        if (id) {
            await updateTask(id, payload);
            toast('Task saved');
        } else {
            await createTask(payload);
            toast('Task added');
        }
        closeModal();
    } catch (err) {
        toast('Failed to save task: ' + err.message, 'error');
    }
}
