import test from 'node:test'
import assert from 'node:assert/strict'
import {createChunkCacheFiles} from '../src/chunk-cache-files.mjs'
import {chunkPort} from './fixtures/chunk-cache-port.mjs'
const path=`cache/${'a'.repeat(64)}.0.json`

test('cache stat treats bounded canonical prefixes only as generation hints',async()=>{
  for(const [prefix,generation] of [[`{"version":1,"generation":42,"value":{`,42],[`{"version":1,"generation":9007199254740992,"value":{`,undefined],['{"generation":42,"version":1,"value":{',undefined],['x'.repeat(257),undefined]]){
    const files=createChunkCacheFiles(async()=>({size:100,revision:'current',prefix}))
    assert.deepEqual(await files.stat(path),{size:100,revision:'current',...(generation?{generation}:{})})
  }
})
test('private cache codec transfers bounded UTF-8 chunks with exact roundtrip',async()=>{
  const saved=new Map(),calls=[],port=chunkPort({size:async key=>saved.has(key)?Buffer.byteLength(saved.get(key)):null,read:async key=>saved.get(key),write:async(key,text)=>saved.set(key,text),remove:async key=>saved.delete(key)})
  const files=createChunkCacheFiles(args=>{calls.push(args);return port(args)}),value='a'.repeat(262143)+'😀é漢'.repeat(80000)
  assert.equal(await files.read(path),null);await files.write(path,value);assert.equal(await files.read(path),value)
  assert.ok(calls.filter(c=>c.operation==='append').length>2)
  assert.ok(calls.filter(c=>c.operation==='append').every(c=>Buffer.from(c.chunk,'base64').length<=262144))
  await files.remove(path);assert.equal(await files.read(path),null)
})
test('a large source save transfers bounded compressed blocks and commits the exact original bytes',async()=>{
  const {gunzipSync}=await import('node:zlib')
  const input=JSON.stringify(Array.from({length:10000},(_,i)=>({id:i,title:'Fictional scheduled task #'+i,description:'Example multi-day booking 😀 '.repeat(5)})))
  const chunks=[], transfers=[]
  const files=createChunkCacheFiles(async args=>{
    if(args.operation==='beginWrite')return {token:'stage',gzip:true}
    if(args.operation==='commit'){assert.deepEqual(args.slots,['prior',null]);return {revision:'next'}}
    const body=Buffer.from(args.chunk,'base64')
    assert.ok(body.length<=262144);transfers.push(body.length)
    if(args.operation==='appendGzip') {
      const restored=gunzipSync(body);assert.equal(restored.length,args.length);assert.ok(restored.length<=1048576);chunks.push(restored)
    }else {assert.equal(args.operation,'append');chunks.push(body)}
    return {}
  })
  assert.equal(await files.write(path,input,{slots:['prior',null]}),'next')
  assert.equal(Buffer.concat(chunks).toString('utf8'),input)
  assert.ok(transfers.reduce((a,b)=>a+b,0)<Buffer.byteLength(input)/4)
})

test('two read slots share a bounded pipeline and decode out-of-order bridge replies',async()=>{
  const second=`cache/${'a'.repeat(64)}.1.json`,text='a'.repeat(262143)+'😀end'
  const bytes=Buffer.from(text),pending=[],started=[]
  const files=createChunkCacheFiles(args=>new Promise(resolve=>{
    started.push(args)
    pending.push(()=>resolve({chunk:bytes.subarray(args.offset,args.offset+args.length).toString('base64')}))
  }))
  const one=files.read(path,{size:bytes.length,revision:'first'}),two=files.read(second,{size:bytes.length,revision:'second'})
  const tick=()=>new Promise(resolve=>setImmediate(resolve))
  assert.equal(started.length,2)
  pending[1]();await tick()
  assert.equal(started.length,3)
  pending[0]();await tick()
  assert.equal(started.length,4)
  pending[3]();pending[2]()
  assert.deepEqual(await Promise.all([one,two]),[text,text])
  assert.deepEqual(started.map(({path,offset,length,revision})=>[path,offset,length,revision]),[
    [path,0,262144,'first'],[path,262144,bytes.length-262144,'first'],
    [second,0,262144,'second'],[second,262144,bytes.length-262144,'second'],
  ])
})
test('cache codec rejects unsafe paths, mismatched chunk lengths and aborts failed stage',async()=>{
  const calls=[],files=createChunkCacheFiles(async args=>{calls.push(args);if(args.operation==='size')return {size:4,revision:'r'};if(args.operation==='read')return {chunk:'YQ=='};if(args.operation==='beginWrite')return {token:'one'};if(args.operation==='append')throw new Error('Storage failed');return {}})
  await assert.rejects(files.read('../profile'),{code:'SECURITY'});await assert.rejects(files.read(path),{code:'CACHE_FORMAT'});await assert.rejects(files.write(path,'data'),/Storage failed/);assert.equal(calls.at(-1).operation,'abort')
})
