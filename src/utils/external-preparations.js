const canManage = actor => ['admin', 'ingenieria', 'administrativos'].includes(actor?.role);
const isExternal = (areas, areaId) => areas.some(row => row.external && row.id === areaId);
function inUse(snapshot, areaId) {
  if (!snapshot?.day.active) return false;
  return snapshot.orders.some(order => order.active && snapshot.styles.some(style => style.active && style.id === order.styleId)
    && snapshot.operations.some(operation => operation.active && operation.styleId === order.styleId && operation.areaId === areaId));
}
const calendarModules = (snapshot, modules) => modules.filter(row => row.active && (!row.external || inUse(snapshot, row.id)));
module.exports = { canManage, isExternal, inUse, calendarModules };
