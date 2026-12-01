/** Normalize legacy text and image tips when opening an editable draft. */
export function toRichTipContent(tip: {
  content?: string
  type?: string
  isHtml?: boolean
  imageUrl?: string
  title?: string
}): string {
  const content = tip.content || ''
  if (tip.isHtml || tip.type === 'html') return content
  const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const text = content ? content.split(/\r?\n/).map(line => `<p>${escape(line) || '<br>'}</p>`).join('') : ''
  const image = tip.imageUrl ? `<img src="${escape(tip.imageUrl)}" alt="${escape(tip.title || 'Tip image')}">` : ''
  return text + image
}
