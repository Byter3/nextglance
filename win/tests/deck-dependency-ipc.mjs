/** Actual preload → main handler → native Deck → public state. Fictional loopback data only. */
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {rm} from 'node:fs/promises'
import path from 'node:path'
import {_electron as electron} from 'playwright'

const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'../..')
const runtime=path.join(root,'.runtime')
const profile=path.join(runtime,'deck-dependency-ipc-'+randomUUID())
const boards='/index.php/apps/deck/api/v1.0/boards',stacks=boards+'/2/stacks',owner=stacks+'/3/cards/11'
const permissions={PERMISSION_EDIT:true}
const board={id:2,title:'Studio',permissions}
const titles=['Prepare preview','Review cut','Check captions','Confirm credits']
const cards=titles.map((title,i)=>({id:i+11,stackId:3,title,description:'Work notes',type:'plain',order:i,lastModified:100,done:false,permissions,dependentCards:i===0?[14]:[]}))
const writes=[],errors=[]
let holdStacks,holdWrite,holdIdentity,staleRead,app
function hold() {
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  const timer=setTimeout(()=>started.reject(Error('The expected native Deck request did not start.')),15000)
  return {started:started.promise,release:release.resolve,async wait(){clearTimeout(timer);started.resolve();await release.promise}}
}
const server=createServer(async(req,res)=>{
  try {
    const route=new URL(req.url,'http://127.0.0.1').pathname,method=req.method
    const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
    const ocs=data=>send({ocs:{meta:{status:'ok',statuscode:200},data}})
    if(route==='/fixture'){
      res.writeHead(200,{'Content-Type':'text/html'});res.end('<!doctype html><title>Deck fixture</title>');return
    }
    if(route.endsWith('/cloud/user')){
      if(holdIdentity)await holdIdentity.wait()
      return ocs({id:'fixture'})
    }
    if(route.endsWith('/cloud/capabilities'))return ocs({capabilities:{}})
    if(method==='GET' && route===boards)return send([board])
    if(method==='GET' && route===boards+'/2')return send(board)
    if(method==='GET' && route===stacks){
      const snapshot=structuredClone(cards)
      if(holdStacks)await holdStacks.wait()
      return send([{id:3,title:'Production',cards:snapshot}])
    }
    if(method==='GET' && route===owner){
      if(staleRead){
        const old=staleRead
        staleRead=undefined
        return send(old)
      }
      return send(cards[0])
    }
    if(method==='PUT' && route===owner+'/archive'){
      writes.push(['archive',cards[0].id])
      cards[0].archived=true
      return send({}) // A terse acknowledgement requires a verified reread.
    }
    if(route.startsWith(owner+'/dependentCards/')){
      const id=Number(route.split('/').at(-1))
      assert.ok([12,13].includes(id))
      assert.ok(['POST','DELETE'].includes(method))
      const card=cards[0]
      writes.push([method,id])
      // The first acknowledgement omits display fields. The first uncached
      // detail read still has the old list, then Deck catches up.
      if(writes.length===1)staleRead=structuredClone(card)
      card.dependentCards=method==='POST'?[...card.dependentCards,id]:card.dependentCards.filter(value=>value!==id)
      card.lastModified++
      const response=structuredClone(card)
      if(writes.length===1)delete response.description
      if(holdWrite)await holdWrite.wait()
      return send(response)
    }
    return send({},404)
  }catch(error){errors.push(error.message);res.writeHead(500);res.end()}
})
server.listen(0,'127.0.0.1');await once(server,'listening')
const serverUrl='http://127.0.0.1:'+server.address().port
const env={...process.env,NEXTSPACE_DATA_DIR:profile,NEXTSPACE_TEST_MODE:'1',NEXTSPACE_DEV_URL:serverUrl+'/fixture'}
delete env.ELECTRON_RUN_AS_NODE
try {
  app=await electron.launch({executablePath:require('electron'),args:[path.join(root,'win')],cwd:root,env,timeout:45000})
  const page=await app.firstWindow()
  page.on('pageerror',error=>errors.push(error.message))
  const invoke=(method,...args)=>page.evaluate(({method,args})=>window.workspaceApi[method](...args),{method,args})
  const connect=()=>invoke('connect',{serverUrl,username:'fixture',appPassword:'fixture-password'})
  const initial=await connect()
  assert.equal(initial.statuses.find(item=>item.source==='deck')?.state,'connected')
  const ids=titles.map(title=>initial.records.find(record=>record.title===title).id)
  const edit=(index,remove=false)=>invoke('setDeckDependency',{fromId:ids[0],toId:ids[index],remove})
  function check(state,indices){
    const item=state.records.find(record=>record.id===ids[0])
    assert.deepEqual([...item.nativeDependencies].sort(),indices.map(index=>ids[index]).sort())
    assert.equal(item.remote,undefined)
    assert.ok(!state.workspace.relations.some(edge=>edge.type==='depends_on'))
    return item
  }
  check(initial,[3])
  // An old stack response must not erase the two sequential acknowledgements.
  holdStacks=hold()
  const refresh=invoke('refresh')
  await holdStacks.started
  const [first,second]=await Promise.all([edit(1),edit(2)])
  check(first,[1,3]);check(second,[1,2,3])
  holdStacks.release();holdStacks=undefined
  check(await refresh,[1,2,3])
  check(await edit(2),[1,2,3])
  assert.deepEqual(writes,[['POST',12],['POST',13]])
  // While the write reply is in flight a newer revision lands from a collaborator.
  holdWrite=hold()
  const removal=edit(1,true)
  await holdWrite.started
  cards[0].description='Collaborator updated the brief'
  cards[0].lastModified++
  assert.equal(check(await invoke('refresh'),[2,3]).body,cards[0].description)
  holdWrite.release();holdWrite=undefined
  assert.equal(check(await removal,[2,3]).body,cards[0].description)
  assert.equal(check(await invoke('getState'),[2,3]).body,cards[0].description)
  // An IPC request queued behind sign-in belongs to the original connection.
  holdIdentity=hold()
  const reconnect=connect()
  await holdIdentity.started
  await page.evaluate(input=>{
    window.queuedDependency=window.workspaceApi.setDeckDependency(input).then(()=>'',error=>error.message)
  },{fromId:ids[0],toId:ids[1]})
  holdIdentity.release();holdIdentity=undefined
  await reconnect
  const message=await page.evaluate(()=>window.queuedDependency)
  assert.match(message,/active account changed/)
  assert.doesNotMatch(message,/remote method|nextspace:/i)
  const {id,stackId,etag,updatedAt}=check(await invoke('getState'),[2,3])
  const archive={id,stackId,etag,updatedAt,expectedAccount:{serverUrl,username:'fixture'}}
  const conflict=await page.evaluate(input=>window.workspaceApi.archiveCard(input).then(()=>null,error=>error),{...archive,stackId:'another'})
  assert.equal(conflict.code,'CONFLICT')
  assert.match(conflict.message,/changed/)
  assert.deepEqual(Object.keys(conflict).sort(),['code','message'])
  assert.deepEqual(writes,[['POST',12],['POST',13],['DELETE',12]])
  const archived=await invoke('archiveCard',archive)
  assert.equal(archived.records.some(record=>record.id===id),false)
  assert.equal(archived.records.filter(record=>record.source==='deck').length,3)
  assert.deepEqual(writes.slice(3),[['archive',11]])
  assert.equal((await invoke('refresh')).records.some(record=>record.id===id),false)
  assert.deepEqual(errors,[])
  console.log('Verified Windows Deck dependency IPC ordering, partial replies, retries, overlapping refreshes, account changes and archive confirmation.')
} finally {
  holdStacks?.release();holdWrite?.release();holdIdentity?.release()
  await app?.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(window=>window.destroy())).catch(()=>{})
  await app?.close().catch(()=>{})
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve))
  assert.equal(path.dirname(path.resolve(profile)),runtime)
  await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:100})
}
