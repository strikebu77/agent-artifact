import sansPath from './Geist-Variable.woff2' with { type: 'file' };
import monoPath from './GeistMono-Variable.woff2' with { type: 'file' };
import license from './OFL.txt' with { type: 'text' };

let styles: Promise<string> | undefined;

async function fontFace(family: string, path: string) {
  const bytes = await Bun.file(path).arrayBuffer();
  const encoded = Buffer.from(bytes).toString('base64');
  return `@font-face {
  font-family: '${family}';
  src: url(data:font/woff2;base64,${encoded}) format('woff2');
  font-weight: 100 900;
  font-style: normal;
  font-display: swap;
}`;
}

export function fontStyles() {
  return (styles ??= Promise.all([fontFace('Geist', sansPath), fontFace('Geist Mono', monoPath)]).then(
    (faces) => [`/* Geist v1.9.2\n${license}*/`, ...faces].join('\n'),
  ));
}
