// Browser test of the app (Chromium, through Playwright): loads the real page with a stand-in for
// the Android bridge (window.Android) and checks the main behaviours: data loaded from the backup
// file, background writes, unsaved changes kept over an older file, a file that is not Konso data
// never overwritten, the car wheel, the Back button (window.onBack), the wheel fields, the charts,
// the receipt scan result in the chosen units, the first-launch wheels. Fails on any page error.
// Used by the "Tests" workflow. Usage, from the repository root:
//   npm install --no-save playwright && npx playwright install chromium   (once)
//   node tools/smoke-test.js
const { chromium } = require('playwright');
const http = require('http'),
  fs = require('fs'),
  path = require('path');
const ROOT = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const ok = (c, m) => {
  if (!c) {
    console.log('FAIL', m);
    process.exitCode = 1;
  } else console.log('ok  ', m);
};
(async () => {
  const srv = http.createServer((q, r) => {
    const f = path.join(ROOT, q.url.split('?')[0].replace(/^\/$/, '/index.html'));
    fs.readFile(f, (e, d) => {
      if (e) {
        r.writeHead(404);
        r.end();
        return;
      }
      r.writeHead(200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' });
      r.end(d);
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch();
  const errors = [];
  async function open(init, arg) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, locale: 'fr-FR' });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(e.message));
    // sw.js (offline cache) only exists on the published web version: its 404 here is expected
    page.on('console', m => {
      if (m.type() === 'error' && !/fetching the script/.test(m.text())) errors.push('console: ' + m.text());
    });
    await page.addInitScript(init, arg);
    await page.goto(url);
    await page.waitForTimeout(500);
    return page;
  }
  const data = {
    app: 'konso',
    version: 2,
    cur: 'c1',
    cars: [
      { id: 'c1', name: 'Alpha', fuel: 'Gazole' },
      { id: 'c2', name: 'Beta', fuel: 'SP98' },
    ],
    fuel: [
      { id: 1, car: 'c1', d: '2026-10-01', k: 600, l: 40, e: 70 },
      { id: 2, car: 'c1', d: '2026-11-01', k: 620, l: 41, e: 72, c: 'Gazole' },
    ],
    buys: [{ id: 3, car: 'c1', d: '2026-10-10', e: 50, c: 'Filtres' }],
    stations: [
      {
        id: 69001,
        adr: 'RUE X',
        ville: 'Lyon',
        cp: '69001',
        h: {
          gazole: [
            ['2026-11-01T08:00', 1.7],
            ['2026-11-20T08:00', 1.75],
          ],
        },
      },
    ],
  };
  // --- Android app with a backup folder: the file is read at startup, writes are asynchronous
  const page = await open(d => {
    localStorage.setItem('konso-lang', 'fr');
    window.__file = JSON.stringify(d);
    window.__writes = 0;
    window.Android = {
      folderName: () => 'Konso',
      fileName: () => 'konso.json',
      pickFolder() {},
      readFile: () => window.__file,
      writeFileAsync(t) {
        setTimeout(() => {
          window.__file = t;
          window.__writes++;
          window.onFileWritten('ok');
        }, 50);
      },
      setOnline() {},
      setBars() {},
      insets: () => '0,0',
      locationOn: () => true,
    };
  }, data);
  ok(await page.evaluate(() => S.cars.length === 2 && S.fuel.length === 2), 'loaded from file');
  ok(await page.evaluate(() => $('carShown').textContent === 'Alpha'), 'car name shown');
  // car wheel of the top bar
  await page.click('#carBtn');
  ok(await page.isVisible('#picker'), 'car wheel opens');
  await page.evaluate(() => {
    $('pk-list').scrollTop = 56;
  });
  await page.waitForTimeout(300);
  await page.click('#pk-ok');
  ok(await page.evaluate(() => S.cur === 'c2' && $('carShown').textContent === 'Beta'), 'car chosen with the wheel');
  await page.waitForTimeout(500);
  ok(
    await page.evaluate(
      () => window.__writes >= 1 && JSON.parse(window.__file).cur === 'c2' && !localStorage.getItem('konso-unsaved'),
    ),
    'async write done, unsaved cleared',
  );
  ok(await page.evaluate(() => !/\n {2}/.test(window.__file)), 'compact json');
  // Back button
  await page.evaluate(() => showTab('stats'));
  ok(await page.evaluate(() => onBack() === true && tabShown() === 'fuel'), 'back: stats -> fuel');
  ok(await page.evaluate(() => onBack() === false), 'back on fuel leaves the app');
  await page.click('#fc');
  ok(await page.evaluate(() => onBack() === true && $('picker').classList.contains('hide')), 'back closes the wheel');
  await page.evaluate(() => {
    showTab('garage');
    openCarForm('c1');
  });
  ok(
    await page.evaluate(() => onBack() === true && $('carForm').classList.contains('hide')),
    'back closes the car form',
  );
  await page.evaluate(() => {
    showTab('fuel');
    showFuelPart('buys');
  });
  ok(
    await page.evaluate(() => onBack() === true && !$('fill').classList.contains('hide')),
    'back: purchases -> fill-ups',
  );
  await page.evaluate(() =>
    dialog('t', '<p>x</p>', [{ t: 'a', tonal: true, fn: () => (window.__tonal = 1) }, { t: 'b' }]),
  );
  ok(
    await page.evaluate(() => onBack() === true && window.__tonal === 1 && $('dlg').classList.contains('hide')),
    'back presses the tonal button',
  );
  // wheel fields
  await page.evaluate(() => showFuelPart('buys'));
  await page.click('#bc');
  await page.click('#pk-ok');
  await page.evaluate(() => showFuelPart('fill'));
  ok(await page.evaluate(() => $('bc').value && $('bc').textContent.length > 2), 'category field');
  await page.evaluate(() => setFuelPending(true));
  ok(
    await page.evaluate(() => $('fc').value === '' && $('fc').textContent === tx('fuel_choose')),
    'fuel field empty text',
  );
  await page.click('#fc');
  await page.click('#pk-ok');
  ok(await page.evaluate(() => FUELV.includes($('fc').value) && !fuelPending), 'fuel chosen clears pending');
  // add a fill-up -> unsaved flag set then cleared
  await page.fill('#fk', '500');
  await page.fill('#fl', '30');
  await page.fill('#fe', '55');
  await page.click('#addF');
  ok(await page.evaluate(() => localStorage.getItem('konso-unsaved') === '1'), 'unsaved flag set after a change');
  await page.waitForTimeout(600);
  ok(
    await page.evaluate(() => !localStorage.getItem('konso-unsaved') && JSON.parse(window.__file).fuel.length === 3),
    'file written, flag cleared',
  );
  // charts render
  await page.evaluate(() => {
    chooseCar('c1');
    showTab('stats');
  });
  ok(
    await page.evaluate(
      () => !!document.querySelector('#c1 svg .line.s1') && !!document.querySelector('#c2 svg rect.s1'),
    ),
    'stats charts drawn',
  );
  ok(
    await page.evaluate(() => !!document.querySelector('#sf .stat small') && !!document.querySelector('#cats .catrow')),
    'stats figures and categories',
  );
  const box = await page.$('#c1 svg');
  const bb = await box.boundingBox();
  await page.mouse.move(bb.x + bb.width * 0.9, bb.y + bb.height / 2);
  ok(
    await page.evaluate(
      () => $('c1').querySelector('.tip').style.display === 'block' && !$('c1v').classList.contains('hide'),
    ),
    'chart bubble follows the pointer',
  );
  await page.mouse.move(5, 5);
  // stations chart
  await page.evaluate(() => showTab('stations'));
  ok(await page.evaluate(() => !!document.querySelector('#c3 svg path.line')), 'station chart drawn');
  // OCR result in miles/gallons + GBP
  await page.evaluate(() => {
    setUnit('us', true);
    setMoney('GBP', true);
    showTab('fuel');
    window.getWorker = async () => ({
      setParameters: async () => {},
      recognize: async () => ({ data: { text: 'ESSO\nGAZOLE\nVOLUME 40,00 L\nPRIX 1,789\nTOTAL 71,56' } }),
    });
    window.prepImage = async () => new Blob(['x']);
  });
  await page.setInputFiles('#sc1', { name: 'r.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await page.waitForFunction(() => /Esso/.test($('scanres').textContent));
  const txt = await page.evaluate(() => $('scanres').textContent);
  ok(
    /gal/.test(txt) && /£/.test(txt) && !/€/.test(txt),
    'scan result in gallons and pounds: ' + txt.split('\n')[0].slice(0, 90),
  );
  ok(await page.evaluate(() => typeof Tesseract === 'undefined'), 'OCR engine not loaded at startup');
  await page.context().close();

  // --- startup with unsaved local changes: keeps the local copy and rewrites the file
  const p2 = await open(d => {
    if (!sessionStorage.getItem('x')) {
      sessionStorage.setItem('x', 1);
      localStorage.setItem('konso-lang', 'fr');
      const local = JSON.parse(JSON.stringify(d));
      local.fuel.push({ id: 9, car: 'c1', d: '2026-11-25', k: 300, l: 20, e: 35 });
      localStorage.setItem('konso-data', JSON.stringify(local));
      localStorage.setItem('konso-unsaved', '1');
    }
    window.__file = JSON.stringify(d);
    window.Android = {
      folderName: () => 'Konso',
      fileName: () => 'konso.json',
      pickFolder() {},
      readFile: () => window.__file,
      writeFile(t) {
        window.__file = t;
        return 'ok';
      },
      setOnline() {},
      setBars() {},
      insets: () => '0,0',
    };
  }, data);
  ok(
    await p2.evaluate(
      () =>
        S.fuel.length === 3 && JSON.parse(window.__file).fuel.length === 3 && !localStorage.getItem('konso-unsaved'),
    ),
    'unsaved local copy wins and is written (sync bridge)',
  );
  await p2.context().close();

  // --- folder file that is not Konso data is never overwritten
  const p3 = await open(d => {
    localStorage.setItem('konso-lang', 'fr');
    localStorage.setItem('konso-data', JSON.stringify(d));
    window.__file = '{"hello":1}';
    window.__w = 0;
    window.Android = {
      folderName: () => 'Konso',
      fileName: () => 'konso.json',
      pickFolder() {},
      readFile: () => window.__file,
      writeFile(t) {
        window.__w++;
        return 'ok';
      },
      setOnline() {},
      setBars() {},
      insets: () => '0,0',
    };
  }, data);
  ok(await p3.evaluate(() => window.__w === 0 && S.fuel.length === 2), 'non-Konso file kept, local data kept');
  await p3.context().close();

  // --- first launch in a plain browser (web version), onboarding with Back
  const p4 = await open(() => {});
  ok(await p4.isVisible('#lang'), 'language screen at first launch');
  await p4.click('#lang-next');
  ok(await p4.evaluate(() => $('pkSub').textContent.length > 0 && $('pk-cancel').textContent.length > 0), 'units step');
  await p4.click('#pk-ok');
  await p4.click('#pk-ok');
  ok(await p4.evaluate(() => $('pkTitle').dataset.i18n === 'theme_pick'), 'theme step');
  await p4.click('#pk-cancel');
  ok(await p4.evaluate(() => $('pkTitle').dataset.i18n === 'money_pick'), 'back to currency');
  await p4.click('#pk-ok');
  await p4.click('#pk-ok');
  await p4.waitForTimeout(300);
  ok(
    await p4.evaluate(() => $('picker').classList.contains('hide') && !!localStorage.getItem('konso-theme')),
    'onboarding done',
  );
  await p4.context().close();

  console.log(errors.length ? 'PAGE ERRORS:\n' + errors.join('\n') : 'no page errors');
  if (errors.length) process.exitCode = 1;
  await browser.close();
  srv.close();
})();
