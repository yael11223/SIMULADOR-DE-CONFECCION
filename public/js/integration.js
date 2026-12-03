document.addEventListener('sacop:ready', () => {
  const S = window.SACOP, D = window.SACOP_DEMO, U = S.ui;
  const categories = D.integrations, selection = new Map();
  let activeId = categories[0].id;
  const tabs = document.getElementById('integration-tabs');
  const input = document.getElementById('source-file'), search = document.getElementById('preview-search');
  const active = () => categories.find(item => item.id === activeId);
  function renderSelection() {
    const metadata = selection.get(activeId), target = document.getElementById('file-selection');
    target.hidden = !metadata;
    document.getElementById('integration-state').textContent = metadata ? 'Seleccionado · sin procesar' : 'Sin selección';
    document.getElementById('integration-state').className = 'soft-badge tone-' + (metadata ? 'blue' : 'neutral');
    target.innerHTML = metadata ? `<div class="file-selection"><i class="bi bi-file-earmark-spreadsheet" aria-hidden="true"></i><div class="flex-grow-1"><strong>${U.escape(metadata.name)}</strong><small>${U.number(Math.ceil(metadata.size / 1024))} KB · selección local · sin procesar</small></div><button class="icon-button" id="remove-file" type="button" aria-label="Quitar selección de archivo"><i class="bi bi-x-lg" aria-hidden="true"></i></button></div>` : '';
  }
  function renderPreview() {
    const category = active();
    const rows = S.demoEnabled ? category.rows.filter(row => U.matches(search.value, ...row)) : [];
    document.getElementById('records-count').textContent = rows.length + ' ejemplos';
    document.getElementById('integration-preview').innerHTML = U.table(category.headers.map((label, index) => ({ label, render: row => U.escape(row[index]) })), rows, 'Vista previa ilustrativa de ' + category.name);
    const errors = S.demoEnabled ? category.errors : [];
    document.getElementById('errors-count').textContent = errors.length + ' observaciones de ejemplo';
    document.getElementById('integration-errors').innerHTML = errors.length ? errors.map(error => `<div class="integration-error"><i class="bi bi-exclamation-triangle" aria-hidden="true"></i><div><strong>${U.escape(error)}</strong><p>Mensaje ilustrativo. No corresponde al archivo seleccionado.</p></div></div>`).join('') : U.empty('Sin observaciones en esta vista', 'Los mensajes aparecerán aquí cuando exista una integración real.');
  }
  function activate(id, focus = false) {
    activeId = id;
    tabs.querySelectorAll('[data-category]').forEach(button => { const selected = button.dataset.category === id; button.classList.toggle('active', selected); button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1; if (selected && focus) button.focus(); });
    document.getElementById('integration-title').textContent = active().name;
    document.getElementById('integration-panel').setAttribute('aria-labelledby', 'category-' + id);
    input.value = ''; search.value = '';
    renderSelection(); renderPreview();
  }
  tabs.innerHTML = categories.map(category => `<button class="integration-tab" type="button" role="tab" id="category-${category.id}" data-category="${category.id}" aria-controls="integration-panel" aria-selected="false" tabindex="-1"><i class="bi bi-${category.icon}" aria-hidden="true"></i><span>${U.escape(category.name)}</span></button>`).join('');
  tabs.addEventListener('click', event => { const button = event.target.closest('[data-category]'); if (button) activate(button.dataset.category); });
  tabs.addEventListener('keydown', event => {
    const index = categories.findIndex(category => category.id === activeId);
    let next;
    if (event.key === 'ArrowDown') next = (index + 1) % categories.length;
    if (event.key === 'ArrowUp') next = (index + categories.length - 1) % categories.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = categories.length - 1;
    if (next !== undefined) { event.preventDefault(); activate(categories[next].id, true); }
  });
  input.addEventListener('change', () => {
    const file = input.files[0]; if (!file) return;
    // Solo se conserva nombre y tamaño. No se lee ni envía el archivo.
    selection.set(activeId, { name: file.name, size: file.size }); renderSelection();
    U.toast('Archivo seleccionado para esta vista. La integración está pendiente.');
  });
  document.getElementById('file-selection').addEventListener('click', event => {
    if (!event.target.closest('#remove-file')) return;
    const selectedCategory = activeId;
    U.confirm('Quitar selección', 'Se retirará únicamente la selección visual del archivo. ¿Deseas continuar?', () => { selection.delete(selectedCategory); input.value = ''; renderSelection(); U.toast('Selección retirada.'); });
  });
  search.addEventListener('input', renderPreview);
  document.addEventListener('sacop:demochange', renderPreview);
  activate(activeId);
});
