// Test des automatischen Sicherns mit zwei Geräten und einem nachgebauten Google-Konto.
// Ausführen (Playwright muss installiert sein):  node tests/sync.cjs

const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { serve, fakeGoogle } = require('./helper.cjs');

const URL_OK = 'https://script.google.com/macros/s/AKfycbTESTTESTTESTTESTTESTTEST/exec';
const START = new Date('2026-12-03T10:00:00+01:00');
const text = (page, sel) => page.$eval(sel, (e) => e.innerText.replace(/\s+/g, ' ').trim());

(async () => {
  const server = await serve();
  const BASE = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  let google = null; // wird aus dem in der App angezeigten Code gestartet
  let mode = 'ok'; // ok | login

  async function device(kind) {
    const ctx = await browser.newContext({ ...devices[kind], locale: 'de-DE', timezoneId: 'Europe/Berlin', acceptDownloads: true });
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|CORS policy/.test(m.text()) && errors.push(m.text()));
    const dev = { ctx, page, offline: false };
    dev.setOffline = async (off) => {
      dev.offline = off;
      await ctx.setOffline(off);
    };
    await ctx.route('https://script.google.com/**', (route) => {
      if (dev.offline) return route.abort('internetdisconnected');
      // „login“: Google zeigt eine Anmeldeseite ohne Freigabe für fremde Seiten
      if (mode === 'login') return route.fulfill({ status: 200, contentType: 'text/html', body: '<html>Anmelden</html>' });
      assert.equal(route.request().method(), 'POST');
      assert.match(route.request().headers()['content-type'], /^text\/plain/);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: google.post(route.request().postData()) });
    });
    await page.clock.install({ time: START });
    return dev;
  }
  const synced = (page) => page.waitForFunction(() => /^Automatisch gesichert/.test(document.querySelector('[data-sync-line]')?.textContent || ''));
  // waitForFunction wartet nicht auf asynchrone Prüfungen, deshalb hier selbst nachfragen
  const until = async (check, what) => {
    for (let i = 0; i < 160; i++) {
      if (await check()) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail(`Nicht eingetreten: ${what}`);
  };
  const counts = (page) => page.evaluate(async () => (await import('./js/store.js')).stats());
  // Wartet, bis eine Änderung angekommen ist, und dann, bis sie gesichert ist
  const dirty = (page) => page.evaluate(async () => (await import('./js/sync.js')).getStatus().dirty);
  const saved = async (page) => {
    await until(() => dirty(page), 'Änderung bemerkt');
    await page.clock.fastForward(9000);
    await until(async () => !(await dirty(page)), 'Änderung gesichert');
  };
  const wake = async (page) => {
    await page.clock.fastForward(31000);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  };

  try {
    // ---------- Einrichten auf Gerät A ----------
    const A = await device('Desktop Chrome');
    const a = A.page;
    await a.goto(BASE);
    await a.click('[data-act=sample]');
    await a.waitForSelector('.deck-stats');
    const deckUrl = a.url();
    await a.goto(BASE + '#/connect');
    await a.waitForSelector('[data-act=copy-script]:not([disabled])');
    const source = await a.$eval('#script', (e) => e.textContent);
    await a.reload();
    await a.waitForSelector('[data-act=copy-script]:not([disabled])');
    assert.equal(await a.$eval('#script', (e) => e.textContent), source, 'Der Code bleibt nach dem Neuladen gleich');
    google = fakeGoogle(source);

    const tryUrl = async (value) => {
      await a.fill('#url-form input', value);
      await a.click('#url-form button');
      await a.waitForSelector('#url-form .form-error:not([hidden])');
      return text(a, '#url-form .form-error');
    };
    assert.match(await tryUrl('https://example.com/exec'), /nicht die richtige Adresse/);
    assert.match(await tryUrl(URL_OK.replace('/exec', '/dev')), /Test-Adresse/);
    mode = 'login';
    assert.match(await tryUrl(URL_OK), /„Jeder“/);
    mode = 'ok';
    const right = google;
    google = fakeGoogle(source.replace(/const KEY = '\w+'/, "const KEY = 'andererSchluessel'"));
    assert.match(await tryUrl(URL_OK), /anderen Einrichtung/);
    google = right;

    await a.fill('#url-form input', ` ${URL_OK}\n`);
    await a.click('#url-form button');
    await a.waitForSelector('[data-act=copy-claude]');
    assert.equal(google.docs().length, 1);
    assert.equal(google.docs()[0].name, 'Lernkiste – Lernstand');
    assert.match(google.docs()[0].text, /10 Karten, davon unsicher: 0, im Aufbau: 0, sitzt: 0, noch nie gelernt: 10/);

    // ---------- Lernen: wird ohne Zutun gesichert ----------
    const answer = async (page, rating) => {
      await page.click('[data-act=reveal]');
      await page.waitForSelector('.ratings');
      await page.keyboard.press(rating);
      await page.waitForFunction(() => !document.querySelector('.ratings'));
    };
    await a.goto(deckUrl + '/learn');
    await a.waitForSelector('.flashcard');
    await answer(a, '1');
    await answer(a, '3');
    let before = google.calls.length;
    await a.clock.fastForward(9000);
    await a.goto(BASE + '#/');
    await synced(a);
    assert.equal(google.calls.length, before + 1, 'Eine Übertragung für mehrere Antworten');
    assert.match(google.docs()[0].text, /unsicher: 1, im Aufbau: 1, sitzt: 0, noch nie gelernt: 8/);
    assert.match(google.docs()[0].text, /### Unsicher, größter Lernbedarf zuerst \(1\)\n- Frage: Wie lernst du mit Lernkiste\?.*zuletzt „Nochmal“ am 03\.12\.2026, 1-mal abgefragt, 1-mal nicht gewusst/);

    // App wird direkt nach der Antwort geschlossen: sofort sichern
    await a.goto(deckUrl + '/learn');
    await a.waitForSelector('.flashcard');
    await answer(a, '3');
    before = google.calls.length;
    await a.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await until(() => google.calls.length === before + 1, 'Sichern beim Schließen');
    await a.evaluate(() => delete document.visibilityState);

    // ---------- Gerät B mit Verbindungscode ----------
    const code = await a.evaluate(async () => (await import('./js/sync.js')).connectionCode());
    const B = await device('iPhone 13');
    const b = B.page;
    await b.goto(BASE + '#/connect');
    await b.click('summary >> text=Schon auf einem anderen Gerät');
    await b.fill('#code-form input', code.slice(0, 40));
    await b.click('#code-form button');
    await b.waitForSelector('#code-form .form-error:not([hidden])');
    assert.match(await text(b, '#code-form .form-error'), /unvollständig/);
    await b.fill('#code-form input', code);
    await b.click('#code-form button');
    await b.waitForSelector('.deck-list');
    assert.deepEqual(await counts(b), { decks: 1, cards: 10, reviews: 3 });

    // B legt eine Karte an, A sieht sie beim Zurückkehren in die App
    await b.goto(deckUrl + '/add');
    await b.fill('textarea[name=front]', 'Was misst Cronbachs Alpha?');
    await b.fill('textarea[name=back]', 'Die interne Konsistenz einer Skala');
    await b.click('#add-form button[type=submit]');
    await b.waitForFunction(() => document.querySelector('#count').textContent.startsWith('11'));
    await b.goto(BASE + '#/');
    await saved(b);
    await synced(b);
    await a.goto(BASE + '#/');
    await wake(a);
    await a.waitForFunction(() => document.querySelector('.deck-list')?.textContent.includes('11 Karten'));

    // ---------- Beide ändern gleichzeitig, A ist dabei offline ----------
    await A.setOffline(true);
    await a.goto(deckUrl + '/learn');
    await a.waitForSelector('.flashcard');
    await answer(a, '3');
    await a.goto(BASE + '#/');
    await a.clock.fastForward(9000);
    await a.waitForFunction(() => /Kein Internet/.test(document.querySelector('[data-sync-line]').textContent));
    await b.goto(deckUrl + '/bulk');
    await b.fill('textarea[name=text]', 'p-Wert; Wahrscheinlichkeit der Daten unter H0');
    await b.click('#bulk-form button[type=submit]');
    await b.waitForSelector('.deck-stats');
    await b.goto(BASE + '#/');
    await saved(b);
    await synced(b);
    await A.setOffline(false);
    await synced(a);
    assert.deepEqual(await counts(a), { decks: 1, cards: 12, reviews: 4 });
    assert.ok(google.calls.some((c) => c.answer.rev), 'Google hat geantwortet');
    await wake(b);
    await until(async () => (await counts(b)).reviews === 4, 'B: reviews = 4');

    // Gleichzeitig ohne vorheriges Nachsehen: Google meldet einen Konflikt, nichts geht verloren
    const addCard = (page, front) =>
      page.evaluate(async (f) => {
        const store = await import('./js/store.js');
        await store.addCards(store.getDecks()[0].id, [{ front: f, back: 'x' }]);
      }, front);
    await addCard(b, 'von B');
    await saved(b);
    await synced(b);
    await addCard(a, 'von A');
    await saved(a);
    await synced(a);
    assert.ok(google.calls.some((c) => c.answer.error === 'conflict'), 'Konflikt wurde erkannt');
    assert.equal((await counts(a)).cards, 14);

    // ---------- Rückgängig bleibt rückgängig ----------
    await a.goto(deckUrl + '/learn');
    await a.waitForSelector('.flashcard');
    await answer(a, '3');
    await saved(a);
    await wake(b);
    await until(async () => (await counts(b)).reviews === 5, 'B: reviews = 5');
    await a.click('[data-act=undo]');
    await saved(a);
    await wake(b);
    await until(async () => (await counts(b)).reviews === 4, 'B: reviews = 4');
    await wake(a);
    assert.equal((await counts(a)).reviews, 4);

    // ---------- Dokument für Claude lässt sich nicht schreiben ----------
    google.failDocs = true;
    await a.goto(BASE + '#/backup');
    await addCard(a, 'Dokument fehlt');
    await a.clock.fastForward(9000);
    await a.waitForFunction(() => /Dokument für Claude/.test(document.querySelector('[data-sync-line]').textContent));
    google.failDocs = false;
    await a.clock.fastForward(61000);
    await synced(a);
    assert.match(google.docs().at(-1).text, /Dokument fehlt/);

    // ---------- Datei in Google Drive gelöscht: wird neu angelegt ----------
    for (const f of google.sheets()) google.files.delete(f.id);
    await addCard(a, 'nach dem Löschen');
    await a.clock.fastForward(9000);
    await a.waitForFunction(() => /Google meldet/.test(document.querySelector('[data-sync-line]').textContent));
    for (const ms of [61000, 121000]) {
      const n = google.calls.length;
      await a.clock.fastForward(ms);
      await until(() => google.calls.length > n, 'neuer Versuch');
    }
    await synced(a);
    assert.equal(google.sheets().length, 1);

    // ---------- Viele Daten ----------
    await a.evaluate(async () => {
      const store = await import('./js/store.js');
      const word = () => crypto.randomUUID();
      await store.addCards(store.getDecks()[0].id, Array.from({ length: 3000 }, () => ({ front: word() + ' ä€😀', back: word() })));
    });
    await saved(a);
    await synced(a);
    const [sheet] = google.sheets();
    assert.ok(Math.max(...[...sheet.cells.keys()].map((k) => parseInt(k, 10))) > 1, 'Verteilt auf mehrere Zellen');
    await wake(b);
    await until(async () => (await counts(b)).cards === 3016, 'B: cards = 3016');
    assert.ok(await b.evaluate(async () => {
      const store = await import('./js/store.js');
      return store.reportData().cards.filter((c) => c.front.endsWith(' ä€😀')).length === 3000;
    }));

    // Sicherungsdatei enthält den Zugangsschlüssel nicht
    await a.click('summary >> text=Sicherungsdatei');
    const [dl] = await Promise.all([a.waitForEvent('download'), a.click('[data-act=download]')]);
    const key = /const KEY = '(\w+)'/.exec(source)[1];
    const file = fs.readFileSync(await dl.path(), 'utf8');
    assert.ok(!file.includes(key) && !file.includes('script.google.com'));

    // ---------- Stapel auf B löschen, verschwindet auf A ----------
    await b.goto(deckUrl + '/options');
    await b.click('[data-act=delete]');
    await b.click('dialog[open] button[type=submit]');
    await b.waitForSelector('.empty h2');
    await saved(b);
    await synced(b);
    await a.goto(BASE + '#/');
    await wake(a);
    await a.waitForSelector('.empty h2');
    assert.deepEqual(await counts(a), { decks: 0, cards: 0, reviews: 0 });

    // ---------- Ausschalten und wieder einschalten ----------
    await a.goto(BASE + '#/backup');
    await a.click('summary >> text=Sicherungsdatei');
    await a.click('[data-act=disconnect]');
    await a.click('dialog[open] button[type=submit]');
    await a.waitForSelector('a[href="#/connect"]');
    before = google.calls.length;
    await a.evaluate(async () => (await import('./js/store.js')).createDeck('Neu'));
    await a.clock.fastForward(60000);
    assert.equal(google.calls.length, before, 'Ausgeschaltet wird nichts gesendet');
    await a.goto(BASE + '#/connect');
    await a.waitForSelector('[data-act=copy-script]:not([disabled])');
    await a.fill('#url-form input', URL_OK);
    await a.click('#url-form button');
    await a.waitForSelector('[data-act=copy-claude]');
    assert.match(google.docs().at(-1).text, /## Stapel: Neu/);

    assert.deepEqual(errors, [], 'Keine Fehler in der Konsole');
    console.log('Alle Tests bestanden.');
  } catch (err) {
    console.error('TEST FEHLGESCHLAGEN:', err.stack);
    console.error('Letzte Übertragungen:', google?.calls.slice(-5).map((c) => [c.action, { ...c.answer, data: c.answer.data?.length }]));
    for (const ctx of browser.contexts()) console.error('Anzeige:', await ctx.pages()[0].evaluate(() => document.querySelector('main')?.innerText.slice(0, 300)));
    if (errors.length) console.error('Konsole:', errors);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
