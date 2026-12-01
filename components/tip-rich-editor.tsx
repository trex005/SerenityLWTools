import { useEffect, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { Node, mergeAttributes } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { Button } from '@/components/ui/button'
import { mediaPreviewUrl, stageTipMedia } from '@/lib/tip-media'
import { sanitizeHtml } from '@/lib/html-utils'

const mediaNodeView = (elementName: 'img' | 'video') => ({ node }: { node: { attrs: Record<string, string> } }) => {
  const dom = document.createElement(elementName)
  if (dom instanceof HTMLVideoElement) { dom.controls = true; dom.preload = 'metadata' }
  dom.setAttribute('title', node.attrs.title || node.attrs.alt || '')
  if (dom instanceof HTMLImageElement) dom.alt = node.attrs.alt || ''
  void mediaPreviewUrl(node.attrs.src).then(url => { dom.src = url })
  return { dom, ignoreMutation: () => true }
}
const TipImage = Image.extend({ addNodeView() { return mediaNodeView('img') } })
const Video = Node.create({
  addNodeView() { return mediaNodeView('video') },
  name: 'video', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({ src: { default: null }, title: { default: null } }),
  parseHTML: () => [{ tag: 'video', getAttrs: element => ({ src: element.getAttribute('src') || element.querySelector('source')?.getAttribute('src') }) }],
  renderHTML: ({ HTMLAttributes }) => ['video', mergeAttributes(HTMLAttributes, { controls: true, preload: 'metadata' })],
})

export function TipRichEditor({ content, isHtml, tag, onChange }: {
  content: string; isHtml: boolean; tag: string; onChange: (html: string) => void
}) {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const fileInput = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toHtml = (value: string) => {
    if (isHtml) return sanitizeHtml(value, false)
    const element = document.createElement('div')
    element.textContent = value
    return element.innerHTML.split('\n').map(line => `<p>${line || '<br>'}</p>`).join('')
  }
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit, TipImage, Video],
    shouldRerenderOnTransaction: true,
    content: toHtml(content),
    onUpdate: ({ editor }) => onChangeRef.current(editor.getHTML()),
    editorProps: {
      attributes: { class: 'html-content-inner min-h-[220px] p-4 outline-none', 'aria-label': 'Tip content', role: 'textbox', 'aria-multiline': 'true' },
      handlePaste: (_view, event) => {
        if (!event.clipboardData?.files.length) return false
        void insertFiles(Array.from(event.clipboardData.files))
        return true
      },
      handleDrop: (_view, event) => {
        if (!event.dataTransfer?.files.length) return false
        void insertFiles(Array.from(event.dataTransfer.files))
        return true
      },
    },
  })
  useEffect(() => {
    if (!editor || !editor.isInitialized || editor.isDestroyed) return
    const html = toHtml(content)
    if (editor.getHTML() !== html && !editor.isFocused) editor.commands.setContent(html, { emitUpdate: false })
  }, [content, isHtml, editor])
  async function insertFiles(files: File[]) {
    if (!editor) return
    setBusy(true)
    setError('')
    try {
      for (const file of files) {
        const path = await stageTipMedia(tag, file)
        editor.chain().focus().insertContent([{ type: file.type.startsWith('video/') ? 'video' : 'image', attrs: { src: path, alt: file.name, title: file.name } }, { type: 'paragraph' }]).run()
      }
    } catch (error) { setError(error instanceof Error ? error.message : String(error)) }
    finally { setBusy(false) }
  }
  if (!editor) return null
  const tools = [
    ['Bold', () => editor.chain().focus().toggleBold().run(), editor.isActive('bold')],
    ['Italic', () => editor.chain().focus().toggleItalic().run(), editor.isActive('italic')],
    ['Heading', () => editor.chain().focus().toggleHeading({ level: 2 }).run(), editor.isActive('heading')],
    ['Bullets', () => editor.chain().focus().toggleBulletList().run(), editor.isActive('bulletList')],
    ['Numbered list', () => editor.chain().focus().toggleOrderedList().run(), editor.isActive('orderedList')],
    ['Quote', () => editor.chain().focus().toggleBlockquote().run(), editor.isActive('blockquote')],
    ['Undo', () => editor.chain().focus().undo().run(), false],
    ['Redo', () => editor.chain().focus().redo().run(), false],
  ] as const
  return <div className="html-content rounded-md border border-border overflow-hidden">
    <div className="flex flex-wrap gap-1 border-b border-border p-2" role="toolbar" aria-label="Tip formatting">
      {tools.map(([label, action, active]) => <Button key={label} type="button" size="sm" variant={active ? 'secondary' : 'ghost'} aria-pressed={active} onClick={action}>{label}</Button>)}
      <Button type="button" size="sm" variant="outline" onClick={() => {
        const href = window.prompt('Link URL')
        if (href && /^(https?:\/\/|\/|#|mailto:)/i.test(href)) editor.chain().focus().setLink({ href }).run()
      }}>Link</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()}>{busy ? 'Adding media…' : 'Add images / video'}</Button>
      <input ref={fileInput} type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp,image/avif,video/mp4,video/webm,video/ogg" className="hidden" onChange={event => { void insertFiles(Array.from(event.target.files ?? [])); event.target.value = '' }} />
    </div>
    <EditorContent editor={editor} />
    <p className="px-4 pb-3 text-xs text-muted-foreground">Paste or drop images and videos, up to 100 MB each. Media is saved on this device until you Publish.</p>
    {error && <p role="alert" className="px-4 pb-3 text-sm text-destructive">{error}</p>}
  </div>
}
