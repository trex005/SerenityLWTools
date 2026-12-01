import {
  CopyObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3"

export interface S3Target {
  region: string
  bucket: string
  prefix?: string
  accessKeyId: string
  secretAccessKey: string
}

export const joinKey = (target: S3Target, path: string): string => {
  const prefix = target.prefix?.trim().replace(/^\/+|\/+$/g, "")
  return prefix ? `${prefix}/${path}` : path
}

const clientFor = (target: S3Target): S3Client =>
  new S3Client({
    region: target.region,
    credentials: {
      accessKeyId: target.accessKeyId,
      secretAccessKey: target.secretAccessKey,
    },
  })

const isNotFound = (error: unknown): boolean => {
  const err = error as { name?: string; $metadata?: { httpStatusCode?: number } }
  return (
    err?.name === "NoSuchKey" ||
    err?.name === "NotFound" ||
    err?.$metadata?.httpStatusCode === 404
  )
}

export async function fetchRemoteSnapshot(target: S3Target, key: string): Promise<{ value: any; etag?: string }> {
  const client = clientFor(target)
  try {
    const response = await client.send(new GetObjectCommand({ Bucket: target.bucket, Key: key }))
    if (!response.Body) throw new Error("Empty S3 response")
    const text = await response.Body.transformToString()
    try {
      return { value: JSON.parse(text), etag: response.ETag }
    } catch {
      throw new Error("Remote file contains invalid JSON")
    }
  } catch (error) {
    if (isNotFound(error)) return { value: null }
    throw error
  } finally {
    client.destroy()
  }
}

export async function fetchRemoteJson(target: S3Target, key: string): Promise<unknown | null> {
  return (await fetchRemoteSnapshot(target, key)).value
}

export async function putJsonObject(target: S3Target, key: string, value: unknown, etag?: string): Promise<void> {
  const client = clientFor(target)
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: target.bucket,
        Key: key,
        Body: JSON.stringify(value, null, 2) + "\n",
        ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
        ContentType: "application/json",
        CacheControl: "no-cache, must-revalidate",
      }),
    )
  } finally {
    client.destroy()
  }
}

export async function copyObject(target: S3Target, fromKey: string, toKey: string, etag?: string): Promise<void> {
  const client = clientFor(target)
  try {
    await client.send(
      new CopyObjectCommand({
        Bucket: target.bucket,
        CopySourceIfMatch: etag,
        CopySource: `${target.bucket}/${fromKey.split("/").map(encodeURIComponent).join("/")}`,
        Key: toKey,
      }),
    )
  } finally {
    client.destroy()
  }
}

/**
 * Archive naming: archive/<original path>/<name>.<ISO datetime>.json
 * The stamp is colon/dot-free so it is safe as an S3 key segment.
 */
export const archiveKeyFor = (key: string, stamp: string): string => {
  const segments = key.split("/")
  const fileName = segments.pop() ?? key
  const stamped = fileName.replace(/(\.[^.]+)$/, `.${stamp}$1`)
  return ["archive", ...segments, stamped].join("/")
}

export const publishStamp = (date = new Date()): string =>
  date.toISOString().replace(/[:.]/g, "-")

/** New media objects use unique keys and are never overwritten. */
export async function putMediaObject(target: S3Target, key: string, blob: Blob): Promise<void> {
  const client = clientFor(target)
  try {
    await client.send(new PutObjectCommand({
      Bucket: target.bucket, Key: key, Body: new Uint8Array(await blob.arrayBuffer()),
      ContentType: blob.type, IfNoneMatch: "*", CacheControl: "public, max-age=31536000, immutable",
    }))
  } catch (error) {
    // A retry may find an object already uploaded with this unique draft key.
    if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode !== 412) throw error
  } finally { client.destroy() }
}

export async function requireMediaObject(target: S3Target, key: string): Promise<void> {
  const client = clientFor(target)
  try {
    const response = await client.send(new GetObjectCommand({ Bucket: target.bucket, Key: key, Range: "bytes=0-0" }))
    await response.Body?.transformToByteArray()
  } catch {
    throw new Error(`Media is unavailable at ${key}. Add the original file again before publishing.`)
  } finally { client.destroy() }
}
