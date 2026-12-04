/** Resume after each irreversible step using the durable account-owned receipt. */
async function sendNoteCapture(entry,{checkpoint,post,adopt,applyTags,confirmIdentity}) {
  let nativeId=entry.nativeId,recordId=entry.recordId,saved
  if (!nativeId) {
    if (entry.postStarted) return {status:'review',code:'UNCERTAIN_CREATE'}
    await checkpoint({postStarted:true})
    try {saved=await post({title:entry.title,content:entry.note.content,category:entry.note.category})}
    catch(error) {
      if ([400,401,403,404,409,422,429].includes(error.status)) {
        await checkpoint({postStarted:undefined})
        throw error
      }
      return {status:'review',code:'UNCERTAIN_CREATE'}
    }
    if (!/^[1-9]\d{0,15}$/.test(String(saved?.id))) return {status:'review',code:'UNCERTAIN_CREATE'}
    nativeId=String(saved.id)
    await checkpoint({nativeId})
  }
  if (!recordId) {
    recordId=await adopt(saved??{id:nativeId})
    if (!recordId) return {status:'waiting',code:'UNAVAILABLE'}
    await checkpoint({recordId})
  }
  if (confirmIdentity) await confirmIdentity(recordId)
  if (entry.note.tagIds.length || entry.note.newTags.length) await applyTags(recordId,nativeId,entry.note)
  return {status:'confirmed'}
}

module.exports={sendNoteCapture}
