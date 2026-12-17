import * as react from 'react/jsx-runtime';
import { display } from './display';
export { Fragment, type JSX } from 'react/jsx-runtime';
export const jsx: typeof react.jsx = (type, props, key) => react.jsx(type, display(type,props), key);
export const jsxs: typeof react.jsxs = (type, props, key) => react.jsxs(type, display(type,props), key);
