// Count the UTF-8 bytes that TextEncoder would emit without allocating the encoded archive.
export function cacheByteLength(text) {
  let bytes = text.length
  for (let i=0;i<text.length;i++) {
    const unit=text.charCodeAt(i)
    if(unit<0x80)continue
    if(unit<0x800){bytes++;continue}
    if(unit>=0xd800 && unit<=0xdbff && text.charCodeAt(i+1)>=0xdc00 && text.charCodeAt(i+1)<=0xdfff)i++
    bytes+=2
  }
  return bytes
}
