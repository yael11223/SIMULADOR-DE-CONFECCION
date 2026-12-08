// A module without a legacy area restriction is a production module that can
// execute operations from every registered area. The operation still needs
// its own area; a module never supplies a missing classification.
const allowsArea=(moduleAreaId,operationAreaId)=>operationAreaId!=null&&(moduleAreaId==null||String(moduleAreaId)===String(operationAreaId));
module.exports={allowsArea};
