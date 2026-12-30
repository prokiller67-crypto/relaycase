// A compact nearest-centroid classifier with a nearest-example component.
// The fit corpus contains the handbook and training examples only.
const stop = new Set(
  'a an and any are as at be but by can do does for from had has have hey hi how i if in into is it its just me my of on or our so that the then there these they this to was we when with you your after all still every out not only while now need help could question something please anyone support working problem get got app frameflow issue about today tried trying thanks again same'.split(
    ' ',
  ),
)
function features(text) {
  const tokens =
    text
      .toLowerCase()
      .normalize('NFKC')
      .match(/[a-z0-9]+/g) || []
  const words = tokens.filter((t) => t.length > 1 && !stop.has(t))
  const v = new Map()
  function bump(k, n) {
    v.set(k, (v.get(k) || 0) + n)
  }
  for (const [i, w] of words.entries()) {
    bump(w, 1)
    if (i) bump(words[i - 1] + ' ' + w, 0.6)
    const s = '^' + w + '$'
    for (let k = 0; k + 3 < s.length; k++) bump(s.slice(k, k + 4) + '*', 0.37)
  }
  return v
}
function dot(a, b) {
  let sum = 0
  for (const [k, v] of a) sum += v * (b.get(k) || 0)
  return sum
}
function unit(a) {
  const norm = Math.sqrt(dot(a, a)) || 1
  return new Map([...a].map(([k, n]) => [k, n / norm]))
}
export function fit(manual) {
  const corpus = manual.flatMap((row) =>
    [...row.examples, row.keywords.join(' '), row.title + ' ' + row.diagnosis].map((text) => ({
      label: row.family,
      vector: features(text),
    })),
  )
  const df = new Map(),
    labels = new Map()
  for (const { vector } of corpus) for (const k of vector.keys()) df.set(k, (df.get(k) || 0) + 1)
  function weight(v) {
    const result = new Map()
    for (const [k, n] of v)
      if (df.has(k)) result.set(k, Math.log1p(n) * Math.log(1 + corpus.length / df.get(k)))
    return unit(result)
  }
  for (const { label, vector } of corpus) {
    if (!labels.has(label)) labels.set(label, { sum: new Map(), examples: [] })
    const { sum, examples } = labels.get(label),
      example = weight(vector)
    examples.push(example)
    for (const [k, v] of example) sum.set(k, (sum.get(k) || 0) + v)
  }
  for (const group of labels.values()) group.center = unit(group.sum)
  return ({ subject, body }) => {
    const v = weight(features(subject + ' ' + body))
    const ranking = Array.from(labels, ([family, { examples, center }]) => ({
      family,
      score: 0.62 * dot(v, center) + 0.38 * Math.max(...examples.map((a) => dot(v, a))),
    })).sort((a, b) => b.score - a.score)
    const [first, second] = ranking
    const margin = first.score - second.score
    const coverage = [...v.keys()].filter(
      (k) => !k.includes(' ') && !k.endsWith('*') && labels.get(first.family).sum.has(k),
    ).length
    return {
      ...first,
      margin,
      coverage,
      uncertain: coverage < 2 || first.score < 0.11 || margin < 0.043,
      ranking,
    }
  }
}
