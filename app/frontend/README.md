# Workflow MVC frontend

This lightweight MVC client is under `app/frontend/`: `src/models` owns workflow data and API calls, `src/controllers` coordinates user actions, and `src/views` renders the canvas and properties panel. It talks to the Rails GraphQL backend through same-origin proxy routes.

Run `npm start` from this directory, then open `http://localhost:4173`. Set `BACKEND_URL` if Rails is not listening on `http://127.0.0.1:3000`.

The UI supports member account creation/sign-in, workflow creation, palette loading, adding/moving nodes, title and estimate edits, custom rates on eligible non-Quanta nodes, standard-rate display on Quanta nodes, creating connections by Ctrl-clicking two nodes, and workflow estimate totals. Standard Quanta rates are read-only. The static demonstration at `../../docs/index.html` remains independent.
