const nodemailer = require("nodemailer");

function createTransporter() {
  const port = Number(process.env.EMAIL_PORT || 465);

  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: port,
    secure: String(process.env.EMAIL_SECURE) === "true", // true for 465
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });
}

async function sendMail(to, subject, html) {
  if (!to) return;

  const transporter = createTransporter();

  await transporter.sendMail({
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
    to: to,
    subject: subject,
    html: html,
  });
}

module.exports = { sendMail };
