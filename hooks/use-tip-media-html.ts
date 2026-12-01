import { useEffect, useState } from 'react'
import { previewMediaHtml } from '@/lib/tip-media'

export function useTipMediaHtml(html: string) {
  const [resolved, setResolved] = useState(html)
  useEffect(() => {
    let cancelled = false
    setResolved(html)
    void previewMediaHtml(html).then(value => { if (!cancelled) setResolved(value) })
    return () => { cancelled = true }
  }, [html])
  return resolved
}
