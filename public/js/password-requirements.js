(() => {
  function mount({ password, confirm, root, submit }) {
    const minimum = password.minLength, maximum = password.maxLength;
    root.classList.add('password-requirements');
    root.innerHTML = '<p class="password-requirements-title">Requisitos de la contraseña</p><ul>' + [
      ['minimum', 'Mínimo ' + minimum + ' caracteres'],
      ['maximum', 'Máximo ' + maximum + ' caracteres'],
      ['content', 'Contenido válido, sin usar solo espacios'],
      ['confirmation', 'Las contraseñas coinciden']
    ].map(([key, text]) => '<li data-password-rule="' + key + '"><span class="password-rule-icon" aria-hidden="true"></span><span class="password-rule-state"></span><span>' + text + '</span></li>').join('') + '</ul><p class="password-requirements-status" role="status" aria-live="polite" aria-atomic="true"></p>';
    const status = root.querySelector('.password-requirements-status');
    function state() {
      const value = password.value;
      return {
        minimum: value.length >= minimum,
        maximum: value.length > 0 && value.length <= maximum,
        content: Boolean(value.trim()) && !value.includes('\0'),
        confirmation: Boolean(value) && value === confirm.value
      };
    }
    function passwordMessage() {
      const value = state();
      if (!value.minimum) return 'Utiliza al menos ' + minimum + ' caracteres.';
      if (!value.maximum) return 'Utiliza como máximo ' + maximum + ' caracteres.';
      if (!value.content) return 'La contraseña no puede contener solo espacios ni caracteres no válidos.';
      return '';
    }
    function message() {
      const value = state(), error = passwordMessage();
      if (error) return error;
      if (!value.confirmation) return confirm.value ? 'Las contraseñas no coinciden.' : 'Confirma la contraseña.';
      return '';
    }
    function update() {
      const values = state(), complete = Object.values(values).every(Boolean);
      for (const [key, met] of Object.entries(values)) {
        const item = root.querySelector('[data-password-rule="' + key + '"]');
        item.dataset.met = String(met);
        item.querySelector('.password-rule-icon').textContent = met ? '✓' : '○';
        item.querySelector('.password-rule-state').textContent = met ? 'Cumplido: ' : 'Pendiente: ';
      }
      const text = complete ? 'La contraseña cumple todos los requisitos.' : !password.value && !confirm.value ? 'Completa los requisitos para continuar.' : message();
      if (status.textContent !== text) status.textContent = text;
      root.dataset.complete = String(complete);
      password.setCustomValidity(password.value ? passwordMessage() : '');
      confirm.setCustomValidity(confirm.value && !values.confirmation ? 'Las contraseñas no coinciden.' : '');
      if (submit) submit.disabled = !complete;
      return complete;
    }
    for (const input of [password, confirm]) for (const event of ['input', 'change']) input.addEventListener(event, update);
    update();
    return { update, valid: () => Object.values(state()).every(Boolean), message, passwordMessage };
  }
  window.SACOPPasswordRequirements = { mount };
})();
