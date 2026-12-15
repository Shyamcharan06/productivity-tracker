/* =========================================================================
   notes.js: Markdown notes with search, pinning, editing, and checklists
   you can tick directly in the rendered note.
   ========================================================================= */

let noteSearch = '';

function filteredNotes() {
    const q = noteSearch.trim().toLowerCase();
    const list = q ? notes.filter(n => (n.title + ' ' + n.content).toLowerCase().includes(q)) : [...notes];
    return list.sort((a, b) => (b.pinned - a.pinned) || new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
}

function highlight(html, q) {
    if (!q) return html;
    const re = new RegExp(`(${esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
    // Only highlight text, never inside tags or attributes
    return html.split(/(<[^>]+>)/).map(part => part.startsWith('<') ? part : part.replace(re, '<mark>$1</mark>')).join('');
}

function renderNotes() {
    const el = document.getElementById('notesList');
    if (!el) return;
    const list = filteredNotes();

    if (!notes.length) {
        el.innerHTML = '<div class="empty-state"><div class="empty-icon">' + icon('notes') + '</div>No notes yet.<br><small>Notes support **bold**, *italic*, lists, and checklists: <code>- [ ] item</code></small></div>';
        return;
    }
    if (!list.length) {
        el.innerHTML = `<div class="empty-state">No notes match “${esc(noteSearch)}”.</div>`;
        return;
    }

    el.innerHTML = list.map(note => {
        const edited = note.updatedAt && Math.abs(new Date(note.updatedAt) - new Date(note.createdAt)) > 60000;
        const date = new Date(note.updatedAt || note.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
        return `
        <div class="card note-card ${note.pinned ? 'pinned' : ''}">
            <div class="note-head">
                <h3>${highlight(esc(note.title), noteSearch)}</h3>
                <div class="note-actions">
                    <button class="icon-btn ${note.pinned ? 'active' : ''}" title="${note.pinned ? 'Unpin' : 'Pin to top'}" onclick="toggleNotePin('${note._id}')">${icon('pin')}</button>
                    <button class="icon-btn" title="Edit" onclick="openNoteModal('${note._id}')">${icon('pencil')}</button>
                    <button class="icon-btn" title="Delete" onclick="deleteNote('${note._id}')">${icon('trash')}</button>
                </div>
            </div>
            <div class="note-body md">${highlight(renderMarkdown(note.content, { checkboxHandler: `toggleNoteCheckbox.bind(null, '${note._id}')` }), noteSearch)}</div>
            <div class="note-foot">${edited ? 'Edited' : 'Created'} ${date}</div>
        </div>`;
    }).join('');
}

async function patchNote(id, changes) {
    const data = await apiCall(`/notes/${id}`, { method: 'PATCH', body: JSON.stringify(changes) });
    const i = notes.findIndex(n => n._id === id);
    if (i >= 0) notes[i] = data.note;
    renderNotes();
    return data.note;
}

async function toggleNotePin(id) {
    const note = notes.find(n => n._id === id);
    try {
        await patchNote(id, { pinned: !note.pinned });
    } catch (err) {
        toast('Failed to pin note: ' + err.message, 'error');
    }
}

// Clicking a checkbox in a rendered note flips "- [ ]" ⇄ "- [x]" on that line
async function toggleNoteCheckbox(id, lineNo) {
    const note = notes.find(n => n._id === id);
    if (!note) return;
    const lines = note.content.split('\n');
    const line = lines[lineNo];
    if (!line) return;
    lines[lineNo] = /\[[xX]\]/.test(line) ? line.replace(/\[[xX]\]/, '[ ]') : line.replace('[ ]', '[x]');
    try {
        await patchNote(id, { content: lines.join('\n') });
    } catch (err) {
        toast('Failed to update note: ' + err.message, 'error');
        renderNotes();
    }
}

async function addNote() {
    const titleEl = document.getElementById('noteTitle');
    const contentEl = document.getElementById('noteContent');
    const title = titleEl.value.trim();
    const content = contentEl.value.trim();

    if (!title || !content) {
        toast('Please enter both a title and some content', 'error');
        return;
    }
    try {
        const data = await apiCall('/notes', { method: 'POST', body: JSON.stringify({ title, content }) });
        notes.unshift(data.note);
        titleEl.value = '';
        contentEl.value = '';
        renderNotes();
        toast('Note saved');
    } catch (err) {
        toast('Failed to add note: ' + err.message, 'error');
    }
}

function openNoteModal(id) {
    const note = notes.find(n => n._id === id);
    if (!note) return;
    openModal(`
        <div class="modal-header">Edit note</div>
        <form class="task-modal-form" onsubmit="event.preventDefault(); saveNoteModal('${id}')">
            <input class="input" id="nmTitle" value="${esc(note.title)}" required maxlength="200">
            <div class="editor-tabs">
                <button type="button" class="chip active" data-tab="write" onclick="switchNoteTab('write')">Write</button>
                <button type="button" class="chip" data-tab="preview" onclick="switchNoteTab('preview')">Preview</button>
            </div>
            <textarea class="textarea" id="nmContent" rows="12"
                onkeydown="if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault(); saveNoteModal('${id}')}">${esc(note.content)}</textarea>
            <div id="nmPreview" class="md note-preview hidden"></div>
            <div class="modal-actions">
                <span class="hint">Markdown supported · Ctrl+Enter to save</span>
                <span style="flex:1"></span>
                <button type="button" class="btn btn-secondary" onclick="closeModal()">Cancel</button>
                <button type="submit" class="btn">Save</button>
            </div>
        </form>`, { wide: true });
}

function switchNoteTab(tab) {
    document.querySelectorAll('.editor-tabs .chip').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    const ta = document.getElementById('nmContent');
    const pv = document.getElementById('nmPreview');
    ta.classList.toggle('hidden', tab !== 'write');
    pv.classList.toggle('hidden', tab !== 'preview');
    if (tab === 'preview') pv.innerHTML = renderMarkdown(ta.value) || '<p class="hint">Nothing to preview</p>';
}

async function saveNoteModal(id) {
    const title = document.getElementById('nmTitle').value.trim();
    const content = document.getElementById('nmContent').value;
    if (!title || !content.trim()) {
        toast('Please enter both a title and some content', 'error');
        return;
    }
    try {
        await patchNote(id, { title, content });
        closeModal();
        toast('Note saved');
    } catch (err) {
        toast('Failed to save note: ' + err.message, 'error');
    }
}

async function deleteNote(id) {
    const note = notes.find(n => n._id === id);
    if (!note || !confirm(`Delete “${note.title}”?`)) return;
    try {
        await apiCall(`/notes/${id}`, { method: 'DELETE' });
        notes = notes.filter(n => n._id !== id);
        renderNotes();
        toast('Note deleted', 'info');
    } catch (err) {
        toast('Failed to delete note: ' + err.message, 'error');
    }
}
