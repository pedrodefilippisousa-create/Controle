import { html, useDB, focusMonth, Progress, Dot, Empty, openSheet, Icon } from '../ui.js';
import { budgetUsage, goalPlan, byId, history } from '../calc.js';
import { money, monthLabel } from '../format.js';
import { BudgetForm, GoalForm, GoalDepositForm } from '../forms.js';

export function Plan() {
  const db = useDB();
  const key = focusMonth.use();
  const base = db.settings.base;
  const cats = byId(db.categories);
  const usage = budgetUsage(db, key);
  const totalLimit = usage.reduce((s, b) => s + b.limit, 0);
  const totalSpent = usage.reduce((s, b) => s + b.spent, 0);
  // Só meses com movimento: antes de começar a usar o app não houve sobra nenhuma.
  const recent = history(db, key, 3).filter(h => h.renda || h.gastos);
  const avgSobra = recent.length ? recent.reduce((s, h) => s + h.sobra, 0) / recent.length : 0;
  const monthlyNeeded = db.goals.reduce((s, g) => s + (goalPlan(g).monthly || 0), 0);

  return html`<div class="page">
    <header class="page-head"><h1>Planejamento</h1></header>
    <div class="grid">
      <section class="panel">
        <header class="panel-head"><h2>Limites de gasto em ${monthLabel(key)}</h2><button class="btn sm" onClick=${() => openSheet(BudgetForm)}>${Icon('plus', 16)} Limite</button></header>
        ${usage.length === 0 ? html`<${Empty} title="Sem limites definidos" text="Defina quanto quer gastar por mês em cada categoria (ex.: R$ 400 em lazer) e acompanhe aqui." />` : html`
          <ul class="budgets">${usage.sort((a, b) => b.ratio - a.ratio).map(b => html`<li key=${b.id}>
            <button class="budget-btn" onClick=${() => openSheet(BudgetForm, { budget: b })}>
              <div class="budget-line"><span><${Dot} color=${cats[b.catId]?.color} /> ${cats[b.catId]?.name || 'Categoria excluída'}</span>
                <span class=${b.ratio > 1 ? 'neg' : 'muted'}>${money(b.spent, base)} de ${money(b.limit, base)}</span></div>
              <${Progress} ratio=${b.ratio} color=${cats[b.catId]?.color} label=${cats[b.catId]?.name} />
              <span class="muted small">${b.ratio > 1 ? `Passou ${money(b.spent - b.limit, base)} do limite` : `Restam ${money(b.limit - b.spent, base)}`}</span>
            </button></li>`)}</ul>
          <div class="sum-line"><span>Total dos limites</span><b>${money(totalSpent, base)} de ${money(totalLimit, base)}</b></div>`}
      </section>

      <section class="panel">
        <header class="panel-head"><h2>Metas</h2><button class="btn sm" onClick=${() => openSheet(GoalForm)}>${Icon('plus', 16)} Meta</button></header>
        ${db.goals.length === 0 ? html`<${Empty} title="Nenhuma meta" text="Reserva de emergência, viagem, intercâmbio. O app calcula quanto guardar por mês para chegar lá." />` : html`
          <ul class="goals">${db.goals.map(g => {
            const p = goalPlan(g);
            const ratio = g.target ? (g.saved || 0) / g.target : 0;
            return html`<li key=${g.id} class="goal">
              <div class="goal-top">
                <button class="goal-name" onClick=${() => openSheet(GoalForm, { goal: g })}>${g.name}</button>
                <button class="btn sm" onClick=${() => openSheet(GoalDepositForm, { goal: g })}>Guardar</button>
              </div>
              <${Progress} ratio=${ratio} color=${g.color} label=${g.name} />
              <div class="goal-meta">
                <span><b>${money(g.saved || 0, base)}</b> de ${money(g.target, base)} (${Math.round(ratio * 100)}%)</span>
                <span class="muted">${ratio >= 1 ? 'Meta atingida' : p.monthly ? `${money(p.monthly, base)}/mês até ${monthLabel(g.deadline)}` : ''}</span>
              </div>
            </li>`;
          })}</ul>
          ${monthlyNeeded > 0 && html`<p class=${'callout' + (monthlyNeeded > avgSobra ? ' warn' : '')}>
            Suas metas pedem <b>${money(monthlyNeeded, base)}</b> por mês. ${recent.length > 1 ? `Nos últimos ${recent.length} meses, sobrou em média` : 'No último mês, o resultado foi'} <b>${money(avgSobra, base)}</b>${monthlyNeeded > avgSobra ? ', então no ritmo atual não dá para cumprir todas no prazo.' : '.'}
          </p>`}`}
      </section>
    </div>
  </div>`;
}
