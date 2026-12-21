// Reads public GitHub data for the user in config.json and saves it to profile/data/github.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = import.meta.dirname
const { username } = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'))
const token = process.env.GITHUB_TOKEN
if (!token) {
  console.log('No GITHUB_TOKEN set, so no data fetched. The cards will use sample data.')
  process.exit(0)
}

const query = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount
      nodes { name stargazerCount languages(first: 10) { edges { size node { name } } } }
    }
    contributionsCollection {
      totalCommitContributions
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }
  }
}`

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'profile-cards' },
  body: JSON.stringify({ query, variables: { login: username } }),
})
const json = await res.json()
if (!res.ok || json.errors || !json.data?.user) {
  console.error('GitHub API error:', res.status, JSON.stringify(json.errors ?? json))
  process.exit(1)
}

const u = json.data.user
const repos = u.repositories.nodes
const langs = {}
for (const r of repos) for (const e of r.languages.edges) langs[e.node.name] = (langs[e.node.name] ?? 0) + e.size
const cc = u.contributionsCollection

const data = {
  fetchedAt: new Date().toISOString(),
  stats: {
    commits: cc.totalCommitContributions,
    prs: u.pullRequests.totalCount,
    issues: u.issues.totalCount,
    stars: repos.reduce((s, r) => s + r.stargazerCount, 0),
    repos: u.repositories.totalCount,
    followers: u.followers.totalCount,
  },
  languages: Object.entries(langs).map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size),
  repoStars: Object.fromEntries(repos.map((r) => [r.name, r.stargazerCount])),
  totalContributions: cc.contributionCalendar.totalContributions,
  calendar: cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount }))),
}

mkdirSync(join(dir, 'data'), { recursive: true })
writeFileSync(join(dir, 'data', 'github.json'), JSON.stringify(data, null, 2))
console.log(`Saved profile/data/github.json: ${data.totalContributions} contributions, ${data.stats.repos} repos`)
