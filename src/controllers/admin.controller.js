const service=require('../services/admin.service');
const structure=require('../services/structure.service');
const wrap=(fn,status=200)=>(req,res,next)=>Promise.resolve().then(()=>fn(req)).then(data=>res.status(status).json({data})).catch(next);
module.exports={
 data:wrap(()=>service.data()),overview:wrap(()=>service.overview()),
 workerLoads:wrap(req=>require('../services/worker-load.service').preview(req.method==='GET'?{dayId:req.query.dayId}:req.body)),
 saveWorkerLoads:wrap(req=>require('../services/worker-load.service').save(req.body)),
 balanceWorkerLoads:wrap(req=>require('../services/worker-load.service').balance(req.body)),
 savePreparation:wrap(req=>require('../services/worker-load.service').savePreparation(req.body,req.auth.user)),
 operations:wrap(req=>service.operations(req.query.minutes)),
 operationCode:wrap(req=>require('../services/operation-code.service').preview({name:req.query.name,moduleId:req.query.moduleId})),
 worker:wrap(req=>service.worker(req.params.id)),removeWorker:wrap(req=>service.removeWorker(req.params.id)),skills:wrap(req=>service.saveSkills(req.params.id,req.body)),removeSkill:wrap(req=>service.removeSkill(req.params.id,req.params.operationId)),
 style:wrap(req=>service.style(req.params.id)),styleOperations:wrap(req=>service.saveStyle(req.params.id,req.body)),
 renameOperation:wrap(req=>service.renameOperation(req.params.id,req.body,req.auth.user)),copyStyle:wrap(req=>service.copyStyle(req.body)),
 createOperation:wrap(req=>service.createOperation(req.body,req.auth.user),201),changeOperationModule:wrap(req=>service.changeOperationModule(req.params.id,req.body,req.auth.user)),
 module:wrap(req=>service.moduleDetails(req.params.id,req.query.dayId)),analyses:wrap(req=>service.analyses(req.query.dayId)),
 areaOperations:wrap(req=>structure.areaOperations(req.params.id)),saveAreaOperations:wrap(req=>structure.saveAreaOperations(req.params.id,req.body)),
 lineWorkers:wrap(req=>structure.lineWorkers(req.params.id)),saveLineWorkers:wrap(req=>structure.saveLineWorkers(req.params.id,req.body)),
 workerLines:wrap(req=>structure.workerLines(req.params.id)),saveWorkerLines:wrap(req=>structure.saveWorkerLines(req.params.id,req.body)),
 lineOperations:wrap(req=>structure.lineOperations(req.params.id,req.query.styleId)),lineOperationWorkers:wrap(req=>structure.lineOperationWorkers(req.params.id,req.params.operationId)),saveLineOperationWorkers:wrap(req=>structure.saveLineOperationWorkers(req.params.id,req.params.operationId,req.body))
};
