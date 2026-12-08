// In-memory SQL adapter. Also used to submit captured statements to SQL Server's
// metadata compiler, without executing INSERT/UPDATE statements in SACOP.
function fakeSql(){
 const calls=[],status={commits:0,rollbacks:0};
 const sql={Int:'int',Bit:'bit',BigInt:'bigint',Date:'date',MAX:'max',VarChar:n=>'varchar('+n+')',NVarChar:n=>'nvarchar('+n+')',Char:n=>'char('+n+')',ISOLATION_LEVEL:{SERIALIZABLE:4},
 Transaction:class{async begin(){}async commit(){status.commits++;}async rollback(){status.rollbacks++;}},
 Request:class{
  constructor(scope){this.scope=scope;this.values={};this.types={};}
  input(name,type,value){this.values[name]=value;this.types[name]=type;return this;}
  async query(query){
   calls.push({query,values:{...this.values},types:{...this.types},scope:this.scope});
   if(query.includes('WHERE HuellaEntrada=')||query.includes('WHERE AnalisisJornadaId=')||query.includes('SELECT TOP(20)'))return{recordset:[]};
   if(query.includes('FROM dbo.AreaProduccion ORDER BY'))return{recordsets:Array.from({length:14},()=>[])};
   if(query.startsWith('INSERT dbo.AnalisisJornada('))return{recordset:[{id:'102',createdAt:'2026-12-07'}]};
   if(query.includes('OUTPUT CONVERT(varchar(20),INSERTED.'))return{recordset:[{id:'101'}]};
   return{recordset:[{Changed:1}]};
  }
 }};
 const pool={request:()=>new sql.Request()};return{sql,pool,calls,status};
}
async function exercise(repository,snapshot,result){
 await repository.days();await repository.snapshot('1');
 await repository.transaction('1',async scope=>{
  const day={name:"Nombre en memoria');--",date:'2026-12-07',minutes:'675.0001',active:true};
  await repository.saveDay(day,null,scope);await repository.saveDay(day,'1',scope);
  await repository.availability(scope,'1',[{workerId:'1',minutes:'675.0001',absent:false}]);
  const order={dayId:'1',styleId:'1',quantity:'1200',moduleIds:['1'],active:true};
  await repository.saveOrder(scope,order);await repository.saveOrder(scope,order,'1');
  await repository.saveAssignments(scope,'1',[{styleOperationId:'11',operationId:'1',moduleId:'1',newRoute:true,workers:[{workerId:'1',units:'1000',assignedMinutes:'200.0001'},{workerId:'2',active:false}]}]);
  await repository.saveAssignments(scope,'1',[{styleOperationId:'12',operationId:'2',moduleId:'1',routeId:'12',newRoute:false,workers:[{workerId:'1',units:'1000',assignedMinutes:null}]}]);
  await repository.budgets(scope,'1',[{orderId:'1',moduleId:'1',workerId:'1',minutes:'675.0001'}]);
  await repository.authorizations(scope,'1',[{workerId:'1',moduleId:'2',authorized:true}]);
  await repository.existing(scope,'a'.repeat(64));
  await repository.saveAnalysis(scope,{snapshot,request:result.request},result,'a'.repeat(64));
 });
 await repository.orderDay('1');await repository.stored('102');await repository.history('1');
}
module.exports={fakeSql,exercise};
