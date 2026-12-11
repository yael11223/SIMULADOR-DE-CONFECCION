(() => {
  const S=window.SACOP,e=S.escape,root=document.getElementById('capture-reminders'),list=document.getElementById('capture-reminder-list'),status=document.getElementById('capture-reminder-status'),announcement=document.getElementById('capture-reminder-announcement');
  if(!root)return;
  const time=new Intl.DateTimeFormat('es-MX',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hour12:false});
  const ordinals=['Primer','Segundo','Tercer','Cuarto','Quinto','Sexto','Séptimo','Octavo','Noveno','Décimo','Undécimo','Duodécimo'];
  const label=row=>row.final?'Cierre de jornada':(ordinals[row.number-1]||row.number+'.º')+' bihorario';
  let data=null,serverBase=0,syncedAt=0,failed=false,refreshing=false,queued=false,closed=false,enabled=false,signature='',active=[];
  const elapsed=()=>window.performance.now(),now=()=>serverBase+elapsed()-syncedAt;
  function render(){
    const current=now(),stale=failed&&elapsed()-syncedAt>90000;
    active=data&&!stale?data.rows.filter(row=>!row.complete&&current>=Date.parse(row.opensAt)-data.leadMinutes*60000&&current<Date.parse(row.closesAt)).map(row=>({...row,state:current<Date.parse(row.opensAt)?'upcoming':'open'})):[];
    root.hidden=!active.length&&!failed;
    status.hidden=!failed;status.textContent=failed?'No fue posible comprobar el próximo bihorario. Usa Actualizar para verificar el horario.':'';
    const next=JSON.stringify(active);
    if(next!==signature){
      const focusKey=document.activeElement?.closest?.('[data-reminder-open]')?.dataset.reminderOpen;
      signature=next;
      list.innerHTML=active.map(row=>'<article class="capture-reminder" data-reminder-key="'+e(row.key)+'" data-state="'+row.state+'"><span class="capture-reminder-icon" aria-hidden="true"><i class="bi '+(row.state==='open'?'bi-bell-fill':'bi-clock-history')+'"></i></span><div class="capture-reminder-copy"><strong>'+(row.state==='open'?'Tu bihorario ya está abierto':'Se aproxima tu bihorario')+'</strong><span>'+e(label(row))+' · '+e(row.moduleName)+' · '+e(S.lineName(row.lineName))+'</span><small>'+e(row.dayName)+' · Captura de '+e(time.format(new Date(row.opensAt)))+' a '+e(time.format(new Date(row.closesAt)))+' · Hora CDMX</small></div><div class="capture-reminder-action"><span class="capture-reminder-countdown" data-reminder-countdown aria-live="off"></span><button type="button" class="btn btn-sm" data-reminder-open="'+e(row.key)+'">'+(row.state==='open'?'Ir a capturar':'Ver bihorario')+' <i class="bi bi-arrow-right" aria-hidden="true"></i></button></div></article>').join('');
      announcement.textContent=active.map(row=>(row.state==='open'?'Tu bihorario ya está abierto. ':'Se aproxima tu bihorario. ')+label(row)+', '+row.moduleName+', '+S.lineName(row.lineName)+'. Captura de '+time.format(new Date(row.opensAt))+' a '+time.format(new Date(row.closesAt))+'.').join(' ');
      if(focusKey){const button=[...list.querySelectorAll('[data-reminder-open]')].find(node=>node.dataset.reminderOpen===focusKey);button?.focus({preventScroll:true});}
    }
    for(const node of list.querySelectorAll('[data-reminder-key]')){
      const row=active.find(item=>item.key===node.dataset.reminderKey),until=Date.parse(row.state==='open'?row.closesAt:row.opensAt),seconds=Math.max(0,Math.ceil((until-current)/1000));
      node.querySelector('[data-reminder-countdown]').textContent=(row.state==='open'?'Cierra en ':'Abre en ')+Math.floor(seconds/60)+' min '+String(seconds%60).padStart(2,'0')+' s';
    }
  }
  async function refresh(){
    if(closed)return;
    if(refreshing){queued=true;return;}refreshing=true;
    try{const result=await S.api('/api/progress/reminders');if(closed)return;data=result;serverBase=Date.parse(result.serverTime);syncedAt=elapsed();failed=false;}
    catch{failed=true;}
    finally{refreshing=false;if(!closed){render();if(queued){queued=false;refresh();}}}
  }
  list.addEventListener('click',event=>{
    const button=event.target.closest('[data-reminder-open]');if(!button)return;
    const row=active.find(item=>item.key===button.dataset.reminderOpen);if(row)window.dispatchEvent(new CustomEvent('sacop-open-capture',{detail:row}));
  });
  S.captureReminders={refresh:async()=>{await ready;if(enabled)return refresh();}};
  const ready=S.sessionReady.then(async session=>{
    if(session.user.role!=='lideres-linea')return;
    enabled=true;
    await refresh();
    const tick=setInterval(render,1000),poll=setInterval(()=>{if(!document.hidden)refresh();},30000);
    const visible=()=>{if(!document.hidden){render();refresh();}},changed=()=>refresh();
    document.addEventListener('visibilitychange',visible);window.addEventListener('sacop-shift-updated',changed);window.addEventListener('sacop-data-changed',changed);
    document.getElementById('progress-refresh')?.addEventListener('click',changed);
    window.addEventListener('pagehide',()=>{closed=true;clearInterval(tick);clearInterval(poll);document.removeEventListener('visibilitychange',visible);window.removeEventListener('sacop-shift-updated',changed);window.removeEventListener('sacop-data-changed',changed);document.getElementById('progress-refresh')?.removeEventListener('click',changed);},{once:true});
  }).catch(()=>{});
  S.captureReminders.ready=ready;
})();
