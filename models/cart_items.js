// models/cart_itemsModel.js
const db = require('../db');

const CartItemsModel = {
  // Get all cart items for a specific user
  getAllByUser(userId, callback) {
    const sql = `
      SELECT ci.id,
             ci.user_id,
             ci.product_id,
             ci.quantity,
             p.productName,
             p.price,
             p.image,
             p.quantity AS stock  
      FROM cart_items ci
      JOIN products p ON ci.product_id = p.id
      WHERE ci.user_id = ?
    `;
    db.query(sql, [userId], callback);
  },

  // Add a product to user's cart
  addItem(userId, productId, quantity, callback) {
    const sql = `
      INSERT INTO cart_items (user_id, product_id, quantity)
      VALUES (?, ?, ?)
    `;
    db.query(sql, [userId, productId, quantity], callback);
  },

  // Update quantity for existing cart item
  updateQuantity(userId, productId, quantity, callback) {
    const sql = `
      UPDATE cart_items
      SET quantity = ?
      WHERE user_id = ? AND product_id = ?
    `;
    db.query(sql, [quantity, userId, productId], callback);
  },

  // Remove one cart item
  removeItem(userId, productId, callback) {
    const sql = `
      DELETE FROM cart_items
      WHERE user_id = ? AND product_id = ?
    `;
    db.query(sql, [userId, productId], callback);
  },

  // Clear all cart items for a user
  clearUserCart(userId, callback) {
    const sql = `
      DELETE FROM cart_items
      WHERE user_id = ?
    `;
    db.query(sql, [userId], callback);
  }
};

module.exports = CartItemsModel;
