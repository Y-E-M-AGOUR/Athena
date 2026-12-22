// Runs in Node when webpack starts. Reads every design file in the plugin
// folder's design_systems/ and hands them to the app as __DESIGN_SYSTEMS__.
// The format is described in plugins/design_systems/README.md.
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const HEX = /^#[0-9a-f]{6}$/i;
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const BUILT_IN = ['pursuit', 'paper', 'graphite', 'high-contrast'];
const MIME = {
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
};

function readDesignSystem(file) {
    const fail = (message) => {
        throw new Error(`Design system ${file}: ${message}`);
    };
    const id = path.basename(file).replace(/\.ya?ml$/, '');
    if (!ID.test(id)) {
        fail('the file name can only have a-z, 0-9 and single dashes');
    }
    if (BUILT_IN.includes(id)) {
        fail(`"${id}" is a built-in name, so rename the file`);
    }
    const design = yaml.load(fs.readFileSync(file, 'utf8')) || {};
    if (!design.light && !design.dark) {
        fail('add a "light" section, a "dark" section, or both');
    }
    for (const mode of ['light', 'dark'].filter((m) => design[m])) {
        for (const key of ['background', 'text', 'accent']) {
            if (!HEX.test(design[mode][key])) {
                fail(`${mode}.${key} must be a quoted color like "#1a2b3c"`);
            }
        }
        const charts = design[mode].charts;
        if (charts !== undefined && !(Array.isArray(charts) && charts.length)) {
            fail(`${mode}.charts must be a list of colors`);
        }
        for (const entry of charts || []) {
            if (!entry || !entry.name || !HEX.test(entry.color)) {
                fail(`each ${mode}.charts entry needs a name and a color`);
            }
        }
    }

    // A path that starts with ./ is a file next to the design, and is built
    // into the app. Anything else is used as a URL.
    const embed = (src) => {
        if (!src || !src.startsWith('./')) {
            return src;
        }
        const asset = path.resolve(path.dirname(file), src);
        const mime = MIME[path.extname(asset).toLowerCase()];
        if (!mime) {
            fail(`${src} must be one of ${Object.keys(MIME).join(', ')}`);
        }
        if (!fs.existsSync(asset)) {
            fail(`${src} was not found`);
        }
        const data = fs.readFileSync(asset).toString('base64');
        return `data:${mime};base64,${data}`;
    };

    const { files = [], ...fonts } = design.fonts || {};
    return {
        ...design,
        id,
        logo: embed(design.logo),
        fonts: {
            ...fonts,
            files: files.map((font) => {
                if (!font.family || !font.src) {
                    fail('each fonts.files entry needs a family and a src');
                }
                return { ...font, src: embed(font.src) };
            }),
        },
    };
}

function loadDesignSystems(pluginDir) {
    const dir = path.resolve(pluginDir, 'design_systems');
    if (!fs.existsSync(dir)) {
        return [];
    }
    const designs = fs
        .readdirSync(dir)
        .filter((name) => /\.ya?ml$/.test(name))
        .sort()
        .map((name) => readDesignSystem(path.join(dir, name)));
    const defaults = designs.filter((design) => design.default);
    if (defaults.length > 1) {
        const ids = defaults.map((design) => design.id).join(', ');
        throw new Error(`Only one design system can be the default: ${ids}`);
    }
    return designs;
}

module.exports = { loadDesignSystems };
