# Setting up Ledger with real accounts and payments

This upgrades your app from local-only storage to real accounts (Supabase) and
real payments (Stripe). Follow these in order — each step gives you a value
to paste into the code.

## Part 1: Supabase (accounts + database)

1. Go to https://supabase.com and create a free account, then "New project."
2. Once it's created, open the SQL Editor (left sidebar) and run this:

```sql
create table profiles (
  id uuid references auth.users primary key,
  is_pro boolean default false
);

create table subscriptions (
  id text primary key,
  user_id uuid references auth.users not null,
  name text not null,
  price numeric not null,
  cycle text not null,
  next_bill date,
  trial_end date,
  created_at timestamp default now()
);

alter table profiles enable row level security;
alter table subscriptions enable row level security;

create policy "Users see own profile" on profiles
  for select using (auth.uid() = id);

create policy "Users manage own subscriptions" on subscriptions
  for all using (auth.uid() = user_id);

create function public.handle_new_user() returns trigger as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
```

3. Go to Project Settings → API. Copy:
   - **Project URL** → paste into `index.html` as `SUPABASE_URL`
   - **anon public key** → paste into `index.html` as `SUPABASE_ANON_KEY`
   - **service_role key** (keep this secret!) → you'll add it to Netlify env
     vars in Part 3, never put it in index.html

4. Go to Authentication → Providers, and make sure Email is enabled with
   "Confirm email" off (or on, your choice) and magic link enabled — it is
   by default.

5. Under Authentication → URL Configuration, add your future Netlify site
   URL (e.g. `https://your-site.netlify.app`) to both Site URL and Redirect
   URLs, so magic links redirect back correctly. You can update this after
   you deploy and know your real URL.

## Part 2: Paystack (payments)

Paystack is used instead of Stripe since Stripe doesn't support Kenya-based
merchants. Paystack is Stripe-owned, works the same way, and also supports
M-Pesa.

1. Go to https://paystack.com and create an account with your Kenyan
   business/individual details. Start in **test mode** (toggle near the
   top of the dashboard).
2. Go to Payments → Plans → Create plan. Name it "Ledger Pro", set the
   amount (around KSh 385, or USD 2.99 if your account supports USD
   billing), billing interval **Monthly**.
3. Copy the **Plan Code** (`PLN_...`) → paste into `index.html` as
   `PAYSTACK_PLAN_CODE`.
4. Go to Settings → API Keys & Webhooks. Copy the **Public Key**
   (`pk_test_...` in test mode) → paste into `index.html` as
   `PAYSTACK_PUBLIC_KEY`.
5. Copy the **Secret Key** (`sk_test_...`) — you'll add this to Netlify
   env vars in Part 3, never to `index.html`.
6. On the same API Keys & Webhooks page, set your **Webhook URL** to:
   `https://your-site.netlify.app/.netlify/functions/paystack-webhook`
   Paystack will sign every webhook request with your secret key — the
   function verifies that signature automatically, no separate signing
   secret needed like Stripe.

## Part 3: Netlify (deploy with functions)

Functions need a proper build step, so this time use GitHub instead of
drag-and-drop:

1. Create a free GitHub account if you don't have one, and a new repository.
2. Upload this whole folder's contents to that repository (GitHub's web
   UI lets you drag files in directly — no command line needed).
3. In Netlify, "Add new site" → "Import an existing project" → connect
   GitHub → pick your repo. Leave build settings as-is (no build command
   needed) and deploy.
4. Once deployed, go to Site settings → Environment variables and add:
   - `PAYSTACK_SECRET_KEY` — from Paystack Part 2 step 5
   - `SUPABASE_URL` — same as Supabase Part 1 step 3
   - `SUPABASE_SERVICE_ROLE_KEY` — from Supabase Part 1 step 3
5. Trigger a redeploy (Deploys tab → Trigger deploy) so the env vars take
   effect.
6. Go back and update the redirect URLs in Supabase (Part 1 step 5) and
   the webhook URL in Paystack (Part 2 step 6) with your real Netlify URL
   if you hadn't yet.

## Testing it

- While Paystack is in test mode, use test card `4084 0840 8408 4081`,
  any future expiry, CVV `408`, and OTP `123456` to simulate a real
  payment without being charged.
- Switch to live mode in Paystack (and swap `pk_test_...`/`sk_test_...`
  for `pk_live_...`/`sk_live_...`) once you're ready to accept real
  payments.

## If something doesn't work

- Blank page / login not working → double check `SUPABASE_URL` and
  `SUPABASE_ANON_KEY` are pasted correctly in `index.html`.
- Payment succeeds but Pro status doesn't unlock → check Netlify's function
  logs (Site → Functions → paystack-webhook) for errors, and confirm all
  three environment variables are set correctly.
