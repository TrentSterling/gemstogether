'use strict';
// Ephemeral fixture process only. Never bind a routable address or reuse these credentials.
const Turn=require('node-turn');
process.once('message',({port,username,credential})=>{
 const turn=new Turn({listeningIps:['127.0.0.1'],relayIps:['127.0.0.1'],listeningPort:port,
  authMech:'long-term',credentials:{[username]:credential},realm:'gems-qa.invalid',debugLevel:'OFF'});
 turn.start();
 process.once('disconnect',()=>{turn.stop();process.exit(0);});
 setTimeout(()=>process.send('ready'),100);
});
