// controllers/cartController.js
// Cart controller that uses CartItemsModel (DB) + Product model + Orders + OrderItems.

const Product = require('../models/product');
const CartItems = require('../models/cart_items');     
const Orders = require('../models/orders');            
const OrderItems = require('../models/order_items');   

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
        req.flash('error', `${product.productName} is out of stock.`);
        return res.redirect('/shopping');
      }

      if (quantity > product.quantity) {
        req.flash('error', `Only ${product.quantity} left in stock.`);
        return res.redirect('/shopping');
      }

      CartItems.getAllByUser(userId, function (err2, rows) {
        if (err2) {
          req.flash('error', 'Error loading cart.');
          return res.redirect('/shopping');
        }

        const existing = (rows || []).find(ci => ci.product_id === productId);

        if (existing) {
          const newQty = existing.quantity + quantity;

          if (newQty > product.quantity) {
            req.flash('error', `Cannot exceed available stock (${product.quantity}).`);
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
            req.flash('success', `${product.productName} added to cart.`);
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
      res.redirect('/cart');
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
      res.redirect('/cart');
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

    // 1) Check product stock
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
        req.flash('error', 'You cannot buy more than ' + product.quantity + ' units of ' + product.productName + '.');
        return res.redirect('/cart');
      }

      // 2) Update cart item in DB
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
        cart: rows || []
      });
    });
  },

  // POST /checkout — validate stock, create order, reduce stock, clear cart
  placeOrder(req, res) {
    const userId = req.session.user.id;
    const paymentMode = req.body.paymentMode;

    if (!paymentMode) {
      req.flash('error', 'Select a payment mode.');
      return res.redirect('/checkout');
    }

    // Load cart items
    CartItems.getAllByUser(userId, function (err, cart) {
      if (err || !cart.length) {
        req.flash('error', 'Cart is empty.');
        return res.redirect('/cart');
      }

      // Step 1: Validate stock
      let itemsChecked = 0;
      let stockError = null;

      cart.forEach(item => {
        Product.getById(item.product_id, function (err2, product) {
          if (err2 || !product || product.quantity < item.quantity) {
            stockError = `Not enough stock for ${product ? product.productName : 'an item'}.`;
          }
          itemsChecked++;
          if (itemsChecked === cart.length) {
            if (stockError) {
              req.flash('error', stockError);
              return res.redirect('/cart');
            }
            createOrder(cart); // Continue if stock OK
          }
        });
      });

      // Step 2: Create Order + Order Items
      function createOrder(cartItems) {
        const ts = Date.now().toString(36).toUpperCase();
        const orderData = {
          user_id: userId,
          referenceId: 'REF-' + ts,
          orderId: 'ORD-' + ts,
          transactionId: null,
          paymentMode: paymentMode,
          status: 'PAID'
        };

        Orders.create(orderData, function (err3, newOrder) {
          if (err3) {
            req.flash('error', 'Order creation failed.');
            return res.redirect('/checkout');
          }

          const orderId = newOrder.id;
          let itemsRemaining = cartItems.length;

          // Insert each order item
          cartItems.forEach(item => {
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

              // Step 3: Reduce stock in database
              Product.decreaseStock(item.product_id, qty, function (err5) {
                if (err5) console.error('Stock update failed:', err5);

                itemsRemaining--;
                if (itemsRemaining === 0) finalizeOrder(orderId);
              });

            });
          });
        });
      }

      // Step 4: Clear cart and redirect
      function finalizeOrder(orderId) {
        CartItems.clearUserCart(userId, function () {
          req.flash('success', 'Order placed successfully!');
          return res.redirect('/orders/' + orderId);
        });
      }
    });
  }
};

module.exports = cartController;
