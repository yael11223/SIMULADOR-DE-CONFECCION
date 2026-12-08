function fixture(){
 return{
  areas:[{AreaId:1,Nombre:'Preparación delantero',Activo:true},{AreaId:2,Nombre:'Ensamble',Activo:true}],
  modulos:[{ModuloId:1,Nombre:'Delantero 1',AreaId:1,Activo:true},{ModuloId:2,Nombre:'Ensamble 1',AreaId:2,Activo:true}],
  operaciones:[{OperacionId:1,Codigo:'OP-1',Nombre:'Operación uno',Descripcion:'Descripción en memoria',SAMPorPieza:'0.25080000',AreaId:1,ModuloId:null,Activo:true},{OperacionId:2,Codigo:'OP-2',Nombre:'Operación dos',Descripcion:null,SAMPorPieza:'0.23800000',AreaId:2,ModuloId:null,Activo:true}],
  operarios:[{OperarioId:1,NumeroEmpleado:'0001',Nombre:'Persona',ApellidoPaterno:'Prueba',ApellidoMaterno:null,AreaId:1,ModuloId:1,Activo:true}],
  estilos:[{EstiloId:1,Codigo:'CAB',Nombre:'Estilo en memoria',Descripcion:null,Activo:true}],
  'operaciones-estilo':[{EstiloOperacionId:1,EstiloId:1,OperacionId:1,Secuencia:1,EjecucionesPorPrenda:2,Activo:true},{EstiloOperacionId:2,EstiloId:1,OperacionId:2,Secuencia:2,EjecucionesPorPrenda:1,Activo:true}],
  habilidades:[{OperarioId:1,OperacionId:1,EficienciaActual:'42.000000',EsNatural:true,Activa:true}],
  'operarios-lineas':[{OperarioId:1,ModuloId:1,Activa:true}],
  'operaciones-linea':[]
 };
}
module.exports={fixture};
