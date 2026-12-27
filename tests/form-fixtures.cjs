// Vhome-Assistant | Copyright (C) 2026 Virtual Home (Vhome.ge)
// SPDX-License-Identifier: GPL-3.0-only
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');


const key = 'ssListingAssistantDraft';
const draft = { source: 'vhome.ge', currency: 'GEL', priceGel: 141155, priceUsd: 54500 };
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');

async function inject(page, version, hooks = false) {
  const release = path.resolve(__dirname, '../extension');
  for (const name of require(path.join(release, 'manifest.json')).content_scripts[0].js) {
    if (hooks && ['content/korter-photos.js', 'content/korter-vhome.js'].includes(name)) {
      const content = fs.readFileSync(path.join(release, name), 'utf8')
        .replace('  async function fillKorterPrice(', '  window.testKorterPrice = fillKorterPrice;\n  async function fillKorterPrice(')
        .replace('  async function setImages(listing, filled, skipped, options', '  window.testKorterPhotos = setImages;\n  async function setImages(listing, filled, skipped, options');
      await page.addScriptTag({ content });
    } else await page.addScriptTag({ path: path.join(release, name) });
  }
}

async function contextOf(browser) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', route => route.abort());
  await context.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: { readText: async () => '', writeText: async () => {} } }));
  return context;
}

async function checkMyHome(browser, version, data, initialAmount, acceptsUsd = true, layout = {}) {
  const context = await contextOf(browser);
  try {
    const page = await context.newPage();
    const url = 'https://statements.myhome.ge/ka/statement/create';
    const priceMarkup = layout.slider
      ? '<div data-test-id="add-statement-price-inputs"><div><label for="total_price">სრული ფასი ' +
        '<span id="symbol"></span><input id="total_price" data-test-id="add-statement-total-price" placeholder="სრული ფასი" inputmode="decimal"></label>' +
        '<label for="square_price">კვ. ფასი <input id="square_price" placeholder="კვ. ფასი"></label>' +
        '<div data-test-id="add-statement-currency-toggle"><div class="track">' +
        '<div class="absolute" id="pill"></div><div class="choice" id="gel">₾</div><div class="choice" id="usd">$</div>' +
        '</div></div></div></div>'
      : '<div><label for="price">სრული ფასი</label><span id="symbol">₾</span><input id="price"></div><div><input placeholder="კვ. ფასი"></div>' +
        '<div><button id="gel">₾</button><button id="usd">$</button></div>';
    await page.route(url, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
      '<!doctype html><meta charset="utf-8"><style>.picked{background:rgb(30,176,109);color:white}' +
      '.track{position:relative;display:inline-flex;width:80px;height:32px}.choice{position:relative;width:40px;cursor:pointer;text-align:center}' +
      '.text-white{color:white}#pill{position:absolute;width:40px;height:32px;border-radius:30px;background:#1eb06d;left:0;transition:left .2s ease-in-out}' +
      '</style><main><section><h2>უძრავი ქონების ტიპი *</h2><button>ბინა</button></section>' +
      '<section><h2>გარიგების ტიპი *</h2><button>იყიდება</button></section>' +
      '<section>' + priceMarkup + '</section><textarea></textarea></main>' }));
    await page.goto(url);
    await page.evaluate(({ key, data, initialAmount, acceptsUsd, layout }) => {
      Object.defineProperty(window.chrome,'storage',{value:{local:{get:async()=>({[key]:data})}}});
      const price = document.querySelector('#total_price, #price');
      const symbol = document.querySelector('#symbol');
      const usd = document.querySelector('#usd');
      const gel = document.querySelector('#gel');
      price.value = initialAmount;
      if (layout.replaceFloor) {
        const floor = document.createElement('input');
        floor.placeholder = 'სართული';
        document.querySelector('main').append(floor);
        floor.addEventListener('change', () => setTimeout(() => {
          const next = floor.cloneNode();
          next.value = layout.replaceFloor === 'changed' ? '14' : '';
          floor.replaceWith(next);
        }, 65), {once:true});
      }
      if (layout.lateEdit) price.addEventListener('change', () => {
        if (price.value === String(data.priceUsd)) setTimeout(() => { price.value = '77000'; }, 220);
      });
      window.switchValues = [];
      const { selected, hidesPrefix, lockedPrefix, slider, misplaced } = layout;
      const pill = document.querySelector('#pill');
      const activeClass = slider ? 'text-white' : 'picked';
      if (hidesPrefix) {
        symbol.textContent = lockedPrefix || '';
        price.addEventListener('input', () => {
          symbol.textContent = lockedPrefix || (price.value ? (usd.classList.contains(activeClass) ? '$' : '₾') : '');
        });
      }
      if (selected === 'USD' || selected === 'both') usd.classList.add(activeClass);
      if (selected === 'GEL' || selected === 'both') gel.classList.add(activeClass);
      if (pill && selected === 'USD' && !misplaced) {
        pill.style.transition = 'none';
        pill.style.left = '40px';
        pill.getBoundingClientRect();
        pill.style.transition = '';
      }
      usd.onclick = () => {
        window.switchValues.push(price.value);
        if (!acceptsUsd) return;
        usd.classList.add(activeClass);
        gel.classList.remove(activeClass);
        if (pill) pill.style.left = '40px';
        if (!hidesPrefix) symbol.textContent = '$';
        if (price.value) price.value = String(Math.round(Number(price.value) / 2.59));
      };
    }, { key, data, initialAmount, acceptsUsd, layout });
    await inject(page, version);
    await page.locator('#mhla-fill').click();
    await page.waitForFunction(() => document.querySelector('#mhla-status').textContent.startsWith('დასრულდა.'), null, { timeout: 10000 });
    return await page.evaluate(() => ({
      amount: document.querySelector('#total_price, #price').value,
      unitPrice: document.querySelector('input[placeholder="კვ. ფასი"]').value,
      currency: document.querySelector('#symbol').textContent,
      switchValues: window.switchValues,
      floor: document.querySelector('input[placeholder="სართული"]')?.value,
      log: document.querySelector('#mhla-status').textContent
    }));
  } finally { await context.close(); }
}

async function checkKorter(browser, { drop = true, existing = false, version = '0.6.74',
  count = 7, delay = 0, batchLimit = Infinity, reject = 0, changeGallery = false } = {}) {
  const photos = Array.from({length:count}, (_,i)=>'https://media.vhome.ge/vrgeorgia/properties/fixture-'+i+'.png');
  const context = await contextOf(browser);
  try {
    const page = await context.newPage();
    const url = 'https://korter.ge/property/create';
    await page.route(url, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
      '<!doctype html><meta charset="utf-8"><input id="area"><input id="decoy" type="file" multiple accept="video/*">' +
      '<div data-numeric-input-wrapper="true"><input id="price" value="141155"><button id="gel" data-selected="true">GEL</button><button id="usd" data-selected="false">USD</button></div>' +
      '<section><h2>ფოტო და ვიდეო</h2><input id="photos" type="file" multiple accept="image/*" hidden><div id="gallery">' +
      (drop ? '<div id="tile"><p>დაამატეთ ან ჩააგდეთ სურათი აქ</p></div>' : '') + '</div></section>' }));
    const imageResponse = { contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: pixel };
    for (const url of photos) await page.route(url, route => route.fulfill(imageResponse));
    await page.route('https://new-cdn.korter.ge/photo/**', route => route.fulfill(imageResponse));
    await page.goto(url);
    await page.evaluate(({draft,photos})=>{
      const saved={...draft, sourceListingId:'100588', images:photos};
      Object.defineProperty(window.chrome,'storage',{value:{local:{get:async()=>({ssListingAssistantDraft:saved})}}});
      window.savedKorter=saved;
    },{draft,photos});
    await inject(page, version, true);
    const result = await page.evaluate(async ({ draft, photos, drop, existing, delay, batchLimit, reject, changeGallery }) => {
      const price = document.querySelector('#price');
      const usd = document.querySelector('#usd');
      let beforeSwitch;
      usd.onclick = () => {
        beforeSwitch = price.value;
        usd.dataset.selected = 'true';
        document.querySelector('#gel').dataset.selected = 'false';
        if (price.value) price.value = String(Math.round(Number(price.value) / 2.59));
      };
      const gallery = document.querySelector('#gallery');
      let retries=0, deletes=0;
      function addPreview(file) {
        const card = document.createElement('div');
        const fail = typeof reject==='string' ? parseInt(file.name,10)<=5 : parseInt(file.name,10) === reject;
        card.dataset.isUploadError = String(fail);
        if (fail && typeof reject==='string') {
          const icons=['icons','rotate'].includes(reject);
          const remove=document.createElement(icons?'div':'button'),retry=document.createElement(icons?'div':'button');
          if (icons) {
            const shape=reject==='rotate'?'M10.293 1.707 11.707.293 15.414 4':'M2 12 A10 10 0 1 1 12 22 L12 20';
            retry.innerHTML='<svg width="24" height="24"><path d="'+shape+'"/></svg>';
            remove.innerHTML='<svg width="24" height="24"><path d="M13 3h-2v2H5v2h14V5h-6zM5.921 8H18.08l-.985 13H6.906zm2.158 2 .681 9h6.48l.681-9z"/></svg>';
          } else {
            remove.textContent='Delete';
            retry.textContent=reject==='unknown'?'Rotate':'Retry upload';
          }
          remove.onclick=()=>deletes++;
          retry.onclick=()=>{
            retries++;
            if(reject==='recover'||reject==='icons') setTimeout(()=>card.dataset.isUploadError='false',100);
          };
          const bar=document.createElement('div');
          if (icons) bar.append(retry,remove);
          else bar.append(remove,retry);
          card.append(bar);
        }
        const image = document.createElement('img');
        image.src = 'https://new-cdn.korter.ge/photo/' + file.name;
        if (changeGallery === 'collage' && file.name === '01.png') {
          image.src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';
          gallery.append('როგორც ჩანს, თქვენი ზოგიერთი ფოტო კოლაჟია.');
        }
        card.append(image);
        gallery.append(card);
      }
      if (existing) addPreview({ name: 'existing.png' });
      let drops = 0, changes = 0, decoyChanges = 0;
      document.querySelector('#decoy').onchange = () => { decoyChanges++; };
      const sent = [];
      if (!drop) document.querySelector('#photos').accept='image/jpeg,.jpeg,.jpg,image/png,.png';
      document.addEventListener('change', e => {
        if (e.target.id !== 'photos') return;
        changes++;
        const files = Array.from(e.target.files);
        sent.push(...files.map(f=>f.name));
        if (!drop) {
          e.target.replaceWith(e.target.cloneNode());
          setTimeout(()=>{
            files.slice(0,batchLimit).forEach(addPreview);
            if(changeGallery===true) addPreview({name:'unexpected.png'});
            if(changeGallery==='swap') setTimeout(()=>{gallery.querySelector('img').src='https://new-cdn.korter.ge/photo/replacement.png';},450);
            if(changeGallery==='id') setTimeout(()=>{document.querySelector('#externalId').value='another';},450);
            if(changeGallery==='draft') window.savedKorter.sourceListingId='next';
          }, changes===1 ? delay : 50);
        }
      });
      document.querySelector('#tile')?.addEventListener('drop', e => {
        e.preventDefault();
        drops++;
        const files = Array.from(e.dataTransfer.files);
        sent.push(...files.map(f=>f.name));
        setTimeout(() => files.forEach(addPreview), 750);
      });
      const filled = [], skipped = [];
      const amount = await window.testKorterPrice(draft, skipped);
      if(changeGallery!=='missingId'){
        const id=document.createElement('input');
        id.id='externalId';
        id.value='100588';
        document.body.append(id);
      }
      await window.testKorterPhotos({ ...draft, sourceListingId:'100588', images: photos }, filled, skipped, {max:30});
      return { amount, price: price.value, beforeSwitch, drops, changes, decoyChanges, filled, skipped, sent, retries, deletes, previews: gallery.querySelectorAll('img').length };
    }, { draft, photos, drop, existing, delay, batchLimit, reject, changeGallery });
    assert.deepEqual(result.amount, { currency: 'USD', amount: 54500 });
    assert.equal(result.price, '54500');
    assert.equal(result.beforeSwitch, '');
    assert.equal(result.decoyChanges, 0);
    assert.equal(result.deletes,0);
    assert.equal(result.retries,['recover','persistent','icons'].includes(reject)?5:0);
    assert.equal(drop ? result.changes : result.drops, 0);
    if (existing) {
      assert.equal(result.sent.length,0);
      assert.equal(result.previews,1);
      assert.match(result.skipped.join(), /ფორმაში უკვე არის ფოტოები/u);
    } else if (changeGallery==='collage') {
      assert.equal(result.filled.length,0);
      assert.match(result.skipped.join(),/8\/9/);
      assert.deepEqual(result.sent,photos.map((_,i)=>String(i+1).padStart(2,'0')+'.png'));
    } else if (changeGallery==='missingId') {
      assert.equal(result.changes,0);
      assert.match(result.skipped.join(),/შეიცვალა/);
    } else if ((reject && !['recover','icons'].includes(reject)) || changeGallery) {
      assert.equal(result.changes,1);
      assert.equal(result.filled.length,0);
      assert.match(result.skipped.join(),reject ? /უარყო/ : changeGallery===true ? /ზედმეტი/ : /შეიცვალა/);
    } else {
      assert(result.filled.includes('ფოტოები ('+count+')'), JSON.stringify(result));
      assert.equal(result.previews,count);
      assert.deepEqual(result.sent,photos.map((_,i)=>String(i+1).padStart(2,'0')+'.png'));
    }
  } finally { await context.close(); }
}

module.exports = { checkMyHome, checkKorter };
