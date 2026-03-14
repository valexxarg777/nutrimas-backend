// ════════════════════════════════════════════════════
// NutriMás — Backend Node.js + Mercado Pago
// ════════════════════════════════════════════════════
require('dotenv').config();
const express  = require('express');
const cors     = require('cors');
const { MercadoPagoConfig, Preference, Payment } = require('mercadopago');

const app  = express();
const PORT = process.env.PORT || 3001;

app.use(express.json());
app.use(cors({ origin: '*', methods: ['GET', 'POST', 'OPTIONS'] }));
app.options('*', cors());

// ─── Cliente MP ───
const mpClient = new MercadoPagoConfig({
  accessToken: process.env.MP_ACCESS_TOKEN || '',
});

// ════════════════════════════════════════════════════
// POST /api/create-preference
// Crea preferencia MP — acepta pedidos online y POS QR
// ════════════════════════════════════════════════════
app.post('/api/create-preference', async (req, res) => {
  try {
    const { orderId, items, customer, total, shippingCost = 0 } = req.body;

    if (!items || items.length === 0) {
      return res.status(400).json({ error: 'items son requeridos' });
    }

    // Generar ID si no viene (caso POS QR)
    const refId = orderId || ('POS-' + Date.now());

    const mpItems = items.map(item => ({
      id:          String(item.productId || item.id || 'prod'),
      title:       item.title || item.name || 'Producto',
      quantity:    item.quantity || item.qty || 1,
      unit_price:  Number(item.unit_price || item.price || 0),
      currency_id: 'ARS',
    }));

    if (shippingCost > 0) {
      mpItems.push({
        id: 'shipping', title: 'Costo de envio',
        quantity: 1, unit_price: shippingCost, currency_id: 'ARS',
      });
    }

    const frontendUrl = process.env.FRONTEND_URL || 'https://nutrimas.vercel.app';
    const backendUrl  = process.env.BACKEND_URL  || ('https://' + req.headers.host);

    const preferenceData = {
      items: mpItems,
      payer: {
        name:  (customer && customer.name)  || 'Cliente',
        email: (customer && customer.email) || 'cliente@nutrimas.com',
      },
      back_urls: {
        success: frontendUrl + '?pago=exitoso&order=' + refId,
        failure: frontendUrl + '?pago=fallido&order=' + refId,
        pending: frontendUrl + '?pago=pendiente&order=' + refId,
      },
      auto_return:         'approved',
      external_reference:  refId,
      notification_url:    backendUrl + '/api/mp-webhook',
      expires:             true,
      expiration_date_to:  new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      payment_methods: { installments: 12 },
      statement_descriptor: 'NUTRIMAS',
    };

    const preference = new Preference(mpClient);
    const result     = await preference.create({ body: preferenceData });

    console.log('Preferencia creada: ' + result.id + ' (ref: ' + refId + ')');

    res.json({
      preference_id:      result.id,
      id:                 result.id,
      init_point:         result.init_point,
      sandbox_init_point: result.sandbox_init_point,
    });

  } catch (err) {
    console.error('Error creando preferencia:', err && err.message);
    res.status(500).json({ error: (err && err.message) || 'Error interno' });
  }
});

// ════════════════════════════════════════════════════
// POST /api/mp-webhook
// ════════════════════════════════════════════════════
app.post('/api/mp-webhook', async (req, res) => {
  res.sendStatus(200);
  const type = req.body.type;
  const data = req.body.data;
  if (type !== 'payment') return;
  try {
    const payment     = new Payment(mpClient);
    const paymentData = await payment.get({ id: data.id });
    console.log('Webhook — Pedido: ' + paymentData.external_reference + ' | Estado: ' + paymentData.status);
  } catch (err) {
    console.error('Webhook error:', err.message);
  }
});

// ════════════════════════════════════════════════════
// GET /api/payment-status/:paymentId
// ════════════════════════════════════════════════════
app.get('/api/payment-status/:paymentId', async (req, res) => {
  try {
    const payment     = new Payment(mpClient);
    const paymentData = await payment.get({ id: req.params.paymentId });
    res.json({
      id:           paymentData.id,
      status:       paymentData.status,
      statusDetail: paymentData.status_detail,
      amount:       paymentData.transaction_amount,
      orderId:      paymentData.external_reference,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Health check ───
app.get('/api/health', (req, res) => {
  res.json({
    status:    'ok',
    mp:        process.env.MP_ACCESS_TOKEN ? 'configurado' : 'sin credenciales',
    mode:      process.env.MP_MODE || 'sandbox',
    timestamp: new Date().toISOString(),
  });
});

app.listen(PORT, function() {
  console.log('NutriMas Backend en puerto ' + PORT);
  console.log('MP Mode:  ' + (process.env.MP_MODE || 'sandbox'));
  console.log('MP Token: ' + (process.env.MP_ACCESS_TOKEN ? 'configurado' : 'FALTA en .env'));
});
