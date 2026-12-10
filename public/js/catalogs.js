(() => {
  const S = window.SACOP, select = document.getElementById('catalog-kind'), form = document.getElementById('catalog-form');
  let metadata = [], records = {}, entity = 'estilos', editing = null, busy = false, initialValues = {}, codePreview = null;
  const schema = () => metadata.find(item => item.key === entity);
  function label(reference, value) {
    const definition = metadata.find(item => item.key === reference), row = records[reference]?.find(item => String(item[definition.keys[0]]) === String(value));
    if (!row) return value == null ? 'Sin asignar' : String(value);
    return definition.labelFields.map(name => { const field = definition.fields.find(item => item.name === name); return field?.reference ? label(field.reference, row[name]) : row[name]; }).filter(Boolean).join(' · ');
  }
  function fields() {
    codePreview?.destroy();codePreview=null;
    const definition = schema();
    document.getElementById('form-title').textContent = editing ? 'Editar registro' : 'Nuevo registro';
    document.getElementById('catalog-fields').innerHTML = definition.fields.filter(field => !field.readOnly).map(field => {
      const contextStyle = new URLSearchParams(location.search).get('styleId');
      const value = editing?.[field.name] ?? (field.name === 'EstiloId' ? contextStyle : null) ?? field.defaultValue ?? '';
      const id = 'field-' + field.name, required = field.nullable ? '' : ' required', disabled = editing && definition.keys.includes(field.name) ? ' disabled' : '';
      if (field.type === 'boolean') return `<div class="form-check mb-3"><input class="form-check-input" id="${id}" name="${field.name}" type="checkbox"${value ? ' checked' : ''}><label class="form-check-label" for="${id}">${S.escape(field.label)}</label></div>`;
      const options = field.reference ? records[field.reference].filter(row => row.Activo !== false || String(row[metadata.find(item => item.key === field.reference).keys[0]]) === String(value)).map(row => { const key = metadata.find(item => item.key === field.reference).keys[0], keyValue = String(row[key]); return `<option value="${S.escape(keyValue)}"${keyValue === String(value) ? ' selected' : ''}>${S.escape(label(field.reference, keyValue))}</option>`; }).join('') : '';
      const control = field.reference ? `<select class="form-select" id="${id}" name="${field.name}"${required}${disabled}><option value="">${field.nullable ? 'Sin asignar' : 'Seleccionar…'}</option>${options}</select>` : `<input class="form-control" id="${id}" name="${field.name}" type="${['int', 'decimal'].includes(field.type) ? 'number' : 'text'}" value="${S.escape(value)}"${field.type === 'int' ? ' min="1" step="1"' : field.type === 'decimal' ? ' min="' + (field.zero ? '0' : '0.00000001') + '" step="any"' : ' maxlength="' + field.max + '"'}${required}>`;
      return `<div class="mb-3"><label class="form-label" for="${id}">${S.escape(field.label)}</label>${control}</div>`;
    }).join('');
    initialValues=Object.fromEntries(definition.fields.filter(field=>!field.readOnly).map(field=>{const control=form.elements.namedItem(field.name);return[field.name,field.type==='boolean'?control.checked:control.value===''?null:control.value];}));
    if(entity==='operaciones'&&!editing)codePreview=S.operationCode.bind({code:document.getElementById('field-Codigo'),name:document.getElementById('field-Nombre'),module:document.getElementById('field-AreaId')});
  }
  function list() {
    const definition = schema(), query = S.normalize(document.getElementById('catalog-search').value);
    const columns = definition.fields.filter(field => !field.readOnly);
    const rows = (records[entity] || []).filter(row => S.normalize(columns.map(field => field.reference ? label(field.reference, row[field.name]) : row[field.name]).join(' ')).includes(query));
    document.getElementById('catalog-title').textContent = definition.label;
    document.getElementById('catalog-list').innerHTML = S.table([...columns.map(field => ({ label: field.label, render: row => S.escape(field.type === 'boolean' ? row[field.name] ? 'Sí' : 'No' : field.reference ? label(field.reference, row[field.name]) : row[field.name] ?? 'Sin dato') })), { label: 'Acción', render: row => `<button type="button" class="btn btn-outline-secondary btn-sm" data-edit="${records[entity].indexOf(row)}">Editar</button>` }], rows, definition.label);
    const note = document.getElementById('catalog-note'); note.hidden = entity !== 'habilidades'; note.textContent = 'Marca «Actividad natural o habitual» únicamente para las operaciones que la persona realiza normalmente. Una habilidad adicional no se incluirá automáticamente en el análisis.';
  }
  async function load() {
    await Promise.all(metadata.map(async item => { records[item.key] = await S.api('/api/catalogs/' + item.key); }));
    fields(); list();
  }
  select.addEventListener('change', () => { entity = select.value; editing = null; fields(); list(); S.message(''); });
  document.getElementById('catalog-search').addEventListener('input', list);
  document.getElementById('catalog-cancel').addEventListener('click', () => { editing = null; fields(); });
  document.getElementById('catalog-list').addEventListener('click', event => { const button = event.target.closest('[data-edit]'); if (button) { editing = { ...records[entity][Number(button.dataset.edit)] }; fields(); document.getElementById('form-title').scrollIntoView?.({ block: 'nearest' }); } });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (busy || !form.reportValidity()) return;
    const definition = schema(), values = {};
    for (const field of definition.fields.filter(item => !item.readOnly)) { const control = form.elements.namedItem(field.name),value=field.type === 'boolean' ? control.checked : control.value === '' ? null : control.value;if(editing&&entity==='operaciones'&&value===initialValues[field.name])continue;values[field.name]=value; }
    if(entity==='operaciones'&&!editing)delete values.Codigo;
    if(editing&&entity==='operaciones'&&!Object.keys(values).length){S.message('No hay cambios en la operación.',false);return;}
    const payload = { values }; if (editing) payload.key = Object.fromEntries(definition.keys.map(key => [key, editing[key]]));
    if(editing&&entity==='operaciones'&&Object.hasOwn(values,'AreaId'))payload.previousModuleId=editing.AreaId??null;
    busy = true; document.getElementById('catalog-save').disabled = true;
    try { await S.api('/api/catalogs/' + entity, { method: editing ? 'PUT' : 'POST', body: JSON.stringify(payload) }); editing = null; await load(); S.changed?.(); S.message('Registro guardado en SACOP.', false); }
    catch (error) { S.message(error.message); }
    finally { busy = false; document.getElementById('catalog-save').disabled = false; }
  });
  S.ready = (async () => { metadata = await S.api('/api/catalogs/meta'); const requested = new URLSearchParams(location.search).get('entity'); entity = metadata.some(item => item.key === requested) ? requested : 'estilos'; select.innerHTML = metadata.map(item => `<option value="${item.key}"${item.key === entity ? ' selected' : ''}>${S.escape(item.label)}</option>`).join(''); await load(); })().catch(error => { S.message(error.message); document.getElementById('catalog-save').disabled = true; });
})();
