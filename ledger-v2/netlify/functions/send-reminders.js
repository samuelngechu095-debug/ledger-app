const { createClient } = require('@supabase/supabase-js');

exports.handler = async () => {
  const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const windowEnd = new Date(today);
  windowEnd.setDate(windowEnd.getDate() + 3); // remind 3 days ahead

  const todayStr = today.toISOString().slice(0, 10);
  const windowEndStr = windowEnd.toISOString().slice(0, 10);

  // Find subscriptions with a trial end or next bill date landing in the
  // next 3 days (inclusive), that haven't already been reminded today.
  const { data: subs, error } = await supabase
    .from('subscriptions')
    .select('*')
    .or(
      `and(trial_end.gte.${todayStr},trial_end.lte.${windowEndStr}),and(next_bill.gte.${todayStr},next_bill.lte.${windowEndStr})`
    );

  if (error) {
    console.error('Failed to fetch subscriptions:', error);
    return { statusCode: 500, body: 'Query failed' };
  }
  if (!subs || subs.length === 0) {
    return { statusCode: 200, body: 'No reminders due' };
  }

  // Get emails for the relevant users via Supabase Admin API
  const userIds = [...new Set(subs.map(s => s.user_id))];
  const emailByUser = {};
  for (const uid of userIds) {
    const { data, error: userErr } = await supabase.auth.admin.getUserById(uid);
    if (!userErr && data && data.user) {
      emailByUser[uid] = data.user.email;
    }
  }

  let sent = 0;
  for (const sub of subs) {
    const toEmail = emailByUser[sub.user_id];
    if (!toEmail) continue;

    const isTrial = sub.trial_end && sub.trial_end >= todayStr && sub.trial_end <= windowEndStr;
    const dateLabel = isTrial ? sub.trial_end : sub.next_bill;
    const subject = isTrial
      ? `Your ${sub.name} trial ends soon`
      : `${sub.name} renews soon`;
    const bodyText = isTrial
      ? `Heads up — your free trial for ${sub.name} ends on ${dateLabel}. Cancel before then if you don't want to be charged.`
      : `Heads up — ${sub.name} (${sub.price} ${sub.cycle}) renews on ${dateLabel}.`;

    try {
      await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: process.env.REMINDER_FROM_EMAIL || 'Ledger <onboarding@resend.dev>',
          to: toEmail,
          subject,
          text: bodyText
        })
      });
      sent++;
    } catch (e) {
      console.error('Failed to send reminder for', sub.id, e);
    }
  }

  return { statusCode: 200, body: `Sent ${sent} reminder(s)` };
};
