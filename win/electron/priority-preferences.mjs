import {readFile} from 'node:fs/promises'
import path from 'node:path'
import {normalizePriorityUrgencyHours} from '@nextspace/core/priorities.mjs'

export async function readPriorityHours(directory) {
  if (directory) {
    try {
      const saved = JSON.parse(await readFile(path.join(directory,'priority-window.json'),'utf8'))
      if (saved?.version===1) return normalizePriorityUrgencyHours(saved.hours)
    } catch (error) {
      if (error.code!=='ENOENT' && !(error instanceof SyntaxError)) throw error
    }
  }
  return normalizePriorityUrgencyHours(undefined)
}

export async function savePriorityHours(directory,hours,writeJson) {
  if (!directory || normalizePriorityUrgencyHours(hours)!==hours) throw Error('Choose a valid urgency window.')
  await writeJson(path.join(directory,'priority-window.json'),{version:1,hours},{backup:false})
}
