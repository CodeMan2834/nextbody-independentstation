/* Insert and edit GFM tables in blog Markdown without changing the stored body format. */
CMS.registerEditorComponent({
  id: 'blog-table',
  label: '表格',
  fields: [
    {
      name: 'markdown',
      label: '表格内容（每行一行，单元格之间用 | 分隔）',
      widget: 'text',
      default: '| 项目 | 说明 |\n| --- | --- |\n| 示例 | 点击单元格文字后替换 |',
    },
  ],
  pattern: /^\|.+\|\r?\n\|[\s:|-]+\|\r?\n(?:\|.*\|\r?\n?)+/gm,
  fromBlock(match) {
    return { markdown: match[0].trim() };
  },
  toBlock(data) {
    return (data.markdown || '').trim();
  },
  toPreview(data) {
    const escaped = (data.markdown || '').replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
    return `<pre>${escaped}</pre>`;
  },
});
