// Turning numbers into the text people read.

// 83000 milliseconds -> "1:23"
export function timecode(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

// 15530015 bytes -> "14.8 MB"
export function megabytes(bytes) {
  return (bytes / 1024 / 1024).toFixed(1) + ' MB'
}

// A moment as "10:42" when it was today, otherwise as "28 Nov".
export function clockTime(timestamp) {
  const date = new Date(timestamp)
  const isToday = date.toDateString() === new Date().toDateString()
  return isToday
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString([], { day: 'numeric', month: 'short' })
}

// 'host' -> 'Host'
export function capitalized(word) {
  return word.charAt(0).toUpperCase() + word.slice(1)
}
