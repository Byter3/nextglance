/** Populate a real Tiptap document when a fixture exercises host saves rather than keyboard gestures. */
export function markdownField(scope) {
  const field = scope.locator('.markdown-rich-text:visible, .markdown-editor-source textarea:visible')
  return {
    waitFor: () => field.waitFor(),
    async fill(value) {
      if (await field.evaluate(element=>element.tagName==='TEXTAREA')) {
        await field.fill(value)
        return
      }
      await field.evaluate((element,body)=>{
        if (!element.isContentEditable) throw new Error('The Markdown field is read-only')
        element.editor.commands.setContent(body,{contentType:'markdown'})
      },value)
    },
    inputValue: () => field.evaluate(element=>element.tagName==='TEXTAREA'?element.value:element.editor.getMarkdown()),
  }
}
