function formatMoney(amount) {
  // amount might be number/string; keep it safe
  const num = Number(amount || 0);
  return num.toFixed(2);
}

function paymentSuccessTemplate(data) {
  // data: { name, orderId, amount, method, txnId, items, supportEmail }
  const itemsHtml = (data.items || [])
    .slice(0, 6)
    .map(function (it) {
      return "<li>" + it.name + " × " + it.qty + "</li>";
    })
    .join("");

  return `
    <div style="font-family:Arial,sans-serif;line-height:1.4">
      <h2>Payment Successful ✅</h2>
      <p>Hi ${data.name || "there"},</p>
      <p>We’ve received your payment for <b>Order #${data.orderId}</b>.</p>

      <h3>Payment details</h3>
      <ul>
        <li><b>Amount:</b> $${formatMoney(data.amount)}</li>
        <li><b>Method:</b> ${data.method || "-"}</li>
        <li><b>Transaction Ref:</b> ${data.txnId || "-"}</li>
      </ul>

      ${
        itemsHtml
          ? `<h3>Order summary</h3><ul>${itemsHtml}</ul>`
          : ""
      }

      <p>If you need help, reply to this email or contact: <b>${data.supportEmail || "-"}</b></p>
      <p style="color:#666">Thank you!</p>
    </div>
  `;
}

function refundSuccessTemplate(data) {
  // data: { name, orderId, refundAmount, method, refundRef, supportEmail }
  return `
    <div style="font-family:Arial,sans-serif;line-height:1.4">
      <h2>Refund Processed ✅</h2>
      <p>Hi ${data.name || "there"},</p>
      <p>Your refund for <b>Order #${data.orderId}</b> has been processed.</p>

      <h3>Refund details</h3>
      <ul>
        <li><b>Refund Amount:</b> $${formatMoney(data.refundAmount)}</li>
        <li><b>Method:</b> ${data.method || "-"}</li>
        <li><b>Refund Ref:</b> ${data.refundRef || "-"}</li>
      </ul>

      <p>If you need help, contact: <b>${data.supportEmail || "-"}</b></p>
      <p style="color:#666">Thank you!</p>
    </div>
  `;
}

module.exports = { paymentSuccessTemplate, refundSuccessTemplate };
