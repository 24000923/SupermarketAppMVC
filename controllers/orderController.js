// controllers/orderController.js
const Orders = require('../models/orders');
const OrderItems = require('../models/order_items');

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
  }
};

module.exports = orderController;