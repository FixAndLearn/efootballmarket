# Deploy the Paywave source changes

The Vercel environment variables are staged, but the source changes are still only in this workspace. This ZIP is a full source snapshot (it excludes `node_modules`, `.next`, and any real `.env` files). It does not contain API credentials.

## If you have a local clone of `FixAndLearn/efootballmarket`

1. Make a backup of your local repo first.
2. Extract this ZIP over the repo folder, keeping the repo's existing `.git` directory. The ZIP has no `.git` folder.
3. From the repo folder run:

   ```bash
   npm ci
   npm run typecheck
   npm run lint -- --no-cache
   ```

4. Review `git status`, then commit and push to the production branch connected to Vercel:

   ```bash
   git add -A
   git commit -m "Integrate Paywave Express collections"
   git push origin <production-branch>
   ```

5. Wait for Vercel to finish the deployment and confirm it is Ready. Do not start a live payment until then.
6. In Paywave's webhook form, use the callback URL from the conversation, which includes the configured `PAYWAVE_WEBHOOK_SECRET` query parameter.

Vercel environment variables already staged: `PAYWAVE_API_KEY` (sensitive), `PAYWAVE_EMAIL`, `PAYWAVE_WEBHOOK_SECRET` (sensitive), and `INCOMING_PAYMENT_PROVIDER=paywave`. They are set for Production and Preview, except the provider selector, which is set for all environments. A deployment is required before the running app sees them.

## Important

- Do not upload or commit an `.env` file or any API key.
- Existing incoming-payment code remains for history/rollback; new incoming marketplace and tournament collections default to Paywave. Seller withdrawals remain on the existing M-Pesa B2C path.
- The screenshot exposed the Paywave API key; contact Paywave support about invalidating it if rotation is not available through the dashboard.
- No deployment or live payment test has been performed from this session.
