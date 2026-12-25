# Contributing to Athena

Athena is a fork of Pinterest's [Querybook](https://github.com/pinterest/querybook). This page is about changes to Athena. Bug reports, ideas and pull requests are welcome from anyone, including people who run Athena at another organization.

## Where things go

-   **A bug or an idea for Athena** (the metrics dictionary, Schema Explorer, Who can edit, Data quality, Certification, Ask Claude, themes, Google sign-in): open an [issue](https://github.com/Y-E-M-AGOUR/Athena/issues).
-   **A bug in Querybook itself** (the SQL editor, DataDocs, scheduling, query engines and the other parts Athena takes unchanged): check whether it also happens in Querybook. If it does, report it to [Querybook's issues](https://github.com/pinterest/querybook/issues), so the fix reaches everyone. Athena merges upstream fixes in.
-   **A security problem**: don't open an issue. Follow [SECURITY.md](SECURITY.md).

For anything larger than a small fix, open an issue first and say what you plan to do. It saves you from writing something that can't be merged.

## Keep data out

This repository is public. Never put any of these in an issue, a pull request, a commit or a test:

-   secrets, tokens, connection strings or `.athena.env`
-   your organization's table, schema or column names
-   query results, exports or screenshots of real data
-   names or email addresses of real people

Use made-up names, as the samples in [`demo/`](demo/) do. Edits made in the demo environment are saved in `demo/demo_data.db`, a tracked file, so run `git checkout demo/demo_data.db` before you commit.

## Setting up

[README.md](README.md#running-it-locally) explains how to start Athena on your machine with `make`. Querybook's [developer setup guide](docs_website/docs/developer_guide/developer_setup.mdx) explains the stack in more detail. That guide is Querybook's, so its contact details are Pinterest's, not Athena's.

## Making a change

1. Fork the repo and create a branch from `master`.
2. Prefer a plugin or a config file over editing a file that comes from Querybook. It keeps merges from upstream simple.
3. If you do change a file that comes from Querybook, add it to the list under [Relationship to Querybook](README.md#relationship-to-querybook) in `README.md`. The Apache License asks for changed files to be marked.
4. If people will see the change, update the words that describe it in the same pull request: the UI tutorial (`querybook/webapp/components/UIGuide/`), the in-app help (`querybook/config/faqs.yaml`) and the READMEs.
5. Add or update tests for what you changed.
6. Add a database migration if you changed a model. See Querybook's [migration guide](docs_website/docs/developer_guide/run_db_migration.mdx).

Write in the same voice as `README.md`: plain, short sentences that say what a thing does for the reader.

[AGENTS.md](AGENTS.md) lists the rules each Athena feature must keep, such as which data may leave Athena and which edits are never allowed. Read the part for the feature you are changing.

## Testing

Run the full suite before you open a pull request:

```sh
make test
```

It builds a Docker image and runs the Python tests, the TypeScript check, the Jest tests, ESLint and a production build inside it.

`make test` does not check formatting. Run the formatters too:

```sh
pip install pre-commit
pre-commit run --all-files
```

That runs Black and flake8 on the Python code and Prettier on the web app, at the versions pinned in `.pre-commit-config.yaml`.

## Pull requests

-   Give the pull request a plain title that says what it changes, such as "Let admins undo a record fix". Athena does not use Querybook's `feat:` and `fix:` prefixes.
-   Keep one change to one pull request.
-   Fill in the pull request template.
-   GitHub Actions runs the lint, Python and Node checks on every pull request. A maintainer may have to approve the run for a first-time contributor.

## License

Athena is licensed under the [Apache License 2.0](LICENSE), the same license as Querybook. Your contributions are licensed under it too. There is no contributor agreement to sign.

Keep the copyright and license notices that are already in files from Querybook.
