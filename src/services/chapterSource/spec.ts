import type { SourceLabel, SourceLanguage } from './format'
import { SOURCE_LABEL_TEXT } from './format'

const GUIDE: Record<SourceLabel, { zh: string; en: string }> = {
  action: { zh: '可见的外部事件：谁做了什么', en: 'the observable event: who does what' },
  detail: { zh: '必须出现的具体物件或感官细节，写成具体的名词', en: 'a concrete object or sensory detail that must appear; name it, do not characterize it' },
  thought: { zh: '视角人物没说出口的念头', en: 'what the viewpoint character thinks but does not say' },
  dialogue: { zh: '<人物>: 「<原话>」（<这句台词的真实意图>）', en: '<Character>: "<the actual words>" (<what the line is really doing>)' },
  reveal: { zh: '读者在这里得知的信息', en: 'what the reader learns here' },
  withhold: { zh: '不许向读者点破、只能让读者自己感到的东西', en: 'what must stay unsaid so the reader infers it' },
  pace: { zh: '快 | 慢 | 停 | 转场', en: 'fast | slow | pause | transition' },
  summary: { zh: '用一两句叙述带过、不展开成场景的内容', en: 'material to compress into a sentence or two of narration, not a scene' },
}

const ORDER: SourceLabel[] = ['action', 'detail', 'thought', 'dialogue', 'reveal', 'withhold', 'pace', 'summary']

const TEXT = {
  zh: {
    title: '章节源码格式',
    intro: '只记录这一章发生什么、谁想要什么、读者在哪一刻知道什么。不写成段的正文，不渲染气氛。',
    scene: '# 场景 <序号>: <地点> | <时间> | <视角人物>',
    goal: '目标: <视角人物在这个场景里想要什么>',
    beat: '## 节拍 <序号>: <一句话概括这个节拍>',
    rules: [
      '一个节拍只写一个小变化：一个动作、一次回应或一个念头。',
      '细节要具体到有点不相干：物件的磨损、位置、牌子。不要用形容词概括气氛。',
      '对白写人物真会说出口的原话；人物可以答非所问，括号里写这句话没说出口的意图。',
      '留白是硬约束：写明哪些情绪、关系、信息不许点破。',
      '揭示按读者得知的顺序写，不按事情发生的顺序。',
      '每个「## 节拍」下至少两行带标签的内容。',
    ],
  },
  en: {
    title: 'Chapter source format',
    intro: 'Record what happens in the chapter, who wants what, and when the reader learns what. Never write finished prose paragraphs or atmosphere.',
    scene: '# Scene <n>: <place> | <time> | <viewpoint character>',
    goal: 'Goal: <what the viewpoint character wants in this scene>',
    beat: '## Beat <n>: <one line naming the change>',
    rules: [
      'One beat holds one small change: an action, a reply, or a turn of thought.',
      'Details are specific and slightly off-center: wear, position, brand. Never a summary adjective for the mood.',
      'Dialogue is what the character would actually say; people deflect and answer a different question. Record the intent in parentheses.',
      'Withhold is binding: name every feeling, relationship, or fact the prose must not state.',
      'Reveals follow the order the reader learns them, not the order they happened.',
      'Every beat carries at least two labeled lines.',
    ],
  },
}

export function sourceLanguage(language?: string): SourceLanguage {
  return /^(zh|cn|chinese|中文|汉语)/i.test((language ?? '').trim()) ? 'zh' : 'en'
}

/** Names the language of a text itself, for callers that have prose but no project language. */
export function languageOfText(text: string): string {
  const han = text.match(/[\u3400-\u9fff\uf900-\ufaff]/g)?.length ?? 0
  return han * 5 > text.length ? '中文' : 'English'
}

/** The grammar handed to every model that writes or reads chapter source. */
export function chapterSourceSpec(language: string | undefined, beatHint = ''): string {
  const lang = sourceLanguage(language)
  const text = TEXT[lang]
  return [
    text.title,
    text.intro,
    '',
    text.scene,
    text.goal,
    text.beat,
    ...ORDER.map(label => `- ${SOURCE_LABEL_TEXT[label][lang]}: ${GUIDE[label][lang]}`),
    '',
    lang === 'zh' ? '写法：' : 'Rules:',
    ...text.rules.map((rule, index) => `- ${rule}${index === 0 && beatHint ? ` ${beatHint}` : ''}`),
  ].join('\n')
}
