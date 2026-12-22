import 'core-js/stable';
import 'draft-js/dist/Draft.css';
import React from 'react';
import * as ReactDOM from 'react-dom';
// Vendor css
import 'react-virtualized/styles.css';
import 'regenerator-runtime/runtime';

import { getDesignCss } from 'const/designSystems';
import { DEFAULT_THEME, getThemeClassName } from 'const/themes';
import { setupOnQuerybookClose } from 'lib/querybookUI';

import { App } from './components/App/App';

import './index.scss';
import './stylesheets/_utilities.scss';
import './stylesheets/_variables.scss';

// Before the first render, so the sign-in page has the right look too
const designStyle = document.createElement('style');
designStyle.textContent = getDesignCss(__DESIGN_SYSTEMS__);
document.head.appendChild(designStyle);
document.body.className = getThemeClassName(DEFAULT_THEME);

ReactDOM.render(<App />, document.getElementById('root'));
setupOnQuerybookClose();
