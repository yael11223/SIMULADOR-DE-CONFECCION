(() => {
  const S = window.SACOP;
  const sectionNames = { inicio: 'Espacio de trabajo', dashboard: 'Análisis productivo', diagnostico: 'Análisis productivo', recomendaciones: 'Análisis productivo', extraordinarios: 'Análisis productivo', operaciones: 'Catálogos y operación', operarios: 'Catálogos y operación', modulos: 'Catálogos y operación', ordenes: 'Catálogos y operación', horarios: 'Catálogos y operación', integracion: 'Gestión de datos' };
  function stored(key, fallback) {
    try { return sessionStorage.getItem(key) ?? fallback; } catch { return fallback; }
  }
  function store(key, value) {
    try { sessionStorage.setItem(key, value); } catch { /* La navegación también funciona sin almacenamiento. */ }
  }

  async function initialize() {
    const fragments = await Promise.all(['sidebar', 'header', 'dialogs'].map(async name => {
      const response = await fetch('/components/' + name + '.html');
      if (!response.ok) throw new Error('No se pudo cargar el componente ' + name);
      return response.text();
    }));
    document.getElementById('app-shell').innerHTML = fragments.join('');
    const page = document.body.dataset.page;
    document.querySelector('[data-nav="' + page + '"]')?.classList.add('active');
    document.querySelector('[data-nav="' + page + '"]')?.setAttribute('aria-current', 'page');
    document.getElementById('current-section').textContent = sectionNames[page];
    const mobile = window.matchMedia('(max-width: 991.98px)');
    const toggle = document.getElementById('sidebar-toggle');
    if (stored('sacop:sidebar', 'expanded') === 'collapsed') document.body.classList.add('sidebar-collapsed');
    function syncMenu() {
      const expanded = mobile.matches ? document.body.classList.contains('sidebar-open') : !document.body.classList.contains('sidebar-collapsed');
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.setAttribute('aria-label', expanded ? 'Contraer menú' : 'Abrir menú');
      document.getElementById('sidebar').inert = mobile.matches && !expanded;
    }
    toggle.addEventListener('click', () => {
      if (mobile.matches) document.body.classList.toggle('sidebar-open');
      else {
        document.body.classList.toggle('sidebar-collapsed');
        store('sacop:sidebar', document.body.classList.contains('sidebar-collapsed') ? 'collapsed' : 'expanded');
      }
      syncMenu();
      if (mobile.matches && document.body.classList.contains('sidebar-open')) {
        document.querySelector('.sidebar a')?.focus();
      }
    });
    function closeMobileMenu() {
      const wasOpen = document.body.classList.contains('sidebar-open');
      document.body.classList.remove('sidebar-open');
      syncMenu();
      if (wasOpen) toggle.focus();
    }
    document.querySelector('.sidebar-backdrop').addEventListener('click', closeMobileMenu);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') closeMobileMenu();
      if (event.key === 'Tab' && mobile.matches && document.body.classList.contains('sidebar-open')) {
        const links = [...document.querySelectorAll('.sidebar a')];
        const first = links[0], last = links[links.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    mobile.addEventListener('change', closeMobileMenu);
    syncMenu();

    S.demoEnabled = stored('sacop:demo', 'true') !== 'false';
    const checkbox = document.getElementById('demo-toggle');
    function sourceLabel() {
      checkbox.checked = S.demoEnabled;
      document.getElementById('data-source-label').textContent = S.demoEnabled ? 'Datos de demostración' : 'Vista sin datos';
    }
    sourceLabel();
    checkbox.addEventListener('change', () => {
      S.demoEnabled = checkbox.checked;
      store('sacop:demo', String(S.demoEnabled));
      sourceLabel();
      window.bootstrap.Modal.getInstance(document.getElementById('detail-modal'))?.hide();
      document.dispatchEvent(new CustomEvent('sacop:demochange'));
    });
    document.getElementById('help-button').addEventListener('click', () => S.ui.modal('Acerca de esta interfaz', '<p class="small-copy">SACOP reúne las vistas de consulta y análisis del área de confección.</p><div class="view-note"><i class="bi bi-info-circle" aria-hidden="true"></i><p>Los registros, gráficas, diagnósticos y escenarios son ejemplos visuales precargados. No representan resultados reales.</p></div><p class="small-copy muted">Usa el menú para recorrer las 11 pantallas. Puedes filtrar los ejemplos, abrir los detalles y desactivar «Mostrar ejemplos» para revisar los estados vacíos. Seleccionar archivos no los importa ni los envía.</p>'));
    document.querySelectorAll('[data-open-help]').forEach(button => button.addEventListener('click', () => document.getElementById('help-button').click()));
    const footer = document.createElement('footer');
    footer.className = 'content-footer';
    footer.innerHTML = '<span>SACOP · Sistema de Análisis de Capacidad y Optimización de Producción</span><span>Interfaz visual · Datos de ejemplo</span>';
    document.querySelector('.main-inner').appendChild(footer);
    S.ready = true;
    document.dispatchEvent(new CustomEvent('sacop:ready'));
  }

  document.addEventListener('DOMContentLoaded', () => {
    initialize().catch(error => {
      console.error(error);
      const message = document.createElement('div');
      message.className = 'view-note';
      message.setAttribute('role', 'alert');
      message.textContent = 'No se pudo cargar la interfaz. Verifica que el servidor esté en ejecución y recarga esta página.';
      document.querySelector('.main-inner').prepend(message);
    });
  });
})();
