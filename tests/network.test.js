const test=require('node:test'),assert=require('node:assert/strict'),os=require('node:os');
const {lanAddresses,allowedHosts}=require('../src/utils/network');

test('El modo LAN descubre las direcciones de la PC sin aceptar direcciones de otros equipos',t=>{
 t.mock.method(os,'networkInterfaces',()=>({
  'Wi-Fi':[{address:'192.168.10.20',internal:false,family:'IPv4'},{address:'fe80::1234',internal:false,family:'IPv6'}],
  Hotspot:[{address:'192.168.137.1',internal:false,family:'IPv4'}],
  Loopback:[{address:'127.0.0.1',internal:true,family:'IPv4'}],
  Desconectada:[{address:'169.254.10.2',internal:false,family:'IPv4'}],
  Duplicada:[{address:'192.168.10.20',internal:false,family:'IPv4'}],Vacia:null
 }));
 assert.deepEqual(lanAddresses(),[{name:'Wi-Fi',address:'192.168.10.20'},{name:'Hotspot',address:'192.168.137.1'}]);
 const lan=allowedHosts('0.0.0.0');assert.ok(lan.has('192.168.10.20'));assert.ok(lan.has('192.168.137.1'));assert.ok(lan.has('localhost'));assert.ok(!lan.has('192.168.10.21'));assert.ok(!lan.has('169.254.10.2'));assert.ok(!allowedHosts('127.0.0.1').has('192.168.10.20'));assert.ok(allowedHosts('192.168.10.20').has('192.168.10.20'));
});
