const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{JSDOM,VirtualConsole}=require('jsdom');
const root=path.join(__dirname,'..','public');
async function wait(check){const limit=Date.now()+5000;while(!check()){if(Date.now()>limit)assert.fail('La interfaz no terminó');await new Promise(r=>setTimeout(r,10));}}
async function page(t,file,handler,search='',sessionContext=require('./auth-fixture.cjs').session()){
 const errors=[],requests=[],console=new VirtualConsole();console.on('jsdomError',error=>errors.push(error.message));
 const filename=file==='usuarios.html'?path.join(__dirname,'..','src','views',file):path.join(root,file);
 const dom=new JSDOM(fs.readFileSync(filename,'utf8'),{url:'http://localhost:3000/'+file+search,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console});t.after(()=>dom.window.close());
 const w=dom.window;w.TextDecoder=TextDecoder;
 w.addEventListener('error',event=>errors.push(event.error?.message||event.message));
 w.fetch=async(input,options={})=>{const url=new URL(input,w.location.href),body=options.body?JSON.parse(options.body):undefined;requests.push({path:url.pathname,method:options.method||'GET',body,headers:options.headers||{}});if(url.pathname==='/api/auth/session')return Response.json({data:sessionContext});const result=await handler(url,options.method||'GET',body);return result instanceof Response?result:Response.json({data:result});};
 for(const script of w.document.querySelectorAll('script[src]'))w.eval(fs.readFileSync(path.join(root,script.getAttribute('src')),'utf8'));
 await w.SACOP.ready;return{window:w,document:w.document,errors,requests};
}
module.exports={page,wait};
