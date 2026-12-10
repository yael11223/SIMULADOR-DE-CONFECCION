(() => {
  const S = window.SACOP, e = S.escape, $ = id => document.getElementById(id);
  const roles = { admin: 'Administrador', administrativos: 'Coordinador de área', ingenieria: 'Ingeniería', 'lideres-linea': 'Líderes de línea' };
  let users = [], currentUserId = null;
  function render() {
    const text = S.normalize($('user-search').value), role = $('user-role-filter').value;
    const filtered = users.filter(user => (!role || user.role === role) && S.normalize(user.name + ' ' + user.username).includes(text));
    $('user-stats').innerHTML = Object.entries(roles).map(([key, label]) => '<div class="stat-card"><span class="stat-icon"><i class="bi bi-' + (key === 'admin' ? 'shield-lock' : key === 'ingenieria' ? 'gear-wide-connected' : key === 'lideres-linea' ? 'diagram-3' : 'briefcase') + '" aria-hidden="true"></i></span><div><span>' + e(label) + '</span><strong>' + users.filter(user => user.role === key).length + '</strong></div></div>').join('');
    S.ui.grid('users-list', {
      caption: 'Cuentas de acceso al sistema', rows: filtered,
      columns: [
        { label: 'Persona', render: user => '<strong>' + e(user.name) + '</strong>' },
        { label: 'Usuario', render: user => e(user.username) },
        { label: 'Rol', render: user => '<span class="user-role-label">' + e(user.roleName) + '</span>' },
        { label: 'Módulo y línea a cargo', render: user => user.role === 'lideres-linea' ? '<button type="button" class="btn btn-sm btn-outline-primary" data-leader-module="' + e(user.id) + '">Asignar módulo / línea</button>' : '—' },
        { label: 'Acceso', render: user => '<a href="/login/' + e(user.role) + '">Login de ' + e(user.roleName) + '</a>' },
        { label: 'Estado', render: user => S.ui.status(user.active) },
        { label: 'Acciones', render: user => {
          const reason = user.id === currentUserId ? 'No puedes eliminar tu propia cuenta.' : user.role === 'admin' && user.active && users.filter(row => row.role === 'admin' && row.active).length <= 1 ? 'Debe conservarse un administrador activo.' : '';
          return '<button type="button" class="btn btn-sm btn-outline-danger" data-delete-user="' + e(user.id) + '" aria-label="Eliminar usuario ' + e(user.name) + '"' + (reason ? ' disabled title="' + e(reason) + '"' : '') + '><i class="bi bi-trash me-1" aria-hidden="true"></i>Eliminar</button>';
        } }
      ]
    });
  }
  async function load() { users = await S.api('/api/auth/users'); render(); }
  $('user-search').addEventListener('input', render);
  $('user-role-filter').addEventListener('change', render);
  $('users-list').addEventListener('click', event => {
    const button = event.target.closest('[data-leader-module], [data-delete-user]'); if (!button || button.disabled) return;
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
  $('new-user').addEventListener('click', () => {
    const node = S.ui.modal({
      title: 'Crear usuario', submit: 'Crear cuenta',
      body: '<div class="user-account-form"><div><label class="form-label" for="account-name">Nombre de la persona</label><input class="form-control" id="account-name" autocomplete="name" minlength="3" maxlength="150" placeholder="Nombre completo" required></div>' +
        '<div><label class="form-label" for="account-username">Usuario de acceso</label><input class="form-control" id="account-username" autocomplete="off" autocapitalize="none" spellcheck="false" minlength="3" maxlength="80" aria-describedby="account-username-hint" required><small class="form-text" id="account-username-hint">Sin espacios. Puede incluir letras, números, punto, guion, guion bajo o @.</small></div>' +
        '<div><label class="form-label" for="account-role">Rol</label><select class="form-select" id="account-role" required><option value="">Seleccionar rol…</option>' + Object.entries(roles).map(([key, label]) => '<option value="' + key + '">' + label + '</option>').join('') + '</select><small class="form-text">La cuenta solo podrá ingresar desde el login correspondiente a este rol.</small></div>' +
        '<div><label class="form-label" for="account-password">Contraseña inicial</label><div class="account-password-wrap"><input class="form-control" id="account-password" type="password" autocomplete="new-password" minlength="15" maxlength="128" aria-describedby="account-password-hint" required><button type="button" class="icon-button" id="account-toggle-password" aria-label="Mostrar contraseña" aria-controls="account-password" aria-pressed="false"><i class="bi bi-eye" aria-hidden="true"></i></button></div><small class="form-text" id="account-password-hint">De 15 a 128 caracteres. Puedes usar una frase.</small></div>' +
        '<div><label class="form-label" for="account-confirm">Confirmar contraseña</label><input class="form-control" id="account-confirm" type="password" autocomplete="new-password" minlength="15" maxlength="128" required></div></div>',
      onClose() { node.querySelectorAll('input[type=password], #account-password').forEach(input => { input.value = ''; }); },
      async onSubmit(dialog) {
        const value = id => dialog.querySelector('#' + id).value;
        if (value('account-password') !== value('account-confirm')) throw Error('Las contraseñas no coinciden.');
        const created = await S.api('/api/auth/users', { method: 'POST', body: JSON.stringify({ name: value('account-name'), username: value('account-username'), role: value('account-role'), password: value('account-password') }) });
        users.push(created); users.sort((a, b) => a.name.localeCompare(b.name, 'es')); render();
        S.message('Cuenta creada para ' + created.name + '. Su acceso corresponde al perfil ' + created.roleName + '.' + (created.role === 'lideres-linea' ? ' Usa Asignar / ver módulo para indicar qué módulo tiene a cargo.' : ''), false);
      }
    });
    node.querySelector('#account-toggle-password').addEventListener('click', event => {
      const button = event.currentTarget, input = node.querySelector('#account-password'), visible = input.type === 'password';
      input.type = visible ? 'text' : 'password'; button.setAttribute('aria-pressed', String(visible)); button.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña'); button.querySelector('i').className = 'bi bi-' + (visible ? 'eye-slash' : 'eye');
    });
  });
  S.ready = (async () => {
    try {
      const session = await S.sessionReady;
      if (session.user.role !== 'admin') throw Error('Esta sección está disponible únicamente para el administrador.');
      currentUserId = String(session.user.id);
      await load();
    } catch (error) { $('new-user').disabled = true; S.message(error.message); }
  })();
})();
