import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,extname,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {launch,until,sleep} from '../tools/cdp.mjs';

if(!process.argv[2]||!process.argv[3])throw Error('Usage: node tests/daily-peer.mjs <game-root> <local-deps-directory> [receipt-label]');
const repo=resolve(process.argv[2]), deps=resolve(process.argv[3]), candidate=process.argv[4]||'candidate';
if(!/^[a-zA-Z0-9_-]+$/.test(candidate))throw Error('Invalid receipt label');
const index=readFileSync(join(repo,'index.html'));
const checks=[],events=[],ann=[],browsers=[];const sha=x=>createHash('sha256').update(x).digest('hex');
const trysteroSHA256=sha(readFileSync(join(deps,'trystero-0.21.0.tgz')));
const wsSHA256=sha(readFileSync(join(deps,'ws.tgz')));
assert.equal(trysteroSHA256,'7dec4b37f82abd1616150671d2a3aee6b20394059c23516cf5bf0a00fa7db7dd');
assert.equal(wsSHA256,'424be604c8e7926fc29a1f067bf2dac256af3bcea62fe30395018bbaf8a9be2a');
const {WebSocketServer}=await import(pathToFileURL(join(deps,'ws','wrapper.mjs')).href);
const wsServer=new WebSocketServer({noServer:true});
const srv=createServer((req,res)=>{
 const u=new URL(req.url,'http://127.0.0.1'), p=u.pathname;
 const source=p.startsWith('/trystero/')?join(deps,'package','src'):resolve(repo);
 const file=resolve(source,p==='/'?'index.html':decodeURIComponent(p.slice(p.startsWith('/trystero/')?10:1)));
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
const init=async mobile=>{
 const p=await launch({width:mobile?520:960,height:mobile?860:720,mobile,maxLifetimeMs:165000}); browsers.push(p);
 await p.call('Page.addScriptToEvaluateOnNewDocument',{source:'window.__pcs=[];const Orig=window.RTCPeerConnection;window.RTCPeerConnection=class extends Orig{constructor(c){if(c.iceServers?.length)throw Error("non-local ICE forbidden");super(c);window.__pcs.push(this)}};'});
 await p.call('Network.enable');await p.goto(origin+'/?webgl=1#solo=1');
 await wait(()=>p.eval('window.__jewel?.ready&&__jewel.state().phase==="idle"'),'game boot',50000);
 await p.eval('(async()=>{const m=await import("/trystero/torrent.js");const n=__jewel.app.coop;const ws="ws://127.0.0.1:'+port+'/relay";window.__fixtureJoins=[];n.module={selfId:m.selfId,joinRoom:(config,id,err)=>{if(config.appId!=="gemstogether-coop"||!/^v3-[A-Z2-9]{5}$/.test(id))throw Error("private only: "+id);__fixtureJoins.push(id);return m.joinRoom({...config,relayUrls:[ws],rtcConfig:{iceServers:[]}},id,err)}}})()');return p;
};
const remoteStats=p=>p.eval('(async()=>{const pc=__pcs.find(x=>x.connectionState==="connected");if(!pc)return null;const s=[...(await pc.getStats()).values()];const pair=s.find(x=>x.type==="candidate-pair"&&x.nominated&&x.state==="succeeded");return {pair:pair&&{sent:pair.bytesSent,received:pair.bytesReceived,local:s.find(x=>x.id===pair.localCandidateId)?.candidateType,remote:s.find(x=>x.id===pair.remoteCandidateId)?.candidateType},channels:s.filter(x=>x.type==="data-channel"&&x.state==="open").map(x=>({sent:x.messagesSent,received:x.messagesReceived}))}})()');
const net=(p,offline)=>p.call('Network.emulateNetworkConditions',{offline,latency:0,downloadThroughput:-1,uploadThroughput:-1});
const ready=async(A,B)=>{const a=await state(A),b=await state(B);return a.connected&&a.peerReady&&b.connected&&b.synced&&a.hash===b.hash&&a.phase==='idle'&&b.phase==='idle';};
try {
 const A=await init(false),B=await init(true);
 const code=await A.eval('(async()=>{await __jewel.app.coop.host();return __jewel.app.coop.code})()');
 await B.eval('__jewel.app.coop.join('+JSON.stringify(code)+')');
 await wait(()=>ready(A,B),'initial authoritative sync');
 await record('online initial',A,B);
 const initial=await remoteStats(B);events.push({initial});
 ok('real native RTC candidate pair + open bidirectional data channel',initial?.pair?.local==='host'&&initial?.pair?.remote==='host'&&initial.channels.some(x=>x.sent&&x.received));
 const day=await B.eval('new Date().toISOString().slice(0,10)');
 await B.eval('__jewel.app.expedition.profile.daily={day:'+JSON.stringify(day)+',score:2345};__jewel.app.expedition.shareDaily();true');
 const rows=p=>p.eval('Array.from(__jewel.app.expedition.dailyFriends.entries())');
 await wait(async()=> (await rows(A)).some(([,entry])=>entry.score===2345),'daily sent on real local RTC');
 const initialRows=await rows(A);
 await B.eval('(async()=>{await __jewel.app.coop.leave();return __jewel.app.expedition.profile.daily})()');
 await wait(()=>A.eval('Object.keys(__jewel.app.coop.room.getPeers()).length===0'),'other player left actual RTC');
 const afterRows=await rows(A), localDaily=await B.eval('__jewel.app.expedition.profile.daily');
 events.push({initialRows,afterRows,localDaily,peerCount:0,chart:'score data behind rendered Daily Board'});
 console.log(JSON.stringify({initialRows,afterRows,localDaily}));
 ok('departed player has no Daily Board row',afterRows.length===0);
 ok('the departing player keeps their personal daily score',localDaily.day===day&&localDaily.score===2345);
} catch(error) {events.push({error:String(error)});const s=await Promise.allSettled(browsers.map(p=>state(p)));events.push({failedStates:s});throw error}
finally {
 const cleanup=await Promise.allSettled(browsers.map(p=>p.kill()));for(const s of wsServer.clients)s.terminate();wsServer.close();srv.close();
 writeFileSync(join(deps,candidate+'.json'),JSON.stringify({checks,events,ann,topic:allowedHash,indexSHA256:sha(index),trysteroSHA256,wsSHA256,chrome:browsers.map(p=>p.receipt),cleanup},null,2));
 if(cleanup.some(x=>x.status!=='fulfilled')){console.error('Browser cleanup not fully verified');process.exitCode=1}
}
