/** Compare JSON-shaped planner data without serializing every unchanged record. */
export function equalSnapshot(a,b){
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false
  if(Array.isArray(a))return Array.isArray(b)&&a.length===b.length&&a.every((value,index)=>equalSnapshot(value,b[index]))
  if(Array.isArray(b))return false
  const keys=Object.keys(a)
  return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&equalSnapshot(a[key],b[key]))
}
