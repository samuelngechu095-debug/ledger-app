const { createClient } = require('@supabase/supabase-js');

// Dates are handled in UTC so results don't depend on the server's timezone.
function isoDateOffset(daysFromToday) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysFromToday);
  return d.toISOString().slice(0, 10);
}

async function sendEmail({ to, subject, text }) {
  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.SENDGRID_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: process.env.REMINDER_FROM_EMAIL, name: 'Ledger' },
      subject,
      content: [{ type: 'text/plain', value: text }]
    })
  });

  // SendGrid returns 202 Accepted on success
  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`SendGrid ${res.status}: ${errBody}`);
  }
}

exports.handler = async () => {
  if (!process.env.SENDGRID_API_KEY || !process.env.REMINDER_FROM_EMAIL) {
    console.error('Missing SENDGRID_API_KEY or REMINDER_FROM_EMAIL');
    return { statusCode: 500, body: 'Email settings are not configured' };
  }

  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // Remind exactly 3 days ahead and 1 day ahead, so each date triggers
  // two emails in total instead of one every day.
  const in3 = isoDateOffset(3);
  const in1 = isoDateOffset(1);

  const { data: subs, error } = await supabase
    .from('subscriptions')
    .select('*')
    .or(`trial_end.in.(${in1},${in3}),next_bill.in.(${in1},${in3})`);

  if (error) {
    console.error('Failed to fetch subscriptions:', error);
    return { statusCode: 500, body: 'Query failed' };
  }
  if (!subs || subs.length === 0) {
    return { statusCode: 200, body: 'No reminders due today' };
  }

  // Look up each user's email address once
  const userIds = [...new Set(subs.map(s => s.user_id))];
  const emailByUser = {};
  await Promise.all(userIds.map(async (uid) => {
    const { data, error: userErr } = await supabase.auth.admin.getUserById(uid);
    if (!userErr && data && data.user) emailByUser[uid] = data.user.email;
  }));

  let sent = 0;
  let failed = 0;

  for (const sub of subs) {
    const toEmail = emailByUser[sub.user_id];
    if (!toEmail) continue;

    const trialDue = sub.trial_end === in1 || sub.trial_end === in3;
    const dateLabel = trialDue ? sub.trial_end : sub.next_bill;
    const daysAway = dateLabel === in1 ? 1 : 3;
    const when = daysAway === 1 ? 'tomorrow' : 'in 3 days';

    const subject = trialDue
      ? `Your ${sub.name} free trial ends ${when}`
      : `${sub.name} renews ${when}`;

    const text = trialDue
      ? `Heads up: your free trial for ${sub.name} ends on ${dateLabel} (${when}). Cancel before then if you don't want to be charged.\n\n- Ledger`
      : `Heads up: ${sub.name} ($${sub.price}/${sub.cycle === 'yearly' ? 'year' : 'month'}) renews on ${dateLabel} (${when}).\n\n- Ledger`;

    try {
      await sendEmail({ to: toEmail, subject, text });
      sent++;
    } catch (e) {
      failed++;
      console.error('Reminder failed for subscription', sub.id, e.message);
    }
  }

  const summary = `Reminders sent: ${sent}, failed: ${failed}`;
  console.log(summary);
  return { statusCode: failed > 0 && sent === 0 ? 500 : 200, body: summary };
};
