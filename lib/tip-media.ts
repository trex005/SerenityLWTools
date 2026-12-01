import { isAdminModeEnabledForTag } from './scoped-storage'

const previews = new Map<string, string>()
let database: Promise<IDBDatabase> | undefined
function openMediaDatabase() {
  database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('serenity-tip-media', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return database
}

export async function readDraftMedia(path: string): Promise<Blob | undefined> {
  const db = await openMediaDatabase()
  return new Promise((resolve, reject) => {
    const request = db.transaction('files').objectStore('files').get(path)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function stageTipMedia(tag: string, file: File): Promise<string> {
  if (!isAdminModeEnabledForTag(tag)) throw new Error('Enter Command mode for the target tag before adding media.')
  if (!/^(image\/(png|jpeg|gif|webp|avif)|video\/(mp4|webm|ogg))$/.test(file.type)) {
    throw new Error('Choose a PNG, JPEG, GIF, WebP, AVIF, MP4, WebM or Ogg file.')
  }
  if (file.size > 100 * 1024 * 1024) throw new Error('Choose a file smaller than 100 MB.')
  const filename = file.name.replace(/[^a-zA-Z0-9._-]/g, '-')
  const path = `/conf/${encodeURIComponent(tag)}/media/${crypto.randomUUID()}-${filename}`
  const db = await openMediaDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('files', 'readwrite')
    transaction.objectStore('files').put(file, path)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  previews.set(path, URL.createObjectURL(file))
  return path
}

export function mediaPaths(value: unknown): string[] {
  return [...new Set(JSON.stringify(value).match(/\/conf\/[^/"\\\s<>]+\/media\/[^"\\\s<>]+/g) ?? [])]
}

export async function mediaPreviewUrl(path: string): Promise<string> {
  if (!path.startsWith('/conf/')) return path
  if (!previews.has(path)) {
    const blob = await readDraftMedia(path).catch(() => undefined)
    if (blob) previews.set(path, URL.createObjectURL(blob))
  }
  return previews.get(path) ?? mediaPublicUrl(path)
}

export function mediaPublicUrl(path: string): string {
  const base = process.env.CONFIG_URL?.replace(/\/$/, '')
  return base && path.startsWith('/conf/') ? `${base}/${path.slice(6)}` : path
}

export async function previewMediaHtml(html: string): Promise<string> {
  const root = document.createElement('div')
  root.innerHTML = html
  await Promise.all(Array.from(root.querySelectorAll('img[src], video[src], source[src]')).map(async element => {
    element.setAttribute('src', await mediaPreviewUrl(element.getAttribute('src')!))
  }))
  return root.innerHTML
}
