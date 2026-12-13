import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const html=readFileSync(process.argv[2],'utf8').replaceAll('\r\n','\n');
const line=(prefix)=>{const m=html.split('\n').filter(l=>l.trimStart().startsWith(prefix));assert.equal(m.length,1,prefix);return m[0].trim();};
const block=(start,end)=>{const i=html.indexOf(start),j=html.indexOf(end,i+start.length);assert.ok(i>=0&&j>i,start);return html.slice(i,j);};
const shared=html.match(/shared:\[(.*?)\],ownerKey/)[1];
const dom=new Map(),document={getElementById:id=>{if(!dom.has(id))dom.set(id,{});return dom.get(id);}};
const $=document.getElementById;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const storage=new Map(),writeStorage=(key,value)=>storage.set(key,JSON.stringify(value));
const factory=new Function('clamp','document','$','writeStorage',`
const COOP={shared:[${shared}]};
class CoopRoom {${line('settings(){const a=this.app,result=')}
${block(' applySettings(s){if(!s',' snapshot(){const a=this.app;return {board')}
${line('sharedControl(id){return [')}
}
class JewelApp {${line('savePreferences(){writeStorage(')}}
class Expedition {${line('calm(){const a=this.a;')}}
class ResonanceFX {${line('get j(){return (this.a.prefs.juice')}}
${html.split('\n').filter(l=>/^(const expedition(Settings|ApplySettings|SharedControl)=|CoopRoom.prototype.(settings|applySettings|sharedControl)=)/.test(l)).join('\n')}
return {CoopRoom,JewelApp,Expedition,ResonanceFX};`);
const {CoopRoom,JewelApp,Expedition,ResonanceFX}=factory(clamp,document,$,writeStorage);
function player(juice,idleMotion,mirror){
 const app=Object.assign(new JewelApp(),{prefs:{juice,idleMotion,key:62},audio:{start:async()=>{}},animSpeed:1,applyPreferences(){},toast(s){this.lastToast=s;}});
 const room=Object.assign(new CoopRoom(),{app,mirror});
 const exp=Object.assign(new Expedition(),{a:app,authority:!mirror,start(){throw Error('Guest restarted board');},summary(){return {id:'same-run'};},restore(s){this.received=s;}});
 app.expedition=exp; return {app,room,exp,fx:Object.assign(new ResonanceFX(),{a:app})};
}
const host=player(130,false,false),guest=player(100,false,true);
guest.exp.calm();assert.equal(guest.app.prefs.juice,80);assert.equal(guest.app.prefs.idleMotion,true);
for(let i=0;i<4;i++) guest.room.applySettings({...host.room.settings(),juice:130,idleMotion:false,speed:1.2,frozen:true});
guest.app.prefs.volume=34;guest.app.savePreferences();
const saved=JSON.parse(storage.get('gemstogether-settings-v1'));
assert.equal(guest.fx.j,.8);assert.equal(host.fx.j,1.3);assert.equal(saved.juice,80);assert.equal(saved.flash,'low');assert.equal(saved.motion,false);
assert.equal(guest.app.animSpeed,1.2);assert.equal(guest.app.frozen,true);assert.equal(guest.exp.received.id,'same-run');
if(process.argv[3]==='stock'){
 assert.equal(saved.idleMotion,false);
 console.log('Signed baseline: Juice remains local (0.8 vs 1.3); Idle Motion overwritten and persisted.');
}else{
 assert.equal(saved.idleMotion,true);assert.equal(guest.room.sharedControl('idle-motion'),false);
 assert.equal('idleMotion' in host.room.settings(),false);
 assert.match(html,/const \{motion: _remoteMotion, \.\.\.living\}=s\.living;Object\.assign\(a\.living,living\)/);
 console.log('Candidate: local Juice and Idle Motion survive four legacy settings messages and preference saving; shared timing and Expedition state still apply.');
}
