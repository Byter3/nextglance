const { contextBridge,ipcRenderer } = require('electron')

async function invoke(channel,...args) {
  const result=await ipcRenderer.invoke(channel,...args).catch(()=>{throw Error('The window lost its connection. Reopen it and check the item before retrying.')})
  if(typeof result?.nextglanceActionFailure==='string')throw Error(result.nextglanceActionFailure)
  return result
}

// Each request is bound by the main process to the owning window and account.
contextBridge.exposeInMainWorld('floatingView',Object.freeze({
  onCaptureNotice:listener=>{
    const notice=(_event,message)=>listener(message)
    ipcRenderer.on('nextspace:captureNotice',notice)
    return ()=>ipcRenderer.removeListener('nextspace:captureNotice',notice)
  },
  openCapture:(kind,generation)=>invoke('nextspace:float:openCapture',{kind,generation}),
  external:(url,generation)=>invoke('nextspace:float:external',{url,generation}),
  read:()=>invoke('nextspace:float:read'),
  setPinned:value=>invoke('nextspace:float:pin',value),
  onCloseRequested:listener=>{
    const request=()=>listener()
    ipcRenderer.on('nextspace:floatCloseRequested',request)
    return ()=>ipcRenderer.removeListener('nextspace:floatCloseRequested',request)
  },
  close:()=>invoke('nextspace:float:close'),
  openInPlanner:id=>invoke('nextspace:float:navigate',id),
  openSticky:id=>invoke('nextspace:float:sticky',id),
  previewNotes:(ids,generation)=>invoke('nextspace:float:previews',{ids,generation}),
  subscribeFreshness:listener=>{
    const update=(_event,stamps)=>listener(stamps)
    ipcRenderer.on('nextspace:floatFreshness',update)
    return ()=>ipcRenderer.removeListener('nextspace:floatFreshness',update)
  },
  openDate:date=>invoke('nextspace:float:date',date),
  configure:()=>invoke('nextspace:float:configure'),
  setNoteFolder:(folder,generation)=>invoke('nextspace:float:setNoteFolder',{folder,generation}),
  setListGroupCollapsed:(heading,collapsed,generation)=>invoke('nextspace:float:foldGroup',{heading,collapsed,generation}),
  subscribe:listener=>{
    const update=(_event,data)=>listener(data)
    ipcRenderer.on('nextspace:floatUpdated',update)
    return ()=>ipcRenderer.removeListener('nextspace:floatUpdated',update)
  },
}))
