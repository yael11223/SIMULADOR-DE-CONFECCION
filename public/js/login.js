(() => {
  const profiles = new Map([
    ['admin', { name: 'Administrador', icon: 'bi-shield-lock', description: 'Accede a tu espacio de gestión y configuración general de SACOP.' }],
    ['administrativos', { name: 'Coordinador de área', icon: 'bi-briefcase', description: 'Configura la jornada y los bihorarios, coordina los módulos y da seguimiento a las órdenes.' }],
    ['ingenieria', { name: 'Ingeniería', icon: 'bi-gear-wide-connected', description: 'Tu espacio para revisar operaciones, tiempos estándar y capacidad de producción.' }],
    ['lideres-linea', { name: 'Líderes de línea', icon: 'bi-diagram-3', description: 'Tu espacio para coordinar al equipo y dar seguimiento al trabajo de las líneas.' }]
  ]);
  const profileKey = location.pathname.replace(/\/$/, '').split('/')[2], profile = profiles.get(profileKey);
  const $ = id => document.getElementById(id), form = $('login-form'), fields = $('login-fields');
  const user = $('login-user'), password = $('login-password'), name = $('login-name'), confirm = $('login-confirm');
  const toggle = $('login-toggle-password'), feedback = $('login-feedback'), submit = $('login-submit');
  let setup = false, busy = false, passwordRequirements;

  function notify(message) { feedback.hidden = !message; feedback.textContent = message; feedback.dataset.error = 'true'; if (message) feedback.focus(); }
  async function request(path, body) {
    let response;
    try { response = await fetch(path, { method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, ...(body ? { body: JSON.stringify(body) } : {}) }); }
    catch { throw Error('No fue posible comunicar con SACOP. Comprueba tu conexión e intenta nuevamente.'); }
    const value = await response.json();
    if (!response.ok) throw Object.assign(Error(value.message || 'No fue posible iniciar sesión.'), { status: response.status });
    return value.data;
  }
  function fieldError(input, message = '') {
    const error = $(input.id + '-error'); error.hidden = !message; error.textContent = message;
    input.setAttribute('aria-invalid', String(Boolean(message)));
  }
  function passwordVisible(visible) {
    password.type = visible ? 'text' : 'password';
    toggle.setAttribute('aria-pressed', String(visible)); toggle.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
    toggle.querySelector('i').className = 'bi ' + (visible ? 'bi-eye-slash' : 'bi-eye');
  }

  if (profile) {
    document.body.dataset.profile = profileKey; document.title = profile.name + ' · Iniciar sesión · SACOP';
    $('login-profiles').hidden = true; document.querySelector('.login-welcome').textContent = 'Inicio de sesión';
    $('login-title').textContent = profile.name; document.querySelector('.login-description').textContent = profile.description;
    const icon = $('login-profile-icon'); icon.querySelector('i').className = 'bi ' + profile.icon; icon.hidden = false;
    const back = document.querySelector('.login-back'); back.hidden = false; back.href = '/login.html';
    back.replaceChildren(back.querySelector('i'), document.createTextNode('Cambiar perfil'));
    const skip = document.querySelector('.login-skip'); skip.href = '#login-user'; skip.textContent = 'Ir al formulario de acceso';
    form.hidden = false;
  }

  toggle.addEventListener('click', () => passwordVisible(password.type === 'password'));
  for (const input of [user, password, name, confirm]) input.addEventListener('input', () => { fieldError(input); feedback.hidden = true; });
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (busy || !profile) return;
    feedback.hidden = true;
    fieldError(user, user.value.trim() ? '' : 'Escribe tu usuario.');
    fieldError(password, password.value ? (setup ? passwordRequirements.passwordMessage() : '') : 'Escribe tu contraseña.');
    if (setup) { fieldError(name, name.value.trim().length >= 3 ? '' : 'Escribe tu nombre completo.'); fieldError(confirm, confirm.value === password.value && confirm.value ? '' : 'Las contraseñas no coinciden.'); }
    if (setup && !passwordRequirements.update()) { notify(passwordRequirements.message()); return; }
    const invalid = (setup ? [name, user, password, confirm] : [user, password]).find(input => input.getAttribute('aria-invalid') === 'true');
    if (invalid) { invalid.focus(); return; }
    busy = true; fields.disabled = true; submit.querySelector('span').textContent = setup ? 'Creando cuenta…' : 'Verificando…';
    let navigating = false;
    try {
      const result = await request('/api/auth/' + (setup ? 'bootstrap' : 'login'), { username: user.value.trim(), password: password.value, ...(setup ? { name: name.value.trim() } : { role: profileKey }) });
      password.value = ''; confirm.value = ''; passwordVisible(false); passwordRequirements?.update();
      if (!['/ordenes.html', '/usuarios.html', '/avances.html'].includes(result.destination)) throw Error('No fue posible abrir el sistema. Intenta nuevamente.');
      navigating = true; location.replace(result.destination);
    } catch (error) { password.value = ''; confirm.value = ''; passwordVisible(false); passwordRequirements?.update(); notify(error.message); }
    finally { busy = false; if (!navigating) { fields.disabled = false; submit.querySelector('span').textContent = setup ? 'Crear cuenta de administrador' : 'Iniciar sesión'; } }
  });

  (async () => {
    const session = await request('/api/auth/session');
    if (!profile) { document.querySelector('.login-back').hidden = !session.user; return; }
    if (profileKey === 'admin' && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
      let status;
      try { status = await request('/api/auth/bootstrap'); }
      catch (error) { if (error.status !== 403) throw error; }
      if (status?.required) {
        setup = true; document.querySelector('.login-welcome').textContent = 'Primera configuración';
        document.querySelector('.login-description').textContent = 'Crea tu cuenta de administrador para comenzar.';
        for (const input of [name, confirm]) { input.disabled = false; input.required = true; }
        $('login-name-field').hidden = false; $('login-confirm-field').hidden = false;
        $('login-setup-note').hidden = false; $('login-password-hint').hidden = false;
        password.autocomplete = 'new-password'; password.minLength = 8; confirm.minLength = 8;
        $('login-password-requirements').hidden = false;
        for (const input of [password, confirm]) input.setAttribute('aria-describedby', input.getAttribute('aria-describedby') + ' login-password-requirements');
        passwordRequirements = window.SACOPPasswordRequirements.mount({ password, confirm, root: $('login-password-requirements'), submit });
        submit.querySelector('span').textContent = 'Crear cuenta de administrador';
        document.querySelector('.login-skip').href = '#login-name';
      }
    }
    fields.disabled = false;
  })().catch(error => notify(error.message));
})();
