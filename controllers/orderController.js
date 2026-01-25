// controllers/orderController.js
const Orders = require('../models/orders');
const OrderItems = require('../models/order_items');
const Product = require('../models/product');
const db = require('../db');
const paypalService = require('../services/paypal');
const { sendMail } = require("../services/mailer");
const { refundSuccessTemplate } = require("../services/emailTemplates");


const orderController = {
  // GET /orders  -> "My Orders" for the logged-in user
  listMyOrders(req, res) {
    if (!req.session || !req.session.user) {
      req.flash('error', 'Please log in to view your orders.');
      return res.redirect('/login');
    }

    const userId = req.session.user.id;

    Orders.getAllByUser(userId, function (err, rows) {
      if (err) {
        console.error('Error fetching user orders:', err);
        req.flash('error', 'Failed to load your orders.');
        return res.redirect('/');
      }

      const orders = rows || [];

      res.render('orders', {
        user: req.session.user, // for navbar
        orders                   // list of orders for this user
      });
    });
  },

  // GET /orders/:id  -> details of a single order (with items)
  viewOrderDetails(req, res) {
    if (!req.session || !req.session.user) {
      req.flash('error', 'Please log in to view order details.');
      return res.redirect('/login');
    }

    const orderId = parseInt(req.params.id, 10);
    if (Number.isNaN(orderId)) {
      req.flash('error', 'Invalid order ID.');
      return res.redirect('/orders');
    }

    // 1) Load the order itself
    Orders.getById(orderId, function (err, order) {
      if (err) {
        console.error('Error fetching order:', err);
        req.flash('error', 'Failed to load order.');
        return res.redirect('/orders');
      }

      if (!order) {
        req.flash('error', 'Order not found.');
        return res.redirect('/orders');
      }

      // Optional: security check – only owner or admin can view
      const currentUser = req.session.user;
      const isOwner = order.user_id === currentUser.id;
      const isAdmin = currentUser.role === 'admin';

      if (!isOwner && !isAdmin) {
        req.flash('error', 'You are not allowed to view this order.');
        return res.redirect('/orders');
      }

      // 2) Load order items
      OrderItems.getAllByOrder(orderId, function (err2, items) {
        if (err2) {
          console.error('Error fetching order items:', err2);
          req.flash('error', 'Failed to load order items.');
          return res.redirect('/orders');
        }

        res.render('orderDetails', {
          user: currentUser,
          order,
          items: items || []
        });
      });
    });
  },

  // POST /orders/:id/cancel
  cancelOrder(req, res) {
    const orderId = parseInt(req.params.id, 10);
    if (Number.isNaN(orderId)) {
      req.flash('error', 'Invalid order ID.');
      return res.redirect('/orders');
    }

    const currentUser = req.session.user;
    if (!currentUser) {
      req.flash('error', 'Please log in to cancel an order.');
      return res.redirect('/login');
    }

    Orders.getById(orderId, function (err, order) {
      if (err || !order) {
        req.flash('error', 'Order not found.');
        return res.redirect('/orders');
      }

      const isOwner = order.user_id === currentUser.id;
      const isAdmin = currentUser.role === 'admin';
      if (!isOwner && !isAdmin) {
        req.flash('error', 'You are not allowed to cancel this order.');
        return res.redirect('/orders');
      }

      const statusUpper = String(order.status || '').toUpperCase();
      if (statusUpper === 'CANCELLED') {
        req.flash('error', 'This order is already cancelled.');
        return res.redirect('/orders/' + orderId);
      }

      OrderItems.getAllByOrder(orderId, function (err2, items) {
        if (err2 || !items || items.length === 0) {
          req.flash('error', 'No items found for this order.');
          return res.redirect('/orders/' + orderId);
        }

        const modeUpper = String(order.paymentMode || '').toUpperCase();
        const needsRefund = (statusUpper === 'PAID');

        function restockAndCancel(done) {
          db.beginTransaction(function (txErr) {
            if (txErr) return done(txErr);

            let remaining = items.length;
            let failed = false;

            items.forEach(function (it) {
              Product.increaseStock(it.product_id, Number(it.quantity), function (stErr) {
                if (failed) return;

                if (stErr) {
                  failed = true;
                  return db.rollback(function () { done(stErr); });
                }

                remaining -= 1;

                if (remaining === 0) {
                  Orders.updateStatus(orderId, 'CANCELLED', function (upErr) {
                    if (upErr) return db.rollback(function () { done(upErr); });

                    db.commit(function (cErr) {
                      if (cErr) return db.rollback(function () { done(cErr); });
                      done(null);
                    });
                  });
                }
              });
            });
          });
        }

        function refundIfNeeded(next) {
          if (!needsRefund) return next(null);

          if (modeUpper !== 'PAYPAL') {
            // NETS/others: treat as refunded unless you have a real refund API
            return next(null);
          }

          // PayPal: transactionId MUST be CAPTURE ID (not PayPal order id)
          if (!order.transactionId) {
            return next(new Error('Missing PayPal capture id.'));
          }

          paypalService.refundCapture(String(order.transactionId), null)
            .then(function (refundResp) {
              console.log('PayPal refund response:', refundResp);

              if (refundResp && (refundResp.id || refundResp.status)) {
                return next(null);
              }

              return next(new Error(refundResp?.message || 'PayPal refund failed.'));
            })
            .catch(function (e) {
              console.error('PayPal refund exception:', e);
              next(e);
            });
        }

        refundIfNeeded(function (refundErr) {
          if (refundErr) {
            req.flash('error', 'Refund failed. Order not cancelled.');
            console.error('Refund failed error:', refundErr.message || refundErr);
            return res.redirect('/orders/' + orderId);
          }

          restockAndCancel(function (dbErr) {
            if (dbErr) {
              req.flash('error', 'Cancellation failed.');
              console.error('Cancel/restock failed error:', dbErr.message || dbErr);
              return res.redirect('/orders/' + orderId);
            }

            // ✅ Send refund/cancellation email (non-blocking)
            const userEmail = currentUser && currentUser.email;
            const userName = currentUser && currentUser.name;

            // Calculate refund amount (based on items)
            let refundAmount = 0;
            items.forEach(function (it) {
              refundAmount += Number(it.unit_price) * Number(it.quantity);
            });

            // Pick method + reference
            let refundMethod = "Other";

            if (modeUpper === "PAYPAL") {
              refundMethod = "PayPal";
            } else if (modeUpper === "NETS") {
              refundMethod = "NETS QR";
            } else if (modeUpper === "STRIPE") {
              refundMethod = "Stripe";
            }

            
            let refundRef = "";

            if (modeUpper === "PAYPAL") {
              refundRef = String(order.transactionId || "");
            } else if (modeUpper === "STRIPE") {
              // Not a refund id, but a real Stripe payment reference
              refundRef = String(order.transactionId || "");
            } else if (modeUpper === "NETS") {
              refundRef = String(order.transactionId || "");
            } else {
              refundRef = "CANCEL-" + String(orderId);
            }

            if (userEmail) {
              sendMail(
                userEmail,
                "Order Cancelled / Refund Processed - Order #" + (order.orderId || orderId),
                refundSuccessTemplate({
                  name: userName,
                  orderId: order.orderId || orderId,
                  refundAmount: refundAmount,
                  method: refundMethod,
                  refundRef: refundRef,
                  supportEmail: process.env.SUPPORT_EMAIL
                })
              ).catch(function (e) {
                console.error("Refund email failed:", e && e.message ? e.message : e);
              });
            }

            req.flash('success', 'Order cancelled. Stock returned and refund processed.');
            return res.redirect('/orders/' + orderId);
          });
        });
      });
    });
  }
};

module.exports = orderController;