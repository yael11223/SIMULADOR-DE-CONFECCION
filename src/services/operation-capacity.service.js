const {R,Fraction,sum,metrics}=require('../utils/fraction');
const positive=value=>{try{const n=R(value);return n.compare(0)>0?n:null;}catch{return null;}};
const nonnegative=value=>{try{const n=R(value);return n.compare(0)>=0?n:null;}catch{return null;}};
const floor=value=>value.n/value.d;

// Parallel positions are determined at 100%, independently of measured worker
// efficiency. A position completes whole units; repetitions per garment remain
// part of the required units and are never changed to represent extra people.
function nominal({units,sam,minutes}){
 const required=positive(units),standard=positive(sam),day=positive(minutes);
 if(!required||required.d!==1n||!standard||!day)return{status:'DATOS_PENDIENTES',required:false,metrics:metrics({capacityAt100:null,wholeCapacityAt100:null,minimumPositions:null,dayMinutes:day,requiredUnits:required})};
 const capacity=day.div(standard),whole=floor(capacity),positions=whole?(required.n+whole-1n)/whole:null;
 return{status:whole?'CALCULABLE':'UNIDAD_EXCEDE_JORNADA',required:positions!=null&&positions>1n,metrics:metrics({capacityAt100:capacity,wholeCapacityAt100:whole?R(whole):R(0),minimumPositions:positions==null?null:R(positions),dayMinutes:day,requiredUnits:required,standardMinutes:required.mul(standard)})};
}

function balance({units,sam,workers}){
 const required=positive(units),standard=positive(sam);
 if(!required||required.d!==1n||!standard)return{status:'DATOS_PENDIENTES',assignments:[],metrics:metrics({totalCapacity:null,missingUnits:null})};
 if(!workers.length)return{status:'SIN_OPERARIOS',assignments:[],metrics:metrics({totalCapacity:R(0),missingUnits:required})};
 const rows=[],seen=new Set();
 for(const worker of workers){
  const id=String(worker.workerId);if(seen.has(id))return{status:'DATOS_PENDIENTES',assignments:[],metrics:metrics({totalCapacity:null,missingUnits:null})};seen.add(id);
  const available=nonnegative(worker.availableMinutes),other=nonnegative(worker.otherMinutes),efficiency=nonnegative(worker.efficiency);
  if(!available||!other||available.compare(0)>0&&!efficiency)return{status:'DATOS_PENDIENTES',assignments:[],metrics:metrics({totalCapacity:null,missingUnits:null})};
  const rate=efficiency?.compare(0)>0?efficiency.div(100).div(standard):R(0),remaining=available.sub(other),capacity=remaining.compare(0)>0?floor(remaining.mul(rate)):0n;
  rows.push({id,available,other,rate,capacity,units:0n,base:available.compare(0)>0?other.div(available):R(0)});
 }
 const total=rows.reduce((n,row)=>n+row.capacity,0n),target=required.n<total?required.n:total,usable=rows.filter(row=>row.capacity>0n).sort((a,b)=>a.base.compare(b.base)||a.id.localeCompare(b.id,undefined,{numeric:true}));
 if(target===total){for(const row of rows)row.units=row.capacity;}
 else if(target>0n){
  // Equalize total daily utilization, including other operations/orders. The
  // exact water level avoids a quantity-dependent loop or floating point math.
  const active=[];let level=R(0);
  for(let index=0;index<usable.length;index++){
   active.push(usable[index]);level=R(target).add(sum(active.map(row=>row.other.mul(row.rate)))).div(sum(active.map(row=>row.available.mul(row.rate))));
   if(index===usable.length-1||level.compare(usable[index+1].base)<=0)break;
  }
  for(const row of active){const value=level.mul(row.available).sub(row.other).mul(row.rate);row.units=value.compare(0)>0?floor(value):0n;if(row.units>row.capacity)row.units=row.capacity;}
  let left=target-rows.reduce((n,row)=>n+row.units,0n);
  // Integer rounding never exceeds a person's remaining time. Give each
  // remaining unit to the lowest resulting utilization; at most a few units
  // remain after the exact continuous distribution.
  while(left>0n){const candidates=usable.filter(row=>row.units<row.capacity);candidates.sort((a,b)=>a.other.add(R(a.units+1n).div(a.rate)).div(a.available).compare(b.other.add(R(b.units+1n).div(b.rate)).div(b.available))||a.id.localeCompare(b.id,undefined,{numeric:true}));if(!candidates.length)break;candidates[0].units++;left--;}
 }
 const assigned=rows.reduce((n,row)=>n+row.units,0n),missing=required.n-assigned;
 return{status:missing?'CAPACIDAD_INSUFICIENTE':'EQUILIBRADA',assignments:rows.map(row=>({workerId:row.id,units:String(row.units)})),metrics:metrics({totalCapacity:R(total),assignedUnits:R(assigned),missingUnits:R(missing),requiredUnits:required})};
}

module.exports={nominal,balance};
