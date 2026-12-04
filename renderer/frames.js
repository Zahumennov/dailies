// Still frames cut out of a video: the thumbnail of a draft and the strip of
// frames on the timeline.
//
// A hidden <video> seeks to each moment and is painted onto a small canvas.
// Each seek makes the backend fetch just that part of the file, so frames
// appear even for a video that has not been downloaded.

const FRAME_WIDTH = 160
const FRAME_HEIGHT = 90
const GIVE_UP_AFTER = 20000 // milliseconds

const cache = new Map() // "link|count" -> promise of canvases
let lastJob = Promise.resolve() // captures run one at a time

// Resolves with `count` canvases spread evenly over the video, or with an
// empty list when the video cannot be decoded (ProRes, for example).
export function frames(link, count) {
  const key = link + '|' + count
  if (!cache.has(key)) {
    const job = lastJob.then(() => capture(link, count))
    lastJob = job.catch(() => {})
    cache.set(key, job)
  }
  return cache.get(key)
}

async function capture(link, count) {
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  video.src = link

  try {
    await once(video, 'loadedmetadata')
    if (video.videoWidth === 0) return []

    const canvases = []
    for (let index = 0; index < count; index++) {
      video.currentTime = (video.duration * (index + 0.5)) / count
      await once(video, 'seeked')
      canvases.push(paint(video))
    }
    return canvases
  } catch {
    return []
  } finally {
    video.removeAttribute('src')
    video.load() // lets go of the connection to the backend
  }
}

function paint(video) {
  const canvas = document.createElement('canvas')
  canvas.width = FRAME_WIDTH
  canvas.height = FRAME_HEIGHT
  canvas.getContext('2d').drawImage(video, 0, 0, FRAME_WIDTH, FRAME_HEIGHT)
  return canvas
}

function once(video, eventName) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timed out')), GIVE_UP_AFTER)
    video.addEventListener(eventName, () => (clearTimeout(timer), resolve()), { once: true })
    video.addEventListener('error', () => (clearTimeout(timer), reject(video.error)), {
      once: true
    })
  })
}

// A canvas can sit in one place on the page only, so a second place gets a copy.
export function copyOf(canvas) {
  const copy = document.createElement('canvas')
  copy.width = canvas.width
  copy.height = canvas.height
  copy.getContext('2d').drawImage(canvas, 0, 0)
  return copy
}
