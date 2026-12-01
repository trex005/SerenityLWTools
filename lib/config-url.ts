const CONFIG_URL = process.env.CONFIG_URL || ""

export const buildDateScopedConfigUrl = (segment: string): string => {
  const base = CONFIG_URL ? CONFIG_URL.replace(/\/$/, "") : "/conf"
  const url = `${base}/${segment.replace(/^\/+/, "")}`
  return `${url}${url.includes("?") ? "&" : "?"}t=${Date.now()}`
}
