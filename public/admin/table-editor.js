/* A visual editor for GFM tables, stored as ordinary Markdown. */
(function () {
  const h = window.h;
  const sample = '| 项目 | 说明 |\n| --- | --- |\n| 示例 | 点击单元格文字后替换 |';
  function cells(line) {
    let s = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
    return s.split(/(?<!\\)\|/).map(x => x.replace(/^ /, '').replace(/ $/, '').replace(/\\\|/g, '|'));
  }
  function parse(value) {
    const lines = (value || sample).trim().split(/\r?\n/);
    const header = cells(lines[0] || '| | |');
    const alignment = cells(lines[1] || '').map(x => /^:?-{3,}:?$/.test(x) ? x : '---');
    const rows = lines.slice(2).filter(Boolean).map(cells);
    const width = Math.max(header.length, alignment.length, ...rows.map(r => r.length), 1);
    const pad = row => Array.from({length: width}, (_, i) => row[i] || '');
    return {header: pad(header), alignment: pad(alignment).map(x => x || '---'), rows: rows.map(pad)};
  }
  function serialize(table) {
    const line = row => '| ' + row.map(x => String(x || '').replace(/(?<!\\)\|/g, '\\|').replace(/[\r\n]+/g, ' ')).join(' | ') + ' |';
    return [line(table.header), line(table.alignment), ...table.rows.map(line)].join('\n');
  }
  const button = {border:'1px solid #b7c9df', borderRadius:'5px', background:'#fff', color:'#164579', padding:'6px 10px', cursor:'pointer', margin:'4px'};
  const Control = window.createClass({
    render() {
      const t = parse(this.props.value);
      const save = () => this.props.onChange(serialize(t));
      const input = (row, col, header) => h('input', {
        value: row[col], 'aria-label': (header ? '表头' : '单元格') + ' 第' + (col + 1) + '列',
        onChange: e => { row[col] = e.target.value; save(); },
        style:{boxSizing:'border-box',width:'100%',minWidth:'120px',padding:'9px',border:'1px solid #cbd5e1',borderRadius:'4px',background:header?'#f1f5f9':'white'}
      });
      const action = (label, callback, disabled) => h('button', {type:'button', style:button, disabled, onClick:callback}, label);
      return h('div', {style:{padding:'12px',background:'#f7f9fc',borderRadius:'6px'}},
        h('div', {style:{marginBottom:'8px',color:'#405672',fontSize:'13px'}}, '直接点击单元格输入。第一行为表头；可在下方增删行列。'),
        h('div', {style:{overflowX:'auto'}}, h('table', {style:{borderCollapse:'collapse',minWidth:'100%'}},
          h('thead', null, h('tr', null, ...t.header.map((_, c) => h('th', {key:c,style:{padding:'2px'}}, input(t.header,c,true))), h('th', null, '操作'))),
          h('tbody', null, ...t.rows.map((row, r) => h('tr', {key:r}, ...row.map((_, c) => h('td', {key:c,style:{padding:'2px'}}, input(row,c,false))), h('td', null, action('删除行', () => {t.rows.splice(r,1);save();}))))))),
        h('div', null,
          action('＋ 添加行', () => {t.rows.push(t.header.map(() => ''));save();}),
          action('＋ 添加列', () => {t.header.push('');t.alignment.push('---');t.rows.forEach(row => row.push(''));save();}),
          action('删除最后一列', () => {t.header.pop();t.alignment.pop();t.rows.forEach(row => row.pop());save();}, t.header.length <= 1)));
    }
  });
  CMS.registerWidget('blog-table-grid', Control);
  CMS.registerEditorComponent({
    id:'blog-table', label:'表格',
    fields:[{name:'markdown', label:'表格编辑', widget:'blog-table-grid', default:sample}],
    pattern:/^\|.+\|\r?\n\|[ \t:|-]+\|(?:\r?\n\|.*\|)*/gm,
    fromBlock(match){return {markdown:match[0].trim()};},
    toBlock(data){return (data.markdown || sample).trim();},
    toPreview(data){
      const escape = x => String(x).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      const t = parse(data.markdown);
      return '<table><thead><tr>' + t.header.map(x => '<th>'+escape(x)+'</th>').join('') + '</tr></thead><tbody>' + t.rows.map(row => '<tr>'+row.map(x => '<td>'+escape(x)+'</td>').join('')+'</tr>').join('') + '</tbody></table>';
    }
  });
})();
