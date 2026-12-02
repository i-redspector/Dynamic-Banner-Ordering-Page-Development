# Bannerworks · Custom banner ordering

A responsive storefront with instant quotes, artwork upload, checkout and an admin catalog. The contest deployment uses **demo checkout**. It stores sample orders without collecting payment. Use sample contact details and artwork there.

[Open the public contest demo](https://i-redspector.github.io/Dynamic-Banner-Ordering-Page-Development/).
[Open the demo admin panel](https://i-redspector.github.io/Dynamic-Banner-Ordering-Page-Development/admin/).

- Storefront at `/`
- Admin at `/admin`
- Stripe webhook at `/api/stripe/webhook`

## Run locally

Use Node 24 or newer, then run:

```sh
npm ci
npm run build
npm start
```

Open `http://127.0.0.1:4173`. The local server uses SQLite and writes uploaded artwork under `.local/`. It binds to loopback for development. To use the local admin, set `ADMIN_KEY` to a randomly generated value of at least 32 characters in the shell before starting the server. Choose your own value and keep it private. For example, PowerShell can generate one for your local session.

```powershell
$env:ADMIN_KEY = node -p "require('node:crypto').randomBytes(32).toString('hex')"
npm start
```

The local admin key is available in that shell's `ADMIN_KEY` variable. Use it in the admin sign-in form. `PORT` and `LOCAL_DATA_DIR` can override the default port and storage path.

## Deploy and connect a PHP site

This project uses a standalone Cloudflare Worker, a D1 database and a private R2 bucket. The same pricing module runs in the browser and on the server. Splitting the order page onto a subdomain allows the existing PHP site to keep its current hosting and lets the order page deploy independently.

1. Build with `npm ci` and `npm run build`. The Worker entry point is `dist/server/index.js`. It includes the HTML, scripts, stylesheet and product image.
2. For a new ChatGPT Site, register it and set its project ID in `.openai/hosting.json`. Deploy the Worker with the manifest. Sites provisions the `DB` and `BUCKET` bindings and applies the SQL in `drizzle/`. For a direct Cloudflare deployment, bind a D1 database as `DB`, bind a private R2 bucket as `BUCKET`, and apply the numbered SQL migrations in `drizzle/` in order before serving traffic.
3. Configure `ADMIN_EMAIL` on ChatGPT Sites to allow the designated owner through ChatGPT sign-in. This option trusts the identity headers injected by Sites. On other hosts, leave it unset and configure a secret `ADMIN_KEY` with at least 32 random characters.
4. Point an ordering subdomain to the deployment and link it from the PHP site. Replace the logo and page header in `public/index.html` and `public/admin.html`, and match the site's styles in `public/styles.css`. The current theme uses sample Bannerworks branding. A same-origin integration can route the whole application through its own virtual host. A path-prefix deployment needs the root-relative links and API routes adapted to that prefix.
5. The current repository has no PHP site theme, MySQL connection or existing cart API. Connecting those assets or replacing D1 with MySQL requires the client's template and interface details. The existing PHP site can link straight to the ordering subdomain without a database change.

## Publish the contest demo on GitHub Pages

The `gh-pages` branch contains the public contest storefront and the owner-only demo admin interface. The Worker provides the catalog, order API and artwork downloads. Owner sign-in briefly opens the identity provider and then returns to the GitHub Pages admin link. The admin session lasts at most an hour and ends when the page is refreshed or closed.

1. On the Worker, set `DEMO_MODE=true` and set `DEMO_STOREFRONT_ORIGIN` to the GitHub Pages origin, without the repository path. Set `DEMO_ADMIN_URL` to the complete Pages admin link, including the trailing slash. Hosted owner sign-in requires `ADMIN_EMAIL`. Deploy the Worker with those settings.
2. Run `npm run build:pages -- https://YOUR-DEMO-BACKEND`. Copy the contents of `dist/pages/`, including `.nojekyll`, into the root of `gh-pages` and push that branch.
3. In the repository’s Pages settings, select deployment from the `gh-pages` branch at `/(root)`. Use this setup for sample orders with demo data. Production checkout belongs on the deployed Worker with the merchant's domain and credentials.

## Enable purchases

The application only collects payment when `DEMO_MODE` is unset or `false` and both Stripe secrets are present. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in your hosting secret store. Set `PUBLIC_ORIGIN` to the final HTTPS storefront origin.

Create a Stripe webhook endpoint for `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `checkout.session.expired`. Use test-mode credentials first. Place a test order, complete payment in Stripe, and confirm the admin shows the order as paid. Then configure the production keys and webhook. Confirm the client is ready to take payments before switching to live keys. Stripe fulfillment reference: [Stripe Checkout fulfillment](https://docs.stripe.com/checkout/fulfillment).

Checkout charges the calculated banner total in USD and uses a pickup workflow. Confirm the currency, tax, shipping, and production terms with the client before launch. Delivery, tax collection, email notifications and integration with a separate merchant cart are outside this sample checkout. Configure the merchant's retention process for uploaded artwork and order records before accepting real customer data.

## Admin handoff

1. Open **Admin**, then sign in with the configured account or access key.
2. Under **Materials**, add a material, enter its USD per square metre and mark it active. Existing options can be retired by clearing **Active**.
3. Under **Finishing**, set a flat surcharge per banner. Add eyelets here when ready. Changes to finishing options use the same pricing logic.
4. Set the four size limits in metres and select the accepted artwork formats and upload size. Save, then open the storefront in a separate tab and confirm the new rates.
5. Place a sample order with a PDF, PNG or JPG, or choose **Artwork guidelines** and provide notes. Open **Recent orders**, expand the order, and download its artwork when present. The admin shows the 100 most recent orders.

Example with sample rates: 2 m × 1 m × $24/m² + $6 hemmed edges = **$54.00 per banner**. The print subtotal rounds to cents per banner, then finishing and quantity are applied. The server recalculates the total and checks the catalog revision before accepting an order.
