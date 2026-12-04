import test from 'node:test';
import assert from 'node:assert/strict';
import {NextcloudClient} from '@nextspace/nextcloud-node/nextcloud.mjs';

const server = 'https://cloud.example.test/nextcloud';
const reply = (body, status = 200, headers = {}) => new Response(status === 204 ? null : typeof body === 'string' ? body : JSON.stringify(body), {status, headers});
const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const tagXml = ({id, title, assignable = true}) => `<d:response><d:href>/nextcloud/remote.php/dav/systemtags/${id}</d:href><d:propstat><d:prop><oc:id>${id}</oc:id><oc:display-name>${xml(title)}</oc:display-name><oc:user-visible>true</oc:user-visible><oc:can-assign>${assignable}</oc:can-assign></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
const tagsReply = tags => reply(`<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">${tags.map(tagXml).join('')}</d:multistatus>`, 207);
const note = {id: 'note', source: 'notes', remote: {nativeId: 137}};
const board = {id: 'board', source: 'deck', color: '#12abef', remote: {nativeId: 2}};
function fixture(handler,options = {}) {
  const calls = [];
  const client = new NextcloudClient({serverUrl: server, username: 'alex', appPassword: 'fixture'}, {...options,fetch: async(url, options) => {calls.push({url, ...options}); return handler(new URL(url), options);}});
  return {client, calls};
}

test('Opening a note fetches only its assigned tags, never the global catalog', async() => {
  const {client, calls} = fixture((url, options) => {
    assert.equal(url.pathname, '/nextcloud/remote.php/dav/systemtags-relations/files/137');
    assert.equal(options.method, 'PROPFIND');
    return tagsReply([{id: '4', title: 'Visible here'}]);
  });
  const result = await client.readNoteTags(note);
  assert.equal(calls.length, 1);
  assert.deepEqual(result.availableTags, result.tags);
  assert.deepEqual(result.tags.map(tag => tag.title), ['Visible here']);
});

test('capture tag retries add only missing memberships and keep concurrent tags', async()=>{
  const chosen={id:'8',title:'Review'},peer={id:'11',title:'Collaborator'};
  let assignments=0;
  const {client,calls}=fixture((url,options)=>{
    if(url.pathname.endsWith('/files/137'))return tagsReply(assignments?[peer,chosen]:[peer]);
    if(url.pathname.endsWith('/systemtags/8'))return tagsReply([chosen]);
    assert.equal(options.method,'PUT');assignments++;return reply('',204);
  });
  for(let i=0;i<2;i++)assert.deepEqual((await client.addNoteTags({tagIds:['8']},note)).tags.map(tag=>tag.id),['11','8']);
  assert.equal(assignments,1);
  assert.ok(calls.every(call=>call.method!=='DELETE'));
});

test('filtering by a file tag sends a single native REPORT and intersects accessible note identities',async()=>{
  const {client,calls}=fixture((url,options)=>{
    assert.equal(options.method,'REPORT');
    assert.equal(url.pathname,'/nextcloud/remote.php/dav/files/alex/');
    assert.match(options.body,/<oc:systemtag>12<\/oc:systemtag>/);
    const body=[137,138,139].map(id=>`<d:response><d:propstat><d:prop><oc:fileid>${id}</oc:fileid></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`).join('');
    return reply(`<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">${body}</d:multistatus>`,207);
  });
  assert.deepEqual([...await client.noteTagMemberFileIds('12',[note])],['137']);
  assert.equal(calls.length,1);
});

test('tag filtering includes matches after the first page of unrelated tagged files',async()=>{
  const {client,calls}=fixture((url,options)=>{
    assert.equal(options.method,'REPORT');
    const offset=Number(options.body.match(/<nc:firstresult>(\d+)<\/nc:firstresult>/)[1]);
    const ids=offset===0?Array.from({length:500},(_,i)=>200+i):[137];
    const body=ids.map(id=>`<d:response><d:propstat><d:prop><oc:fileid>${id}</oc:fileid></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`).join('');
    return reply(`<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">${body}</d:multistatus>`,207);
  });
  assert.deepEqual([...await client.noteTagMemberFileIds('12',[note])],['137']);
  assert.equal(calls.length,2);
});

test('a Files connection without bulk reports reserves per-note checks for explicit filters',async()=>{
  const {client,calls}=fixture((url,options)=>{
    assert.equal(options.method,'PROPFIND');
    assert.ok(url.pathname.endsWith('/systemtags-relations/files/137'));
    return tagsReply([{id:'12',title:'Review'}]);
  },{fileLookupMode:'notes-propfind'});
  await assert.rejects(client.noteTagMemberFileIds('12',[note],{bulkOnly:true}),{code:'UNAVAILABLE'});
  assert.equal(calls.length,0);
  assert.deepEqual([...await client.noteTagMemberFileIds('12',[note])],['137']);
  assert.equal(calls.length,1);
});

test('capture retains an outstanding tag assignment if readback does not confirm the write',async()=>{
  const {client}=fixture((url,options)=>{
    if(url.pathname.endsWith('/files/137'))return tagsReply([]);
    if(url.pathname.endsWith('/systemtags/8'))return tagsReply([{id:'8',title:'Review'}]);
    assert.equal(options.method,'PUT');return reply('',204);
  });
  await assert.rejects(client.addNoteTags({tagIds:['8']},note),{code:'CONFLICT'});
});

test('native create validates the tag selection and relative folder before sending a POST, preserves uncertain outcomes',async()=>{
  const {client,calls}=fixture(()=>{throw new Error('response lost')});
  await assert.rejects(client.createNote({title:'Quick',newTags:['a'.repeat(65)]}),{code:'VALIDATION'});
  await assert.rejects(client.createNote({title:'Quick',category:'../unexpected'}),{code:'VALIDATION'});
  assert.equal(calls.length,0);
  await assert.rejects(client.createNote({title:'Quick',category:'Production/Reviews',newTags:['Review']}),{code:'UNCERTAIN_CREATE'});
  assert.equal(calls.length,1);
  assert.deepEqual(JSON.parse(calls[0].body),{title:'Quick',content:'',category:'Production/Reviews'});
});

test('Creating a note tag follows native Content-Location and assigns that ID without reading the catalog', async() => {
  let assigned = false;
  const created = {id: '21', title: 'Project brief'};
  const {client, calls} = fixture((url, options) => {
    if (url.pathname.endsWith('/systemtags-relations/files/137')) return tagsReply(assigned ? [created] : []);
    if (options.method === 'POST') {
      assert.equal(url.pathname, '/nextcloud/remote.php/dav/systemtags/');
      assert.deepEqual(JSON.parse(options.body), {name: 'Project brief', userVisible: true, userAssignable: true});
      return reply('', 201, {'Content-Location': '/nextcloud/remote.php/dav/systemtags/21'});
    }
    if (options.method === 'PROPFIND') {
      assert.equal(url.pathname, '/nextcloud/remote.php/dav/systemtags/21');
      assert.equal(options.headers.Depth, '0');
      return tagsReply([created]);
    }
    assert.equal(url.pathname, '/nextcloud/remote.php/dav/systemtags-relations/files/137/21');
    assert.equal(options.method, 'PUT'); assigned = true; return reply('', 204);
  });
  assert.equal((await client.setNoteTags({tagIds: [], newTags: [' Project brief ']}, note)).tags[0].id, '21');
  assert.ok(!calls.some(call => call.method === 'PROPFIND' && call.url.endsWith('/systemtags/')));
});

test('Names already present on Nextcloud reuse native tags with only one fallback lookup per save', async() => {
  const assigned = new Set();
  const existing = [{id: '21', title: 'Client'}, {id: '22', title: 'Freelance'}, {id: '23', title: 'Unrelated instance tag'}];
  const {client, calls} = fixture((url, options) => {
    if (url.pathname.endsWith('/systemtags-relations/files/137')) return tagsReply(existing.filter(tag => assigned.has(tag.id)));
    if (options.method === 'POST') return reply('', 409);
    if (options.method === 'PROPFIND') return tagsReply(existing);
    assert.equal(options.method, 'PUT'); assigned.add(url.pathname.split('/').at(-1)); return reply('', 204);
  });
  const saved = await client.setNoteTags({tagIds: [], newTags: ['client', 'Freelance']}, note);
  assert.deepEqual(saved.tags.map(tag => tag.id), ['21', '22']);
  assert.deepEqual(saved.availableTags.map(tag => tag.id), ['21', '22'], 'The unrelated catalog stays out of the picker response');
  assert.equal(calls.filter(call => call.method === 'PROPFIND' && call.url.endsWith('/systemtags/')).length, 1);
});

test('An account forbidden to create tags can still assign an existing allowed native tag by name', async() => {
  let assigned = false;
  const existing = {id: '31', title: 'Personal'};
  const {client} = fixture((url, options) => {
    if (url.pathname.endsWith('/systemtags-relations/files/137')) return tagsReply(assigned ? [existing] : []);
    if (options.method === 'POST') return reply('', 403);
    if (options.method === 'PROPFIND') return tagsReply([existing]);
    assigned = true; return reply('', 204);
  });
  assert.equal((await client.setNoteTags({tagIds: [], newTags: ['Personal']}, note)).tags[0].id, '31');
});

test('Note tags cached from other loaded notes are resolved by ID without a catalog or duplicate creation', async() => {
  let assigned = false;
  const known = {id: '41', title: 'Team', assignable: true};
  const {client, calls} = fixture((url, options) => {
    if (url.pathname.endsWith('/systemtags-relations/files/137')) return tagsReply(assigned ? [known] : []);
    if (options.method === 'PROPFIND') {assert.ok(url.pathname.endsWith('/systemtags/41')); return tagsReply([known]);}
    assert.equal(options.method, 'PUT'); assigned = true; return reply('', 204);
  });
  client.primeFileMetadata([{id:client.id('notes',138),source:'notes',remote:{nativeId:138},fileTags:[known]}]);
  assert.equal((await client.setNoteTags({tagIds: [], newTags: ['Team']}, note)).tags[0].id, '41');
  assert.ok(!calls.some(call => call.method === 'POST'));
});

test('Untrusted tag creation locations never receive credentials and overlong native names fail before writes', async() => {
  const {client, calls} = fixture((url, options) => {
    assert.equal(url.origin, 'https://cloud.example.test');
    if (options.method === 'POST') return reply('', 201, {'Content-Location': 'https://attacker.test/systemtags/8'});
    return tagsReply([]);
  });
  await assert.rejects(client.setNoteTags({tagIds: [], newTags: ['x'.repeat(65)]}, note), /64 bytes/);
  await assert.rejects(client.setNoteTags({tagIds: [], newTags: ['ő'.repeat(33)]}, note), /64 bytes/);
  assert.equal(calls.length, 0);
  await assert.rejects(client.setNoteTags({tagIds: [], newTags: ['Allowed']}, note), {code: 'PERMISSION'});
  assert.ok(calls.every(call => call.url.startsWith(`${server}/`)));
});

test('Creating a Deck tag writes a native colored board label and returns its stable ID', async() => {
  const {client, calls} = fixture((url, options) => {
    if (options.method !== 'POST') return reply({id: 2, labels: [], permissions: {PERMISSION_EDIT: true}});
    assert.equal(url.pathname, '/nextcloud/index.php/apps/deck/api/v1.0/boards/2/labels');
    assert.deepEqual(JSON.parse(options.body), {title: 'New project', color: 'ff9988'});
    return reply({id: 17, boardId: 2, title: 'New project', color: 'ff9988'});
  });
  assert.deepEqual(await client.createDeckLabel({title: ' New project ', color: '#ff9988'}, board), {id: '17', title: 'New project', color: '#ff9988'});
  assert.equal(calls.length, 2);
});

test('Deck tag creation reuses fresh board labels and enforces native board permissions', async() => {
  const existing = fixture(() => reply({id: 2, permissions:{PERMISSION_EDIT:true}, labels: [{id: 7, title: 'Client', color: 'aabbcc'}]}));
  assert.equal((await existing.client.createDeckLabel({title: 'client'}, board)).id, '7');
  assert.ok(!existing.calls.some(call => call.method === 'POST'));
  const denied = fixture(() => reply({id: 2, labels: [], permissions: {PERMISSION_EDIT: false}}));
  await assert.rejects(denied.client.createDeckLabel({title: 'No permission'}, board), {code: 'PERMISSION'});
  assert.ok(!denied.calls.some(call => call.method === 'POST'));
  await assert.rejects(denied.client.createDeckLabel({title: 'Bad color', color: 'red'}, board), {code: 'VALIDATION'});
  await assert.rejects(denied.client.createDeckLabel({title: 'x'.repeat(101)}, board), {code: 'VALIDATION'});
});
