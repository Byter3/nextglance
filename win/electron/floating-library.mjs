import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {normalizeFloatingWindowDraft} from '@nextspace/core/floating-windows.mjs'

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const rectangle = value => value && ['x','y','width','height'].every(key => Number.isSafeInteger(value[key])) && value.width > 0 && value.height > 0
const headingId = value => typeof value === 'string' && value.startsWith('heading:') && value.length <= 2048 && !value.includes('\0')

/** Reposition a window when a display disappears or changes scale. */
export function visibleBounds(saved, areas) {
  const fallback = areas[0]
  if (!rectangle(fallback)) return {width:520, height:420}
  const area = rectangle(saved) && areas.find(box => saved.x + saved.width / 2 >= box.x && saved.x + saved.width / 2 < box.x + box.width &&
    saved.y + saved.height / 2 >= box.y && saved.y + saved.height / 2 < box.y + box.height) || fallback
  const width = Math.min(area.width, Math.max(300, saved?.width || 520))
  const height = Math.min(area.height, Math.max(180, saved?.height || 420))
  const x = rectangle(saved) ? saved.x : area.x + Math.round((area.width-width)/2)
  const y = rectangle(saved) ? saved.y : area.y + Math.round((area.height-height)/2)
  return {x:Math.min(Math.max(x,area.x),area.x+area.width-width), y:Math.min(Math.max(y,area.y),area.y+area.height-height), width, height}
}

class WindowLibrary {
  constructor(directory, {writeJson, newId}, filename) {
    this.file = join(directory,filename)
    this.writeJson = writeJson
    this.newId = newId
    this.windows = []
    this.ready = this.load()
    this.tail = this.ready.catch(() => {})
  }
  async load() {
    let raw
    try { raw = await readFile(this.file,'utf8') }
    catch (error) { if (error.code === 'ENOENT') return; throw new Error('Saved floating windows could not be read.') }
    try {
      const saved = JSON.parse(raw), seen = new Set()
      if (saved.version !== 1 || !Array.isArray(saved.windows)) throw Error()
      this.windows = saved.windows.map(row => {
        const draft = this.decode(row)
        if (!draft || seen.has(row.id) || typeof row.pinned !== 'boolean' || row.bounds && !rectangle(row.bounds)) throw Error()
        seen.add(row.id)
        return {...draft,id:row.id,pinned:row.pinned,...(row.bounds ? {bounds:row.bounds} : {})}
      })
    } catch { throw new Error('The saved floating window settings could not be read. The settings file is preserved.') }
  }
  change(transform) {
    const run = this.tail.then(async () => {
      await this.ready
      const next = transform(this.windows)
      if (next === this.windows) return
      await this.writeJson(this.file, {version:1,windows:next}, {backup:false})
      this.windows = next
    })
    this.tail = run.catch(() => {})
    return run
  }
  update(id,patch) {
    return this.change(rows => {
      const current = rows.find(row=>row.id === id)
      if (!current || Object.entries(patch).every(([key,value])=>JSON.stringify(current[key])===JSON.stringify(value))) return rows
      return rows.map(row => row.id === id ? {...row,...patch} : row)
    })
  }
  remove(id) { return this.change(rows => rows.some(row=>row.id===id) ? rows.filter(row => row.id !== id) : rows) }
}

export class FloatingLibrary extends WindowLibrary {
  constructor(directory, ports) { super(directory,ports,'floating-windows.json') }
  decode(row) {
    const draft = normalizeFloatingWindowDraft(row), generation = row.generation ?? 1
    if (!draft || !uuid.test(row.id) || typeof row.open !== 'boolean' || !Number.isInteger(generation) || generation < 1 || generation > 2147483647) return null
    if (row.collapsedListGroups !== undefined && (!Array.isArray(row.collapsedListGroups) || !row.collapsedListGroups.every(headingId))) return null
    return {...draft,generation,open:row.open,...(row.collapsedListGroups?.length ? {collapsedListGroups:[...new Set(row.collapsedListGroups)]} : {})}
  }
  async create(input) {
    const draft = normalizeFloatingWindowDraft(input)
    if (!draft) throw new Error('Choose a window name, Space and page.')
    const row = {...draft,id:this.newId(),generation:1,open:true,pinned:true}
    await this.change(rows => [...rows,row])
    return row.id
  }
  configure(id,input) {
    const draft = normalizeFloatingWindowDraft(input)
    if (!draft) throw Error('Choose a valid floating window configuration.')
    return this.change(rows => {
      const current = rows.find(row=>row.id === id)
      if (!current) throw Error('This saved floating window is unavailable.')
      if (current.generation >= 2147483647) throw Error('Create a new floating window to replace this configuration.')
      const {id:identifier,open,pinned,bounds,generation}=current
      const keepFolds = draft.page==='list' && current.page===draft.page && current.scopeId===draft.scopeId &&
        (current.options?.groupBy??'date')===(draft.options?.groupBy??'date') && current.collapsedListGroups?.length
      return rows.map(row=>row===current ? {...draft,id:identifier,open,pinned,bounds,generation:generation+1,
        ...(keepFolds ? {collapsedListGroups:current.collapsedListGroups} : {})} : row)
    })
  }
  setNoteFolder(id,generation,folder) {
    return this.change(rows=>{
      const current=rows.find(row=>row.id===id)
      if(current?.page!=='notes'||current.options?.noteId||current.generation!==generation || generation>=2147483647)throw Error('This Notes window changed. Choose the folder again.')
      if(current.options?.noteFolder===folder)return rows
      const options={...current.options}
      if(folder===undefined)delete options.noteFolder
      else options.noteFolder=folder
      const updated=normalizeFloatingWindowDraft({...current,options})
      if(!updated)throw Error('Choose a valid Notes folder.')
      return rows.map(row=>row===current?{...row,...updated,generation:generation+1}:row)
    })
  }
  setListGroupCollapsed(id,generation,heading,collapsed) {
    return this.change(rows=>{
      const current=rows.find(row=>row.id===id)
      if (current?.page!=='list' || current.generation!==generation || !headingId(heading) || typeof collapsed!=='boolean') throw Error('This List changed. Choose the group again.')
      const folded=new Set(current.collapsedListGroups)
      if (folded.has(heading)===collapsed) return rows
      if (collapsed) folded.add(heading)
      else folded.delete(heading)
      return rows.map(row=>row===current ? {...current,collapsedListGroups:[...folded]} : row)
    })
  }
}

/** Save geometry and the launch scope with the record identity in this account-local session. */
export class ItemWindowSession extends WindowLibrary {
  constructor(directory,ports) { super(directory,ports,'open-item-windows.json') }
  decode(row) {
    const valid=id=>typeof id==='string' && id.trim() && id.length<=8192 && !/[\u0000-\u001f]/.test(id)
    if (!valid(row?.id) || row.recordId!==undefined && !valid(row.recordId) || row.scopeId!==undefined && !valid(row.scopeId)) return null
    return {...(row.recordId?{recordId:row.recordId}:{}),...(row.scopeId?{scopeId:row.scopeId}:{}),...(row.showPriorityQuadrant===true?{showPriorityQuadrant:true}:{})}
  }
  add(id,scopeId) {
    if (!this.decode({id,scopeId})) throw Error('This item is unavailable.')
    return this.change(rows=>rows.some(row=>row.id===id) ? rows : [...rows,{id,pinned:true,...(scopeId?{scopeId}:{})}])
  }
}
