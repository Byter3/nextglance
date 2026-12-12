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
    const slice=text.slice(0,remaining)
    const part=slice.replace(/[\uD800-\uDBFF]$/,'')
    if(part)runs.push({text:part,...style})
    remaining-=slice.length
  }
  let heading=false, itemMarker=''
  const lists=[]
  for(const token of tokens){
    if(!remaining)break
    if(token.type==='bullet_list_open')lists.push(null)
    if(token.type==='ordered_list_open')lists.push(Number(token.attrGet('start')||1))
    if(token.type==='bullet_list_close'||token.type==='ordered_list_close')lists.pop()
    if(token.type==='list_item_open'){
      const last=lists.length-1
      if(lists[last]===null)itemMarker='• '
      else {
        itemMarker=String(lists[last])+'. '
        lists[last]++
      }
    }
    if(token.type==='list_item_close')itemMarker=''
    if(token.type==='heading_open')heading=true
    if(token.type==='heading_close')heading=false
    if(token.type==='fence'||token.type==='code_block'){
      if(runs.length)append('\n')
      append(token.content.trimEnd(),{code:true})
    }
    if(token.type!=='inline')continue
    if(runs.length)append('\n')
    if(itemMarker){
      const check=/^\[([ xX])\](?: |$)/.exec(token.children?.[0]?.type==='text'?token.children[0].content:'')
      if(check){
        append(check[1]===' '?'☐ ':'☑ ')
        token.children[0].content=token.children[0].content.slice(check[0].length)
      }else append(itemMarker)
      itemMarker=''
    }
    let strong=false,em=false,link=false,strike=false,highlight
    for(const word of token.children||[]){
      if(!remaining)break
      switch(word.type){
        case 'strong_open':strong=true;break
        case 'strong_close':strong=false;break
        case 'em_open':em=true;break
        case 'em_close':em=false;break
        case 'link_open':link=true;break
        case 'link_close':link=false;break
        case 's_open':strike=true;break
        case 's_close':strike=false;break
        case 'note_highlight_open':highlight=word.attrGet('data-color');break
        case 'note_highlight_close':highlight=undefined;break
        case 'softbreak':case 'hardbreak':append('\n');break
        case 'text':case 'code_inline':case 'image':
          append(word.content,{...(heading||strong?{bold:true}:{}),...(em?{italic:true}:{}),...(link?{link:true}:{}),...(strike?{strike:true}:{}),...(highlight?{highlight}:{}),...(word.type==='code_inline'?{code:true}:{})})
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
    // markdown-it marks only auto-detected links with info="auto". Tiptap
    // serializes the same link as [label](href). Its children and attributes
    // retain the displayed label, destination and optional title.
    const info=token.info==='auto'&&(type==='link_open'||type==='link_close')?'':token.info||''
    return {type,tag:token.tag,nesting:token.nesting,attrs,content,info,children:token.children?normalizedTokens(token.children):undefined}
  })
}

/** A conservative guard: fall back to source when rich editing could discard meaning. */
export function markdownVisualIssue(body){
  const source=String(body??''),env={},tokens=parser.parse(source,env)
  if(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.test(source))return 'Front matter is preserved in the original Markdown below.'
  if(env.references&&Object.keys(env.references).length)return 'Reference links and their definitions are preserved in the original Markdown below.'
  const visit=items=>{
    for(const token of items){
      if(token.type==='image')return 'Image references are preserved in the original Markdown below.'
      if(token.type==='text'&&(/<\/?[a-zA-Z][a-zA-Z0-9:-]*(?:\s|\/?>)/.test(token.content)||/<!--/.test(token.content)))return 'HTML and custom tags are preserved in the original Markdown below.'
      if(token.type==='text'&&/\[\^[^\]]+\]|^:::[\w-]|\$\$/.test(token.content))return 'Custom syntax is preserved in the original Markdown below.'
      if(token.children){const issue=visit(token.children);if(issue)return issue}
    }
    return ''
  }
  return visit(tokens)
}

export function markdownEquivalent(first,second){
  return JSON.stringify(normalizedTokens(parser.parse(String(first??''),{})))===JSON.stringify(normalizedTokens(parser.parse(String(second??''),{})))
}
