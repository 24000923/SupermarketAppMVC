// services/stripe.js
const Stripe = require("stripe");

function getStripeClient() {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error("Missing STRIPE_SECRET_KEY in .env");
  }
  return new Stripe(process.env.STRIPE_SECRET_KEY);
}

module.exports = {
  getStripeClient
};
