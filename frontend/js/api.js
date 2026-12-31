import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { getAll, putOne, deleteOne, replaceStore } from './db.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

function uid(prefix = 'id') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function readLocalState() {
  const [products, customers, orders, transactions, stockChecks, outbox] = await Promise.all([
    getAll('products'),
    getAll('customers'),
    getAll('orders'),
    getAll('transactions'),
    getAll('stockChecks'),
    getAll('outbox')
  ]);

  products.sort((a, b) => a.name.localeCompare(b.name, 'es-MX'));
  customers.sort((a, b) => Number(b.balance) - Number(a.balance));
  orders.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  transactions.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  return { products, customers, orders, transactions, stockChecks, pendingCount: outbox.length };
}

async function pullSnapshotFromSupabase() {
  const [prodRes, custRes, ordRes, txRes, chkRes] = await Promise.all([
    supabase.from('products').select('*').order('name', { ascending: true }),
    supabase.from('customers').select('*').order('balance', { ascending: false }),
    supabase.from('whatsapp_orders').select('*').order('created_at', { ascending: false }).limit(100),
    supabase.from('transactions').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('daily_stock_checks').select('*').order('created_at', { ascending: false }).limit(20)
  ]);

  if (prodRes.error) throw prodRes.error;
  if (custRes.error) throw custRes.error;
  if (ordRes.error) throw ordRes.error;
  if (txRes.error) throw txRes.error;

  await Promise.all([
    replaceStore('products', prodRes.data || []),
    replaceStore('customers', custRes.data || []),
    replaceStore('orders', ordRes.data || []),
    replaceStore('transactions', txRes.data || []),
    replaceStore('stockChecks', chkRes.data || [])
  ]);
}

async function applyLocalOptimistic(type, payload) {
  const now = new Date().toISOString();

  if (type === 'ADJUST_STOCK') {
    const products = await getAll('products');
    const prod = products.find(p => p.id === payload.productId);
    if (prod) {
      prod.stock = Math.max(0, Number(prod.stock) + Number(payload.delta));
      prod.updated_at = now;
      await putOne('products', prod);
    }
  } else if (type === 'CREATE_PRODUCT') {
    await putOne('products', { ...payload, updated_at: now });
  } else if (type === 'RECORD_SALE') {
    const products = await getAll('products');
    for (const item of payload.items || []) {
      const prod = products.find(p => p.id === item.productId);
      if (prod) {
        prod.stock = Math.max(0, Number(prod.stock) - Number(item.qty));
        await putOne('products', prod);
      }
    }
    await putOne('transactions', {
      id: payload.id, type: 'venta', description: payload.description,
      amount: payload.total, cost_amount: payload.costTotal,
      payment_method: payload.paymentMethod, customer_id: payload.customerId || null, created_at: now
    });
    if (payload.paymentMethod === 'fiado' && payload.customerId) {
      const customers = await getAll('customers');
      const cust = customers.find(c => c.id === payload.customerId);
      if (cust) {
        cust.balance = Number(cust.balance) + Number(payload.total);
        cust.last_activity = 'Último fiado: Hoy';
        await putOne('customers', cust);
      }
    }
  } else if (type === 'UPDATE_ORDER_STATUS') {
    const orders = await getAll('orders');
    const ord = orders.find(o => o.id === payload.orderId);
    if (ord) {
      ord.status = payload.status;
      ord.updated_at = now;
      await putOne('orders', ord);
      if (payload.status === 'entregado') {
        await putOne('transactions', {
          id: `tx-ord-${ord.id}`, type: 'venta',
          description: `Pedido WhatsApp #${ord.order_number} (${ord.customer_name})`,
          amount: Number(ord.total), cost_amount: Number((ord.total * 0.76).toFixed(2)),
          payment_method: 'efectivo', customer_id: null, created_at: now
        });
      }
    }
  } else if (type === 'CREATE_CUSTOMER') {
    await putOne('customers', { ...payload, balance: Number(payload.balance) || 0, last_activity: 'Cuenta creada hoy', updated_at: now });
  } else if (type === 'FIADO_ENTRY') {
    const customers = await getAll('customers');
    const cust = customers.find(c => c.id === payload.customerId);
    if (cust) {
      cust.balance = Number(cust.balance) + Number(payload.amount);
      cust.last_activity = 'Último fiado: Hoy';
      await putOne('customers', cust);
    }
    await putOne('transactions', {
      id: payload.id, type: 'fiado', description: payload.description,
      amount: Number(payload.amount), cost_amount: Number((payload.amount * 0.76).toFixed(2)),
      payment_method: 'fiado', customer_id: payload.customerId, created_at: now
    });
  } else if (type === 'ABONO_ENTRY') {
    const customers = await getAll('customers');
    const cust = customers.find(c => c.id === payload.customerId);
    if (cust) {
      cust.balance = Math.max(0, Number(cust.balance) - Number(payload.amount));
      cust.last_activity = 'Último abono: Hoy';
      await putOne('customers', cust);
    }
    await putOne('transactions', {
      id: payload.id, type: 'abono', description: payload.description,
      amount: Number(payload.amount), cost_amount: 0,
      payment_method: 'efectivo', customer_id: payload.customerId, created_at: now
    });
  } else if (type === 'RECORD_EXPENSE') {
    await putOne('transactions', {
      id: payload.id, type: payload.type, description: payload.description,
      amount: Number(payload.amount), cost_amount: 0,
      payment_method: 'efectivo', customer_id: null, created_at: now
    });
  } else if (type === 'SAVE_DAILY_COUNT') {
    const products = await getAll('products');
    for (const c of payload.counts || []) {
      const prod = products.find(p => p.id === c.productId);
      if (prod) {
        prod.stock = Math.max(0, Number(c.actualStock));
        await putOne('products', prod);
      }
    }
    await putOne('stockChecks', {
      id: payload.id, check_date: payload.check_date, notes: payload.notes,
      discrepancies: payload.counts, created_at: now
    });
  }
}

export async function mutate(type, payload) {
  const mutation = {
    id: uid('mut'),
    type,
    payload: { id: payload.id || uid('rec'), ...payload },
    timestamp: new Date().toISOString()
  };

  await applyLocalOptimistic(mutation.type, mutation.payload);
  await putOne('outbox', mutation);

  if (navigator.onLine) {
    syncWithServer().catch(() => {});
  }
  return readLocalState();
}

export async function syncWithServer() {
  if (!navigator.onLine) return { synced: false, offline: true };

  const outbox = await getAll('outbox');
  if (outbox.length > 0) {
    const { data, error } = await supabase.rpc('sync_mutations', { mutations: outbox });
    if (error) throw error;

    for (const id of data?.appliedIds || []) {
      await deleteOne('outbox', id);
    }
  }

  await pullSnapshotFromSupabase();
  return { synced: true };
}

// Live updates when a WhatsApp order or another device updates Supabase
export function subscribeRealtime(onRemoteChange) {
  return supabase
    .channel('mi-negocio-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_orders' }, onRemoteChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, onRemoteChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'customers' }, onRemoteChange)
    .subscribe();
}