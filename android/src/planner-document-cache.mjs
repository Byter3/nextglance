import {problem} from './foundation.mjs'

/** The foreground data engine and both headless runners share the exact same
 * private envelope store. The native side binds every page to the current account. */
export function plannerDocumentCache(call) {
  return {
    async readDocuments(generation,entries) {
      const reply=await call('readPlannerDocuments',{generation,entries})
      if(!Array.isArray(reply?.entries))throw problem('The saved planner document page could not be read.','CACHE_READ')
      return reply.entries
    },
    async saveDocuments(generation,entries) {
      const reply=await call('savePlannerDocuments',{generation,entries})
      if(reply?.saved!==true)throw problem('The verified planner document page could not be saved.','CACHE_WRITE')
    },
  }
}
