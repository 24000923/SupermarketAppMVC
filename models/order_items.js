// models/order_itemsModel.js
const db = require('../db');

const OrderItemsModel = {
  // Get all items for a specific order
  getAllByOrder(orderId, callback) {
    const sql = `
      SELECT id, order_id, product_id, product_name, unit_price, quantity, subtotal
      FROM order_items
      WHERE order_id = ?
    `;
    db.query(sql, [orderId], callback);
  },

  // Add a product to an order
  // data = { order_id, product_id, product_name, unit_price, quantity }
  addItem(data, callback) {
    const unitPrice = Number(data.unit_price);
    const quantity = Number(data.quantity);

    const subtotal = unitPrice * quantity;

    const sql = `
      INSERT INTO order_items 
        (order_id, product_id, product_name, unit_price, quantity, subtotal)
      VALUES (?, ?, ?, ?, ?, ?)
    `;

    const params = [
      data.order_id,
      data.product_id,
      data.product_name,
      unitPrice,
      quantity,
      subtotal
    ];

    db.query(sql, params, callback);
  },

  // Update quantity (optional)
  updateQuantity(orderItemId, quantity, callback) {
    const quantityNum = Number(quantity);

    const sql = `
      UPDATE order_items
      SET quantity = ?, subtotal = (unit_price * ?)
      WHERE id = ?
    `;

    db.query(sql, [quantityNum, quantityNum, orderItemId], callback);
  },

  // Remove a single order item
  removeItem(orderItemId, callback) {
    const sql = `DELETE FROM order_items WHERE id = ?`;
    db.query(sql, [orderItemId], callback);
  },

  // Clear all items belonging to an order
  clearOrder(orderId, callback) {
    const sql = `DELETE FROM order_items WHERE order_id = ?`;
    db.query(sql, [orderId], callback);
  }
};

module.exports = OrderItemsModel;
