const {contextBridge,ipcRenderer}=require('electron')

contextBridge.exposeInMainWorld('itemWindow',Object.freeze({
  onCaptureNotice:listener=>{
    const notice=(_event,message)=>listener(message)
    ipcRenderer.on('nextspace:captureNotice',notice)
    return ()=>ipcRenderer.removeListener('nextspace:captureNotice',notice)
  },
  openCapture:(kind,generation)=>ipcRenderer.invoke('nextspace:item:openCapture',{kind,generation}),
  external:(url,generation)=>ipcRenderer.invoke('nextspace:item:external',{url,generation}),
  saveDescription:input=>ipcRenderer.invoke('nextspace:item:saveDescription',input),
  read:()=>ipcRenderer.invoke('nextspace:item:read'),
  setPinned:value=>ipcRenderer.invoke('nextspace:item:pin',value),
  close:()=>ipcRenderer.invoke('nextspace:item:close'),
  onCloseRequested:listener=>{
    const request=()=>listener()
    ipcRenderer.on('nextspace:itemCloseRequested',request)
    return ()=>ipcRenderer.removeListener('nextspace:itemCloseRequested',request)
  },
  openInPlanner:id=>ipcRenderer.invoke('nextspace:item:navigate',id),
  readNote:id=>ipcRenderer.invoke('nextspace:item:readNote',{id}),
  readNoteTags:id=>ipcRenderer.invoke('nextspace:item:readNoteTags',{id}),
  saveNote:input=>ipcRenderer.invoke('nextspace:item:saveNote',input),
  completeTask:input=>ipcRenderer.invoke('nextspace:item:completeTask',input),
  saveChecklist:input=>ipcRenderer.invoke('nextspace:item:saveChecklist',input),
  subscribe:listener=>{
    const update=(_event,data)=>listener(data)
    ipcRenderer.on('nextspace:itemUpdated',update)
    return ()=>ipcRenderer.removeListener('nextspace:itemUpdated',update)
  },
}))
