import {validNoteFolder} from './notes-view.mjs'
import {DECK_COMPLETED,statusSourceKey} from './status-mapping.mjs'

export function noteFolderPath(parent,name){
  if(typeof name!=='string'||typeof parent!=='string')return null
  const parts=[...(parent?parent.split('/'):[]),name.trim()]
  if(parts.some(part=>!part.trim()||part==='.'||part==='..'||/[\\/\u0000-\u001f\u007f]/.test(part)))return null
  const path=parts.join('/')
  return validNoteFolder(path)?path:null
}

export function doneStack(board,mapping){
  const column=id=>mapping?.assignments?.[statusSourceKey('deck',board?.id,id)]
  const done=column(DECK_COMPLETED)
  const choices=done?board?.stacks?.filter(s=>column(s.id)===done):[]
  return choices?.length===1?choices[0].id:null
}

export function creationTags(tags,marked){
  const rest=(tags||[]).filter(tag=>tag!=='High Priority')
  return marked?[...rest,'High Priority']:rest
}
