import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mermaid from '../../../../node_modules/mermaid/dist/mermaid.min.js' with { type: 'text' };
import { ArtifactError } from '../../../errors.ts';
import type { DocNode } from '../../../schema.ts';
import { fontStyles } from '../fonts/styles.ts';
import { inlineScript } from '../script.ts';
import tokens from '../tokens.css' with { type: 'text' };

type Mermaid = Extract<DocNode, { type: 'mermaid' }>;
export type MermaidSvg = { svg: string } | { error: string };

const initialize = `
const mermaid = globalThis.mermaid;
const tokens = getComputedStyle(document.documentElement);
const token = (name) => tokens.getPropertyValue(name).trim();
const surface = token('--light-surface');
const ink = token('--light-ink');
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  suppressErrorRendering: true,
  arrowMarkerAbsolute: false,
  secure: [...mermaid.mermaidAPI.getConfig().secure, 'arrowMarkerAbsolute'],
  theme: 'base',
  themeVariables: {
    fontFamily: token('--font-sans'),
    background: surface,
    primaryColor: token('--light-surface-muted'),
    primaryBorderColor: token('--light-control-border'),
    primaryTextColor: ink,
    secondaryColor: token('--light-info-surface'),
    secondaryBorderColor: token('--light-accent'),
    secondaryTextColor: ink,
    tertiaryColor: surface,
    tertiaryBorderColor: token('--light-frame'),
    tertiaryTextColor: ink,
    textColor: ink,
    lineColor: token('--light-ink-muted'),
  },
});
globalThis.renderArtifactDiagram = async (id, source) => {
  try {
    await document.fonts.load('16px Geist');
    const { svg } = await mermaid.render(id, source);
    return { svg };
  } catch (error) {
    return { error: error?.message ?? String(error) };
  }
};
`;

export class MermaidRenderer {
  #page?: Bun.WebView;
  #directory?: string;

  async render(node: Mermaid): Promise<MermaidSvg> {
    try {
      const backend =
        process.platform === 'darwin' && !Bun.env.BUN_CHROME_PATH
          ? 'webkit'
          : ({ type: 'chrome', url: false } as const);
      const page = (this.#page ??= new Bun.WebView({ backend }));
      const timeout = setTimeout(() => page.close(), 30_000);
      try {
        if (!this.#directory) {
          this.#directory = await mkdtemp(join(tmpdir(), 'artifact-mermaid-'));
          const path = join(this.#directory, 'render.html');
          const script = inlineScript(`${mermaid}\n${initialize}`);
          const policy = `default-src 'none'; ${script.directive}; style-src 'unsafe-inline'; img-src data:; font-src data:`;
          await Bun.write(
            path,
            [
              '<!doctype html><meta charset="utf-8">',
              `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
              `<style>${await fontStyles()}\n${tokens}</style><body>${script.tag}`,
            ].join(''),
          );
          await page.navigate(Bun.pathToFileURL(path).href);
        }
        const args = JSON.stringify([`diagram-${node.id}`, node.data.source]);
        return await page.evaluate<MermaidSvg>(`globalThis.renderArtifactDiagram(...${args})`);
      } finally {
        clearTimeout(timeout);
      }
    } catch (error) {
      throw new ArtifactError('MERMAID_RENDER_FAILED', 'Could not render Mermaid in the export browser.', {
        id: node.id,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async [Symbol.asyncDispose]() {
    this.#page?.close();
    if (this.#directory) await rm(this.#directory, { recursive: true, force: true });
  }
}
