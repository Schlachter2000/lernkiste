// Lernkiste: Oberfläche und Bildschirme der App.

import * as store from './store.js';
import {
  RATINGS,
  Rating,
  State,
  preview,
  intervalLabel,
  countsFor,
  pickNext,
  startOfDay,
  endOfDay,
  LEARN_AHEAD_MS,
} from './scheduler.js';

export const APP_VERSION = '1.0.0';

const app = document.getElementById('app');

// ---------------------------------------------------------------------------
// Kleine Helfer
// ---------------------------------------------------------------------------

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ESC[ch]);

// Kartentext anzeigen: Zeilenumbrüche bleiben erhalten, **so** wird fett.
function fmt(text) {
  return esc(text)
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\r?\n/g, '<br>');
}

const firstLine = (s) => {
  const t = String(s || '').replace(/\*\*/g, '').trim();
  const line = t.split(/\r?\n/)[0];
  return line.length > 120 ? line.slice(0, 117) + '…' : line;
};

const plural = (n, one, many) => `${n.toLocaleString('de-DE')} ${n === 1 ? one : many}`;

const DAY = 86400000;
const dateFmt = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

function relDay(ms, now = Date.now()) {
  const days = Math.round((startOfDay(ms) - startOfDay(now)) / DAY);
  if (days <= 0) return 'heute';
  if (days === 1) return 'morgen';
  if (days < 30) return `in ${days} Tagen`;
  return `am ${dateFmt.format(ms)}`;
}

function relPast(ms, now = Date.now()) {
  const days = Math.round((startOfDay(now) - startOfDay(ms)) / DAY);
  if (days <= 0) return 'heute';
  if (days === 1) return 'gestern';
  return `vor ${days} Tagen`;
}

const svg = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  back: svg('<path d="M15 18l-6-6 6-6"/>'),
  chevron: svg('<path d="M9 6l6 6-6 6"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  stack: svg('<rect x="3" y="8" width="14" height="12" rx="2"/><path d="M7 4h11a3 3 0 0 1 3 3v9"/>'),
  save: svg('<path d="M12 3v11"/><path d="M7.5 9.5L12 14l4.5-4.5"/><path d="M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3"/>'),
  gear: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  edit: svg('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>'),
  list: svg('<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'),
  share: svg('<path d="M12 15V3"/><path d="M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v6a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-6"/>'),
  upload: svg('<path d="M12 14V3"/><path d="M7.5 7.5L12 3l4.5 4.5"/><path d="M4 15v3a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-3"/>'),
  layers: svg('<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  play: svg('<path d="M7 4.5v15l12-7.5-12-7.5z"/>'),
};
const LOGO = `<svg class="logo" viewBox="0 0 64 64" aria-hidden="true"><rect x="14" y="10" width="38" height="28" rx="6" transform="rotate(-8 33 24)" class="logo-back"/><rect x="10" y="22" width="44" height="32" rx="7" class="logo-front"/><path d="M22 38l7 7 13-14" class="logo-check"/></svg>`;

// Mitteilung unten am Bildschirm
let toastTimer;
function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

// Rückfrage-Fenster. Gibt true, den eingegebenen Text oder null (abgebrochen) zurück.
// message darf HTML enthalten und muss deshalb vorher mit esc() abgesichert sein.
function dialog({ title, message = '', input = false, value = '', placeholder = '', inputType = 'text', okText = 'OK', cancelText = 'Abbrechen', danger = false }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialog';
    dlg.innerHTML = `<form method="dialog">
        <h2>${esc(title)}</h2>
        ${message ? `<div class="dialog-msg">${message}</div>` : ''}
        ${input ? `<input name="value" type="${inputType}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" enterkeyhint="done">` : ''}
        <div class="dialog-actions">
          ${cancelText ? `<button type="button" class="btn ghost" data-cancel>${esc(cancelText)}</button>` : ''}
          <button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(okText)}</button>
        </div>
      </form>`;
    document.body.appendChild(dlg);
    const form = dlg.querySelector('form');
    const field = dlg.querySelector('input');
    let result = null;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (input) {
        const v = field.value.trim();
        if (!v) {
          field.focus();
          return;
        }
        result = v;
      } else result = true;
      dlg.close();
    });
    dlg.querySelector('[data-cancel]')?.addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(result);
    });
    dlg.showModal();
    if (field) {
      field.focus();
      field.select();
    }
  });
}

function navigate(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

// ---------------------------------------------------------------------------
// Seitenrahmen
// ---------------------------------------------------------------------------

let actions = {};
let pendingTimer = null;

function page({ title, back = null, tools = '', body, nav = null, mode = '' }) {
  actions = {};
  clearTimeout(pendingTimer);
  app.className = mode;
  app.innerHTML = `
    <header class="topbar">
      ${back ? `<a class="icon-btn" href="${back}" aria-label="Zurück">${ICONS.back}</a>` : `<span class="brand">${LOGO}</span>`}
      <h1>${esc(title)}</h1>
      <div class="tools">${tools}</div>
    </header>
    <main class="content">${body}</main>
    ${nav ? navBar(nav) : ''}`;
}

function navBar(active) {
  const item = (key, href, icon, label) =>
    `<a href="${href}" class="${active === key ? 'active' : ''}" ${active === key ? 'aria-current="page"' : ''}>${icon}<span>${label}</span></a>`;
  return `<nav class="bottom-nav">
    ${item('home', '#/', ICONS.stack, 'Stapel')}
    ${item('backup', '#/backup', ICONS.save, 'Sichern')}
    ${item('settings', '#/settings', ICONS.gear, 'Einstellungen')}
  </nav>`;
}

const $ = (sel) => app.querySelector(sel);

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query] = raw.split('?');
  return { parts: path.split('/').filter(Boolean), params: new URLSearchParams(query || '') };
}

function render() {
  const { parts, params } = parseRoute();
  try {
    if (!parts.length) return viewHome();
    if (parts[0] === 'backup') return viewBackup();
    if (parts[0] === 'settings') return viewSettings();
    if (parts[0] === 'deck' && parts[1]) {
      const deck = store.getDeck(parts[1]);
      if (!deck) return navigate('#/');
      switch (parts[2]) {
        case undefined:
          return viewDeck(deck);
        case 'learn':
          return viewLearn(deck);
        case 'add':
          return viewAdd(deck);
        case 'bulk':
          return viewBulk(deck);
        case 'cards':
          return viewBrowse(deck, params);
        case 'options':
          return viewDeckOptions(deck);
      }
    }
    if (parts[0] === 'card' && parts[1]) {
      const card = store.getCard(parts[1]);
      if (!card) return navigate('#/');
      return viewEditCard(card, params);
    }
    navigate('#/');
  } catch (err) {
    console.error(err);
    toast('Da ist etwas schiefgelaufen: ' + err.message);
  }
}

// ---------------------------------------------------------------------------
// Startseite: alle Stapel
// ---------------------------------------------------------------------------

function deckCounts(deck, now = Date.now()) {
  return countsFor(store.cardsOf(deck.id), { now, newLimit: store.newLimitLeft(deck.id, now) });
}

function countBadges(c) {
  return `<span class="cnt new" title="Neu">${c.newCount}</span><span class="cnt learn" title="In Arbeit">${c.learnCount}</span><span class="cnt review" title="Wiederholen">${c.reviewCount}</span>`;
}

let installPrompt = null;
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isMobile = () => isIOS() || /Android/i.test(navigator.userAgent);

function installBanner() {
  if (isStandalone() || localStorage.getItem('lk.installHint') === 'no') return '';
  let text;
  if (installPrompt) text = `Installiere Lernkiste als App. Dann startet sie wie jede andere App und funktioniert auch offline. <button class="btn small primary" data-act="install">Installieren</button>`;
  else if (isIOS()) text = '<b>Tipp:</b> Leg Lernkiste auf deinen Home-Bildschirm. In Safari auf <b>Teilen</b> und dann <b>„Zum Home-Bildschirm“</b> tippen. So bleiben deine Karten sicher gespeichert.';
  else if (isMobile()) text = '<b>Tipp:</b> Leg Lernkiste auf deinen Startbildschirm. Im Browser-Menü (⋮) <b>„App installieren“</b> oder <b>„Zum Startbildschirm hinzufügen“</b> wählen.';
  else return '';
  return `<div class="banner info"><span>${ICONS.layers}</span><div>${text}</div><button class="icon-btn small" data-act="hide-install" aria-label="Hinweis ausblenden">${ICONS.close}</button></div>`;
}

function backupBanner(now) {
  const oldest = store.oldestCardAt();
  // Erst erinnern, wenn die Karten schon einen Tag alt sind, dann wöchentlich.
  if (!oldest || now - oldest < DAY) return '';
  const last = store.getLastBackup();
  if (last && now - last < 7 * DAY) return '';
  const msg = last ? `Deine letzte Sicherung war ${relPast(last, now)}.` : 'Du hast noch keine Sicherung erstellt.';
  return `<a class="banner warn" href="#/backup"><span>${ICONS.save}</span><div>${msg} <b>Jetzt sichern</b></div><span>${ICONS.chevron}</span></a>`;
}

function viewHome() {
  const now = Date.now();
  const decks = store.getDecks();
  let body;
  if (!decks.length) {
    body = `${installBanner()}
      <div class="empty">
        <div class="empty-logo">${LOGO}</div>
        <h2>Willkommen bei Lernkiste</h2>
        <p>Lege für jedes Modul einen eigenen Stapel an und fülle ihn mit Karteikarten. Lernkiste fragt dich jede Karte genau dann wieder ab, wenn du sie sonst bald vergessen würdest.</p>
        <button class="btn primary block" data-act="new-deck">${ICONS.plus} Ersten Stapel anlegen</button>
        <button class="btn ghost block" data-act="sample">Mit Beispiel-Stapel ausprobieren</button>
      </div>`;
  } else {
    let due = 0;
    const items = decks
      .map((d) => {
        const c = deckCounts(d, now);
        due += c.newCount + c.learnCount + c.reviewCount;
        const total = store.cardsOf(d.id).length;
        return `<li><a href="#/deck/${d.id}" class="deck-item">
            <div class="deck-name">${esc(d.name)}<small>${plural(total, 'Karte', 'Karten')}</small></div>
            <div class="counts">${countBadges(c)}</div>
          </a></li>`;
      })
      .join('');
    const today = store.reviewsToday(now);
    const streak = store.streakDays(now);
    body = `
      <section class="today">
        <div><b>${today}</b><span>heute gelernt</span></div>
        <div><b>${due}</b><span>noch fällig</span></div>
        <div><b>${streak}</b><span>${streak === 1 ? 'Tag' : 'Tage'} in Folge</span></div>
      </section>
      ${backupBanner(now)}
      ${installBanner()}
      <div class="section-head"><h2>Deine Stapel</h2>
        <div class="legend"><span><i class="dot new"></i>Neu</span><span><i class="dot learn"></i>In Arbeit</span><span><i class="dot review"></i>Wiederholen</span></div>
      </div>
      <ul class="deck-list">${items}</ul>
      <button class="btn primary block" data-act="new-deck">${ICONS.plus} Neuer Stapel</button>`;
  }
  page({ title: 'Lernkiste', nav: 'home', body });

  actions['new-deck'] = async () => {
    const name = await dialog({ title: 'Neuer Stapel', message: 'Wie soll der Stapel heißen? Zum Beispiel der Name deines Moduls.', input: true, placeholder: 'z. B. Statistik 1', okText: 'Anlegen' });
    if (!name) return;
    const deck = await store.createDeck(name);
    toast('Stapel angelegt');
    navigate(`#/deck/${deck.id}`);
  };
  actions.sample = async () => {
    const deck = await store.createDeck('Beispiel: So funktioniert Lernkiste');
    await store.addCards(deck.id, SAMPLE_CARDS);
    toast('Beispiel-Stapel angelegt');
    navigate(`#/deck/${deck.id}`);
  };
  actions.install = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => null);
    installPrompt = null;
    render();
  };
  actions['hide-install'] = () => {
    localStorage.setItem('lk.installHint', 'no');
    render();
  };
}

const SAMPLE_CARDS = [
  { front: 'Wie lernst du mit Lernkiste?', back: 'Lies die Frage und überleg dir die Antwort. Tippe dann auf **Antwort zeigen** und bewerte ehrlich, wie gut du sie wusstest.' },
  { front: 'Wann drückst du **Nochmal**?', back: 'Wenn du die Antwort nicht wusstest.\nDie Karte kommt dann schon nach wenigen Minuten wieder.' },
  { front: 'Wann drückst du **Schwer**?', back: 'Wenn du die Antwort nur mit viel Mühe wusstest.\nDie Karte kommt bald wieder.' },
  { front: 'Wann drückst du **Gut**?', back: 'Wenn du die Antwort nach kurzem Nachdenken wusstest. Das ist der Normalfall.' },
  { front: 'Wann drückst du **Einfach**?', back: 'Wenn die Antwort sofort da war.\nDie Karte macht dann eine lange Pause.' },
  { front: 'Warum kommen Karten nicht jeden Tag dran?', back: 'Lernkiste berechnet für jede Karte, wann du sie fast vergessen hättest, und fragt genau dann ab. So lernst du viel mit wenig Aufwand.' },
  { front: 'Was bedeuten die drei farbigen Zahlen?', back: 'Blau: neue Karten\nRot: Karten, die du gerade frisch lernst\nGrün: Karten, die heute zur Wiederholung dran sind' },
  { front: 'Wo sind deine Karten gespeichert?', back: 'Nur auf diesem Gerät.\nUnter **Sichern** erstellst du eine Sicherungsdatei, die du auf einem anderen Gerät laden kannst.' },
  { front: 'Wie legst du viele Karten auf einmal an?', back: 'Im Stapel auf **Viele Karten einfügen** tippen und pro Zeile schreiben:\nFrage ; Antwort' },
  { front: 'Hauptstadt von Portugal?', back: 'Lissabon' },
];

// ---------------------------------------------------------------------------
// Stapel-Übersicht
// ---------------------------------------------------------------------------

function viewDeck(deck) {
  const now = Date.now();
  const cs = store.cardsOf(deck.id);
  const c = deckCounts(deck, now);
  const dueNow = c.newCount + c.learnCount + c.reviewCount;
  const active = cs.filter((x) => !x.suspended);
  const totalNew = active.filter((x) => x.srs.state === State.New).length;
  const moreNew = totalNew - c.newCount;
  const endToday = endOfDay(now);
  const endTomorrow = endOfDay(endToday);
  const dueTomorrow = active.filter((x) => x.srs.state !== State.New && x.srs.due >= endToday && x.srs.due < endTomorrow).length;
  const suspended = cs.length - active.length;

  let main;
  if (!cs.length) {
    main = `<div class="empty small"><p>Dieser Stapel ist noch leer. Leg deine erste Karte an.</p></div>
      <a class="btn primary big block" href="#/deck/${deck.id}/add">${ICONS.plus} Erste Karte anlegen</a>`;
  } else if (dueNow > 0) {
    main = `<a class="btn primary big block" href="#/deck/${deck.id}/learn">${ICONS.play} Jetzt lernen</a>`;
  } else {
    let extra = '';
    if (c.laterCount) extra += `<p>${plural(c.laterCount, 'Karte kommt', 'Karten kommen')} heute noch einmal, die nächste um ${timeFmt.format(c.nextLaterDue - LEARN_AHEAD_MS)} Uhr.</p>`;
    const upcoming = active.filter((x) => x.srs.state !== State.New && x.srs.due >= endToday).map((x) => x.srs.due);
    let next;
    if (dueTomorrow) next = `Morgen ${dueTomorrow === 1 ? 'ist 1 Karte' : `sind ${dueTomorrow} Karten`} zur Wiederholung dran.`;
    else if (upcoming.length) next = `Die nächste Wiederholung ist ${relDay(upcoming.reduce((a, b) => Math.min(a, b)), now)}.`;
    else next = 'Gerade ist nichts zu wiederholen.';
    main = `<div class="done-box"><h2>Für heute erledigt</h2>${extra}<p>${next}</p></div>`;
  }
  if (moreNew > 0 && cs.length) {
    main += `<button class="btn ghost block" data-act="more-new">Heute 10 neue Karten mehr lernen <small>(${moreNew} warten noch)</small></button>`;
  }

  page({
    title: deck.name,
    back: '#/',
    tools: `<a class="icon-btn" href="#/deck/${deck.id}/options" aria-label="Stapel-Einstellungen">${ICONS.gear}</a>`,
    body: `
      <section class="deck-stats">
        <div class="stat new"><b>${c.newCount}</b><span>Neu</span></div>
        <div class="stat learn"><b>${c.learnCount}</b><span>In Arbeit</span></div>
        <div class="stat review"><b>${c.reviewCount}</b><span>Wiederholen</span></div>
      </section>
      ${main}
      <div class="menu">
        <a href="#/deck/${deck.id}/add">${ICONS.plus}<span>Karte hinzufügen</span>${ICONS.chevron}</a>
        <a href="#/deck/${deck.id}/bulk">${ICONS.layers}<span>Viele Karten einfügen</span>${ICONS.chevron}</a>
        <a href="#/deck/${deck.id}/cards">${ICONS.list}<span>Alle Karten ansehen <small>${cs.length}</small></span>${ICONS.chevron}</a>
      </div>
      <p class="muted center">${plural(cs.length, 'Karte', 'Karten')} insgesamt, davon ${totalNew} noch nie gelernt${suspended ? `, ${suspended} pausiert` : ''}. Heute gelernt: ${store.reviewsToday(now, deck.id)}.</p>`,
  });

  actions['more-new'] = async () => {
    await store.allowMoreNew(deck.id, 10);
    toast('10 neue Karten freigeschaltet');
    render();
  };
}

// ---------------------------------------------------------------------------
// Lernen
// ---------------------------------------------------------------------------

let session = null;

function getSession(deck) {
  if (!session || session.deckId !== deck.id) {
    session = { deckId: deck.id, newDone: 0, reviewDone: 0, undo: [], current: null, kind: null, revealed: false, previewed: null, lastId: null, busy: false };
  }
  return session;
}

const kindOf = (card) => (card.srs.state === State.New ? 'new' : card.srs.state === State.Review ? 'review' : 'learning');

function viewLearn(deck) {
  const s = getSession(deck);
  const now = Date.now();
  if (s.current) {
    const fresh = store.getCard(s.current.id);
    if (!fresh || fresh.suspended || fresh.deckId !== deck.id) s.current = null;
    else if (fresh !== s.current) {
      s.current = fresh;
      s.kind = kindOf(fresh);
      s.previewed = null;
    }
  }
  if (!s.current) {
    const res = pickNext(store.cardsOf(deck.id), { now, newLimit: store.newLimitLeft(deck.id, now), session: s, avoidId: s.lastId });
    s.revealed = false;
    s.previewed = null;
    if (!res.card) return renderDone(deck, res);
    s.current = res.card;
    s.kind = res.kind;
  }
  renderCard(deck);
}

function learnTools(s) {
  const edit = s.current ? `<a class="icon-btn" href="#/card/${s.current.id}?from=learn" aria-label="Karte bearbeiten">${ICONS.edit}</a>` : '';
  return `<button class="icon-btn" data-act="undo" ${s.undo.length ? '' : 'disabled'} aria-label="Letzte Antwort rückgängig machen" title="Rückgängig (Strg+Z)">${ICONS.undo}</button>${edit}`;
}

function renderCard(deck) {
  const s = session;
  const card = s.current;
  const now = Date.now();
  const c = deckCounts(deck, now);
  const cur = { new: 'new', learning: 'learn', review: 'review' }[s.kind];
  const counts = `<div class="learn-counts">
      <span class="cnt new ${cur === 'new' ? 'current' : ''}">${c.newCount}</span>
      <span class="cnt learn ${cur === 'learn' ? 'current' : ''}">${c.learnCount}</span>
      <span class="cnt review ${cur === 'review' ? 'current' : ''}">${c.reviewCount}</span>
    </div>`;
  let back = '';
  let footer;
  if (s.revealed) {
    if (!s.previewed) s.previewed = { at: now, result: preview(card.srs, now) };
    back = `<hr class="divider"><div class="card-back">${fmt(card.back)}</div>`;
    footer = `<div class="ratings">${RATINGS.map(
      (r) => `<button class="rate ${r.cls}" data-rate="${r.rating}"><small>${intervalLabel(s.previewed.result[r.rating], s.previewed.at)}</small><span>${r.label}</span><kbd>${r.key}</kbd></button>`
    ).join('')}</div>`;
  } else {
    footer = `<button class="btn primary big block" data-act="reveal">Antwort zeigen <kbd>Leertaste</kbd></button>`;
  }
  page({
    title: deck.name,
    back: `#/deck/${deck.id}`,
    tools: learnTools(s),
    mode: 'learn-mode',
    body: `${counts}
      <article class="flashcard ${s.revealed ? 'revealed' : ''}" ${s.revealed ? '' : 'data-act="reveal"'} aria-live="polite">
        <div class="card-front">${fmt(card.front)}</div>${back}
      </article>
      <div class="learn-footer">${footer}</div>`,
  });
  actions.reveal = reveal;
  actions.undo = doUndo;
}

function renderDone(deck, res) {
  const s = session;
  const now = Date.now();
  const cs = store.cardsOf(deck.id);
  const moreNew = cs.filter((x) => !x.suspended && x.srs.state === State.New).length;
  let later = '';
  if (res.laterCount) {
    const at = res.nextLaterDue - LEARN_AHEAD_MS;
    later = `<p>${plural(res.laterCount, 'Karte kommt', 'Karten kommen')} heute noch einmal. Die nächste ist um ${timeFmt.format(at)} Uhr dran. Lass die App einfach offen oder schau später wieder rein.</p>`;
    pendingTimerFor(at - now);
  }
  const learned = store.reviewsToday(now, deck.id);
  page({
    title: deck.name,
    back: `#/deck/${deck.id}`,
    tools: learnTools(s),
    mode: 'learn-mode',
    body: `<div class="done-box big">
        <div class="done-icon">${LOGO}</div>
        <h2>Geschafft!</h2>
        <p>Für den Moment ist dieser Stapel erledigt. Heute hast du hier ${plural(learned, 'Karte', 'Karten')} gelernt.</p>
        ${later}
        ${moreNew ? `<button class="btn ghost block" data-act="more-new">Heute 10 neue Karten mehr lernen</button>` : ''}
        <a class="btn primary block" href="#/">Zur Übersicht</a>
      </div>`,
  });
  actions.undo = doUndo;
  actions['more-new'] = async () => {
    await store.allowMoreNew(deck.id, 10);
    render();
  };
}

function pendingTimerFor(ms) {
  const hash = location.hash;
  // page() hat den alten Timer schon gelöscht
  setTimeout(() => {
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => {
      if (location.hash === hash) render();
    }, Math.max(1000, Math.min(ms + 500, 2 ** 31 - 1)));
  }, 0);
}

function reveal() {
  if (!session?.current || session.revealed) return;
  session.revealed = true;
  render();
}

async function doAnswer(rating) {
  const s = session;
  if (!s?.current || !s.revealed || s.busy) return;
  s.busy = true;
  try {
    const card = s.current;
    const info = await store.answer(card.id, rating, Date.now(), s.previewed?.result);
    s.undo.push({ ...info, kind: s.kind });
    if (s.undo.length > 30) s.undo.shift();
    if (s.kind === 'new') s.newDone++;
    else if (s.kind === 'review') s.reviewDone++;
    s.lastId = card.id;
    s.current = null;
    s.revealed = false;
    s.previewed = null;
  } catch (err) {
    toast('Speichern fehlgeschlagen: ' + err.message);
  } finally {
    s.busy = false;
  }
  render();
}

async function doUndo() {
  const s = session;
  if (!s || s.busy) return;
  const u = s.undo.pop();
  if (!u) return;
  if (!store.getCard(u.before.id)) return doUndo();
  const restored = await store.undo(u);
  if (u.kind === 'new') s.newDone = Math.max(0, s.newDone - 1);
  else if (u.kind === 'review') s.reviewDone = Math.max(0, s.reviewDone - 1);
  s.current = restored;
  s.kind = u.kind;
  s.revealed = false;
  s.previewed = null;
  toast('Letzte Antwort rückgängig gemacht');
  render();
}

function onKey(e) {
  if (!app.classList.contains('learn-mode')) return;
  if (document.querySelector('dialog[open]')) return;
  if (e.target.closest?.('input, textarea, select')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    doUndo();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const isConfirm = e.key === ' ' || e.key === 'Enter';
  if (isConfirm && e.target.closest?.('button, a')) return; // der Browser klickt den Knopf selbst
  if (!session?.current) return;
  if (!session.revealed) {
    if (isConfirm) {
      e.preventDefault();
      reveal();
    }
  } else if (['1', '2', '3', '4'].includes(e.key)) {
    e.preventDefault();
    doAnswer(Number(e.key));
  } else if (isConfirm) {
    e.preventDefault();
    doAnswer(Rating.Good);
  }
}

// ---------------------------------------------------------------------------
// Karten anlegen
// ---------------------------------------------------------------------------

function viewAdd(deck) {
  const count = store.cardsOf(deck.id).length;
  const reverse = localStorage.getItem('lk.reverse') === '1';
  page({
    title: 'Karte hinzufügen',
    back: `#/deck/${deck.id}`,
    body: `
      <p class="muted">Stapel: <b>${esc(deck.name)}</b> · <span id="count">${plural(count, 'Karte', 'Karten')}</span></p>
      <form id="add-form" class="form" autocomplete="off">
        <label>Vorderseite (Frage)
          <textarea name="front" rows="3" placeholder="z. B. Was misst die Standardabweichung?"></textarea></label>
        <label>Rückseite (Antwort)
          <textarea name="back" rows="4" placeholder="z. B. Wie stark die Werte um den Mittelwert streuen."></textarea></label>
        <label class="check"><input type="checkbox" name="reverse" ${reverse ? 'checked' : ''}><span>Auch andersherum abfragen (zusätzliche Karte: Antwort → Frage)</span></label>
        <button class="btn primary block" type="submit">Karte speichern</button>
        <p class="hint">Tipp: Text zwischen zwei Sternchen wie **so** wird <strong>fett</strong>. Am Computer speichert Strg + Enter.</p>
      </form>
      <a class="btn ghost block" href="#/deck/${deck.id}/bulk">${ICONS.layers} Viele Karten auf einmal einfügen</a>`,
  });
  const form = $('#add-form');
  const front = form.elements.front;
  const back = form.elements.back;
  front.focus();
  const save = async () => {
    const f = front.value.trim();
    const b = back.value.trim();
    if (!f || !b) {
      toast('Bitte Vorder- und Rückseite ausfüllen');
      (f ? back : front).focus();
      return;
    }
    const rev = form.elements.reverse.checked;
    localStorage.setItem('lk.reverse', rev ? '1' : '0');
    const made = await store.addCards(deck.id, [{ front: f, back: b }], { reverse: rev });
    toast(made.length === 2 ? '2 Karten gespeichert' : 'Karte gespeichert');
    front.value = '';
    back.value = '';
    front.focus();
    $('#count').textContent = plural(store.cardsOf(deck.id).length, 'Karte', 'Karten');
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    save();
  });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      save();
    }
  });
}

// Text aus anderen Programmen (z. B. Export als Text) aufräumen
function cleanField(s) {
  s = s.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1).replace(/""/g, '"');
  if (/<\/?[a-z][^>]*>/i.test(s) || /&[a-z#0-9]+;/i.test(s)) {
    s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li)>/gi, '\n');
    s = new DOMParser().parseFromString(s, 'text/html').body.textContent || '';
  }
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

export function parseBulk(text) {
  const pairs = [];
  const skipped = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^#[a-z ]+:/i.test(line)) continue;
    let front;
    let back;
    if (raw.includes('\t')) {
      const cols = raw.split('\t');
      [front, back] = [cols[0], cols[1] ?? ''];
    } else if (raw.includes(';')) {
      const i = raw.indexOf(';');
      [front, back] = [raw.slice(0, i), raw.slice(i + 1)];
    } else {
      skipped.push(line);
      continue;
    }
    front = cleanField(front);
    back = cleanField(back);
    if (!front || !back) {
      skipped.push(line);
      continue;
    }
    pairs.push({ front, back });
  }
  return { pairs, skipped };
}

function viewBulk(deck) {
  page({
    title: 'Viele Karten einfügen',
    back: `#/deck/${deck.id}`,
    body: `
      <p>Schreib eine Karte pro Zeile. Frage und Antwort trennst du mit einem <b>Semikolon ;</b> (oder einem Tabulator, z. B. beim Kopieren aus Excel).</p>
      <pre class="example">Hauptstadt von Frankreich; Paris
Formel für die Kreisfläche; π · r²
Englisch: „to remember“; sich erinnern</pre>
      <form id="bulk-form" class="form">
        <label>Deine Karten
          <textarea name="text" rows="10" placeholder="Frage; Antwort" spellcheck="false"></textarea></label>
        <label class="file-btn btn ghost block">${ICONS.upload} Textdatei laden (.txt oder .csv)
          <input type="file" name="file" accept=".txt,.csv,.tsv,text/plain,text/csv" hidden></label>
        <label class="check"><input type="checkbox" name="reverse"><span>Auch andersherum abfragen</span></label>
        <p id="bulk-info" class="hint">Noch keine Karten erkannt.</p>
        <button class="btn primary block" type="submit" disabled>Karten anlegen</button>
      </form>
      <p class="hint">Im Stapel landet jede Zeile als eigene Karte. Zeilen ohne Trennzeichen werden übersprungen.</p>`,
  });
  const form = $('#bulk-form');
  const ta = form.elements.text;
  const info = $('#bulk-info');
  const submit = form.querySelector('button[type=submit]');
  const update = () => {
    const { pairs, skipped } = parseBulk(ta.value);
    const rev = form.elements.reverse.checked;
    const n = pairs.length * (rev ? 2 : 1);
    info.innerHTML = pairs.length
      ? `Erkannt: <b>${plural(pairs.length, 'Zeile', 'Zeilen')}</b> → ${plural(n, 'Karte', 'Karten')}${skipped.length ? `. ${plural(skipped.length, 'Zeile wird', 'Zeilen werden')} übersprungen (kein ; gefunden): „${esc(firstLine(skipped[0]))}“${skipped.length > 1 ? ' …' : ''}` : ''}`
      : skipped.length
        ? `Noch keine Karte erkannt. Fehlt das Semikolon ; zwischen Frage und Antwort?`
        : 'Noch keine Karten erkannt.';
    submit.disabled = !pairs.length;
    submit.textContent = pairs.length ? `${plural(n, 'Karte', 'Karten')} anlegen` : 'Karten anlegen';
  };
  ta.addEventListener('input', update);
  form.elements.reverse.addEventListener('change', update);
  form.elements.file.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + text;
    update();
    e.target.value = '';
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { pairs } = parseBulk(ta.value);
    if (!pairs.length) return;
    const made = await store.addCards(deck.id, pairs, { reverse: form.elements.reverse.checked });
    toast(`${plural(made.length, 'Karte', 'Karten')} angelegt`);
    navigate(`#/deck/${deck.id}`);
  });
}

// ---------------------------------------------------------------------------
// Karten ansehen und bearbeiten
// ---------------------------------------------------------------------------

function cardStatus(c, now = Date.now()) {
  if (c.suspended) return ['Pausiert', 'paused'];
  const s = c.srs;
  if (s.state === State.New) return ['Neu', 'new'];
  if (s.state === State.Learning || s.state === State.Relearning) return ['In Arbeit', 'learn'];
  if (s.due < endOfDay(now)) return ['Heute dran', 'review'];
  return [relDay(s.due, now), 'later'];
}

const lastQuery = {};

function viewBrowse(deck, params) {
  const q = params.get('q') ?? lastQuery[deck.id] ?? '';
  page({
    title: 'Alle Karten',
    back: `#/deck/${deck.id}`,
    tools: `<a class="icon-btn" href="#/deck/${deck.id}/add" aria-label="Karte hinzufügen">${ICONS.plus}</a>`,
    body: `<input type="search" id="search" class="search" placeholder="In „${esc(deck.name)}“ suchen" value="${esc(q)}" autocomplete="off"><div id="list"></div>`,
  });
  const input = $('#search');
  const listEl = $('#list');
  let limit = 100;
  const draw = () => {
    const now = Date.now();
    const term = input.value.trim().toLowerCase();
    lastQuery[deck.id] = input.value;
    const all = store.cardsOf(deck.id).sort((a, b) => a.created - b.created);
    const hits = term ? all.filter((c) => c.front.toLowerCase().includes(term) || c.back.toLowerCase().includes(term)) : all;
    if (!all.length) {
      listEl.innerHTML = `<div class="empty small"><p>Noch keine Karten in diesem Stapel.</p><a class="btn primary" href="#/deck/${deck.id}/add">${ICONS.plus} Karte hinzufügen</a></div>`;
      return;
    }
    if (!hits.length) {
      listEl.innerHTML = `<p class="muted center">Keine Karte passt zu „${esc(input.value)}“.</p>`;
      return;
    }
    listEl.innerHTML = `<p class="muted">${plural(hits.length, 'Karte', 'Karten')}</p>
      <ul class="card-list">${hits
        .slice(0, limit)
        .map((c) => {
          const [label, cls] = cardStatus(c, now);
          return `<li><a href="#/card/${c.id}?from=cards">
            <div class="cl-text"><div class="cl-front">${esc(firstLine(c.front))}</div><div class="cl-back">${esc(firstLine(c.back))}</div></div>
            <span class="chip ${cls}">${esc(label)}</span></a></li>`;
        })
        .join('')}</ul>
      ${hits.length > limit ? `<button class="btn ghost block" data-act="more">Weitere ${Math.min(100, hits.length - limit)} anzeigen</button>` : ''}`;
  };
  input.addEventListener('input', () => {
    limit = 100;
    draw();
  });
  actions.more = () => {
    limit += 100;
    draw();
  };
  draw();
}

function viewEditCard(card, params) {
  const deck = store.getDeck(card.deckId);
  const from = params.get('from');
  const backHref = from === 'learn' ? `#/deck/${deck.id}/learn` : from === 'cards' ? `#/deck/${deck.id}/cards` : `#/deck/${deck.id}`;
  const s = card.srs;
  const now = Date.now();
  let info;
  if (s.state === State.New) info = 'Diese Karte wurde noch nie gelernt.';
  else {
    const due = s.due < endOfDay(now) ? 'heute' : relDay(s.due, now);
    info = `${plural(s.reps, 'Mal', 'Mal')} gelernt, davon ${plural(s.lapses, 'Mal', 'Mal')} vergessen. Nächste Abfrage: <b>${due}</b>.`;
  }
  const deckOptions = store
    .getDecks()
    .map((d) => `<option value="${d.id}" ${d.id === deck.id ? 'selected' : ''}>${esc(d.name)}</option>`)
    .join('');
  page({
    title: 'Karte bearbeiten',
    back: backHref,
    body: `
      <form id="edit-form" class="form" autocomplete="off">
        <label>Vorderseite (Frage)<textarea name="front" rows="3">${esc(card.front)}</textarea></label>
        <label>Rückseite (Antwort)<textarea name="back" rows="4">${esc(card.back)}</textarea></label>
        <label>Stapel<select name="deck">${deckOptions}</select></label>
        <label class="check"><input type="checkbox" name="suspended" ${card.suspended ? 'checked' : ''}><span>Pausieren (Karte wird nicht mehr abgefragt)</span></label>
        <button class="btn primary block" type="submit">Speichern</button>
      </form>
      <p class="muted">${info}</p>
      <div class="danger-zone">
        <button class="btn ghost block" data-act="reset">Lernstand zurücksetzen</button>
        <button class="btn danger-outline block" data-act="delete">Karte löschen</button>
      </div>`,
  });
  const form = $('#edit-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const front = form.elements.front.value.trim();
    const back = form.elements.back.value.trim();
    if (!front || !back) return toast('Bitte Vorder- und Rückseite ausfüllen');
    const newDeck = form.elements.deck.value;
    await store.updateCard(card.id, { front, back, deckId: newDeck, suspended: form.elements.suspended.checked });
    toast('Gespeichert');
    navigate(newDeck !== deck.id && from !== 'learn' ? `#/deck/${deck.id}/cards` : backHref);
  });
  actions.reset = async () => {
    const ok = await dialog({ title: 'Lernstand zurücksetzen?', message: 'Die Karte wird wieder wie eine neue Karte behandelt.', okText: 'Zurücksetzen' });
    if (!ok) return;
    await store.resetCard(card.id);
    toast('Lernstand zurückgesetzt');
    render();
  };
  actions.delete = async () => {
    const ok = await dialog({ title: 'Karte löschen?', message: `„${esc(firstLine(card.front))}“ wird endgültig gelöscht.`, okText: 'Löschen', danger: true });
    if (!ok) return;
    await store.deleteCard(card.id);
    toast('Karte gelöscht');
    navigate(from === 'learn' ? `#/deck/${deck.id}/learn` : `#/deck/${deck.id}/cards`);
  };
}

// ---------------------------------------------------------------------------
// Stapel-Einstellungen
// ---------------------------------------------------------------------------

function viewDeckOptions(deck) {
  const count = store.cardsOf(deck.id).length;
  page({
    title: 'Stapel-Einstellungen',
    back: `#/deck/${deck.id}`,
    body: `
      <form id="deck-form" class="form" autocomplete="off">
        <label>Name<input name="name" value="${esc(deck.name)}" required></label>
        <label>Neue Karten pro Tag
          <input name="newPerDay" type="number" min="0" max="9999" inputmode="numeric" value="${deck.newPerDay ?? store.DEFAULT_NEW_PER_DAY}"></label>
        <p class="hint">So viele Karten, die du noch nie gelernt hast, kommen höchstens pro Tag dazu. 10 bis 20 sind ein guter Wert. Vor Prüfungen darfst du gern mehr nehmen.</p>
        <button class="btn primary block" type="submit">Speichern</button>
      </form>
      <div class="danger-zone">
        <button class="btn danger-outline block" data-act="delete">Stapel löschen</button>
      </div>`,
  });
  const form = $('#deck-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = form.elements.name.value.trim();
    if (!name) return toast('Bitte einen Namen eingeben');
    const n = Math.max(0, Math.min(9999, parseInt(form.elements.newPerDay.value, 10) || 0));
    await store.updateDeck(deck.id, { name, newPerDay: n });
    toast('Gespeichert');
    navigate(`#/deck/${deck.id}`);
  });
  actions.delete = async () => {
    const ok = await dialog({
      title: 'Stapel löschen?',
      message: `Der Stapel <b>${esc(deck.name)}</b> und ${plural(count, 'Karte', 'Karten')} werden endgültig gelöscht. Das lässt sich nicht rückgängig machen.`,
      okText: 'Endgültig löschen',
      danger: true,
    });
    if (!ok) return;
    await store.deleteDeck(deck.id);
    toast('Stapel gelöscht');
    navigate('#/');
  };
}

// ---------------------------------------------------------------------------
// Sichern & Übertragen
// ---------------------------------------------------------------------------

function backupFile() {
  const json = JSON.stringify(store.exportData());
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const name = `lernkiste-sicherung-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
  return new File([json], name, { type: 'application/json' });
}

function canShareFiles() {
  try {
    return !!navigator.canShare && navigator.canShare({ files: [new File(['{}'], 'test.json', { type: 'application/json' })] });
  } catch {
    return false;
  }
}

function viewBackup() {
  const st = store.stats();
  const last = store.getLastBackup();
  const share = canShareFiles() && isMobile();
  page({
    title: 'Sichern & Übertragen',
    nav: 'backup',
    body: `
      <p>Deine Karten sind <b>nur auf diesem Gerät</b> gespeichert. Mit einer Sicherungsdatei schützt du sie vor Verlust und bringst sie auf ein anderes Gerät.</p>
      <section class="panel">
        <h2>1. Sicherung erstellen</h2>
        <p class="muted">${plural(st.decks, 'Stapel', 'Stapel')}, ${plural(st.cards, 'Karte', 'Karten')}. Letzte Sicherung: ${last ? `${relPast(last)} (${dateFmt.format(last)}, ${timeFmt.format(last)} Uhr)` : 'noch nie'}.</p>
        ${share ? `<button class="btn primary block" data-act="share">${ICONS.share} Sicherung teilen oder speichern</button>` : ''}
        <button class="btn ${share ? 'ghost' : 'primary'} block" data-act="download">${ICONS.save} Sicherungsdatei herunterladen</button>
      </section>
      <section class="panel">
        <h2>2. Sicherung laden</h2>
        <p class="muted">Lädt eine Sicherungsdatei, zum Beispiel vom Laptop. Nichts geht verloren: Neue Karten kommen dazu, und bei Karten, die es auf beiden Geräten gibt, gilt jeweils der neuere Lernstand.</p>
        <label class="btn primary block file-btn">${ICONS.upload} Sicherungsdatei auswählen
          <input type="file" id="import-file" accept=".json,application/json" hidden></label>
      </section>
      <section class="panel">
        <h2>So bringst du deine Karten aufs andere Gerät</h2>
        <ol class="steps">
          <li>Hier auf <b>Sicherung ${share ? 'teilen' : 'herunterladen'}</b> tippen.</li>
          <li>Die Datei aufs andere Gerät bringen, z. B. per Mail an dich selbst, AirDrop, iCloud oder Google Drive.</li>
          <li>Auf dem anderen Gerät Lernkiste öffnen, auf <b>Sichern</b> und dann <b>Sicherungsdatei auswählen</b> tippen.</li>
        </ol>
        <p class="hint">Am besten machst du das immer, bevor du das Gerät wechselst. Dann ist überall der neueste Stand.</p>
      </section>`,
  });

  actions.download = async () => {
    const file = backupFile();
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    await store.markBackedUp();
    toast('Sicherung gespeichert');
    render();
  };
  actions.share = async () => {
    const file = backupFile();
    try {
      await navigator.share({ files: [file], title: 'Lernkiste-Sicherung' });
      await store.markBackedUp();
      toast('Sicherung geteilt');
      render();
    } catch (err) {
      if (err?.name !== 'AbortError') toast('Teilen hat nicht geklappt. Versuch es mit Herunterladen.');
    }
  };
  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const r = await store.importData(data);
      await dialog({
        title: 'Sicherung geladen',
        message: `<ul class="plain">
          <li>${plural(r.decksAdded, 'neuer Stapel', 'neue Stapel')}</li>
          <li>${plural(r.cardsAdded, 'neue Karte', 'neue Karten')}</li>
          <li>${plural(r.cardsUpdated, 'Karte', 'Karten')} mit neuerem Lernstand aktualisiert</li>
          ${r.removed ? `<li>${plural(r.removed, 'Karte', 'Karten')} entfernt (auf dem anderen Gerät gelöscht)</li>` : ''}
        </ul>`,
        okText: 'Prima',
        cancelText: '',
      });
      navigate('#/');
    } catch (err) {
      await dialog({
        title: 'Laden fehlgeschlagen',
        message: esc(err instanceof SyntaxError ? 'Die Datei konnte nicht gelesen werden. Ist es wirklich eine Lernkiste-Sicherung (.json)?' : err.message),
        okText: 'OK',
        cancelText: '',
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Einstellungen und Hilfe
// ---------------------------------------------------------------------------

function viewSettings() {
  const st = store.getSettings();
  const pct = Math.round(st.retention * 100);
  const opts = [80, 85, 90, 95].map((p) => `<option value="${p}" ${p === pct ? 'selected' : ''}>${p} %${p === 90 ? ' (empfohlen)' : ''}</option>`).join('');
  const stats = store.stats();
  page({
    title: 'Einstellungen',
    nav: 'settings',
    body: `
      <section class="panel">
        <h2>Lernziel</h2>
        <form id="settings-form" class="form">
          <label>Wie viel willst du bei einer Abfrage noch wissen?
            <select name="retention">${opts}</select></label>
          <p class="hint">Höher bedeutet: Karten kommen öfter dran, du vergisst weniger, lernst aber auch mehr. 90 % ist ein guter Mittelweg.</p>
          <label>Neue Karten pro Tag für neue Stapel
            <input name="newPerDay" type="number" min="0" max="9999" inputmode="numeric" value="${st.defaultNewPerDay ?? store.DEFAULT_NEW_PER_DAY}"></label>
          <button class="btn primary block" type="submit">Speichern</button>
        </form>
      </section>
      <section class="panel">
        <h2>So funktioniert's</h2>
        <p>Nach jeder Antwort bewertest du dich selbst:</p>
        <ul class="rating-help">
          <li><span class="chip again">Nochmal</span> Nicht gewusst. Kommt in wenigen Minuten wieder.</li>
          <li><span class="chip hard">Schwer</span> Mit Mühe gewusst. Kommt bald wieder.</li>
          <li><span class="chip good">Gut</span> Gewusst. Der Normalfall.</li>
          <li><span class="chip easy">Einfach</span> Sofort gewusst. Lange Pause.</li>
        </ul>
        <p class="hint">Lernkiste nutzt den Algorithmus FSRS. Er berechnet für jede Karte, wann du sie fast vergessen hättest, und fragt sie genau dann ab. Ein neuer Lerntag beginnt um 4 Uhr morgens.</p>
      </section>
      <section class="panel">
        <h2>Speicher</h2>
        <p class="muted">${plural(stats.decks, 'Stapel', 'Stapel')}, ${plural(stats.cards, 'Karte', 'Karten')}, ${plural(stats.reviews, 'Abfrage', 'Abfragen')} gespeichert.</p>
        <p class="muted" id="persist-info"></p>
      </section>
      <p class="muted center">Lernkiste ${APP_VERSION} · kostenlos und ohne Konto</p>`,
  });
  const form = $('#settings-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = Math.max(0, Math.min(9999, parseInt(form.elements.newPerDay.value, 10) || 0));
    await store.saveSettings({ retention: Number(form.elements.retention.value) / 100, defaultNewPerDay: n });
    toast('Gespeichert');
  });
  navigator.storage?.persisted?.().then((p) => {
    const el = document.getElementById('persist-info');
    if (el) el.textContent = p ? 'Der Browser hat zugesagt, deine Daten dauerhaft zu behalten.' : 'Tipp: Installiere die App auf dem Home-Bildschirm und erstelle regelmäßig eine Sicherung, damit nichts verloren geht.';
  });
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

app.addEventListener('click', (e) => {
  const rate = e.target.closest('[data-rate]');
  if (rate) {
    doAnswer(Number(rate.dataset.rate));
    return;
  }
  const el = e.target.closest('[data-act]');
  if (!el || !app.contains(el)) return;
  const fn = actions[el.dataset.act];
  if (fn) {
    e.preventDefault();
    Promise.resolve(fn(el, e)).catch((err) => {
      console.error(err);
      toast('Da ist etwas schiefgelaufen: ' + err.message);
    });
  }
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if (!parseRoute().parts.length) render();
});

async function init() {
  try {
    await store.load();
  } catch (err) {
    console.error(err);
    app.innerHTML = `<main class="content"><div class="empty"><h2>Speicher nicht verfügbar</h2>
      <p>Lernkiste kann in diesem Browser nichts speichern. Das passiert zum Beispiel im privaten Modus. Öffne die Seite bitte in einem normalen Browserfenster.</p>
      <p class="muted">${esc(err.message)}</p></div></main>`;
    return;
  }
  window.addEventListener('hashchange', () => {
    render();
    window.scrollTo(0, 0);
  });
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', () => {
    // Nach längerer Pause (z. B. am nächsten Tag) Zahlen aktualisieren
    if (document.visibilityState === 'visible' && !document.querySelector('dialog[open]') && !app.querySelector('form')) render();
  });
  render();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline-Modus nicht verfügbar', err));
  }
}

init();
