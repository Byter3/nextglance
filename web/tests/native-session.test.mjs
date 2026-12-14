import test from 'node:test'
import assert from 'node:assert/strict'
import {createWebController} from '../src/session-controller.mjs'
import {createPlannerWorkspace} from '@nextspace/core/planner.mjs'
import {splitWorkspace} from '@nextspace/nextcloud-client/planner-folder.mjs'

// Exercise the actual controller, portable native client and folder protocol.
// Only the HTTP boundary is fake: no application-service methods are replaced.
const origin='https://cloud.example.test',base='/cloud',serverUrl=origin+base
const sessionUrl=`${serverUrl}/apps/nextglance/session`
const user='example-user',generation='data-11111111-1111-4111-8111-111111111111'
const folder=`${base}/remote.php/dav/files/${user}/Workspace/Nextspace/`
const notePath=`${base}/index.php/apps/notes/api/v1/notes/12`
const xmlEscape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const row=(href,properties)=>`<d:response><d:href>${xmlEscape(href)}</d:href><d:propstat><d:prop>${properties}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`
const xml=rows=>new Response(`<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">${rows}</d:multistatus>`,{status:207,headers:{'Content-Type':'application/xml'}})
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json',...headers}})
const ocs=data=>json({ocs:{meta:{status:'ok',statuscode:100},data}})

function httpFixture({withDeck=false,withAttachment=false,readonlyBoard=false,cardDiscussion,withNoteTags=false,dependencyPeers=[]}={}){
  const requests=[],unexpected=[],files=new Map();let version=1
  const workspace=createPlannerWorkspace();workspace.name='Example planning'
  const documents=splitWorkspace(workspace)
  const put=(path,document)=>files.set(path,{document:structuredClone(document),etag:`"file-${version++}"`})
  put(folder+'manifest.json',{format:'nextspace-planner-folder',version:1,generation,createdAt:'2026-11-14T10:00:00Z',required:[...documents.keys()],legacyHash:null})
  put(`${folder}${generation}/legacy-import.json`,{format:'nextspace-legacy-import',version:1,workspace:null})
  for(const [name,document] of documents)put(`${folder}${generation}/${name}`,document)
  let note={id:12,title:'Project brief',content:'Initial notes',category:'Projects',etag:'note-1',modified:1794640800,favorite:false,readonly:false}
  let card={id:7,stackId:3,title:'Review proposal',description:'Initial brief',type:'plain',owner:user,order:2,done:null,startdate:null,duedate:null,color:null,lastModified:10,labels:[],assignedUsers:[],dependentCards:[],permissions:{PERMISSION_EDIT:true}}
  const peers=dependencyPeers.map(([id,title])=>({...card,id,title}))
  let attachments=withAttachment?[{id:6,type:'file',cardId:7,data:'Fictional brief',extendedData:{fileid:40}}]:[]
  const board={id:2,title:'Projects',color:'0082c9',labels:[],permissions:{PERMISSION_EDIT:!readonlyBoard},archived:false,deletedAt:0}
  const assignedNoteTags=new Set(['9'])
  const notebook=`${base}/remote.php/dav/files/${user}/Studio/Notebooks/Projects`
  let createdFolder=false
  let token='request-token-1'
  const fetch=async(url,options={})=>{
    const parsed=new URL(url),path=parsed.pathname,method=options.method||'GET',headers=new Headers(options.headers)
    requests.push({path,method,headers,body:options.body})
    assert.equal(parsed.origin,origin);assert.ok(path.startsWith(base+'/'))
    assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'manual');assert.equal(options.cache,'no-store')
    assert.equal(headers.has('Authorization'),false);assert.equal(headers.get('requesttoken'),token)
    if(url===sessionUrl)return json({appId:'nextglance',appVersion:'0.6.12',userId:user,displayName:'Example',serverUrl,basePath:base,sessionUrl,loginUrl:`${serverUrl}/login`,enabledApps:['tasks','calendar','deck','notes','collectives']})
    if(path===`${base}/ocs/v2.php/cloud/user`)return ocs({id:user})
    if(path===`${base}/ocs/v2.php/cloud/capabilities`)return ocs({capabilities:{notes:{api_version:['1.2']},theming:{name:'Fictional Nextcloud',color:'#335577',background:`${base}/index.php/apps/theming/background`}}})
    if(path===`${base}/remote.php/dav/`&&method==='PROPFIND')return xml(row(path,`<d:current-user-principal><d:href>${base}/remote.php/dav/principals/users/${user}/</d:href></d:current-user-principal>`))
    if(path===`${base}/remote.php/dav/principals/users/${user}/`&&method==='PROPFIND')return xml(row(path,`<c:calendar-home-set><d:href>${base}/remote.php/dav/calendars/${user}/</d:href></c:calendar-home-set>`))
    if(path===`${base}/remote.php/dav/calendars/${user}/`&&method==='PROPFIND')return xml(row(path,'<d:resourcetype><d:collection/></d:resourcetype>'))
    const deckBase=`${base}/index.php/apps/deck/api/v1.0/boards`
    if(path===deckBase)return json(withDeck?[board]:[])
    if(cardDiscussion && path===base+'/ocs/v2.php/apps/deck/api/v1.0/cards/7/comments' && method==='POST'){
      const {message}=JSON.parse(options.body)
      const row={id:100,objectId:7,message,actorType:'users',actorId:'writer',actorDisplayName:'Sample Writer',creationDateTime:'2026-11-18T10:00:00Z'}
      cardDiscussion.unshift(row)
      return ocs(row)
    }
    if(cardDiscussion && path===base+'/index.php/avatar/writer/64' && method==='GET'){
      return new Response(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC','base64'),{headers:{'Content-Type':'image/png'}})
    }
    if(cardDiscussion && path===`${base}/ocs/v2.php/apps/deck/api/v1.0/cards/7/comments` && method==='GET'){
      assert.equal(headers.get('OCS-APIRequest'),'true')
      assert.equal(parsed.searchParams.get('limit'),'20')
      const offset=Number(parsed.searchParams.get('offset'))
      return ocs(cardDiscussion.slice(offset,offset+20))
    }
    if(withDeck&&path===`${deckBase}/2`){
      const etag=`"board-${card.lastModified}"`
      if(headers.get('If-None-Match')===etag)return new Response(null,{status:304,headers:{ETag:etag}})
      return json(board,200,{ETag:etag})
    }
    if(withDeck&&path===`${deckBase}/2/stacks`)return json([{id:3,title:'Ready'},{id:4,title:'Doing'}].map(stack=>({...stack,cards:stack.id===card.stackId?[card,...peers]:[]})))
    if(withDeck&&method==='PUT'&&path===deckBase+'/2/stacks/3/cards/7/archive'){
      assert.equal(headers.get('If-Match'),`"card-${card.lastModified}"`)
      card={...card,archived:true,lastModified:card.lastModified+1}
      return json(card)
    }
    if(withDeck&&path.startsWith(`${deckBase}/2/stacks/3/cards/7/dependentCards/`)){
      const target=Number(path.split('/').at(-1))
      assert.ok(peers.some(peer=>peer.id===target))
      assert.ok(['POST','DELETE'].includes(method))
      assert.equal(headers.get('If-Match'),`"card-${card.lastModified}"`)
      const dependentCards=method==='POST'?[...card.dependentCards,target]:card.dependentCards.filter(id=>id!==target)
      card={...card,dependentCards,lastModified:card.lastModified+1}
      return json(card)
    }
    if(withDeck&&path===`${deckBase}/2/labels`&&method==='POST'){
      const {title,color}=JSON.parse(options.body),label={id:23,boardId:2,title,color}
      board.labels.push(label)
      return json(label)
    }
    if(withDeck&&method==='PUT'&&path.startsWith(`${deckBase}/2/stacks/3/cards/7/`)&&['assignLabel','removeLabel'].includes(path.split('/').at(-1))){
      assert.equal(headers.get('If-Match'),`"card-${card.lastModified}"`)
      const {labelId}=JSON.parse(options.body)
      const label=board.labels.find(item=>item.id===labelId)
      assert.ok(label)
      card={...card,lastModified:card.lastModified+1,labels:path.endsWith('/assignLabel')?[...card.labels,label]:card.labels.filter(item=>item.id!==labelId)}
      return json(card)
    }
    const combinedCard=`${base}/index.php/apps/deck/api/v1.1/boards/2/stacks/3/cards/7`
    if(withAttachment&&path===combinedCard&&method==='GET')return json({...card,attachmentCount:attachments.length,attachments},200,{ETag:`"card-${card.lastModified}"`})
    if(withAttachment&&path===`${combinedCard}/attachments/file/6`&&method==='DELETE'){
      attachments=[];card={...card,lastModified:card.lastModified+1};return new Response(null,{status:204})
    }
    const stackMatch=path.match(/\/deck\/api\/v1\.0\/boards\/2\/stacks\/([34])$/)
    if(withDeck&&stackMatch)return json({id:Number(stackMatch[1]),boardId:2})
    const cardMatch=path.match(/\/deck\/api\/v1\.0\/boards\/2\/stacks\/([34])\/cards\/7(\/reorder)?$/)
    if(withDeck&&cardMatch){
      if(method==='GET'){
        assert.equal(headers.get('Cache-Control'),'no-cache')
        return json(card,200,{ETag:`"card-${card.lastModified}"`})
      }
      assert.equal(method,'PUT');assert.equal(headers.get('If-Match'),`"card-${card.lastModified}"`)
      const input=JSON.parse(options.body)
      if(cardMatch[2]){
        const stackId=Number(cardMatch[1]);assert.deepEqual(input,{stackId,order:99999})
        card={...card,stackId,order:0,lastModified:card.lastModified+1}
        return json([{id:99,stackId},card])
      }
      assert.equal(Number(cardMatch[1]),card.stackId)
      card={...card,...input,lastModified:card.lastModified+1};return json(card)
    }
    if(path===`${base}/ocs/v2.php/apps/collectives/api/v1.0/collectives`)return ocs([])
    if(path===`${base}/index.php/apps/notes/api/v1/notes`&&method==='GET')return json(note?[note]:[],200,{'X-Notes-API-Versions':'1.2'})
    if(path===base+'/index.php/apps/notes/api/v1/settings')return json({notesPath:'Studio/Notebooks'})
    if(path===notebook+'/Empty'&&method==='MKCOL'){
      assert.equal(headers.get('If-None-Match'),'*')
      createdFolder=true
      return new Response(null,{status:201})
    }
    if([notebook,notebook+'/Empty'].includes(path)&&method==='PROPFIND'){
      assert.equal(headers.get('Depth'),path===notebook?'1':'0')
      return xml(createdFolder?row(notebook+'/Empty','<d:resourcetype><d:collection/></d:resourcetype><d:fileid>43</d:fileid>'):'')
    }
    if(withNoteTags&&path.startsWith(`${base}/remote.php/dav/systemtags`)){
      const members=`${base}/remote.php/dav/systemtags-relations/files/12`,catalog=`${base}/remote.php/dav/systemtags/`
      const tag=id=>row(catalog+id,`<oc:id xmlns:oc="http://owncloud.org/ns">${id}</oc:id><oc:display-name xmlns:oc="http://owncloud.org/ns">${id==='9'?'Review':'Delivery'}</oc:display-name><oc:can-assign xmlns:oc="http://owncloud.org/ns">true</oc:can-assign>`)
      if(method==='PROPFIND'&&path===members)return xml([...assignedNoteTags].map(tag).join(''))
      if(method==='PROPFIND'&&path.startsWith(catalog))return xml(tag(path.slice(catalog.length)))
      if(path.startsWith(members+'/')&&['PUT','DELETE'].includes(method)){
        const id=path.slice(members.length+1)
        if(method==='PUT')assignedNoteTags.add(id)
        else assignedNoteTags.delete(id)
        return new Response(null,{status:204})
      }
    }
    if(path===notePath){
      if(method==='GET')return note?json(note):new Response(null,{status:404})
      if(method==='DELETE'){
        assert.equal(headers.get('If-Match'),`"${note.etag}"`)
        note=undefined
        return new Response(null,{status:204})
      }
      if(method==='PUT'){
        if(headers.get('If-Match')!==`"${note.etag}"`)return json(note,412)
        note={...note,...JSON.parse(options.body),etag:`note-${version++}`};return json(note)
      }
    }
    if(path===`${base}/remote.php/dav/files/${user}/Workspace/planner.json`)return new Response(null,{status:404})
    if(path.startsWith(`${base}/remote.php/dav/files/${user}/Workspace`)){
      if(method==='MKCOL')return new Response(null,{status:201})
      if(method==='PROPFIND'){
        const file=files.get(path)
        if(file)return xml(row(path,`<d:getetag>${xmlEscape(file.etag)}</d:getetag><d:resourcetype/>`))
        const prefix=path.replace(/\/$/,'')+'/'
        const children=[...files].filter(([name])=>name.startsWith(prefix)&&!name.slice(prefix.length).includes('/'))
        const branches=new Set([...files.keys()].filter(name=>name.startsWith(prefix)).map(name=>name.slice(prefix.length)).filter(name=>name.includes('/')).map(name=>prefix+name.split('/')[0]+'/'))
        return xml([path,...branches].map(name=>row(name,'<d:resourcetype><d:collection/></d:resourcetype>')).join('')+children.map(([name,value])=>row(name,`<d:getetag>${xmlEscape(value.etag)}</d:getetag><d:resourcetype/>`)).join(''))
      }
      if(method==='GET'){
        const file=files.get(path);if(!file)return new Response(null,{status:404})
        if(headers.get('If-None-Match')===file.etag)return new Response(null,{status:304,headers:{ETag:file.etag}})
        return json(file.document,200,{ETag:file.etag})
      }
      if(method==='PUT'){
        const file=files.get(path)
        if(file?headers.get('If-Match')!==file.etag:headers.get('If-None-Match')!=='*')return new Response(null,{status:412})
        put(path,JSON.parse(options.body));return new Response(null,{status:204,headers:{ETag:files.get(path).etag}})
      }
    }
    unexpected.push(`${method} ${path}`);throw new Error(`Unexpected fixture request: ${method} ${path}`)
  }
  return {fetch,requests,unexpected,files,requestToken:()=>token,rotateToken(){token='request-token-2'},get note(){return note},changeNote(content){note={...note,content,etag:`note-${version++}`}},get card(){return card},changeCard(fields){card={...card,...fields,lastModified:card.lastModified+1}}}
}

test('session requests use the configured Notes DAV folder, conditional removal and the Deck archive action',async t=>{
  const fixture=httpFixture({withDeck:true})
  const api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  const initial=await api.refresh()
  const note=initial.records.find(row=>row.kind==='note'),card=initial.records.find(row=>row.kind==='card')
  const expectedAccount={serverUrl,username:user}
  const created=await api.createNoteFolder({category:'Projects/Empty',expectedAccount})
  assert.ok(created.collections.some(row=>row.remote?.category==='Projects/Empty'))
  assert.equal(created.records.length,initial.records.length)
  const folders=await api.listNoteFolders({category:'Projects'})
  assert.deepEqual(folders.map(row=>row.remote),[{category:'Projects/Empty'}])
  const deleted=await api.deleteNote({id:note.id,etag:note.etag,expectedAccount})
  assert.equal(deleted.records.some(row=>row.id===note.id),false)
  assert.equal(fixture.note,undefined)
  const archived=await api.archiveCard({id:card.id,etag:card.etag,stackId:card.stackId,updatedAt:card.updatedAt,expectedAccount})
  assert.equal(archived.records.some(row=>row.id===card.id),false)
  assert.equal(fixture.card.archived,true)
  assert.deepEqual(fixture.unexpected,[])
})

test('Deck dependency edits survive an earlier stack read without restoring unverified stack choices',async t=>{
  const fixture=httpFixture({withDeck:true,dependencyPeers:[[8,'Approve artwork'],[9,'Select photos'],[10,'Obtain quote']]})
  fixture.changeCard({dependentCards:[10]})
  const started=Promise.withResolvers(),release=Promise.withResolvers()
  let hold=false
  const fetch=async(url,options)=>{
    const response=await fixture.fetch(url,options)
    if(hold&&new URL(url).pathname.endsWith('/boards/2/stacks')){
      started.resolve()
      await release.promise
    }
    return response
  }
  const api=createWebController({origin,sessionUrl,fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  await api.getState()
  const initial=await api.refresh()
  const [owner,approval,photos,quote]=['Review proposal','Approve artwork','Select photos','Obtain quote'].map(title=>initial.records.find(item=>item.title===title))
  const cardIn=state=>state.records.find(item=>item.id===owner.id)
  const boardIn=state=>state.collections.find(item=>item.id===owner.collectionId)
  assert.equal(cardIn(initial).status,'Ready')
  assert.ok(boardIn(initial).stacks.length)
  hold=true
  const stale=api.refresh()
  await started.promise
  try{
    assert.equal(boardIn(await api.getState()).stacks,undefined)
    fixture.changeCard({title:'Review final proposal'})
    const change=(peer,remove=false)=>api.setDeckDependency({fromId:owner.id,toId:peer.id,remove})
    const results=await Promise.all([change(approval),change(photos),change(approval,true),change(photos)])
    assert.deepEqual(results.map(state=>cardIn(state).nativeDependencies),[
      [quote.id,approval.id],[quote.id,approval.id,photos.id],[quote.id,photos.id],[quote.id,photos.id],
    ])
    assert.ok(results.every(state=>!boardIn(state).stacks&&cardIn(state).status==='Ready'))
    const checked=await api.refreshRecordForEdit({id:owner.id})
    assert.deepEqual(cardIn(checked).nativeDependencies,[quote.id,photos.id])
    assert.equal(boardIn(checked).stacks,undefined)
    assert.deepEqual(fixture.requests.filter(r=>r.path.includes('/dependentCards/')).map(r=>[r.method,r.path.split('/').at(-1)]),[
      ['POST','8'],['POST','9'],['DELETE','8'],
    ])
  }finally{release.resolve();await stale}
  const current=await api.getState()
  assert.ok(boardIn(current).stacks.length)
  assert.equal(cardIn(current).title,'Review final proposal')
  assert.deepEqual(cardIn(current).nativeDependencies,[quote.id,photos.id])
  assert.deepEqual(fixture.card.dependentCards,[10,9])
  assert.deepEqual(fixture.unexpected,[])
})

test('targeted Deck review keeps a freshly returned dependency attached to the loaded prerequisite',async t=>{
  const fixture=httpFixture({withDeck:true,dependencyPeers:[[8,'Approve artwork']]})
  const api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  await api.getState()
  const initial=await api.refresh()
  const owner=initial.records.find(item=>item.title==='Review proposal')
  const prerequisite=initial.records.find(item=>item.title==='Approve artwork')
  fixture.changeCard({dependentCards:[8]})
  const start=fixture.requests.length
  const reviewed=await api.refreshRecordForEdit({id:owner.id})
  assert.deepEqual(reviewed.records.find(item=>item.id===owner.id).nativeDependencies,[prerequisite.id])
  assert.ok(fixture.requests.slice(start).every(request=>request.method==='GET'&&!request.path.endsWith('/stacks')))
  assert.deepEqual(fixture.unexpected,[])
})

test('installed session marks and clears High Priority on its Deck board and rechecks edit access',async t=>{
  const fixture=httpFixture({withDeck:true})
  const api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  await api.getState()
  const initial=await api.refresh()
  const card=initial.records.find(record=>record.kind==='card')
  assert.equal(card.etag,undefined,'Ordinary Deck board rows can lack a server ETag')
  const mark=async highPriority=>(await api.updateRecordAppearance({id:card.id,highPriority})).records.find(record=>record.id===card.id)
  const marked=await mark(true)
  assert.deepEqual(marked.tags,['High Priority'])
  assert.equal(fixture.card.labels[0].color,'d74a4a','Deck received red even though the board is blue')
  assert.equal(marked.tagDetails[0].color,'#d74a4a')
  assert.deepEqual((await mark(false)).tags,[])
  assert.deepEqual((await mark(true)).tags,['High Priority'])
  fixture.changeCard({permissions:{PERMISSION_EDIT:false}})
  await assert.rejects(mark(false),{code:'PERMISSION'})
  assert.deepEqual(fixture.requests.filter(row=>row.method==='POST'&&row.path.endsWith('/labels')).length,1)
  assert.equal(fixture.requests.filter(row=>row.path.endsWith('/removeLabel')).length,1)
  assert.deepEqual(fixture.unexpected,[])
})

test('a linked future booking outside the Web window is opened with one member read and checked against its identity and permission',async t=>{
  const fixture=httpFixture({withDeck:true})
  const home=base+'/remote.php/dav/calendars/'+user+'/', shared=home+'studio/', member=shared+'booked.ics'
  const future=new Date('2027-05-01T10:00:00Z'), near=new Date('2026-11-18T12:00:00Z')
  let visible=true,readStatus=200,uid='reserved-time',onMemberRead
  const reads=[]
  const raw=()=>['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:'+uid,'SUMMARY:Reserved work',
    'DTSTART:20270501T100000Z','DTEND:20270501T110000Z','END:VEVENT','END:VCALENDAR',''].join('\r\n')
  const fetch=async(url,options)=>{
    const path=new URL(url).pathname,{method}=options
    if(path===home&&method==='PROPFIND')return xml(row(shared,'<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>'+
      '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>'))
    if(path===shared&&method==='REPORT'){
      reads.push('range')
      return xml(visible?row(member,'<d:getetag>"event-1"</d:getetag>'+(options.body.includes('calendar-data')?'<c:calendar-data>'+xmlEscape(raw())+'</c:calendar-data>':'')):'')
    }
    if(path===member&&method==='GET'){
      reads.push('member')
      await onMemberRead?.()
      return new Response(readStatus===200?raw():null,{status:readStatus,headers:{ETag:'"event-1"'}})
    }
    return fixture.fetch(url,options)
  }
  function session(at){
    const api=createWebController({origin,sessionUrl,fetch,requestToken:fixture.requestToken,now:()=>at})
    t.after(()=>api.dispose())
    return api
  }
  const author=session(future)
  await author.getState()
  const state=await author.refresh()
  const card=state.records.find(record=>record.kind==='card'),event=state.records.find(record=>record.kind==='event')
  state.workspace.relations.push({id:'scheduled',type:'scheduled_during',fromId:card.id,toId:event.id})
  await author.saveWorkspace(state.workspace,state.revision)
  visible=false
  for(const [status,resourceUid,expected] of [[200,'reserved-time',true],[403,'reserved-time',false],[200,'replacement-event',false]]){
    readStatus=status;uid=resourceUid
    const reader=session(near)
    await reader.getState()
    const opened=await reader.refresh()
    assert.ok(!opened.records.some(record=>record.id===event.id))
    const start=reads.length
    await reader.readPriorityBookings(['unrelated'])
    assert.deepEqual(reads.slice(start),[])
    await reader.readPriorityBookings([card.id])
    const resolved=await reader.getState()
    assert.deepEqual(reads.slice(start),['member'])
    assert.equal(resolved.records.some(record=>record.id===event.id&&record.title==='Reserved work'),expected)
    if(expected){
      await reader.readPriorityBookings([card.id])
      assert.deepEqual(reads.slice(start),['member'])
    }
  }
  uid='reserved-time'
  const switching=session(near)
  await switching.getState()
  await switching.refresh()
  for(const status of [200,500]){
    readStatus=status
    const arrived=Promise.withResolvers(),release=Promise.withResolvers()
    onMemberRead=()=>{arrived.resolve();return release.promise}
    const oldPage=switching.readPriorityBookings([card.id])
    await arrived.promise
    await switching.readPriorityBookings([])
    release.resolve()
    assert.equal(await oldPage,undefined)
    assert.ok(!(await switching.getState()).records.some(record=>record.id===event.id))
  }
})

test('a writable shared calendar supports occurrence and series edits until its write privilege is removed',async t=>{
  const fixture=httpFixture()
  const home=base+'/remote.php/dav/calendars/'+user+'/', shared=home+'studio/', member=shared+'review.ics'
  const now=new Date('2026-11-18T12:00:00Z')
  let raw=['BEGIN:VCALENDAR','VERSION:2.0','BEGIN:VEVENT','UID:studio-review','SUMMARY:Studio review',
    'DTSTART:20261118T090000Z','DTEND:20261118T100000Z','RRULE:FREQ=WEEKLY;COUNT=2','END:VEVENT','END:VCALENDAR',''].join('\r\n')
  let version=1, writable=true
  const mutations=[]
  const fetch=async(url,options)=>{
    const path=new URL(url).pathname, {method,headers}=options
    const etag='"series-'+version+'"'
    if((path===home || path===shared) && method==='PROPFIND'){
      const calendar=row(shared,'<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>'+
        '<d:owner><d:href>'+base+'/remote.php/dav/principals/users/another-user/</d:href></d:owner>'+
        '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>'+
        '<d:current-user-privilege-set><d:privilege>'+(writable?'<d:write-content/>':'<d:read/>')+'</d:privilege></d:current-user-privilege-set>')
      return xml((path===home?row(home,'<d:resourcetype><d:collection/></d:resourcetype>'):'')+calendar)
    }
    if(path===shared && method==='REPORT'){
      return xml(row(member,'<d:getetag>'+etag+'</d:getetag>'+(options.body.includes('calendar-data')?'<c:calendar-data>'+xmlEscape(raw)+'</c:calendar-data>':'')))
    }
    if(path===member && method==='PUT'){
      mutations.push(headers.get('If-Match'))
      assert.equal(headers.get('If-Match'),etag)
      raw=options.body
      return new Response(null,{status:204,headers:{ETag:'"series-'+(++version)+'"'}})
    }
    if(path===member && method==='GET'){
      assert.equal(headers.get('If-Match'),etag)
      return new Response(raw,{headers:{ETag:etag,'Content-Type':'text/calendar'}})
    }
    return fixture.fetch(url,options)
  }
  const api=createWebController({origin,sessionUrl,fetch,requestToken:fixture.requestToken,now:()=>now})
  t.after(()=>api.dispose())
  await api.getState()
  const initial=await api.refresh()
  const [first,second]=initial.records.filter(item=>item.kind==='event').sort((a,b)=>a.start.localeCompare(b.start))
  assert.equal(first.eventAccess.editDetails,true)
  assert.equal(first.eventAccess.editAttendees,false)
  const exception=await api.updateEvent({id:second.id,etag:second.etag,recurrenceScope:'occurrence',title:'Special review'})
  const sibling=exception.records.find(item=>item.id===first.id)
  assert.equal(sibling.title,'Studio review')
  const series=await api.updateEvent({id:sibling.id,etag:sibling.etag,recurrenceScope:'series',title:'Weekly review'})
  const masterRow=series.records.find(item=>item.id===first.id)
  assert.equal(masterRow.title,'Weekly review')
  assert.equal(series.records.find(item=>item.id===second.id).title,'Special review')
  writable=false
  await assert.rejects(api.updateEvent({id:first.id,etag:masterRow.etag,recurrenceScope:'series',title:'Denied edit'}),{code:'PERMISSION'})
  assert.deepEqual(mutations,['"series-1"','"series-2"'])
})

test('installed session reads native card comments on demand through its installation, with pagination',async t=>{
  const cardDiscussion=Array.from({length:21},(_,index)=>({id:21-index,objectId:7,message:`Discussion entry ${21-index}`,actorDisplayName:'Review team',creationDateTime:'2026-11-18T09:30:00Z'}))
  const fixture=httpFixture({withDeck:true,readonlyBoard:true,cardDiscussion})
  fixture.changeCard({assignedUsers:[{type:0,participant:'writer'}]})
  const api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  await api.getState()
  const state=await api.refresh()
  const card=state.records.find(record=>record.kind==='card'), id=card.id
  assert.equal(card.readonly,true)
  assert.deepEqual(card.assigneeIds,['writer'])
  assert.match((await api.readDeckCommentAvatar({id,actorId:card.assigneeIds[0]})).dataUrl,/^data:image\/png;base64,iVBORw0KGgoAAAANSUhEUg/)
  const commentsCalls=()=>fixture.requests.filter(request=>request.path.endsWith('/comments'))
  assert.equal(commentsCalls().length,0)
  const before=fixture.requests.length
  const first=await api.readDeckComments({id})
  const second=await api.readDeckComments({id,offset:first.nextOffset})
  assert.equal(first.comments.length,20)
  assert.equal(first.nextOffset,20)
  assert.equal(second.comments.length,1)
  assert.equal(second.comments[0].message,'Discussion entry 1')
  assert.equal(second.nextOffset,null)
  assert.equal(commentsCalls().length,2)
  assert.ok(fixture.requests.slice(before).every(request=>request.method==='GET'))
  const posted=await api.createDeckComment({id,message:'Discussion entry from reviewer'})
  assert.equal(posted.actorId,'writer')
  assert.equal((await api.readDeckComments({id})).comments[0].id,posted.id)
  assert.match((await api.readDeckCommentAvatar({id,actorId:posted.actorId})).dataUrl,/^data:image\/png;base64,iVBORw0KGgoAAAANSUhEUg/)
  assert.equal(commentsCalls().filter(request=>request.method==='POST').length,1)
  assert.doesNotMatch(JSON.stringify(await api.getState()),/Discussion entry/)
  assert.deepEqual(fixture.unexpected,[])
})

const pageFilters={assignment:'all',includeUnassigned:false,unassignedBoardIds:[],hiddenCollectionIds:[],showCompleted:false,query:'',attention:'all',listKind:'all',statusIds:[]}

test('installed session retries a refused Deck discussion read without sending a comment',async t=>{
  const fixture=httpFixture({withDeck:true,readonlyBoard:true,cardDiscussion:[]})
  const attempts=[]
  const fetch=async(url,options)=>{
    if(new URL(url).pathname.endsWith('/comments')){
      attempts.push(options.method)
      if(attempts.length===1) throw new TypeError('Failed to fetch',{cause:Object.assign(new Error('private request details'),{code:'ECONNREFUSED'})})
    }
    return fixture.fetch(url,options)
  }
  const api=createWebController({origin,sessionUrl,fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  await api.getState()
  const state=await api.refresh()
  const card=state.records.find(record=>record.kind==='card')
  await assert.rejects(api.readDeckComments({id:card.id}),error=>{
    assert.equal(error.code,'NETWORK')
    assert.match(error.message,/Nextcloud refused the connection/)
    assert.doesNotMatch(error.message,/private request details/)
    return true
  })
  assert.deepEqual((await api.readDeckComments({id:card.id})).comments,[])
  assert.deepEqual(attempts,['GET','GET'])
})
const preferencePage=(base,scope,page,changes)=>{
  const value=structuredClone(base)
  value.scopes[scope]||={pages:{}}
  value.scopes[scope].pages[page]={...pageFilters,...value.scopes[scope].pages[page],...changes}
  return value
}

test('real Web sessions share filters outside the planner generation and merge independent page edits',async t=>{
  const fixture=httpFixture(),options={origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken}
  const first=createWebController(options),second=createWebController(options)
  t.after(()=>{first.dispose();second.dispose()})
  const before=structuredClone([...fixture.files]),a=await first.getViewPreferences(),b=await second.getViewPreferences()
  assert.deepEqual(a,{preferences:{format:'nextspace-view-preferences',version:1,scopes:{}},etag:null})
  assert.deepEqual(b,a)
  const board=preferencePage(a.preferences,'all','board',{statusIds:['ready'],showCompleted:true})
  const saved=await first.saveViewPreferences({base:a.preferences,preferences:board,etag:a.etag})
  assert.deepEqual(saved.preferences,board);assert.match(saved.etag,/^".+"$/)
  const calendar=preferencePage(b.preferences,'all','calendar',{hiddenCollectionIds:['calendar-private']})
  const merged=await second.saveViewPreferences({base:b.preferences,preferences:calendar,etag:b.etag})
  assert.deepEqual(merged.preferences.scopes.all.pages.board,board.scopes.all.pages.board)
  assert.deepEqual(merged.preferences.scopes.all.pages.calendar,calendar.scopes.all.pages.calendar)
  assert.deepEqual((await first.getViewPreferences()).preferences,merged.preferences)
  const path=folder+'view-preferences.json'
  assert.deepEqual(fixture.files.get(path).document,merged.preferences)
  for(const [name,value] of before)assert.deepEqual(fixture.files.get(name),value,'Filter changes must preserve every organization/protocol document')
  const writes=fixture.requests.filter(request=>request.method==='PUT')
  assert.ok(writes.length>=2)
  assert.ok(writes.every(request=>request.path===path))
  assert.equal(writes[0].headers.get('If-None-Match'),'*')
  assert.ok(writes.some(request=>request.headers.get('If-Match')===saved.etag))
  assert.deepEqual(fixture.unexpected,[])
})

test('real Web filter conflicts and malformed data never replace the shared file with defaults',async t=>{
  const fixture=httpFixture(),api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  const initial=await api.getViewPreferences(),seed=preferencePage(initial.preferences,'all','board',{query:'draft'})
  const baseline=await api.saveViewPreferences({base:initial.preferences,preferences:seed,etag:initial.etag})
  const path=folder+'view-preferences.json',remote=preferencePage(seed,'all','board',{query:'review'})
  fixture.files.set(path,{document:remote,etag:'"remote-change"'})
  await assert.rejects(api.saveViewPreferences({base:baseline.preferences,preferences:preferencePage(seed,'all','board',{query:'publish'}),etag:baseline.etag}),{code:'PREFERENCES_CONFLICT'})
  assert.deepEqual(fixture.files.get(path).document,remote)
  fixture.files.set(path,{document:{format:'unsupported',version:1,scopes:{}},etag:'"malformed"'})
  const before=fixture.requests.filter(request=>request.method==='PUT').length
  await assert.rejects(api.getViewPreferences(),{code:'PREFERENCES_FORMAT'})
  assert.equal(fixture.requests.filter(request=>request.method==='PUT').length,before)
  assert.deepEqual(fixture.files.get(path).document,{format:'unsupported',version:1,scopes:{}})
  assert.equal((await api.refresh()).storage.syncStatus,'synced')
  assert.equal(api.getHostState().phase,'ready')
})

test('real Web session move adopts destination and native revision before the next edit and move',async t=>{
  const fixture=httpFixture({withDeck:true}),api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  await api.getState();const loaded=await api.refresh(),card=loaded.records.find(item=>item.source==='deck')
  assert.ok(card);assert.equal(card.stackId,'3')
  let state=await api.moveCard({id:card.id,stackId:'4'}),current=state.records.find(item=>item.id===card.id)
  assert.equal(current.stackId,'4');assert.equal(current.status,'Doing');assert.equal(current.etag,'"card-11"')
  state=await api.updateDescription({id:card.id,description:'Edited after native move',etag:current.etag})
  assert.equal(state.records.find(item=>item.id===card.id).body,'Edited after native move')
  state=await api.moveCard({id:card.id,stackId:'3'})
  current=state.records.find(item=>item.id===card.id)
  assert.equal(current.stackId,'3');assert.equal(current.status,'Ready');assert.equal(fixture.card.stackId,3)
  assert.equal(fixture.card.description,'Edited after native move')
  const writes=()=>fixture.requests.filter(request=>request.method==='PUT'&&request.path.includes('/cards/7'))
  assert.equal(writes().length,3)
  fixture.changeCard({description:'Someone else edited this'})
  await assert.rejects(api.moveCard({id:card.id,stackId:'4'}),{code:'CONFLICT'})
  assert.equal(writes().length,3);assert.equal(fixture.card.description,'Someone else edited this')
  assert.deepEqual(fixture.unexpected,[])
})

test('real Web Timeline follows changed Deck validators and refreshes only the requested board',async t=>{
  const fixture=httpFixture({withDeck:true,withAttachment:true}),api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  await api.getState();const loaded=await api.refresh(),card=loaded.records.find(item=>item.source==='deck')
  const scope={from:Date.parse('2026-11-20T00:00:00Z'),to:Date.parse('2026-11-27T00:00:00Z'),collectionIds:[card.collectionId]}
  const before=fixture.requests.length
  const first=await api.checkTimeline(scope)
  assert.match(first,/^[a-f0-9]{64}$/)
  assert.equal(await api.checkTimeline(scope),first)
  fixture.changeCard({title:'Edited in the shared board',attachmentCount:1})
  assert.notEqual(await api.checkTimeline(scope),first)
  assert.equal((await api.getState()).records.find(item=>item.id===card.id).title,card.title)
  const latest=await api.refreshTimeline(scope)
  assert.equal(latest.records.find(item=>item.id===card.id).title,'Edited in the shared board')
  assert.equal(latest.records.find(item=>item.source==='notes').title,'Project brief')
  const refreshRequests=fixture.requests.slice(before)
  assert.ok(refreshRequests.some(({path,headers})=>path.endsWith('/boards/2')&&headers.get('If-None-Match')==='"board-10"'))
  assert.ok(refreshRequests.some(({path})=>path.endsWith('/boards/2/stacks')))
  assert.ok(refreshRequests.every(({method,path})=>method==='GET'&&!path.includes('/attachments')&&!path.includes('/remote.php/dav')&&!path.includes('/notes/api/')))
  assert.deepEqual(fixture.unexpected,[])
})

test('real Web detach reuses the verified card revision without leaking native data or rereading the card',async t=>{
  const fixture=httpFixture({withDeck:true,withAttachment:true}),api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  await api.getState();const loaded=await api.refresh(),card=loaded.records.find(item=>item.source==='deck')
  const started=fixture.requests.length
  assert.deepEqual(await api.removeDeckAttachment({id:card.id,attachmentId:'6'}),{attachments:[]})
  const writesAndReads=fixture.requests.slice(started).filter(request=>request.path.includes('/apps/deck/')).map(({method,path})=>[method,path.split('/api/')[1]])
  assert.deepEqual(writesAndReads,[
    ['GET','v1.1/boards/2/stacks/3/cards/7'],
    ['DELETE','v1.1/boards/2/stacks/3/cards/7/attachments/file/6'],
    ['GET','v1.1/boards/2/stacks/3/cards/7'],
  ])
  const updated=(await api.getState()).records.find(item=>item.id===card.id)
  assert.deepEqual(updated.attachmentFileIds,[]);assert.equal(updated.etag,'"card-11"')
  const edited=await api.updateDescription({id:card.id,description:'Changed after detach',etag:updated.etag})
  assert.equal(edited.records.find(item=>item.id===card.id).body,'Changed after detach')
  assert.deepEqual(fixture.unexpected,[])
})

test('installed view reuses immutable redacted rows for a verified one-note edit and drops write access offline',async t=>{
  const fixture=httpFixture({withDeck:true,withNoteTags:true})
  const api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken,reuseDisplayRecords:true})
  t.after(()=>api.dispose())
  await api.getState()
  const first=await api.refresh()
  const note=first.records.find(item=>item.kind==='note'),card=first.records.find(item=>item.kind==='card')
  assert.deepEqual(note.remote,{category:'Projects'})
  assert.equal(card.remote,undefined)
  assert.deepEqual(Object.keys(card.identity).sort(),['key','source'])
  assert.equal(Object.isFrozen(note.remote),true)
  assert.equal(Object.isFrozen(card),true)
  assert.throws(()=>{note.remote.category='Tampered'},TypeError)
  const edited=await api.updateNote({id:note.id,title:'Updated brief',content:'Reviewed',etag:note.etag})
  const fresh=edited.records.find(item=>item.id===note.id)
  assert.equal(fresh.body,'Reviewed')
  assert.notEqual(fresh,note)
  assert.equal(edited.records.find(item=>item.id===card.id),card,'editing an existing Note preserves independent Deck rows')
  const readTags=await api.readNoteTags({id:note.id})
  assert.equal(readTags.tags[0].title,'Review')
  readTags.tags[0].title='Caller edited the reply'
  assert.equal((await api.getState()).records.find(item=>item.id===note.id).tagDetails[0].title,'Review')
  const setTags=await api.setNoteTags({id:note.id,tagIds:['10'],newTags:[]})
  assert.equal(setTags.tags[0].title,'Delivery')
  setTags.availableTags[0].title='Caller edited the other reply'
  const withTags=await api.updateNote({id:note.id,title:'Updated brief',content:'Revised again',etag:fresh.etag})
  const revised=withTags.records.find(item=>item.id===note.id)
  assert.equal(revised.tagDetails[0].title,'Delivery','the file tag held by the native cache remains isolated')
  assert.ok(Object.isFrozen(revised.tagDetails[0]))
  edited.records.length=0
  assert.equal((await api.getState()).records.length,2,'each caller owns its record list')
  await api.setOnline(false)
  const offline=await api.getState()
  assert.ok(offline.records.every(item=>item.readonly))
  assert.notEqual(offline.records.find(item=>item.id===card.id),card)
  assert.deepEqual(offline.nativeWriteSources,[])
})

test('real session clients read folder/native data, save a conditional note and persist custom metadata',async t=>{
  const fixture=httpFixture(),api=createWebController({origin,sessionUrl,fetch:fixture.fetch,requestToken:fixture.requestToken})
  t.after(()=>api.dispose())
  const opening=await api.getState();assert.equal(opening.workspace.name,'Example planning')
  const loaded=await api.refresh()
  assert.equal(api.getHostState().phase,'ready')
  assert.deepEqual(loaded.statuses.map(value=>[value.source,value.state]).sort(),['calendar','collectives','deck','notes','tasks'].map(source=>[source,'connected']))
  assert.equal(loaded.records.length,1)
  const note=loaded.records[0]
  assert.equal(note.title,'Project brief');assert.equal(note.body,'Initial notes');assert.equal(note.readonly,false);assert.deepEqual(note.remote,{category:'Projects'})
  assert.ok(loaded.nativeOperations.includes('updateNote'));assert.ok(loaded.nativeWriteSources.includes('notes'))
  fixture.rotateToken()
  const saved=await api.updateNote({id:note.id,title:'Updated brief',content:'- [ ] Review proposal',etag:note.etag})
  assert.equal(fixture.note.content,'- [ ] Review proposal')
  assert.equal(saved.records[0].body,'- [ ] Review proposal')
  assert.equal(saved.records[0].id,note.id)
  const nativePut=fixture.requests.find(request=>request.path===notePath&&request.method==='PUT')
  assert.equal(nativePut.headers.get('If-Match'),'"note-1"')
  assert.deepEqual(JSON.parse(nativePut.body),{title:'Updated brief',content:'- [ ] Review proposal'})
  const beforeInvalid=fixture.requests.filter(request=>request.method==='PUT').length
  await assert.rejects(api.updateNote({id:note.id,title:'',content:'invalid'}),{code:'VALIDATION'})
  assert.equal(fixture.requests.filter(request=>request.method==='PUT').length,beforeInvalid)
  fixture.changeNote('Edited elsewhere')
  await assert.rejects(api.updateNote({id:note.id,title:'Updated brief',content:'Concurrent local edit'}),{code:'CONFLICT'})
  assert.equal(fixture.note.content,'Edited elsewhere')
  const current=await api.getState(),next=structuredClone(current.workspace);next.name='Renamed planning'
  const meta=await api.saveWorkspace(next,current.revision)
  assert.equal(meta.storage.syncStatus,'synced')
  assert.equal(fixture.files.get(`${folder}${generation}/core.json`).document.value.name,'Renamed planning')
  const metadataPut=fixture.requests.findLast(request=>request.path.endsWith('/core.json')&&request.method==='PUT')
  assert.match(metadataPut.headers.get('If-Match'),/^"file-\d+"$/)
  const identities=fixture.files.get(`${folder}${generation}/identities.json`).document.value.identities
  assert.deepEqual(identities, [], 'Reading and editing a native note and renaming the workspace require no planner identity registration')
  assert.equal((await api.syncWorkspace()).workspace.name,'Renamed planning')
  await api.refresh()
  assert.ok(!fixture.requests.some(request=>request.path.includes('/apps/theming/')||request.path.endsWith('/settings/user/theming')))
  assert.deepEqual(fixture.unexpected,[])
})
