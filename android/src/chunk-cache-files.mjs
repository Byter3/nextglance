const CHUNK = 256 * 1024, MAX = 50 * 1024 * 1024
const COMPRESS_BLOCK = 4 * CHUNK
const fail = (message, code='CACHE_FORMAT') => Object.assign(new Error(message),{code})
const checkPath = path => {if(typeof path!=='string'||!/^cache\/[a-f0-9]{64}\.[01]\.json$/.test(path))throw fail('Invalid private cache path.','SECURITY')}
const encode = bytes => {
  if(typeof bytes.toBase64==='function')return bytes.toBase64()
  let value='';for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(value)
}
const decode = text => {
  if(typeof text!=='string'||text.length>Math.ceil(CHUNK/3)*4||text.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(text))throw fail('Invalid cache chunk.')
  if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(text)
  const raw=atob(text),bytes=new Uint8Array(raw.length)
  for(let index=0;index<raw.length;index++)bytes[index]=raw.charCodeAt(index)
  return bytes
}
/** Runs in the data worker. Only bounded base64 chunks cross the UI/native bridge. */
export function createChunkCacheFiles(call){
  const operation=(operation,path,args={})=>{checkPath(path);return call({operation,path,...args})}
  let reads=0
  const waiting=[]
  async function readThroughBridge(path,args){
    if(reads===2)await new Promise(resolve=>waiting.push(resolve))
    else reads++
    try{return await operation('read',path,args)}
    finally{const next=waiting.shift();if(next)next();else reads--}
  }
  return {
    revisionWrites:true,
    async stat(path){
      const {size,revision,prefix}=await operation('size',path)
      if(size!==null&&(!Number.isSafeInteger(size)||size<0||size>MAX||typeof revision!=='string'))throw fail('Invalid cache revision.','CACHE_TOO_LARGE')
      // Native code exposes bounded bytes, not an authority over JSON semantics.
      // Unknown/legacy headers simply use the normal complete-slot inspection.
      const match=typeof prefix==='string'&&prefix.length<=256?prefix.match(/^\{"version":1,"generation":([1-9]\d*),"value":/):null
      const generation=match?Number(match[1]):undefined
      return {size,revision:size===null?null:revision,...(size!==null&&Number.isSafeInteger(generation)?{generation}:{})}
    },
    async size(path){const {size}=await operation('size',path);if(size!==null&&(!Number.isSafeInteger(size)||size<0||size>MAX))throw fail('The saved cache exceeds its limit.','CACHE_TOO_LARGE');return size},
    async read(path,expected){
      const {size,revision}=expected||await operation('size',path);if(size===null)return null
      if(!Number.isSafeInteger(size)||size<0||size>MAX||typeof revision!=='string')throw fail('Invalid cache size.')
      const decoder=new TextDecoder('utf-8',{fatal:true});let text=''
      const readChunk=async offset=>{
        const length=Math.min(CHUNK,size-offset),result=await readThroughBridge(path,{offset,length,size,revision})
        const bytes=decode(result.chunk)
        if(bytes.length!==length)throw fail('The saved cache changed while being read.')
        return bytes
      }
      for(let offset=0;offset<size;offset+=2*CHUNK){
        const chunks=[readChunk(offset)]
        if(offset+CHUNK<size)chunks.push(readChunk(offset+CHUNK))
        // Each chunk is revision-fenced. Decode in file order even if the bridge replies out of order.
        for(const bytes of await Promise.all(chunks))text+=decoder.decode(bytes,{stream:true})
      }
      return text+decoder.decode()
    },
    async write(path,text,expected){
      if(typeof text!=='string')throw fail('Invalid private cache data.')
      const bytes=new TextEncoder().encode(text);if(bytes.length>MAX)throw fail('The saved cache exceeds its limit.','CACHE_TOO_LARGE')
      const {token,gzip}=await operation('beginWrite',path,{size:bytes.length})
      try{
        const compress=gzip===true&&typeof CompressionStream!=='undefined'&&typeof Blob!=='undefined'&&typeof Response!=='undefined'&&bytes.length>=COMPRESS_BLOCK
        for(let offset=0;offset<bytes.length;){
          const block=bytes.subarray(offset,offset+(compress?COMPRESS_BLOCK:CHUNK))
          if(compress&&block.length>CHUNK){
            // Compress only the transfer. The on-disk generations retain the
            // existing byte format for headless reads and version-checked CAS.
            let compressed
            try{
              const stream=new Blob([block]).stream().pipeThrough(new CompressionStream('gzip'))
              compressed=new Uint8Array(await new Response(stream).arrayBuffer())
            }catch{/* An unavailable encoder falls back to the original bounded transfer. */}
            if(compressed && compressed.length<=CHUNK){
              await operation('appendGzip',path,{token,offset,length:block.length,chunk:encode(compressed)})
              offset+=block.length
              continue
            }
          }
          for(let index=0;index<block.length;index+=CHUNK)
            await operation('append',path,{token,offset:offset+index,chunk:encode(block.subarray(index,index+CHUNK))})
          offset+=block.length
        }
        const result=await operation('commit',path,{token,...(expected?{slots:expected.slots}:{})})
        return result?.revision
      }
      catch(error){await operation('abort',path,{token}).catch(()=>{});throw error}
    },
    async remove(path,expected){await operation('remove',path,expected)},
  }
}
