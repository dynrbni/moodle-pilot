import katex from 'katex'
import 'katex/dist/katex.min.css'

export function renderLearningMath(root: HTMLElement) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest('pre, code, math, .katex')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  })
  const nodes: Text[] = []
  while (walker.nextNode()) if (walker.currentNode instanceof Text) nodes.push(walker.currentNode)
  for (const node of nodes) {
    const text = node.data
    const matches = [...text.matchAll(/\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$\$([\s\S]+?)\$\$/g)]
    if (!matches.length) continue
    const fragment = document.createDocumentFragment()
    let offset = 0
    for (const match of matches) {
      fragment.append(text.slice(offset, match.index))
      const math = document.createElement('span')
      katex.render(match[1] ?? match[2] ?? match[3] ?? '', math, {
        displayMode: !match[2],
        throwOnError: false,
        trust: false,
        maxSize: 12,
        maxExpand: 200,
      })
      fragment.append(math)
      offset = match.index + match[0].length
    }
    fragment.append(text.slice(offset))
    node.replaceWith(fragment)
  }
}
