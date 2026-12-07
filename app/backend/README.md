# Rails GraphQL backend

This application owns persistence, authorization, rate versioning, estimates, and usage accounting. It is isolated under `app/backend/`. The MVC designer lives under `app/frontend/`; the existing `docs/index.html` remains a standalone demo.

## Requirements and startup

- Ruby 3.2.4 and Bundler
- PostgreSQL 14 or newer
- Node.js 20 or newer for the frontend static server

From the repository root:

```sh
docker compose -f docker-compose.resource-management.yml up -d postgres
cd app/backend
bundle install
bin/rails db:create db:migrate db:seed
bin/rails server -p 3000
```

In a second terminal:

```sh
cd app/frontend
npm start
```

Open `http://localhost:4173`. The frontend server proxies `/graphql`, `/session`, and `/users` to `http://127.0.0.1:3000`. To change that target, set `BACKEND_URL`.

New users can create member accounts from the login form. To provision the first administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` while running `bin/rails db:seed`. Standard Quanta rates are intentionally unpriced until an administrator publishes real values.

## API and accounting behavior

GraphQL is available at `/graphql`. Decimal amounts and quantities are serialized as strings. Authenticated users can access only their workflows. Admin-only rate publication creates immutable versions; new nodes pin the current applicable version, while existing nodes change only through explicit refresh. Executor and admin roles can record usage with an idempotency key. Usage costs are computed server-side and retained with the applied rate snapshot.

Supported units are `PER_HOUR` (measured/estimated seconds), `PER_TOKEN` (tokens), and `PER_USE` (uses). Estimates are distinct from ledgered actual usage. Mixed currencies are returned in separate totals.

## Tests

The backend includes RSpec unit/service/request specs and Cucumber feature scenarios. Once Ruby dependencies are installed, configure a test database and run `RAILS_ENV=test bin/rails db:create db:migrate`, `bundle exec rspec`, and `bundle exec cucumber` from this directory.
