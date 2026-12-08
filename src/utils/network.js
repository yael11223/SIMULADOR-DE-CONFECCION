const os=require('node:os');
const {isIP}=require('node:net');

const wildcardHost=host=>['0.0.0.0','::'].includes(String(host).trim());
function lanAddresses(){
 const seen=new Set(),addresses=[];
 for(const[name,entries]of Object.entries(os.networkInterfaces()))for(const entry of entries||[]){
  if(entry.internal||isIP(entry.address)!==4||entry.address.startsWith('169.254.')||seen.has(entry.address))continue;
  seen.add(entry.address);addresses.push({name,address:entry.address});
 }
 return addresses;
}
function allowedHosts(host=process.env.HOST||'127.0.0.1'){
 const bind=host.trim().toLowerCase(),hosts=new Set(['localhost','127.0.0.1','[::1]']);
 if(wildcardHost(bind))for(const entry of lanAddresses())hosts.add(entry.address);
 else if(bind)hosts.add(isIP(bind)===6?'['+bind+']':bind);
 return hosts;
}
module.exports={wildcardHost,lanAddresses,allowedHosts};
