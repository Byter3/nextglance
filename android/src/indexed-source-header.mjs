import {jsonEqual,sha256} from '@nextspace/nextcloud-client/runtime.mjs'
import {problem} from './foundation.mjs'

// Keep settings and freshness in the small header. Large planner identity
// registries and account wallpapers share immutable SQLite parts across saves.
const FIELDS=['workspace','theme']
const INLINE_CHARS=32_000, PART_CHARS=128_000, MAX_BYTES=50*1024*1024
const MAX_PARTS=Math.ceil(MAX_BYTES/(PART_CHARS-1))
const encoder=new TextEncoder()
const invalid=()=>problem('The saved view metadata is incomplete.','CACHE_FORMAT')
const stopped=()=>problem('The saved view changed.','CANCELLED')
export async function sourceViewDigest(text) {
  const subtle=globalThis.crypto?.subtle
  if (!subtle) return sha256(text)
  const digest=new Uint8Array(await subtle.digest('SHA-256',encoder.encode(text)))
  return Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('')
}
function split(text) {
  const parts=[]
  for(let offset=0;offset<text.length;){
    let end=Math.min(text.length,offset+PART_CHARS)
    if(end<text.length && text.charCodeAt(end-1)>=0xd800 && text.charCodeAt(end-1)<=0xdbff) end--
    parts.push(text.slice(offset,end));offset=end
  }
  return parts
}

export function createIndexedHeaderFields(){
  const fields=new Map()
  return {
    clear:()=>fields.clear(),
    async encode(header,values,previous,call,isCurrent) {
      const refs={...header.headerParts}
      for (const field of FIELDS) {
        if(!Object.hasOwn(values,field))continue
        const value=values[field]
        delete header.state[field];delete refs[field]
        if(value===undefined){fields.delete(field);continue}
        let cached=fields.get(field),parts
        if(!cached || !jsonEqual(value,cached.value)){
          const text=JSON.stringify(value)
          if(text.length<=INLINE_CHARS) cached={value,inline:JSON.parse(text)}
          else {
            if(text.length>MAX_BYTES || encoder.encode(text).length>MAX_BYTES)throw invalid()
            parts=split(text)
            cached={value,ref:{digest:await sourceViewDigest(text),parts:parts.length}}
          }
          fields.set(field,cached)
        }
        if(!cached.ref){header.state[field]=cached.inline;continue}
        refs[field]=cached.ref
        if(jsonEqual(previous?.headerParts?.[field],cached.ref))continue
        parts??=split(JSON.stringify(cached.value))
        for(let part=0;part<parts.length;part++){
          if(!isCurrent())throw stopped()
          await call('putHeaderPart',{field,digest:cached.ref.digest,part,count:parts.length,text:parts[part]})
        }
      }
      if(Object.keys(refs).length)header.headerParts=refs
      else delete header.headerParts
      return header
    },
    async decode(header,call,isCurrent){
      if(!header.headerParts)return header
      const {headerParts,...value}=header
      if(!headerParts || typeof headerParts!=='object' || Array.isArray(headerParts) || !Object.keys(headerParts).every(key=>FIELDS.includes(key)))throw invalid()
      value.state={...value.state}
      for(const [field,ref] of Object.entries(headerParts)){
        if(Object.hasOwn(value.state,field) || !ref || !/^[0-9a-f]{64}$/.test(ref.digest) || !Number.isSafeInteger(ref.parts) || ref.parts<1 || ref.parts>MAX_PARTS)throw invalid()
        const cached=fields.get(field)
        if(cached?.hydrated && jsonEqual(cached.ref,ref)){value.state[field]=cached.value;continue}
        const parts=[]
        let bytes=0
        for(let start=0;start<ref.parts;start+=2){
          if(!isCurrent())throw stopped()
          const batch=await Promise.all(Array.from({length:Math.min(2,ref.parts-start)},(_,i)=>call('readHeaderPart',{digest:ref.digest,part:start+i})))
          for(const {text} of batch){
            if(typeof text!=='string'||!text.length||text.length>PART_CHARS)throw invalid()
            bytes+=encoder.encode(text).length
            if(bytes>MAX_BYTES)throw invalid()
            parts.push(text)
          }
        }
        const text=parts.join('')
        if(await sourceViewDigest(text)!==ref.digest)throw invalid()
        if(!isCurrent())throw stopped()
        const parsed=JSON.parse(text)
        fields.set(field,{value:parsed,ref,hydrated:true});value.state[field]=parsed
      }
      return value
    },
  }
}
