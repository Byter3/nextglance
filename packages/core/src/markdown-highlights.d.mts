import type MarkdownIt from 'markdown-it'
export const highlightColors:readonly ['yellow','green','blue','pink']
export function readHighlight(source:string):{color:typeof highlightColors[number];content:string;raw:string}|undefined
export function installHighlights(parser:MarkdownIt):void
