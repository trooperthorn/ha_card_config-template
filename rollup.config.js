import nodeResolve from '@rollup/plugin-node-resolve';
import terser from '@rollup/plugin-terser';
import esbuild from 'rollup-plugin-esbuild';
import json from '@rollup/plugin-json';

// Same TypeScript pipeline as rollup.config.dev.js (esbuild reading tsconfig.json), plus minification.
const onwarn = (warning, warn) => {
  if (warning.code === 'THIS_IS_UNDEFINED' && warning.id?.includes('/node_modules/')) {
    return;
  }

  warn(warning);
};

export default [
  {
    input: 'src/config-template-card.ts',
    output: {
      file: 'dist/config-template-card.js',
      format: 'es',
      inlineDynamicImports: true,
    },
    plugins: [nodeResolve(), esbuild({ target: 'es2022' }), json(), terser()],
    onwarn,
  },
];
