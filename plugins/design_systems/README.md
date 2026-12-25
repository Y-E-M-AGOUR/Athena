# Design systems

Give Athena your organization's look. Put one YAML file in this folder and restart the web server. The themes it describes appear in Settings, next to the built-in ones.

If you run a prebuilt production image, rebuild it with your file in this folder instead, because the files are read when the web app is built.

## Example

Save this as `acme.yaml`. It adds the themes `acme-light` and `acme-dark`.

```yaml
# Optional. New users, and the sign-in page, start on this design.
default: true

# Optional. Shown on the sign-in page and in the admin area.
logo: ./acme-logo.svg

# Optional. Anything left out keeps Athena's own font.
fonts:
    body: Inter
    heading: Inter Tight
    code: JetBrains Mono
    # Font files to load. Leave out fonts people already have installed.
    files:
        - { family: Inter, src: ./Inter.woff2, weight: 100 900 }
        - { family: Inter Tight, src: ./InterTight.woff2, weight: 100 900 }

# Add `light`, `dark`, or both.
light:
    background: '#ffffff'
    text: '#14213d'
    accent: '#0b6e4f'
    charts:
        - { name: green, color: '#0b6e4f' }
        - { name: amber, color: '#e09f3e' }
        - { name: red, color: '#9e2a2b' }

dark:
    background: '#14213d'
    text: '#ffffff'
    accent: '#5fd3a8'
    charts:
        - { name: green, color: '#3fae86' }
        - { name: amber, color: '#e09f3e' }
        - { name: red, color: '#d9595a' }
```

## Good to know

- **Colors** are six-digit hex codes in quotes. You give three per mode, and Athena mixes the other shades from them. Pick a `text` and an `accent` that are easy to read on your `background`.
- **Files** that start with `./` are read from this folder and built into the app. You can also use a web address or a `/static/` path.
- **Charts** use your `charts` colors, in order, while Chart Palette in Settings is `match-theme`, which is the default. Without `charts` they use Athena's own.
- **Fine-tuning:** add `variables` under `light` or `dark` to set any CSS variable in `querybook/webapp/stylesheets/_variables.scss`, for example `variables: { border-radius: 4px }`.
- **The app's name** in the browser tab, tours and error titles is set with the `QUERYBOOK_APPNAME` environment variable when the web app is built. The home page and help still say Athena.
- **Mistakes** stop the web app from building, with a message that names the file and what to fix.
- Only add fonts and logos you have the right to share if your copy of this repository is public.
