const {contextBridge,ipcRenderer}=require('electron')

async function invoke(channel,...args) {
  const result=await ipcRenderer.invoke(channel,...args).catch(()=>{throw Error('The window lost its connection. Reopen it and check the item before retrying.')})
  if(typeof result?.nextglanceActionFailure==='string')throw Error(result.nextglanceActionFailure)
  return result
}

contextBridge.exposeInMainWorld('itemWindow',Object.freeze({
  onCaptureNotice:listener=>{
    const notice=(_event,message)=>listener(message)
    ipcRenderer.on('nextspace:captureNotice',notice)
    return ()=>ipcRenderer.removeListener('nextspace:captureNotice',notice)
  },
  openCapture:(kind,generation)=>invoke('nextspace:item:openCapture',{kind,generation}),
  external:(url,generation)=>invoke('nextspace:item:external',{url,generation}),
  saveDescription:input=>invoke('nextspace:item:saveDescription',input),
  read:()=>invoke('nextspace:item:read'),
  setPinned:value=>invoke('nextspace:item:pin',value),
  setShowPriorityQuadrant:value=>invoke('nextspace:item:setShowPriorityQuadrant',value),
  close:()=>invoke('nextspace:item:close'),
  onCloseRequested:listener=>{
    const request=()=>listener()
    ipcRenderer.on('nextspace:itemCloseRequested',request)
    return ()=>ipcRenderer.removeListener('nextspace:itemCloseRequested',request)
  },
  openInPlanner:id=>invoke('nextspace:item:navigate',id),
  readNote:id=>invoke('nextspace:item:readNote',{id}),
  readNoteTags:id=>invoke('nextspace:item:readNoteTags',{id}),
  saveNote:input=>invoke('nextspace:item:saveNote',input),
  completeTask:input=>invoke('nextspace:item:completeTask',input),
  saveChecklist:input=>invoke('nextspace:item:saveChecklist',input),
  subscribe:listener=>{
    const update=(_event,data)=>listener(data)
    ipcRenderer.on('nextspace:itemUpdated',update)
    return ()=>ipcRenderer.removeListener('nextspace:itemUpdated',update)
  },
}))
