import MarkdownIt from 'markdown-it'
import {installHighlights} from './markdown-highlights.mjs'

const parser=new MarkdownIt({html:false,linkify:true,breaks:true})
installHighlights(parser)

/** A formatted first line supplies the same readable title as a plain-text quick capture. */
export function markdownNoteTitle(body) {
  const firstLine=String(body??'').trimStart().split(/\r?\n/,1)[0].slice(0,2000)
  if (!firstLine) return ''
  const inline=parser.parse(firstLine,{}).find(token=>token.type==='inline')
  return (inline?.children||[]).filter(token=>token.type==='text'||token.type==='code_inline'||token.type==='image')
    .map(token=>token.content).join('').trim().slice(0,200) || firstLine.trim().slice(0,200)
}

/** RemoteViews accepts text spans. Only format the bounded preview of visible notes. */
export function notePreviewRuns(body) {
  const tokens=parser.parse(String(body??'').slice(0,512),{})
  const runs=[]
  let remaining=240
  function append(text,style={}){
    if(!text || !remaining)return
    const part=text.slice(0,remaining)
    runs.push({text:part,...style})
    remaining-=part.length
  }
  let heading=false
  for(const token of tokens){
    if(!remaining)break
    if(token.type==='heading_open')heading=true
    if(token.type==='heading_close')heading=false
    if(token.type==='fence'||token.type==='code_block'){
      if(runs.length)append('\n')
      append(token.content.trimEnd(),{code:true})
    }
    if(token.type!=='inline')continue
    if(runs.length)append('\n')
    let strong=false,em=false,highlight
    for(const word of token.children||[]){
      if(!remaining)break
      switch(word.type){
        case 'strong_open':strong=true;break
        case 'strong_close':strong=false;break
        case 'em_open':em=true;break
        case 'em_close':em=false;break
        case 'note_highlight_open':highlight=word.attrGet('data-color');break
        case 'note_highlight_close':highlight=undefined;break
        case 'softbreak':case 'hardbreak':append('\n');break
        case 'text':case 'code_inline':case 'image':
          append(word.content,{...(heading||strong?{bold:true}:{}),...(em?{italic:true}:{}),...(highlight?{highlight}:{}),...(word.type==='code_inline'?{code:true}:{})})
          break
      }
    }
  }
  return runs
}

/** Positions come from the Markdown block parser, so code examples are never tasks. */
export function markdownTasks(body){
  const source=String(body??''),lines=source.split(/\r\n|\r|\n/),starts=[0]
  for(const match of source.matchAll(/\r\n|\r|\n/g))starts.push(match.index+match[0].length)
  const tokens=parser.parse(source,{}),result=[]
  for(let index=2;index<tokens.length;index++){
    const inline=tokens[index],paragraph=tokens[index-1],item=tokens[index-2]
    if(inline.type!=='inline'||paragraph.type!=='paragraph_open'||item.type!=='list_item_open')continue
    const marker=/^\[([ xX])\](?:\s+|$)/.exec(inline.content)
    if(!marker)continue
    const line=paragraph.map?.[0]??item.map?.[0]
    if(line===undefined)continue
    const physical=/^((?:(?:[ \t]*>[ \t]?)|(?:[ \t]*(?:[-+*]|\d+[.)])[ \t]+))*[ \t]*)\[([ xX])\](?=[ \t]|$)/.exec(lines[line]||'')
    if(!physical||physical[2]!==marker[1])continue
    result.push({line,offset:starts[line]+physical[1].length+1,checked:marker[1].toLowerCase()==='x',text:inline.content.slice(marker[0].length).trim()})
  }
  return result
}

/** Change exactly the checkbox marker character; retain all source syntax and line endings. */
export function toggleMarkdownTask(body,offset){
  const source=String(body??''),task=markdownTasks(source).find(item=>item.offset===offset)
  if(!task)return source
  return source.slice(0,offset)+(task.checked?' ':'x')+source.slice(offset+1)
}

function normalizedTokens(tokens){
  return tokens.map(token=>{
    const type=token.type==='softbreak'?'hardbreak':token.type
    const attrs=(token.attrs||[]).filter(([name,value])=>!(name==='start'&&String(value)==='1')).sort(([a],[b])=>a.localeCompare(b))
    const content=token.children?undefined:token.type==='text'?token.content.replace(/^\[[xX]\](?=\s|$)/,'[x]'):token.content
    return {type,tag:token.tag,nesting:token.nesting,attrs,content,info:token.info||'',children:token.children?normalizedTokens(token.children):undefined}
  })
}

/** A conservative guard: fall back to source when rich editing could discard meaning. */
export function markdownVisualIssue(body){
  const source=String(body??''),env={},tokens=parser.parse(source,env)
  if(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.test(source))return 'This description contains front matter. Use Markdown source to preserve it.'
  if(env.references&&Object.keys(env.references).length)return 'This description uses reference links. Use Markdown source to preserve their definitions.'
  const visit=items=>{
    for(const token of items){
      if(token.type==='image')return 'This description contains an image. Use Markdown source to preserve its reference.'
      if(token.type==='text'&&(/<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s|\/?>)/.test(token.content)||/<!--/.test(token.content)))return 'This description contains HTML or custom tags. Use Markdown source to preserve them.'
      if(token.type==='text'&&/\[\^[^\]]+\]|^:::[\w-]|\$\$/.test(token.content))return 'This description uses custom Markdown syntax. Use Markdown source to preserve it.'
      if(token.children){const issue=visit(token.children);if(issue)return issue}
    }
    return ''
  }
  return visit(tokens)
}

export function markdownEquivalent(first,second){
  return JSON.stringify(normalizedTokens(parser.parse(String(first??''),{})))===JSON.stringify(normalizedTokens(parser.parse(String(second??''),{})))
}
