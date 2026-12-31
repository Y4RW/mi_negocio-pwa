import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const VERIFY_TOKEN = Deno.env.get('WHATSAPP_VERIFY_TOKEN') ?? 'mi_negocio_verify_2026';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);

  // 1. Meta WhatsApp Cloud API Verification Handshake
  if (req.method === 'GET') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');

    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
      return new Response(challenge, { status: 200 });
    }
    return new Response('Forbidden', { status: 403 });
  }

  // 2. Incoming Order Handler (Meta Cloud API or Direct JSON Test)
  if (req.method === 'POST') {
    try {
      const body = await req.json();
      const metaMsg = body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
      const metaContact = body?.entry?.[0]?.changes?.[0]?.value?.contacts?.[0];

      const customerName = metaContact?.profile?.name || body.customer_name || 'Cliente WhatsApp';
      const customerPhone = metaMsg?.from || body.customer_phone || '';
      const textBody: string = metaMsg?.text?.body || body.message || '';
      const items: string[] = Array.isArray(body.items)
        ? body.items
        : textBody.split('\n').map(s => s.trim()).filter(Boolean);
      const total = Number(body.total) || 0;
      const deliveryInfo = body.delivery_info || 'Confirmar entrega';

      if (items.length > 0) {
        const { data, error } = await supabase
          .from('whatsapp_orders')
          .insert({
            id: `ord-${Date.now()}`,
            customer_name: customerName,
            customer_phone: customerPhone,
            delivery_info: deliveryInfo,
            items,
            total,
            status: 'nuevo'
          })
          .select('order_number')
          .single();

        if (error) throw error;
        return Response.json({ ok: true, order_number: data.order_number }, { status: 200 });
      }

      return Response.json({ ok: true, ignored: true }, { status: 200 });
    } catch (err) {
      console.error('Webhook error:', err);
      return Response.json({ ok: false, error: 'Invalid payload' }, { status: 500 });
    }
  }

  return new Response('Method Not Allowed', { status: 405 });
});