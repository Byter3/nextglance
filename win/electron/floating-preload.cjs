const { contextBridge,ipcRenderer } = require('electron')

// Each request is bound by the main process to the owning window and account.
contextBridge.exposeInMainWorld('floatingView',Object.freeze({
  onCaptureNotice:listener=>{
    const notice=(_event,message)=>listener(message)
    ipcRenderer.on('nextspace:captureNotice',notice)
    return ()=>ipcRenderer.removeListener('nextspace:captureNotice',notice)
  },
  openCapture:(kind,generation)=>ipcRenderer.invoke('nextspace:float:openCapture',{kind,generation}),
  external:(url,generation)=>ipcRenderer.invoke('nextspace:float:external',{url,generation}),
  read:()=>ipcRenderer.invoke('nextspace:float:read'),
  setPinned:value=>ipcRenderer.invoke('nextspace:float:pin',value),
  onCloseRequested:listener=>{
    const request=()=>listener()
    ipcRenderer.on('nextspace:floatCloseRequested',request)
    return ()=>ipcRenderer.removeListener('nextspace:floatCloseRequested',request)
  },
  close:()=>ipcRenderer.invoke('nextspace:float:close'),
  openInPlanner:id=>ipcRenderer.invoke('nextspace:float:navigate',id),
  openSticky:id=>ipcRenderer.invoke('nextspace:float:sticky',id),
  previewNotes:(ids,generation)=>ipcRenderer.invoke('nextspace:float:previews',{ids,generation}),
  subscribeFreshness:listener=>{
    const update=(_event,stamps)=>listener(stamps)
    ipcRenderer.on('nextspace:floatFreshness',update)
    return ()=>ipcRenderer.removeListener('nextspace:floatFreshness',update)
  },
  openDate:date=>ipcRenderer.invoke('nextspace:float:date',date),
  configure:()=>ipcRenderer.invoke('nextspace:float:configure'),
  setNoteFolder:(folder,generation)=>ipcRenderer.invoke('nextspace:float:setNoteFolder',{folder,generation}),
  setListGroupCollapsed:(heading,collapsed,generation)=>ipcRenderer.invoke('nextspace:float:foldGroup',{heading,collapsed,generation}),
  subscribe:listener=>{
    const update=(_event,data)=>listener(data)
    ipcRenderer.on('nextspace:floatUpdated',update)
    return ()=>ipcRenderer.removeListener('nextspace:floatUpdated',update)
  },
}))
