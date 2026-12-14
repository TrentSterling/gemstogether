
// Run from the repository with node tests/result-pad-handoff-browser.mjs [asset-dir] [stock].
import {launch,until} from '../tools/cdp.mjs';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir=process.argv[2]??'.', stock=process.argv[3]==='stock';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'};
const files=new Set(['index.html','tront-about-shell.js','tront-about-discovery.js','tront-about-shell.css','tront-about-discovery.css','og-image.png']);
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://127.0.0.1').pathname;
 const file=pathname==='/'?'index.html':pathname.slice(1);
 if(!files.has(file))return res.writeHead(404).end();
 res.writeHead(200,{'Content-Type':types[path.extname(file)],'Content-Security-Policy':"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-src 'none'"});
 res.end(fs.readFileSync(path.join(dir,file)));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let page;
try{
 page=await launch({mobile:true,width:1200,height:750,maxLifetimeMs:90000});
 await page.goto('http://127.0.0.1:'+server.address().port+'/?webgl=1#solo=1');
 await until(()=>page.eval('window.__jewel?.ready&&__jewel.state().phase==="idle"'),{timeout:45000});
 const got=await page.eval('('+function(){
 const a=__jewel.app, pad=index=>({id:'DualSense Wireless Controller',index,connected:true,mapping:'standard',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))});
 const first=pad(0),second=pad(1);
 Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[first,second]});
 const draw=()=>__jewel.advance(0), poll=()=>{a.pollPad();draw();};
 const state=()=>({over:!!a.gameOver,finished:a.expedition.run.finished,id:a.expedition.run.id,puzzle:a.expedition.run.puzzle,focus:a.ui.focus,selected:a.selected,moves:__jewel.state().moves});
 a.expedition.start('puzzle',{puzzle:0});__jewel.advance(2);a.lastInputDevice='pad';
 __jewel.swap(1,2);__jewel.advance(4);a.ui.toastUntil=0;a.ui.mouse.inside=false;poll();
 const before=state();
 second.buttons[0].pressed=true; // Edge occurs on the inactive controller.
 poll();
 const inactive=state();first.connected=false;poll();
 const switched=state();poll();const held=state();
 second.buttons[0].pressed=false;poll();const released=state();
 second.buttons[0].pressed=true;poll();const fresh=state();
 second.buttons[0].pressed=false;poll();const newBoard=state();
 return {before,inactive,switched,held,released,fresh,newBoard,backend:__jewel.diagnostics().backend};
 }.toString()+')()');
 console.log(JSON.stringify(got));
 assert.equal(got.backend,'WebGL 2');
 assert.equal(got.before.finished,true);assert.equal(got.before.focus,'exp-next-puzzle');assert.deepEqual(got.before,got.inactive);
 if(stock){assert.equal(got.switched.puzzle,1);assert.notEqual(got.switched.id,got.before.id);}
 else{
  for(const phase of ['switched','held','released'])assert.deepEqual(got[phase],got.before,phase);
  assert.equal(got.fresh.puzzle,1);assert.notEqual(got.fresh.id,got.before.id);
  assert.equal(got.newBoard.id,got.fresh.id);assert.equal(got.newBoard.selected,-1);assert.equal(got.newBoard.moves,0);
 }
}finally{try{await page?.kill();}finally{server.closeAllConnections();server.close();}}
