export const mxn = n =>
  new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(Number(n) || 0);

export const esc = s =>
  String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));

export function computeMetrics(state) {
  const sales = state.transactions.filter(t => t.type === 'venta');
  const expenses = state.transactions.filter(t => t.type === 'gasto' || t.type === 'surtido');
  const abonos = state.transactions.filter(t => t.type === 'abono');

  const totalSales = sales.reduce((a, t) => a + Number(t.amount), 0);
  const totalCost = sales.reduce((a, t) => a + Number(t.cost_amount || 0), 0);
  const totalExpenses = expenses.reduce((a, t) => a + Number(t.amount), 0);
  const totalAbonos = abonos.reduce((a, t) => a + Number(t.amount), 0);
  const netProfit = totalSales - totalCost;
  const margin = totalSales > 0 ? (netProfit / totalSales) * 100 : 0;

  const lowStock = state.products.filter(p => p.stock > 0 && p.stock <= p.min_stock).length;
  const outStock = state.products.filter(p => p.stock === 0).length;
  const pendingOrders = state.orders.filter(o => o.status === 'nuevo').length;
  const totalReceivable = state.customers.reduce((a, c) => a + Number(c.balance), 0);
  const inventoryValue = state.products.reduce((a, p) => a + p.stock * p.cost_price, 0);
  const cashBalance = Math.max(0, totalSales + totalAbonos - totalExpenses);

  return {
    totalSales, totalCost, totalExpenses, totalAbonos, netProfit, margin,
    lowStock, outStock, pendingOrders, totalReceivable, inventoryValue, cashBalance,
    ticketCount: sales.length
  };
}

export function renderDashboard(state) {
  const m = computeMetrics(state);
  const maxBar = Math.max(m.totalSales, m.totalExpenses, 1);
  const incomePct = Math.min(100, Math.round((m.totalSales / maxBar) * 100));
  const expensePct = Math.min(100, Math.round((m.totalExpenses / maxBar) * 100));

  return `
    <section class="flex flex-col gap-gutter-md">
      <div class="flex items-center justify-between gap-gutter-sm">
        <h2 class="font-headline text-headline-md">Resumen de hoy</h2>
        <span class="inline-flex items-center px-gutter-md py-gutter-xs rounded-full bg-light-tertiary text-light-on-tertiary text-label-md">Caja abierta</span>
      </div>

      <article class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-lg">
        <div class="grid grid-cols-2 gap-gutter-lg">
          <div class="flex flex-col gap-gutter-xs">
            <span class="text-label-md text-light-on-surface-variant">Ventas de hoy</span>
            <span class="font-mono text-headline-lg tabular-nums">${mxn(m.totalSales)}</span>
            <span class="text-label-md text-light-tertiary">${m.ticketCount} movimientos</span>
          </div>
          <div class="flex flex-col gap-gutter-xs">
            <span class="text-label-md text-light-on-surface-variant">Ganancia neta</span>
            <span class="font-mono text-headline-lg text-light-tertiary tabular-nums">${m.netProfit >= 0 ? '+' : ''}${mxn(m.netProfit)}</span>
            <span class="text-label-md text-light-on-surface-variant">Margen ${m.margin.toFixed(1)}%</span>
          </div>
        </div>

        <div class="pt-gutter-md border-t border-light-outline-variant flex flex-col gap-gutter-sm">
          <div class="flex items-center justify-between">
            <span class="text-body-md">Ingresos</span>
            <span class="font-mono text-mono-md text-light-tertiary tabular-nums">${mxn(m.totalSales)}</span>
          </div>
          <div class="w-full h-3.5 rounded-full bg-light-surface-container overflow-hidden">
            <div class="h-full rounded-full bg-light-primary" style="width:${incomePct}%"></div>
          </div>

          <div class="flex items-center justify-between pt-gutter-xs">
            <span class="text-body-md">Gastos y surtido</span>
            <span class="font-mono text-mono-md text-light-secondary tabular-nums">${mxn(m.totalExpenses)}</span>
          </div>
          <div class="w-full h-3.5 rounded-full bg-light-surface-container overflow-hidden">
            <div class="h-full rounded-full bg-light-secondary" style="width:${expensePct}%"></div>
          </div>
        </div>
      </article>
    </section>

    <section class="flex flex-col gap-gutter-md">
      <h2 class="font-headline text-headline-md">Módulos de la tienda</h2>
      <div class="grid grid-cols-2 md:grid-cols-3 gap-gutter-md items-stretch">
        <button data-nav="inventario" class="text-left h-full bg-light-surface-container-lowest border-2 border-light-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md min-h-[144px] active:scale-[0.98] transition-transform duration-tap-feedback">
          <div class="flex items-center justify-between">
            <span class="inline-flex items-center justify-center w-12 h-12 rounded-md bg-light-surface-container text-light-primary">
              <span class="material-symbols-outlined text-[28px]">inventory_2</span>
            </span>
            ${m.lowStock + m.outStock > 0 ? `<span class="px-gutter-sm py-gutter-xs rounded-full bg-light-secondary text-light-on-secondary font-mono text-mono-md">${m.lowStock + m.outStock}</span>` : ''}
          </div>
          <div>
            <h3 class="font-headline text-title-lg">Inventario</h3>
            <p class="text-body-md text-light-on-surface-variant">${m.lowStock} bajos • ${m.outStock} agotados</p>
          </div>
        </button>

        <button data-nav="whatsapp" class="text-left h-full bg-light-surface-container-lowest border-2 ${m.pendingOrders > 0 ? 'border-light-secondary' : 'border-light-outline-variant'} rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md min-h-[144px] active:scale-[0.98] transition-transform duration-tap-feedback">
          <div class="flex items-center justify-between">
            <span class="inline-flex items-center justify-center w-12 h-12 rounded-md bg-light-surface-container text-light-tertiary">
              <span class="material-symbols-outlined text-[28px]">chat</span>
            </span>
            ${m.pendingOrders > 0 ? `<span class="inline-flex items-center justify-center min-w-[32px] h-8 px-gutter-sm rounded-full bg-light-secondary text-light-on-secondary font-mono text-mono-md">${m.pendingOrders}</span>` : ''}
          </div>
          <div>
            <h3 class="font-headline text-title-lg">Pedidos WhatsApp</h3>
            <p class="text-body-md ${m.pendingOrders > 0 ? 'text-light-secondary' : 'text-light-on-surface-variant'}">${m.pendingOrders} por preparar</p>
          </div>
        </button>

        <button data-nav="cuentas" class="text-left h-full bg-light-surface-container-lowest border-2 border-light-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md min-h-[144px] active:scale-[0.98] transition-transform duration-tap-feedback">
          <span class="inline-flex items-center justify-center w-12 h-12 rounded-md bg-light-surface-container text-light-primary">
            <span class="material-symbols-outlined text-[28px]">receipt_long</span>
          </span>
          <div>
            <h3 class="font-headline text-title-lg">Cuentas / Fiado</h3>
            <p class="font-mono text-mono-md text-light-on-surface-variant tabular-nums">${mxn(m.totalReceivable)}</p>
          </div>
        </button>

        <button data-nav="stock-diario" class="text-left h-full bg-light-surface-container-lowest border-2 border-light-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md min-h-[144px] active:scale-[0.98] transition-transform duration-tap-feedback">
          <span class="inline-flex items-center justify-center w-12 h-12 rounded-md bg-light-surface-container text-light-tertiary">
            <span class="material-symbols-outlined text-[28px]">fact_check</span>
          </span>
          <div>
            <h3 class="font-headline text-title-lg">Stock diario</h3>
            <p class="text-body-md text-light-on-surface-variant">Conteo físico</p>
          </div>
        </button>

        <button data-nav="ganancias" class="text-left h-full bg-light-surface-container-lowest border-2 border-light-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md min-h-[144px] active:scale-[0.98] transition-transform duration-tap-feedback">
          <span class="inline-flex items-center justify-center w-12 h-12 rounded-md bg-light-surface-container text-light-tertiary">
            <span class="material-symbols-outlined text-[28px]">trending_up</span>
          </span>
          <div>
            <h3 class="font-headline text-title-lg">Ganancias y pérdidas</h3>
            <p class="font-mono text-mono-md text-light-tertiary tabular-nums">+${mxn(m.netProfit)}</p>
          </div>
        </button>

        <button data-nav="balance" class="text-left h-full bg-light-surface-container-lowest border-2 border-light-outline-variant rounded-lg p-gutter-lg flex flex-col justify-between gap-gutter-md min-h-[144px] active:scale-[0.98] transition-transform duration-tap-feedback">
          <span class="inline-flex items-center justify-center w-12 h-12 rounded-md bg-light-surface-container text-light-primary">
            <span class="material-symbols-outlined text-[28px]">account_balance_wallet</span>
          </span>
          <div>
            <h3 class="font-headline text-title-lg">Balance</h3>
            <p class="font-mono text-mono-md text-light-on-surface-variant tabular-nums">${mxn(m.cashBalance + m.inventoryValue + m.totalReceivable)}</p>
          </div>
        </button>

        <button data-nav="contabilidad" class="text-left col-span-2 md:col-span-3 bg-light-surface-container-lowest border-2 border-light-outline-variant rounded-lg p-gutter-lg flex items-center justify-between gap-gutter-md min-h-[88px] active:scale-[0.98] transition-transform duration-tap-feedback">
          <div class="flex items-center gap-gutter-md">
            <span class="inline-flex items-center justify-center w-12 h-12 rounded-md bg-light-surface-container text-light-primary">
              <span class="material-symbols-outlined text-[28px]">calculate</span>
            </span>
            <div>
              <h3 class="font-headline text-title-lg">Contabilidad básica</h3>
              <p class="text-body-md text-light-on-surface-variant">Corte de caja, entradas y salidas</p>
            </div>
          </div>
          <span class="material-symbols-outlined text-[28px] text-light-on-surface-variant">chevron_right</span>
        </button>
      </div>
    </section>
  `;
}

export function renderInventario(state, uiState) {
  const q = (uiState.invSearch || '').toLowerCase().trim();
  const filter = uiState.invFilter || 'todos';
  const lowCount = state.products.filter(p => p.stock > 0 && p.stock <= p.min_stock).length;
  const outCount = state.products.filter(p => p.stock === 0).length;

  const filtered = state.products.filter(p => {
    const matchesQ = !q || p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q);
    const matchesF =
      filter === 'todos' ||
      (filter === 'bajo' && p.stock > 0 && p.stock <= p.min_stock) ||
      (filter === 'agotado' && p.stock === 0);
    return matchesQ && matchesF;
  });

  const pillCls = active => active
    ? 'bg-light-primary text-light-on-primary'
    : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface';

  return `
    <div class="flex items-center justify-between gap-gutter-md">
      <div>
        <h2 class="font-headline text-headline-lg">Inventario</h2>
        <p class="text-body-md text-light-on-surface-variant">${state.products.length} productos registrados</p>
      </div>
      <button type="button" data-action="open-new-product" class="inline-flex items-center gap-gutter-xs min-h-[52px] px-gutter-lg rounded-md bg-light-primary text-light-on-primary font-headline text-label-lg active:scale-[0.98]">
        <span class="material-symbols-outlined text-[22px]">add_circle</span>
        <span>Nuevo</span>
      </button>
    </div>

    <div class="relative flex items-center">
      <span class="material-symbols-outlined text-[24px] text-light-on-surface-variant absolute left-gutter-lg pointer-events-none">search</span>
      <input id="inv-search" type="search" value="${esc(uiState.invSearch || '')}" placeholder="Buscar leche, huevo, refresco..." class="w-full min-h-[52px] pl-12 pr-gutter-lg rounded-md bg-light-surface-container-lowest border-2 border-light-outline-variant text-body-lg focus:border-light-primary focus:ring-0">
    </div>

    <div class="grid grid-cols-3 gap-gutter-sm">
      <button type="button" data-inv-filter="todos" class="min-h-[48px] px-gutter-sm rounded-md font-headline text-label-md ${pillCls(filter === 'todos')}">Todos (${state.products.length})</button>
      <button type="button" data-inv-filter="bajo" class="min-h-[48px] px-gutter-sm rounded-md font-headline text-label-md ${pillCls(filter === 'bajo')}">Bajos (${lowCount})</button>
      <button type="button" data-inv-filter="agotado" class="min-h-[48px] px-gutter-sm rounded-md font-headline text-label-md ${pillCls(filter === 'agotado')}">Agotados (${outCount})</button>
    </div>

    <section class="flex flex-col gap-gutter-md">
      ${filtered.map(p => {
        const badge = p.stock === 0
          ? `<span class="px-gutter-md py-gutter-xs rounded-full bg-light-error-container text-light-on-error-container text-label-md shrink-0">Agotado</span>`
          : p.stock <= p.min_stock
            ? `<span class="px-gutter-md py-gutter-xs rounded-full bg-light-secondary text-light-on-secondary text-label-md shrink-0">Stock bajo</span>`
            : `<span class="px-gutter-md py-gutter-xs rounded-full bg-light-tertiary text-light-on-tertiary text-label-md shrink-0">En existencia</span>`;

        return `
          <article class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
            <div class="flex items-start justify-between gap-gutter-md">
              <div>
                <h3 class="font-headline text-title-lg">${esc(p.name)}</h3>
                <p class="text-body-md text-light-on-surface-variant">${esc(p.category)} • Venta ${mxn(p.sell_price)}</p>
              </div>
              ${badge}
            </div>
            <div class="flex items-center justify-between pt-gutter-xs border-t border-light-outline-variant">
              <span class="text-body-md text-light-on-surface-variant">Existencia (${esc(p.unit)}):</span>
              <div class="flex items-center gap-gutter-md">
                <button type="button" data-stock-delta="-1" data-id="${esc(p.id)}" class="w-12 h-12 rounded-md bg-light-surface-container border border-light-outline-variant font-headline text-headline-md active:scale-[0.98]">-</button>
                <span class="font-mono text-mono-lg ${p.stock === 0 ? 'text-light-error' : ''} tabular-nums min-w-[44px] text-center">${p.stock}</span>
                <button type="button" data-stock-delta="1" data-id="${esc(p.id)}" class="w-12 h-12 rounded-md bg-light-primary text-light-on-primary font-headline text-headline-md active:scale-[0.98]">+</button>
              </div>
            </div>
          </article>
        `;
      }).join('') || `<p class="text-center text-light-on-surface-variant py-8">Sin productos en este filtro.</p>`}
    </section>
  `;
}

export function renderWhatsApp(state, uiState) {
  const tab = uiState.waTab || 'nuevo';
  const nuevos = state.orders.filter(o => o.status === 'nuevo');
  const listos = state.orders.filter(o => o.status === 'listo');
  const shown = tab === 'todos' ? state.orders : state.orders.filter(o => o.status === tab);

  const tabCls = active => active
    ? 'bg-light-primary text-light-on-primary'
    : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface';

  return `
    <div>
      <h2 class="font-headline text-headline-lg">Pedidos WhatsApp</h2>
      <p class="text-body-md text-light-on-surface-variant">${nuevos.length} pedidos nuevos esperando preparación</p>
    </div>

    <div class="grid grid-cols-3 gap-gutter-sm">
      <button type="button" data-wa-tab="nuevo" class="min-h-[48px] px-gutter-sm rounded-md font-headline text-label-md ${tabCls(tab === 'nuevo')}">Nuevos (${nuevos.length})</button>
      <button type="button" data-wa-tab="listo" class="min-h-[48px] px-gutter-sm rounded-md font-headline text-label-md ${tabCls(tab === 'listo')}">Listos (${listos.length})</button>
      <button type="button" data-wa-tab="todos" class="min-h-[48px] px-gutter-sm rounded-md font-headline text-label-md ${tabCls(tab === 'todos')}">Hoy (${state.orders.length})</button>
    </div>

    <section class="flex flex-col gap-gutter-md">
      ${shown.map(o => {
        const waMsg = encodeURIComponent(`¡Hola ${o.customer_name}! Tu pedido #${o.order_number} de Mi Negocio por ${mxn(o.total)} está ${o.status === 'listo' ? 'listo para entrega' : 'en preparación'}.`);
        const waLink = `https://wa.me/${(o.customer_phone || '').replace(/\D/g, '')}?text=${waMsg}`;
        const nextAction = o.status === 'nuevo'
          ? `<button type="button" data-order-status="listo" data-id="${esc(o.id)}" class="min-h-[52px] px-gutter-md rounded-md bg-light-primary text-light-on-primary font-headline text-label-lg">Marcar listo</button>`
          : o.status === 'listo'
            ? `<button type="button" data-order-status="entregado" data-id="${esc(o.id)}" class="min-h-[52px] px-gutter-md rounded-md bg-light-tertiary text-light-on-tertiary font-headline text-label-lg">Cobrar y entregar</button>`
            : `<span class="inline-flex items-center justify-center min-h-[52px] rounded-md bg-light-surface-container text-light-tertiary font-headline text-label-md">Entregado</span>`;

        return `
          <article class="bg-light-surface-container-lowest ${o.status === 'nuevo' ? 'border-2 border-light-secondary' : 'border border-light-outline-variant'} rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
            <header class="flex items-start justify-between gap-gutter-md">
              <div>
                <h3 class="font-headline text-title-lg">${esc(o.customer_name)}</h3>
                <p class="text-body-md text-light-on-surface-variant">Pedido #${o.order_number} • ${esc(o.delivery_info)}</p>
              </div>
              <span class="font-mono text-mono-lg tabular-nums shrink-0">${mxn(o.total)}</span>
            </header>
            <div class="bg-light-surface-container-low rounded-md p-gutter-md flex flex-col gap-gutter-xs">
              ${(o.items || []).map(it => `<p class="text-body-lg">• ${esc(it)}</p>`).join('')}
            </div>
            <footer class="grid grid-cols-2 gap-gutter-sm pt-gutter-xs">
              <a href="${waLink}" target="_blank" rel="noopener" class="inline-flex items-center justify-center gap-gutter-xs min-h-[52px] px-gutter-md rounded-md bg-light-surface-container-lowest text-light-primary border-2 border-light-primary font-headline text-label-lg">
                <span class="material-symbols-outlined text-[20px]">chat</span>
                <span>Responder</span>
              </a>
              ${nextAction}
            </footer>
          </article>
        `;
      }).join('') || `<p class="text-center text-light-on-surface-variant py-8">No hay pedidos en esta pestaña.</p>`}
    </section>
  `;
}

export function renderCuentas(state, uiState) {
  const m = computeMetrics(state);
  const q = (uiState.custSearch || '').toLowerCase().trim();
  const totalVol = m.totalReceivable + m.totalAbonos;
  const pct = totalVol > 0 ? Math.round((m.totalAbonos / totalVol) * 100) : 0;
  const filtered = state.customers.filter(c => !q || c.name.toLowerCase().includes(q));

  return `
    <div class="flex items-center justify-between gap-gutter-md">
      <div>
        <h2 class="font-headline text-headline-lg">Cuentas y fiado</h2>
        <p class="text-body-md text-light-on-surface-variant">${state.customers.filter(c => c.balance > 0).length} clientes con saldo activo</p>
      </div>
      <button type="button" data-action="open-new-customer" class="inline-flex items-center gap-gutter-xs min-h-[52px] px-gutter-lg rounded-md bg-light-primary text-light-on-primary font-headline text-label-lg">
        <span class="material-symbols-outlined text-[22px]">person_add</span>
        <span>Nueva</span>
      </button>
    </div>

    <article class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
      <div class="flex items-baseline justify-between">
        <span class="text-body-md text-light-on-surface-variant">Total por cobrar</span>
        <span class="font-mono text-headline-lg text-light-secondary tabular-nums">${mxn(m.totalReceivable)}</span>
      </div>
      <div class="flex flex-col gap-gutter-xs">
        <div class="flex items-center justify-between">
          <span class="text-label-md text-light-tertiary">Cobrado: ${mxn(m.totalAbonos)}</span>
          <span class="font-mono text-mono-md text-light-on-surface-variant tabular-nums">${pct}%</span>
        </div>
        <div class="w-full h-3.5 rounded-full bg-light-surface-container overflow-hidden">
          <div class="h-full rounded-full bg-light-tertiary" style="width:${pct}%"></div>
        </div>
      </div>
    </article>

    <div class="relative flex items-center">
      <span class="material-symbols-outlined text-[24px] text-light-on-surface-variant absolute left-gutter-lg pointer-events-none">search</span>
      <input id="cust-search" type="search" value="${esc(uiState.custSearch || '')}" placeholder="Buscar cliente por nombre..." class="w-full min-h-[52px] pl-12 pr-gutter-lg rounded-md bg-light-surface-container-lowest border-2 border-light-outline-variant text-body-lg focus:border-light-primary focus:ring-0">
    </div>

    <section class="flex flex-col gap-gutter-md">
      ${filtered.map(c => `
        <article class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
          <header class="flex items-start justify-between gap-gutter-md">
            <div>
              <h3 class="font-headline text-title-lg">${esc(c.name)}</h3>
              <p class="text-body-md text-light-on-surface-variant">${esc(c.last_activity)}${c.note ? ' • ' + esc(c.note) : ''}</p>
            </div>
            <span class="font-mono text-mono-lg ${c.balance > 0 ? 'text-light-secondary' : 'text-light-tertiary'} tabular-nums shrink-0">${mxn(c.balance)}</span>
          </header>
          <footer class="grid grid-cols-2 gap-gutter-sm pt-gutter-xs">
            <button type="button" data-action="open-fiado" data-id="${esc(c.id)}" class="min-h-[52px] px-gutter-md rounded-md bg-light-surface-container-lowest text-light-primary border-2 border-light-primary font-headline text-label-lg">Anotar fiado</button>
            <button type="button" data-action="open-abono" data-id="${esc(c.id)}" class="min-h-[52px] px-gutter-md rounded-md bg-light-primary text-light-on-primary font-headline text-label-lg">Registrar abono</button>
          </footer>
        </article>
      `).join('')}
    </section>
  `;
}

export function renderSubModule(view, state) {
  const m = computeMetrics(state);
  const backBtn = `<button type="button" data-nav="dashboard" class="inline-flex items-center gap-1 text-light-primary font-headline text-label-lg self-start"><span class="material-symbols-outlined">arrow_back</span> Volver al tablero</button>`;

  if (view === 'stock-diario') {
    return `
      ${backBtn}
      <h2 class="font-headline text-headline-lg">Stock diario</h2>
      <p class="text-body-md text-light-on-surface-variant">Ajusta el conteo físico real de mostrador y guarda el corte.</p>
      <form id="form-stock-diario" class="flex flex-col gap-gutter-md">
        ${state.products.map(p => `
          <div class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex items-center justify-between gap-gutter-md">
            <div>
              <p class="font-headline text-title-lg">${esc(p.name)}</p>
              <p class="text-label-md text-light-on-surface-variant">En sistema: ${p.stock} ${esc(p.unit)}</p>
            </div>
            <input type="number" min="0" name="count_${esc(p.id)}" value="${p.stock}" class="w-24 min-h-[48px] text-center font-mono text-mono-lg rounded-md border-2 border-light-outline-variant">
          </div>
        `).join('')}
        <button type="submit" class="min-h-[56px] rounded-md bg-light-primary text-light-on-primary font-headline text-label-lg">Guardar conteo de hoy</button>
      </form>
    `;
  }

  if (view === 'ganancias') {
    return `
      ${backBtn}
      <h2 class="font-headline text-headline-lg">Ganancias y pérdidas</h2>
      <article class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
        <div class="flex justify-between"><span class="text-body-lg">Ingresos por ventas</span><span class="font-mono text-mono-lg text-light-tertiary">${mxn(m.totalSales)}</span></div>
        <div class="flex justify-between"><span class="text-body-lg">Costo de mercancía vendida</span><span class="font-mono text-mono-lg text-light-secondary">-${mxn(m.totalCost)}</span></div>
        <div class="flex justify-between pt-gutter-md border-t border-light-outline-variant"><span class="font-headline text-title-lg">Utilidad bruta</span><span class="font-mono text-headline-md text-light-primary">${mxn(m.netProfit)}</span></div>
        <div class="flex justify-between"><span class="text-body-md text-light-on-surface-variant">Margen promedio</span><span class="font-mono text-mono-md">${m.margin.toFixed(1)}%</span></div>
      </article>
    `;
  }

  if (view === 'balance') {
    const totalAssets = m.cashBalance + m.inventoryValue + m.totalReceivable;
    return `
      ${backBtn}
      <h2 class="font-headline text-headline-lg">Balance general</h2>
      <article class="bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
        <div class="flex justify-between"><span class="text-body-lg">Efectivo en caja</span><span class="font-mono text-mono-lg">${mxn(m.cashBalance)}</span></div>
        <div class="flex justify-between"><span class="text-body-lg">Valor de inventario (al costo)</span><span class="font-mono text-mono-lg">${mxn(m.inventoryValue)}</span></div>
        <div class="flex justify-between"><span class="text-body-lg">Cuentas por cobrar (Fiado)</span><span class="font-mono text-mono-lg text-light-secondary">${mxn(m.totalReceivable)}</span></div>
        <div class="flex justify-between pt-gutter-md border-t border-light-outline-variant"><span class="font-headline text-title-lg">Activo total estimado</span><span class="font-mono text-headline-md text-light-primary">${mxn(totalAssets)}</span></div>
      </article>
    `;
  }

  // Contabilidad básica
  return `
    ${backBtn}
    <div class="flex items-center justify-between gap-gutter-md">
      <h2 class="font-headline text-headline-lg">Contabilidad básica</h2>
      <button type="button" data-action="open-expense" class="min-h-[48px] px-gutter-lg rounded-md bg-light-secondary text-light-on-secondary font-headline text-label-md">+ Gasto / Surtido</button>
    </div>
    <section class="flex flex-col gap-gutter-sm">
      ${state.transactions.slice(0, 30).map(t => {
        const isOut = t.type === 'gasto' || t.type === 'surtido';
        return `
          <div class="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex items-center justify-between gap-gutter-md">
            <div>
              <p class="font-headline text-body-lg">${esc(t.description)}</p>
              <p class="text-label-md text-light-on-surface-variant uppercase">${esc(t.type)} • ${new Date(t.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}</p>
            </div>
            <span class="font-mono text-mono-lg ${isOut ? 'text-light-error' : 'text-light-tertiary'} tabular-nums">${isOut ? '-' : '+'}${mxn(t.amount)}</span>
          </div>
        `;
      }).join('')}
    </section>
  `;
}