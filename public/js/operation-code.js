(() => {
 const S=window.SACOP;
 function bind({code,name,module}){
  let timer=null,version=0,disposed=false;
  code.readOnly=true;code.required=false;code.placeholder='Se genera con el nombre y el módulo';code.value='';
  const label=code.ownerDocument.querySelector('label[for="'+code.id+'"]');if(label)label.textContent='Código automático';
  const help=document.createElement('p');help.className='form-text mb-0';help.id=code.id+'-help';help.textContent='Código automático. Se confirma al guardar la operación.';code.setAttribute('aria-describedby',help.id);code.after(help);
  async function preview(){
   const current=++version;clearTimeout(timer);code.value='';help.textContent='Código automático. Se confirma al guardar la operación.';
   if(!name.value.trim())return;
   timer=setTimeout(async()=>{
    if(disposed||!code.isConnected)return;help.textContent='Generando código…';
    try{const query=new URLSearchParams({name:name.value,moduleId:module.value}),result=await S.api('/api/admin/operations/code?'+query);if(disposed||current!==version||!code.isConnected)return;code.value=result.code;help.textContent='Código automático. Se confirma al guardar la operación.';}
    catch{if(disposed||current!==version||!code.isConnected)return;help.textContent='El código se asignará automáticamente al guardar.';}
   },250);
  }
  name.addEventListener('input',preview);module.addEventListener('change',preview);preview();
  return{destroy(){disposed=true;version++;clearTimeout(timer);name.removeEventListener('input',preview);module.removeEventListener('change',preview);}};
 }
 S.operationCode={bind};
})();
