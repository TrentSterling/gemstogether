import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const html=readFileSync(process.argv[2]||'index.html','utf8');
const start=html.indexOf('const COOP = Object.freeze(');
const end=html.indexOf('class GlobalCoopRoom extends CoopRoom');
assert(start>=0&&end>start,'pinned co-op source must be present');
let now=1000;
const listeners=new Map(), storage=new Map(), rooms=[];
const nodes=new Map(), node=id=>{
 if(!nodes.has(id))nodes.set(id,{addEventListener(){}});
 return nodes.get(id);
};
const ctx=vm.createContext({
 window:{RTCPeerConnection:true,addEventListener(name,fn){listeners.set(name,fn);}},
 crypto:{subtle:true,getRandomValues:a=>a.fill(1)},performance:{now:()=>now},
 document:{getElementById:node,hidden:false},location:{href:'https://fixture.invalid/index.html',hash:''},
 URL,history:{replaceState(){}},sessionStorage:{getItem:key=>storage.get(key),setItem:(key,val)=>storage.set(key,val),removeItem:key=>storage.delete(key)},
 setInterval:()=>1,readStorage:(_,fallback)=>fallback,
});
const Room=vm.runInContext(html.slice(start,end)+'\nCoopRoom;',ctx);
const app={selected:1,grab:2,down:{},frozen:false,animSpeed:1,prefs:{}};
const n=new Room(app);
n.module={selfId:'fixture-peer',joinRoom(config,id,onError){
 assert.equal(id,'v3-ABCDE');
 assert.equal(config.appId,'gemstogether-coop');
 assert.equal(config.relayRedundancy,3);
 const r={onError,leaveCount:0,callbacks:{},getPeers:()=>({'host':{}}),
  async leave(){this.leaveCount++;},onPeerJoin(cb){this.join=cb;},onPeerLeave(cb){this.depart=cb;},
  makeAction(action){return [async()=>{}, cb=>{this.callbacks[action]=cb;}];}};
 rooms.push(r);return r;
}};
n.restore=()=>{};
assert.equal(await n.join('ABCDE'),true);
const hello=(epoch)=>({v:3,room:'ABCDE',type:'hello',role:'host',owner:'original',epoch});
const full=(epoch,seq)=>({v:3,room:'ABCDE',type:'full_sync',owner:'original',epoch,seq,rev:seq,state:{phase:'idle'}});
const [original]=rooms;
const sync=(r,e,seq)=>{r.callbacks.jewel_ctl(hello(e),'host');r.callbacks.jewel_ctl(full(e,seq),'host');};
sync(original,'first',3);
assert(n.synced&&n.connected&&n.revision===3);
now+=10001;
n.pump();
assert(!n.connected&&!n.synced&&app.selected===-1&&app.grab===-1,'stalled peer falls back cleanly');
assert.equal(n.expectedOwner,'original');
assert.equal(await n.reconnect(),true);
assert.equal(original.leaveCount,1);
assert.equal(rooms.length,2);
sync(rooms[1],'second',8);
assert(n.synced&&n.connected&&n.revision===8);
original.callbacks.jewel_ctl(full('first',99),'host');
original.depart('host');
assert(n.synced&&n.revision===8,'retired packets or disconnect must not affect the replacement room');
if(process.argv.includes('--baseline')){
 original.onError({error:'old tracker error'});
 assert.equal(n.error,'old tracker error','baseline should reproduce stale error');
 console.log('BASELINE REPRO: old room error leaked across otherwise successful reconnect');
}else{
 original.onError({error:'old tracker error'});
 assert.equal(n.error,'','retired signaling error overwrote healthy room');
 rooms[1].onError({error:'active tracker error'});
 assert.equal(n.error,'active tracker error','active room still reports errors');
 console.log('PASS: timeout, same-code reconnect, new checkpoint, stale callbacks ignored, active error reported (offline transport mock)');
}
