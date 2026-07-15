const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

exports.handler = async (event) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  const signature = event.headers['x-paystack-signature'];

  const hash = crypto
    .createHmac('sha512', secret)
    .update(event.body)
    .digest('hex');

  if (hash !== signature) {
    return { statusCode: 401, body: 'Invalid signature' };
  }

  const payload = JSON.parse(event.body);

  if (payload.event === 'charge.success' || payload.event === 'subscription.create') {
    const userId = payload.data && payload.data.metadata && payload.data.metadata.user_id;

    if (userId) {
      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      );
      const { error } = await supabase
        .from('profiles')
        .update({ is_pro: true })
        .eq('id', userId);

      if (error) {
        console.error('Failed to upgrade user:', error);
        return { statusCode: 500, body: 'Database update failed' };
      }
    }
  }

  return { statusCode: 200, body: JSON.stringify({ received: true }) };
};
