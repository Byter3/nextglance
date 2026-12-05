import {Mark} from '@tiptap/vue-3'
import {highlightColors,readHighlight} from '@nextspace/core/markdown-highlights.mjs'

export const NoteHighlight = Mark.create({
  name:'noteHighlight',
  addAttributes(){return {color:{default:'yellow',parseHTML:node=>node.getAttribute('data-color')}}},
  parseHTML(){return highlightColors.map(color=>({tag:`mark[data-color="${color}"]`}))},
  renderHTML({mark}){return ['mark',{'data-color':mark.attrs.color},0]},
  markdownTokenizer:{
    name:'noteHighlight',level:'inline',start:'<mark data-color="',
    tokenize(source,_tokens,lexer){
      const mark=readHighlight(source)
      if(mark)return {type:'noteHighlight',raw:mark.raw,color:mark.color,tokens:lexer.inlineTokens(mark.content)}
    },
  },
  parseMarkdown:(token,helpers)=>helpers.applyMark('noteHighlight',helpers.parseInline(token.tokens||[]),{color:token.color}),
  renderMarkdown:(node,helpers)=>`<mark data-color="${node.attrs?.color}">${helpers.renderChildren(node)}</mark>`,
})
