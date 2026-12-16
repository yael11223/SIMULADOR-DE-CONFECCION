const database=require('../config/database');
const request=async scope=>scope?new (database.getSql().Request)(scope):(await database.getPool()).request();
async function createStyle(scope,values){
 const sql=database.getSql(),req=await request(scope);
 req.input('code',sql.NVarChar(60),values.Codigo).input('name',sql.NVarChar(160),values.Nombre).input('brand',sql.NVarChar(100),values.Marca??null).input('description',sql.NVarChar(1000),values.Descripcion).input('active',sql.Bit,values.Activo);
 return(await req.query('INSERT dbo.Estilo(Codigo,Nombre,Marca,Descripcion,Activo) OUTPUT INSERTED.EstiloId AS id VALUES(@code,@name,@brand,@description,@active);')).recordset[0];
}
async function createOperation(scope,values){
 const sql=database.getSql(),req=await request(scope);
 req.input('code',sql.NVarChar(60),values.Codigo).input('name',sql.NVarChar(200),values.Nombre).input('description',sql.NVarChar(1000),values.Descripcion).input('sam',sql.VarChar(80),values.SAMPorPieza).input('samPending',sql.Bit,values.SAMPorConfirmar??false).input('area',sql.Int,values.AreaId);
 return(await req.query(`INSERT dbo.Operacion(Codigo,Nombre,Descripcion,SAMPorPieza,SAMPorConfirmar,AreaId,ModuloId,Activo)
 OUTPUT INSERTED.OperacionId,INSERTED.Codigo,INSERTED.Nombre,INSERTED.Descripcion,CONVERT(varchar(80),INSERTED.SAMPorPieza) AS SAMPorPieza,INSERTED.SAMPorConfirmar,INSERTED.AreaId,INSERTED.ModuloId,INSERTED.Activo
 VALUES(@code,@name,@description,CONVERT(decimal(18,8),@sam),@samPending,@area,NULL,1);`)).recordset[0];
}
async function transaction(action){
 const sql=database.getSql(),scope=new sql.Transaction(await database.getPool());
 await scope.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
 try{
  await new sql.Request(scope).query("DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=N'SACOP:administration',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @r<0 THROW 50001,'Administracion ocupada.',1;");
  const value=await action(scope);await scope.commit();return value;
 }catch(error){try{await scope.rollback();}catch{}throw error;}
}
async function removeSkill(scope,workerId,operationId){
 const sql=database.getSql(),req=await request(scope);
 req.input('worker',sql.Int,Number(workerId)).input('operation',sql.Int,Number(operationId));
 const referenced=(await req.query(`
 SELECT CASE WHEN EXISTS(SELECT 1 FROM dbo.AsignacionOperacion WHERE OperarioId=@worker AND OperacionId=@operation)
 OR EXISTS(SELECT 1 FROM dbo.AsignacionDiaria WHERE OperarioId=@worker AND OperacionId=@operation)
 OR EXISTS(SELECT 1 FROM dbo.ResultadoOperario WHERE OperarioId=@worker)
 OR EXISTS(SELECT 1 FROM dbo.ResultadoJornadaOperario WHERE OperarioId=@worker) THEN 1 ELSE 0 END AS used;`)).recordset[0].used;
 const result=await req.query(referenced?
  'UPDATE dbo.OperacionLineaOperario SET Activa=0 WHERE OperarioId=@worker AND OperacionId=@operation;UPDATE dbo.HabilidadOperario SET Activa=0 WHERE OperarioId=@worker AND OperacionId=@operation;SELECT @@ROWCOUNT AS changed;':
  'DELETE FROM dbo.OperacionLineaOperario WHERE OperarioId=@worker AND OperacionId=@operation;DELETE FROM dbo.HabilidadOperario WHERE OperarioId=@worker AND OperacionId=@operation;SELECT @@ROWCOUNT AS changed;');
 return{changed:result.recordset[0].changed,mode:referenced?'DEACTIVATED':'DELETED'};
}
async function removeWorker(scope,workerId){
 const sql=database.getSql(),req=await request(scope);
 req.input('worker',sql.Int,Number(workerId));
 // Lock the profile and its skills before inspecting references so a concurrent
 // assignment cannot appear between the check and deletion. The caller owns
 // the transaction; all changes roll back if a remaining reference prevents it.
 const result=await req.query(`
 DECLARE @present bit=0,@skill int;
 SELECT @present=1 FROM dbo.Operario WITH (XLOCK,HOLDLOCK) WHERE OperarioId=@worker;
 IF @present=0 BEGIN SELECT 0 AS changed,0 AS used;RETURN;END;
 SELECT @skill=OperacionId FROM dbo.HabilidadOperario WITH (XLOCK,HOLDLOCK) WHERE OperarioId=@worker;
 IF EXISTS(SELECT 1 FROM dbo.AsignacionOperacion WHERE OperarioId=@worker)
 OR EXISTS(SELECT 1 FROM dbo.AsignacionDiaria WHERE OperarioId=@worker)
 OR EXISTS(SELECT 1 FROM dbo.DisponibilidadIndividual WHERE OperarioId=@worker)
 OR EXISTS(SELECT 1 FROM dbo.DistribucionManoObra WHERE OperarioId=@worker)
 OR EXISTS(SELECT 1 FROM dbo.AutorizacionApoyo WHERE OperarioId=@worker)
 OR EXISTS(SELECT 1 FROM dbo.ResultadoOperario WHERE OperarioId=@worker)
 OR EXISTS(SELECT 1 FROM dbo.ResultadoJornadaOperario WHERE OperarioId=@worker)
 BEGIN SELECT 0 AS changed,1 AS used;RETURN;END;
 DELETE FROM dbo.OperacionLineaOperario WHERE OperarioId=@worker;
 DELETE FROM dbo.OperarioLinea WHERE OperarioId=@worker;
 DELETE FROM dbo.HabilidadOperario WHERE OperarioId=@worker;
 DELETE FROM dbo.Operario WHERE OperarioId=@worker;
 SELECT @@ROWCOUNT AS changed,0 AS used;`);
 return result.recordset[0];
}
async function styleSequences(scope,styleId,rows){
 const sql=database.getSql();
 for(const row of rows){
  const req=await request(scope);req.input('style',sql.Int,Number(styleId)).input('step',sql.Int,row.EstiloOperacionId).input('sequence',sql.Int,row.Secuencia);
  await req.query('UPDATE dbo.EstiloOperacion SET Secuencia=@sequence WHERE EstiloId=@style AND EstiloOperacionId=@step;');
 }
}
async function analyses(dayId=null){
 const sql=database.getSql(),req=await request();req.input('day',sql.VarChar(20),dayId);
 return(await req.query(`SELECT CONVERT(varchar(20),a.AnalisisJornadaId) AS id,CONVERT(varchar(20),a.JornadaId) AS dayId,
 CONVERT(char(10),j.Fecha,23) AS date,j.Nombre AS dayName,a.Tipo AS type,a.NombreEscenario AS scenarioName,a.Estado AS state,a.CreadoEn AS createdAt
 FROM dbo.AnalisisJornada a JOIN dbo.JornadaProduccion j ON j.JornadaId=a.JornadaId
 WHERE @day IS NULL OR a.JornadaId=@day ORDER BY a.AnalisisJornadaId DESC;`)).recordset;
}
async function orderList(){
 const req=await request();return(await req.query(`SELECT CONVERT(varchar(20),o.OrdenDiariaId) AS id,CONVERT(varchar(20),o.JornadaId) AS dayId,
 o.EstiloId AS styleId,CONVERT(varchar(20),o.CantidadPrendas) AS quantity,o.Activa AS active,
 CONVERT(char(10),j.Fecha,23) AS date,j.Nombre AS dayName,om.ModuloId AS moduleId
 FROM dbo.OrdenDiaria o JOIN dbo.JornadaProduccion j ON j.JornadaId=o.JornadaId
 LEFT JOIN dbo.OrdenDiariaModulo om ON om.OrdenDiariaId=o.OrdenDiariaId AND om.Activa=1
 ORDER BY o.OrdenDiariaId DESC,om.ModuloId;`)).recordset;
}
async function importRecord(hash,scope=null){
 const sql=database.getSql(),req=await request(scope);
 return(await req.input('hash',sql.Char(64),hash).query('SELECT CONVERT(varchar(20),ImportacionId) AS id,ResumenJSON AS summary FROM dbo.ImportacionDatos WHERE Huella=@hash;')).recordset[0]||null;
}
async function saveImport(scope,kind,hash,summary){
 const sql=database.getSql(),req=await request(scope);
 return(await req.input('type',sql.VarChar(30),kind).input('hash',sql.Char(64),hash).input('summary',sql.NVarChar(sql.MAX),JSON.stringify(summary)).query('INSERT dbo.ImportacionDatos(Tipo,Huella,ResumenJSON) OUTPUT CONVERT(varchar(20),INSERTED.ImportacionId) AS id VALUES(@type,@hash,@summary);')).recordset[0];
}
module.exports={transaction,createStyle,createOperation,removeSkill,removeWorker,styleSequences,analyses,orderList,importRecord,saveImport};
