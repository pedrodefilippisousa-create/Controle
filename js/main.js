import { html, useState, useEffect, useDB, focusMonth, SheetHost, ToastHost, openSheet, closeSheet, Sheet, Icon } from './ui.js';
import { render } from './vendor/preact-htm.js';
import { monthLabel, addMonthsKey, thisMonth } from './format.js';
import { init as initSync, getStatus, onStatus } from './sync.js';
import { TxForm } from './forms.js';
import { Home } from './views/home.js';
import { Transactions } from './views/transactions.js';
import { Wallet } from './views/wallet.js';
import { Recurring } from './views/recurring.js';
import { Plan } from './views/plan.js';
import { Invest } from './views/invest.js';
import { Report } from './views/report.js';
import { Settings } from './views/settings.js';

const ROUTES = {
  inicio: { label: 'Início', icon: 'home', View: Home, month: true },
  lancamentos: { label: 'Lançamentos', icon: 'list', View: Transactions, month: true },
  carteira: { label: 'Contas e cartões', short: 'Cartões', icon: 'card', View: Wallet },
  fixos: { label: 'Fixos', icon: 'repeat', View: Recurring },
  categorias: { label: 'Por categoria', icon: 'chart', View: Report, month: true },
  planejamento: { label: 'Planejamento', icon: 'target', View: Plan, month: true },
  investimentos: { label: 'Investimentos', icon: 'trend', View: Invest },
  ajustes: { label: 'Ajustes', icon: 'gear', View: Settings },
};
const MOBILE_MAIN = ['inicio', 'lancamentos', 'carteira'];

function parseHash() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { name: ROUTES[path] ? path : 'inicio', params: Object.fromEntries(new URLSearchParams(query)) };
}

function useRoute() {
  const [r, set] = useState(parseHash());
  useEffect(() => {
    const on = () => { set(parseHash()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return r;
}

function MonthSwitch() {
  const key = focusMonth.use();
  const now = thisMonth();
  return html`<div class="month-switch">
    <button class="icon-btn" onClick=${() => focusMonth.set(addMonthsKey(key, -1))} aria-label="Mês anterior">${Icon('left')}</button>
    <button class="month-label" onClick=${() => focusMonth.set(now)} title="Voltar para o mês atual">${monthLabel(key)}</button>
    <button class="icon-btn" onClick=${() => focusMonth.set(addMonthsKey(key, 1))} aria-label="Próximo mês">${Icon('right')}</button>
  </div>`;
}

function SyncDot() {
  const [st, set] = useState(getStatus());
  useEffect(() => onStatus(set), []);
  if (st.state === 'off') return null;
  const label = { idle: 'Sincronizado', syncing: 'Sincronizando', offline: 'Sem internet', error: 'Erro na sincronização', signedout: 'Não conectado' }[st.state];
  return html`<a href="#/ajustes" class=${'sync-dot s-' + st.state} title=${label} aria-label=${label}>${Icon('cloud', 18)}</a>`;
}

function MoreSheet({ close }) {
  return html`<${Sheet} title="Mais" close=${close}>
    <nav class="more-list">${Object.entries(ROUTES).filter(([k]) => !MOBILE_MAIN.includes(k)).map(([k, r]) => html`
      <a href=${'#/' + k} onClick=${close} key=${k}>${Icon(r.icon)}<span>${r.label}</span></a>`)}</nav>
  <//>`;
}

function App() {
  const db = useDB();
  const { name, params } = useRoute();
  const route = ROUTES[name];
  const theme = db.settings.theme;

  useEffect(() => {
    if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Atalho: tecla N abre novo lançamento (fora de campos de texto)
  useEffect(() => {
    const on = e => {
      if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && !document.querySelector('.sheet')) {
        e.preventDefault(); openSheet(TxForm);
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  return html`<div class="app">
    <aside class="rail">
      <a class="brand" href="#/inicio"><span class="brand-mark" aria-hidden="true"></span><span>Controle</span></a>
      <button class="btn primary new-btn" onClick=${() => openSheet(TxForm)}>${Icon('plus', 18)} Novo lançamento</button>
      <nav class="rail-nav">${Object.entries(ROUTES).map(([k, r]) => html`
        <a href=${'#/' + k} key=${k} class=${k === name ? 'on' : ''} aria-current=${k === name ? 'page' : undefined}>${Icon(r.icon)}<span>${r.label}</span></a>`)}</nav>
      <div class="rail-foot"><${SyncDot} /><span class="muted small">Atalho: N cria lançamento</span></div>
    </aside>

    <div class="main">
      <header class="topbar">
        <span class="topbar-title">${route.label}</span>
        ${route.month ? html`<${MonthSwitch} />` : html`<span></span>`}
        <div class="topbar-end"><${SyncDot} /></div>
      </header>
      <main id="content"><${route.View} params=${params} /></main>
    </div>

    <nav class="tabbar" aria-label="Navegação">
      ${MOBILE_MAIN.slice(0, 2).map(k => html`<a href=${'#/' + k} key=${k} class=${k === name ? 'on' : ''}>${Icon(ROUTES[k].icon, 22)}<span>${ROUTES[k].short || ROUTES[k].label}</span></a>`)}
      <button class="fab" onClick=${() => openSheet(TxForm)} aria-label="Novo lançamento">${Icon('plus', 26)}</button>
      <a href="#/carteira" class=${name === 'carteira' ? 'on' : ''}>${Icon('card', 22)}<span>Cartões</span></a>
      <button class=${!MOBILE_MAIN.includes(name) ? 'on' : ''} onClick=${() => openSheet(MoreSheet)}>${Icon('more', 22)}<span>Mais</span></button>
    </nav>

    <${SheetHost} />
    <${ToastHost} />
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));
initSync();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch(e => console.warn('SW', e));
}
