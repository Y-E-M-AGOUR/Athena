# Athena

Athena is a shared data workbench for [Pursuit](https://www.pursuit.org)'s product team. It's a fork of Pinterest's open-source [Querybook](https://github.com/pinterest/querybook), adapted for Pursuit's data and workflows.

[![License](http://img.shields.io/:license-Apache%202-blue.svg)](LICENSE)

## What it's for

-   **A workbench** where people write and test queries before they're certified.
-   **A shared library** of useful uncertified queries that people pass around.
-   **A schema map** that makes writing new queries cheaper, for people and for AI assistants like Claude.

From Querybook, Athena inherits a SQL editor with autocompletion, notebook-style DataDocs that mix text, queries and charts, scheduling, table documentation, and lineage built from past query runs.

## Status

Early and running locally. Today Athena has:

-   Google sign-in restricted to one Google Workspace domain ([`plugins/auth_plugin/athena_google_auth.py`](plugins/auth_plugin/athena_google_auth.py))
-   A read-only connection to Pursuit's Postgres database (configured in the admin UI, never in the repo)
-   A Schema Explorer: a map of tables and how they link, with ready-made queries and joins
-   A metrics dictionary: what each metric means, who owns it and the columns it uses, with a notebook to run its queries and a log of every change. It lives in your own database, and admins edit it in Athena

New here? Click **UI Tutorial** on Athena's home page for a tour, or the help button at the bottom of the left sidebar for FAQs, shortcuts and the template guide.

Planned: a workflow for sharing and certifying queries.

## Running it locally

### Prerequisites

-   Docker (Docker Desktop, or [Colima](https://github.com/abiosoft/colima) on macOS)
-   OpenSearch needs `vm.max_map_count=262144` on the Docker VM. With Colima: `colima ssh -- sudo sysctl -w vm.max_map_count=262144` (this resets when the VM restarts).

### Start

```bash
make
```

Visit http://localhost:10001 when the build completes. Without further setup you get Querybook's demo username/password sign-in and a demo SQLite database.

### Private settings

Copy [`.athena.env.example`](.athena.env.example) to `.athena.env` and fill it in. `docker-compose.override.yml` loads it into the web, worker and scheduler containers. Git ignores `.athena.env`, so secrets stay on your machine.

To turn on Google sign-in:

1. Create an OAuth client (type: Web application) in Google Cloud with the redirect URI `http://localhost:10001/oauth2callback`.
2. Put its ID and secret in `.athena.env`, set `ATHENA_ALLOWED_EMAIL_DOMAIN`, and uncomment `AUTH_BACKEND`.
3. Run `docker-compose up -d`.

Use a separate OAuth client for production, so the production secret never sits on a laptop.

### Connecting a database

In the admin UI (`/admin`), add a **Query Engine** with a read-only database user, add a **Metastore** using the same connection, and put the engine in an **Environment**. Turn the environment's **Public** setting off and add its members by hand.

### Connecting a metrics dictionary

The dictionary is a set of tables in your own database, so other tools can read and edit it too. Athena always shows what those tables hold now. The demo environment has a small sample.

1. Create the tables, with names that share a start, such as `analytics.dictionary_metrics` and `analytics.dictionary_segments`. [`querybook/server/lib/dictionary_store.py`](querybook/server/lib/dictionary_store.py) lists the tables and their columns.
2. In the admin UI, open the database's query engine and set `dictionary_location` to that start, such as `analytics.dictionary_`.
3. To let admins save edits, set `write_connection_string` to a login that may change those tables. Queries never use it. Without it, the dictionary is view-only.

Everyone in the environment can read the dictionary. Only admins can add, edit, hide or remove entries.

Earlier versions kept a copy of the dictionary in Athena's own database. Upgrading deletes that copy, so export anything you need first. Notebooks made from its metrics stay as ordinary notebooks, and **Open notebook** makes new ones.

## Keeping data out of this repo

This repository is public. Query results, saved queries and connection settings live in the local MySQL database inside a Docker volume, never in the repo. On top of that:

-   `.gitignore` excludes `.athena.env`, credential files and data exports (`.csv`, `.xlsx`, `.parquet`, ...).
-   Don't commit screenshots, table names, query output or connection strings.

## Relationship to Querybook

Athena is based on [Querybook](https://github.com/pinterest/querybook) by Pinterest, licensed under the [Apache License 2.0](LICENSE). Athena is not affiliated with or endorsed by Pinterest.

Querybook's architecture, configuration and plugin system apply unchanged. Its documentation lives in [`docs_website/`](docs_website/docs/setup_guide/overview.mdx) and at [querybook.org](https://www.querybook.org).

Changes from upstream Querybook:

-   **Added:** `plugins/auth_plugin/athena_google_auth.py` and its tests, the Athena icon (`querybook/static/favicon/athena.svg`), `docker-compose.override.yml`, `.athena.env.example`, the theme list in `querybook/webapp/const/themes.ts` and its tests, the chart palettes and settings (`querybook/config/chart_palettes.yaml`, `querybook/webapp/const/chartStyle.ts`, `hooks/redux/useChartStyle.ts`) and their tests, design systems from a file (`plugins/design_systems/`, `querybook/webapp/design-systems-loader.js`, `const/designSystems.ts`, `const/userSettings.ts`, `hooks/redux/useDesignLogo.ts`, `querybook/server/lib/design_systems.py`) and their tests, the metrics dictionary (`querybook/server/models/dictionary.py`, `lib/dictionary_store.py`, `logic/dictionary.py`, `datasources/dictionary.py`, its migrations in `querybook/migrations/versions/`, `querybook/webapp/components/Dictionary/`, `const/dictionary.ts`, `resource/dictionary.ts`) and its tests, the Schema Explorer (`querybook/server/models/schema_graph.py`, `logic/schema_graph.py`, its migration in `querybook/migrations/versions/`, the `AthenaSqlAlchemyMetastoreLoader` in `plugins/metastore_plugin/`, its API in `plugins/api_plugin/schema_graph.py` and refresh task in `plugins/tasks_plugin/schema_graph.py`, and its page in `querybook/webapp/components/SchemaExplorer/` with `const/schemaGraph.ts`, `const/schemaSql.ts` and `resource/schemaGraph.ts`) and its tests
-   **Modified:**
    -   Docs and repo settings: `README.md`, `AGENTS.md`, `.gitignore`, `jest.config.js`
    -   Name: user-facing "Querybook" text now says "Athena" (`webpack.config.js`, components, `querybook/config/*.yaml`, notifier and exporter messages)
    -   Icon: the Athena icon replaces Querybook's in the browser tab, the admin area and notifications (`webapp/index.html`, `ui/QuerybookLogo/`, `lib/browser-notification.ts`; `querybook/static/favicon/querybook.svg` is removed)
    -   Help: the UI tutorial and FAQs cover Athena's own features, and feedback goes to this repo (`components/UIGuide/`, `config/faqs.yaml`)
    -   Look: the Pursuit Light, Pursuit Dark, Paper, Graphite and High Contrast themes replace Querybook's default, dark and lush (`stylesheets/_variables.scss`, `config/user_setting.yaml`), with the code editor, charts and user menu following the selected theme. Icons use a lighter 1.75 stroke, and the left sidebar is restyled
    -   Design systems: themes, fonts and logos from `plugins/design_systems/` are loaded at build time, checked by the settings API, and used by the logo and user menu (`webpack.config.js`, `index.tsx`, `types.d.ts`, `ui/QuerybookLogo/`, `components/UnauthPage/UnauthPage.tsx`, `components/AdminAppSidebar/AdminAppEntitySidebar.tsx`, `components/UserMenu/`, `components/UserSettingsMenu/`, `querybook/server/logic/user.py`)
    -   Settings: a saved setting value that is no longer an option falls back to the default (`redux/user/reducer.ts`)
    -   Charts: colors, gridlines and text size follow the Charts tab of the user settings, bars are solid, and the first series gets the first color (`lib/chart/`, `components/DataDocChartCell/`, `components/EnvironmentAppRouter/modalRoute/UserSettingsMenuRoute.tsx`, `config/user_setting.yaml`)
    -   Row samples: columns the metastore's login may not read are left out (`querybook/server/lib/query_analysis/samples.py`)
    -   Schema Explorer: a Schema button in the left sidebar and its route (`components/EnvironmentAppSidebar/EntitySidebar.tsx`, `components/EnvironmentAppRouter/EnvironmentModalSwitchRouter.tsx`), the plugin lists in `plugins/metastore_plugin/__init__.py`, `plugins/api_plugin/__init__.py` and `plugins/tasks_plugin/__init__.py`, and the new models registered in `querybook/server/models/__init__.py`
    -   Metrics dictionary: a Metrics button in the left sidebar, its routes, and a banner on notebooks made from a metric (`components/EnvironmentAppSidebar/`, `components/EnvironmentAppRouter/EnvironmentModalSwitchRouter.tsx`, `components/DataDoc/DataDoc.tsx`), with the new models and API registered in `querybook/server/models/__init__.py` and `querybook/server/datasources/__init__.py`. Its location and write login are settings of SQLAlchemy query engines (`querybook/server/lib/query_executor/executor_template/templates.py`, `executors/sqlalchemy.py`), and the demo has a sample (`demo/demo_data.db`, `querybook/server/logic/demo.py`)
    -   Tests: a temporary Postgres for the dictionary tests (`containers/docker-compose.test.yml`, `.github/workflows/pythontests.yml`)

To give Athena your own organization's colors, fonts, logo and chart palette, add one file to [`plugins/design_systems/`](plugins/design_systems/README.md).

The Pursuit Design System fonts (Proxima Nova, Galano Grotesque) are licensed and not in this repo. To use them, put `ProximaNova-Regular.woff2`, `ProximaNova-Bold.woff` and `GalanoGrotesque-SemiBold.woff` in `querybook/static/fonts/pursuit/` (gitignored). Without them Athena uses the system font.

The `upstream` git remote tracks `pinterest/querybook`, so upstream fixes can be merged in. Athena keeps its changes in plugins and config files where possible so those merges stay simple.
