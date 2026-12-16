const database=require('../config/database');
const request=async scope=>scope?new (database.getSql().Request)(scope):(await database.getPool()).request();
const normalize=row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,value!=null&&(key==='id'||key.endsWith('Id'))?String(value):value]));
const id=(req,name,value)=>req.input(name,database.getSql().VarChar(20),value);
const activeLineOrdersSql=`SELECT CONVERT(varchar(20),o.OrdenDiariaId) AS orderId,CONVERT(varchar(20),o.JornadaId) AS dayId,o.FolioPO AS poNumber,
 CONVERT(varchar(20),om.ModuloId) AS moduleId,m.Nombre AS lineName,e.Codigo AS styleCode
 FROM dbo.OrdenDiaria o JOIN dbo.OrdenDiariaModulo om ON om.OrdenDiariaId=o.OrdenDiariaId AND om.Activa=1
 JOIN dbo.Modulo m ON m.ModuloId=om.ModuloId JOIN dbo.Estilo e ON e.EstiloId=o.EstiloId
 WHERE o.Activa=1 ORDER BY om.ModuloId,o.OrdenDiariaId;`;
async function lockOrderRegistration(scope){const req=await request(scope);await req.query("DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=N'SACOP:active-line-orders',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @r<0 THROW 50001,'No se pudo reservar la linea. Intenta nuevamente.',1;");}
async function activeLineOrders(scope){return(await(await request(scope)).query(activeLineOrdersSql)).recordset;}
async function scheduledLineOrders(scope){
 return(await(await request(scope)).query(`SELECT CONVERT(varchar(20),o.OrdenDiariaId) AS orderId,CONVERT(varchar(20),o.JornadaId) AS dayId,o.FolioPO AS poNumber,
  CONVERT(varchar(20),om.ModuloId) AS moduleId,m.Nombre AS lineName,e.Codigo AS styleCode,
  CONVERT(varchar(20),o.SecuenciaProduccion) AS sequence,o.Activa AS active,o.EnEspera AS waiting,
  j.Activa AS dayActive,j.Nombre AS dayName,CONVERT(char(10),j.Fecha,23) AS dayDate,e.Activo AS styleActive,m.Activo AS lineActive
  FROM dbo.OrdenDiaria o JOIN dbo.JornadaProduccion j ON j.JornadaId=o.JornadaId
  JOIN dbo.OrdenDiariaModulo om ON om.OrdenDiariaId=o.OrdenDiariaId AND om.Activa=1
  JOIN dbo.Modulo m ON m.ModuloId=om.ModuloId JOIN dbo.Estilo e ON e.EstiloId=o.EstiloId
  WHERE o.Activa=1 OR o.EnEspera=1 ORDER BY o.SecuenciaProduccion,om.ModuloId;`)).recordset;
}
async function activateOrder(scope,orderId,startedAt){
 const req=await request(scope);id(req,'order',orderId);req.input('started',database.getSql().VarChar(30),startedAt.slice(0,-1));
 return(await req.query('UPDATE dbo.OrdenDiaria SET Activa=1,EnEspera=0,IniciadaEnUTC=CONVERT(datetime2(3),@started,126) WHERE OrdenDiariaId=@order AND Activa=0 AND EnEspera=1;SELECT @@ROWCOUNT AS changed;')).recordset[0].changed===1;
}
async function reorderWaiting(scope,placements){
 const sql=database.getSql(),req=await request(scope);req.input('placements',sql.NVarChar(sql.MAX),JSON.stringify(placements));
 const result=await req.query(`DECLARE @positions TABLE(OrdenDiariaId bigint PRIMARY KEY,Secuencia bigint UNIQUE);
  INSERT @positions(OrdenDiariaId,Secuencia) SELECT orderId,positionSequence FROM OPENJSON(@placements) WITH(orderId bigint '$.orderId',positionSequence bigint '$.sequence');
  DECLARE @expected int=(SELECT COUNT(*) FROM @positions),@staged int;
  UPDATE o SET SecuenciaProduccion=NEXT VALUE FOR dbo.SecuenciaPO
   FROM dbo.OrdenDiaria o JOIN @positions p ON p.OrdenDiariaId=o.OrdenDiariaId WHERE o.EnEspera=1 AND o.Activa=0;
  SET @staged=@@ROWCOUNT;
  IF @staged=@expected
  BEGIN
   UPDATE o SET SecuenciaProduccion=p.Secuencia FROM dbo.OrdenDiaria o JOIN @positions p ON p.OrdenDiariaId=o.OrdenDiariaId WHERE o.EnEspera=1 AND o.Activa=0;
   SELECT @@ROWCOUNT AS changed;
  END
  ELSE SELECT -1 AS changed;`);
 return result.recordset[0].changed;
}

async function days(){const req=await request();return(await req.query("SELECT CONVERT(varchar(20),j.JornadaId) AS id,CONVERT(char(10),j.Fecha,23) AS date,j.Nombre AS name,CONVERT(varchar(80),j.MinutosNetos) AS minutes,j.Activa AS active,(SELECT COUNT(*) FROM dbo.OrdenDiaria o WHERE o.JornadaId=j.JornadaId AND o.Activa=1) AS orderCount FROM dbo.JornadaProduccion j ORDER BY j.Fecha DESC,j.JornadaId DESC;")).recordset;}
async function transaction(dayId,action){const sql=database.getSql(),scope=new sql.Transaction(await database.getPool());await scope.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);try{await new sql.Request(scope).input('resource',sql.NVarChar(255),'SACOP:day:'+dayId).query("DECLARE @r int;EXEC @r=sys.sp_getapplock @Resource=@resource,@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;IF @r<0 THROW 50001,'No se pudo bloquear la jornada.',1;");const result=await action(scope);await scope.commit();return result;}catch(error){try{await scope.rollback();}catch{}throw error;}}
async function snapshot(dayId,scope=null){
 const req=await request(scope);id(req,'day',dayId);
 const result=await req.query(`
 SELECT CONVERT(varchar(20),JornadaId) AS id,CONVERT(char(10),Fecha,23) AS date,Nombre AS name,CONVERT(varchar(80),MinutosNetos) AS minutes,Activa AS active FROM dbo.JornadaProduccion WHERE JornadaId=@day;
 SELECT AreaId AS id,Nombre AS name,Activo AS active,EsPreparacionExterna AS [external] FROM dbo.AreaProduccion ORDER BY AreaId;
 SELECT ModuloId AS id,Nombre AS name,AreaId AS areaId,Activo AS active FROM dbo.Modulo ORDER BY ModuloId;
 SELECT DISTINCT e.EstiloId AS id,e.Codigo AS code,e.Nombre AS name,e.Marca AS brand,e.Descripcion AS description,e.Activo AS active FROM dbo.Estilo e JOIN dbo.OrdenDiaria o ON o.EstiloId=e.EstiloId WHERE o.JornadaId=@day ORDER BY e.EstiloId;
 SELECT CONVERT(varchar(20),OrdenDiariaId) AS id,FolioPO AS poNumber,EstiloId AS styleId,CONVERT(varchar(20),CantidadPrendas) AS quantity,Activa AS active,EnEspera AS waiting,CONVERT(bit,CASE WHEN EXISTS(SELECT 1 FROM dbo.CierreOrdenProduccion c WHERE c.OrdenDiariaId=dbo.OrdenDiaria.OrdenDiariaId) THEN 1 ELSE 0 END) AS closed,CONVERT(varchar(20),SecuenciaProduccion) AS sequence,CONVERT(varchar(33),IniciadaEnUTC,126)+'Z' AS startedAt FROM dbo.OrdenDiaria WHERE JornadaId=@day ORDER BY SecuenciaProduccion;
 SELECT CONVERT(varchar(20),om.OrdenDiariaId) AS orderId,om.ModuloId AS moduleId,om.Activa AS active FROM dbo.OrdenDiariaModulo om JOIN dbo.OrdenDiaria o ON o.OrdenDiariaId=om.OrdenDiariaId WHERE o.JornadaId=@day ORDER BY om.OrdenDiariaId,om.ModuloId;
 SELECT DISTINCT eo.EstiloOperacionId AS id,eo.EstiloId AS styleId,eo.OperacionId AS operationId,eo.Secuencia AS sequence,eo.EjecucionesPorPrenda AS repeats,p.Codigo AS code,p.Nombre AS name,CONVERT(varchar(80),p.SAMPorPieza) AS sam,p.SAMPorConfirmar AS samPending,p.AreaId AS areaId,p.Activo AS active
 FROM dbo.EstiloOperacion eo JOIN dbo.Operacion p ON p.OperacionId=eo.OperacionId JOIN dbo.OrdenDiaria o ON o.EstiloId=eo.EstiloId WHERE o.JornadaId=@day AND eo.Activo=1 ORDER BY eo.EstiloId,eo.Secuencia,eo.EstiloOperacionId;
 SELECT p.OperarioId AS id,p.NumeroEmpleado AS employeeNumber,CONCAT(p.Nombre,N' ',p.ApellidoPaterno,CASE WHEN p.ApellidoMaterno IS NULL THEN N'' ELSE N' '+p.ApellidoMaterno END) AS fullName,p.ModuloId AS moduleId,m.Nombre AS moduleName,p.Activo AS active FROM dbo.Operario p LEFT JOIN dbo.Modulo m ON m.ModuloId=p.ModuloId ORDER BY p.OperarioId;
 SELECT OperarioId AS workerId,OperacionId AS operationId,CONVERT(varchar(80),EficienciaActual) AS efficiency,EsNatural AS natural,Activa AS active FROM dbo.HabilidadOperario ORDER BY OperarioId,OperacionId;
 SELECT OperarioId AS workerId,CONVERT(varchar(80),MinutosDisponibles) AS minutes,Ausente AS absent FROM dbo.DisponibilidadIndividual WHERE JornadaId=@day ORDER BY OperarioId;
 SELECT CONVERT(varchar(20),r.RutaId) AS id,CONVERT(varchar(20),r.OrdenDiariaId) AS orderId,r.EstiloOperacionId AS styleOperationId,r.OperacionId AS operationId,r.ModuloId AS moduleId,r.Activa AS active FROM dbo.RutaOperacionDiaria r JOIN dbo.OrdenDiaria o ON o.OrdenDiariaId=r.OrdenDiariaId WHERE o.JornadaId=@day ORDER BY r.RutaId;
 SELECT CONVERT(varchar(20),a.AsignacionDiariaId) AS id,CONVERT(varchar(20),a.RutaId) AS routeId,a.OperarioId AS workerId,CONVERT(varchar(30),a.CantidadUnidades) AS units,CONVERT(varchar(80),a.MinutosAsignados) AS assignedMinutes,a.Activa AS active FROM dbo.AsignacionDiaria a JOIN dbo.RutaOperacionDiaria r ON r.RutaId=a.RutaId JOIN dbo.OrdenDiaria o ON o.OrdenDiariaId=r.OrdenDiariaId WHERE o.JornadaId=@day ORDER BY a.AsignacionDiariaId;
 SELECT CONVERT(varchar(20),d.OrdenDiariaId) AS orderId,d.ModuloId AS moduleId,d.OperarioId AS workerId,CONVERT(varchar(80),d.MinutosConsiderados) AS minutes FROM dbo.DistribucionManoObra d JOIN dbo.OrdenDiariaModulo om ON om.OrdenDiariaId=d.OrdenDiariaId AND om.ModuloId=d.ModuloId WHERE d.JornadaId=@day AND om.Activa=1 ORDER BY d.OrdenDiariaId,d.ModuloId,d.OperarioId;
 SELECT OperarioId AS workerId,ModuloId AS moduleId,Autorizado AS authorized FROM dbo.AutorizacionApoyo WHERE JornadaId=@day ORDER BY OperarioId,ModuloId;
 `);
 if(!result.recordsets[0][0])return null;
 const sets=result.recordsets.map(rows=>rows.map(normalize));
 return{day:sets[0][0],areas:sets[1],modules:sets[2],styles:sets[3],orders:sets[4].map(order=>({...order,moduleIds:sets[5].filter(row=>row.orderId===order.id&&row.active).map(row=>row.moduleId)})),operations:sets[6],workers:sets[7],skills:sets[8],availability:sets[9],routes:sets[10],assignments:sets[11],budgets:sets[12],authorizations:sets[13]};
}
async function saveDay(value,dayId=null,scope=null){const sql=database.getSql(),req=await request(scope);req.input('name',sql.NVarChar(100),value.name).input('date',sql.Date,value.date).input('minutes',sql.VarChar(80),value.minutes).input('active',sql.Bit,value.active);if(dayId){id(req,'day',dayId);const result=await req.query('UPDATE dbo.JornadaProduccion SET Nombre=@name,Fecha=@date,MinutosNetos=CONVERT(decimal(12,4),@minutes),Activa=@active WHERE JornadaId=@day;SELECT @@ROWCOUNT AS Changed;');return result.recordset[0].Changed?{id:dayId}:null;}return(await req.query('INSERT dbo.JornadaProduccion(Nombre,Fecha,MinutosNetos,Activa) OUTPUT CONVERT(varchar(20),INSERTED.JornadaId) AS id VALUES(@name,@date,CONVERT(decimal(12,4),@minutes),@active);')).recordset[0];}
async function availability(scope,dayId,rows){const sql=database.getSql();for(const row of rows){const req=await request(scope);id(req,'day',dayId);req.input('worker',sql.Int,Number(row.workerId)).input('minutes',sql.VarChar(80),row.minutes).input('absent',sql.Bit,row.absent);await req.query('UPDATE dbo.DisponibilidadIndividual SET MinutosDisponibles=CONVERT(decimal(12,4),@minutes),Ausente=@absent WHERE JornadaId=@day AND OperarioId=@worker;IF @@ROWCOUNT=0 INSERT dbo.DisponibilidadIndividual(JornadaId,OperarioId,MinutosDisponibles,Ausente) VALUES(@day,@worker,CONVERT(decimal(12,4),@minutes),@absent);');}}
async function orderDay(orderId){const req=await request();id(req,'order',orderId);const row=(await req.query('SELECT CONVERT(varchar(20),JornadaId) AS id FROM dbo.OrdenDiaria WHERE OrdenDiariaId=@order;')).recordset[0];return row?.id??null;}
async function concludeOrder(scope,dayId,orderId){
 const req=await request(scope);id(req,'day',dayId);id(req,'order',orderId);
 return(await req.query('DECLARE @closed TABLE(id varchar(20));UPDATE dbo.OrdenDiaria SET Activa=0,EnEspera=0 OUTPUT CONVERT(varchar(20),INSERTED.OrdenDiariaId) AS id INTO @closed WHERE OrdenDiariaId=@order AND JornadaId=@day AND Activa=1;SELECT id FROM @closed;')).recordset[0]??null;
}
async function removeOrder(scope,dayId,orderId){
 const req=await request(scope);id(req,'day',dayId);id(req,'order',orderId);
 // The caller holds the journal lock. Lock this order as well so new analysis
 // references cannot appear after the history check. Delete only its own rows.
 const result=await req.query(`
 DECLARE @present bit=0;
 SELECT @present=1 FROM dbo.OrdenDiaria WITH (XLOCK,HOLDLOCK) WHERE OrdenDiariaId=@order AND JornadaId=@day;
 IF @present=0 BEGIN SELECT 0 AS changed,0 AS used;RETURN;END;
 IF EXISTS(SELECT 1 FROM dbo.AnalisisJornadaOrden WHERE OrdenDiariaId=@order)
 OR EXISTS(SELECT 1 FROM dbo.ResultadoJornadaOperacion WHERE OrdenDiariaId=@order)
 BEGIN SELECT 0 AS changed,1 AS used;RETURN;END;
 DELETE a FROM dbo.AsignacionDiaria a JOIN dbo.RutaOperacionDiaria r ON r.RutaId=a.RutaId WHERE r.OrdenDiariaId=@order;
 DELETE FROM dbo.RutaOperacionDiaria WHERE OrdenDiariaId=@order;
 DELETE FROM dbo.DistribucionManoObra WHERE OrdenDiariaId=@order;
 DELETE FROM dbo.CompromisoOrdenProduccion WHERE OrdenDiariaId=@order;
 DELETE FROM dbo.ResponsablePreparacionExterna WHERE OrdenDiariaId=@order;
 DELETE FROM dbo.OrdenDiariaModulo WHERE OrdenDiariaId=@order;
 DELETE FROM dbo.OrdenDiaria WHERE OrdenDiariaId=@order AND JornadaId=@day;
 SELECT @@ROWCOUNT AS changed,0 AS used;`);
 return result.recordset[0];
}
async function poNumberOwner(poNumber,scope){const req=await request(scope);req.input('po',database.getSql().NVarChar(50),poNumber);return(await req.query('SELECT CONVERT(varchar(20),OrdenDiariaId) AS id FROM dbo.OrdenDiaria WHERE FolioPO=@po;')).recordset[0]||null;}
async function saveOrder(scope,value,orderId=null){const sql=database.getSql(),req=await request(scope);id(req,'day',value.dayId);req.input('style',sql.Int,Number(value.styleId)).input('quantity',sql.Int,Number(value.quantity)).input('active',sql.Bit,value.active).input('waiting',sql.Bit,value.waiting).input('po',sql.NVarChar(50),value.poNumber);let saved=orderId;if(orderId){id(req,'order',orderId);await req.query('UPDATE dbo.OrdenDiaria SET FolioPO=@po,CantidadPrendas=@quantity,Activa=@active,EnEspera=@waiting WHERE OrdenDiariaId=@order AND JornadaId=@day;');if(value.newSequence){const next=await request(scope);id(next,'order',orderId);await next.query('UPDATE dbo.OrdenDiaria SET SecuenciaProduccion=NEXT VALUE FOR dbo.SecuenciaPO,IniciadaEnUTC=NULL WHERE OrdenDiariaId=@order;');}}else saved=(await req.query('DECLARE @saved TABLE(id varchar(20));INSERT dbo.OrdenDiaria(JornadaId,EstiloId,CantidadPrendas,Activa,EnEspera,FolioPO) OUTPUT CONVERT(varchar(20),INSERTED.OrdenDiariaId) INTO @saved VALUES(@day,@style,@quantity,@active,@waiting,@po);SELECT id FROM @saved;')).recordset[0].id;
 const retire=await request(scope);id(retire,'order',saved);await retire.query('UPDATE dbo.OrdenDiariaModulo SET Activa=0 WHERE OrdenDiariaId=@order;');
 for(const moduleId of value.moduleIds){const link=await request(scope);id(link,'order',saved);link.input('module',sql.Int,Number(moduleId));await link.query('UPDATE dbo.OrdenDiariaModulo SET Activa=1 WHERE OrdenDiariaId=@order AND ModuloId=@module;IF @@ROWCOUNT=0 INSERT dbo.OrdenDiariaModulo(OrdenDiariaId,ModuloId,Activa) VALUES(@order,@module,1);');}return{id:saved};}
async function saveAssignments(scope,orderId,prepared){const sql=database.getSql();for(const op of prepared){if(!op.moduleId)continue;let routeId=op.routeId;if(op.newRoute){const retire=await request(scope);id(retire,'order',orderId);retire.input('step',sql.Int,Number(op.styleOperationId));await retire.query('UPDATE dbo.RutaOperacionDiaria SET Activa=0 WHERE OrdenDiariaId=@order AND EstiloOperacionId=@step AND Activa=1;');const route=await request(scope);id(route,'order',orderId);route.input('step',sql.Int,Number(op.styleOperationId)).input('operation',sql.Int,Number(op.operationId)).input('module',sql.Int,Number(op.moduleId));routeId=(await route.query('INSERT dbo.RutaOperacionDiaria(OrdenDiariaId,EstiloOperacionId,OperacionId,ModuloId) OUTPUT CONVERT(varchar(20),INSERTED.RutaId) AS id VALUES(@order,@step,@operation,@module);')).recordset[0].id;}
 for(const worker of op.workers){const req=await request(scope);id(req,'route',routeId);req.input('operation',sql.Int,Number(op.operationId)).input('worker',sql.Int,Number(worker.workerId));if(worker.active===false){await req.query('UPDATE dbo.AsignacionDiaria SET Activa=0 WHERE RutaId=@route AND OperarioId=@worker;');continue;}req.input('units',sql.VarChar(30),worker.units).input('minutes',sql.VarChar(80),worker.assignedMinutes);await req.query('UPDATE dbo.AsignacionDiaria SET CantidadUnidades=CONVERT(bigint,@units),MinutosAsignados=CONVERT(decimal(12,4),@minutes),Activa=1 WHERE RutaId=@route AND OperarioId=@worker;IF @@ROWCOUNT=0 INSERT dbo.AsignacionDiaria(RutaId,OperacionId,OperarioId,CantidadUnidades,MinutosAsignados) VALUES(@route,@operation,@worker,CONVERT(bigint,@units),CONVERT(decimal(12,4),@minutes));');}}
}
async function budgets(scope,dayId,rows){const sql=database.getSql();for(const row of rows){const req=await request(scope);id(req,'day',dayId);id(req,'order',row.orderId);req.input('module',sql.Int,Number(row.moduleId)).input('worker',sql.Int,Number(row.workerId)).input('minutes',sql.VarChar(80),row.minutes);await req.query('UPDATE dbo.DistribucionManoObra SET MinutosConsiderados=CONVERT(decimal(12,4),@minutes) WHERE OrdenDiariaId=@order AND ModuloId=@module AND OperarioId=@worker;IF @@ROWCOUNT=0 INSERT dbo.DistribucionManoObra(JornadaId,OrdenDiariaId,ModuloId,OperarioId,MinutosConsiderados) VALUES(@day,@order,@module,@worker,CONVERT(decimal(12,4),@minutes));');}}
async function authorizations(scope,dayId,rows){const sql=database.getSql();for(const row of rows){const req=await request(scope);id(req,'day',dayId);req.input('worker',sql.Int,Number(row.workerId)).input('module',sql.Int,Number(row.moduleId)).input('authorized',sql.Bit,row.authorized);await req.query('UPDATE dbo.AutorizacionApoyo SET Autorizado=@authorized WHERE JornadaId=@day AND OperarioId=@worker AND ModuloId=@module;IF @@ROWCOUNT=0 INSERT dbo.AutorizacionApoyo(JornadaId,OperarioId,ModuloId,Autorizado) VALUES(@day,@worker,@module,@authorized);');}}
async function existing(scope,hash){const sql=database.getSql(),req=await request(scope);const row=(await req.input('hash',sql.Char(64),hash).query('SELECT CONVERT(varchar(20),AnalisisJornadaId) AS id,CreadoEn AS createdAt,ResultadoJSON AS result FROM dbo.AnalisisJornada WHERE HuellaEntrada=@hash;')).recordset[0];return row?{id:row.id,createdAt:row.createdAt,result:JSON.parse(row.result),reused:true}:null;}
async function saveAnalysis(scope,input,result,hash){const sql=database.getSql(),req=await request(scope);id(req,'day',input.request.dayId);req.input('version',sql.VarChar(40),result.version).input('hash',sql.Char(64),hash).input('type',sql.VarChar(20),result.mode).input('name',sql.NVarChar(120),input.request.scenario?.name??null).input('state',sql.VarChar(20),result.state).input('input',sql.NVarChar(sql.MAX),JSON.stringify(input)).input('result',sql.NVarChar(sql.MAX),JSON.stringify(result));const saved=(await req.query('INSERT dbo.AnalisisJornada(JornadaId,VersionCalculo,HuellaEntrada,Tipo,NombreEscenario,Estado,EntradaJSON,ResultadoJSON) OUTPUT CONVERT(varchar(20),INSERTED.AnalisisJornadaId) AS id,INSERTED.CreadoEn AS createdAt VALUES(@day,@version,@hash,@type,@name,@state,@input,@result);')).recordset[0];
 for(const order of result.orders){const link=await request(scope);id(link,'analysis',saved.id);id(link,'order',order.id);await link.query('INSERT dbo.AnalisisJornadaOrden(AnalisisJornadaId,OrdenDiariaId) VALUES(@analysis,@order);');}
 for(const row of result.workers){const child=await request(scope);id(child,'analysis',saved.id);child.input('worker',sql.Int,Number(row.id)).input('data',sql.NVarChar(sql.MAX),JSON.stringify(row));await child.query('INSERT dbo.ResultadoJornadaOperario(AnalisisJornadaId,OperarioId,DatosJSON) VALUES(@analysis,@worker,@data);');}
 for(const row of result.operations){const child=await request(scope);id(child,'analysis',saved.id);id(child,'order',row.orderId);child.input('step',sql.Int,Number(row.styleOperationId)).input('module',sql.Int,row.moduleId==null?null:Number(row.moduleId)).input('data',sql.NVarChar(sql.MAX),JSON.stringify(row));await child.query('INSERT dbo.ResultadoJornadaOperacion(AnalisisJornadaId,OrdenDiariaId,EstiloOperacionId,ModuloId,DatosJSON) VALUES(@analysis,@order,@step,@module,@data);');}
 for(const row of result.modules){const child=await request(scope);id(child,'analysis',saved.id);child.input('module',sql.Int,Number(row.id)).input('data',sql.NVarChar(sql.MAX),JSON.stringify(row));await child.query('INSERT dbo.ResultadoJornadaModulo(AnalisisJornadaId,ModuloId,DatosJSON) VALUES(@analysis,@module,@data);');}
 return{...saved,result,reused:false};
}
async function stored(analysisId){const req=await request();id(req,'analysis',analysisId);const row=(await req.query('SELECT CONVERT(varchar(20),AnalisisJornadaId) AS id,CreadoEn AS createdAt,ResultadoJSON AS result FROM dbo.AnalisisJornada WHERE AnalisisJornadaId=@analysis;')).recordset[0];return row?{...row,result:JSON.parse(row.result)}:null;}
async function history(dayId){const req=await request();id(req,'day',dayId);return(await req.query('SELECT TOP(20) CONVERT(varchar(20),AnalisisJornadaId) AS id,Tipo AS type,NombreEscenario AS scenarioName,Estado AS state,CreadoEn AS createdAt FROM dbo.AnalisisJornada WHERE JornadaId=@day ORDER BY AnalisisJornadaId DESC;')).recordset;}
module.exports={reorderWaiting,poNumberOwner,days,transaction,snapshot,saveDay,availability,orderDay,concludeOrder,removeOrder,lockOrderRegistration,activeLineOrders,scheduledLineOrders,activateOrder,saveOrder,saveAssignments,budgets,authorizations,existing,saveAnalysis,stored,history};
