(() => {
 const S=window.SACOP,e=S.escape;
 const links=[
  ['Trabajo',[['Inicio','/ordenes.html','clipboard2-check']]],
  ['Administración',[['Operaciones','/operaciones.html','gear-wide-connected'],['Operarios y habilidades','/operarios.html','people'],['Estilos','/estilos.html','layers'],['Módulos y líneas','/areas-modulos.html','diagram-3'],['Integración de datos','/integracion.html','cloud-arrow-up']]],
 ];
 const activeHref=location.pathname+location.search,active=href=>href==='/'?location.pathname==='/':href.includes('?')?activeHref===href:location.pathname===href||href==='/operarios.html'&&location.pathname==='/operario.html'||href==='/estilos.html'&&location.pathname==='/estilo-operaciones.html';
 document.body.classList.add('app-shell');
 try{if(localStorage.getItem('sacop-nav-collapsed')==='true')document.body.classList.add('nav-collapsed');}catch{}
 const logo='/images/sacop-emblema.png',logoDescription='SACOP — Sistema de Análisis de Capacidad y Optimización de Producción';
 const emblem='<img class="brand-logo" src="'+logo+'" alt="" width="1254" height="1254" decoding="async">';
 const sidebar=document.createElement('aside');sidebar.className='sidebar';sidebar.id='sidebar';sidebar.setAttribute('aria-label','Navegación del sistema');
 sidebar.innerHTML='<a class="sidebar-brand" href="/ordenes.html" aria-label="Inicio SACOP">'+emblem+'<span class="brand-name">SACOP</span></a><div class="workspace-label nav-label"><span class="live-dot"></span> Confección industrial</div><nav>'+links.map(([group,items])=>'<div class="nav-group"><p class="nav-group-label nav-label">'+group+'</p>'+items.map(([label,href,icon])=>'<a href="'+href+'" class="nav-item'+(active(href)?' active':'')+'" '+(active(href)?'aria-current="page"':'')+' title="'+e(label)+'"><i class="bi bi-'+icon+'" aria-hidden="true"></i><span class="nav-label">'+e(label)+'</span></a>').join('')+'</div>').join('')+'</nav><div class="sidebar-footer nav-label"><i class="bi bi-database-check"></i> SQL Server · SACOP<small>Una jornada por trabajador</small></div>';
 document.body.prepend(sidebar);const header=document.querySelector('body > header')||document.createElement('header');if(!header.parentNode)sidebar.after(header);header.className='topbar';
 header.innerHTML='<div class="topbar-left"><button id="nav-toggle" class="icon-button" type="button" aria-controls="sidebar" aria-expanded="true" aria-label="Contraer menú"><i class="bi bi-list"></i></button><div class="breadcrumb-label"><span>Administración industrial</span><strong>'+e(document.title.split('·')[0].trim())+'</strong></div></div><div class="topbar-right"><a class="topbar-brand" href="/ordenes.html" aria-label="Inicio SACOP" title="'+e(logoDescription)+'">'+emblem+'</a><span class="environment-tag">SACOP</span><span id="connection" class="connection-status" role="status">Conectando…</span><a class="profile-avatar" href="/login.html" aria-label="Ver inicio de sesión" title="Inicio de sesión"><i class="bi bi-person" aria-hidden="true"></i></a></div>';
 const overlay=document.createElement('button');overlay.type='button';overlay.className='sidebar-overlay';overlay.setAttribute('aria-label','Cerrar menú');sidebar.after(overlay);
 const navState=()=>{const mobile=Boolean(window.matchMedia?.('(max-width: 991px)').matches),expanded=mobile?document.body.classList.contains('nav-open'):!document.body.classList.contains('nav-collapsed');sidebar.inert=mobile&&!expanded;sidebar.setAttribute('aria-hidden',String(mobile&&!expanded));const button=document.getElementById('nav-toggle');button.setAttribute('aria-expanded',String(expanded));button.setAttribute('aria-label',expanded?'Contraer menú':'Expandir menú');};
 const toggle=()=>{const mobile=window.matchMedia?.('(max-width: 991px)').matches;if(mobile){document.body.classList.toggle('nav-open');}else{document.body.classList.toggle('nav-collapsed');try{localStorage.setItem('sacop-nav-collapsed',String(document.body.classList.contains('nav-collapsed')));}catch{}}navState();};
 document.getElementById('nav-toggle').addEventListener('click',toggle);overlay.addEventListener('click',()=>{document.body.classList.remove('nav-open');navState();});window.addEventListener('resize',navState);navState();
 S.sessionReady.then(session=>{
  const user=session.user;
  document.body.dataset.role=user.role;
  if(user.role==='lideres-linea'){
   sidebar.querySelector('nav').innerHTML='<div class="nav-group"><p class="nav-group-label nav-label">Producción</p><a href="/avances.html" class="nav-item active" aria-current="page" title="Captura de producción"><i class="bi bi-clipboard2-data" aria-hidden="true"></i><span class="nav-label">Captura de producción</span></a></div>';
   sidebar.querySelector('.sidebar-brand').href='/avances.html';header.querySelector('.topbar-brand').href='/avances.html';
  }
  header.querySelector('.environment-tag')?.remove();
  const avatar=header.querySelector('.profile-avatar');
  avatar.outerHTML='<div class="session-identity" title="'+e(user.name+' · '+user.roleName)+'"><strong id="session-name">'+e(user.name)+'</strong><span id="session-role">'+e(user.roleName)+'</span></div><div class="session-clock"><time id="session-time" aria-label="Hora actual"></time><small>Hora CDMX</small></div><button class="icon-button session-logout" id="session-logout" type="button" aria-label="Cerrar sesión" title="Cerrar sesión"><i class="bi bi-box-arrow-right" aria-hidden="true"></i></button>';
  const offset=Date.parse(session.serverTime)-Date.now(),formatter=new Intl.DateTimeFormat('es-MX',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false,timeZone:'America/Mexico_City'});
  const tick=()=>{const now=new Date(Date.now()+(Number.isFinite(offset)?offset:0)),clock=document.getElementById('session-time');clock.dateTime=now.toISOString();clock.textContent=formatter.format(now);};
  tick();setInterval(tick,1000);
  if(['admin','administrativos'].includes(user.role)){
   const work=sidebar.querySelector('nav .nav-group');
   work.insertAdjacentHTML('beforeend','<a href="/avances.html" class="nav-item'+(active('/avances.html')?' active':'')+'" '+(active('/avances.html')?'aria-current="page"':'')+' title="Bihorarios de producción"><i class="bi bi-clipboard2-data" aria-hidden="true"></i><span class="nav-label">'+(user.role==='admin'?'Captura de bihorarios':'Avance y bihorarios')+'</span></a>');
   notificationCenter(user);
  }
  document.getElementById('session-logout').addEventListener('click',async event=>{const button=event.currentTarget;button.disabled=true;try{await S.api('/api/auth/logout',{method:'POST',body:'{}'});location.replace('/login/'+user.role);}catch(error){button.disabled=false;if(document.getElementById('feedback'))S.message(error.message);}});
  if(user.role==='admin'){
   const group=document.createElement('div');group.className='nav-group';
   group.innerHTML='<p class="nav-group-label nav-label">Accesos</p><a href="/usuarios.html" class="nav-item'+(active('/usuarios.html')?' active':'')+'" '+(active('/usuarios.html')?'aria-current="page"':'')+' title="Usuarios y accesos"><i class="bi bi-shield-lock" aria-hidden="true"></i><span class="nav-label">Usuarios y accesos</span></a>';
   sidebar.querySelector('nav').append(group);
  }
 }).catch(error=>{if(document.getElementById('feedback'))S.message(error.message);});
 function notificationCenter(user){
  const stylesheet=document.createElement('link');stylesheet.rel='stylesheet';stylesheet.href='/css/notifications.css';document.head.append(stylesheet);
  const bell=document.createElement('button');bell.type='button';bell.className='session-alerts icon-button';bell.id='notification-bell';bell.title='Notificaciones';bell.setAttribute('aria-label','Notificaciones');bell.setAttribute('aria-expanded','false');bell.setAttribute('aria-controls','notifications-panel');
  bell.innerHTML='<i class="bi bi-bell" aria-hidden="true"></i><span class="session-alert-count" hidden></span><span class="visually-hidden" data-notification-announcement role="status"></span>';
  header.querySelector('.session-identity').before(bell);
  const panel=document.createElement('section');panel.id='notifications-panel';panel.className='notification-panel';panel.hidden=true;panel.tabIndex=-1;panel.setAttribute('aria-labelledby','notifications-title');
  panel.innerHTML='<div class="notification-heading"><div><h2 id="notifications-title">Notificaciones</h2><p data-notification-summary>Cargando avisos…</p></div><button type="button" class="icon-button" data-notification-refresh aria-label="Actualizar notificaciones" title="Actualizar"><i class="bi bi-arrow-clockwise" aria-hidden="true"></i></button><button type="button" class="icon-button" data-notification-close aria-label="Cerrar notificaciones" title="Cerrar"><i class="bi bi-x-lg" aria-hidden="true"></i></button></div><div class="notification-legend"><span><i class="notification-dot positive" aria-hidden="true"></i>Conexiones y avisos positivos</span><span><i class="notification-dot critical" aria-hidden="true"></i>Alertas</span></div><div class="notification-actions"><button type="button" data-notification-read-all hidden><i class="bi bi-check2-all" aria-hidden="true"></i> Marcar todas como leídas</button></div><p class="notification-status" data-notification-status role="status">Cargando notificaciones…</p><div class="notification-scroll"><div class="notification-empty" data-notification-empty hidden><i class="bi bi-bell" aria-hidden="true"></i><strong>No tienes notificaciones</strong><p>Los nuevos avisos aparecerán aquí.</p></div><ul class="notification-list" data-notification-list></ul></div><a class="notification-footer" href="/avances.html?view=alerts">Ver alertas de producción <i class="bi bi-arrow-right" aria-hidden="true"></i></a>';
  document.body.append(panel);
  const sound=notificationSound(user,bell),feeds={},badge=bell.querySelector('.session-alert-count'),list=panel.querySelector('[data-notification-list]'),status=panel.querySelector('[data-notification-status]'),all=panel.querySelector('[data-notification-read-all]');
  const formatter=new Intl.DateTimeFormat('es-MX',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Mexico_City'});
  let opened=false,loaded=false,refreshing=false,queued=false,reading=false,closed=false,unavailable=[],errorMessage='',actionError='',signature='';
  const rows=()=>Object.values(feeds).flatMap(feed=>feed.rows).sort((a,b)=>Number(a.seen)-Number(b.seen)||Date.parse(b.createdAt)-Date.parse(a.createdAt)||b.id.localeCompare(a.id)).slice(0,50);
  const find=key=>Object.values(feeds).flatMap(feed=>feed.rows).find(row=>row.kind+':'+row.id===key);
  function position(){
   if(!opened)return;
   panel.style.width='min(430px, calc(100vw - 24px))';
   const rect=bell.getBoundingClientRect(),width=panel.getBoundingClientRect().width,top=Math.max(12,Math.min(rect.bottom+12,window.innerHeight-120));
   panel.style.left=Math.max(12,Math.min(rect.right-width,document.documentElement.clientWidth-width-12))+'px';panel.style.top=top+'px';panel.style.maxHeight='calc(100dvh - '+(top+12)+'px)';
  }
  function render(){
   const count=Object.values(feeds).reduce((sum,feed)=>sum+feed.unread,0),critical=Object.values(feeds).reduce((sum,feed)=>sum+feed.criticalUnread,0),notices=rows();
   badge.hidden=!count;badge.textContent=count>99?'99+':String(count);bell.dataset.severity=count?(critical?'critical':'positive'):'none';
   bell.setAttribute('aria-label',count?'Notificaciones: '+count+' sin leer'+(critical?', hay alertas pendientes':', avisos positivos'):'Notificaciones: sin avisos pendientes');
   bell.querySelector('[data-notification-announcement]').textContent=count?count+' notificaciones sin leer':'';
   bell.dataset.state=actionError||errorMessage||unavailable.length?'unavailable':'ready';
   panel.querySelector('[data-notification-summary]').textContent=!loaded?(errorMessage?'Sin actualizar':'Cargando avisos…'):count?count+' sin leer':'Estás al día';
   all.hidden=!count;all.disabled=reading;panel.querySelector('[data-notification-refresh]').disabled=refreshing||reading;
   status.textContent=actionError||errorMessage||(unavailable.length?'Algunos avisos no pudieron actualizarse. Pulsa Actualizar para intentar de nuevo.':!loaded?'Cargando notificaciones…':'');status.hidden=!status.textContent;
   panel.querySelector('[data-notification-empty]').hidden=!loaded||Boolean(notices.length)||Boolean(errorMessage)||Boolean(unavailable.length);
   const next=JSON.stringify(notices);
   if(next!==signature){
    const focus=document.activeElement?.closest?.('[data-notification-key]'),focusKey=focus?.dataset.notificationKey,focusRead=focus?.hasAttribute('data-notification-read');
    signature=next;
    list.innerHTML=notices.map(row=>{
     const key=row.kind+':'+row.id,date=new Date(row.createdAt),stamp=Number.isFinite(date.getTime())?formatter.format(date):'';
     const content='<span class="notification-symbol" aria-hidden="true"><i class="bi '+(row.kind==='access'?'bi-person-check':row.kind==='reports'?'bi-clipboard-data':'bi-exclamation-triangle')+'"></i></span><span class="notification-copy"><strong>'+e(row.title)+'</strong><span>'+e(row.message)+'</span><time datetime="'+e(row.createdAt)+'">'+e(stamp)+' · '+(row.seen?'Leída':'Sin leer')+'</time></span>';
     return '<li class="notification-item'+(row.seen?'':' unread')+'" data-severity="'+e(row.severity)+'">'+(row.href?'<a href="'+e(row.href)+'" class="notification-open" data-notification-key="'+e(key)+'">'+content+'</a>':'<button type="button" class="notification-open" data-notification-key="'+e(key)+'">'+content+'</button>')+(!row.seen?'<button type="button" class="notification-read" data-notification-read data-notification-key="'+e(key)+'" aria-label="Marcar como leída: '+e(row.title)+'" title="Marcar como leída"><i class="bi bi-check2" aria-hidden="true"></i></button>':'')+'</li>';
    }).join('');
    if(opened&&focusKey){const target=[...list.querySelectorAll('[data-notification-key]')].find(node=>node.dataset.notificationKey===focusKey&&node.hasAttribute('data-notification-read')===focusRead);(target||panel).focus({preventScroll:true});}
   }
   list.querySelectorAll('button').forEach(button=>{button.disabled=reading;});
  }
  async function refresh(){
   if(closed)return;
   if(refreshing||reading){queued=true;return;}
   refreshing=true;render();
   try{
    const data=await S.api('/api/notifications');if(closed)return;
    Object.assign(feeds,data.feeds);unavailable=data.unavailable||[];loaded=true;errorMessage='';
    sound.receive(['captures','reports','access'].map(kind=>feeds[kind]&&!unavailable.includes(kind)?{status:'fulfilled',value:feeds[kind]}:{status:'rejected'}));
   }catch{errorMessage='No fue posible actualizar tus notificaciones. Pulsa Actualizar para intentar de nuevo.';}
   finally{refreshing=false;if(!closed){render();if(queued){queued=false;refresh();}}}
  }
  function show(value,restore=false){
   opened=value;panel.hidden=!value;bell.setAttribute('aria-expanded',String(value));
   if(value){position();panel.focus({preventScroll:true});refresh();}else if(restore)bell.focus({preventScroll:true});
  }
  async function mark(key=null){
   if(reading)return false;
   const row=key?find(key):null;if(key&&(!row||row.seen))return true;
   reading=true;actionError='';render();
   try{
    const result=await S.api('/api/notifications/'+(key?'read':'read-all'),{method:'POST',body:JSON.stringify(key?{kind:row.kind,id:row.id}:{})});
    for(const [kind,feed] of Object.entries(feeds))if(key||!result.unavailable?.includes(kind))for(const item of feed.rows)if(!item.seen&&(!key||item===row)){
     item.seen=true;feed.unread=Math.max(0,feed.unread-1);const field=item.severity==='critical'?'criticalUnread':'positiveUnread';feed[field]=Math.max(0,feed[field]-1);
    }
    if(!key)for(const [kind,feed] of Object.entries(feeds))if(!result.unavailable?.includes(kind))feed.unread=feed.criticalUnread=feed.positiveUnread=0;
    window.dispatchEvent(new Event('sacop-alerts-updated'));return true;
   }catch(error){actionError=error.message||'No fue posible marcar la notificación. Intenta de nuevo.';return false;}
   finally{reading=false;render();queued=false;refresh();}
  }
  bell.addEventListener('click',()=>show(!opened));
  bell.addEventListener('keydown',event=>{if(event.key==='ArrowDown'){event.preventDefault();show(true);}});
  panel.querySelector('[data-notification-close]').addEventListener('click',()=>show(false,true));
  panel.querySelector('[data-notification-refresh]').addEventListener('click',()=>{actionError='';refresh();});
  all.addEventListener('click',()=>mark());
  list.addEventListener('click',async event=>{
   const target=event.target.closest('[data-notification-key]');if(!target||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   event.preventDefault();if(reading)return;
   const row=find(target.dataset.notificationKey);if(!row)return;
   const navigate=Boolean(row.href&&!target.hasAttribute('data-notification-read'));
   if(await mark(target.dataset.notificationKey)&&navigate)location.assign(row.href);
  });
  const outside=event=>{if(opened&&!panel.contains(event.target)&&!bell.contains(event.target))show(false);};
  const escape=event=>{if(opened&&event.key==='Escape'){event.preventDefault();show(false,true);}};
  const visible=()=>{if(!document.hidden)refresh();};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);document.addEventListener('visibilitychange',visible);
  const resize=()=>{position();window.requestAnimationFrame?.(position);};
  window.addEventListener('resize',resize);window.visualViewport?.addEventListener('resize',resize);window.addEventListener('sacop-alerts-updated',refresh);
  const timer=setInterval(()=>{if(!document.hidden)refresh();},30000);refresh();
  window.addEventListener('pagehide',()=>{closed=true;clearInterval(timer);document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);document.removeEventListener('visibilitychange',visible);window.removeEventListener('resize',resize);window.visualViewport?.removeEventListener('resize',resize);window.removeEventListener('sacop-alerts-updated',refresh);},{once:true});
 }
 function notificationSound(user,bell){
  const Audio=window.AudioContext||window.webkitAudioContext,button=document.createElement('button');
  const preferenceKey='sacop-notification-sound:'+user.id,seenKey='sacop-notification-seen:'+user.id;
  const read=key=>{try{return localStorage.getItem(key);}catch{return null;}};
  const write=(key,value)=>{try{localStorage.setItem(key,value);}catch{}};
  let enabled=read(preferenceKey)!=='false',context=null,resuming=null,pending=false,closed=false,known={};
  const voices=new Set();
  button.type='button';button.id='notification-sound';button.className='session-sound icon-button';bell.after(button);
  function render(){
   const state=!Audio?'unsupported':!enabled?'muted':context?.state==='running'?'ready':'pending';
   const title=state==='unsupported'?'Este navegador no admite sonidos de notificaciones':state==='muted'?'Activar sonido de notificaciones':state==='ready'?'Silenciar notificaciones':'Activar sonido de notificaciones · Pulsa para habilitar y probar';
   button.dataset.state=state;button.title=title;button.setAttribute('aria-label',title);button.setAttribute('aria-pressed',String(enabled&&state==='ready'));button.disabled=!Audio;
   button.innerHTML='<i class="bi '+(state==='muted'||state==='unsupported'?'bi-volume-mute':'bi-volume-up')+'" aria-hidden="true"></i>';
  }
  function stop(){for(const voice of voices){try{voice.stop();}catch{}}}
  function play(){
   if(closed||!enabled||context?.state!=='running')return false;
   try{
    const start=context.currentTime;
    [880,1174.66].forEach((frequency,index)=>{
     const oscillator=context.createOscillator(),gain=context.createGain(),at=start+index*.18;
     oscillator.type='sine';oscillator.frequency.setValueAtTime(frequency,at);
     gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(.1,at+.015);gain.gain.exponentialRampToValueAtTime(.0001,at+.3);
     oscillator.connect(gain);gain.connect(context.destination);voices.add(oscillator);
     oscillator.onended=()=>{voices.delete(oscillator);oscillator.disconnect();gain.disconnect();};
     oscillator.start(at);oscillator.stop(at+.31);
    });
    return true;
   }catch{return false;}
  }
  async function unlock(flush=true){
   if(closed||!enabled||!Audio)return;
   try{
    if(!context){context=new Audio();context.onstatechange=render;}
    if(context.state!=='running'){
     if(!resuming)resuming=Promise.resolve(context.resume()).finally(()=>{resuming=null;});
     await resuming;
    }
    render();if(flush&&pending&&play())pending=false;
   }catch{render();}
  }
  const gesture=event=>{if(!event.target?.closest?.('#notification-sound'))unlock();};
  document.addEventListener('pointerdown',gesture);document.addEventListener('keydown',gesture);
  button.addEventListener('click',async()=>{
   if(enabled&&context?.state==='running'){enabled=false;pending=false;stop();write(preferenceKey,'false');render();return;}
   enabled=true;pending=false;write(preferenceKey,'true');await unlock(false);play();render();
  });
  function state(){
   try{
    const stored=JSON.parse(read(seenKey)||'null');
    if(stored?.version===1)for(const feed of ['captures','reports','access'])if(/^\d+$/.test(stored[feed]?.maxId)){
     const current=known[feed];if(!current||BigInt(stored[feed].maxId)>BigInt(current.maxId))known[feed]={maxId:stored[feed].maxId};
    }
   }catch{}
   return known;
  }
  function receive(results){
   if(closed)return;
   const saved=state();let fresh=false;
   results.forEach((result,index)=>{
    if(result.status!=='fulfilled'||!Array.isArray(result.value?.rows))return;
    const feed=['captures','reports','access'][index],previous=saved[feed],last=BigInt(previous?.maxId||'0');let max=last;
    for(const row of result.value.rows){
     if(!/^\d+$/.test(String(row.id)))continue;
     const id=BigInt(row.id);if(id>max)max=id;
     if(previous&&id>last&&!row.seen)fresh=true;
    }
    saved[feed]={maxId:String(max)};
   });
   write(seenKey,JSON.stringify({version:1,...saved}));
   if(fresh&&enabled&&!play())pending=true;
  }
  const storage=event=>{if(event.key===preferenceKey){enabled=read(preferenceKey)!=='false';if(!enabled){pending=false;stop();}render();}};
  window.addEventListener('storage',storage);
  window.addEventListener('pagehide',()=>{
   closed=true;document.removeEventListener('pointerdown',gesture);document.removeEventListener('keydown',gesture);window.removeEventListener('storage',storage);stop();
   if(context){context.onstatechange=null;try{Promise.resolve(context.close()).catch(()=>{});}catch{}}
  },{once:true});
  render();return{receive};
 }
 const renderedTables=new WeakMap();
 function grid(target,{columns,rows,caption,pageSize=15,preservePage=false}){
  const container=typeof target==='string'?document.getElementById(target):target,sizes=[...new Set([15,30,60,pageSize])].filter(value=>Number.isInteger(value)&&value>0).sort((a,b)=>a-b),storageKey=container.id?'sacop-grid-page-size:'+location.pathname+':'+container.id:null;
  let storedSize;try{if(storageKey)storedSize=Number(localStorage.getItem(storageKey));}catch{}
  const previousSize=Number(container.dataset.gridSize);let page=preservePage?Number(container.dataset.gridPage||1):1,size=sizes.includes(previousSize)?previousSize:sizes.includes(storedSize)?storedSize:pageSize;
  let body=container.querySelector(':scope > [data-grid-body]'),footer=container.querySelector(':scope > [data-grid-footer]');
  if(!body||!footer){
   container.innerHTML='<div data-grid-body></div><div class="grid-footer" data-grid-footer><span data-grid-info></span><div class="d-flex gap-2 align-items-center"><label class="visually-hidden">Registros por página</label><select class="form-select form-select-sm" aria-label="Registros por página" data-grid-size>'+sizes.map(value=>'<option value="'+value+'">'+value+'</option>').join('')+'</select><button type="button" class="btn btn-sm btn-outline-secondary" data-grid-page="-1" aria-label="Página anterior"><i class="bi bi-chevron-left"></i></button><button type="button" class="btn btn-sm btn-outline-secondary" data-grid-page="1" aria-label="Página siguiente"><i class="bi bi-chevron-right"></i></button></div></div>';
   body=container.querySelector('[data-grid-body]');footer=container.querySelector('[data-grid-footer]');
  }
  const selector=footer.querySelector('[data-grid-size]'),info=footer.querySelector('[data-grid-info]'),previous=footer.querySelector('[data-grid-page="-1"]'),next=footer.querySelector('[data-grid-page="1"]');
  for(const value of sizes)if(![...selector.options].some(option=>option.value===String(value)))selector.add(new Option(String(value),String(value)));
  const render=()=>{
   const pages=Math.max(1,Math.ceil(rows.length/size));page=Math.max(1,Math.min(Number.isInteger(page)?page:1,pages));container.dataset.gridPage=String(page);container.dataset.gridSize=String(size);
   const html=S.table(columns,rows.slice((page-1)*size,page*size),caption);
   if(renderedTables.get(body)!==html){
    const scroller=body.querySelector('.table-responsive'),left=scroller?.scrollLeft||0,top=scroller?.scrollTop||0,focused=scroller&&document.activeElement===scroller;
    body.innerHTML=html;renderedTables.set(body,html);
    if(preservePage&&scroller){const replacement=body.querySelector('.table-responsive');if(replacement){replacement.scrollLeft=left;replacement.scrollTop=top;if(focused)replacement.focus({preventScroll:true});}}
   }
   info.textContent=rows.length+' registros · Página '+page+' de '+pages;previous.disabled=page===1;next.disabled=page===pages;
   // Keep the native select attached and leave its pending choice alone while open.
   if(document.activeElement!==selector)selector.value=String(size);
  };
  container.onclick=event=>{const button=event.target.closest('button[data-grid-page]');if(button){page+=Number(button.dataset.gridPage);render();}};
  container.onchange=event=>{if(event.target===selector){const value=Number(selector.value);if(!sizes.includes(value))return;size=value;page=1;try{if(storageKey)localStorage.setItem(storageKey,String(size));}catch{}render();}};render();return{update(next){rows=next;render();}};
 }
 let dialog=null,closeHook=null;
 function closeModal(){const cleanup=closeHook,closed=dialog;closeHook=null;if(dialog){dialog.remove();dialog=null;}document.body.classList.remove('modal-active');cleanup?.();if(closed)window.dispatchEvent(new Event('sacop-modal-closed'));}
 function modal({title,body,submit='Guardar',onSubmit,danger=false,readOnly=false,onClose,restoreFocus}){
  closeModal();const previous=document.activeElement;dialog=document.createElement('dialog');dialog.className='sacop-dialog';dialog.setAttribute('open','');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-labelledby','modal-title');
  dialog.innerHTML='<form id="modal-form"><div class="modal-header"><h2 class="modal-title fs-5" id="modal-title">'+e(title)+'</h2><button type="button" class="btn-close" data-modal-close aria-label="Cerrar"></button></div><div class="modal-body"><div id="modal-feedback" class="alert alert-danger" role="alert" hidden></div>'+body+'</div><div class="modal-footer">'+(readOnly?'<button type="button" class="btn btn-primary" data-modal-close>Cerrar</button>':'<button type="button" class="btn btn-outline-secondary" data-modal-close>Cancelar</button><button type="submit" class="btn '+(danger?'btn-danger':'btn-primary')+'" id="modal-submit">'+e(submit)+'</button>')+'</div></form>';document.body.append(dialog);document.body.classList.add('modal-active');closeHook=onClose;
  const node=dialog,close=()=>{if(dialog===node){closeModal();const target=(typeof restoreFocus==='function'?restoreFocus():restoreFocus)||previous;target?.focus?.({preventScroll:true});}};node.querySelectorAll('[data-modal-close]').forEach(button=>button.addEventListener('click',close));node.addEventListener('cancel',event=>{event.preventDefault();close();});
  node.addEventListener('keydown',event=>{if(event.key==='Escape')close();if(event.key==='Tab'){const focusable=[...node.querySelectorAll('input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled]),a[href]')];const first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}});
  node.querySelector('form').addEventListener('submit',async event=>{event.preventDefault();if(readOnly)return;const button=node.querySelector('#modal-submit');if(button.disabled||!event.target.reportValidity())return;button.disabled=true;try{await onSubmit(node);close();}catch(error){const feedback=node.querySelector('#modal-feedback');feedback.hidden=false;feedback.textContent=error.message;}finally{button.disabled=false;}});
  node.querySelector('input,select,textarea,button')?.focus();return node;
 }
 const confirm=(title,message,work)=>modal({title,body:'<p>'+e(message)+'</p>',submit:'Confirmar',danger:true,onSubmit:work});
 const status=value=>'<span class="status-pill '+(value?'status-active':'status-inactive')+'"><span></span>'+(value?'Activo':'Inactivo')+'</span>';
 S.ui={grid,modal,confirm,closeModal,status};
 window.addEventListener('storage',event=>{if(event.key==='sacop-data-updated')window.dispatchEvent(new Event('sacop-data-changed'));});
 // Native controls can focus the window between pointer-down and pointer-up.
 // Reloading then replaces the input before its click/change can complete.
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)window.dispatchEvent(new Event('sacop-data-changed'));});
 S.changed=()=>{try{localStorage.setItem('sacop-data-updated',String(Date.now()));}catch{}window.dispatchEvent(new CustomEvent('sacop-data-changed',{detail:{local:true}}));};
})();
