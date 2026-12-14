// Electron includes the IPC channel and method name on thrown handler errors.
// Return bounded user feedback instead. The sandboxed preload rejects it as
// an Error, so all UI callers keep their normal draft and retry paths.
function actionMessage(error) {
  if(['EACCES','EPERM','ENOSPC','ENOENT','EROFS','EIO'].includes(error?.code))
    return 'The local workspace could not be saved or read. Check available disk space and folder permissions. Existing data was preserved.'
  const message=typeof error?.message==='string'?error.message:''
  if(/authorization|basic [a-z0-9+/=]+|bearer |password[=:]|token[=:]/i.test(message))
    return 'The Nextcloud request failed. Check your connection and sign in again if necessary.'
  if(!message || /(?:nextspace:|No handler registered|could not be cloned|[a-z]:\\|https?:\/\/)/i.test(message))
    return 'This action could not finish. Refresh the item and check it before retrying.'
  return message.slice(0,1200)
}
function actionHandlers(ipcMain) {
  return {handle:(channel,handler)=>ipcMain.handle(channel,async(...args)=>{
    try {return await handler(...args)}
    catch(error) {
      // Only carry the known conflict discriminator. Do not copy native error
      // objects, which can include a server response, request headers or paths.
      return {nextglanceActionFailure:actionMessage(error),conflict:error?.code==='CONFLICT'}
    }
  })}
}
module.exports={actionHandlers,actionMessage}
