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
