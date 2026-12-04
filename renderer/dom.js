// Two small helpers for working with the page.

export const el = (id) => document.getElementById(id)

// Builds an element. Text always goes in as text, never as HTML: anything
// that came from another peer is shown as it was typed and cannot become
// markup or script.
export function create(tag, className = '', text = '') {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}
