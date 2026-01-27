// controllers/cartController.js
// Cart controller using CartItemsModel (DB) + Product model + Orders + OrderItems + PayPal

const Product = require('../models/product');
const CartItems = require('../models/cart_items');
const Orders = require('../models/orders');
const OrderItems = require('../models/order_items');
const paypalService = require('../services/paypal');
const netsService = require('../services/nets');
const stripeSvc = require("../services/stripe");
const { sendMail } = require("../services/mailer");
const { paymentSuccessTemplate } = require("../services/emailTemplates");
const QRCode = require('qrcode');

const cartController = {

  // GET /cart — show cart page
  viewCart(req, res) {
    const userId = req.session.user.id;

    CartItems.getAllByUser(userId, function (err, rows) {
      if (err) {
        console.error('Error fetching cart items:', err);
        req.flash('error', 'Failed to load cart.');
        return res.redirect('/shopping');
      }

      res.render('cart', {
        cart: rows || [],
        user: req.session.user
      });
    });
  },

  // POST /add-to-cart/:id — add product to cart with stock validation
  addToCart(req, res) {
    const userId = req.session.user.id;
    const productId = parseInt(req.params.id, 10);
    const quantity = parseInt(req.body.quantity, 10) || 1;

    if (isNaN(productId) || quantity <= 0) {
      req.flash('error', 'Invalid product or quantity.');
      return res.redirect('/shopping');
    }

    Product.getById(productId, function (err, product) {
      if (err || !product) {
        req.flash('error', 'Product not found.');
        return res.redirect('/shopping');
      }

      if (product.quantity <= 0) {
        req.flash('error', product.productName + ' is out of stock.');
        return res.redirect('/shopping');
      }

      if (quantity > product.quantity) {
        req.flash('error', 'Only ' + product.quantity + ' left in stock.');
        return res.redirect('/shopping');
      }

      CartItems.getAllByUser(userId, function (err2, rows) {
        if (err2) {
          req.flash('error', 'Error loading cart.');
          return res.redirect('/shopping');
        }

        const existing = (rows || []).find(function (ci) {
          return ci.product_id === productId;
        });

        if (existing) {
          const newQty = existing.quantity + quantity;

          if (newQty > product.quantity) {
            req.flash('error', 'Cannot exceed available stock (' + product.quantity + ').');
            return res.redirect('/shopping');
          }

          CartItems.updateQuantity(userId, productId, newQty, function (err3) {
            if (err3) {
              req.flash('error', 'Error updating cart.');
              return res.redirect('/shopping');
            }
            req.flash('success', 'Cart updated.');
            return res.redirect('/cart');
          });
        } else {
          CartItems.addItem(userId, productId, quantity, function (err4) {
            if (err4) {
              req.flash('error', 'Failed to add to cart.');
              return res.redirect('/shopping');
            }
            req.flash('success', product.productName + ' added to cart.');
            return res.redirect('/cart');
          });
        }
      });
    });
  },

  // POST /cart/remove/:id
  removeItem(req, res) {
    const userId = req.session.user.id;
    const productId = parseInt(req.params.id, 10);

    CartItems.removeItem(userId, productId, function (err) {
      if (err) {
        req.flash('error', 'Failed to remove item.');
        return res.redirect('/cart');
      }
      req.flash('success', 'Item removed.');
      return res.redirect('/cart');
    });
  },

  // POST /cart/clear
  clearCart(req, res) {
    const userId = req.session.user.id;

    CartItems.clearUserCart(userId, function (err) {
      if (err) {
        req.flash('error', 'Failed to clear cart.');
        return res.redirect('/cart');
      }
      req.flash('success', 'Cart cleared.');
      return res.redirect('/cart');
    });
  },

  // POST /cart/update/:id — change quantity from cart (with stock check)
  updateQuantity(req, res) {
    const userId = req.session.user.id;
    const productId = parseInt(req.params.id, 10);
    const newQty = parseInt(req.body.quantity, 10);

    if (isNaN(productId) || isNaN(newQty) || newQty <= 0) {
      req.flash('error', 'Invalid quantity.');
      return res.redirect('/cart');
    }

    Product.getById(productId, function (err, product) {
      if (err) {
        console.error('Error fetching product for updateQuantity:', err);
        req.flash('error', 'Failed to update quantity.');
        return res.redirect('/cart');
      }
      if (!product) {
        req.flash('error', 'Product not found.');
        return res.redirect('/cart');
      }

      if (product.quantity <= 0) {
        req.flash('error', product.productName + ' is now out of stock.');
        return res.redirect('/cart');
      }

      if (newQty > product.quantity) {
        req.flash(
          'error',
          'You cannot buy more than ' + product.quantity + ' units of ' + product.productName + '.'
        );
        return res.redirect('/cart');
      }

      CartItems.updateQuantity(userId, productId, newQty, function (err2) {
        if (err2) {
          console.error('Error updating cart quantity:', err2);
          req.flash('error', 'Failed to update cart.');
          return res.redirect('/cart');
        }

        req.flash('success', 'Quantity updated for ' + product.productName + '.');
        return res.redirect('/cart');
      });
    });
  },

  // GET /checkout
  checkoutPage(req, res) {
    const userId = req.session.user.id;

    CartItems.getAllByUser(userId, function (err, rows) {
      if (err) {
        req.flash('error', 'Failed to load checkout page.');
        return res.redirect('/cart');
      }

      res.render('checkout', {
        user: req.session.user,
        cart: rows || [],
        paypalClientId: process.env.PAYPAL_CLIENT_ID,
        errors: req.flash('error'),
        messages: req.flash('success')
      });
    });
  },


  // POST /checkout — validates stock first, then:
  // - PAYPAL: create PayPal order + redirect to approval link
  // - Others: create local PAID order directly
  placeOrder(req, res) {
    const userId = req.session.user.id;
    const paymentMode = req.body.paymentMode;

    if (!paymentMode) {
      req.flash('error', 'Select a payment mode.');
      return res.redirect('/checkout');
    }

    CartItems.getAllByUser(userId, function (err, cart) {
      if (err || !cart || cart.length === 0) {
        req.flash('error', 'Cart is empty.');
        return res.redirect('/cart');
      }

      validateStock(cart, function (stockErr) {
        if (stockErr) {
          req.flash('error', stockErr);
          return res.redirect('/cart');
        }

        if (paymentMode === 'PAYPAL') {
          return startPaypal(cart);
        }

        // NETS / others: create local order immediately (same as your original behavior)
        return createLocalOrder(cart, {
          paymentMode: paymentMode,
          status: 'PAID',
          transactionId: null
        });
      });

      // -----------------------
      // helper: validate stock
      // -----------------------
      function validateStock(cartItems, done) {
        let checked = 0;
        let errorMsg = null;

        cartItems.forEach(function (item) {
          Product.getById(item.product_id, function (err2, product) {
            if (err2 || !product) {
              errorMsg = 'Product not found for one of the items.';
            } else if (product.quantity < item.quantity) {
              errorMsg = 'Not enough stock for ' + product.productName + '.';
            }

            checked++;
            if (checked === cartItems.length) {
              return done(errorMsg);
            }
          });
        });
      }

      // -----------------------
      // helper: start PayPal
      // -----------------------
      function startPaypal(cartItems) {
        let total = 0;
        cartItems.forEach(function (item) {
          total += Number(item.price) * Number(item.quantity);
        });

        const baseUrl = req.protocol + '://' + req.get('host');
        const returnUrl = baseUrl + '/paypal/success';
        const cancelUrl = baseUrl + '/paypal/cancel';

        // Store cart snapshot so success route can create the order even if DB cart changes
        req.session.pendingCart = cartItems;

        paypalService.createOrder(total.toFixed(2), returnUrl, cancelUrl)
          .then(function (ppOrder) {
            const approval = ppOrder.links && ppOrder.links.find(function (l) {
              return l.rel === 'approve';
            });

            if (!approval) {
              console.log('PayPal createOrder response:', ppOrder);
              req.flash('error', 'PayPal approval link not found. Check .env and PayPal response.');
              return res.redirect('/checkout');
            }

            req.session.paypalOrderId = ppOrder.id;
            return res.redirect(approval.href);
          })
          .catch(function (e) {
            console.error('PayPal createOrder error:', e);
            req.flash('error', 'PayPal error while creating order.');
            return res.redirect('/checkout');
          });
      }

      // -----------------------
      // helper: create local order + items + reduce stock + clear cart
      // -----------------------
      function createLocalOrder(cartItems, opts) {
        const ts = Date.now().toString(36).toUpperCase();
        const orderData = {
          user_id: userId,
          referenceId: 'REF-' + ts,
          orderId: 'ORD-' + ts,
          transactionId: opts.transactionId || null,
          paymentMode: opts.paymentMode,
          status: opts.status
        };

        Orders.create(orderData, function (err3, newOrder) {
          if (err3) {
            console.error('Orders.create error:', err3);
            req.flash('error', 'Order creation failed.');
            return res.redirect('/checkout');
          }

          const orderId = newOrder.id;
          let remaining = cartItems.length;

          cartItems.forEach(function (item) {
            const unit = Number(item.price);
            const qty = Number(item.quantity);

            OrderItems.addItem({
              order_id: orderId,
              product_id: item.product_id,
              product_name: item.productName,
              unit_price: unit,
              quantity: qty,
              subtotal: unit * qty
            }, function (err4) {
              if (err4) console.error('OrderItems.addItem error:', err4);

              Product.decreaseStock(item.product_id, qty, function (err5) {
                if (err5) console.error('Stock update failed:', err5);

                remaining--;
                if (remaining === 0) finalize(orderId);
              });
            });
          });
        });
      }

      function finalize(orderId) {
        CartItems.clearUserCart(userId, function () {
          req.flash('success', 'Order placed successfully!');
          return res.redirect('/orders/' + orderId);
        });
      }
    });
  },

  // GET /paypal/success?token=...
  // Capture PayPal payment, then create local order as PAID, then reduce stock + clear cart.
  paypalSuccess(req, res) {
    const userId = req.session.user && req.session.user.id;
    const userEmail = req.session.user && req.session.user.email;
    const userName = req.session.user && req.session.user.name;

    const paypalOrderId = req.query.token || req.session.paypalOrderId;

    if (!userId) {
      req.flash("error", "Please log in again.");
      return res.redirect("/login");
    }

    if (!paypalOrderId) {
      req.flash("error", "Missing PayPal token.");
      return res.redirect("/checkout");
    }

    paypalService.captureOrder(paypalOrderId)
      .then(function (capture) {
        if (!capture || String(capture.status).toUpperCase() !== "COMPLETED") {
          req.flash("error", "PayPal payment not completed.");
          return res.redirect("/checkout");
        }

        // ✅ Get REAL PayPal captureId (refunds need this)
        var captureId = null;
        try {
          captureId = capture.purchase_units[0].payments.captures[0].id;
        } catch (e) {
          captureId = null;
        }

        if (!captureId) {
          console.log("PayPal capture response:", JSON.stringify(capture, null, 2));
          req.flash("error", "Could not extract PayPal captureId.");
          return res.redirect("/checkout");
        }

        // Use snapshot cart if available; else reload from DB
        const snapshot = req.session.pendingCart;

        if (snapshot && snapshot.length > 0) {
          return createPaidOrderFromCart(snapshot, captureId);
        }

        CartItems.getAllByUser(userId, function (err, cart) {
          if (err || !cart || cart.length === 0) {
            req.flash("error", "Cart missing after payment. Contact support.");
            return res.redirect("/cart");
          }
          return createPaidOrderFromCart(cart, captureId);
        });
      })
      .catch(function (e) {
        console.error("PayPal capture error:", e);
        req.flash("error", "PayPal capture failed.");
        return res.redirect("/checkout");
      });

    function createPaidOrderFromCart(cartItems, transactionId) {
      // Optional: validate stock again
      let checked = 0;
      let stockError = null;

      cartItems.forEach(function (item) {
        Product.getById(item.product_id, function (err2, product) {
          if (err2 || !product) {
            stockError = "Product not found for one of the items.";
          } else if (Number(product.quantity) < Number(item.quantity)) {
            stockError = "Not enough stock for " + product.productName + ".";
          }

          checked += 1;
          if (checked === cartItems.length) {
            if (stockError) {
              req.flash("error", stockError);
              return res.redirect("/cart");
            }
            return createOrderNow(cartItems, transactionId);
          }
        });
      });
    }

    function createOrderNow(items, tx) {
      const ts = Date.now().toString(36).toUpperCase();

      Orders.create({
        user_id: userId,
        referenceId: "REF-" + ts,
        orderId: "ORD-" + ts,

        // ✅ store captureId for refunds
        transactionId: tx,

        paymentMode: "PAYPAL",
        status: "PAID"
      }, function (err3, newOrder) {
        if (err3) {
          console.error("Orders.create after PayPal error:", err3);
          req.flash("error", "Order creation failed after payment.");
          return res.redirect("/checkout");
        }

        const localOrderId = newOrder.id;
        let remaining = items.length;
        let failed = false;

        // For email: build order summary + compute total
        const orderItemsForEmail = [];
        let totalAmount = 0;

        items.forEach(function (item) {
          const unit = Number(item.price);
          const qty = Number(item.quantity);
          const subtotal = unit * qty;

          totalAmount += subtotal;
          orderItemsForEmail.push({
            name: item.productName,
            qty: qty
          });

          OrderItems.addItem({
            order_id: localOrderId,
            product_id: item.product_id,
            product_name: item.productName,
            unit_price: unit,
            quantity: qty,
            subtotal: subtotal
          }, function (err4) {
            if (failed) return;

            if (err4) {
              failed = true;
              console.error("OrderItems.addItem error:", err4);
              req.flash("error", "Failed to create order items.");
              return res.redirect("/checkout");
            }

            Product.decreaseStock(item.product_id, qty, function (err5) {
              if (failed) return;

              if (err5) {
                failed = true;
                console.error("Stock decrease error:", err5);
                req.flash("error", "Stock update failed.");
                return res.redirect("/checkout");
              }

              remaining -= 1;
              if (remaining === 0) finish(localOrderId, newOrder, tx, totalAmount, orderItemsForEmail);
            });
          });
        });
      });
    }

    function finish(localOrderId, newOrder, tx, totalAmount, orderItemsForEmail) {
      CartItems.clearUserCart(userId, function () {
        req.session.paypalOrderId = null;
        req.session.pendingCart = null;

        // ✅ STEP 5: Send payment confirmation email (do not block checkout if fails)
        if (userEmail) {
          sendMail(
            userEmail,
            "Payment Successful - Order #" + (newOrder.orderId || localOrderId),
            paymentSuccessTemplate({
              name: userName,
              orderId: newOrder.orderId || localOrderId,
              amount: totalAmount,
              method: "PayPal",
              txnId: tx,
              items: orderItemsForEmail,
              supportEmail: process.env.SUPPORT_EMAIL
            })
          ).catch(function (e) {
            console.error("PayPal email send failed:", e && e.message ? e.message : e);
          });
        } else {
          console.log("No user email found in session; skipping PayPal confirmation email");
        }

        req.flash("success", "PayPal payment successful!");
        return res.redirect("/orders/" + localOrderId);
      });
    }
  },


  // GET /paypal/cancel
  paypalCancel(req, res) {
    req.session.paypalOrderId = null;
    req.session.pendingCart = null;
    req.flash('error', 'PayPal payment cancelled.');
    return res.redirect('/checkout');
  },

  paypalCreateOrder(req, res) {
    const userId = req.session.user.id;

    CartItems.getAllByUser(userId, function (err, cart) {
      if (err || !cart || cart.length === 0) {
        return res.status(400).json({ error: 'Cart is empty' });
      }

      // validate stock (simple version)
      let checked = 0;
      let stockError = null;

      cart.forEach(function (item) {
        Product.getById(item.product_id, function (err2, product) {
          if (err2 || !product || product.quantity < item.quantity) {
            stockError = 'Not enough stock for ' + (product ? product.productName : 'an item');
          }
          checked++;
          if (checked === cart.length) {
            if (stockError) return res.status(400).json({ error: stockError });

            let total = 0;
            cart.forEach(function (ci) {
              total += Number(ci.price) * Number(ci.quantity);
            });

            paypalService.createOrder(total.toFixed(2), null, null)
              .then(function (ppOrder) {
                return res.json({ id: ppOrder.id });
              })
              .catch(function (e) {
                console.error('PayPal createOrder error:', e);
                return res.status(500).json({ error: 'PayPal createOrder failed' });
              });
          }
        });
      });
    });
  },

  paypalCaptureOrder(req, res) {
    const userId = req.session.user && req.session.user.id;
    const userEmail = req.session.user && req.session.user.email;
    const userName = req.session.user && req.session.user.name;

    const orderID = req.body.orderID;

    if (!userId) return res.status(401).json({ error: "Not logged in" });
    if (!orderID) return res.status(400).json({ error: "Missing orderID" });

    paypalService.captureOrder(orderID)
      .then(function (capture) {
        if (!capture || String(capture.status).toUpperCase() !== "COMPLETED") {
          console.log("PayPal capture not completed:", capture);
          return res.status(400).json({ error: "Payment not completed" });
        }

        // ✅ Get REAL PayPal captureId (refunds need this)
        var captureId = null;
        try {
          captureId = capture.purchase_units[0].payments.captures[0].id;
        } catch (e) {
          captureId = null;
        }

        console.log("PayPal orderID:", orderID);
        console.log("PayPal captureId:", captureId);

        if (!captureId) {
          console.log("PayPal capture response:", JSON.stringify(capture, null, 2));
          return res.status(500).json({ error: "Could not extract PayPal captureId" });
        }

        CartItems.getAllByUser(userId, function (err, cart) {
          if (err) return res.status(500).json({ error: "Failed to load cart" });
          if (!cart || cart.length === 0) return res.status(400).json({ error: "Cart is empty after payment" });

          const ts = Date.now().toString(36).toUpperCase();

          Orders.create({
            user_id: userId,
            referenceId: "REF-" + ts,
            orderId: "ORD-" + ts,

            // ✅ store captureId for refunds
            transactionId: captureId,

            paymentMode: "PAYPAL",
            status: "PAID"
          }, function (err3, newOrder) {
            if (err3) return res.status(500).json({ error: "Order creation failed" });

            const localOrderId = newOrder.id;
            let remaining = cart.length;
            let failed = false;

            // For email: build order summary + compute total
            const orderItemsForEmail = [];
            let totalAmount = 0;

            cart.forEach(function (item) {
              const unit = Number(item.price);
              const qty = Number(item.quantity);
              const subtotal = unit * qty;

              totalAmount += subtotal;
              orderItemsForEmail.push({
                name: item.productName,
                qty: qty
              });

              OrderItems.addItem({
                order_id: localOrderId,
                product_id: item.product_id,
                product_name: item.productName,
                unit_price: unit,
                quantity: qty,
                subtotal: subtotal
              }, function (oiErr) {
                if (failed) return;
                if (oiErr) {
                  failed = true;
                  return res.status(500).json({ error: "Order item creation failed" });
                }

                Product.decreaseStock(item.product_id, qty, function (stErr) {
                  if (failed) return;
                  if (stErr) {
                    failed = true;
                    return res.status(500).json({ error: "Stock update failed" });
                  }

                  remaining -= 1;

                  if (remaining === 0) {
                    CartItems.clearUserCart(userId, function (ccErr) {
                      if (ccErr) return res.status(500).json({ error: "Cart clear failed" });

                      // ✅ STEP 5: Send payment confirmation email (do not block checkout if fails)
                      if (userEmail) {
                        sendMail(
                          userEmail,
                          "Payment Successful - Order #" + (newOrder.orderId || localOrderId),
                          paymentSuccessTemplate({
                            name: userName,
                            orderId: newOrder.orderId || localOrderId,
                            amount: totalAmount,
                            method: "PayPal",
                            txnId: captureId,
                            items: orderItemsForEmail,
                            supportEmail: process.env.SUPPORT_EMAIL
                          })
                        ).catch(function (e) {
                          console.error("Email send failed:", e && e.message ? e.message : e);
                        });
                      } else {
                        console.log("No user email found in session; skipping confirmation email");
                      }

                      return res.json({ ok: true, localOrderId: localOrderId });
                    });
                  }
                });
              });
            });
          });
        });
      })
      .catch(function (e) {
        console.error("PayPal captureOrder error:", e);
        return res.status(500).json({ error: "PayPal capture failed" });
      });
  },


  // GET /nets/qr — show NETS QR code payment page
  netsQrPage(req, res) {
    try {
      if (!req.session || !req.session.user || !req.session.user.id) {
        req.flash('error', 'Please log in again.');
        return res.redirect('/login');
      }

      const userId = req.session.user.id;

      CartItems.getAllByUser(userId, function (err, cart) {
        if (err) {
          console.error('CartItems.getAllByUser error:', err);
          req.flash('error', 'Failed to load cart.');
          return res.redirect('/cart');
        }

        if (!cart || cart.length === 0) {
          req.flash('error', 'Cart is empty.');
          return res.redirect('/cart');
        }

        // 1) Validate stock for all items first (clean async handling)
        const stockChecks = cart.map(function (item) {
          return new Promise(function (resolve) {
            Product.getById(item.product_id, function (err2, product) {
              if (err2 || !product) {
                return resolve({
                  ok: false,
                  message: 'Product not found for one of the items.'
                });
              }

              if (Number(product.quantity) < Number(item.quantity)) {
                return resolve({
                  ok: false,
                  message: 'Not enough stock for ' + product.productName + '.'
                });
              }

              return resolve({ ok: true });
            });
          });
        });

        Promise.all(stockChecks)
          .then(function (results) {
            const firstFail = results.find(function (r) { return !r.ok; });

            if (firstFail) {
              req.flash('error', firstFail.message);
              return res.redirect('/cart');
            }

            // 2) Store snapshot for later finalize
            req.session.netsPendingCart = cart;

            // 3) Compute total
            let total = 0;
            cart.forEach(function (ci) {
              total += Number(ci.price) * Number(ci.quantity);
            });

            const netsPayload = {
              txn_id: process.env.NETS_TXN_ID || 'sandbox_nets|m|8ff8e5b6-d43e-4786-8ac5-7accf8c5bd9b',
              amt_in_dollars: Number(total.toFixed(2)),
              notify_mobile: 0
            };

            // 4) Call NETS to generate QR
            return netsService.initTransaction(netsPayload)
              .then(function (netsResp) {
                if (!netsResp) {
                  req.flash('error', 'NETS returned empty response.');
                  return res.redirect('/checkout');
                }

                const qrBase64 = netsResp.qr_code;
                const txnRetrievalRef = netsResp.txn_retrieval_ref;

                if (!qrBase64 || !txnRetrievalRef) {
                  console.log('NETS response:', netsResp);
                  req.flash('error', 'NETS response missing qr_code / txn_retrieval_ref.');
                  return res.redirect('/checkout');
                }

                req.session.netsTxnRetrievalRef = txnRetrievalRef;

                return res.render('netsQr', {
                  title: 'Scan to Pay',
                  user: req.session.user,
                  total: total.toFixed(2),
                  qrCodeUrl: 'data:image/png;base64,' + qrBase64,
                  txnRetrievalRef: txnRetrievalRef,
                  netsPayload: netsPayload,

                  // For SSE / EventSourcePolyfill auth headers (if your netsQr.ejs uses it)
                  apiKey: process.env.API_KEY,
                  projectId: process.env.PROJECT_ID
                });
              })
              .catch(function (err3) {
                const detail =
                  err3 && err3.response && err3.response.data
                    ? JSON.stringify(err3.response.data)
                    : (err3 && err3.message ? err3.message : String(err3));

                console.error('NETS initTransaction error:', detail);

                req.flash('error', 'NETS error: ' + detail);
                return res.redirect('/checkout');
              });
          })
          .catch(function (e) {
            console.error('Stock validation error:', e);
            req.flash('error', 'Failed to validate stock.');
            return res.redirect('/cart');
          });
      });
    } catch (e) {
      console.error('netsQrPage unexpected error:', e);
      req.flash('error', 'Something went wrong.');
      return res.redirect('/checkout');
    }
  },

  netsCheckStatus(req, res) {
    const txn = req.query.txnRetrievalRef;
    if (!txn) return res.status(400).json({ error: 'Missing txnRetrievalRef' });

    netsService.queryStatus(txn)
      .then(function (result) {
        return res.json({ status: result.status });
      })
      .catch(function (err) {
        console.error(
          'NETS queryStatus error:',
          err && err.response ? err.response.data : err
        );
        return res.json({ status: 'FAIL' });
      });
  },

  // POST /nets/confirm — finalize NETS payment
  netsConfirmPayment(req, res) {
    const userId = req.session.user && req.session.user.id;
    const userEmail = req.session.user && req.session.user.email;
    const userName = req.session.user && req.session.user.name;

    const result = req.body.result; // "success" or "fail"

    if (!userId) {
      req.flash("error", "Please log in again.");
      return res.redirect("/login");
    }

    if (result !== "success") {
      req.flash("error", "NETS payment failed.");
      return res.redirect("/netsTxnFailStatus");
    }

    const cart = req.session.netsPendingCart;
    if (!cart || cart.length === 0) {
      req.flash("error", "No pending NETS payment found.");
      return res.redirect("/checkout");
    }

    // ✅ MUST use NETS txn id from NETS initTransaction step (stored in session)
    const txnRetrievalRef = req.session.netsTxnRetrievalRef || null;
    if (!txnRetrievalRef) {
      console.warn("⚠️ netsTxnRetrievalRef missing in session. req.body:", req.body);
      req.flash("error", "Missing NETS transaction reference. Please try again.");
      return res.redirect("/checkout");
    }

    // Prepare email data early (cart snapshot)
    const orderItemsForEmail = [];
    let totalAmount = 0;

    cart.forEach(function (item) {
      const unit = Number(item.price);
      const qty = Number(item.quantity);
      totalAmount += unit * qty;

      orderItemsForEmail.push({
        name: item.productName,
        qty: qty
      });
    });

    // Create order + items + reduce stock + clear cart
    const ts = Date.now().toString(36).toUpperCase();
    const createdOrderId = "ORD-" + ts;

    Orders.create({
      user_id: userId,
      referenceId: "REF-" + ts,
      orderId: createdOrderId,
      transactionId: txnRetrievalRef,   // ✅ REAL NETS txn_retrieval_ref ONLY
      paymentMode: "NETS",
      status: "PAID"
    }, function (err3, newOrder) {
      if (err3 || !newOrder) {
        console.error("Orders.create NETS error:", err3);
        req.flash("error", "Order creation failed.");
        return res.redirect("/checkout");
      }

      const localOrderId = newOrder.id;
      const safeOrderId = newOrder.orderId || createdOrderId || localOrderId;
      const safeTxnId = newOrder.transactionId || txnRetrievalRef; // ✅ no generated fallback

      let remaining = cart.length;
      let failed = false;

      cart.forEach(function (item) {
        const unit = Number(item.price);
        const qty = Number(item.quantity);

        OrderItems.addItem({
          order_id: localOrderId,
          product_id: item.product_id,
          product_name: item.productName,
          unit_price: unit,
          quantity: qty,
          subtotal: unit * qty
        }, function (oiErr) {
          if (failed) return;

          if (oiErr) {
            failed = true;
            console.error("OrderItems.addItem error:", oiErr);
            req.flash("error", "Failed to create order items.");
            return res.redirect("/checkout");
          }

          Product.decreaseStock(item.product_id, qty, function (stErr) {
            if (failed) return;

            if (stErr) {
              failed = true;
              console.error("Stock update failed:", stErr);
              req.flash("error", "Stock update failed.");
              return res.redirect("/checkout");
            }

            remaining -= 1;

            if (remaining === 0) {
              CartItems.clearUserCart(userId, function (ccErr) {
                if (ccErr) console.error("Cart clear failed:", ccErr);

                // Clear NETS session data so it cannot be reused
                req.session.netsPendingCart = null;
                req.session.netsTxnRetrievalRef = null;

                // ✅ Send NETS payment confirmation email (non-blocking)
                if (userEmail) {
                  sendMail(
                    userEmail,
                    "Payment Successful - Order #" + safeOrderId,
                    paymentSuccessTemplate({
                      name: userName,
                      orderId: safeOrderId,
                      amount: totalAmount,
                      method: "NETS QR",
                      txnId: safeTxnId,
                      transactionRef: safeTxnId,
                      items: orderItemsForEmail,
                      supportEmail: process.env.SUPPORT_EMAIL
                    })
                  ).catch(function (e) {
                    console.error("NETS email send failed:", e && e.message ? e.message : e);
                  });
                }

                req.flash("success", "NETS payment successful!");
                return res.redirect("/orders/" + localOrderId);
              });
            }
          });
        });
      });
    });
  },



  netsFailPage(req, res) {
    // Optional: clear pending cart so user can retry cleanly
    req.session.netsPendingCart = null;

    // show a small fail page that redirects back to checkout
    return res.render('netsTxnFailStatus', { user: req.session.user });
  },

  // POST /api/stripe/create-checkout-session
  stripeCreateCheckoutSession(req, res) {
    const userId = req.session.user.id;

    const stripe = stripeSvc.getStripeClient();

    CartItems.getAllByUser(userId, function (err, cart) {
      if (err || !cart || cart.length === 0) {
        return res.status(400).json({ error: "Cart is empty." });
      }

      // Build Stripe line_items from cart
      const lineItems = cart.map(function (item) {
        return {
          quantity: Number(item.quantity),
          price_data: {
            currency: "sgd",
            product_data: {
              name: item.productName
            },
            // Stripe amount is in cents
            unit_amount: Math.round(Number(item.price) * 100)
          }
        };
      });

      // Save snapshot (same idea as your PayPal flow)
      req.session.stripePendingCart = cart;

      const baseUrl = req.protocol + "://" + req.get("host");

      stripe.checkout.sessions.create({
        mode: "payment",
        line_items: lineItems,
        success_url: baseUrl + "/stripe/success?session_id={CHECKOUT_SESSION_ID}",
        cancel_url: baseUrl + "/stripe/cancel",
        metadata: {
          userId: String(userId)
        }
      })
      .then(function (session) {
        // Return the hosted checkout URL so frontend can redirect
        return res.json({ url: session.url });
      })
      .catch(function (e) {
        console.error("Stripe create session error:", e);
        return res.status(500).json({ error: "Stripe failed to create session." });
      });
    });
  },

  // GET /stripe/success
  stripeSuccess(req, res) {
    const userId = req.session.user && req.session.user.id;
    const userEmail = req.session.user && req.session.user.email;
    const userName = req.session.user && (req.session.user.username || req.session.user.name);

    const stripe = stripeSvc.getStripeClient();

    const sessionId = req.query.session_id;
    if (!sessionId) {
      req.flash("error", "Missing Stripe session_id.");
      return res.redirect("/checkout");
    }

    stripe.checkout.sessions.retrieve(sessionId)
      .then(function (session) {
        if (!session || String(session.payment_status).toLowerCase() !== "paid") {
          req.flash("error", "Stripe payment not completed.");
          return res.redirect("/checkout");
        }

        const cartItems = req.session.stripePendingCart;
        if (!cartItems || cartItems.length === 0) {
          req.flash("error", "No pending cart found for Stripe.");
          return res.redirect("/checkout");
        }

        // Prepare email data early (cart snapshot)
        const orderItemsForEmail = [];
        let totalAmount = 0;

        cartItems.forEach(function (item) {
          const unit = Number(item.price);
          const qty = Number(item.quantity);
          totalAmount += unit * qty;

          orderItemsForEmail.push({
            name: item.productName,
            qty: qty
          });
        });

        const txId = session.payment_intent || session.id;

        // Create local order
        const ts = Date.now().toString(36).toUpperCase();
        Orders.create({
          user_id: userId,
          referenceId: "REF-" + ts,
          orderId: "ORD-" + ts,
          transactionId: txId,
          paymentMode: "STRIPE",
          status: "PAID"
        }, function (err3, newOrder) {
          if (err3) {
            console.error("Orders.create error:", err3);
            req.flash("error", "Order creation failed.");
            return res.redirect("/checkout");
          }

          const localOrderId = newOrder.id;
          let remaining = cartItems.length;
          let failed = false;

          cartItems.forEach(function (item) {
            const unit = Number(item.price);
            const qty = Number(item.quantity);
            const subtotal = unit * qty;

            OrderItems.addItem({
              order_id: localOrderId,
              product_id: item.product_id,
              product_name: item.productName,
              unit_price: unit,
              quantity: qty,
              subtotal: subtotal
            }, function (err4) {
              if (failed) return;

              if (err4) {
                failed = true;
                console.error("OrderItems.addItem error:", err4);
                req.flash("error", "Failed to create order items.");
                return res.redirect("/checkout");
              }

              Product.decreaseStock(item.product_id, qty, function (err5) {
                if (failed) return;

                if (err5) {
                  failed = true;
                  console.error("Stock update failed:", err5);
                  req.flash("error", "Stock update failed.");
                  return res.redirect("/checkout");
                }

                remaining -= 1;

                if (remaining === 0) {
                  CartItems.clearUserCart(userId, function (ccErr) {
                    if (ccErr) console.error("Cart clear failed:", ccErr);

                    req.session.stripePendingCart = null;

                    // ✅ Send Stripe payment confirmation email (non-blocking)
                    if (userEmail) {
                      sendMail(
                        userEmail,
                        "Payment Successful - Order #" + (newOrder.orderId || localOrderId),
                        paymentSuccessTemplate({
                          name: userName,
                          orderId: newOrder.orderId || localOrderId,
                          amount: totalAmount,
                          method: "Stripe",
                          txnId: txId,
                          items: orderItemsForEmail,
                          supportEmail: process.env.SUPPORT_EMAIL
                        })
                      ).catch(function (e) {
                        console.error("Stripe email send failed:", e && e.message ? e.message : e);
                      });
                    } else {
                      console.log("No user email found in session; skipping Stripe email");
                    }

                    req.flash("success", "Stripe payment successful!");
                    return res.redirect("/orders/" + localOrderId);
                  });
                }
              });
            });
          });
        });
      })
      .catch(function (e) {
        console.error("Stripe retrieve session error:", e);
        req.flash("error", "Stripe verification failed.");
        return res.redirect("/checkout");
      });
  },

  // GET /stripe/cancel
  stripeCancel(req, res) {
    req.session.stripePendingCart = null;
    req.flash("error", "Stripe payment cancelled.");
    return res.redirect("/checkout");
  },

};

module.exports = cartController;
