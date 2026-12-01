const dayPattern=/^\d{4}-\d{2}-\d{2}$/
export function validDay(value){if(typeof value!=='string'||!dayPattern.test(value))return false;const date=new Date(`${value}T00:00:00Z`);return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value}
export function calendarDateContext(options={}) {
  const instant=options.now instanceof Date?options.now:new Date(options.now)
  if(options.now===undefined||!Number.isFinite(instant.getTime()))throw new Error('Calendar date context requires an explicit valid time.')
  const timeZone=typeof options.timeZone==='string'?options.timeZone:'UTC',locale=typeof options.locale==='string'?options.locale:'en-GB'
  const dayFormatter=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'})
  const day=value=>{
    if(validDay(value))return value
    if(typeof value!=='string'||!value||!Number.isFinite(Date.parse(value)))return ''
    const parts=Object.fromEntries(dayFormatter.formatToParts(new Date(value)).map(part=>[part.type,part.value]))
    return `${parts.year}-${parts.month}-${parts.day}`
  }
  const today=day(instant.toISOString()),displayFormatter=new Intl.DateTimeFormat(locale,{timeZone:'UTC',month:'short',day:'numeric'})
  const display=value=>validDay(value)?displayFormatter.format(new Date(`${value}T12:00:00Z`)):''
  const timeFormatter=new Intl.DateTimeFormat(locale,{timeZone,hour:'2-digit',minute:'2-digit'})
  const time=value=>typeof value==='string'&&!validDay(value)&&Number.isFinite(Date.parse(value))?timeFormatter.format(new Date(value)):''
  return {today,day,display,time,instant:instant.toISOString(),timeZone,locale}
}
