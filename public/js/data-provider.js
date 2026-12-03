/* Adaptador de lectura visual. Sustituir estas lecturas por las futuras API.
 * Los indicadores y escenarios vienen precargados; aquí no se calculan.
 */
window.SACOP.data = {
  list(collection) {
    return window.SACOP.demoEnabled ? [...(window.SACOP_DEMO[collection] || [])] : [];
  },
  summary(key) {
    return window.SACOP.demoEnabled ? window.SACOP_DEMO.summaries[key] : null;
  },
  diagnostics(moduleId) {
    return window.SACOP.demoEnabled ? [...(window.SACOP_DEMO.diagnostics[moduleId] || [])] : [];
  },
};
