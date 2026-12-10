const router=require('express').Router(),service=require('../services/import.service'),jsonWrite=require('../middlewares/json-write');
const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req)).then(data=>res.json({data})).catch(next);
router.get('/meta',wrap(()=>service.metadata()));
router.post('/inspect',jsonWrite,wrap(req=>service.inspect(req.body)));
router.post('/preview',jsonWrite,wrap(req=>service.preview(req.body)));
router.post('/commit',jsonWrite,wrap(req=>service.commit(req.body,req.auth.user)));
module.exports=router;
