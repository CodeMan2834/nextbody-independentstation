import { owners, shift, stages, type Customer, type Data, type Meeting, type Stage } from './model';

// Synthetic fixtures only. Dates are offsets from the Beijing calendar day supplied by the caller.
const markets = [
  ['阿联酋', 'Asia/Dubai', 'Omar Saeed|Maya Khalil|Rana Abbas|Samir Mansour|Zain Nader|Leila Hamid'],
  ['新加坡', 'Asia/Singapore', 'Amelia Tan|Julian Teo|Ryan Koh|Ivy Lim|Ethan Goh|Alicia Wong'],
  ['德国', 'Europe/Berlin', 'Lara Wolf|Jonas Lang|Sven Kaiser|Greta Vogt|Erik Berg|Nina Brandt'],
  ['英国', 'Europe/London', 'Alice Grey|Felix Hall|Noah Walsh|Lexi Moss|Will King|Mae Brooks'],
  ['沙特阿拉伯', 'Asia/Riyadh', 'Layla Faris|Ali Anwar|Sara Adel|Hasan Karim|Yara Hamad|Tariq Rami'],
  ['泰国', 'Asia/Bangkok', 'Mali Chai|Niran Suda|Ploy Kamon|Arthit Preecha|Nicha San|Krit Tawan'],
  ['法国', 'Europe/Paris', 'Hugo Petit|Lise Roussel|Romain Dupont|Chloe Perrin|Jean Paulin|Adele Colin'],
  ['俄罗斯', 'Europe/Moscow', 'Lev Orlov|Vera Sokolova|Mark Ivanov|Anya Fomina|Dima Lebedev|Alina Belova'],
  ['荷兰', 'Europe/Amsterdam', 'Mila Smit|Joris Bakker|Noor Visser|Luuk Prins|Iris Vos|Koen de Wit'],
  ['马来西亚', 'Asia/Kuala_Lumpur', 'Daniel Yap|Amira Noor|Sarah Low|Adam Musa|Marcus Ong|Ai Ling'],
  ['意大利', 'Europe/Rome', 'Alessia Riva|Luca Conti|Mia Bassi|Piero Ferri|Sofia Ricci|Fabio Rossi'],
  ['西班牙', 'Europe/Madrid', 'Leo Vega|Sofia Mora|Bruno Ruiz|Pilar Diaz|Marc Cruz|Eva Ortiz'],
  ['印度尼西亚', 'Asia/Jakarta', 'Dian Putra|Rudi Wijaya|Ayu Sari|Bima Yusuf|Rina Utami|Adi Santoso'],
  ['卡塔尔', 'Asia/Qatar', 'Sami Saleh|Hana Zakir|Ali Mansour|Dana Nasir|Bilal Issa|Aya Rahim'],
  ['波兰', 'Europe/Warsaw', 'Julia Nowak|Tomasz Lis|Anna Mazur|Jan Wilk|Zofia Pawlak|Adam Kruk'],
  ['越南', 'Asia/Ho_Chi_Minh', 'Lan Nguyen|Nam Tran|Minh Vo|Anh Luong|Bao Pham|Thao Le'],
  ['瑞典', 'Europe/Stockholm', 'Erik Lund|Ebba Lind|Bo Nilsson|Linnea Falk|Nils Dahl|Freja Holm'],
  ['菲律宾', 'Asia/Manila', 'Liza Ramos|Carlo Santos|Nina Castro|Luis Vega|Vera Flores|Paulo Lim'],
] as const;

type Action = [day: number, time: string, kind: string, text: string];
type Dossier = {
  name: string;
  market: number;
  contact: string;
  type: string;
  source: string;
  owner: number;
  product: string;
  age: number;
  status: string;
  due: number;
  next: string;
  summary: string;
  deal?: [title: string, stage: Stage, value: number, closeIn: number];
  events: Action[];
};

const priority: Dossier[] = [
  {
    name: 'Arvello Fitness',
    market: 0,
    contact: 'Nora Salim',
    type: '器材经销商',
    source: 'Dot 拓客',
    owner: 0,
    product: 'X60',
    age: 32,
    status: '待我方回复',
    due: -2,
    next: '回复迪拜首批 6 台的到岸报价',
    summary: '迪拜展厅试用后，采购经理想先向两家连锁健身房供货。报价需列出运费和培训费用。',
    deal: ['迪拜经销首单', '商务洽谈', 34800, 9],
    events: [
      [-19, '16:20', '邮件', '已发送英文报告样张和展厅演示视频。'],
      [-7, '17:00', '会议', '采购与技术团队参加演示，确认先按 6 台核算。'],
      [-3, '15:42', '客户回复', '能否分别列出到迪拜的海运费和首次培训费用？'],
    ],
  },
  {
    name: 'Kinetra Motion',
    market: 2,
    contact: 'Lena Hartwig',
    type: '康复中心',
    source: '展会',
    owner: 0,
    product: 'OneScan',
    age: 24,
    status: '待我方回复',
    due: -1,
    next: '发送步态报告样张和试用安排',
    summary: '柏林两家门诊计划在康复复评中引入步态分析。治疗师希望先查看左右脚对照报告。',
    deal: ['柏林门诊试用', '演示试用', 12400, 18],
    events: [
      [-12, '17:30', '跟进', '与治疗师确认复评流程，每周约有 40 位复诊患者。'],
      [-2, '19:10', '客户回复', '请发一份去除个人信息的报告，并推荐合适的试用时间。'],
    ],
  },
  {
    name: 'Solevia Labs',
    market: 3,
    contact: 'Elliot Reed',
    type: '足矫机构',
    source: '转介绍',
    owner: 1,
    product: 'F20',
    age: 46,
    status: '已跟进',
    due: -3,
    next: '核对合同中的安装与验收条款',
    summary: '伦敦足矫实验室已完成样件比对。采购方要求在签约前写明验收标准和到场培训天数。',
    deal: ['足矫实验室扩建', '商务洽谈', 21600, 5],
    events: [
      [-25, '18:10', '跟进', '已交付测试样件，等待技师完成尺寸比对。'],
      [-9, '17:40', '客户回复', '样件通过内部测试，合同中需要明确培训安排。'],
      [-5, '16:05', '邮件', '发送修订版合同，验收清单待技术团队复核。'],
    ],
  },
  {
    name: 'Northway Athletics',
    market: 4,
    contact: 'Yusuf Rahman',
    type: '连锁健身房',
    source: '官网询盘',
    owner: 0,
    product: 'X60',
    age: 9,
    status: '待我方回复',
    due: -1,
    next: '确认利雅得新店的设备摆放尺寸',
    summary: '新店入口计划设置体测区。运营经理发来平面图，需要核对通行空间和设备朝向。',
    deal: ['新店体测区规划', '需求确认', 17400, 28],
    events: [
      [-6, '15:10', '邮件', '已询问体测区尺寸及会员入场动线。'],
      [-2, '16:32', '客户回复', '入口左侧可预留一块靠墙区域，附门店平面图。'],
    ],
  },
  {
    name: 'Orvena Sport',
    market: 6,
    contact: 'Camille Bouvet',
    type: '器材经销商',
    source: '展会',
    owner: 2,
    product: 'X60',
    age: 35,
    status: '等客户回复',
    due: -2,
    next: '询问里昂展厅的样机审批进度',
    summary: '经销商有意采购两台样机，区域负责人正在核对季度预算。',
    deal: ['里昂展厅样机', '商务洽谈', 11600, 12],
    events: [
      [-17, '16:00', '会议', '区域负责人希望培训当地教练独立完成体测。'],
      [-8, '18:50', '邮件', '已发送两台样机的报价和远程培训计划。'],
    ],
  },
  {
    name: 'Acora Health',
    market: 1,
    contact: 'Rachel Ng',
    type: '健康管理中心',
    source: '官网询盘',
    owner: 0,
    product: 'X60',
    age: 15,
    status: '已跟进',
    due: 0,
    next: '演示会员初测和复测流程',
    summary: '新加坡旗舰店将体测纳入私教首课。店长和教练主管一起参加线上演示。',
    deal: ['旗舰店体测方案', '演示试用', 12800, 16],
    events: [
      [-8, '11:05', '客户回复', '私教团队尤其想知道如何向会员解释复测变化。'],
      [-2, '09:40', '会议邀约', '店长已确认演示时间，预留 30 分钟。'],
    ],
  },
  {
    name: 'Stridefield Studio',
    market: 5,
    contact: 'Araya Lert',
    type: '跑步工作室',
    source: '转介绍',
    owner: 0,
    product: 'OneScan',
    age: 13,
    status: '已跟进',
    due: 0,
    next: '与曼谷教练组确认试用方案',
    summary: '跑步教练希望在训练前后比较足底受力。试用期间需要安排一场远程培训。',
    deal: ['跑步工作室试点', '需求确认', 7800, 23],
    events: [
      [-6, '14:15', '客户回复', '希望教练团队先上手操作，再讨论是否采购。'],
      [-1, '15:28', '会议邀约', '已向两位教练发送会议链接及操作视频。'],
    ],
  },
  {
    name: 'Velora Performance',
    market: 0,
    contact: 'Mariam Khaled',
    type: '连锁健身房',
    source: '展会',
    owner: 0,
    product: 'X60',
    age: 39,
    status: '已跟进',
    due: 0,
    next: '敲定首批门店交付计划',
    summary: '客户计划分两批覆盖阿布扎比的 8 家门店。商务条款已确认，首批门店仍需排序。',
    deal: ['八店分批交付', '商务洽谈', 46400, 6],
    events: [
      [-10, '15:00', '会议', '财务团队接受分批交付方案，要求单独列出各店收货信息。'],
      [-2, '14:16', '会议邀约', '采购总监已确认参加交付排期会。'],
    ],
  },
  {
    name: 'FormaStep BV',
    market: 8,
    contact: 'Lotte Kuiper',
    type: '鞋履品牌',
    source: 'Dot 拓客',
    owner: 1,
    product: 'F20',
    age: 22,
    status: '已跟进',
    due: 0,
    next: '向研发团队演示足部扫描',
    summary: '鹿特丹设计团队计划把门店采集的足型数据用于定制鞋履，希望先验证样本流程。',
    deal: ['门店定制鞋履试点', '演示试用', 9400, 20],
    events: [
      [-11, '17:30', '跟进', '已梳理从门店扫描到研发打样的操作步骤。'],
      [-3, '18:12', '会议邀约', '产品经理确认参会，研发主管待定。'],
    ],
  },
  {
    name: 'Nordvale Rehab',
    market: 16,
    contact: 'Alma Nyberg',
    type: '康复中心',
    source: '官网询盘',
    owner: 0,
    product: 'OneScan',
    age: 3,
    status: '待我方回复',
    due: 0,
    next: '回复康复科的场地要求',
    summary: '客户希望在现有治疗室布置步态测试区，正在比较两个房间的动线。',
    events: [[-1, '18:05', '客户回复', '治疗室有两种布局，请提供测试区的空间要求。']],
  },
  {
    name: 'Peaklane Group',
    market: 9,
    contact: 'Grace Tan',
    type: '器材经销商',
    source: 'Dot 拓客',
    owner: 2,
    product: 'X60',
    age: 17,
    status: '待我方回复',
    due: 0,
    next: '补发英文培训课程大纲',
    summary: '吉隆坡渠道商正在评估售后人力投入，希望先了解经销商培训的时长和内容。',
    deal: ['马来西亚渠道合作', '需求确认', 28600, 32],
    events: [
      [-8, '10:05', '邮件', '已发送产品资料和售后服务说明。'],
      [-1, '14:50', '客户回复', '希望能提前给培训负责人一份英文课程大纲。'],
    ],
  },
  {
    name: 'Zenova Care',
    market: 7,
    contact: 'Mila Volkova',
    type: '足矫机构',
    source: '转介绍',
    owner: 3,
    product: 'F20',
    age: 6,
    status: '待我方回复',
    due: 0,
    next: '确认样件寄送地址和收件人',
    summary: '莫斯科足矫技师希望先核对扫描样件，以便评估后续打样流程。',
    events: [[-1, '17:25', '客户回复', '技师可以接收测试样件，请先确认寄送方式。']],
  },
];

// Six cohorts of 18, one contact per market in each cohort.
const brands = [
  'Triavon Altivex Veldora Everstride Norafel Kivello Livarel Maxoria Solvyn Wellhaven Tavico Bravelle Aerolia MedinaRise Calvero ActiveFern Salvik ArborPeak',
  'Karven Eldoria Aldeva MotionRow Remara SoftPeak Alvero Dovora Cambrell FormVale Veluno Harova Parvara PrimeLynx Evanto Linkora Vellstrand Kinfield',
  'Meralta Nevia Fitbogen Elmsford Zayvia Alvora Pasovia Atletika Cloudheel Lumara Avelio Altoria ForwardBay Baystone Invello Sunridge Lindharbor GrandStride',
  'Oryvia Waycrest Kernova Alderton Dalmar Nextvale Solenne Avrora Fitmeer Eastgrove Belloro Lomera Strivana Ovalis Movero Alderpath Norvella Capeview',
  'SaffronHill Gleamora Kraftline Willowdeck Rayhan Flowward Lunavel Paventa Valehaven Stepcrest Montera Alvire Riseridge Dunecrest Movebridge Greenrise Norlind Highfield',
  'Aurevia Stridelyne Feldora Quillstone Levantia Oakmark Perivale Vostella Havenstrand Mindora Rovella Nuvino Arborwell CoastPeak Flexoria Windcrest Lundora Bluequay',
]
  .join(' ')
  .split(' ');

const profiles = [
  ['X60', '器材经销商', 'Fitness Supply', '展厅样机', '为合作健身房提供体测设备', '渠道培训安排', 11600],
  ['F20', '鞋履品牌', 'Footwear', '定制鞋履', '在门店采集足型数据', '门店扫描流程', 9400],
  ['OneScan', '康复中心', 'Rehab', '复评项目', '对比康复训练前后的步态', '复评报告格式', 7800],
  ['X60', '连锁健身房', 'Athletics', '新店采购', '将体成分评估纳入私教课', '教练操作培训', 23200],
  ['X60', '健康管理中心', 'Wellness', '会员体测', '为新会员建立体测档案', '首次体测时间', 6400],
  ['OneScan', '运动实验室', 'Motion Lab', '跑姿分析', '在跑步训练中跟踪足底受力', '足底压力报告', 15400],
  ['F20', '足矫机构', 'Orthotics', '足矫工作室', '为定制鞋垫获取足部尺寸', '打样数据要求', 4700],
  ['X60', '私教工作室', 'Training Club', '私教体验区', '将体态评估融入课程咨询', '会员报告样张', 5800],
] as const;

const id = (prefix: string, i: number) => prefix + String(i + 1).padStart(3, '0');

export function seed(today: string): Data {
  const data: Data = { customers: [], deals: [], meetings: [] };
  const day = (offset: number) => shift(today, offset);
  const instant = (offset: number, time: string) =>
    new Date(day(offset) + 'T' + time + ':00+08:00').toISOString();

  function add(entry: Dossier) {
    const i = data.customers.length;
    const customerId = id('c', i);
    const [country, zone] = markets[entry.market];
    const domain = entry.name.toLowerCase().replace(/[^a-z]/g, '');
    const created = day(-entry.age);
    const history: Customer['history'] = [
      {
        at: instant(-entry.age, '09:00'),
        kind: '建档',
        text: entry.source + ' · ' + entry.contact + '，' + entry.type,
      },
      ...entry.events.map(([d, t, kind, text]) => ({ at: instant(d, t), kind, text })),
    ];
    if (entry.deal) {
      const [title, stage, value, closeIn] = entry.deal;
      data.deals.push({
        id: id('d', data.deals.length),
        customerId,
        owner: owners[entry.owner],
        qualification:
          entry.source === '展会' ? '现场或电话确认' : entry.source === '官网询盘' ? '明确询盘' : '有效回复',
        reason: stage === '已失单' ? '本轮采购预算未获批准' : '',
        title: entry.product + ' · ' + title,
        product: entry.product,
        stage,
        value,
        closeDate: day(closeIn),
        created: day(2 - entry.age),
      });
      history.push({ at: instant(2 - entry.age, '12:15'), kind: '商机', text: '建立商机 · ' + title });
    }
    data.customers.push({
      id: customerId,
      name: entry.name,
      country,
      zone,
      contact: entry.contact,
      type: entry.type,
      owner: owners[entry.owner] || '',
      source: entry.source,
      product: entry.product,
      created,
      email: entry.contact.split(' ')[0].toLowerCase() + '@' + domain + '.example',
      phone: country === '英国' ? '+44 7700 900' + customerId.slice(1) : '',
      status: entry.status,
      next: entry.next,
      due: entry.next ? day(entry.due) : '',
      summary: entry.summary,
      history: history.sort((a, b) => b.at.localeCompare(a.at)),
    });
  }

  priority.forEach(add);
  for (const [index, brand] of brands.entries()) {
    const market = index % markets.length;
    const contact = markets[market][2].split('|')[Math.floor(index / markets.length)];
    const [product, type, suffix, title, need, topic, base] =
      profiles[(index * 3 + Math.floor(index / 8)) % profiles.length];
    const entry: Dossier = {
      name: brand + ' ' + suffix,
      market,
      type,
      contact,
      product,
      owner: (index + Math.floor(index / 5)) % owners.length,
      source: ['官网询盘', 'Dot 拓客', '展会', 'Dot 拓客', '转介绍'][index % 5],
      age: 9 + ((index * 13) % 48),
      status: '已跟进',
      due: 1 + (index % 12),
      summary: '客户希望' + need + '，重点关注' + topic + '。',
      next: '确认' + topic,
      events: [],
    };

    if (index < 24) {
      const step = index % 4;
      entry.deal = [
        title,
        stages[Math.min(step, 2)],
        base * (1 + (index % 3)),
        entry.due + [23, 16, 8, 3][step],
      ];
      entry.status = index % 3 === 0 ? '等客户回复' : '已跟进';
      entry.events.push(
        [3 - entry.age, '16:20', '客户回复', '希望' + need + '，请提供相关案例。'],
        [
          -1 - (index % 4),
          '17:35',
          '邮件',
          ['已发送需求清单。', '已共享演示提纲。', '已附上报价和交付周期。', '发送合同修订稿。'][step],
        ],
      );
      entry.next = ['确认' + topic, '准备' + title + '演示', '跟进报价反馈', '复核交付条款'][step];
    } else if (index < 40) {
      const previous = index >= 32;
      const closed = -(2 + (index % 8) * 3 + (previous ? 30 : 0));
      const won = index % 8 < (previous ? 4 : 6);
      entry.age = Math.min(59, 15 - closed + (index % 5));
      entry.deal = [title, won ? '已赢单' : '已失单', base * (1 + (index % 2)), closed];
      entry.summary += won ? '双方已签约。' : '本轮采购预算未获批准。';
      entry.events.push(
        [closed - 4, '15:20', '邮件', '提交最终报价和培训计划。'],
        [closed, '17:00', '商机', won ? '已签署采购合同，转入交付。' : '客户确认暂停采购，关闭本次商机。'],
      );
      entry.next = won ? (previous ? '回访首月使用情况' : '确认培训进度') : '';
      if (!won) entry.status = '已停联';
    } else if (index < 52) {
      entry.age = Math.floor((index - 40) / 3);
      entry.status = '待首次联系';
      if (index < 44) entry.owner = -1;
      entry.next = '核实联系人并发送' + product + '介绍';
      entry.summary = entry.type + '，拟了解其是否计划' + need + '。';
    } else if (index % 11 === 0) {
      entry.status = '已停联';
      entry.next = '';
      entry.summary = '联系人已明确要求停止产品推介。';
      entry.events.push([-6, '16:00', '客户回复', '已确认退订，不再安排后续联系。']);
    } else {
      entry.age = 5 + ((index * 17) % 45);
      const waiting = index % 3 !== 0;
      entry.status = waiting ? '等客户回复' : '已跟进';
      entry.next = waiting ? '跟进' + product + '资料反馈' : '补充' + topic;
      entry.events.push([
        2 - entry.age,
        '14:10',
        '邮件',
        '已发送' + product + '介绍和' + type + '应用案例。',
      ]);
      if (!waiting) entry.events.push([-2, '15:45', '跟进', '通话中了解客户对' + topic + '的具体要求。']);
    }
    add(entry);
  }

  function meet(
    customerIndex: number,
    offset: number,
    time: string,
    minutes: number,
    title: string,
    note: string,
    status: Meeting['status'],
    mode = '线上会议',
  ) {
    const customer = data.customers[customerIndex];
    data.meetings.push({
      id: id('m', data.meetings.length),
      customerId: customer.id,
      title,
      note,
      start: instant(offset, time),
      minutes,
      mode,
      status,
    });
  }

  meet(5, 0, '09:30', 30, 'X60 会员体测演示', '店长与教练主管参加，预留 10 分钟答疑。', '已确认');
  meet(6, 0, '11:00', 45, '曼谷教练组试用沟通', '确认场地、训练频次和试用周期。', '已确认');
  meet(7, 0, '15:00', 30, '阿布扎比交付排期', '核对首批门店清单及培训联系人。', '已确认');
  meet(8, 0, '17:30', 45, 'F20 足型采集演示', '邀请客户研发团队参加样件讨论。', '邀约中');
  meet(0, -7, '17:00', 45, 'X60 经销方案演示', '确认首批采购数量。', '已完成');
  meet(4, -17, '16:00', 30, '里昂展厅样机沟通', '讨论样机培训方案。', '已完成');
  meet(7, -10, '15:00', 30, '分批交付方案沟通', '财务团队确认分批交付。', '已完成');

  for (let i = 0; i < 18; i++) {
    const ci = priority.length + i;
    const customer = data.customers[ci];
    const future = i < 10;
    const offset = future ? 1 + (i % 7) : -(1 + (i % 7));
    const time = customer.zone.startsWith('Europe') ? (i % 2 ? '16:30' : '18:00') : i % 2 ? '14:00' : '15:30';
    const title = customer.product + [' 需求访谈', ' 远程演示', ' 报价沟通', ' 合同复核'][i % 4];
    const note = [
      '梳理场地和使用对象。',
      '演示操作流程并解答技术问题。',
      '逐项核对设备与培训费用。',
      '确认付款和验收节点。',
    ][i % 4];
    const status = future ? (i % 3 ? '已确认' : '邀约中') : i === 12 ? '已取消' : '已完成';
    meet(ci, offset, time, i % 4 === 1 ? 45 : 30, title, note, status, i % 4 === 0 ? '电话' : '线上会议');
    if (future) {
      customer.due = day(offset);
      customer.next = (status === '已确认' ? '参加' : '确认') + title;
      customer.status = status === '已确认' ? '已跟进' : '等客户回复';
    }
    customer.history.push({
      at: instant(future ? -1 : offset, time),
      kind: future ? '会议邀约' : '会议',
      text: title + ' · ' + status,
    });
    customer.history.sort((a, b) => b.at.localeCompare(a.at));
  }
  return data;
}
