import MarkdownIt from 'markdown-it';
import { webLink } from './draft';

// Summary is rendered in both the browser and the offline print renderer.
// No raw HTML, external embeds, relative URLs or executable link schemes.
const markdown = new MarkdownIt({ html: false, breaks: true }).disable(['image', 'table']);
markdown.validateLink = href => /^https?:\/\//i.test(href) && !!webLink(href);
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index].attrSet('target', '_blank');
  tokens[index].attrSet('rel', 'noreferrer');
  return renderer.renderToken(tokens, index, options);
};

export function renderSummary(value: string) {
  return markdown.render(value);
}

export function renderCvSummary(value: string) {
  const context = {};
  const tokens = markdown.parse(value, context);
  const lead: string[] = [];
  const { renderer, options } = markdown;

  // Feature the first two prose lines while preserving lists and other blocks.
  while (lead.length < 2 && tokens[0]?.type === 'paragraph_open') {
    const inline = tokens[1];
    const children = inline.children ?? [];
    let start = 0;
    let depth = 0;
    for (let index = 0; index <= children.length && lead.length < 2; index++) {
      const token = children[index];
      depth += token?.nesting ?? 0;
      if (depth || (token && token.type !== 'softbreak' && token.type !== 'hardbreak')) continue;
      if (index > start) lead.push(renderer.renderInline(children.slice(start, index), options, context));
      start = index + 1;
    }
    if (start < children.length) {
      inline.children = children.slice(start);
      break;
    }
    tokens.splice(0, 3);
  }
  return { lead, body: renderer.render(tokens, options, context) };
}
