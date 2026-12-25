# Athena

Athena is a data platform built at Pursuit: a fork of Pinterest's open-source Querybook (a Big Data IDE for discovering, creating, and sharing data analyses). It combines a rich-text editor, SQL query engine, charting, scheduling, and table documentation in a single web app. Internal names (the `querybook/` package, container names, settings) stay as upstream named them.

## Athena Specifics

- **Public repo.** Never commit secrets, `.athena.env`, connection strings, real table or schema names, people's names, query results, or screenshots. Other organizations fork this repo, so nothing in it may be specific to one organization's data: samples and tests use made-up names.
- **Private settings** go in `.athena.env` (gitignored, template in `.athena.env.example`), loaded by `docker-compose.override.yml`.
- **Prefer plugins and config over editing upstream code** so `upstream` (pinterest/querybook) merges stay simple. Athena's sign-in is `plugins/auth_plugin/athena_google_auth.py`.
- **List changes to upstream files** in the "Relationship to Querybook" section of `README.md` (Apache-2.0 requires noting modifications).
- **Keep the product's own words current.** A change that adds, renames or removes something people see isn't done until these match it, in the same commit:
  - UI tutorial: `querybook/webapp/components/UIGuide/`
  - In-app help: `querybook/config/faqs.yaml`, `querybook/config/loading_hints.yaml`, `querybook/webapp/components/Info/` and `querybook/webapp/components/TemplateGuide/`
  - READMEs: `README.md` and any README next to the feature, such as `plugins/design_systems/README.md`
- **One voice everywhere.** Match the tone of `README.md`: plain, short sentences that say what a thing does for the reader. Call it Athena, and use the same name for a feature in the app, the help and the READMEs.
- **Metrics dictionary** (`components/Dictionary/`, `logic/dictionary.py`, `lib/dictionary_store.py`) lives in the database it describes, not in Athena's own. Athena reads it live and other tools may edit it too, so never copy it, and keep the values Athena doesn't show when saving. Its location is a query engine setting: keep your organization's out of the repo. Only admins edit, checked on the server.
- **Certification** (`components/Certification/`, `logic/certification.py`) and **Who can edit** (`components/EditMap/`, `logic/edit_map.py`) are kept in Athena's own database. A sign-off records the SQL the admin read, and the server refuses it if the SQL has changed. The edit rules in `check_edit` apply to admins too: never add a way around a field's teams, a locked field, a required reason or the ban on deletes. Real import files for both stay out of the repo; the samples in `demo/` use made-up names.
- **Data quality** (`components/Quality/`, `logic/quality.py`, `lib/record_store.py`) keeps its checks, runs and fix log in Athena's own database. A check's query only reads. Fixing a record is the one place Athena changes records in the connected database: every change goes through `check_edit`, changes one record the check flagged, and is logged before it is made so it can be undone. Never add a write that skips those. Runs keep flagged records, which can be personal, so they never go to Slack, Claude or the repo: the message for a team (`alert_message`) carries counts and a link only. Saving every suggested fix (`save_suggested_fixes`) calls `save_fix` once per record, so it follows the same rules. Real checks stay out of the repo.
- **Ask Claude** (`components/Ask/`, `logic/ask.py`) writes out what the dictionary says about a question for the person to take to Claude under their own account. Athena never calls Claude and holds no API key. Only definitions, table and column names, table links and certified SQL go in: never query results, flagged records, record values, people's names or SQL nobody signed off on. `tests/test_logic/test_ask.py` checks this, so extend it when the text gains a new source.

## Tech Stack

- **Backend:** Python 3.10, Flask, SQLAlchemy (MySQL), Celery (Redis broker), Elasticsearch/OpenSearch, gevent + Flask-SocketIO (WebSockets), uWSGI (production)
- **Frontend:** React 17, TypeScript, Redux, Webpack 5, CodeMirror (SQL editor), Draft.js (rich text), Chart.js/D3/ReactFlow

## Directory Layout

- `querybook/server/` — Flask backend
  - `app/` — app setup
  - `datasources/` — REST API endpoints
  - `logic/` — business logic
  - `models/` — SQLAlchemy models
  - `tasks/` — Celery tasks
  - `lib/` — utilities, executors, metastores
  - `env.py` — `QuerybookSettings` configuration
- `querybook/webapp/` — React/TypeScript frontend
  - `components/` — React components
  - `hooks/` — custom React hooks
  - `redux/` — Redux store, actions, reducers
  - `lib/` — frontend utilities
  - `ui/` — reusable UI primitives
  - `resource/` — API client layer
- `querybook/config/` — YAML config files
- `plugins/` — plugin stubs (extension point for custom behavior)
- `requirements/` — pip requirements (`base.txt`, `prod.txt`, `engine/*.txt`, `auth/*.txt`)
- `containers/` — Docker Compose files (dev, prod, test)
- `docs_website/` — Docusaurus documentation site
- `helm/` / `k8s/` — Kubernetes deployment manifests

## Plugin System

Querybook is extended via plugins without forking. The env var `QUERYBOOK_PLUGIN` (default `./plugins`) points to a directory where plugin modules are discovered by `lib.utils.import_helper.import_module_with_default()`.

Each plugin module exports a well-known variable (e.g. `ALL_PLUGIN_EXECUTORS`) that the server merges with built-in defaults.

Key plugin types: `executor_plugin`, `metastore_plugin`, `auth_plugin`, `api_plugin`, `exporter_plugin`, `result_store_plugin`, `notifier_plugin`, `event_logger_plugin`, `stats_logger_plugin`, `job_plugin`, `tasks_plugin`, `dag_exporter_plugin`, `ai_assistant_plugin`, `vector_store_plugin`, `webpage_plugin`, `monkey_patch_plugin`, `query_validation_plugin`, `query_transpilation_plugin`, `engine_status_checker_plugin`, `table_uploader_plugin`.

## Configuration

Priority: **env vars > `querybook_config.yaml` > `querybook_default_config.yaml`**.

Key settings live in `querybook/server/env.py` (`QuerybookSettings`).

## Running Locally

Start the full stack (web server, worker, scheduler, and all dependencies) with Docker Compose:

```bash
make
```

This brings up everything and serves the app at http://localhost:10001. This is the primary command for local development.

To restart individual services without bouncing the full stack:

```bash
make web        # web server only
make worker     # celery worker
make scheduler  # celery beat
```

## Making Commits

When preparing a PR, run the relevant checks. CI runs all of the following via GitHub Actions (`.github/workflows/`), on pull requests and on pushes to `master`.

Always run tests via `make test`, which builds a `querybook-test` Docker image and runs checks inside it. This ensures an isolated, reproducible environment. Do not run test commands (pytest, yarn, webpack) directly on the host.

`make test` runs both backend and frontend checks:
- **Backend** (anything under `querybook/server/`): pytest
- **Frontend** (anything under `querybook/webapp/`): TypeScript type checking, Jest unit tests, ESLint, and production build verification

**Formatting (all changes) — common CI failure:**

`make test` does **not** run Prettier. CI runs Prettier separately via `pre-commit`, so formatting issues are a frequent cause of CI failures. After running `make test`, also run Prettier on changed files before pushing:

```bash
npx prettier --write <files>
```

For a full formatting pass (Black for Python, Prettier for JS/TS, flake8):

```bash
pre-commit run --all-files
```

## Maintaining This File

**Include:**
- Repo purpose, tech stack, and high-level architecture
- Directory layout (key paths only)
- How to run, test, and lint locally
- Commit and PR workflow expectations
- Plugin system overview and extension points

**Do not include:**
- Detailed API docs or function-level documentation
- Inline code examples longer than 5 lines
- Deployment runbooks or operational procedures (keep in README or docs/)
- Credentials, secrets, or internal URLs
- Information that changes frequently (version numbers, dependency lists)
- Content already covered in README.md
- Content that can be easily derived by AI agents (e.g. reading file trees, package.json)
- References to internal/proprietary repos — this is an open-source project
