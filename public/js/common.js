window.SACOP = (() => {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Rounding happens only here, for display; large decimal strings never
  // pass through Number and therefore retain their significant digits.
  const number = (value, digits = 4) => {
    if (value == null) return '—';
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(value));
    if (!match) return '—';
    const decimal = (match[3] || '').padEnd(digits + 1, '0');
    let scaled = BigInt(match[2] + decimal.slice(0, digits));
    if (decimal[digits] >= '5') scaled++;
    const scale = 10n ** BigInt(digits), whole = scaled / scale;
    const fraction = digits ? String(scaled % scale).padStart(digits, '0').replace(/0+$/, '') : '';
    return (match[1] && scaled ? '-' : '') + new Intl.NumberFormat('es-MX').format(whole) + (fraction ? '.' + fraction : '');
  };
  const percent = value => value == null ? '—' : number(value) + ' %';
  function timeBalance(summary) {
    const pending = { label: 'Tiempo libre', value: 'Por definir', overloaded: false };
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(summary?.remainingMinutes ?? ''));
    if (!match) return pending;
    try {
      const exact = summary.exact?.remainingMinutes, decimals = match[3] || '';
      const numerator = BigInt(exact?.numerator ?? (match[1] + match[2] + decimals));
      const denominator = exact ? BigInt(exact.denominator) : 10n ** BigInt(decimals.length);
      if (denominator <= 0n) return pending;
      const overloaded = numerator < 0n, magnitude = overloaded ? -numerator : numerator;
      // Convert the exact minute balance, rounding only the displayed seconds.
      const seconds = (magnitude * 120n + denominator) / (2n * denominator);
      return { label: overloaded ? 'Tiempo excedido' : 'Tiempo libre', value: number(String(seconds / 60n), 0) + ' min ' + String(seconds % 60n).padStart(2, '0') + ' s', overloaded };
    } catch { return pending; }
  }
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  // Saved analyses retain their original data and technical keys. Translate
  // only their generated labels at display time, without changing calculations.
  const lineName = value => String(value ?? '').replace(/\bM[oó]dulo (\d+)\b/g, 'Línea $1').replace(/\bMódulo no disponible\b/g, 'Línea no disponible').replace(/\bSin módulo\b/g, 'Sin línea');
  const moduleScope = value => value === 'Áreas independientes' ? 'Todos los módulos' : String(value ?? '');
  const analysisMessage = value => String(value ?? '')
    .replace('Define el área y módulo de ', 'Define el módulo y la línea de ')
    .replace('La asignación natural o su módulo de ejecución no son válidos.', 'La asignación natural o su línea de ejecución no son válidas.')
    .replace('para esta jornada y módulo.', 'para esta jornada y línea.')
    .replace('y del módulo indicado.', 'y de la línea indicada.');
  const labels = { COMPLETO: 'Completo', PARCIAL: 'Datos pendientes', CAPACIDAD_DISPONIBLE: 'Capacidad disponible', JORNADA_COMPLETA: 'Jornada completamente requerida', SOBRECARGA: 'Sobrecarga', DATOS_INCOMPLETOS: 'Datos incompletos', SIN_CAPACIDAD: 'Sin capacidad para una actividad asignada', CUBIERTA: 'Cubierta', SIN_COBERTURA: 'Sin operario natural', DISTRIBUCION_PENDIENTE: 'Distribución pendiente', PENDIENTE_CALCULO: 'Pendiente de calcular' };
  const badge = state => `<span class="badge ${['SOBRECARGA', 'SIN_CAPACIDAD', 'SIN_COBERTURA'].includes(state) ? 'text-bg-danger' : ['PARCIAL', 'DATOS_INCOMPLETOS', 'DISTRIBUCION_PENDIENTE'].includes(state) ? 'text-bg-warning' : ['COMPLETO', 'CUBIERTA', 'CAPACIDAD_DISPONIBLE'].includes(state) ? 'text-bg-success' : 'text-bg-secondary'}">${escape(labels[state] || state)}</span>`;
  const empty = (title, detail = '') => `<div class="empty-state"><strong>${escape(title)}</strong>${escape(detail)}</div>`;
  function table(columns, rows, caption, className = '') {
    if (!rows.length) return empty('Sin registros para esta consulta.');
    return `<div class="table-responsive" tabindex="0" role="region" aria-label="${escape(caption)}"><table class="table ${className}"><caption class="visually-hidden">${escape(caption)}</caption><thead><tr>${columns.map(c => `<th scope="col" class="${c.number ? 'number' : ''}">${escape(c.label)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${columns.map(c => `<td class="${c.number ? 'number' : ''}">${c.render(row)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function message(text, danger = true) {
    const box = document.getElementById('feedback'); box.hidden = !text; box.className = 'alert ' + (danger ? 'alert-danger' : 'alert-success'); box.textContent = text || '';
  }
  async function api(url, options = {}) {
    let response;
    try { response = await fetch(url, { ...options, headers: { ...options.headers, ...(options.body ? { 'Content-Type': 'application/json' } : {}) } }); }
    catch { const label = document.getElementById('connection'); if (label) {label.textContent = 'Sin conexión';label.dataset.state='offline';} throw new Error('No fue posible comunicar con SACOP. Comprueba que el servidor esté iniciado.'); }
    const body = await response.json();
    const connection = document.getElementById('connection');
    if (connection) {
      const metadata=/^\/api\/(catalogs\/meta|imports\/(meta|inspect)|health$)/.test(url);
      if(!response.ok){connection.textContent='Revisar conexión o datos';connection.dataset.state='warning';}
      else if(!metadata){connection.textContent='SQL Server conectado';connection.dataset.state='connected';}
      else if(connection.dataset.state!=='connected'){connection.textContent='Servidor disponible';connection.dataset.state='server';}
    }
    if (!response.ok) throw new Error(body.message || 'No se pudo completar la solicitud.');
    return body.data;
  }
  const metric = (label, value) => `<div class="metric"><span>${escape(label)}</span><strong>${escape(value)}</strong></div>`;
  return { escape, number, percent, timeBalance, normalize, lineName, moduleScope, analysisMessage, badge, empty, table, message, api, metric };
})();
