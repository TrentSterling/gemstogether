
import {launch,until} from '../tools/cdp.mjs';
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import crypto from 'node:crypto';
const asset=process.argv[2]??".",html=fs.readFileSync(path.join(asset,'index.html'));
const sha=crypto.createHash('sha256').update(html).digest('hex'),root=path.resolve(asset);
const server=http.createServer((q,s)=>{
 const u=new URL(q.url,'http://127.0.0.1');
 const f=u.pathname==='/'?'index.html':u.pathname.slice(1);
 if(!['index.html','tront-about-shell.js','tront-about-discovery.js','tront-about-shell.css','tront-about-discovery.css','og-image.png'].includes(f)){s.writeHead(404).end();return;}
 const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'};
 s.writeHead(200,{'Content-Type':types[path.extname(f)],'Content-Security-Policy':"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-src 'none'"});
 s.end(fs.readFileSync(path.join(root,f)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let p;
try{
 p=await launch({mobile:true,width:1200,height:750,maxLifetimeMs:90000});
 await p.goto('http://127.0.0.1:'+server.address().port+'/?webgl=1#solo=1');
 await until(()=>p.eval('window.__jewel?.ready&&__jewel.state().phase==="idle"'),{timeout:45000});
 const got=await p.eval(`(()=>{
 const a=__jewel.app; a.expedition.start('zen',{seed:17});__jewel.advance(2);
 let connected=true,buttons=Array.from({length:17},()=>({pressed:false,value:0}));
 const pad={id:'Xbox standard QA',index:0,mapping:'standard',axes:[0,0,0,0],buttons,connected:true};
 Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>connected?[pad]:[]});
 const poll=()=>a.pollPad(),measure=()=>({selected:a.selected,moves:__jewel.state().moves,panel:a.panelOpen,cell:a.keyboardCell});
 poll();buttons[0].pressed=true;poll();connected=false;poll();connected=true;poll();
 const held=measure();buttons[0].pressed=false;poll();const release=measure();
 a.selected=-1;buttons[0].pressed=true;poll();buttons[0].pressed=false;poll();const fresh=measure();
 a.selected=-1;buttons[9].pressed=true;poll();buttons[9].pressed=false;poll();const start=measure();
 buttons[1].pressed=true;poll();buttons[1].pressed=false;poll();const back=measure();
 buttons[9].pressed=true;poll();buttons[9].pressed=false;poll();
 const reopened=measure();connected=false;poll();buttons[1].pressed=true;connected=true;poll();const menuHeldBack=measure();
 buttons[1].pressed=false;poll();const menuRelease=measure();buttons[1].pressed=true;poll();buttons[1].pressed=false;poll();const menuFreshBack=measure();
 a.openPanel("settings");a.ui.focus="close";let activates=0;const realActivate=a.ui.activate.bind(a.ui);a.ui.activate=id=>{activates++;if(id==="close")realActivate(id);};
 poll();connected=false;poll();buttons[0].pressed=true;connected=true;poll();const menuHeldSelect={...measure(),activates};
 buttons[0].pressed=false;poll();buttons[0].pressed=true;poll();buttons[0].pressed=false;poll();const menuFreshSelect={...measure(),activates};a.ui.activate=realActivate;
 return {held,release,fresh,start,back,reopened,menuHeldBack,menuRelease,menuFreshBack,menuHeldSelect,menuFreshSelect,backend:__jewel.diagnostics().backend};
 })()`);
 const ok=got.held.selected<0&&got.release.selected<0&&got.release.moves===0&&got.fresh.selected>=0&&got.start.panel===true&&got.back.panel===false&&got.reopened.panel&&got.menuHeldBack.panel&&got.menuRelease.panel&&!got.menuFreshBack.panel&&got.menuHeldSelect.panel&&got.menuHeldSelect.activates===0&&!got.menuFreshSelect.panel&&got.menuFreshSelect.activates===1&&got.backend==='WebGL 2';
 console.log(JSON.stringify({ok,sha,got}));process.exitCode=ok?0:1;
}finally{try{await p?.kill();}finally{server.closeAllConnections();server.close();}}

