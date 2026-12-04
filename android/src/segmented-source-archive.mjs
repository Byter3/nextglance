import {jsonEqual} from '@nextspace/nextcloud-client/runtime.mjs'
import {compactSourceCache} from './foundation.mjs'

// Detached JSON values use the existing v2 archive format. A record, document
// or collection token can move within the array without rewriting its body.
export function* sections(value,generation) {
  const {records,rawDocuments,collections,davCheckpoint,...metadata}=value
  const head=JSON.stringify(metadata).slice(0,-1)
  yield {key:'head',text:`{"version":1,"generation":${generation},"value":${head}`}
  function* array(name,items,keyFor,section=name) {
    yield {key:section,text:`,"${name}":[`}
    for(let i=0;i<items.length;i++){
      const item=items[i]
      yield {key:section+':'+keyFor(item,i),item,prefix:i?',':''}
    }
    yield {key:section+'End',text:']'}
  }
  yield* array('records',records,record=>record.id)
  // An archive can contain different edit bases for the same resource. Its
  // position is the actual rawRef already stored on the corresponding rows.
  yield* array('rawDocuments',rawDocuments,(_,index)=>index)
  yield* array('collections',collections,collection=>collection.id)
  if(davCheckpoint){
    const {collections:bookmarks,...properties}=davCheckpoint
    yield {key:'dav',text:',"davCheckpoint":'+JSON.stringify(properties).slice(0,-1)+',"collections":['}
    for(let i=0;i<bookmarks.length;i++){
      const {resources,...collection}=bookmarks[i]
      const key='bookmark:'+JSON.stringify(collection.href)
      yield {key,text:(i?',':'')+JSON.stringify(collection).slice(0,-1)}
      yield* array('resources',resources,member=>member.href,key+':resources')
      yield {key:key+':end',text:'}'}
    }
    yield {key:'davEnd',text:']}'}
  }
  yield {key:'end',text:'}}'}
}

// SQLite cursors and Capacitor both have bounded message sizes. Limit each
// piece before encoding, and never split a UTF-16 surrogate pair.
export function* fragments(text) {
  for(let offset=0;offset<text.length;){
    let end=Math.min(text.length,offset+48_000)
    if(end<text.length && text.charCodeAt(end-1)>=0xd800 && text.charCodeAt(end-1)<=0xdbff) end--
    yield text.slice(offset,end);offset=end
  }
}

export const sourceArchivePartText = piece=>piece.text??piece.prefix+JSON.stringify(piece.item)

export function sourceArchiveBaseline(value,generation) {
  const entries=new Map()
  let start=0
  for(const piece of sections(value,generation)){
    const length=[...fragments(sourceArchivePartText(piece))].length
    entries.set(piece.key,{...piece,start,length})
    start+=length
  }
  return entries
}

export function createSourceArchiveWriter(call) {
  let prior
  return {
    reset(){prior=undefined},
    restored(value,revision){prior=value?.version===2 && revision?{value,revision}:undefined},
    compact(value){return compactSourceCache(value,prior?.value)},
    async write(active,value,{slot,generation,slots,isCurrent}) {
      const invoke=(operation,input)=>call({accountName:active.name,operation,...input})
      const {token,reusable}=await invoke('archiveBegin',{slot,slots})
      if(typeof token!=='string')throw new Error('The saved source archive could not be opened.')
      let base
      if(reusable && prior?.revision && slots[1-slot]===prior.revision)
        base=prior.entries??sourceArchiveBaseline(prior.value,generation-1)
      const entries=new Map()
      let parts=[],size=0,after=0,ordinal=0,count=0
      const guard=()=>{if(!isCurrent())throw Object.assign(new Error('The source publication was cancelled.'),{code:'CANCELLED'})}
      const flush=async()=>{
        guard()
        if(!parts.length)return
        const reply=await invoke('archiveAppend',{token,parts,after})
        if(reply.parts!==ordinal)throw new Error('The saved source publication was incomplete.')
        parts=[];size=0;after=ordinal
      }
      try{
        for(const piece of sections(value,generation)){
          guard()
          const previous=base?.get(piece.key),start=ordinal
          if(previous && previous.prefix===piece.prefix && previous.text===piece.text && jsonEqual(previous.item,piece.item)){
            const last=parts.at(-1)
            if(Array.isArray(last)&&last[0]+last[1]===previous.start)last[1]+=previous.length
            else parts.push([previous.start,previous.length])
            ordinal+=previous.length
          }else{
            for(const fragment of fragments(sourceArchivePartText(piece))){
              if(size+fragment.length>60_000 || parts.length>=512)await flush()
              parts.push(fragment);size+=fragment.length;ordinal++
            }
            count++
          }
          entries.set(piece.key,{...piece,start,length:ordinal-start})
          if(parts.length>=512)await flush()
        }
        await flush();guard()
        const {revision}=await invoke('archiveCommit',{token,parts:ordinal})
        if(typeof revision!=='string')throw new Error('The source transaction was not committed.')
        prior={revision,entries,value}
        return {revision,count}
      }catch(error){
        await invoke('archiveAbort',{token}).catch(()=>{})
        throw error
      }
    },
  }
}
