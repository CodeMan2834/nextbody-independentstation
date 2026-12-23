import { customerFromForm, eligibleOwners, grades, intents, normalizeDomain } from './customer';
import { dayKey, products, type Customer, type Data } from './model';
import { rowLimit, type SheetRow } from './bulk-import-file';

const fields = {
  name: ['公司名称', '公司', '客户名称', 'company', 'name'],
  country: ['国家/地区', '国家', '国家地区', 'country'],
  type: ['客户类型', '类型', 'type'],
  domain: ['官网', '网址', '网站', '域名', 'domain', 'website'],
  'p.name': ['联系人', '联系人姓名', 'contact'],
  'p.email': ['邮箱', '联系人邮箱', '电子邮箱', 'email', 'e-mail'],
  'p.phone': ['电话', '联系电话', '手机', 'phone'],
  owner: ['负责人', '销售负责人', 'owner'],
  source: ['客户来源', '来源', 'source'],
  product: ['意向产品', '产品', 'product', 'products'],
  city: ['城市', 'city'],
  'p.title': ['职位', '联系人职位', 'title'],
  grade: ['客户等级', '等级', 'grade'],
  intent: ['意向程度', '意向', 'intent'],
  tags: ['标签', 'tags'],
  requirements: ['需求', '客户需求', 'requirements'],
  summary: ['备注', '摘要', 'summary', 'notes'],
};
type Field = keyof typeof fields;
const columns = Object.keys(fields) as Field[];
const salesOnly = new Set<Field>(['grade', 'intent', 'tags', 'requirements', 'summary']);
const required: Field[] = ['name', 'country', 'type'];
export const headers = (operations = false) =>
  columns.filter((key) => !operations || !salesOnly.has(key)).map((key) => fields[key][0]);

function norm(value: string) {
  return value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
}

function identities(c: Customer) {
  const entries: [string, string][] = [
    ['公司名称', norm(c.name)],
    ['官网', normalizeDomain(c.domain)],
  ];
  for (const email of [c.email, ...(c.contacts || []).map((p) => p.email)])
    if (email) entries.push(['邮箱', norm(email)]);
  return entries.filter((entry) => entry[1]);
}

function headerColumns(header: string[]) {
  const present = new Set<Field>();
  const keys = Array.from(header, (value) => {
    if (!value?.trim()) return;
    const label = norm(value).replace(/[\s*]/g, '');
    const key = columns.find((field) => fields[field].includes(label));
    if (!key) throw Error('无法识别表头「' + value.slice(0, 32) + '」，请使用模板列名。');
    if (present.has(key)) throw Error('表头重复「' + fields[key][0] + '」。');
    present.add(key);
    return key;
  });
  const missing = required.filter((key) => !present.has(key)).map((key) => fields[key][0]);
  if (missing.length) throw Error('缺少必填列「' + missing.join('、') + '」。');
  return keys;
}

export function previewImport(rows: SheetRow[], data: Data, defaultOwner: string) {
  if (rows.length < 2) throw Error('请在表头下方填写客户资料后重新上传。');
  if (rows.length > rowLimit + 1) throw Error('一次最多导入 100 家，请拆分文件。');
  const keys = headerColumns(rows[0].cells);
  const owners = eligibleOwners(data);
  const known = new Map<string, string>();
  for (const c of data.customers) {
    for (const [field, value] of identities(c))
      known.set(field + value, '已有客户「' + c.name + '」' + (c.status === '已停联' ? '（已停联）' : ''));
  }
  const today = dayKey();
  return rows.slice(1).map(({ line, cells }) => {
    const errors: string[] = [];
    const fd = new FormData();
    fd.set('contactKey', 'p');
    fd.set('source', '手动录入');
    fd.set('owner', defaultOwner);
    cells.forEach((raw, index) => {
      const value = raw.trim();
      if (!value) return;
      const key = keys[index];
      if (!key) {
        errors.push('第 ' + (index + 1) + ' 列缺少表头');
        return;
      }
      const label = fields[key][0];
      if (data.operationsOnly && salesOnly.has(key)) {
        errors.push('运营无权导入' + label);
        return;
      }
      if (/^=/.test(value)) errors.push(label + '请粘贴为纯文本');
      if (key === 'product') {
        const list = [
          ...new Set(
            value
              .split(/[,，;；、/\n]/)
              .map((v) => norm(v))
              .filter(Boolean),
          ),
        ];
        if (list.length > 30) {
          errors.push('意向产品不能超过 30 项');
          return;
        }
        for (const item of list) {
          const product = products.find((p) => norm(p) === item);
          if (!product) errors.push('未知产品「' + item.slice(0, 20) + '」');
          else fd.append('product', product);
        }
        return;
      }
      const max =
        key === 'summary'
          ? 10000
          : key === 'requirements'
            ? 4000
            : key === 'p.email'
              ? 254
              : key === 'domain' || key === 'tags'
                ? 10000
                : key === 'owner'
                  ? 100
                  : 180;
      if (value.length > max) errors.push(label + '最多 ' + max + ' 个字符');
      fd.set(key, key === 'grade' ? value.toUpperCase() : value);
    });
    for (const key of required) if (!fd.get(key)) errors.push('缺少' + fields[key][0]);
    const owner = owners.find((name) => norm(name) === norm(String(fd.get('owner'))));
    if (owner) fd.set('owner', owner);
    else
      errors.push(
        data.canManage === false && !data.operationsOnly
          ? '销售只能导入本人名下'
          : fd.get('owner')
            ? '负责人不存在或已停用'
            : '请选择负责人',
      );
    const customer = customerFromForm(fd, undefined, today, defaultOwner);
    if (fd.get('domain') && (!customer.domain || customer.domain.length > 253)) errors.push('官网格式有误');
    if (
      customer.email &&
      !/^(?!\.)(?!.*\.\.)[A-Za-z0-9_'+\-.]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/.test(
        customer.email,
      )
    )
      errors.push('邮箱格式有误');
    if (customer.grade && !grades.includes(customer.grade)) errors.push('等级限 S、A、B、C、未评级');
    if (customer.intent && !intents.includes(customer.intent)) errors.push('意向限高、中、低、未知');
    if (customer.tags && (customer.tags.length > 50 || customer.tags.some((s) => s.length > 180)))
      errors.push('最多 50 个标签，单个不超过 180 字');
    const identitiesHere = identities(customer);
    for (const [field, value] of identitiesHere) {
      const match = known.get(field + value);
      if (match) {
        errors.push(field + '与' + match + '重复');
        break;
      }
    }
    for (const [field, value] of identitiesHere)
      if (!known.has(field + value)) known.set(field + value, '第 ' + line + ' 行');
    return { line, customer, errors };
  });
}
