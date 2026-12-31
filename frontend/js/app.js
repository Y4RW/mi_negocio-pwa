import { readLocalState, mutate, syncWithServer, subscribeRealtime } from './api.js';
import {
  renderDashboard, renderInventario, renderWhatsApp, renderCuentas, renderSubModule, mxn, esc
} from './ui.js';

let appState = { products: [], customers: [], orders: [], transactions: [], stockChecks: [], pendingCount: 0 };
const uiState = { view: 'dashboard', invSearch: '', invFilter: 'todos', waTab: 'nuevo', custSearch: '' };

const mainEl = document.getElementById('app-main');
const modalEl = document.getElementById('modal-root');
const syncPill = document.getElementById('sync-pill');
const toastEl = document.getElementById('toast');

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toastEl.hidden = true; }, 2400);
}

function updateSyncBadge() {
  if (!navigator.onLine) {
    syncPill.textContent = `Sin internet (${appState.pendingCount})`;
    syncPill.className = 'inline-flex items-center px-2 py-0.5 rounded-full text-[12px] bg-light-secondary text-light-on-secondary font-semibold';
  } else if (appState.pendingCount > 0) {
    syncPill.textContent = `Sincronizando (${appState.pendingCount})...`;
    syncPill.className = 'inline-flex items-center px-2 py-0.5 rounded-full text-[12px] bg-light-surface-container text-light-secondary font-semibold';
  } else {
    syncPill.textContent = 'Sincronizado';
    syncPill.className = 'inline-flex items-center px-2 py-0.5 rounded-full text-[12px] bg-light-surface-container text-light-tertiary font-semibold';
  }
}

function render() {
  // Update date
  document.getElementById('header-date').textContent = new Date().toLocaleDateString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'short'
  });

  // Render active view
  if (uiState.view === 'dashboard') mainEl.innerHTML = renderDashboard(appState);
  else if (uiState.view === 'inventario') mainEl.innerHTML = renderInventario(appState, uiState);
  else if (uiState.view === 'whatsapp') mainEl.innerHTML = renderWhatsApp(appState, uiState);
  else if (uiState.view === 'cuentas') mainEl.innerHTML = renderCuentas(appState, uiState);
  else mainEl.innerHTML = renderSubModule(uiState.view, appState);

  // Highlight active bottom nav tab
  document.querySelectorAll('#bottom-nav .nav-tab').forEach(btn => {
    const active = btn.dataset.nav === uiState.view;
    btn.className = active
      ? 'nav-tab flex flex-col items-center justify-center gap-gutter-xs min-h-[64px] py-gutter-sm bg-light-surface-container-low text-light-primary border-t-2 border-light-primary font-headline'
      : 'nav-tab flex flex-col items-center justify-center gap-gutter-xs min-h-[64px] py-gutter-sm text-light-on-surface-variant font-body';
  });

  updateSyncBadge();
}

function openModal(html) {
  modalEl.innerHTML = `
    <div class="w-full max-w-lg bg-light-surface-container-lowest rounded-xl p-gutter-xl border border-light-outline-variant max-h-[90vh] overflow-y-auto flex flex-col gap-gutter-md">
      ${html}
    </div>
  `;
  modalEl.hidden = false;
}

function closeModal() {
  modalEl.hidden = true;
  modalEl.innerHTML = '';
}

function openVentaRapidaModal() {
  const available = appState.products.filter(p => p.stock > 0);
  openModal(`
    <div class="flex items-center justify-between">
      <h3 class="font-headline text-headline-md">Venta rápida</h3>
      <button type="button" data-close-modal class="w-10 h-10 rounded-md bg-light-surface-container">✕</button>
    </div>
    <form id="form-pos" class="flex flex-col gap-gutter-md">
      <label class="flex flex-col gap-1">
        <span class="text-label-md">Producto</span>
        <select name="productId" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
          ${available.map(p => `<option value="${esc(p.id)}">${esc(p.name)} — ${mxn(p.sell_price)} (Disp: ${p.stock})</option>`).join('')}
        </select>
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-label-md">Cantidad</span>
        <input name="qty" type="number" min="1" value="1" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant font-mono text-mono-lg">
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-label-md">Forma de pago</span>
        <select name="paymentMethod" id="pos-payment" class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
          <option value="efectivo">Efectivo</option>
          <option value="tarjeta">Tarjeta / Transferencia</option>
          <option value="fiado">Cargar a Fiado</option>
        </select>
      </label>
      <label id="pos-customer-wrap" hidden class="flex flex-col gap-1">
        <span class="text-label-md">Cliente de fiado</span>
        <select name="customerId" class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
          ${appState.customers.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (Saldo: ${mxn(c.balance)})</option>`).join('')}
        </select>
      </label>
      <button type="submit" class="min-h-[54px] rounded-md bg-light-primary text-light-on-primary font-headline text-label-lg">Registrar venta</button>
    </form>
  `);
}

// Global Click Delegation
document.addEventListener('click', async e => {
  const navBtn = e.target.closest('[data-nav]');
  if (navBtn) {
    uiState.view = navBtn.dataset.nav;
    render();
    return;
  }

  if (e.target.closest('#btn-venta-rapida')) {
    openVentaRapidaModal();
    return;
  }

  if (e.target.closest('[data-close-modal]') || e.target === modalEl) {
    closeModal();
    return;
  }

  const filterBtn = e.target.closest('[data-inv-filter]');
  if (filterBtn) {
    uiState.invFilter = filterBtn.dataset.invFilter;
    render();
    return;
  }

  const waBtn = e.target.closest('[data-wa-tab]');
  if (waBtn) {
    uiState.waTab = waBtn.dataset.waTab;
    render();
    return;
  }

  const stockBtn = e.target.closest('[data-stock-delta]');
  if (stockBtn) {
    appState = await mutate('ADJUST_STOCK', {
      productId: stockBtn.dataset.id,
      delta: Number(stockBtn.dataset.stockDelta)
    });
    render();
    return;
  }

  const ordBtn = e.target.closest('[data-order-status]');
  if (ordBtn) {
    appState = await mutate('UPDATE_ORDER_STATUS', {
      orderId: ordBtn.dataset.id,
      status: ordBtn.dataset.orderStatus
    });
    showToast('Pedido actualizado');
    render();
    return;
  }

  const actionBtn = e.target.closest('[data-action]');
  if (!actionBtn) return;

  const act = actionBtn.dataset.action;
  if (act === 'open-new-product') {
    openModal(`
      <h3 class="font-headline text-headline-md">Agregar producto</h3>
      <form id="form-new-product" class="flex flex-col gap-gutter-md">
        <input name="name" placeholder="Nombre del producto" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
        <input name="category" placeholder="Categoría (ej. Lácteos, Bebidas)" value="Despensa" class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
        <div class="grid grid-cols-2 gap-gutter-sm">
          <input name="cost_price" type="number" step="0.50" placeholder="Costo $" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
          <input name="sell_price" type="number" step="0.50" placeholder="Venta $" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
        </div>
        <div class="grid grid-cols-2 gap-gutter-sm">
          <input name="stock" type="number" min="0" placeholder="Existencia inicial" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
          <input name="min_stock" type="number" min="1" value="5" placeholder="Stock mínimo" class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
        </div>
        <button type="submit" class="min-h-[52px] rounded-md bg-light-primary text-light-on-primary font-headline text-label-lg">Guardar producto</button>
      </form>
    `);
  } else if (act === 'open-new-customer') {
    openModal(`
      <h3 class="font-headline text-headline-md">Nueva cuenta de fiado</h3>
      <form id="form-new-customer" class="flex flex-col gap-gutter-md">
        <input name="name" placeholder="Nombre del cliente" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
        <input name="phone" placeholder="WhatsApp (ej. 5255...)" class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
        <input name="credit_limit" type="number" value="1000" placeholder="Límite de crédito $" class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
        <button type="submit" class="min-h-[52px] rounded-md bg-light-primary text-light-on-primary font-headline text-label-lg">Crear cuenta</button>
      </form>
    `);
  } else if (act === 'open-fiado' || act === 'open-abono') {
    const cust = appState.customers.find(c => c.id === actionBtn.dataset.id);
    if (!cust) return;
    const isFiado = act === 'open-fiado';
    openModal(`
      <h3 class="font-headline text-headline-md">${isFiado ? 'Anotar fiado' : 'Registrar abono'} — ${esc(cust.name)}</h3>
      <p class="text-body-md text-light-on-surface-variant">Saldo actual: <strong class="font-mono">${mxn(cust.balance)}</strong></p>
      <form id="form-ledger" data-type="${isFiado ? 'FIADO_ENTRY' : 'ABONO_ENTRY'}" data-cust-id="${esc(cust.id)}" class="flex flex-col gap-gutter-md">
        <input name="amount" type="number" step="0.50" min="1" placeholder="Monto $" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant font-mono text-mono-lg">
        <input name="description" placeholder="Nota (ej. Despensa del día)" class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
        <button type="submit" class="min-h-[52px] rounded-md bg-light-primary text-light-on-primary font-headline text-label-lg">Confirmar</button>
      </form>
    `);
  } else if (act === 'open-expense') {
    openModal(`
      <h3 class="font-headline text-headline-md">Registrar gasto o surtido</h3>
      <form id="form-expense" class="flex flex-col gap-gutter-md">
        <select name="type" class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
          <option value="surtido">Surtido de proveedor</option>
          <option value="gasto">Gasto operativo (luz, bolsas, etc.)</option>
        </select>
        <input name="description" placeholder="Concepto" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant">
        <input name="amount" type="number" step="0.50" min="1" placeholder="Monto $" required class="min-h-[48px] rounded-md border-2 border-light-outline-variant font-mono text-mono-lg">
        <button type="submit" class="min-h-[52px] rounded-md bg-light-secondary text-light-on-secondary font-headline text-label-lg">Guardar salida</button>
      </form>
    `);
  }
});

// Input & Select Listeners
document.addEventListener('input', e => {
  if (e.target.id === 'inv-search') {
    uiState.invSearch = e.target.value;
    render();
    const inp = document.getElementById('inv-search');
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  } else if (e.target.id === 'cust-search') {
    uiState.custSearch = e.target.value;
    render();
    const inp = document.getElementById('cust-search');
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'pos-payment') {
    document.getElementById('pos-customer-wrap').hidden = e.target.value !== 'fiado';
  }
});

// Form Submissions
document.addEventListener('submit', async e => {
  e.preventDefault();
  const fd = new FormData(e.target);

  if (e.target.id === 'form-pos') {
    const productId = fd.get('productId');
    const qty = Number(fd.get('qty'));
    const paymentMethod = fd.get('paymentMethod');
    const customerId = paymentMethod === 'fiado' ? fd.get('customerId') : null;
    const prod = appState.products.find(p => p.id === productId);
    if (!prod) return;

    appState = await mutate('RECORD_SALE', {
      items: [{ productId, qty }],
      total: Number((prod.sell_price * qty).toFixed(2)),
      costTotal: Number((prod.cost_price * qty).toFixed(2)),
      paymentMethod,
      customerId,
      description: `${qty}x ${prod.name}`
    });
    closeModal();
    showToast(`Venta registrada: ${mxn(prod.sell_price * qty)}`);
    render();
  } else if (e.target.id === 'form-new-product') {
    appState = await mutate('CREATE_PRODUCT', {
      name: fd.get('name'),
      category: fd.get('category'),
      cost_price: Number(fd.get('cost_price')),
      sell_price: Number(fd.get('sell_price')),
      stock: Number(fd.get('stock')),
      min_stock: Number(fd.get('min_stock')),
      unit: 'pza'
    });
    closeModal();
    showToast('Producto agregado');
    render();
  } else if (e.target.id === 'form-new-customer') {
    appState = await mutate('CREATE_CUSTOMER', {
      name: fd.get('name'),
      phone: fd.get('phone'),
      credit_limit: Number(fd.get('credit_limit'))
    });
    closeModal();
    showToast('Cliente registrado');
    render();
  } else if (e.target.id === 'form-ledger') {
    appState = await mutate(e.target.dataset.type, {
      customerId: e.target.dataset.custId,
      amount: Number(fd.get('amount')),
      description: fd.get('description') || (e.target.dataset.type === 'FIADO_ENTRY' ? 'Fiado en mostrador' : 'Abono en efectivo')
    });
    closeModal();
    showToast('Movimiento guardado');
    render();
  } else if (e.target.id === 'form-expense') {
    appState = await mutate('RECORD_EXPENSE', {
      type: fd.get('type'),
      description: fd.get('description'),
      amount: Number(fd.get('amount'))
    });
    closeModal();
    showToast('Salida registrada');
    render();
  } else if (e.target.id === 'form-stock-diario') {
    const counts = appState.products.map(p => ({
      productId: p.id,
      actualStock: Number(fd.get(`count_${p.id}`))
    }));
    appState = await mutate('SAVE_DAILY_COUNT', {
      check_date: new Date().toISOString().slice(0, 10),
      counts
    });
    showToast('Conteo físico guardado');
    uiState.view = 'dashboard';
    render();
  }
});

// Boot + Service Worker + Online/Offline Sync Listeners
async function boot() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(console.error);
  }

  // 1. Render immediately from IndexedDB (instant offline boot)
  appState = await readLocalState();
  render();

  // 2. Sync with backend if online
  try {
    await syncWithServer();
    subscribeRealtime(async () => {
  await syncWithServer();
  appState = await readLocalState();
  render();
});
    appState = await readLocalState();
    render();
  } catch {
    updateSyncBadge();
  }

  window.addEventListener('online', async () => {
    updateSyncBadge();
    try {
      await syncWithServer();
      appState = await readLocalState();
      showToast('Cambios sincronizados con el servidor');
      render();
    } catch {
      updateSyncBadge();
    }
  });

  window.addEventListener('offline', updateSyncBadge);
}

boot();