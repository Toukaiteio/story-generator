import { describe, expect, it } from 'vitest'
import {
  auditChapterSource,
  beatTargets,
  joinProse,
  parseChapterSource,
  renderChapterSource,
} from '../format'
import { chapterSourceSpec, languageOfText, sourceLanguage } from '../spec'

const ZH_SOURCE = `# 场景 1: 厨房 | 清晨 | 林霜
目标: 拿走信而不惊动母亲
## 节拍 1: 经过房门
- 动作: 林霜踮脚经过母亲的房门，地板第三块响了一下。
- 细节: 灶台上的粥糊了底。
- 对白: 母亲: 「粥在锅里。」（试探）
- 对白: 林霜: 「不饿了。」
## 节拍 2: 拿信
- 心声: 信不能让母亲看见。
- 留白: 不写明信在哪里。
## 场景二：院子 | 清晨 | 林霜
目标：离开家
### 节拍 3：出门
- 略写: 三天过去。
- 节奏: 快`

const EN_SOURCE = `# Scene 1: Kitchen | Morning | Lin
Goal: take the letter without waking Mother
## Beat 1: Past the door
- Action: Lin tiptoes past the bedroom door.
- Detail: The porridge has burnt at the bottom.
- Dialogue: Mother: "It's on the stove." (probing)
Lin: "Not hungry."
## Beat 2: The letter
- Withhold: never say where the letter is.`

describe('parseChapterSource', () => {
  it('reads Chinese scenes, goals, beats, and labeled lines', () => {
    const source = parseChapterSource(ZH_SOURCE)

    expect(source.lang).toBe('zh')
    expect(source.scenes.map(scene => scene.heading)).toEqual(['厨房 | 清晨 | 林霜', '院子 | 清晨 | 林霜'])
    expect(source.scenes[0].goal).toBe('拿走信而不惊动母亲')
    expect(source.beats.map(beat => beat.title)).toEqual(['经过房门', '拿信', '出门'])
    expect(source.beats[0].lines.map(line => line.label)).toEqual(['action', 'detail', 'dialogue', 'dialogue'])
    expect(source.beats[0].lines[2]).toEqual({ label: 'dialogue', speaker: '母亲', text: '粥在锅里。', note: '试探' })
    expect(source.beats[0].lines[3]).toEqual({ label: 'dialogue', speaker: '林霜', text: '不饿了。' })
    expect(source.beats[1].lines.map(line => line.label)).toEqual(['thought', 'withhold'])
    expect(source.beats[2].lines.map(line => line.label)).toEqual(['summary', 'pace'])
    expect(source.labeled).toBe(8)
    expect(source.unlabeled).toBe(0)
  })

  it('reads English source and a speaker line written without the label', () => {
    const source = parseChapterSource(EN_SOURCE)

    expect(source.lang).toBe('en')
    expect(source.beats.map(beat => beat.title)).toEqual(['Past the door', 'The letter'])
    expect(source.beats[0].lines[2]).toEqual({ label: 'dialogue', speaker: 'Mother', text: "It's on the stove.", note: 'probing' })
    expect(source.beats[0].lines[3]).toEqual({ label: 'dialogue', speaker: 'Lin', text: 'Not hungry.' })
    expect(source.beats[1].lines[0].label).toBe('withhold')
  })

  it('treats an unlabeled line as a continuation of the line above it', () => {
    const source = parseChapterSource('## 节拍 1: 标题\n- 动作: 第一句\n没有标签的第二句')

    expect(source.beats[0].lines[0].text).toBe('第一句没有标签的第二句')
    expect(source.labeled).toBe(1)
    expect(source.unlabeled).toBe(1)
  })

  it('ignores code fences and blank lines', () => {
    const source = parseChapterSource('```\n\n## 节拍 1: x\n- 动作: y\n```')

    expect(source.beats).toHaveLength(1)
    expect(source.beats[0].lines).toEqual([{ label: 'action', text: 'y' }])
  })
})

describe('renderChapterSource', () => {
  it('writes canonical numbers and label spellings', () => {
    const text = renderChapterSource(parseChapterSource(ZH_SOURCE))

    expect(text).toContain('# 场景 2: 院子 | 清晨 | 林霜')
    expect(text).toContain('## 节拍 3: 出门')
    expect(text).toContain('- 对白: 母亲: 「粥在锅里。」（试探）')
    expect(text.indexOf('## 节拍 1')).toBeLessThan(text.indexOf('## 节拍 3'))
  })

  it('round-trips: rendering a parsed source and parsing it again changes nothing', () => {
    const first = parseChapterSource(ZH_SOURCE)
    const second = parseChapterSource(renderChapterSource(first))

    expect(second.scenes).toEqual(first.scenes)
    expect(second.beats).toEqual(first.beats)
    expect(second.unlabeled).toBe(0)
  })

  it('uses English words for English source', () => {
    const text = renderChapterSource(parseChapterSource(EN_SOURCE))

    expect(text).toContain('# Scene 1: Kitchen | Morning | Lin')
    expect(text).toContain('- Dialogue: Mother: "It\'s on the stove." (probing)')
  })
})

describe('auditChapterSource', () => {
  it('passes a well-formed source', () => {
    expect(auditChapterSource(ZH_SOURCE, { minBeats: 3 })).toEqual({ beats: 3, issues: [] })
  })

  it('reports prose without beats and without labels', () => {
    const audit = auditChapterSource('夜色很美，她想起了很多年前的事。那时他们都还年轻。')

    expect(audit.beats).toBe(0)
    expect(audit.issues.join('\n')).toContain('No beats found')
    expect(audit.issues.join('\n')).toContain('Most lines are unlabeled')
  })

  it('reports too few beats and empty beats', () => {
    const audit = auditChapterSource('## 节拍 1: a\n- 动作: x\n## 节拍 2: b', { minBeats: 5 })

    expect(audit.issues.join('\n')).toContain('at least 5')
    expect(audit.issues.join('\n')).toContain('1 beat(s) have no content lines')
  })

  it('treats placeholder text as empty', () => {
    expect(auditChapterSource('...').issues).toContain('The chapter source is empty.')
  })
})

describe('beatTargets', () => {
  it('derives the beat count from the target length and the reference density', () => {
    expect(beatTargets(2000, 100)).toEqual({ targetBeats: 20, minBeats: 16 })
    expect(beatTargets(2000, 50)).toEqual({ targetBeats: 40, minBeats: 32 })
  })

  it('keeps a floor and a ceiling', () => {
    expect(beatTargets(300, 100).targetBeats).toBe(6)
    expect(beatTargets(20000, 35).targetBeats).toBe(120)
    expect(beatTargets(300, 400).minBeats).toBe(5)
  })
})

describe('joinProse', () => {
  it('adds a space only where Latin text needs one', () => {
    expect(joinProse('abc.', 'Def')).toBe('abc. Def')
    expect(joinProse('了。', '他')).toBe('了。他')
    expect(joinProse('said.”', 'Next')).toBe('said.” Next')
  })
})

describe('chapter source spec', () => {
  it('is written in Chinese for a Chinese project and carries the beat hint', () => {
    const spec = chapterSourceSpec('中文', '每个节拍大约一百字。')

    expect(spec).toContain('章节源码格式')
    expect(spec).toContain('- 对白: <人物>: 「<原话>」')
    expect(spec).toContain('一个念头。 每个节拍大约一百字。')
  })

  it('is written in English otherwise', () => {
    const spec = chapterSourceSpec('English')

    expect(spec).toContain('Chapter source format')
    expect(spec).toContain('- Withhold: what must stay unsaid')
    expect(spec).toContain('One beat holds one small change: an action, a reply, or a turn of thought.')
  })

  it('detects the language of a text', () => {
    expect(sourceLanguage('zh-CN')).toBe('zh')
    expect(sourceLanguage('日本語')).toBe('en')
    expect(languageOfText('这是一段中文正文，用来判断语言。')).toBe('中文')
    expect(languageOfText('A line of English prose.')).toBe('English')
  })
})
