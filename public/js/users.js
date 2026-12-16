(() => {
  const S = window.SACOP, e = S.escape, $ = id => document.getElementById(id);
  const roles = { admin: 'Administrador', administrativos: 'Coordinador de área', ingenieria: 'Ingeniería', 'lideres-linea': 'Líderes de línea' };
  let users = [], currentUserId = null, currentSession = null, refreshing = false;
  const activity = value => value ? new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'short', timeStyle: 'short' }).format(new Date(value)) : 'Sin sesión activa';
  function render({ preservePage = false } = {}) {
    const text = S.normalize($('user-search').value), role = $('user-role-filter').value, connection = $('user-connection-filter').value, state = $('user-status-filter').value;
    const registered = users.filter(user => !user.deletedAt);
    const filtered = users.filter(user => (state === 'deleted' ? Boolean(user.deletedAt) : !user.deletedAt && (!state || Boolean(user.active) === (state === 'active'))) && (!role || user.role === role) && (!connection || Boolean(user.online) === (connection === 'online')) && S.matchesSearch(user.name + ' ' + user.username + ' ' + (user.roleName || roles[user.role] || ''), text));
    $('user-presence-summary').textContent = users.filter(user => user.online).length + ' usuarios en línea · Actualización cada 30 segundos.';
    $('user-stats').innerHTML = Object.entries(roles).map(([key, label]) => '<div class="stat-card"><span class="stat-icon"><i class="bi bi-' + (key === 'admin' ? 'shield-lock' : key === 'ingenieria' ? 'gear-wide-connected' : key === 'lideres-linea' ? 'diagram-3' : 'briefcase') + '" aria-hidden="true"></i></span><div><span>' + e(label) + '</span><strong>' + registered.filter(user => user.role === key).length + '</strong></div></div>').join('');
    S.ui.grid('users-list', {
      preservePage,
      caption: 'Cuentas de acceso al sistema', rows: filtered,
      columns: [
        { label: 'Persona', render: user => '<strong>' + e(user.name) + '</strong>' },
        { label: 'Usuario', render: user => e(user.username) },
        { label: 'Rol', render: user => '<span class="user-role-label">' + e(user.roleName) + '</span>' },
        { label: 'Conexión', render: user => '<span class="status-pill ' + (user.online ? 'status-active' : 'status-inactive') + '">' + (user.online ? 'En línea' : 'Sin conexión') + '</span><span class="record-subtitle d-block mt-1">' + (user.lastSeenAt ? 'Última actividad: ' : '') + e(activity(user.lastSeenAt)) + '</span>' },
        { label: 'Módulo y línea a cargo', render: user => !user.deletedAt && user.role === 'lideres-linea' ? '<button type="button" class="btn btn-sm btn-outline-primary" data-leader-module="' + e(user.id) + '"'+(!user.active?' disabled title="Activa la cuenta para cambiar su asignación."':'')+'>Asignar módulo / línea</button>' : '—' },
        { label: 'Acceso', render: user => user.deletedAt ? 'Acceso revocado' : '<a href="/login/' + e(user.role) + '">Login de ' + e(user.roleName) + '</a>' },
        { label: 'Estado', render: user => user.deletedAt ? '<span class="status-pill status-inactive">Eliminada</span><span class="record-subtitle d-block mt-1">'+e(activity(user.deletedAt))+'</span>' : S.ui.status(user.active) },
        { label: 'Acciones', render: user => {
          if (user.deletedAt) return '<button type="button" class="btn btn-sm btn-outline-primary" data-restore-user="'+e(user.id)+'"><i class="bi bi-arrow-counterclockwise me-1" aria-hidden="true"></i>Restaurar cuenta</button>';
          const reason = user.id === currentUserId ? 'No puedes eliminar tu propia cuenta.' : user.role === 'admin' && user.active && users.filter(row => row.role === 'admin' && row.active).length <= 1 ? 'Debe conservarse un administrador activo.' : '';
          const stateReason = user.id === currentUserId ? 'No puedes desactivar tu propia cuenta.' : user.active && reason ? reason : '';
          return '<div class="user-management-actions"><button type="button" class="btn btn-sm btn-outline-primary" data-edit-user="'+e(user.id)+'" aria-label="Editar usuario '+e(user.name)+'"><i class="bi bi-pencil me-1" aria-hidden="true"></i>Editar</button><button type="button" class="btn btn-sm btn-outline-secondary" data-user-password="'+e(user.id)+'" aria-label="Cambiar contraseña de '+e(user.name)+'"><i class="bi bi-key me-1" aria-hidden="true"></i>Contraseña</button><button type="button" class="btn btn-sm '+(user.active?'btn-outline-warning':'btn-outline-success')+'" data-user-status="'+e(user.id)+'" aria-label="'+(user.active?'Desactivar':'Activar')+' cuenta de '+e(user.name)+'"'+(stateReason?' disabled title="'+e(stateReason)+'"':'')+'><i class="bi bi-'+(user.active?'pause-circle':'play-circle')+' me-1" aria-hidden="true"></i>'+(user.active?'Desactivar':'Activar')+'</button><button type="button" class="btn btn-sm btn-outline-danger" data-delete-user="' + e(user.id) + '" aria-label="Eliminar usuario ' + e(user.name) + '"' + (reason ? ' disabled title="' + e(reason) + '"' : '') + '><i class="bi bi-trash me-1" aria-hidden="true"></i>Eliminar</button></div>';
        } }
      ]
    });
  }
  async function load({ background = false } = {}) { if (refreshing) return; refreshing = true; if ($('refresh-users')) $('refresh-users').disabled = true; try { const result = await S.api('/api/auth/users?includeDeleted=true'); if (background && (document.hidden || document.querySelector('dialog[open]') || document.activeElement?.matches('input, select, textarea'))) return; users = result; render({ preservePage: background }); } finally { refreshing = false; if ($('refresh-users')) $('refresh-users').disabled = false; } }
  $('user-search').addEventListener('input', render);
  $('user-role-filter').addEventListener('change', render);
  $('user-connection-filter').addEventListener('change', render);
  $('user-status-filter').addEventListener('change', render);
  $('refresh-users').addEventListener('click', () => load().catch(error => S.message(error.message)));
  $('users-list').addEventListener('click', event => {
    const button = event.target.closest('[data-leader-module], [data-delete-user], [data-edit-user], [data-user-password], [data-user-status], [data-restore-user]'); if (!button || button.disabled) return;
    for (const [key, handler] of [['editUser', editUser], ['userPassword', changePassword], ['userStatus', changeStatus], ['restoreUser', restoreUser]]) if (button.dataset[key]) {
      const user = users.find(row => row.id === button.dataset[key]); if (user) handler(user); return;
    }
    if (button.dataset.deleteUser) {
      const user = users.find(row => row.id === button.dataset.deleteUser); if (!user) return;
      S.ui.modal({ title: 'Eliminar usuario', submit: 'Eliminar usuario', danger: true,
        body: '<p>¿Estás seguro de que deseas eliminar esta cuenta?</p><div class="alert alert-light border"><strong>' + e(user.name) + '</strong><span class="d-block small mt-1">Usuario: ' + e(user.username) + ' · ' + e(user.roleName) + '</span></div><p class="small muted mb-0">La cuenta dejará de aparecer en la lista y no podrá iniciar sesión. Sus sesiones se cerrarán y su historial de producción se conservará.</p>',
        async onSubmit() {
          await S.api('/api/auth/users/' + encodeURIComponent(user.id), { method: 'DELETE', body: '{}' });
          users = users.filter(row => row.id !== user.id); render();
          S.message('Cuenta de ' + user.name + ' eliminada. Su acceso quedó revocado.', false);
        }
      });
      return;
    }
    (async () => {
      button.disabled = true;
      try {
        const id = button.dataset.leaderModule, settings = await S.api('/api/auth/users/' + id + '/module');
        const dialog=S.ui.modal({ title: 'Módulo y línea a cargo · ' + settings.user.name, submit: 'Guardar asignación',
          body: '<label class="form-label" for="leader-module">Módulo de producción</label><select id="leader-module" class="form-select"><option value="">Sin módulo asignado</option>' + settings.modules.map(module => '<option value="' + e(module.id) + '"' + (module.id === settings.user.moduleId ? ' selected' : '') + '>' + e(module.name) + '</option>').join('') + '</select><label class="form-label mt-3" for="leader-line">Línea a cargo</label><select id="leader-line" class="form-select"><option value="">Ambas líneas</option>'+(settings.lines||[]).map(line=>'<option value="'+e(line.id)+'"'+(line.id===settings.user.lineId?' selected':'')+'>'+e(S.lineName(line.name))+'</option>').join('')+'</select><p class="form-text mt-3">Para líderes distintos en Ensamble, asigna Ensamble + Línea 1 a uno y Ensamble + Línea 2 al otro. Cada líder verá únicamente las operaciones activas de los estilos que se producen en su línea.</p>',
          async onSubmit(dialog) {
            const moduleId=dialog.querySelector('#leader-module').value||null;
            await S.api('/api/auth/users/' + id + '/module', { method: 'PUT', body: JSON.stringify({ moduleId,...(settings.lines?.length?{lineId:moduleId?dialog.querySelector('#leader-line').value||null:null}:{}) }) });
            S.message('Asignación del módulo guardada para ' + settings.user.name + '.', false);
          }
        });
        const moduleControl=dialog.querySelector('#leader-module'),lineControl=dialog.querySelector('#leader-line');
        lineControl.disabled=!moduleControl.value;moduleControl.addEventListener('change',()=>{lineControl.disabled=!moduleControl.value;if(!moduleControl.value)lineControl.value='';});
      } catch (error) { S.message(error.message); }
      finally { button.disabled = false; }
    })();
  });
  function applyUser(result) {
    if (result.reauthenticate) { location.replace('/login/admin'); return; }
    const index = users.findIndex(row => row.id === result.user.id);
    if (index >= 0) users[index] = { ...users[index], ...result.user, ...(result.sessionsRevoked ? { online: false, lastSeenAt: null } : {}) };
    users.sort((a, b) => a.name.localeCompare(b.name, 'es')); render();
    if (result.user.id === currentUserId) {
      Object.assign(currentSession.user, result.user);
      if ($('session-name')) $('session-name').textContent = result.user.name;
      const identity = document.querySelector('.session-identity'); if (identity) identity.title = result.user.name + ' · ' + result.user.roleName;
    }
  }
  function revealUser(user, state = '') {
    $('user-search').value = user.username;
    $('user-role-filter').value = ''; $('user-connection-filter').value = ''; $('user-status-filter').value = state;
  }
  function restoreUser(user) {
    S.ui.modal({ title: 'Restaurar cuenta eliminada', submit: 'Restaurar cuenta',
      body: '<p>¿Deseas recuperar la cuenta de <strong>'+e(user.name)+'</strong>?</p><div class="info-panel">Usuario: '+e(user.username)+' · '+e(user.roleName)+'</div><p class="small muted mt-3 mb-0">Se conservarán su identidad, contraseña e historial. Volverá como cuenta desactivada y sin sesiones. Revisa sus datos y cambia la contraseña si corresponde; después podrás activarla para permitir el acceso.</p>',
      async onSubmit() {
        const result = await S.api('/api/auth/users/'+encodeURIComponent(user.id)+'/restore', { method: 'POST', body: '{}' });
        revealUser(result.user, 'inactive'); applyUser(result);
        S.message('Cuenta de '+user.name+' restaurada y desactivada. Revisa sus datos antes de pulsar Activar.', false);
      }
    });
  }
  function editUser(user) {
    const own = user.id === currentUserId;
    S.ui.modal({ title: 'Editar usuario', submit: 'Guardar cambios',
      body: '<div class="user-account-form"><div><label class="form-label" for="edit-account-name">Nombre de la persona</label><input id="edit-account-name" class="form-control" value="'+e(user.name)+'" minlength="3" maxlength="150" autocomplete="name" required></div><div><label class="form-label" for="edit-account-username">Usuario de acceso</label><input id="edit-account-username" class="form-control" value="'+e(user.username)+'" minlength="3" maxlength="80" autocomplete="off" autocapitalize="none" spellcheck="false" required><small class="form-text">Debe ser único. Sin espacios; de 3 a 80 caracteres.</small></div><div><label class="form-label" for="edit-account-role">Rol</label><select id="edit-account-role" class="form-select" required'+(own?' disabled':'')+'>'+Object.entries(roles).map(([key,label])=>'<option value="'+key+'"'+(key===user.role?' selected':'')+'>'+label+'</option>').join('')+'</select><small class="form-text">'+(own?'Tu cuenta conserva el rol de Administrador.':'El usuario solo podrá entrar desde el login de su rol.')+'</small></div><div class="info-panel">Cambiar el usuario de acceso o el rol cierra sus sesiones. '+(own?'Si cambias tu usuario de acceso, tendrás que iniciar sesión de nuevo.':'Cambiar únicamente el nombre mantiene sus sesiones abiertas.')+'</div></div>',
      async onSubmit(dialog) {
        const payload = { name: dialog.querySelector('#edit-account-name').value, username: dialog.querySelector('#edit-account-username').value, role: dialog.querySelector('#edit-account-role').value };
        const controls = [...dialog.querySelectorAll('input, select')]; controls.forEach(control => { control.disabled = true; });
        try {
          const result = await S.api('/api/auth/users/'+encodeURIComponent(user.id), { method: 'PUT', body: JSON.stringify(payload) });
          applyUser(result); if (!result.reauthenticate) S.message('Datos de '+result.user.name+' actualizados.'+(result.sessionsRevoked?' Debe iniciar sesión nuevamente.':''), false);
        } finally { controls.forEach(control => { if (control.id !== 'edit-account-role' || !own) control.disabled = false; }); }
      }
    });
  }
  function passwordFields(label) {
    return '<div><label class="form-label" for="account-password">'+e(label)+'</label><div class="account-password-wrap"><input class="form-control" id="account-password" type="password" autocomplete="new-password" minlength="8" maxlength="128" aria-describedby="account-password-hint account-password-requirements" required><button type="button" class="icon-button" id="account-toggle-password" aria-label="Mostrar contraseña" aria-controls="account-password" aria-pressed="false"><i class="bi bi-eye" aria-hidden="true"></i></button></div><small class="form-text" id="account-password-hint">De 8 a 128 caracteres. Puedes usar letras, números, símbolos o una frase.</small></div><div><label class="form-label" for="account-confirm">Confirmar contraseña</label><input class="form-control" id="account-confirm" type="password" autocomplete="new-password" minlength="8" maxlength="128" aria-describedby="account-password-requirements" required></div><div id="account-password-requirements"></div>';
  }
  function configurePassword(node) {
    const requirements = window.SACOPPasswordRequirements.mount({ password: node.querySelector('#account-password'), confirm: node.querySelector('#account-confirm'), root: node.querySelector('#account-password-requirements'), submit: node.querySelector('#modal-submit') });
    node.querySelector('#account-toggle-password').addEventListener('click', event => {
      const button = event.currentTarget, input = node.querySelector('#account-password'), visible = input.type === 'password';
      input.type = visible ? 'text' : 'password'; button.setAttribute('aria-pressed', String(visible)); button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña'); button.querySelector('i').className = 'bi bi-' + (visible ? 'eye-slash' : 'eye');
    });
    return requirements;
  }
  function erasePassword(node) { node.querySelectorAll('input[type=password], #account-password').forEach(input => { input.value = ''; }); }
  function changePassword(user) {
    let requirements;
    const node = S.ui.modal({ title: 'Cambiar contraseña', submit: 'Cambiar contraseña',
      body: '<div class="user-account-form"><div class="info-panel"><strong>'+e(user.name)+'</strong><span class="d-block">'+e(user.username)+' · '+e(user.roleName)+'</span></div>'+passwordFields('Nueva contraseña')+'<div class="info-panel">Se cerrarán todas las sesiones de esta cuenta. '+(user.id===currentUserId?'Al guardar, tendrás que iniciar sesión con tu nueva contraseña.':'La persona tendrá que iniciar sesión con la nueva contraseña.')+'</div></div>',
      onClose() { erasePassword(node); },
      async onSubmit(dialog) {
        if (!requirements.valid()) throw Error(requirements.message());
        const payload = { password: dialog.querySelector('#account-password').value }, controls = [...dialog.querySelectorAll('input, #account-toggle-password')];
        controls.forEach(control => { control.disabled = true; });
        try {
          const result = await S.api('/api/auth/users/'+encodeURIComponent(user.id)+'/password', { method: 'PUT', body: JSON.stringify(payload) });
          applyUser(result); if (!result.reauthenticate) S.message('Contraseña de '+user.name+' actualizada. Sus sesiones se cerraron.', false);
        } finally { controls.forEach(control => { control.disabled = false; }); }
      }
    });
    requirements = configurePassword(node);
  }
  function changeStatus(user) {
    const active = !user.active, action = active ? 'Activar' : 'Desactivar';
    S.ui.modal({ title: action+' cuenta', submit: action+' cuenta', danger: !active,
      body: '<p>¿Deseas '+(active?'activar':'desactivar')+' la cuenta de <strong>'+e(user.name)+'</strong>?</p><div class="info-panel">Usuario: '+e(user.username)+' · '+e(user.roleName)+'</div><p class="small muted mt-3 mb-0">'+(active?'Podrá iniciar sesión nuevamente con su usuario y contraseña.':'Se cerrarán sus sesiones y no podrá iniciar sesión hasta que un administrador reactive su cuenta.')+' Sus asignaciones e historial de producción se conservarán.</p>',
      async onSubmit() {
        const result = await S.api('/api/auth/users/'+encodeURIComponent(user.id)+'/status', { method: 'PATCH', body: JSON.stringify({ active }) });
        applyUser(result); S.message('Cuenta de '+user.name+' '+(active?'activada. Puede iniciar sesión.':'desactivada. Su acceso quedó suspendido.'), false);
      }
    });
  }
  $('new-user').addEventListener('click', () => {
    let passwordRequirements;
    const node = S.ui.modal({
      title: 'Crear usuario', submit: 'Crear cuenta',
      body: '<div class="user-account-form"><div><label class="form-label" for="account-name">Nombre de la persona</label><input class="form-control" id="account-name" autocomplete="name" minlength="3" maxlength="150" placeholder="Nombre completo" required></div>' +
        '<div><label class="form-label" for="account-username">Usuario de acceso</label><input class="form-control" id="account-username" autocomplete="off" autocapitalize="none" spellcheck="false" minlength="3" maxlength="80" aria-describedby="account-username-hint" required><small class="form-text" id="account-username-hint">Sin espacios. Puede incluir letras, números, punto, guion, guion bajo o @.</small></div>' +
        '<div><label class="form-label" for="account-role">Rol</label><select class="form-select" id="account-role" required><option value="">Seleccionar rol…</option>' + Object.entries(roles).map(([key, label]) => '<option value="' + key + '">' + label + '</option>').join('') + '</select><small class="form-text">La cuenta solo podrá ingresar desde el login correspondiente a este rol.</small></div>' +
        passwordFields('Contraseña inicial')+'</div>',
      onClose() { erasePassword(node); },
      async onSubmit(dialog) {
        const value = id => dialog.querySelector('#' + id).value;
        if (!passwordRequirements.valid()) throw Error(passwordRequirements.message());
        const payload = { name: value('account-name'), username: value('account-username'), role: value('account-role'), password: value('account-password') };
        const controls = [...dialog.querySelectorAll('.user-account-form input, .user-account-form select, #account-toggle-password')];
        controls.forEach(input => { input.disabled = true; });
        try {
          const created = await S.api('/api/auth/users', { method: 'POST', body: JSON.stringify(payload) });
          users.push(created); users.sort((a, b) => a.name.localeCompare(b.name, 'es')); revealUser(created); render();
          S.message('Cuenta creada para ' + created.name + '. Su acceso corresponde al perfil ' + created.roleName + '.' + (created.role === 'lideres-linea' ? ' Usa Asignar / ver módulo para indicar qué módulo tiene a cargo.' : ''), false);
        } finally { controls.forEach(input => { input.disabled = false; }); }
      }
    });
    passwordRequirements = configurePassword(node);
  });
  S.ready = (async () => {
    try {
      const session = await S.sessionReady;
      if (session.user.role !== 'admin') throw Error('Esta sección está disponible únicamente para el administrador.');
      currentUserId = String(session.user.id);
      currentSession = session;
      await load();
      setInterval(() => { if (!document.hidden && !document.querySelector('dialog[open]') && !document.activeElement?.matches('input, select, textarea')) load({ background: true }).catch(() => {}); }, 30000);
    } catch (error) { $('new-user').disabled = true; S.message(error.message); }
  })();
})();
