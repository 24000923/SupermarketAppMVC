// services/paypal.js
const fetch = require('node-fetch');
require('dotenv').config();

const PAYPAL_CLIENT = process.env.PAYPAL_CLIENT_ID;
const PAYPAL_SECRET = process.env.PAYPAL_CLIENT_SECRET;
const PAYPAL_API = process.env.PAYPAL_API;

async function getAccessToken() {
  const response = await fetch(PAYPAL_API + '/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Authorization': 'Basic ' + Buffer.from(PAYPAL_CLIENT + ':' + PAYPAL_SECRET).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: 'grant_type=client_credentials'
  });
  const data = await response.json();
  return data.access_token;
}

async function createOrder(amount, returnUrl, cancelUrl) {
  const accessToken = await getAccessToken();
  const response = await fetch(PAYPAL_API + '/v2/checkout/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + accessToken
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      application_context: {
        return_url: returnUrl,
        cancel_url: cancelUrl
      },
      purchase_units: [{
        amount: { currency_code: 'SGD', value: amount }
      }]
    })
  });
  return await response.json();
}

async function captureOrder(orderId) {
  const accessToken = await getAccessToken();
  const response = await fetch(PAYPAL_API + '/v2/checkout/orders/' + orderId + '/capture', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + accessToken
    }
  });
  return await response.json();
}

async function refundCapture(captureId, amount) {
  const accessToken = await getAccessToken();

  const body = amount
    ? JSON.stringify({ amount: { currency_code: 'SGD', value: String(amount) } })
    : JSON.stringify({}); // refund full capture

  const response = await fetch(
    PAYPAL_API + '/v2/payments/captures/' + captureId + '/refund',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + accessToken
      },
      body: body
    }
  );

  const data = await response.json();
  data.httpStatus = response.status;   // helpful for debugging
  return data;
}

module.exports = { createOrder, captureOrder, refundCapture };
