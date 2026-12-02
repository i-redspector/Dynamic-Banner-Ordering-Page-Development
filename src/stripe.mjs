import { ValidationError } from './catalog.mjs';

const stripeCheckoutUrl = (url) => typeof url === 'string' && url.startsWith('https://checkout.stripe.com/');
const paymentError = () => new ValidationError('Payment service is unavailable. Please try again shortly.', 502);

export async function checkoutUrl(order, env, origin) {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) throw paymentError();
  const headers = { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY };
  if (order.stripe_id) {
    const response = await fetch('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(order.stripe_id), { headers });
    if (!response.ok) throw paymentError();
    const session = await response.json();
    if (session.status === 'open' && stripeCheckoutUrl(session.url)) return session.url;
    throw new ValidationError('This payment session has closed. Check your payment or start a new order.', 422);
  }
  const details = JSON.parse(order.details);
  const returnUrl = new URL('/', env.PUBLIC_ORIGIN || origin);
  returnUrl.searchParams.set('order', order.id);
  returnUrl.searchParams.set('receipt', order.checkout_key);
  const cancel = new URL('/?cancelled=1', returnUrl);
  const parameters = new URLSearchParams({
    mode: 'payment',
    success_url: returnUrl.href,
    cancel_url: cancel.href,
    client_reference_id: order.id,
    customer_email: details.email,
    'metadata[order_id]': order.id,
    'payment_method_types[0]': 'card',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(order.total),
    'line_items[0][price_data][product_data][name]': 'Custom vinyl banner order',
    'line_items[0][price_data][product_data][description]': details.quote.width + ' × ' + details.quote.height + ' m · ' + details.quote.material.name + ' · Qty ' + details.quote.quantity,
    'adaptive_pricing[enabled]': 'false',
  });
  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { ...headers, 'Idempotency-Key': 'bannerworks-' + order.id },
    body: parameters,
  });
  if (!response.ok) throw paymentError();
  const session = await response.json();
  if (!stripeCheckoutUrl(session.url)) throw paymentError();
  await env.DB.prepare('UPDATE orders SET stripe_id = ? WHERE id = ? AND (stripe_id IS NULL OR stripe_id = ?)')
    .bind(session.id, order.id, session.id).run();
  return session.url;
}

export async function stripeEvent(request, env, raw, sign, equal) {
  if (!env.DB || !env.STRIPE_WEBHOOK_SECRET) throw new ValidationError('Webhook is unavailable.', 503);
  const invalid = () => new ValidationError('Invalid Stripe webhook.', 400);
  const parts = (request.headers.get('stripe-signature') || '').split(',');
  const time = parts.find((part) => part.startsWith('t='))?.slice(2);
  if (!/^\d{10}$/.test(time || '') || Math.abs(Date.now() / 1000 - Number(time)) > 300) throw invalid();
  const signature = await sign(time + '.' + raw, env.STRIPE_WEBHOOK_SECRET);
  if (!parts.some((part) => part.startsWith('v1=') && equal(part.slice(3), signature))) throw invalid();
  let event;
  try { event = JSON.parse(raw); } catch { throw invalid(); }
  const session = event?.data?.object;
  const id = session?.metadata?.order_id;
  if (!id || session.client_reference_id !== id || typeof session.id !== 'string') return;
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) && session.payment_status === 'paid' && session.currency === 'usd') {
    await env.DB.prepare("UPDATE orders SET status = 'paid', stripe_id = ? WHERE id = ? AND status IN ('pending', 'expired') AND total = ? AND (stripe_id IS NULL OR stripe_id = ?)")
      .bind(session.id, id, session.amount_total, session.id).run();
  } else if (event.type === 'checkout.session.expired') {
    await env.DB.prepare("UPDATE orders SET status = 'expired' WHERE id = ? AND status = 'pending' AND stripe_id = ?")
      .bind(id, session.id).run();
  }
}
