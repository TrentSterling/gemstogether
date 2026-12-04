import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,extname,sep} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {createSocket} from 'node:dgram';
import {pathToFileURL} from 'node:url';
import {launch,until,sleep} from '../tools/cdp.mjs';

if(!process.argv[2]||!process.argv[3])throw Error('Usage: node tests/private-real-rtc.mjs <game-root> <local-deps-directory> [receipt-label]');
const repo=resolve(process.argv[2]), deps=resolve(process.argv[3]), candidate=process.argv[4]||'candidate';
if(!/^[a-zA-Z0-9_-]+$/.test(candidate))throw Error('Invalid receipt label');
const index=readFileSync(join(repo,'index.html'));
const apkAssets=process.argv[5]?resolve(process.argv[5]):null;
const apkIndex=apkAssets?readFileSync(join(apkAssets,'index.html')):null;
const badAuth=process.env.GEMS_QA_TURN==='bad-auth';
const useTurn=badAuth||process.env.GEMS_QA_TURN==='1';
if(useTurn&&!apkAssets)throw Error('TURN test requires extracted signed APK assets');
let turn, turnConfig;
if(useTurn){
 // Test-only loopback service: ephemeral credentials and no LAN/public listener.
 const port=await new Promise((resolve,reject)=>{
  const sock=createSocket('udp4');
  sock.on('error',reject);sock.bind(0,'127.0.0.1',()=>{const p=sock.address().port;sock.close(()=>resolve(p));});
 });
 const username='qa'+randomBytes(6).toString('hex'),credential=randomBytes(24).toString('hex');
 turnConfig=[{urls:'turn:127.0.0.1:'+port+'?transport=udp',username,
  credential:badAuth?randomBytes(24).toString('hex'):credential}];
 turn=fork(fileURLToPath(new URL('./turn-fixture/server.cjs',import.meta.url)),[],{stdio:['ignore','inherit','inherit','ipc']});
 turn.send({port,username,credential});
}
const checks=[],events=[],ann=[],browsers=[];const sha=x=>createHash('sha256').update(x).digest('hex');
const trysteroSHA256=sha(readFileSync(join(deps,'trystero-0.21.0.tgz')));
const wsSHA256=sha(readFileSync(join(deps,'ws.tgz')));
assert.equal(trysteroSHA256,'7dec4b37f82abd1616150671d2a3aee6b20394059c23516cf5bf0a00fa7db7dd');
assert.equal(wsSHA256,'424be604c8e7926fc29a1f067bf2dac256af3bcea62fe30395018bbaf8a9be2a');
const {WebSocketServer}=await import(pathToFileURL(join(deps,'ws','wrapper.mjs')).href);
const wsServer=new WebSocketServer({noServer:true});
const srv=createServer((req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1'), p=u.pathname;
 const inApk=apkAssets&&p.startsWith('/apk/'), inLib=p.startsWith('/trystero/');
 const source=inLib?join(deps,'package','src'):inApk?apkAssets:repo;
 const name=p==='/'||p==='/apk/'?'index.html':decodeURIComponent(p.slice(inLib?10:inApk?5:1));
 const file=resolve(source,name);
 if(!file.startsWith(source+sep)){res.writeHead(403).end();return;}
 const c=extname(file),mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg'}[c]||'application/octet-stream';
 try{
  const data=readFileSync(file);
  res.writeHead(200,{'Content-Type':mime,'Content-Security-Policy':"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://127.0.0.1:*"});
  res.end(data);
 }catch{res.writeHead(404).end();}
});
srv.on('upgrade',(req,socket,head)=>{if(req.url!=='/relay'||!req.headers.origin?.startsWith('http://127.0.0.1:')){socket.destroy();return;}wsServer.handleUpgrade(req,socket,head,ws=>wsServer.emit('connection',ws));});
let allowedHash=null;
wsServer.on('connection',ws=>ws.on('message',data=>{
 const m=JSON.parse(data);assert.equal(m.action,'announce');
 if(!allowedHash)allowedHash=m.info_hash;
 assert.equal(m.info_hash,allowedHash,'fixture must use only one local private topic');
 ws.id=m.peer_id; ws.hash=m.info_hash;
 const local=(f,n)=>{if(f.readyState===1)f.send(JSON.stringify({action:'announce',info_hash:m.info_hash,peer_id:m.peer_id,...n}));};
 if(m.answer){
  const partner=[...wsServer.clients].find(s=>s!==ws&&s.id===m.to_peer_id&&s.hash===m.info_hash);
  if(partner){ann.push('answer');local(partner,{offer_id:m.offer_id,answer:m.answer});}
 }else if(m.offers?.length){
  const partners=[...wsServer.clients].filter(s=>s!==ws&&s.id!==m.peer_id&&s.hash===m.info_hash);
  ann.push('announce');
  partners.slice(0,m.offers.length).forEach((partner,i)=>{ann.push('offer');local(partner,m.offers[i]);});
 }
}));
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const port=srv.address().port, origin='http://127.0.0.1:'+port;
const ok=(name,value)=>{checks.push([name,!!value]); console.log((value?'PASS ':'FAIL ')+name);assert(value,name);};
const wait=(fn,label,timeout=26000)=>until(fn,{label,timeout,every:180});
const state=p=>p.eval('(()=>{const n=__jewel.app.coop; return {code:n.code,status:n.status,connected:n.connected,synced:n.synced,peer:n.peer,peerReady:n.peerReady,hash:__jewel.net().hash,moves:__jewel.state().moves,phase:__jewel.state().phase,generation:n.generation,log:n.log.slice(-18)}})()');
const record=async (name,A,B)=>events.push({name,atUtc:new Date().toISOString(),A:await state(A),B:await state(B),offers:ann.filter(e=>e==='offer').length});
const init=async (mobile,restartFrom)=>{
 const p=restartFrom?await restartFrom.restart():await launch({width:mobile?520:960,height:mobile?860:720,mobile,maxLifetimeMs:220000}); browsers.push(p);
 const expected=JSON.stringify(turnConfig??[]);
 await p.call('Page.addScriptToEvaluateOnNewDocument',{source:`
 const expected=${expected}; if(expected.length)localStorage.setItem('gemstogether-turn-v3',JSON.stringify(expected));
 window.__pcs=[];const Orig=window.RTCPeerConnection;
 window.RTCPeerConnection=class extends Orig{constructor(c){
   const exact=JSON.stringify(c.iceServers??[])===JSON.stringify(expected);
   if(!exact||(expected.length&&c.iceTransportPolicy!=='relay'))throw Error("local fixture ICE only");
   super(c);window.__pcs.push(this)
 }};`});
 await p.call('Network.enable');await p.goto(origin+(mobile&&apkAssets?'/apk/':'/')+'?webgl=1#solo=1');
 await wait(()=>p.eval('window.__jewel?.ready&&__jewel.state().phase==="idle"'),'game boot',50000);
 await p.eval('(async()=>{const m=await import("/trystero/torrent.js");const n=__jewel.app.coop;const localTurn='+JSON.stringify(useTurn)+';const ws="ws://127.0.0.1:'+port+'/relay";window.__fixtureJoins=[];n.module={selfId:m.selfId,joinRoom:(config,id,err)=>{if(config.appId!=="gemstogether-coop"||!/^v3-[A-Z2-9]{5}$/.test(id))throw Error("private only: "+id);__fixtureJoins.push(id);return m.joinRoom({...config,relayUrls:[ws],...(localTurn?{}:{rtcConfig:{iceServers:[]}})},id,err)}}})()');return p;
};
const remoteStats=p=>p.eval('(async()=>{let fallback=null;for(const pc of __pcs.filter(x=>x.connectionState==="connected").reverse()){const s=[...(await pc.getStats()).values()];const selected=s.find(x=>x.type==="transport"&&x.selectedCandidatePairId)?.selectedCandidatePairId;const pair=s.find(x=>x.id===selected&&x.type==="candidate-pair"&&x.state==="succeeded")??s.find(x=>x.type==="candidate-pair"&&x.nominated&&x.state==="succeeded");const stats={ice:s.filter(x=>["candidate-pair","local-candidate","remote-candidate","transport"].includes(x.type)).map(x=>[x.type,x.state??null,x.nominated??null,x.candidateType??null,!!x.selectedCandidatePairId]),pair:pair&&{sent:pair.bytesSent,received:pair.bytesReceived,local:s.find(x=>x.id===pair.localCandidateId)?.candidateType,remote:s.find(x=>x.id===pair.remoteCandidateId)?.candidateType},channels:s.filter(x=>x.type==="data-channel"&&x.state==="open").map(x=>({sent:x.messagesSent,received:x.messagesReceived}))};if(pair&&stats.channels.some(x=>x.sent&&x.received))return stats;fallback??=stats;}return fallback})()');
const onRelay=s=>s?.pair?.local==='relay'&&s?.pair?.remote==='relay'&&s.channels.some(x=>x.sent&&x.received);
const net=(p,offline)=>p.call('Network.emulateNetworkConditions',{offline,latency:0,downloadThroughput:-1,uploadThroughput:-1});
const ready=async(A,B)=>{const a=await state(A),b=await state(B);return a.connected&&a.peerReady&&b.connected&&b.synced&&a.hash===b.hash&&a.phase==='idle'&&b.phase==='idle';};
try {
 const A=await init(false),B=await init(true);
 const code=await A.eval('(async()=>{await __jewel.app.coop.host();return __jewel.app.coop.code})()');
 await B.eval('__jewel.app.coop.join('+JSON.stringify(code)+')');
 if(badAuth){
   await wait(()=>B.eval('__pcs.length>0'),'browser attempts to create a native RTC transport');
   await sleep(6500);
   await record('wrong local TURN credentials',A,B);
   ok('bad TURN credentials do not fall back to direct transport',
     !(await state(A)).connected&&!(await state(B)).connected&&!await remoteStats(A)&&!await remoteStats(B));
 }else{
 await wait(()=>ready(A,B),'initial authoritative sync');
 await record('online initial',A,B);
 const initial=await remoteStats(B);events.push({initial,initialHost:useTurn?await remoteStats(A):null});
 ok('real native RTC candidate pair + open bidirectional data channel',initial?.pair?.local===(useTurn?'relay':'host')&&initial?.pair?.remote===(useTurn?'relay':'host')&&initial.channels.some(x=>x.sent&&x.received));
 if(useTurn)ok('both peers used the selected TURN relay initially',onRelay(initial)&&onRelay(await remoteStats(A)));
 const first=await state(B);
 await B.eval('window.__retiredPCs=__pcs.filter(x=>x.connectionState==="connected");__retiredPCs.forEach(x=>x.close())');
 await net(B,true);
 await wait(()=>B.eval('!navigator.onLine&&!__jewel.app.coop.connected'),'guest loses connection after actual RTC close');
 await record('offline status',A,B);
 const offline=await state(B);
 ok('offline retains same private code and status',offline.code===code&&offline.status==='Offline / solo available');
 await A.eval('__jewel.app.closePanel();__jewel.challenge("zen",{seed:21903})');
 await wait(async()=>{const a=await state(A);return a.phase==='idle'&&a.hash!==first.hash;},'host changes board offline');
 const changed=await state(A);
 ok('guest has not seen new authoritative board while offline',(await state(B)).hash!==changed.hash);
 await net(B,false);
 await wait(()=>ready(A,B),'same-code authoritative rejoin',75000);
 await record('reconnected',A,B);
 const recovered=await state(B), fresh=await remoteStats(B);events.push({fresh});
 ok('same private code, new connection generation, and exact host checkpoint',recovered.generation>first.generation&&recovered.code===code&&recovered.hash===changed.hash);
 ok('new genuine RTC channel, old connection remains closed',fresh?.channels.some(x=>x.sent&&x.received)&&await B.eval('__retiredPCs.length>0&&__retiredPCs.every(c=>c.connectionState==="closed")&&__pcs.some(c=>c.connectionState==="connected"&&!__retiredPCs.includes(c))'));
 if(useTurn){await wait(async()=>onRelay(await remoteStats(B))&&onRelay(await remoteStats(A)),'settled warm TURN stats',7500);events.push({warmGuest:await remoteStats(B),warmHost:await remoteStats(A)});ok('warm recovery nominated a new relay/relay pair',true);}
 const before=recovered.hash;
 await B.eval('__jewel.app.closePanel();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
 for(const [x,y] of await B.eval('__jewel.state().legalMoves[0].map(i=>__jewel.project(i))')){
  await B.call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await sleep(70);await B.call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await sleep(150);
 }
 await wait(async()=>await ready(A,B)&&(await state(B)).hash!==before,'post-rejoin guest shared swap');
 await record('guest shared swap',A,B);
 ok('new guest move applies on both boards',(await state(A)).moves===(await state(B)).moves&&(await state(B)).moves>recovered.moves);
 ok('one local room only and zero runtime errors',await A.eval('__fixtureJoins.length===1&&__jewel.diagnostics().errors.length===0')&&await B.eval('__fixtureJoins.length===2&&__jewel.diagnostics().errors.length===0'));
 if(apkAssets){
   const savedHost=await state(A);
   await B.eval("localStorage.setItem('qa-owned-cold-sentinel','retained')");
   await B.kill();
   await wait(async()=>{const host=await state(A);return !host.connected&&host.peer===null&&host.status==='Partner disconnected';},'host sees the old browser leave',22000);
   const C=await init(true,B);
   ok('new process reused guest storage without autojoining',C.proc.pid!==B.proc.pid&&C.dir===B.dir&&await C.eval("localStorage.getItem('qa-owned-cold-sentinel')==='retained'&&__fixtureJoins.length===0&&!__jewel.app.coop.connected"));
   await C.eval('__jewel.app.coop.join('+JSON.stringify(code)+')');
   await wait(()=>ready(A,C),'explicit private code reconnect after cold restart',40000);
   await record('cold private rejoin',A,C);
   const cold=await state(C);
   if(useTurn){await wait(async()=>onRelay(await remoteStats(C))&&onRelay(await remoteStats(A)),'settled cold TURN stats',7500);const guestRelay=await remoteStats(C),hostRelay=await remoteStats(A);events.push({guestRelay,hostRelay});ok('cold rejoin nominated relay/relay on both peers',onRelay(guestRelay)&&onRelay(hostRelay));}
   ok('APK bytes rejoin same host board after cold restart',cold.code===code&&cold.hash===savedHost.hash&&cold.moves===savedHost.moves&&await C.eval('__fixtureJoins.length===1&&__jewel.diagnostics().errors.length===0'));
   await C.eval('__jewel.app.closePanel();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
   for(const [x,y] of await C.eval('__jewel.state().legalMoves[0].map(i=>__jewel.project(i))')){
    await C.call('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await sleep(70);await C.call('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await sleep(150);
   }
   await wait(async()=>await ready(A,C)&&(await state(C)).hash!==cold.hash,'new cold guest move');
   await record('cold guest shared swap',A,C);
   ok('fresh touch move agrees on both boards after restart',(await state(A)).moves===(await state(C)).moves&&(await state(C)).moves>cold.moves);
 }
 }
} catch(error) {events.push({error:String(error)});const s=await Promise.allSettled(browsers.map(p=>state(p)));events.push({failedStates:s});throw error}
finally {
 const cleanup=await Promise.allSettled(browsers.map(p=>p.kill()));for(const s of wsServer.clients)s.terminate();wsServer.close();srv.close();if(turn&&turn.exitCode===null&&turn.signalCode===null){const stopped=once(turn,'exit');turn.kill();await stopped;}
 writeFileSync(join(deps,candidate+'.json'),JSON.stringify({checks,events,ann,transport:badAuth?"local-turn-bad-auth":useTurn?"local-turn-only":"local-host-only",topic:allowedHash,indexSHA256:sha(index),apkIndexSHA256:apkIndex?sha(apkIndex):null,trysteroSHA256,wsSHA256,chrome:browsers.map(p=>p.receipt),cleanup},null,2));
 if(cleanup.some(x=>x.status!=='fulfilled')){console.error('Browser cleanup not fully verified');process.exitCode=1}
}
