export type HumanizerMode = 'fiction' | 'nonfiction' | 'structured' | 'copy'

export interface HumanizerDirectiveOptions {
  voiceSample?: string
  mode?: HumanizerMode
  /** Project language, e.g. zh, 中文, Chinese, English. */
  language?: string
}

function isChineseLanguage(language?: string) {
  return /^(zh|cn|chinese|中文|汉语)/i.test((language ?? '').trim())
}

const CORE_RULES = [
  'State the point directly. Lead with the action, decision, or concrete fact.',
  'Vary sentence openings and lengths. Do not force triads or repeat a sentence opening.',
  'Use plain verbs: is, are, has. Do not write "serves as", "boasts", or "features" instead.',
  'Keep specific details, mixed feelings, and uneven rhythm; they carry voice.',
]

const FORBIDDEN = [
  '"Not X but Y" framing, "not only... but also", and clipped negative endings.',
  'One-line closers, dramatic fragment rows, and aphorisms that restate the previous sentence.',
  'Staged run-ups: "Let\'s dive in", "Here\'s the thing", "Honestly?", "At its core".',
  'Arguing with no one, or rejecting a fake alternative no reader considered.',
  'Inflated significance: "marking a pivotal moment", "underscores the importance", "setting the stage".',
  'Sales language: "nestled", "breathtaking", "vibrant", "renowned", "in the heart of".',
  'Shallow -ing riders: "..., highlighting/symbolizing/reflecting/showcasing ...".',
  'Vague authority: "experts believe", "observers have noted", "studies show" without a named source.',
  'Stacked qualifiers: "could potentially", "might arguably", "possibly be argued".',
  'Formulaic sayings: "X is the language of Y", "X becomes a trap".',
  'Chatbot residue, knowledge-limit disclaimers, sycophancy, and generic positive endings.',
  'Filler: "in order to", "due to the fact that", "it is important to note that".',
]

const FORMAT_RULES = [
  'No em dashes or en dashes unless the voice sample uses them at a similar rate. Replace with a period, comma, colon, or parentheses.',
  'No emojis, decorative bold, or Title Case headings.',
  'Use straight quotation marks.',
  'Do not restate a heading in the first sentence under it.',
]

const CHINESE_CORE_RULES = [
  '直接写发生了什么：动作、物件、对话、可观察的细节。',
  '句子开头和长短要变化，不要连续用同一种句式。',
  '情绪用动作、身体反应和细节表现，不要写“他感到”“他明白”“他知道”来解释。',
  '保留具体、矛盾、不整齐的细节，它们构成声音。',
]

const CHINESE_FORBIDDEN = [
  '“不是……而是……”“不仅……而且……”这类对仗揭示句；直接写出结论。',
  '“值得注意的是”“总的来说”“由此可见”“不难发现”“众所周知”等说明文腔。',
  '“仿佛在诉说着”“眼中闪过一丝”“嘴角勾起一抹”“空气仿佛凝固”“时间仿佛静止”等套话。',
  '“命运的齿轮”“灵魂深处”“新的篇章”“画卷”“交织”“宿命”“救赎”等抽象大词。',
  '金句收尾：“而这一切，才刚刚开始”“未来的路还很长”“等待他的是……”。',
  '翻译腔：“在……的同时”“对于……而言”“使得”“进行了……”“被……所”。',
  '装饰性加粗、emoji、英文式标题大写。',
]

const CHINESE_FORMAT_RULES = [
  '中文对话用“”，省略用“……”，不要用英文引号或 ...。',
  '用逗号、句号、冒号、括号代替“——”串联句子；人物被打断时才用破折号。',
]

function buildChineseHumanizerDirective(options: HumanizerDirectiveOptions): string {
  const sample = options.voiceSample?.trim()
  const voice = sample
    ? `模仿这段文字的节奏、用词、标点和刻意保留的怪癖：\n"""\n${sample.slice(0, 1600)}\n"""`
    : ''
  return [
    '中文行文规则。这些规则约束你写的小说正文。',
    '小说可以虚构细节。人名、日期、数字、引语必须与项目数据一致；不要把虚构细节写成现实事实。',
    voice,
    '始终：\n- ' + CHINESE_CORE_RULES.join('\n- '),
    '禁止：\n- ' + CHINESE_FORBIDDEN.join('\n- '),
    '格式：\n- ' + CHINESE_FORMAT_RULES.join('\n- '),
    '写完前重读一遍节奏，确认没有添加或丢失事实。',
  ].filter(Boolean).join('\n\n')
}

export function buildHumanizerDirective(options: HumanizerDirectiveOptions = {}): string {
  if (isChineseLanguage(options.language)) return buildChineseHumanizerDirective(options)
  const mode = options.mode ?? 'fiction'
  const sample = options.voiceSample?.trim()
  const scope = mode === 'structured'
    ? 'Apply these rules to every prose value you write. Leave JSON keys, code, and syntax untouched.'
    : mode === 'copy'
      ? 'These rules govern all user-facing copy and UI text.'
      : 'These rules govern the prose you write for this story.'

  const voice = sample
    ? `Match this writing sample's rhythm, diction, punctuation, and deliberate quirks. Its dash rate overrides the dash rule:\n"""\n${sample.slice(0, 1600)}\n"""`
    : ''

  const fictionNote = mode === 'fiction'
    ? 'Fiction may invent story details. Keep every name, date, number, and quote consistent with the project data, and never present an invented detail as real-world fact. Keep the narrator\'s voice and the character\'s diction.'
    : 'Do not add any factual claim that is not in the source, and do not lose any claim the source makes.'

  return [
    'Human prose rules. ' + scope,
    fictionNote,
    voice,
    'Always:\n- ' + CORE_RULES.join('\n- '),
    'Never:\n- ' + FORBIDDEN.join('\n- '),
    'Formatting:\n- ' + FORMAT_RULES.join('\n- '),
    'Before returning: reread the prose for rhythm, and confirm no fact was added or lost.',
  ].filter(Boolean).join('\n\n')
}

/** Compact pre-send checklist for prose generators; applied before the text leaves the model. */
export function buildGenerationChecklist(language?: string): string {
  if (isChineseLanguage(language)) {
    return [
      '写每一节之前，逐句检查：',
      '- 句子开头和长短有没有变化？',
      '- 有没有“不是……而是……”“仿佛在诉说着”“眼中闪过一丝”“空气凝固了”“命运的齿轮”这类套话？',
      '- 情绪是不是用动作、身体反应和细节写的，而不是直接解释？',
      '- 结尾有没有“而这一切，才刚刚开始”这类金句？',
      '有就当场改写，再把改好的正文放进 write_chapter.content。',
    ].join('\n')
  }
  return [
    'Before sending each section, check every sentence:',
    '- Do sentence openings and lengths vary?',
    '- Did you use "not X but Y", stock phrases, abstract big words, or a summary closer?',
    '- Is emotion shown through action and detail instead of explained?',
    'Rewrite any sentence that fails, then put only the corrected prose in write_chapter.content.',
  ].join('\n')
}

export function withHumanizer(prompt: string, options: HumanizerDirectiveOptions = {}): string {
  return `${prompt}\n\n${buildHumanizerDirective(options)}`
}
