const { contextBridge, ipcRenderer } = require('electron')

// No Node primitives, generic IPC, filesystem paths, or credentials are exposed.
const methods = ['getState', 'retryConnection', 'refresh', 'saveWorkspace', 'beginLogin', 'pollLogin', 'cancelLogin', 'connect', 'disconnect', 'createNote', 'updateNote', 'updateDescription', 'updateRecordDates', 'updateRecordAppearance', 'updateTaskStatus', 'createTask', 'createCard', 'setTaskCompleted', 'setTaskDue', 'createEvent', 'createLinkedEvent', 'updateEvent', 'setCardCompleted', 'moveCard', 'setDeckDependency', 'readPage', 'readPageAsset', 'syncWorkspace', 'exportWorkspace', 'openExternal']
methods.push('readNote', 'readNoteTags', 'setNoteTags', 'createDeckLabel', 'listFiles', 'readDeckAttachments', 'attachDeckFile', 'removeDeckAttachment', 'uploadDeckAttachment', 'readRelatedResources', 'migrateDeckNoteLinks')
methods.push('deleteEvent', 'deleteTask')
methods.push('respondToEvent')
methods.push('getViewPreferences', 'saveViewPreferences')
methods.push('setCalendarHistoryDays')
methods.push('retryNativeEdit', 'discardNativeEdit')
const api = Object.fromEntries(methods.map(method => [method, (...args) => ipcRenderer.invoke(`nextspace:${method}`, ...args)]))
api.subscribe = listener => {
  const receive = (_event, state) => listener(state)
  ipcRenderer.on('nextspace:stateChanged', receive)
  return () => ipcRenderer.removeListener('nextspace:stateChanged', receive)
}
contextBridge.exposeInMainWorld('workspaceApi', Object.freeze(api))
