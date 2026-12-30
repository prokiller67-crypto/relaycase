import assert from 'node:assert/strict'
import test from 'node:test'

import { tickets } from '../data/cases.mjs'
import { manual } from '../data/manual.mjs'

const normalize = (value) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, ' ')
    .trim()
const majorVersion = (version) => Number(version.split('.')[0])

test('ticket corpus contains eight complete, ordered case families', () => {
  assert.equal(tickets.length, 48)

  const families = new Set()
  const ticketTexts = new Set()
  const platforms = new Set(['macOS', 'Windows', 'Web'])
  const channels = new Set(['Email', 'Chat', 'Web'])

  for (const [index, ticket] of tickets.entries()) {
    assert.equal(ticket.id, `FF-${1042 + index}`)
    assert.match(ticket.version, /^[45]\.\d+$/u)
    assert.ok(platforms.has(ticket.platform), ticket.id)
    assert.ok(channels.has(ticket.channel), ticket.id)
    assert.match(ticket.expected, /^[a-z]+(?:-[a-z]+)+$/u)
    assert.ok(ticket.name.trim(), ticket.id)

    for (const value of [ticket.subject, ticket.body]) {
      const normalized = normalize(value)
      assert.ok(normalized, ticket.id)
      assert.doesNotMatch(value, /[:;]/u, ticket.id)
      assert.ok(!ticketTexts.has(normalized), `Duplicate ticket wording in ${ticket.id}`)
      ticketTexts.add(normalized)
    }

    if (index % 6 === 0) {
      assert.ok(!families.has(ticket.expected), ticket.expected)
      families.add(ticket.expected)

      const group = tickets.slice(index, index + 6)
      assert.ok(
        group.every(({ expected }) => expected === ticket.expected),
        ticket.expected,
      )
      assert.deepEqual(
        group.map(({ version }) => majorVersion(version)),
        [4, 4, 4, 4, 5, 5],
      )
    }
  }

  assert.equal(families.size, 8)
  assert.equal(tickets[0].expected, 'export-stall')
})

test('each case family has one concise, distinct remedy per major version', () => {
  assert.equal(manual.length, 16)

  const manualsByVersion = new Map()
  const examples = new Set(tickets.flatMap(({ subject, body }) => [normalize(subject), normalize(body)]))
  const fixes = new Set()
  const requiredVersions = new Set(
    tickets.map(({ expected, version }) => `${expected}/${majorVersion(version)}`),
  )

  for (const [index, article] of manual.entries()) {
    const key = `${article.family}/${article.major}`
    assert.equal(article.id, `KB-${String(index + 1).padStart(2, '0')}`)
    assert.ok(!manualsByVersion.has(key), key)
    manualsByVersion.set(key, article)

    for (const value of [article.title, article.diagnosis, article.fix, article.verify]) {
      assert.ok(value.trim(), article.id)
      assert.doesNotMatch(value, /[:;]/u, article.id)
    }

    const fix = normalize(article.fix)
    assert.ok(article.fix.length <= 190, article.id)
    assert.ok(!fixes.has(fix), `Duplicate remedy in ${article.id}`)
    fixes.add(fix)

    assert.ok(article.keywords.length >= 5, article.id)
    assert.equal(new Set(article.keywords.map(normalize)).size, article.keywords.length, article.id)
    assert.equal(article.examples.length, 5, article.id)

    for (const example of article.examples) {
      const normalized = normalize(example)
      assert.ok(normalized, article.id)
      assert.doesNotMatch(example, /[:;]/u, article.id)
      assert.ok(!examples.has(normalized), `Repeated training phrasing in ${article.id}`)
      examples.add(normalized)
    }
  }

  assert.deepEqual(new Set(manualsByVersion.keys()), requiredVersions)
})
