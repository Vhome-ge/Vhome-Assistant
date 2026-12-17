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

function fixture({ enabled = true, state = 'available', tabs = 0, fail = false } = {}) {
  const storage = { autoUpdate: enabled };
  const calls = [], listeners = {};
  const event = name => ({ addListener: fn => { listeners[name] = fn; } });
  const chrome = {
    runtime: {
      id: 'a'.repeat(32),
      getManifest: () => manifest, getURL: name => 'chrome-extension://test/' + name,
      onStartup: event('startup'), onInstalled: event('installed'), onMessage: event('message'),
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
      return Array(tabs);
    }, onRemoved:event('close') },
    storage: {local:{get:async()=>storage, set:async o=>Object.assign(storage,o)}},
    alarms: {onAlarm:event('alarm'),get:async()=>undefined,
      create:async (name,a)=>{if(name.endsWith('.retry')) storage.retry=a.delayInMinutes; else storage.period=a.periodInMinutes;},
      clear:async name=>{if(name.endsWith('.retry')) storage.retry=null; else storage.period=null;}},
    action: {setBadgeText:async x=>{storage.badge=x.text;},setTitle:async()=>{}}
  };
  vm.runInNewContext(code,{chrome});
  return {listeners,calls,storage,close:async()=>{tabs=0;await listeners.close();},popup:{url:chrome.runtime.getURL('popup.html'),id:chrome.runtime.id}};
}

test('applies only when listing pages are closed',async()=>{
  const f=fixture({tabs:2});await f.listeners.startup();
  assert.equal(f.storage.period,360);
  assert.equal(f.storage.updateStatus.state,'pending');
  assert.deepEqual(f.calls,['check']);
  await f.close();
  assert.deepEqual(f.calls,['check','check','apply','reload']);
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
