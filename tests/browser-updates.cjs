// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const manifest = require('../extension/manifest.json');
const code = fs.readFileSync(path.join(__dirname, '../extension/updates.js'), 'utf8');

test('the panel receives the bundled Vhome logo from the extension worker', async()=>{
  const icon = fs.readFileSync(path.join(__dirname,'../extension/vhome.png'));
  const worker = fs.readFileSync(path.join(__dirname,'../extension/background.js'),'utf8');
  let listener, reads = 0;
  const runtime = {id:'a'.repeat(32), getURL:s=>'chrome-extension://local/'+s, onMessage:{addListener:f=>{listener=f;}}};
  vm.runInNewContext(worker, {chrome:{runtime}, btoa, fetch:async url=>{
    assert.equal(url, 'chrome-extension://local/vhome.png');
    reads++;
    return {ok:true,arrayBuffer:async()=>icon.buffer.slice(icon.byteOffset,icon.byteOffset+icon.length)};
  }});
  const request = {type:'VHOME_BRAND_ICON'};
  assert.equal(listener(request,{id:'other'},()=>assert.fail()),false);
  for(let i=0;i<2;i++){
    const reply=await new Promise(resolve=>listener(request,{id:runtime.id},resolve));
    assert.equal(reply,'data:image/png;base64,'+icon.toString('base64'));
  }
  assert.equal(reads,1);
});

test('photo cache requires a matching decode, respects expiry, draft changes and private responses', async()=>{
  const worker=fs.readFileSync(path.join(__dirname,'../extension/background.js'),'utf8');
  let listener,changed,reads=0,now=100,policy='';
  const runtime={id:'extension',onMessage:{addListener:f=>{listener=f;}}};
  const sender={id:runtime.id,tab:{id:1}};
  vm.runInNewContext(worker,{
    chrome:{runtime,storage:{onChanged:{addListener:f=>{changed=f;}}}},
    crypto,AbortController,btoa,Date:{now:()=>now},setTimeout:()=>1,clearTimeout(){},
    fetch:async()=>({
      ok:true,headers:{get:name=>name==='content-type'?'image/webp':policy},
      arrayBuffer:async()=>Uint8Array.of(++reads).buffer
    })
  });
  const url='https://media.vhome.ge/vrgeorgia/wm/v2/'+'a'.repeat(40)+'.webp';
  const download=(src=url)=>new Promise(resolve=>listener({type:'FETCH_IMAGE_AS_DATA_URL',url:src},sender,resolve));
  const confirm=token=>listener({type:'VHOME_PHOTO_DECODED',url,token},sender,()=>{});
  const first=await download();
  const second=await download();
  assert.notEqual(first.dataUrl,second.dataUrl);
  confirm(first.token);
  const current=await download();
  assert.notEqual(current.dataUrl,second.dataUrl);
  confirm(current.token);
  sender.tab.id=2;
  assert.equal((await download()).dataUrl,current.dataUrl);
  sender.tab.incognito=true;
  assert.notEqual((await download()).dataUrl,current.dataUrl);
  sender.tab.incognito=false;
  now+=300001;
  const expired=await download();
  assert.notEqual(expired.dataUrl,current.dataUrl);
  confirm(expired.token);
  changed({ssListingAssistantDraft:{}},'local');
  assert.notEqual((await download()).dataUrl,expired.dataUrl);
  for(policy of ['private','no-store','no-cache']) assert.equal((await download()).token,undefined);
  policy='';
  assert.equal((await download(url+'?signed=1')).token,undefined);
});

function fixture({ enabled = true, state = 'available', tabs = 0, fail = false } = {}) {
  const storage = { autoUpdate: enabled };
  const calls = [], listeners = {}, attached = [];
  const event = name => ({ addListener: fn => { listeners[name] = fn; } });
  const chrome = {
    runtime: {
      id: 'a'.repeat(32),
      getManifest: () => manifest, getURL: name => 'chrome-extension://test/' + name,
      onStartup: event('startup'), onInstalled: event('installed'), onMessage: event('message'), onConnect: event('job'),
      sendNativeMessage: async (host, message) => {
        assert.equal(host, 'ge.assistant.updates.' + 'a'.repeat(32));
        assert.equal(message.installed, manifest.version);
        calls.push(message.action);
        if (fail) throw Error('missing host');
        if (message.action === 'apply') assert.equal(message.version, '0.7.1');
        return { state: message.action === 'check' ? state : 'reload', version: '0.7.1' };
      },
      reload: () => calls.push('reload')
    },
    tabs: { query: async q => {
      assert.ok(q.url.includes('https://korter.ge/*'));
      return Array.from({length:tabs},(_,id)=>({id,discarded:id===2}));
    } },
    scripting:{executeScript:async ({target,files})=>{
      assert.deepEqual(files,manifest.content_scripts[0].js);
      attached.push(target.tabId);
      if(target.tabId===1) throw Error('tab closed');
    }},
    storage: {local:{get:async()=>storage, set:async o=>Object.assign(storage,o)}},
    alarms: {onAlarm:event('alarm'),get:async()=>undefined,
      create:async (name,a)=>{if(name.endsWith('.retry')) storage.retry=a.delayInMinutes; else storage.period=a.periodInMinutes;},
      clear:async name=>{if(name.endsWith('.retry')) storage.retry=null; else storage.period=null;}},
    action: {setBadgeText:async x=>{storage.badge=x.text;},setTitle:async()=>{}}
  };
  vm.runInNewContext(code,{chrome,setInterval,clearInterval});
  function job(){
    let finish,ready;
    listeners.job({name:'assistant.job',sender:{id:chrome.runtime.id,tab:{id:1}},
      onDisconnect:{addListener:fn=>{finish=fn;}},postMessage:m=>{ready=m;}});
    assert.equal(ready,'ready');
    return finish;
  }
  return {listeners,calls,storage,attached,job,chrome,popup:{url:chrome.runtime.getURL('popup.html'),id:chrome.runtime.id}};
}

test('idle open pages do not block updates and reattach without page reloads',async()=>{
  const f=fixture({tabs:4});await f.listeners.startup();
  assert.equal(f.storage.period,360);
  assert.deepEqual(f.calls,['check','apply','reload']);
  await f.listeners.installed();
  assert.deepEqual(f.attached,[0,1,3]);
});
test('waits only for active commands then immediately resumes',async()=>{
  const f=fixture({tabs:4}), done=f.job(), second=f.job();
  await f.listeners.startup();
  assert.equal(f.storage.updateStatus.state,'pending');
  assert.equal(f.storage.retry,1);
  await done();
  assert.deepEqual(f.calls,['check']);
  await second();
  assert.deepEqual(f.calls,['check','check','apply','reload']);
  assert.equal(f.storage.retry,null);
});
test('a command started during download delays reload without a second install',async()=>{
  const f=fixture({tabs:1}), runtime=f.chrome.runtime, native=runtime.sendNativeMessage;
  let done;
  runtime.sendNativeMessage=async(host,message)=>{
    if(message.action==='apply') done=f.job();
    return native(host,message);
  };
  await f.listeners.startup();
  assert.deepEqual(f.calls,['check','apply']);
  assert.equal(f.storage.updateStatus.state,'pending');
  runtime.sendNativeMessage=async()=>({state:'reload',version:'0.7.1'});
  await done();
  assert.deepEqual(f.calls,['check','apply','reload']);
});
test('disabling automatic updates while busy cancels pending work',async()=>{
  const f=fixture({tabs:1}), done=f.job();
  await f.listeners.startup();
  await new Promise(resolve=>f.listeners.message({type:'assistant.auto',enabled:false},f.popup,resolve));
  await done();
  assert.deepEqual(f.calls,['check']);
  assert.equal(f.storage.retry,null);
});
test('disabled means no automatic checks, manual check still works',async()=>{
  const f=fixture({enabled:false});await f.listeners.startup();
  assert.deepEqual(f.calls,[]);
  await new Promise(resolve=>f.listeners.message({type:'assistant.update'},f.popup,resolve));
  assert.deepEqual(f.calls,['check','apply','reload']);
});
test('deduplicates simultaneous alarms',async()=>{
  const f=fixture();
  await Promise.all([1,2].map(()=>f.listeners.alarm({name:'assistant.updates'})));
  assert.deepEqual(f.calls,['check','apply','reload']);
});
test('does not install from a website message',async()=>{
  const f=fixture();
  assert.equal(f.listeners.message({type:'assistant.update'},{url:'https://vhome.ge/',id:f.popup.id},()=>{}),undefined);
  assert.deepEqual(f.calls,[]);
});
test('missing helper requires setup, no retry loop',async()=>{
  const f=fixture({fail:true});await f.listeners.startup();
  assert.equal(f.storage.updateStatus.state,'setup');
  assert.deepEqual(f.calls,['check']);
});
test('network errors schedule a retry that respects opt-out',async()=>{
  const f=fixture({state:'error'});
  await f.listeners.startup();
  assert.equal(f.storage.retry,30);
  await f.listeners.alarm({name:'assistant.updates.retry'});
  assert.deepEqual(f.calls,['check','check']);
  await new Promise(resolve=>f.listeners.message({type:'assistant.auto',enabled:false},f.popup,resolve));
  assert.equal(f.storage.retry,null);
  await f.listeners.alarm({name:'assistant.updates.retry'});
  assert.deepEqual(f.calls,['check','check']);
});
test('another browser already installed the version',async()=>{
  const f=fixture({state:'reload'});await f.listeners.startup();
  assert.deepEqual(f.calls,['check','reload']);
});
test('current and unsuccessful releases cannot trigger a reload',async()=>{
  for(const state of ['current','error']){
    const f=fixture({state});await f.listeners.startup();
    assert.deepEqual(f.calls,['check']);
    assert.equal(f.storage.updateStatus.state,state);
  }
});
