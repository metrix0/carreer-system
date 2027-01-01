import { resolve } from 'node:path';
import { build } from 'esbuild';
import { Failure } from './profile';

export async function compile() {
  const result = await build({
    entryPoints: [resolve('server/cv/print.tsx')], bundle: true, write: false, outdir: 'print',
    platform: 'browser', format: 'iife', globalName: 'CvPrint', jsx: 'automatic',
    loader: { '.woff2': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"' }, minify: true,
  });
  const js = result.outputFiles.find(f => f.path.endsWith('.js'));
  const css = result.outputFiles.find(f => f.path.endsWith('.css'));
  if (!js || !css) throw new Failure(503, 'builder_unavailable');
  return { js: js.text, css: css.text };
}
