import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch,until} from '../tools/cdp.mjs';

const target = pathToFileURL(resolve(process.argv[2] || 'index.html')).href;
const browser = await launch({width:1024,height:720,maxLifetimeMs:95000});
const network = online => browser.call('Network.emulateNetworkConditions',{
 offline:!online, latency:0, downloadThroughput:-1, uploadThroughput:-1
});
try {
 await browser.call('Network.enable');
 await browser.call('Network.setBlockedURLs',{urls:['http://*','https://*','ws://*','wss://*']});
 await browser.goto(target+'?webgl=1#solo=1');
 await until(()=>browser.eval('!!window.__jewel?.ready && __jewel.state().phase==="idle"'),{timeout:55000,label:'real game boot'});
 const joined=await browser.eval('(async()=>{const n=__jewel.app.coop; window.__fixture={joins:[],leaves:0};n.module={selfId:"chrome-fixture",joinRoom(config,id){__fixture.joins.push([config.appId,id]);return{makeAction(){return[async()=>{},()=>{}]},getPeers(){return{}},onPeerJoin(){},onPeerLeave(){},async leave(){__fixture.leaves++}}}};return n.join("ABCDE")})()');
 assert.equal(joined,true);
 await network(false);
 await until(()=>browser.eval('navigator.onLine===false'),{timeout:10000,label:'Chrome offline'});
 const offline=await browser.eval('(()=>{const n=__jewel.app.coop;return [n.status,n.detail,n.code,n.connected]})()');
 if (process.argv.includes('--baseline')) {
  assert.deepEqual(offline,['Host disconnected','Solo play is available. Reconnection restores the host board.','ABCDE',false]);
  console.log('BASELINE: browser goes offline but board reports only Host disconnected');
 } else {
  assert.equal(offline[0],'Offline / solo available');
  assert.equal(offline[1],'The room will reconnect when the network returns.');
  assert.deepEqual(offline.slice(2),['ABCDE',false]);
  assert.equal(await browser.eval('(()=>{const n=__jewel.app.coop;n.disconnectPeer();return n.status})()'),'Offline / solo available');
 }
 await network(true);
 await until(()=>browser.eval('navigator.onLine && __fixture.joins.length===2 && !__jewel.app.coop.loading'),{timeout:10000,label:'private reconnect'});
 assert.deepEqual(await browser.eval('__fixture.joins'),[['gemstogether-coop','v3-ABCDE'],['gemstogether-coop','v3-ABCDE']]);
 assert.equal(await browser.eval('__fixture.leaves'),1);
 assert.equal(await browser.eval('__jewel.app.coop.status'),'Looking for host...');
 assert.equal(await browser.eval('__jewel.diagnostics().errors.length'),0);
 console.log('PASS: actual Chrome offline/online events; private code preserved, old room left once, same protocol discovery restarted (mock transport, no public room).');
} finally {
 await browser.kill();
}
