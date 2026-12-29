import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const postsDirectory = path.join(root, 'content', 'posts');
const output = path.join(root, 'content', 'editorial-posts.generated.json');
const names = fs.existsSync(postsDirectory)
  ? fs.readdirSync(postsDirectory).filter((name) => name.endsWith('.json')).sort()
  : [];

if (!names.length) throw new Error('No independent blog post records found in content/posts.');

const seen = new Set();
const bodies = new Set();
const posts = names.map((name) => {
  const file = path.join(postsDirectory, name);
  const post = JSON.parse(fs.readFileSync(file, 'utf8'));
  const filenameSlug = name.slice(0, -'.json'.length);
  if (!post || typeof post !== 'object' || Array.isArray(post)) {
    throw new Error(`${file}: expected one blog post object.`);
  }
  if (!post.slug || post.slug !== filenameSlug) {
    throw new Error(`${file}: filename must match the article slug (${post.slug || 'missing'}).`);
  }
  if (seen.has(post.slug)) throw new Error(`${file}: duplicate article slug ${post.slug}.`);
  seen.add(post.slug);
  const body = typeof post.body === 'string' ? post.body.trim() : '';
  if (body && bodies.has(body)) throw new Error(`${file}: article body duplicates another post.`);
  if (body) bodies.add(body);
  return post;
});

posts.sort((a, b) => String(b.updatedDate || '').localeCompare(String(a.updatedDate || '')) || a.slug.localeCompare(b.slug));
fs.writeFileSync(output, `${JSON.stringify(posts, null, 2)}\n`, 'utf8');
console.log(`Prepared ${posts.length} independent blog posts.`);
