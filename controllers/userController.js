// controllers/userController.js
const User = require('../models/user');
const db = require('../db'); // used for login/register authentication
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');
const e = require('connect-flash');

const userController = {
  // GET /users  -> render a user list page (no JSON)
  list(req, res) {
    const options = {
      sortField: req.query.sortField,
      sortDir: req.query.sortDir
    };

    User.getAll(function (err, rows) {
      if (err) {
        console.error('Error fetching users:', err);
        req.flash('error', 'Failed to load users.');
        return res.redirect('/inventory'); 
      }

      res.render('users', {
        user: req.session.user,         
        users: rows,    
        errors: req.flash('error'),
        messages: req.flash('success')           
      });
    }, options);
  },

  // GET /users/:id  -> render user detail page (no JSON)
  getById(req, res) {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) {
      req.flash('error', 'Invalid user ID.');
      return res.redirect('/users');
    }

    User.getById(id, function (err, userRecord) {
      if (err) {
        console.error('Error fetching user:', err);
        req.flash('error', 'Failed to load user.');
        return res.redirect('/users');
      }
      if (!userRecord) {
        req.flash('error', 'User not found.');
        return res.redirect('/users');
      }

      res.render('userDetails', {
        user: req.session.user,   // logged-in user
        userDetails: userRecord   // the user we are viewing
      });
    });
  },

  // POST /login
  login(req, res) {
    const email = req.body && req.body.email;
    const password = req.body && req.body.password;

    if (!email || !password) {
      req.flash('error', 'All fields are required.');
      return res.redirect('/login');
    }

    const sql = 'SELECT * FROM users WHERE email = ? AND password = SHA1(?)';
    db.query(sql, [email, password], function (err, rows) {
      if (err) {
        console.error('Login error:', err);
        req.flash('error', 'Server error. Please try again.');
        return res.redirect('/login');
      }

      if (!rows || rows.length === 0) {
        req.flash('error', 'Invalid email or password.');
        return res.redirect('/login');
      }

      const user = rows[0];

      // CASE 1: User ALREADY has 2FA enabled -> go to /2fa
      if (user.twofa_enabled && user.twofa_secret) {
        // store a "pending" user in session (NOT fully logged in yet)
        req.session.pending2faUser = {
          id: user.id,
          username: user.username,
          email: user.email,
          role: user.role,
          twofa_secret: user.twofa_secret
        };
        return res.redirect('/2fa');   // show verify2fa.ejs
      }

      // CASE 2: First time / 2FA NOT enabled -> force them to enable it
      req.session.user = {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role
      };

      // You want 2FA to be compulsory, so send them straight to setup page
      req.flash('success', 'Login successful. Please enable 2FA to continue.');
      return res.redirect('/enable-2fa');
    });
  },


  // POST /register
  register(req, res) {
    const username = req.body && req.body.username;
    const email = req.body && req.body.email;
    const password = req.body && req.body.password;
    const address = req.body && req.body.address;
    const contact = req.body && req.body.contact;
    const role = "user"; // Force all registerations to user 

    // Validation
    if (!username || !email || !password || !address || !contact || !role) {
      req.flash('error', 'All fields are required.');
      req.flash('formData', req.body);
      return res.redirect('/register');
    }

    if (password.length < 6) {
      req.flash('error', 'Password must be at least 6 characters long.');
      req.flash('formData', req.body);
      return res.redirect('/register');
    }

    if (!/^[0-9]{8,15}$/.test(contact)) {
      req.flash('error', 'Contact number must contain only digits (8-15 digits).');
      req.flash('formData', req.body);
      return res.redirect('/register');
    }

    const sql = ''
      + 'INSERT INTO users (username, email, password, address, contact, role) '
      + 'VALUES (?, ?, SHA1(?), ?, ?, ?)';

    db.query(sql, [username, email, password, address, contact, role], function (err) {
      if (err) {
        console.error('Error registering user:', err);
        req.flash('error', 'Registration failed. Try again.');
        return res.redirect('/register');
      }

      req.flash('success', 'Registration successful! Please log in.');
      return res.redirect('/login');
    });
  },

  // GET /logout
  logout(req, res) {
    req.session.destroy(function () {
      res.redirect('/');
    });
  },

  // GET /enable-2fa  — show QR code to set up Google Authenticator
  enable2FA(req, res) {
    if (!req.session.user) {
      req.flash('error', 'Please log in to enable 2FA.');
      return res.redirect('/login');
    }

    // generate a secret for this user (but not saved yet)
    const secret = speakeasy.generateSecret({
      name: 'Supermarket 🛒('+ req.session.user.email + ')'
    });

    // store it temporarily in session
    req.session.temp2FASecret = secret.base32;

    // convert otpauth URL to QR image
    QRCode.toDataURL(secret.otpauth_url, function (err, dataUrl) {
      if (err) {
        console.error('QR code error:', err);
        req.flash('error', 'Failed to generate QR code.');
        return res.redirect('/shopping'); // or profile page
      }

      res.render('enable2fa', {
        user: req.session.user,
        qrCode: dataUrl,
        secret: secret.base32,
        messages: req.flash('success'),
        errors: req.flash('error')
      });
    });
  },

  // POST /enable-2fa  — user enters first 6-digit code to confirm
  verifyEnable2FA(req, res) {
    if (!req.session.user) {
      req.flash('error', 'Please log in to enable 2FA.');
      return res.redirect('/login');
    }

    const userToken = req.body && req.body.token;
    const secret = req.session.temp2FASecret;

    if (!secret) {
      req.flash('error', 'No 2FA setup in progress.');
      return res.redirect('/enable-2fa');
    }

    if (!userToken) {
      req.flash('error', 'Please enter the 6-digit code.');
      return res.redirect('/enable-2fa');
    }

    const verified = speakeasy.totp.verify({
      secret: secret,
      encoding: 'base32',
      token: userToken,
      window: 1
    });

    if (!verified) {
      req.flash('error', 'Invalid code. Please try again.');
      return res.redirect('/enable-2fa');
    }

    // Save secret permanently to DB
    // You MUST have this in your User model:
    // setTwoFASecret(userId, secret, callback) -> UPDATE users SET twofa_secret=?, twofa_enabled=1 WHERE id=?
    User.setTwoFASecret(req.session.user.id, secret, function (err) {
      if (err) {
        console.error('Error saving 2FA secret:', err);
        req.flash('error', 'Could not enable 2FA. Try again.');
        return res.redirect('/enable-2fa');
      }

      delete req.session.temp2FASecret;

      req.flash('success', 'Two-factor authentication enabled successfully!');
      return res.redirect('/shopping'); // or /account
    });
  },

  // GET /2fa  — page shown after password login if 2FA is enabled
  twoFAPage(req, res) {
    // if no pending user, send back to login
    if (!req.session.pending2faUser) {
      req.flash('error', 'Please log in first.');
      return res.redirect('/login');
    }

    res.render('verify2fa', {
      user: null, // not fully logged in yet
      messages: req.flash('success'),
      errors: req.flash('error')
    });
  },

  // POST /2fa — check Google Authenticator code and finish login
  verify2FA(req, res) {
    const token = req.body && req.body.token;
    const pending = req.session.pending2faUser;

    if (!pending) {
      req.flash('error', 'Session expired. Please log in again.');
      return res.redirect('/login');
    }

    if (!token) {
      req.flash('error', 'Please enter your 6-digit code.');
      return res.redirect('/2fa');
    }

    const verified = speakeasy.totp.verify({
      secret: pending.twofa_secret,
      encoding: 'base32',
      token: token,
      window: 1
    });

    if (!verified) {
      req.flash('error', 'Invalid or expired 2FA code.');
      return res.redirect('/2fa');
    }

    // Finalize login → promote pending user to full user session
    req.session.user = {
      id: pending.id,
      username: pending.username,
      email: pending.email,
      role: pending.role
    };
    delete req.session.pending2faUser;

    req.flash('success', '2FA verified. Login successful!');
    if (req.session.user.role === 'admin') return res.redirect('/inventory');
    return res.redirect('/shopping');
  },

  // POST /users/:id/role  -> change user's role
  updateUserRole(req, res) {
    const id = parseInt(req.params.id, 10);
    const newRole = req.body.role;

    if (Number.isNaN(id)) {
      req.flash('error', 'Invalid user ID.');
      return res.redirect('/users');
    }

    // Restrict allowed roles (optional but good)
    const allowedRoles = ['admin', 'user', 'customer'];
    if (!allowedRoles.includes(newRole)) {
      req.flash('error', 'Invalid role selected.');
      return res.redirect('/users');
    }

    // Prevent changing your own admin role
    if (req.session.user && req.session.user.id === id) {
      req.flash('error', 'You cannot change your own role.');
      return res.redirect('/users');
    }

    // Perform update
    User.updateRole(id, newRole, function (err) {
      if (err) {
        console.error('Error updating user role:', err);
        req.flash('error', 'Failed to update user role.');
        return res.redirect('/users');
      }

      req.flash('success', 'User role updated successfully.');
      res.redirect('/users');
    });
  },

  deleteUser(req, res) {
    const id = parseInt(req.params.id, 10);

    if (Number.isNaN(id)) {
      req.flash('error', 'Invalid user ID.');
      return res.redirect('/users');
    }

    // Prevent deleting yourself
    if (req.session.user && req.session.user.id === id) {
      req.flash('error', 'You cannot delete your own account.');
      return res.redirect('/users');
    }

    // 1) Check if user has existing orders
    const checkSql = `SELECT COUNT(*) AS cnt FROM orders WHERE user_id = ?`;
    db.query(checkSql, [id], function (err, rows) {
      if (err) {
        console.error('Error checking order history:', err);
        req.flash('error', 'Server error while checking user orders.');
        return res.redirect('/users');
      }

      const orderCount = rows[0].cnt;

      if (orderCount > 0) {
        req.flash(
          'error',
          'Cannot delete this user because they have existing orders.'
        );
        return res.redirect('/users');
      }

      // 2) Safe to delete user
      User.deleteById(id, function (err2) {
        if (err2) {
          console.error('Error deleting user:', err2);
          req.flash('error', 'Failed to delete user.');
          return res.redirect('/users');
        }

        req.flash('success', 'User deleted successfully.');
        return res.redirect('/users');
      });
    });
  }
};

module.exports = userController;
