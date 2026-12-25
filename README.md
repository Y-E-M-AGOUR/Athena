# Athena

Athena is one place for an organization's data: what each metric means, how the tables link, who may edit which field, which records need a fix, and which numbers have been signed off. It was built at [Pursuit](https://www.pursuit.org) on top of Pinterest's open-source [Querybook](https://github.com/pinterest/querybook), and any organization can run it on its own database: see [Using it at your organization](#using-it-at-your-organization).

[![License](http://img.shields.io/:license-Apache%202-blue.svg)](LICENSE)

## What it's for

-   **Define:** a metrics dictionary and a schema map, so people and AI assistants like Claude use the same definitions and joins.
-   **Access:** a list of the fields that may be edited, by which teams and under which rules.
-   **Quality:** checks that find records with a problem, tell the team that owns them, and let an admin fix them in place.
-   **Metrics:** sign-off on each measure's SQL, so everyone knows which numbers to trust.
-   **A workbench** where people write, share and test queries before they're certified.

From Querybook, Athena inherits a SQL editor with autocompletion, notebook-style DataDocs that mix text, queries and charts, scheduling, table documentation, and lineage built from past query runs.

## Status

Running locally and ready to host. Today Athena has:

-   Google sign-in restricted to one Google Workspace domain ([`plugins/auth_plugin/athena_google_auth.py`](plugins/auth_plugin/athena_google_auth.py))
-   A connection to your Postgres database. Queries use a read-only login. Saving dictionary edits and record fixes uses a separate login. Both are set in the admin UI, never in the repo
-   A Schema Explorer: a map of tables and how they link, with ready-made queries and joins
-   A metrics dictionary: what each metric means, who owns it and the columns it uses, with a notebook to run its queries and a log of every change. It lives in your own database, and admins edit it in Athena
-   Certification: an admin signs off on a measure's SQL, and Athena says so if the SQL changes afterwards. Each measure is also compared with the queries certified in Claude Data
-   Who can edit: the fields that may be edited outside the apps that own them, the teams that may edit each one, and the rules an edit has to follow
-   Ask Claude: type a question, and Athena finds the definitions that match, shows any measure that is already certified, and opens Claude with the question and those definitions under your own account
-   A home page that shows how many measures are certified, how many records need a fix, which checks flagged the most, how many teams can edit and what changed lately
-   Data quality: checks that find records with a problem, say which metric each one affects and which team owns the fix, tell that team in Slack, and let an admin fix flagged records in place, one at a time or every suggested fix at once, with every fix logged and undoable
-   Themes and chart settings: five built-in themes, and chart colors, gridlines and text size, under Settings. An organization can add its own look with one file in `plugins/design_systems/`

New here? Click **UI Tutorial** on Athena's home page for a tour, or the help button at the bottom of the left sidebar for FAQs, shortcuts and the template guide.

Planned: a way to share queries and put them forward for certification.

## Running it locally

### Prerequisites

-   Docker with Docker Compose 2.24 or later, available as `docker-compose` (Docker Desktop, or [Colima](https://github.com/abiosoft/colima) on macOS). Ports 10001, 3306, 6379 and 9200 must be free.
-   OpenSearch needs `vm.max_map_count=262144` on the Docker VM. With Colima: `colima ssh -- sudo sysctl -w vm.max_map_count=262144` (this resets when the VM restarts).

### Start

```bash
make
```

Visit http://localhost:10001 when the build completes. Sign up with any username and password: the first account becomes the admin. Then click **Demo Set Up** to load a demo environment with a SQLite database.

### Private settings

Copy [`.athena.env.example`](.athena.env.example) to `.athena.env` and fill it in. `docker-compose.override.yml` loads it into the web, worker and scheduler containers. Git ignores `.athena.env`, so secrets stay on your machine.

To turn on Google sign-in:

1. Create an OAuth client (type: Web application) in Google Cloud with the redirect URI `http://localhost:10001/oauth2callback`.
2. Put its ID and secret in `.athena.env`, set `ATHENA_ALLOWED_EMAIL_DOMAIN` to your Google Workspace domain, and uncomment `AUTH_BACKEND`. Only that domain's accounts can sign in, and nobody can until it is set.
3. Run `docker-compose up -d`.

Google sign-in names you by the part of your email before the @. The first account is the admin, so if one already exists under another username, your Google account won't be an admin until that admin grants the role.

Use a separate OAuth client for production, so the production secret never sits on a laptop.

### Connecting a database

In the admin UI (`/admin`), add a **Query Engine** (language `postgresql`, executor `sqlalchemy`) with a read-only database user. Add a **Metastore** with the same connection and the `AthenaSqlAlchemyMetastoreLoader` loader, and run its sync: the Schema Explorer needs both. Put the engine in an **Environment**, turn the environment's **Public** setting off and add its members by hand.

### Connecting a metrics dictionary

The dictionary is a set of tables in your own database, so other tools can read and edit it too. Athena always shows what those tables hold now. The demo environment has a small sample.

1. Create the tables by running [`demo/dictionary_tables.sql`](demo/dictionary_tables.sql) in your database. Their names share a start, `dictionary_`. To use another start or a schema, such as `analytics.dictionary_metrics`, change every table name in the file the same way.
2. In the admin UI, open the database's query engine and set `dictionary_location` to that start, such as `analytics.dictionary_`.
3. To let admins save edits, set `write_connection_string` to a login that may change those tables. Queries never use it. Without it, the dictionary is view-only.

Everyone in the environment can read the dictionary. Only admins can add, edit, hide or remove entries. Once the environment has a dictionary, the Metrics sidebar shows the links to Ask Claude, Certification, Data quality and Who can edit.

Earlier versions kept a copy of the dictionary in Athena's own database. Upgrading deletes that copy, so export anything you need first. Notebooks made from its metrics stay as ordinary notebooks, and **Open notebook** makes new ones.

### Certification

Open **Certification** at the bottom of the Metrics sidebar. An admin opens a measure, reads its SQL and signs off on it. Athena keeps who signed off, when, and the SQL they read. If the measure's SQL changes later, it moves to **Needs review** until an admin signs off again.

Claude Data keeps its own list of certified queries. An admin imports that list from a JSON file, and each measure then shows where it stands: certified in both, only in Athena, only in Claude Data, or different. A query matches a measure when it names the same metric and measure. Claude Data's queries can have filters, written `{{name}}`: a measure's SQL counts as the same when it is that query with each filter filled in or left blank. To certify a signed-off measure in Claude Data, click **Certify in Claude**: Athena copies the request and opens Claude, and you certify it there under your own account. Athena never signs in to Claude Data. [`demo/sample_claude_data_queries.json`](demo/sample_claude_data_queries.json) shows the file's format.

Sign-offs and the imported list are kept in Athena's own database.

### Who can edit

Open **Who can edit** at the bottom of the Metrics sidebar. It lists each field that may be edited outside the app that owns it, with the teams that may edit it, how far their edits reach, and its status:

-   **Live**: edited this way today
-   **Approved**: an admin has approved it
-   **Proposed**: asked for, and not editable until an admin approves it
-   **Locked**: nobody can edit it

Each table also lists its rules: values that are allowed, changes that need a reason, and other changes an edit sets off. **Check a change** says whether a change you made to a field would be allowed. You have to be on one of the field's teams: listed on it by email or username, or the team is marked as everyone in the environment. The rules are the same for everyone, admins included: a locked field stays locked, a required reason is always asked for, and records are never deleted. The Schema Explorer shows the same statuses and rules on each table.

This page is the record of what may be edited. Fixes made on the Data quality page follow it.

Admins add and edit teams, fields and rules on the page, or import them from a JSON file. Importing adds what is missing and leaves the rest as it is. [`demo/sample_edit_map.json`](demo/sample_edit_map.json) shows the file's format. Keep your own import files out of the repo.

### Data quality

Open **Data quality** at the bottom of the Metrics sidebar. A check is a query that returns one row for each record with one kind of problem. It also says which metric the problem affects, what it does to the numbers (changes a number, missing data, or worth knowing), which team owns the fix, and what the fix usually is. The page shows the share of checked records that pass, how many teams were told today, how many records were fixed this month, the health of each metric, and every check with what its latest run flagged. Checks run once a day, and an admin can run them at any time. An admin changes when under **Admin › Job Status**. Everyone in the environment sees the flagged records, so write checks with that in mind. A check's query is one statement that starts with `SELECT` or `WITH`, and Athena runs it in a transaction that only reads. Give the query engine a read-only login all the same.

**Message the team** writes a message for the owning team. It has the counts and a link back to the check, and no records. **Copy message** copies it to paste into Slack. If the check names the team's Slack channel and Athena has a Slack token (`QUERYBOOK_SLACK_TOKEN` in `.athena.env`, from a Slack app that may post messages), an admin can click **Send to** that channel and Athena posts it there. Either way the check then shows who told the team and when.

A check can say where its records are fixed: the table, the column that identifies a record, and the columns to change. An admin then clicks **Fix** on a flagged record, types the new values and a reason, and previews the change. The preview shows each value before and after and whether the rules in Who can edit allow it. The rules hold for admins too. Saving changes the record right away and runs the check again. The **Fix log** lists every fix with who made it and why, and **Undo** puts the old value back unless the record has changed since. A fix is for a record the check's latest run lists. An undo follows the rules too, so it asks for a reason of its own where a rule needs one.

A check can suggest the new value. Add a column named `suggested_` plus the column to change, such as `suggested_city`, to the check's query. **Fix** then offers that value, and **Save suggested fixes** saves every suggestion the latest run made. Each record is still checked against the rules, saved and logged on its own, and Athena says how many were saved and why any were refused.

Fixes are saved with the query engine's `write_connection_string`, the same login the dictionary uses. Without one, Athena shows that it has view-only access and saves nothing.

Admins add and edit checks on the page, or import them from a JSON file. **Add check** can start from a ready-made check: a missing value, a duplicate value, a value outside a list, a link to a missing record, or a date in the future. Give it the table and column and it writes the queries, which you can then change. Importing adds the checks that aren't there yet. [`demo/sample_quality_checks.json`](demo/sample_quality_checks.json) shows the file's format. Check queries name your tables, so keep your own import files out of the repo.

### Home and Ask Claude

The home page has a box for a question, how many measures are certified, how many records the latest checks flagged, how many were fixed this month, how many teams can edit, links to each page, the checks that flagged the most records, and the latest changes: dictionary edits, sign-offs and record fixes. A fix is listed by its field, never by the record.

Admins see controls that everyone else doesn't. To check what a viewer sees, an admin clicks **See Athena as a viewer** on the home page. It hides every control for adding, changing and fixing until **Back to admin** is clicked or the browser tab is closed.

Type a question in the box, or open **Ask Claude** at the bottom of the Metrics sidebar. Athena finds the metrics and segments whose names and definitions match the question. A measure that is already certified is shown first, with a link to its metric. **Open in Claude** copies the question and what Athena found, and opens Claude under your own account. If it is short enough the text is already in Claude's message box. Otherwise paste it. Athena has no Claude API key and never calls Claude itself.

What goes to Claude is on the page under **What Athena sends**: the definitions, the tables and columns each metric reads, how those tables link, and the SQL of certified measures. SQL that nobody has signed off on is left out, and so are owners' names, query results, flagged records and record values.

## Using it at your organization

Athena holds nothing of Pursuit's: no table names, queries, people or data. To run it on your own data:

1. Fork this repo and start it locally (see [Running it locally](#running-it-locally)). The demo environment shows every page with made-up data.
2. Copy `.athena.env.example` to `.athena.env`. Set `ATHENA_ALLOWED_EMAIL_DOMAIN` to your Google Workspace domain and turn on Google sign-in.
3. Connect your database with a read-only login (see [Connecting a database](#connecting-a-database)). Athena reads Postgres through SQLAlchemy. Other databases that Querybook supports run queries, but the dictionary and record fixes are tested on Postgres only.
4. Create the dictionary's tables with [`demo/dictionary_tables.sql`](demo/dictionary_tables.sql) and point the query engine at them (see [Connecting a metrics dictionary](#connecting-a-metrics-dictionary)).
5. Add your teams, fields and rules under **Who can edit**, and your checks under **Data quality**, on the pages or by importing files shaped like the samples in [`demo/`](demo/).
6. To let admins save dictionary edits and record fixes, give the query engine a `write_connection_string`. Leave it out and Athena stays view-only.
7. Optional: add your colors, fonts and logo with one file in [`plugins/design_systems/`](plugins/design_systems/README.md), and a Slack token so Athena can post to team channels.
8. Host it (see below).

Questions and problems go to this repo's [issues](https://github.com/Y-E-M-AGOUR/Athena/issues). To report a security problem, see [SECURITY.md](SECURITY.md). To change Athena, see [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md).

## Hosting it

`make` starts a development stack: debug mode, a fixed secret key, and MySQL, Redis and OpenSearch on open ports with known passwords. Never host that. For a hosted Athena:

1. Build the image with Google sign-in's library: `make prod_image`. Design systems and their fonts in `plugins/design_systems/` are read when the image is built.
2. Run MySQL, Redis and OpenSearch yourself. [`containers/docker-compose.prod.yml`](containers/docker-compose.prod.yml) starts only Athena's web server, worker and scheduler. All three must run: the worker and scheduler do the daily quality checks and the schema refresh.
3. Put the settings in `.athena.env` next to the repo's `docker-compose.yml`. The production compose file loads it. Set `DATABASE_CONN`, `REDIS_URL`, `ELASTICSEARCH_HOST`, a new `FLASK_SECRET_KEY`, `PUBLIC_URL` (the https address people use) and `WS_CORS_ALLOWED_ORIGINS` (the same address, or DataDocs can't connect), plus the Google sign-in values from a separate production OAuth client whose redirect URI is `<PUBLIC_URL>/oauth2callback`. [`.athena.env.example`](.athena.env.example) lists them.
4. Start each service from the repo's folder on a Linux host, with `PORT` set in the shell: `PORT=10001 make prod_web`, `make prod_worker` and `make prod_scheduler`. The services use the host's network, so put an https proxy in front of the port.
5. Create or upgrade Athena's own database before the first start and after every update: run `./querybook/scripts/init_db` in the web container.
6. Sign in first yourself: the first account becomes the admin.

`.dockerignore` keeps `.athena.env` and credential files out of the image, so the image holds no secrets. The charts in `helm/` and `k8s/` are Querybook's and deploy Querybook's image, not Athena's.

## Keeping data out of this repo

This repository is public. Query results, saved queries and connection settings live in the local MySQL database inside a Docker volume, never in the repo. On top of that:

-   `.gitignore` excludes `.athena.env`, credential files, keys and data exports (`.csv`, `.xlsx`, `.parquet`, ...). It also excludes a `private/` folder: keep your own import files there.
-   Don't commit screenshots, table names, query output or connection strings.
-   Edits made in the demo environment are saved in `demo/demo_data.db`, a tracked file, with your name in its change log. Run `git checkout demo/demo_data.db` before you commit.

## Relationship to Querybook

Athena is based on [Querybook](https://github.com/pinterest/querybook) by Pinterest, licensed under the [Apache License 2.0](LICENSE). Athena is not affiliated with or endorsed by Pinterest.

Querybook's architecture, configuration and plugin system apply unchanged. Its documentation lives in [`docs_website/`](docs_website/docs/setup_guide/overview.mdx) and at [querybook.org](https://www.querybook.org).

Changes from upstream Querybook:

-   **Removed:** Querybook's example plugins (`plugins/api_plugin/test.py`, `plugins/auth_plugin/example_auth.py`, `plugins/monkey_patch_plugin/demo.py`), its workflow that publishes Querybook's image to Docker Hub (`.github/workflows/publish.yml`), its pull request title check (`.github/workflows/pr_title_check.yml`, `.github/pr-title-checker-config.json`), its docs build check, which installs from a package server only Pinterest can reach (`.github/workflows/docstests.yml`), and the Change Logs menu item, which listed Querybook's releases (`components/InfoMenuButton/InfoMenuButton.tsx`)
-   **Added:** `plugins/auth_plugin/athena_google_auth.py` and its tests, the Athena icon (`querybook/static/favicon/athena.svg`), `docker-compose.override.yml`, `.athena.env.example`, the theme list in `querybook/webapp/const/themes.ts` and its tests, the chart palettes and settings (`querybook/config/chart_palettes.yaml`, `querybook/webapp/const/chartStyle.ts`, `hooks/redux/useChartStyle.ts`) and their tests, design systems from a file (`plugins/design_systems/`, `querybook/webapp/design-systems-loader.js`, `const/designSystems.ts`, `const/userSettings.ts`, `hooks/redux/useDesignLogo.ts`, `querybook/server/lib/design_systems.py`) and their tests, the metrics dictionary (`querybook/server/models/dictionary.py`, `lib/dictionary_store.py`, `logic/dictionary.py`, `datasources/dictionary.py`, its migrations in `querybook/migrations/versions/`, `querybook/webapp/components/Dictionary/`, `const/dictionary.ts`, `resource/dictionary.ts`) and its tests, certification and who can edit (`querybook/server/models/certification.py` and `edit_map.py`, the files of the same names in `logic/` and `datasources/`, their migrations, `querybook/webapp/components/Certification/` and `components/EditMap/`, the files of the same names in `const/` and `resource/`, and the samples in `demo/`) and their tests, data quality (`querybook/server/models/quality.py`, `lib/record_store.py`, `logic/quality.py`, `datasources/quality.py`, `tasks/run_quality_checks.py`, its migrations, `querybook/webapp/components/Quality/`, `const/quality.ts`, `resource/quality.ts` and `demo/sample_quality_checks.json`) and its tests, the dictionary's table definitions for a new database (`demo/dictionary_tables.sql`) and their test, the home page's sections and Ask Claude (`querybook/server/logic/home.py`, `logic/ask.py`, `datasources/home.py`, `querybook/webapp/components/Home/`, `components/Ask/`, `const/ask.ts`, `resource/home.ts`) and their tests, the Schema Explorer (`querybook/server/models/schema_graph.py`, `logic/schema_graph.py`, its migrations in `querybook/migrations/versions/`, the `AthenaSqlAlchemyMetastoreLoader` in `plugins/metastore_plugin/`, its API in `plugins/api_plugin/schema_graph.py` and refresh task in `plugins/tasks_plugin/schema_graph.py`, and its page in `querybook/webapp/components/SchemaExplorer/` with `const/schemaGraph.ts`, `const/schemaSql.ts` and `resource/schemaGraph.ts`) and its tests
-   **Modified:**
    -   Docs and repo settings: `README.md`, `AGENTS.md`, `SECURITY.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `ADOPTERS.md`, `.gitignore`, `jest.config.js`, the links in `package.json`, and the issue and pull request templates and Dependabot settings added in `.github/`. The workflows in `.github/workflows/` use current action versions
    -   Hosting: `.dockerignore` keeps private settings out of images, `containers/docker-compose.prod.yml` loads `.athena.env`, and `make prod_image` installs Google sign-in's library, at the version development uses (`Makefile`, `requirements/auth/oauth.txt`)
    -   Name: user-facing "Querybook" text now says "Athena" (`webpack.config.js`, components, `querybook/config/*.yaml`, notifier and exporter messages, the demo DataDoc in `querybook/server/logic/demo.py`, an error message in `lib/query_analysis/create_table/create_table.py`). The demo's metastore uses Athena's loader
    -   Icon: the Athena icon replaces Querybook's in the browser tab, the admin area and notifications (`webapp/index.html`, `ui/QuerybookLogo/`, `lib/browser-notification.ts`; `querybook/static/favicon/querybook.svg` is removed)
    -   Help: the UI tutorial and FAQs cover Athena's own features, and feedback goes to this repo (`components/UIGuide/`, `config/faqs.yaml`)
    -   Look: the Pursuit Light, Pursuit Dark, Paper, Graphite and High Contrast themes replace Querybook's default, dark and lush (`stylesheets/_variables.scss`, `config/user_setting.yaml`), with the code editor, charts and user menu following the selected theme. Icons use a lighter 1.75 stroke (`ui/Icon/Icon.tsx`), and the left sidebar is restyled (`components/EnvironmentAppSidebar/EntitySidebar.scss`). Keyboard focus is outlined and selected text uses the theme's color (`stylesheets/_html.scss`, `components/ConfirmationManager/ConfirmationMessage.scss`). The code editor and Python results follow the theme (`lib/codemirror/index.ts`, `components/CodeEditor/`, `components/DataDocPythonCell/PythonCellResultView.tsx`), with their tests and snapshots under `__tests__/`
    -   Design systems: themes, fonts and logos from `plugins/design_systems/` are loaded at build time, checked by the settings API, and used by the logo and user menu (`webpack.config.js`, `index.tsx`, `types.d.ts`, `ui/QuerybookLogo/`, `components/UnauthPage/UnauthPage.tsx`, `components/AdminAppSidebar/AdminAppEntitySidebar.tsx`, `components/UserMenu/`, `components/UserSettingsMenu/`, `querybook/server/logic/user.py`)
    -   Settings: a saved setting value that is no longer an option falls back to the default (`redux/user/reducer.ts`)
    -   Charts: colors, gridlines and text size follow the Charts tab of the user settings, bars are solid, and the first series gets the first color (`lib/chart/`, `const/chartColors.ts`, `config.d.ts`, `components/DataDocChartCell/`, `components/EnvironmentAppRouter/modalRoute/UserSettingsMenuRoute.tsx`, `config/user_setting.yaml`)
    -   Row samples: columns the metastore's login may not read are left out (`querybook/server/lib/query_analysis/samples.py`)
    -   Schema Explorer: a Schema button in the left sidebar and its route (`components/EnvironmentAppSidebar/EntitySidebar.tsx`, `components/EnvironmentAppRouter/EnvironmentModalSwitchRouter.tsx`), the plugin lists in `plugins/metastore_plugin/__init__.py`, `plugins/api_plugin/__init__.py` and `plugins/tasks_plugin/__init__.py`, and the new models registered in `querybook/server/models/__init__.py`
    -   Metrics dictionary: a Metrics button in the left sidebar, its routes, and a banner on notebooks made from a metric (`components/EnvironmentAppSidebar/`, `components/EnvironmentAppRouter/EnvironmentModalSwitchRouter.tsx`, `components/DataDoc/DataDoc.tsx`), with the new models and API registered in `querybook/server/models/__init__.py` and `querybook/server/datasources/__init__.py`. Its location and write login are settings of SQLAlchemy query engines (`querybook/server/lib/query_executor/executor_template/templates.py`, `executors/sqlalchemy.py`), and the demo has a sample (`demo/demo_data.db`, `querybook/server/logic/demo.py`). Certification, who can edit and data quality are registered in the same two `__init__.py` files and loaded into the demo by the same `demo.py`. Data quality's daily task is listed in `querybook/server/tasks/all_tasks.py`. The home page shows Athena's sections (`components/Landing/Landing.tsx`), with their API registered in `querybook/server/datasources/__init__.py`
    -   Viewer's view: a banner while an admin sees Athena as a viewer does (`components/EnvironmentAppRouter/EnvironmentAppRouter.tsx`)
    -   Tests: a temporary Postgres for the dictionary tests (`containers/docker-compose.test.yml`, `.github/workflows/pythontests.yml`), and sign-in's library in the test requirements (`requirements/test.txt`)

To give Athena your own organization's colors, fonts, logo and chart palette, add one file to [`plugins/design_systems/`](plugins/design_systems/README.md).

The Pursuit Design System fonts (Proxima Nova, Galano Grotesque) are licensed and not in this repo. To use them, put `ProximaNova-Regular.woff2`, `ProximaNova-Bold.woff` and `GalanoGrotesque-SemiBold.woff` in `querybook/static/fonts/pursuit/` (gitignored). Without them Athena uses the system font.

To merge upstream fixes in, add Querybook as a remote: `git remote add upstream https://github.com/pinterest/querybook.git`. Athena keeps its changes in plugins and config files where possible so those merges stay simple.
