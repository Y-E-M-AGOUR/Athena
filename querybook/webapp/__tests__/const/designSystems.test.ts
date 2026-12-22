/**
 * @jest-environment node
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
    getDefaultDesignTheme,
    getDesignCss,
    getDesignThemes,
} from 'const/designSystems';
import { loadDesignSystems } from 'design-systems-loader';

let pluginDir: string;

function writeDesign(name: string, content: string) {
    fs.writeFileSync(path.join(pluginDir, 'design_systems', name), content);
}

beforeEach(() => {
    pluginDir = fs.mkdtempSync(path.join(os.tmpdir(), 'athena-design-'));
    fs.mkdirSync(path.join(pluginDir, 'design_systems'));
});
afterEach(() => {
    const dir = path.join(pluginDir, 'design_systems');
    fs.readdirSync(dir).forEach((name) => fs.unlinkSync(path.join(dir, name)));
    fs.rmdirSync(dir);
    fs.rmdirSync(pluginDir);
});

const COLORS = `{ background: '#ffffff', text: '#000000', accent: '#0b6e4f' }`;

test('the example in the README works', () => {
    const readme = fs.readFileSync(
        path.join(__dirname, '../../../../plugins/design_systems/README.md'),
        'utf8'
    );
    writeDesign('acme.yaml', readme.match(/```yaml\n([\s\S]*?)```/)[1]);
    for (const file of ['acme-logo.svg', 'Inter.woff2', 'InterTight.woff2']) {
        writeDesign(file, 'x');
    }

    const designs = loadDesignSystems(pluginDir);
    const themes = getDesignThemes(designs);
    expect(Object.keys(themes)).toEqual(['acme-light', 'acme-dark']);
    expect(themes['acme-light']).toMatchObject({
        dark: false,
        chartText: [20, 33, 61],
        logo: 'data:image/svg+xml;base64,eA==',
    });
    expect(themes['acme-dark'].dark).toBe(true);
    expect(themes['acme-dark'].chartColors[0].color).toBe('#3fae86');
    expect(getDefaultDesignTheme(designs)).toBe('acme-light');

    const css = getDesignCss(designs);
    expect(css).toContain('src: url("data:font/woff2;base64,eA==")');
    expect(css).toContain('--color-accent: #0b6e4f;');
    expect(css).toContain("--font-sans-serif: 'Inter', var(--font-system);");
});

test('shades run from the background to the text, and variables win', () => {
    writeDesign(
        'acme.yaml',
        `light: { background: '#ffffff', text: '#000000', accent: '#0b6e4f', variables: { border-radius: 4px, color-accent: '#123456' } }`
    );
    const css = getDesignCss(loadDesignSystems(pluginDir));
    expect(css).toContain('--color-primary: rgb(255, 255, 255);');
    expect(css).toContain('--color-primary-4: rgb(204, 204, 204);');
    expect(css).toContain('--color-invert: rgb(0, 0, 0);');
    expect(css).toContain('--border-radius: 4px;');
    expect(css).toContain('--color-accent: #123456;');
    // Not set, so Athena's own fonts stay
    expect(css).not.toContain('--font-');
});

test('no design_systems folder means no designs', () => {
    expect(loadDesignSystems(path.join(pluginDir, 'missing'))).toEqual([]);
});

test.each([
    ['acme.yaml', 'logo: ./a.svg', /"light" section/],
    ['acme.yaml', `light: { background: white }`, /light.background must be/],
    ['acme.yaml', `light: ${COLORS}\nlogo: ./a.svg`, /a.svg was not found/],
    ['pursuit.yaml', `light: ${COLORS}`, /built-in name/],
    ['Acme Corp.yaml', `light: ${COLORS}`, /file name/],
])('%s with %j is refused', (name, content, message) => {
    writeDesign(name, content);
    expect(() => loadDesignSystems(pluginDir)).toThrow(message);
});

test('only one design can be the default', () => {
    writeDesign('a.yaml', `default: true\nlight: ${COLORS}`);
    writeDesign('b.yaml', `default: true\nlight: ${COLORS}`);
    expect(() => loadDesignSystems(pluginDir)).toThrow(/Only one .*: a, b/);
});
