#!/usr/bin/env node
// Gather what shipped into one source.md for Claude to find the story in.
//   node scripts/source.mjs <owner/repo | github url | pr url | local path>... [--days 14] [--out dir]
// Several sources (two PRs, a repo and a PR) go into one source.md, one section each.
// Repo or path: README head, commits and merged PRs in the window, releases. PR: title, body, files, commits, review comments.
import fs from 'node:fs';
import path from 'node:path';
import { arg, sh, has, positional } from './lib.mjs';

const targets = positional();
if (!targets.length) { console.error('usage: source.mjs <owner/repo|url|pr url|path>... [--days 14] [--out dir]'); process.exit(1); }
const days = Number(arg('days', 14));
const since = new Date(Date.now() - days * 864e5).toISOString();
const out = arg('out', process.cwd());
const gh = (...a) => JSON.parse(sh('gh', a));
// Without a logged-in gh, public repos still work through GitHub's REST API (60 requests an hour, more with GH_TOKEN).
const ghOk = has('gh') && (() => { try { sh('gh', ['auth', 'status']); return true; } catch { return false; } })();
const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
async function rest(p) {
  const r = await fetch(`https://api.github.com/${p}`, { headers: { 'User-Agent': 'thread-kit', Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  if (!r.ok) throw new Error(`GitHub ${r.status} for ${p}${r.status === 403 || r.status === 429 ? ': rate limited; gh auth login (or GH_TOKEN) lifts it' : ''}`);
  return r.json();
}
const api = async (p) => (ghOk ? gh('api', p) : rest(p));
if (!ghOk) console.error('gh is not logged in: reading GitHub through its public API instead (public repos only).');
const parts = [];

for (const target of targets) {
  const pr = target.match(/github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/);
  const local = fs.existsSync(target) && fs.statSync(target).isDirectory();
  let repo = target.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$|\/$/g, '').split('/').slice(0, 2).join('/');
  if (local) {
    try { repo = sh('git', ['-C', target, 'remote', 'get-url', 'origin']).trim().replace(/^.*github\.com[:/]/, '').replace(/\.git$/, ''); } catch { repo = ''; }
  }

  if (pr) {
    const [, r, n] = pr;
    const p = ghOk ? gh('pr', 'view', n, '-R', r, '--json', 'title,body,url,state,mergedAt,additions,deletions,files,commits,comments,reviews') : await restPr(r, n);
    parts.push(`# PR ${r}#${n}: ${p.title}\n\n${p.url} · ${p.state}${p.mergedAt ? ` · merged ${p.mergedAt.slice(0, 10)}` : ''} · +${p.additions} −${p.deletions}\n\n## Body\n\n${p.body || '(empty)'}`);
    parts.push(`## Files (${p.files.length})\n\n${p.files.map((f) => `- ${f.path} +${f.additions} −${f.deletions}`).join('\n')}`);
    parts.push(`## Commits\n\n${p.commits.map((c) => `- ${c.messageHeadline}${c.messageBody ? `\n  ${c.messageBody.replace(/\n/g, '\n  ')}` : ''}`).join('\n')}`);
    const talk = [...p.comments, ...p.reviews].filter((c) => c.body?.trim());
    if (talk.length) parts.push(`## Discussion\n\n${talk.map((c) => `**${c.author?.login}:** ${c.body}`).join('\n\n')}`);
    parts.push(`Read the full diff with: ${ghOk ? `gh pr diff ${n} -R ${r}` : `curl -sL https://github.com/${r}/pull/${n}.diff`}`);
  } else {
    const readme = local
      ? ['README.md', 'readme.md'].map((f) => path.join(target, f)).find((f) => fs.existsSync(f))
      : null;
    let head = '';
    if (readme) head = fs.readFileSync(readme, 'utf8');
    else if (repo) try { head = Buffer.from((await api(`repos/${repo}/readme`)).content, 'base64').toString(); } catch {}
    let meta = {};
    if (repo) try { meta = ghOk ? gh('repo', 'view', repo, '--json', 'description,url,homepageUrl,stargazerCount') : await rest(`repos/${repo}`).then((m) => ({ description: m.description, url: m.html_url, homepageUrl: m.homepage })); } catch (e) { if (!ghOk) console.error(e.message); }
    parts.push(`# ${repo || path.basename(path.resolve(target))}: last ${days} days\n\n${[meta.description, meta.url, meta.homepageUrl].filter(Boolean).join(' · ')}\n\n## README (head)\n\n${head.split('\n').slice(0, 60).join('\n')}`);

    const commits = local
      ? sh('git', ['-C', target, 'log', `--since=${since}`, '--no-merges', '--date=short', '--pretty=format:- %ad %h %s%n%b', '--shortstat']).trim()
      : repo ? (ghOk ? gh('api', '--paginate', `repos/${repo}/commits?since=${since}&per_page=100`) : await rest(`repos/${repo}/commits?since=${since}&per_page=100`)).map((c) => `- ${c.commit.author.date.slice(0, 10)} ${c.sha.slice(0, 7)} ${c.commit.message.replace(/\n+/g, '\n  ')}`).join('\n') : '';
    parts.push(`## Commits\n\n${commits || '(none in window)'}`);

    if (repo) {
      try {
        const prs = ghOk
          ? gh('pr', 'list', '-R', repo, '--state', 'merged', '--search', `merged:>=${since.slice(0, 10)}`, '--limit', '60', '--json', 'number,title,body,mergedAt,additions,deletions,url')
          : (await rest(`search/issues?per_page=60&q=${encodeURIComponent(`repo:${repo} is:pr is:merged merged:>=${since.slice(0, 10)}`)}`)).items.map((i) => ({ number: i.number, title: i.title, body: i.body, mergedAt: i.pull_request?.merged_at || i.closed_at, url: i.html_url }));
        parts.push(`## Merged PRs (${prs.length})\n\n${prs.map((p) => `### #${p.number} ${p.title}\n${p.url} · ${p.mergedAt.slice(0, 10)}${p.additions == null ? '' : ` · +${p.additions} −${p.deletions}`}\n\n${(p.body || '').slice(0, 2500)}`).join('\n\n')}`);
      } catch {}
      try {
        const rel = (await api(`repos/${repo}/releases?per_page=10`)).filter((r) => r.published_at >= since);
        if (rel.length) parts.push(`## Releases\n\n${rel.map((r) => `### ${r.tag_name} ${r.name || ''}\n${r.body || ''}`).join('\n\n')}`);
      } catch {}
    }
  }
}

fs.mkdirSync(out, { recursive: true });
const file = path.join(out, 'source.md');
fs.writeFileSync(file, parts.join('\n\n') + '\n');
console.log(file);

// gh pr view's fields, from the REST API.
async function restPr(r, n) {
  const [p, files, commits, comments, reviews] = await Promise.all([`pulls/${n}`, `pulls/${n}/files?per_page=100`, `pulls/${n}/commits?per_page=100`, `issues/${n}/comments?per_page=100`, `pulls/${n}/reviews?per_page=100`].map((x) => rest(`repos/${r}/${x}`)));
  const author = (c) => ({ ...c, author: { login: c.user?.login } });
  return {
    title: p.title, body: p.body, url: p.html_url, state: p.merged_at ? 'MERGED' : p.state.toUpperCase(), mergedAt: p.merged_at, additions: p.additions, deletions: p.deletions,
    files: files.map((f) => ({ path: f.filename, additions: f.additions, deletions: f.deletions })),
    commits: commits.map((c) => { const [h, ...b] = c.commit.message.split('\n'); return { messageHeadline: h, messageBody: b.join('\n').trim() }; }),
    comments: comments.map(author), reviews: reviews.map(author),
  };
}
