// Automatischer Test der wichtigsten Abläufe in einem echten Browser.
// Ausführen (Playwright muss installiert sein):  node tests/e2e.cjs

const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

function serve() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const START = new Date('2026-12-03T10:00:00+01:00');

async function newPage(browser, device, errors) {
  const ctx = await browser.newContext({ ...device, locale: 'de-DE', timezoneId: 'Europe/Berlin', acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: START });
  return { ctx, page };
}

const text = (page, sel) => page.$eval(sel, (e) => e.innerText.replace(/\s+/g, ' ').trim());
const deckCounts = async (page) => (await page.$$eval('.deck-stats b', (els) => els.map((e) => Number(e.textContent))));

async function dialogInput(page, value) {
  await page.waitForSelector('dialog[open] input');
  await page.fill('dialog[open] input', value);
  await page.click('dialog[open] button[type=submit]');
}

async function learnAll(page, rating = '3', max = 100) {
  let answered = 0;
  for (let i = 0; i < max; i++) {
    await page.waitForSelector('.flashcard, .done-box.big');
    if (await page.$('.done-box.big')) return answered;
    await page.click('[data-act=reveal]');
    await page.waitForSelector('.ratings');
    await page.keyboard.press(rating);
    await page.waitForFunction((n) => document.querySelector('.done-box.big') || !document.querySelector('.ratings'), answered);
    answered++;
  }
  throw new Error('Lernrunde endet nicht');
}

(async () => {
  const server = await serve();
  const BASE = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    // ---------- Gerät A: Handy ----------
    const A = await newPage(browser, devices['iPhone 13'], errors);
    let page = A.page;
    await page.goto(BASE);
    await page.waitForSelector('.empty h2');

    // Stapel anlegen
    await page.click('[data-act=new-deck]');
    await dialogInput(page, 'Statistik 1');
    await page.waitForSelector('.deck-stats');
    assert.equal(await text(page, '.topbar h1'), 'Statistik 1');
    const deckUrl = page.url();

    // Einzelne Karte mit Umkehrkarte
    await page.click('text=Karte hinzufügen');
    await page.fill('textarea[name=front]', 'Was ist der **Median**?');
    await page.fill('textarea[name=back]', 'Der mittlere Wert\neiner sortierten Reihe');
    await page.check('input[name=reverse]');
    await page.click('#add-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#count').textContent.startsWith('2'));

    // Viele Karten auf einmal
    await page.goto(deckUrl + '/bulk');
    await page.fill('textarea[name=text]', 'Mittelwert; Summe durch Anzahl\nVarianz\tmittlere quadratische Abweichung\tTag\nohne Trennzeichen\n#separator:tab\n"Modus"; "häufigster Wert"');
    assert.match(await text(page, '#bulk-info'), /3 Zeilen/);
    assert.match(await text(page, '#bulk-info'), /1 Zeile wird übersprungen/);
    await page.click('#bulk-form button[type=submit]');
    await page.waitForSelector('.deck-stats');
    assert.deepEqual(await deckCounts(page), [5, 0, 0]);

    // Lernen: Antwort zeigen, Knöpfe mit Intervallen
    await page.click('text=Jetzt lernen');
    await page.waitForSelector('.flashcard');
    assert.match(await text(page, '.card-front'), /Median/);
    assert.ok(await page.$('.card-front strong'), 'Fettschrift wird angezeigt');
    await page.click('.flashcard');
    await page.waitForSelector('.ratings');
    const labels = await page.$$eval('.rate small', (els) => els.map((e) => e.textContent));
    assert.deepEqual(labels.slice(0, 3), ['1 Min', '6 Min', '10 Min']);
    assert.match(labels[3], /Tage?$/);
    assert.match(await text(page, '.card-back'), /mittlere Wert einer sortierten/);

    // Einmal "Nochmal", dann rückgängig
    await page.click('.rate.again');
    await page.waitForSelector('[data-act=reveal]');
    await page.click('[data-act=undo]');
    await page.waitForFunction(() => document.querySelector('.card-front')?.textContent.includes('Median'));

    // Alles mit "Gut" durchlernen (jede neue Karte braucht zwei Schritte: 1 Min/10 Min)
    const answered = await learnAll(page, '3');
    assert.equal(answered, 10, 'Jede neue Karte zweimal mit Gut');
    assert.match(await text(page, '.done-box.big'), /10 Karten gelernt/);

    // Rückgängig auf dem Fertig-Bildschirm
    await page.click('[data-act=undo]');
    await page.waitForSelector('.flashcard');
    await learnAll(page, '3');

    // Übersicht zeigt "heute gelernt"
    await page.goto(BASE + '#/');
    await page.waitForSelector('.today');
    assert.match(await text(page, '.today'), /^10 heute gelernt 0 noch fällig 1 Tag in Folge/);

    // Drei Tage später: Wiederholungen sind fällig
    await page.clock.fastForward(3 * 24 * 3600 * 1000);
    await page.reload();
    await page.goto(deckUrl);
    await page.waitForSelector('.deck-stats');
    const [n, l, r] = await deckCounts(page);
    assert.equal(n, 0);
    assert.ok(r >= 1, `Wiederholungen fällig: ${r}`);

    // Karte suchen und bearbeiten
    await page.goto(deckUrl + '/cards');
    await page.fill('#search', 'mittelwert');
    await page.waitForFunction(() => document.querySelectorAll('.card-list li').length === 1);
    await page.click('.card-list a');
    await page.fill('textarea[name=back]', 'Summe geteilt durch Anzahl');
    await page.check('input[name=suspended]');
    await page.click('#edit-form button[type=submit]');
    await page.waitForSelector('.card-list');
    assert.match(await text(page, '.card-list'), /Summe geteilt durch Anzahl/);
    assert.match(await text(page, '.card-list'), /Pausiert/);

    // Sicherung herunterladen
    await page.goto(BASE + '#/backup');
    await page.waitForSelector('[data-act=download]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=download]')]);
    const backup1 = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    assert.equal(backup1.app, 'lernkiste');
    assert.equal(backup1.decks.length, 1);
    assert.equal(backup1.cards.length, 5);
    assert.ok(backup1.reviews.length >= 10);
    const backupPath1 = path.join(require('node:os').tmpdir(), 'lk-backup-1.json');
    fs.writeFileSync(backupPath1, JSON.stringify(backup1));

    // ---------- Gerät B: Laptop ----------
    const B = await newPage(browser, devices['Desktop Chrome'], errors);
    const pageB = B.page;
    await pageB.clock.fastForward(3 * 24 * 3600 * 1000 + 60000);
    await pageB.goto(BASE + '#/backup');
    await pageB.setInputFiles('#import-file', backupPath1);
    await pageB.waitForSelector('dialog[open]');
    assert.match(await text(pageB, 'dialog[open]'), /1 neuer Stapel.*5 neue Karten/);
    await pageB.click('dialog[open] button[type=submit]');
    await pageB.waitForSelector('.deck-list');
    assert.match(await text(pageB, '.deck-list'), /Statistik 1 5 Karten/);

    // Auf B: eine Karte ändern, eine löschen, dann Sicherung zurück auf A
    const deckId = backup1.decks[0].id;
    await pageB.goto(`${BASE}#/deck/${deckId}/cards`);
    await pageB.fill('#search', 'Modus');
    await pageB.waitForFunction(() => document.querySelectorAll('.card-list li').length === 1);
    await pageB.click('.card-list a');
    await pageB.fill('textarea[name=back]', 'der häufigste Wert (geändert auf B)');
    await pageB.click('#edit-form button[type=submit]');
    await pageB.waitForSelector('.card-list');
    await pageB.fill('#search', 'Varianz');
    await pageB.waitForFunction(() => document.querySelectorAll('.card-list li').length === 1);
    await pageB.click('.card-list a');
    await pageB.click('[data-act=delete]');
    await pageB.click('dialog[open] button[type=submit]');
    await pageB.waitForSelector('#search');
    await pageB.goto(BASE + '#/backup');
    const [dl2] = await Promise.all([pageB.waitForEvent('download'), pageB.click('[data-act=download]')]);
    const backupPath2 = await dl2.path();

    await page.clock.fastForward(5 * 60000);
    await page.goto(BASE + '#/backup');
    await page.setInputFiles('#import-file', backupPath2);
    await page.waitForSelector('dialog[open]');
    const summary = await text(page, 'dialog[open]');
    assert.match(summary, /0 neue Karten/);
    assert.match(summary, /1 Karte mit neuerem Lernstand/);
    assert.match(summary, /1 Karte entfernt/);
    await page.click('dialog[open] button[type=submit]');
    await page.waitForSelector('.deck-list');
    await page.goto(deckUrl + '/cards');
    await page.fill('#search', '');
    await page.waitForSelector('.card-list');
    const listA = await text(page, '.card-list');
    assert.match(listA, /geändert auf B/);
    assert.doesNotMatch(listA, /Varianz/);

    // Offline: App startet auch ohne Internet
    await page.goto(BASE);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForSelector('.deck-list');
    await A.ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('.deck-list');
    await A.ctx.setOffline(false);

    // Stapel löschen
    await page.goto(deckUrl + '/options');
    await page.click('[data-act=delete]');
    await page.click('dialog[open] button[type=submit]');
    await page.waitForSelector('.empty h2');

    assert.deepEqual(errors, [], 'Keine Fehler in der Konsole');
    console.log('Alle Tests bestanden.');
  } catch (err) {
    console.error('TEST FEHLGESCHLAGEN:', err.stack);
    if (errors.length) console.error('Konsole:', errors);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
