const { contextBridge, ipcRenderer } = require('electron')

async function invoke(channel,...args) {
  const result=await ipcRenderer.invoke(channel,...args).catch(()=>{throw Error('The window lost its connection. Reopen it and check the item before retrying.')})
  if(typeof result?.nextglanceActionFailure==='string'){
    // Error properties are dropped by contextBridge. App.vue consumes this
    // explicit shape for the review prompt on any conflicting edit.
    if(result.conflict===true)throw {code:'CONFLICT',message:result.nextglanceActionFailure}
    throw Error(result.nextglanceActionFailure)
  }
  return result
}

// No Node primitives, generic IPC, filesystem paths, or credentials are exposed.
const methods = ['getState', 'retryConnection', 'refresh', 'saveWorkspace', 'beginLogin', 'pollLogin', 'cancelLogin', 'connect', 'disconnect', 'createNote', 'updateNote', 'updateDescription', 'updateRecordDates', 'updateRecordAppearance', 'updateTaskStatus', 'createTask', 'createCard', 'setTaskCompleted', 'setTaskDue', 'createEvent', 'createLinkedEvent', 'updateEvent', 'setCardCompleted', 'moveCard', 'setDeckDependency', 'readPage', 'readPageAsset', 'syncWorkspace', 'exportWorkspace', 'openExternal']
methods.push('readNote', 'readNoteTags', 'setNoteTags', 'createDeckLabel', 'listFiles', 'readDeckAttachments', 'readDeckComments', 'createDeckComment', 'readDeckCommentAvatar', 'attachDeckFile', 'removeDeckAttachment', 'uploadDeckAttachment', 'readRelatedResources', 'migrateDeckNoteLinks')
methods.push('deleteEvent', 'deleteTask','deleteNote','archiveCard','createNoteFolder','listNoteFolders')
methods.push('addNoteTags','listNoteTags','readNoteTagMembers')
methods.push('respondToEvent')
methods.push('getViewPreferences', 'saveViewPreferences')
methods.push('setCalendarHistoryDays')
methods.push('setPriorityUrgencyHours')
methods.push('checkTimeline', 'refreshTimeline', 'readCalendarWindow')
methods.push('retryNativeEdit', 'discardNativeEdit')
methods.push('refreshRecordForEdit')
if (process.platform === 'win32') methods.push('listFloatingWindows','listFloatingWindowOptions','createFloatingWindow','updateFloatingWindow','openFloatingWindow','removeFloatingWindow','takeFloatingAction','openItemWindow','takeItemWindowNavigation')
const api = Object.fromEntries(methods.map(method => [method, (...args) => invoke(`nextspace:${method}`, ...args)]))
api.readDeckComments = async input => {
  const result = await invoke('nextspace:readDeckComments', input)
  if (result?.discussionReadError) throw result.discussionReadError
  return result
}
api.subscribe = listener => {
  const receive = (_event, state) => listener(state)
  ipcRenderer.on('nextspace:stateChanged', receive)
  return () => ipcRenderer.removeListener('nextspace:stateChanged', receive)
}
api.subscribeNativeQueue = listener => {
  const receive = (_event, update) => listener(update)
  ipcRenderer.on('nextspace:nativeQueueChanged', receive)
  return () => ipcRenderer.removeListener('nextspace:nativeQueueChanged', receive)
}
if (process.platform === 'win32') {
  ipcRenderer.on('nextspace:floatingNavigation', () => window.dispatchEvent(new Event('nextspace:widget')))
  ipcRenderer.on('nextspace:itemWindowNavigation', () => window.dispatchEvent(new Event('nextspace:itemWindowNavigation')))
  ipcRenderer.on('nextspace:floatingSettings', (_event,id) => window.dispatchEvent(new CustomEvent('nextspace:floatingSettings',{detail:id})))
}
contextBridge.exposeInMainWorld('workspaceApi', Object.freeze(api))
