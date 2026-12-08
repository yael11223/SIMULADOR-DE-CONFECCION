const database = require('../config/database');
const request = async scope => scope ? new (database.getSql().Request)(scope) : (await database.getPool()).request();
const fullName = row => [row.Nombre, row.ApellidoPaterno, row.ApellidoMaterno].filter(Boolean).join(' ');
async function styles() {
  const query = await request();
  return (await query.query('SELECT e.*, (SELECT COUNT(*) FROM dbo.EstiloOperacion eo WHERE eo.EstiloId=e.EstiloId AND eo.Activo=1) AS Operaciones FROM dbo.Estilo e ORDER BY e.Codigo;')).recordset.map(row => ({ id: String(row.EstiloId), code: row.Codigo, name: row.Nombre, description: row.Descripcion, active: row.Activo, operationCount: row.Operaciones }));
}
async function snapshot(styleId, scope = null) {
  const sql = database.getSql(), query = await request(scope);
  const result = await query.input('style', sql.Int, Number(styleId)).query(`
    SELECT * FROM dbo.Estilo WHERE EstiloId=@style;
    SELECT eo.EstiloOperacionId,eo.Secuencia,eo.EjecucionesPorPrenda,o.OperacionId,o.Codigo,o.Nombre,CONVERT(varchar(80),o.SAMPorPieza) AS SAMPorPieza,o.Activo,o.ModuloId,m.Nombre AS ModuloNombre,m.Activo AS ModuloActivo
      FROM dbo.EstiloOperacion eo JOIN dbo.Operacion o ON o.OperacionId=eo.OperacionId LEFT JOIN dbo.Modulo m ON m.ModuloId=o.ModuloId
      WHERE eo.EstiloId=@style AND eo.Activo=1 ORDER BY eo.Secuencia,eo.EstiloOperacionId;
    SELECT DISTINCT p.*,m.Nombre AS ModuloNombre FROM dbo.Operario p LEFT JOIN dbo.Modulo m ON m.ModuloId=p.ModuloId
      JOIN dbo.HabilidadOperario h ON h.OperarioId=p.OperarioId JOIN dbo.EstiloOperacion eo ON eo.OperacionId=h.OperacionId
      WHERE eo.EstiloId=@style AND eo.Activo=1 ORDER BY p.OperarioId;
    SELECT DISTINCT h.OperarioId,h.OperacionId,CONVERT(varchar(80),h.EficienciaActual) AS EficienciaActual,h.EsNatural,h.Activa
      FROM dbo.HabilidadOperario h JOIN dbo.EstiloOperacion eo ON eo.OperacionId=h.OperacionId WHERE eo.EstiloId=@style AND eo.Activo=1 ORDER BY h.OperarioId,h.OperacionId;
  `);
  const style = result.recordsets[0][0];
  if (!style) return null;
  return { style: { id: String(style.EstiloId), code: style.Codigo, name: style.Nombre, description: style.Descripcion, active: style.Activo }, operations: result.recordsets[1].map(row => ({ id: String(row.EstiloOperacionId), operationId: String(row.OperacionId), sequence: row.Secuencia, repeats: row.EjecucionesPorPrenda, code: row.Codigo, name: row.Nombre, sam: row.SAMPorPieza, active: row.Activo, moduleId: row.ModuloId == null ? null : String(row.ModuloId), moduleName: row.ModuloNombre, moduleActive: row.ModuloActivo })), workers: result.recordsets[2].map(row => ({ id: String(row.OperarioId), employeeNumber: row.NumeroEmpleado, fullName: fullName(row), moduleId: row.ModuloId == null ? null : String(row.ModuloId), moduleName: row.ModuloNombre, active: row.Activo })), skills: result.recordsets[3].map(row => ({ workerId: String(row.OperarioId), operationId: String(row.OperacionId), efficiency: row.EficienciaActual, natural: row.EsNatural, active: row.Activa })) };
}
async function transaction(action) {
  const sql = database.getSql(), scope = new sql.Transaction(await database.getPool());
  await scope.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  try { const result = await action(scope); await scope.commit(); return result; }
  catch (error) { try { await scope.rollback(); } catch {} throw error; }
}
async function existing(scope, hash) {
  const sql = database.getSql();
  await new sql.Request(scope).input('resource', sql.NVarChar(255), 'SACOP:analysis:' + hash).query("DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000; IF @r<0 THROW 50001,'No fue posible bloquear el analisis.',1;");
  const row = (await new sql.Request(scope).input('hash', sql.Char(64), hash).query('SELECT CONVERT(varchar(20),AnalisisId) AS Id,CONVERT(varchar(20),TareaId) AS TaskId,CreadoEn,ResultadoJSON FROM dbo.AnalisisProduccion WHERE HuellaEntrada=@hash;')).recordset[0];
  return row ? { id: row.Id, taskId: row.TaskId, createdAt: row.CreadoEn, result: JSON.parse(row.ResultadoJSON), reused: true } : null;
}
async function save(scope, input, result, hash) {
  const sql = database.getSql(), p = input.request;
  const task = (await new sql.Request(scope).input('style', sql.Int, Number(p.styleId)).input('module', sql.Int, p.moduleId == null ? null : Number(p.moduleId)).input('quantity', sql.Int, Number(p.quantity)).input('minutes', sql.VarChar(80), p.minutes).input('date', sql.Date, p.productionDate)
    .query('INSERT INTO dbo.TareaProduccion (EstiloId,ModuloId,CantidadPrendas,MinutosDisponibles,FechaProduccion) OUTPUT CONVERT(varchar(20),INSERTED.TareaId) AS Id VALUES (@style,@module,@quantity,CONVERT(decimal(12,4),@minutes),@date);')).recordset[0].Id;
  const analysis = (await new sql.Request(scope).input('task', sql.BigInt, task).input('version', sql.VarChar(40), result.version).input('hash', sql.Char(64), hash).input('state', sql.VarChar(20), result.state).input('input', sql.NVarChar(sql.MAX), JSON.stringify(input)).input('result', sql.NVarChar(sql.MAX), JSON.stringify(result))
    .query('INSERT INTO dbo.AnalisisProduccion (TareaId,VersionCalculo,HuellaEntrada,Estado,EntradaJSON,ResultadoJSON) OUTPUT CONVERT(varchar(20),INSERTED.AnalisisId) AS Id,INSERTED.CreadoEn VALUES (@task,@version,@hash,@state,@input,@result);')).recordset[0];
  for (const worker of result.workers) for (const row of worker.operations) {
    await new sql.Request(scope).input('task', sql.BigInt, task).input('step', sql.Int, Number(row.styleOperationId)).input('operation', sql.Int, Number(row.operationId)).input('worker', sql.Int, Number(worker.id)).input('units', sql.VarChar(30), row.metrics.quantity)
      .query('INSERT INTO dbo.AsignacionOperacion (TareaId,EstiloOperacionId,OperacionId,OperarioId,CantidadUnidades) VALUES (@task,@step,@operation,@worker,CONVERT(bigint,@units));');
  }
  for (const [table, column, rows, getId] of [ ['ResultadoOperario','OperarioId',result.workers,row => row.id], ['ResultadoOperacion','EstiloOperacionId',result.operations,row => row.styleOperationId], ['ResultadoModulo','ModuloId',result.modules,row => row.id] ]) {
    for (const row of rows) await new sql.Request(scope).input('analysis', sql.BigInt, analysis.Id).input('id', sql.Int, getId(row) == null ? null : Number(getId(row))).input('data', sql.NVarChar(sql.MAX), JSON.stringify(row))
      .query('INSERT INTO dbo.[' + table + '] (AnalisisId,[' + column + '],DatosJSON) VALUES (@analysis,@id,@data);');
  }
  return { id: analysis.Id, taskId: task, createdAt: analysis.CreadoEn, result, reused: false };
}
async function stored(id) {
  const query = await request(), sql = database.getSql();
  const row = (await query.input('id', sql.BigInt, id).query('SELECT CONVERT(varchar(20),AnalisisId) AS Id,CONVERT(varchar(20),TareaId) AS TaskId,CreadoEn,ResultadoJSON FROM dbo.AnalisisProduccion WHERE AnalisisId=@id;')).recordset[0];
  return row ? { id: row.Id, taskId: row.TaskId, createdAt: row.CreadoEn, result: JSON.parse(row.ResultadoJSON) } : null;
}
async function history(styleId) {
  const query = await request(), sql = database.getSql();
  return (await query.input('style', sql.Int, Number(styleId)).query('SELECT TOP(20) CONVERT(varchar(20),a.AnalisisId) AS id,a.Estado AS state,a.CreadoEn AS createdAt,t.CantidadPrendas AS quantity,CONVERT(varchar(80),t.MinutosDisponibles) AS minutes,CONVERT(char(10),t.FechaProduccion,23) AS productionDate,m.Nombre AS moduleName FROM dbo.AnalisisProduccion a JOIN dbo.TareaProduccion t ON t.TareaId=a.TareaId LEFT JOIN dbo.Modulo m ON m.ModuloId=t.ModuloId WHERE t.EstiloId=@style ORDER BY a.AnalisisId DESC;')).recordset;
}
module.exports = { styles, snapshot, transaction, existing, save, stored, history };
