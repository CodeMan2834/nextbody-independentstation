import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { validate } = require('../public/admin/validation.js');
const config = JSON.parse(fs.readFileSync('public/admin/config.yml', 'utf8'));
const errors = [];

function entries(collection) {
  if (Array.isArray(collection.files)) return collection.files.map((file) => ({ ...file, folder: false }));
  if (!collection.folder) return [];
  const extension = `.${collection.extension || 'md'}`;
  return fs.readdirSync(collection.folder)
    .filter((name) => name.endsWith(extension))
    .sort()
    .map((name) => ({
      file: path.join(collection.folder, name),
      name: path.basename(name, extension),
      fields: collection.fields,
      folder: true,
    }));
}

const productData = JSON.parse(fs.readFileSync('content/products.json', 'utf8'));
const editorial = JSON.parse(fs.readFileSync('content/editorial.json', 'utf8'));
const postCollection = config.collections.find((collection) => collection.name === 'posts');
const postEntries = postCollection ? entries(postCollection) : [];
const postData = postEntries.map((entry) => ({ entry, data: JSON.parse(fs.readFileSync(entry.file, 'utf8')) }));
const routes = new Set([
  '/', '/products', '/contact', '/distributors', '/success', '/privacy', '/terms',
  ...productData.products.map((product) => `/products/${product.slug}`),
  '/about', '/solutions', '/blog',
  ...editorial.solutions.map((item) => `/solutions/${item.slug}`),
  ...postData.filter(({ data }) => data.status === 'published').map(({ data }) => `/blog/${data.slug}`),
]);
const homeAnchors = new Set(['workflow', 'products', 'applications', 'consultation', 'main-content', 'home-title', 'value-pillars-title', 'intelligence-title', 'case-title', 'industry-title', 'service-title', 'faq-title']);

for (const collection of config.collections) {
  for (const entry of entries(collection)) {
    const data = JSON.parse(fs.readFileSync(entry.file, 'utf8'));
    errors.push(...validate(data, entry.fields, collection.name).map((error) => `${entry.file} / ${error}`));
    if (entry.folder && data.slug !== entry.name) errors.push(`${entry.file}：文件名必须与文章 slug 一致`);

    function assets(value, key = '') {
      if (typeof value === 'string' && key === 'body') {
        for (const match of value.matchAll(/!\[[^\]]*\]\(([^\s)]+)(?:\s+[^)]*)?\)/g)) {
          const media = match[1];
          if (!media.startsWith('/') || media.startsWith('//')) errors.push(`${entry.file}：文章配图请上传至本站 ${media}`);
          else if (!fs.existsSync(path.join('public', decodeURIComponent(media)))) errors.push(`${entry.file}：文章配图不存在 ${media}`);
        }
      }

      if (typeof value === 'string' && value.startsWith('/') && (/\.[a-z0-9]{2,6}(?:[?#]|$)/i.test(value) || ['src', 'image', 'heroImage', 'workflowImage', 'video', 'poster'].includes(key))) {
        const pathname = value.split(/[?#]/)[0];
        if (!fs.existsSync(path.join('public', pathname))) errors.push(`${entry.file}：资源不存在 ${value}`);
      } else if (typeof value === 'string' && /href$/i.test(key) && value.startsWith('/')) {
        const url = new URL(value, 'https://nexbodyfit.com');
        if (!routes.has(url.pathname)) errors.push(`${entry.file}：站内页面不存在 ${value}`);
        if (url.pathname === '/' && url.hash && !homeAnchors.has(url.hash.slice(1))) errors.push(`${entry.file}：首页锚点不存在 ${value}`);
      } else if (Array.isArray(value)) value.forEach((item) => assets(item));
      else if (value && typeof value === 'object') Object.entries(value).forEach(([childKey, child]) => assets(child, childKey));
    }

    assets(data);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Content validation passed: ${config.collections.length} collections, ${postData.length} independent blog posts, all media paths and protected identifiers.`);
}
