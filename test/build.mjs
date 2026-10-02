// Gera test/harness.mjs a partir de src/App.jsx.
//
// App.jsx é um arquivo só, pensado pra virar um bundle único — ele importa
// React, que não faz parte do que queremos testar. Aqui React vira um stub e
// empacotamos, sobrando a camada de sincronização pura.

import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as esbuild from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const stubs = join(here, 'stubs');
mkdirSync(stubs, { recursive: true });

writeFileSync(
  join(stubs, 'react.js'),
  `const hook = () => { throw new Error('hook de React não roda fora do navegador'); };
export const useState = hook;
export const useRef = hook;
export const useCallback = hook;
export const useEffect = hook;
export const useLayoutEffect = hook;
export const useContext = hook;
export const useMemo = hook;
export const createElement = () => null;
export const createContext = (value) => ({ Provider: null, Consumer: null, _currentValue: value });
export default { useState, useRef, useCallback, useEffect, useLayoutEffect, useContext, useMemo, createElement, createContext };
`
);

await esbuild.build({
  entryPoints: [join(root, 'src/App.jsx')],
  outfile: join(here, 'harness.mjs'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'warning',
  alias: { react: join(stubs, 'react.js') },
  external: ['https://*'],
  define: { __DEV_NO_AUTH__: 'false', __VERSAO__: '"0.0.0-teste"' },
});
