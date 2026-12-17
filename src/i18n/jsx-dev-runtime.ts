import * as react from 'react/jsx-dev-runtime';
import { display } from './display';
export { Fragment, type JSX } from 'react/jsx-dev-runtime';
export const jsxDEV: typeof react.jsxDEV = (type, props, ...rest) => react.jsxDEV(type,display(type,props),...rest);
