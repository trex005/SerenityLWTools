import { useTipMediaHtml } from "@/hooks/use-tip-media-html"
/* eslint-disable @next/next/no-img-element */
"use client"

import { useConfigData } from "@/hooks/use-config-data"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Search, X, Copy, Check, Link, Loader2, ZoomIn, ChevronDown } from "lucide-react"
import { useState, useEffect, useRef, useMemo } from "react"
import { useDebounce } from "@/hooks/use-debounce"
import { useAdminState } from "@/hooks/use-admin-state"
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog"

// Add these imports at the top
import { sanitizeHtml, extractTextFromHtml } from "@/lib/html-utils"
import { useInView } from "react-intersection-observer"
import { EmbeddedContent } from "@/components/embedded-content"
import { matchesSearchTokens, tokenizeSearchTerm } from "@/lib/search-utils"
import { getTipIdFromLocation } from "@/lib/hash-navigation"

// Add a new prop to force the component to check for tip ID in URL
export function ReadOnlyTips({ forceRefresh }: { forceRefresh?: string }) {
  const { tips, isLoaded, error } = useConfigData({ dataTypes: ["tips"] })
  const { adminMode } = useAdminState() // Add this line to get admin state

  // State for search term
  const [searchTerm, setSearchTerm] = useState("")
  const debouncedSearchTerm = useDebounce(searchTerm, 300)

  // Add state for tracking copied tip
  const [copiedTipId, setCopiedTipId] = useState<string | null>(null)

  // Add state for tracking copied link
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null)

  const [requestedTipId, setRequestedTipId] = useState(getTipIdFromLocation)
  const [showAllTips, setShowAllTips] = useState(false)
  const visibleTips = tips.filter((tip) => adminMode || !tip.adminOnly)
  const linkedTip = requestedTipId
    ? visibleTips.find((tip) => tip.customId === requestedTipId) ??
      visibleTips.find((tip) => tip.id === requestedTipId)
    : undefined
  const topTipId = linkedTip?.id
  const unavailableTip = !!requestedTipId && isLoaded && !error && !linkedTip && !showAllTips

  const [fullScreenImage, setFullScreenImage] = useState<{ url: string; alt: string } | null>(null)
  const imageOpenerRef = useRef<HTMLElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const [filterOption, setFilterOption] = useState<"all" | "used" | "unused">("all")

  const searchTokens = tokenizeSearchTerm(debouncedSearchTerm)

  // Filter tips based on search term and filter option
  const filteredTips = visibleTips.filter((tip) => {
    // Filter out unlisted tips unless they match the topTipId or user is admin
    if (tip.unlisted && !adminMode && tip.id !== topTipId) {
      return false
    }

    // Then filter by search term
    if (searchTokens.length > 0 && !matchesSearchTokens(searchTokens, [tip.title, tip.content, tip.customId])) {
      return false
    }

    // Then filter by usage status
    if (filterOption === "used" && !tip.lastUsed) {
      return false
    }
    if (filterOption === "unused" && tip.lastUsed) {
      return false
    }

    return true
  })

  // Determine which tips to display based on showAllTips state and topTipId
  const displayedTips = (() => {
    // If there's no top tip or we're showing all tips, return all filtered tips
    if (!topTipId || showAllTips || searchTerm) {
      return filteredTips
    }

    // Otherwise, only show the top tip
    const topTip = filteredTips.find((tip) => tip.id === topTipId)
    return topTip ? [topTip] : []
  })()

  // Sort the displayed tips with the top tip first
  const sortedTips = [...displayedTips].sort((a, b) => {
    // If one of the tips is the top tip, it should come first
    if (a.id === topTipId) return -1
    if (b.id === topTipId) return 1

    // Otherwise, use the original sorting logic
    // If neither has been used, sort by content
    if (!a.lastUsed && !b.lastUsed) {
      return a.content.localeCompare(b.content)
    }

    // If only one has been used, put the unused one first
    if (!a.lastUsed) return -1
    if (!b.lastUsed) return 1

    // Both have been used, sort by date (oldest first)
    return new Date(a.lastUsed).getTime() - new Date(b.lastUsed).getTime()
  })

  // Reset copied states after delay
  useEffect(() => {
    if (copiedTipId) {
      const timer = setTimeout(() => {
        setCopiedTipId(null)
      }, 2000)
      return () => clearTimeout(timer)
    }
  }, [copiedTipId])

  useEffect(() => {
    if (copiedLinkId) {
      const timer = setTimeout(() => {
        setCopiedLinkId(null)
      }, 2000)
      return () => clearTimeout(timer)
    }
  }, [copiedLinkId])

  useEffect(() => {
    if (forceRefresh) {
      setRequestedTipId(getTipIdFromLocation())
      setShowAllTips(false)
    }
  }, [forceRefresh])

  useEffect(() => {
    if (!isLoaded || !topTipId) return

    const tipElement = document.getElementById(`tip-${topTipId}`)
    if (!tipElement) return

    tipElement.scrollIntoView({ behavior: "smooth", block: "start" })
  }, [forceRefresh, isLoaded, topTipId])

  // Handle copying tip content to clipboard
  const handleCopyTip = (tipId: string, content: string, title?: string, isHtml?: boolean, altText?: string) => {
    // If there's an alt text, use that for copying
    if (altText) {
      navigator.clipboard.writeText(altText).then(() => {
        setCopiedTipId(tipId)
      })
      return
    }

    // If it's HTML content, extract the text
    const textToCopy = isHtml ? extractTextFromHtml(content) : content || (title ? `${title}` : "Image tip")
    navigator.clipboard.writeText(textToCopy).then(() => {
      setCopiedTipId(tipId)
    })
  }

  // Handle copying link to tip
  const handleCopyLink = (tipId: string, customId?: string) => {
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href)
      // Use customId if available, otherwise use the UUID
      const linkId = customId || tipId

      // Create the tip URL in /t/{id} format
      url.pathname = `/t/${linkId}`
      url.hash = ""
      url.search = ""
      let tipUrl = url.toString()

      // Replace any case variation of lwserenity.com with the correct casing
      tipUrl = tipUrl.replace(/lwserenity\.com/i, "LWSerenity.com")

      navigator.clipboard.writeText(tipUrl).then(() => {
        setCopiedLinkId(tipId)
      })
    }
  }

  const openFullScreenImage: OpenImage = (url, alt, opener) => {
    if (!url) return
    imageOpenerRef.current = opener
    setFullScreenImage({ url, alt })
  }

  const handleBrowseAllTips = () => {
    setRequestedTipId(null)
    setSearchTerm("")
    setShowAllTips(true)
    searchInputRef.current?.focus()
  }

  useEffect(() => {
    // Add CSS for expandable images
    if (typeof window !== "undefined") {
      const style = document.createElement("style")
      style.innerHTML = `
      .html-content img.expandable-image {
        cursor: pointer;
        transition: transform 0.2s ease;
        max-width: 100%;
        max-height: 400px;
        border-radius: 0.375rem;
        border: 1px solid var(--border);
      }
      .html-content img.expandable-image:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
      }
      .html-content img.expandable-image:hover {
        transform: scale(1.02);
      }
    `
      document.head.appendChild(style)

      return () => {
        document.head.removeChild(style)
      }
    }
  }, [])

  return (
    <div className="space-y-4">
      {/* Search */}
      <div className="relative">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input
          ref={searchInputRef}
          type="search"
          placeholder="Search tips..."
          className="pl-8 pr-8"
          value={searchTerm}
          onChange={(e) => {
            setSearchTerm(e.target.value)
            // Show all tips when searching
            if (e.target.value) {
              setShowAllTips(true)
            }
          }}
        />
        {searchTerm && (
          <Button
            variant="ghost"
            size="icon"
            className="absolute right-0 top-0 h-9 w-9"
            onClick={() => setSearchTerm("")}
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {debouncedSearchTerm && (
        <div className="text-sm text-muted-foreground">
          Showing {filteredTips.length} of {tips.length} tips
        </div>
      )}

      {/* Tips list */}
      <div className="space-y-2">
        {!isLoaded ? (
          <div className="text-center py-8 flex flex-col items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-primary mb-2" />
            <p className="text-muted-foreground">Loading tips...</p>
          </div>
        ) : unavailableTip ? (
          <div className="space-y-3 py-4 text-center">
            <p role="status" className="text-muted-foreground">This tip link is unavailable</p>
            <Button variant="outline" onClick={handleBrowseAllTips}>Browse all tips</Button>
          </div>
        ) : sortedTips.length > 0 ? (
          <>
            {sortedTips.map((tip) => (
              <Card
                key={tip.id}
                className={`transition-colors duration-300 ${topTipId === tip.id ? "border-primary bg-primary/5" : ""}`}
                id={`tip-${tip.id}`}
              >
                <CardContent className="p-4">
                  <div className="flex justify-between items-start">
                    <div className="flex-1">
                      {tip.title && <div className="font-medium mb-2">{tip.title}</div>}
                      {tip.content && (
                        <div className={tip.isHtml ? "" : "whitespace-pre-wrap break-words text-sm"}>
                          {tip.isHtml ? (
                            <LazyHtmlContent content={tip.content} title={tip.title} onOpenImage={openFullScreenImage} />
                          ) : (
                            <div className="whitespace-pre-wrap break-words text-sm">{tip.content}</div>
                          )}
                        </div>
                      )}
                      {!tip.isHtml && tip.imageUrl && (
                        <div className={`${tip.content ? "mt-2" : ""}`}>
                          <button
                            type="button"
                            aria-label={`Enlarge ${tip.title || "tip illustration"}`}
                            aria-haspopup="dialog"
                            className="relative inline-block max-w-full cursor-pointer rounded-md group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={(e) => openFullScreenImage(tip.imageUrl, tip.title || "Tip illustration", e.currentTarget)}
                          >
                            <img
                              src={tip.imageUrl || "/placeholder.svg"}
                              alt={tip.title || "Tip illustration"}
                              className="max-w-full max-h-[400px] rounded-md border border-border object-contain"
                              loading="lazy"
                              onError={(e) => {
                                // Hide the image if it fails to load
                                ;(e.target as HTMLImageElement).style.display = "none"
                              }}
                            />
                            <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity bg-black/20 rounded-md">
                              <ZoomIn className="h-8 w-8 text-white drop-shadow-md" />
                            </span>
                          </button>
                        </div>
                      )}
                      {tip.type === "embedded" && tip.embedUrl && (
                        <div className={`${tip.content ? "mt-2" : ""}`}>
                          <EmbeddedContent url={tip.embedUrl} />
                        </div>
                      )}
                      {tip.altText && (
                        <div className="mt-2 text-xs text-muted-foreground italic">Alt text: {tip.altText}</div>
                      )}
                    </div>
                    <div className="flex flex-col gap-2">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleCopyTip(tip.id, tip.content, tip.title, tip.isHtml, tip.altText)}
                        className={`${
                          copiedTipId === tip.id
                            ? "text-green-600 hover:text-green-600 hover:bg-green-100"
                            : "text-muted-foreground hover:text-muted-foreground hover:bg-muted/50"
                        }`}
                        title="Copy content to clipboard"
                      >
                        {copiedTipId === tip.id ? <Check size={16} /> : <Copy size={16} />}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleCopyLink(tip.id, tip.customId)}
                        className={`${
                          copiedLinkId === tip.id
                            ? "text-green-600 hover:text-green-600 hover:bg-green-100"
                            : "text-muted-foreground hover:text-muted-foreground hover:bg-muted/50"
                        }`}
                        title="Copy link to this tip"
                      >
                        {copiedLinkId === tip.id ? <Check size={16} /> : <Link size={16} />}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}

            {/* Show "Load More Intel" button if we're only showing one tip */}
            {topTipId && !showAllTips && filteredTips.length > 1 && (
              <Button
                variant="outline"
                className="w-full mt-4 flex items-center justify-center gap-2"
                onClick={() => setShowAllTips(true)}
              >
                Load More Intel <ChevronDown className="h-4 w-4" />
              </Button>
            )}
          </>
        ) : (
          <div className="text-center py-4 text-muted-foreground">
            {tips.length === 0 ? "No tips available." : `No tips found matching your criteria.`}
          </div>
        )}
      </div>

      {/* Full Screen Image Dialog */}
      <Dialog open={!!fullScreenImage} onOpenChange={(open) => !open && setFullScreenImage(null)}>
        <DialogContent
          className="p-0 overflow-hidden bg-black/50 border-0 shadow-xl"
          style={{
            maxWidth: "100vw",
            maxHeight: "100vh",
            width: "100vw",
            height: "100vh",
          }}
          aria-describedby={undefined}
          onClick={(e) => {
            if (!(e.target instanceof HTMLImageElement)) setFullScreenImage(null)
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            const opener = imageOpenerRef.current
            if (opener?.isConnected) {
              opener.focus({ preventScroll: true })
            } else {
              searchInputRef.current?.focus({ preventScroll: true })
            }
            imageOpenerRef.current = null
          }}
        >
          <DialogTitle asChild>
            <span className="sr-only">Full-size image view</span>
          </DialogTitle>
          {fullScreenImage && (
            <div
              className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
              style={{
                width: "96vw",
                height: "96vh",
              }}
            >
              <img
                src={fullScreenImage.url}
                alt={fullScreenImage.alt}
                className="max-w-full max-h-full object-contain"
              />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

type OpenImage = (url: string, alt: string, opener: HTMLElement) => void

function LazyHtmlContent({
  content,
  title,
  onOpenImage,
}: {
  content: string
  title?: string
  onOpenImage: OpenImage
}) {
  const { ref, inView } = useInView({
    triggerOnce: true,
    rootMargin: "200px 0px", // Load when within 200px of viewport
  })

  const resolvedContent = useTipMediaHtml(sanitizeHtml(content, false))

  // Process the HTML to add lazy loading to images and defer video loading
  const processedHtml = useMemo(() => {
    if (!inView) return { __html: "" }

    const tempDiv = document.createElement("div")
    tempDiv.innerHTML = resolvedContent

    // Add lazy loading to all images
    const images = tempDiv.querySelectorAll("img")
    images.forEach((img) => {
      if (!img.hasAttribute("loading")) {
        img.setAttribute("loading", "lazy")
      }
      // Add class for styling and data attribute for click handling
      img.classList.add("expandable-image")
      img.setAttribute("data-expandable", "true")
      if (!img.closest("a[href], button")) {
        img.setAttribute("role", "button")
        img.setAttribute("tabindex", "0")
        img.setAttribute("aria-haspopup", "dialog")
        img.setAttribute("aria-label", `Enlarge ${img.alt || title || "tip illustration"}`)
      }
    })

    // Add preload="none" to all videos
    const videos = tempDiv.querySelectorAll("video")
    videos.forEach((video) => {
      if (!video.hasAttribute("preload")) {
        video.setAttribute("preload", "none")
      }

      // Add poster if not present
      if (!video.hasAttribute("poster") && video.querySelector("source")) {
        const source = video.querySelector("source")
        if (source && source.src) {
          // Try to create a poster from the video URL by changing extension to jpg
          const posterUrl = source.src.replace(/\.(mp4|webm|ogg)$/, ".jpg")
          video.setAttribute("poster", posterUrl)
        }
      }

      // Add click-to-play functionality
      video.setAttribute("data-lazy", "true")
    })

    return { __html: tempDiv.innerHTML }
  }, [resolvedContent, inView, title])

  return (
    <div ref={ref} className="html-content">
      {inView ? (
        <div
          dangerouslySetInnerHTML={processedHtml}
          className="html-content-inner"
          onClick={(e) => {
            // Handle click-to-play for videos
            const target = e.target as HTMLElement
            const video = target.closest('video[data-lazy="true"]') as HTMLVideoElement
            if (video) {
              video.removeAttribute("data-lazy")
              video.load()
              video.play().catch((err) => console.log("Video playback error:", err))
            }

            // Handle expandable images
            if (target instanceof HTMLImageElement && target.hasAttribute("data-expandable")) {
              e.preventDefault()
              e.stopPropagation()
              onOpenImage(
                target.currentSrc || target.src,
                target.alt || title || "Tip illustration",
                target.closest("a[href], button") ?? target,
              )
            }
          }}
          onKeyDown={(e) => {
            const target = e.target
            if (!(target instanceof HTMLImageElement) || target.getAttribute("role") !== "button") return

            if (e.key === " " || e.key === "Enter") e.preventDefault()
            if (e.key === "Enter" && !e.repeat) target.click()
          }}
          onKeyUp={(e) => {
            const target = e.target
            if (e.key !== " " || !(target instanceof HTMLImageElement) || target.getAttribute("role") !== "button") return

            e.preventDefault()
            target.click()
          }}
        />
      ) : (
        <div className="h-20 flex items-center justify-center bg-muted/20 rounded-md">
          <span className="text-muted-foreground text-sm">Loading content...</span>
        </div>
      )}
    </div>
  )
}
