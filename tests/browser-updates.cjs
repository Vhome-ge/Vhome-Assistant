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

function gallery({small=false,quota=false,tabs}={}) {
  let worker=fs.readFileSync(path.join(__dirname,'../extension/background.js'),'utf8');
  if (small) worker=worker.replace('128 * 1024 * 1024','2');
  let listener,changed,now=Date.now(),reads=0,active=0,peak=0;
  const runtime={id:'extension',onMessage:{addListener:f=>{listener=f;}}};
  const sender={id:runtime.id,tab:{id:1},frameId:0,url:'https://home.ss.ge/listing'};
  const draft={raw:{extractedAt:new Date(now).toISOString()},sourceListingId:'42',sourceUrl:sender.url,source:'ss.ge',images:[]};
  const session={};
  const storage={
    onChanged:{addListener:f=>{changed=f;}},
    local:{get:async()=>({ssListingAssistantDraft:draft})},
    session:{get:async()=>session,set:async v=>{
      if(quota) throw Error('quota');
      Object.assign(session,v);
    },remove:async key=>delete session[key]}
  };
  const ctx={chrome:{runtime,storage,tabs},URL,Blob,AbortController,btoa,atob,Date:class extends Date {static now(){return now;}},
    setTimeout,clearTimeout,
    createImageBitmap:async blob=>{
      if(await blob.text()==='bad') throw Error('decode error');
      return {close(){}};
    },
    fetch:async(url,options)=>{
      assert.equal(options.cache,'no-store');
      assert.equal(options.credentials,'omit');
      const id=++reads;
      peak=Math.max(peak,++active);
      await new Promise(r=>setTimeout(r,5));
      active--;
      const name=new URL(url).pathname.slice(1);
      if(name.startsWith('vrgeorgia/wm/v3/')) return new Response(null,{status:name.endsWith('b.webp')?403:404});
      if(name.startsWith('vrgeorgia/wm/v2/')) assert.equal(options.redirect,'error');
      if(name==='missing') return new Response(null,{status:404});
      return new Response(name==='bad'?'bad':String(id),{headers:{
        'Content-Type':name==='html'?'text/html':'image/jpeg',
        'Cache-Control':['no-store','no-cache','private','max-age=0'].includes(name)?name:'public, max-age=30'
      }});
    }
  };
  const restart=()=>vm.runInNewContext(worker,{...ctx});
  restart();
  const request=msg=>new Promise(resolve=>listener(msg,sender,resolve));
  return {draft,sender,session,restart,request,stats:()=>({reads,peak}),advance:ms=>now+=ms,
    clear:()=>changed({ssListingAssistantDraft:{}},'local'),
    download:url=>request({type:'FETCH_IMAGE_AS_DATA_URL',url}),
    warm:()=>request({type:'VHOME_PREFETCH_DRAFT',id:draft.sourceListingId,stamp:draft.raw.extractedAt})};
}

test('short worker timers are limited to top-level create tabs',async()=>{
  const f=gallery();
  const wait=ms=>f.request({type:'VHOME_FORM_DELAY',ms}).then(r=>r.ok);
  assert.equal(await wait(30),false);
  f.sender.tab.url='https://statements.myhome.ge/ka/statement/create?referrer=myhome#2';
  const start=performance.now();
  assert.equal(await wait(30),true);
  assert.ok(performance.now()-start >= 25);
  for (const ms of [0, -5, 0.5, 1801, '30']) assert.equal(await wait(ms),false);
  f.sender.frameId=1;
  assert.equal(await wait(30),false);
});

test('live tab and click on same property supersede stale sender URL, not a different draft',async()=>{
  const f=gallery();
  f.sender.url='https://vhome.ge/';
  f.sender.tab.url='https://vhome.ge/property/live-100578';
  Object.assign(f.draft,{source:'vhome.ge',sourceUrl:f.sender.tab.url,sourceListingId:'100578'});
  const msg={type:'VHOME_PREFETCH_DRAFT',source:'vhome.ge',pageUrl:f.sender.tab.url,id:'100578',stamp:f.draft.raw.extractedAt};
  assert.equal((await f.request(msg)).ok,true);
  assert.equal((await f.request({...msg,stamp:'other'})).stale,true);
  assert.equal((await f.request({...msg,id:'100579'})).stale,true);
  f.sender.tab.url='https://vhome.ge/property/live-100579';
  assert.equal((await f.request(msg)).wrongPage,true);
});

test('a failed form navigation does not block later destinations or leave a pending job',async()=>{
  let id=1;
  const f=gallery({tabs:{create:async()=>({id:++id}),update:async tabId=>{if(tabId===3) throw Error('closed');}}});
  const result=await f.request({type:'VHOME_OPEN_FORM',site:'all',fillEmpty:true,id:f.draft.sourceListingId,stamp:f.draft.raw.extractedAt});
  assert.deepEqual([...result.opened],['myhome.ge','vhome.ge']);
  assert.deepEqual([...result.failed],['korter.ge']);
  assert.equal(f.session['assistant.form.3'],undefined);
  assert.ok(f.session['assistant.form.4'].autoUntil);
});

test('only a claimed replacement can show VHome confirmation over its own source',async()=>{
  let active=7;
  const focused=[];
  const f=gallery({tabs:{query:async()=>[{id:active}],update:async id=>focused.push(id)}});
  f.sender.url='https://vhome.ge/upload';
  const ref=f.session['assistant.form.1']={site:'vhome.ge',running:true,replaceExisting:true,batch:'b',originTab:8};
  const ask=()=>f.request({type:'VHOME_FILL_STATE',state:'confirmReset',batch:'b'}).then(r=>r.ok);
  assert.equal(await ask(),false);
  active=8;
  ref.replaceExisting=false;
  assert.equal(await ask(),false);
  ref.replaceExisting=true;
  assert.equal(await ask(),true);
  ref.running=false;
  assert.equal(await ask(),false);
  assert.deepEqual(focused,[1]);
});

test('only exact missing VHome v3 images retry the watermarked v2 rendition',async()=>{
  const f=gallery();
  const base='https://media.vhome.ge/vrgeorgia/wm/v3/'+'a'.repeat(39);
  assert.ok((await f.download(base+'a.webp')).dataUrl);
  assert.equal(f.stats().reads,2);
  for(const suffix of ['b.webp','c.webp?token=x','.webp']) {
    const before=f.stats().reads;
    assert.ok(!(await f.download(base+suffix)).dataUrl);
    assert.equal(f.stats().reads,before+1);
  }
});

test('prefetch shares in-flight work across tabs, covers >32 photos, survives worker sleep and clears on replacement',async()=>{
  const f=gallery();
  const urls=f.draft.images=Array.from({length:40},(_,i)=>'https://static.ss.ge/'+i+'.jpg');
  const warming=f.warm();
  const a=f.download(urls[0]);
  f.sender.tab.id++;
  assert.equal((await a).dataUrl,(await f.download(urls[0])).dataUrl);
  assert.equal((await warming).ready,40);
  assert.deepEqual(f.stats(),{reads:40,peak:4});
  f.restart();
  assert.equal((await f.download(urls[0])).dataUrl,(await a).dataUrl);
  assert.equal(f.stats().reads,40);
  f.clear();
  assert.equal(Object.keys(f.session).length,0);
  assert.notEqual((await f.download(urls[0])).dataUrl,(await a).dataUrl);
  f.advance(31000);
  await f.download(urls[0]);
  assert.equal(f.stats().reads,42);
});

test('public photo hosts reuse valid downloads; draft changes during a fetch cannot seed the next cache',async()=>{
  for(const [source,url] of [['vhome.ge','https://media.vhome.ge/vrgeorgia/properties/a.jpg'],
    ['myhome.ge','https://static-api-statements.tnet.ge/uploads/statements/b.webp'],
    ['korter.ge','https://storage.googleapis.com/photos/realty/sample.jpg']]){
    const f=gallery();
    f.draft.source=source;
    f.draft.images=[url,url,'https://unrelated.invalid/other.png'];
    assert.equal((await f.warm()).ready,1);
    assert.ok((await f.download(url)).ok);
    assert.equal(f.stats().reads,1);
    f.clear();
    const pending=f.warm();
    await new Promise(r=>setTimeout(r,1));
    f.clear();
    assert.ok((await pending).stale);
    await f.download(url);
    assert.equal(f.stats().reads,3);
    assert.equal(Object.keys(f.session).length,0);
  }
});

test('byte pressure evicts least recently used photos and a full session does not block fills',async()=>{
  const f=gallery({small:true,quota:true});
  const [a,b,c]=['a','b','c'].map(n=>'https://static.ss.ge/'+n+'.jpg');
  f.draft.images=[a,b];
  assert.equal((await f.warm()).ready,2);
  assert.equal(Object.keys(f.session).length,0);
  const first=await f.download(a);
  await f.download(c);
  assert.equal((await f.download(a)).dataUrl,first.dataUrl);
  assert.equal(f.stats().reads,3);
  await f.download(b);
  assert.equal(f.stats().reads,4);
  f.restart();
  assert.ok((await f.download(a)).ok);
  assert.equal(f.stats().reads,5);
});

test('private, corrupt, missing, signed and incognito images never enter the shared cache',async()=>{
  const f=gallery();
  for(const name of ['bad','missing','no-store','no-cache','private','max-age=0','html','photo?signed=1','incognito']){
    f.sender.tab.incognito=name==='incognito';
    const url='https://static.ss.ge/'+name;
    const before=f.stats().reads;
    await f.download(url);
    await f.download(url);
    assert.equal(f.stats().reads,before+2,name);
  }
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
