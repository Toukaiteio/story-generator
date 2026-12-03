export type HumanizerSeverity = 'high' | 'medium' | 'low'

export interface HumanizerMatch {
  excerpt: string
  index: number
}

export interface HumanizerRule {
  id: string
  label: string
  severity: HumanizerSeverity
  advice: string
  detect: (text: string) => HumanizerMatch[]
}

function excerptAt(text: string, index: number, length = 90): string {
  const start = Math.max(0, index - 30)
  return text.slice(start, Math.min(text.length, start + length)).replace(/\s+/g, ' ').trim()
}

function phraseDetector(phrases: string[]): (text: string) => HumanizerMatch[] {
  return text => {
    const matches: HumanizerMatch[] = []
    const lower = text.toLowerCase()
    for (const phrase of phrases) {
      let from = 0
      while (from < lower.length) {
        const index = lower.indexOf(phrase.toLowerCase(), from)
        if (index === -1) break
        matches.push({ excerpt: excerptAt(text, index), index })
        from = index + phrase.length
      }
    }
    return matches
  }
}

function patternDetector(pattern: RegExp): (text: string) => HumanizerMatch[] {
  return text => {
    const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
    const regex = new RegExp(pattern.source, flags)
    const matches: HumanizerMatch[] = []
    let match: RegExpExecArray | null
    while ((match = regex.exec(text))) {
      matches.push({ excerpt: excerptAt(text, match.index), index: match.index })
      if (match.index === regex.lastIndex) regex.lastIndex++
    }
    return matches
  }
}

const AI_WORDS = [
  'delve', 'tapestry', 'testament', 'pivotal', 'crucial', 'showcase', 'showcasing',
  'underscore', 'underscores', 'fostering', 'intricate', 'interplay', 'vibrant',
  'enduring', 'garner', 'garnered', 'enhance', 'enhances', 'elevate', 'seamless',
  'leverage', 'robust', 'holistic', 'myriad', 'realm', 'navigate the', 'landscape of',
]

function aiWordDetector(text: string): HumanizerMatch[] {
  const matches: HumanizerMatch[] = []
  const lower = text.toLowerCase()
  for (const word of AI_WORDS) {
    let from = 0
    while (from < lower.length) {
      const index = lower.indexOf(word, from)
      if (index === -1) break
      matches.push({ excerpt: excerptAt(text, index), index })
      from = index + word.length
    }
  }
  return matches
}

function dashDetector(text: string): HumanizerMatch[] {
  return patternDetector(/[—–]|(?:\s--\s)/)(text)
}

function boldDetector(text: string): HumanizerMatch[] {
  return patternDetector(/\*\*[^*\n]{1,60}\*\*/)(text)
}

function repeatedOpeningDetector(text: string): HumanizerMatch[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map(sentence => sentence.trim())
    .filter(Boolean)
  const matches: HumanizerMatch[] = []
  for (let index = 2; index < sentences.length; index++) {
    const current = sentences[index].split(/\s+/)[0]?.toLowerCase()
    const previous = sentences[index - 1].split(/\s+/)[0]?.toLowerCase()
    const before = sentences[index - 2].split(/\s+/)[0]?.toLowerCase()
    if (current && current === previous && current === before) {
      matches.push({ excerpt: `${sentences[index - 2]} ${sentences[index - 1]} ${sentences[index]}`.slice(0, 120), index: 0 })
    }
  }
  return matches
}

function fragmentDetector(text: string): HumanizerMatch[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map(sentence => sentence.trim())
    .filter(Boolean)
  let run = 0
  for (const sentence of sentences) {
    const words = sentence.split(/\s+/).length
    run = words <= 5 ? run + 1 : 0
    if (run >= 3) return [{ excerpt: sentence, index: 0 }]
  }
  return []
}

export function isChineseProse(text: string): boolean {
  const cjk = (text.match(/[\u3400-\u9fff]/g) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  return cjk > 0 && cjk >= latin * 0.5
}

function chineseRepeatedOpeningDetector(text: string): HumanizerMatch[] {
  const sentences = text
    .split(/(?<=[。！？!?])/)
    .map(sentence => sentence.trim())
    .filter(Boolean)
  for (let index = 2; index < sentences.length; index++) {
    const current = sentences[index].slice(0, 2)
    const previous = sentences[index - 1].slice(0, 2)
    const before = sentences[index - 2].slice(0, 2)
    if (current && current === previous && current === before) {
      return [{
        excerpt: `${sentences[index - 2]}${sentences[index - 1]}${sentences[index]}`.slice(0, 120),
        index: 0,
      }]
    }
  }
  return []
}

function chineseFragmentDetector(text: string): HumanizerMatch[] {
  const sentences = text
    .split(/(?<=[。！？!?])/)
    .map(sentence => sentence.trim())
    .filter(Boolean)
  let run = 0
  for (const sentence of sentences) {
    const length = (sentence.match(/[\u4e00-\u9fff]/g) ?? []).length
    const isDialogue = /[“”「」『』"]/.test(sentence)
    run = !isDialogue && length > 0 && length <= 6 ? run + 1 : 0
    if (run >= 3) return [{ excerpt: sentence, index: 0 }]
  }
  return []
}

export const CHINESE_HUMANIZER_RULES: HumanizerRule[] = [
  {
    id: 'zh-chatbot-residue',
    label: '聊天机器人残留',
    severity: 'high',
    advice: '删掉对话包装，只保留内容。',
    detect: patternDetector(/(希望(这|这个回答)?能帮到你|希望这有帮助|这是一个好问题|需要我帮你|要不要我帮你|以下是|总结一下)/),
  },
  {
    id: 'zh-knowledge-disclaimer',
    label: '知识范围免责声明',
    severity: 'high',
    advice: '只写故事里已经确定的事实，删掉不确定声明。',
    detect: patternDetector(/(据我所知|根据现有(资料|信息)|目前(尚)?无法(确认|确定)|截至[^。！？\n]{0,12}(资料|信息)有限|没有(公开|相关)资料)/),
  },
  {
    id: 'zh-staged-runup',
    label: '说明文式铺垫',
    severity: 'high',
    advice: '删掉铺垫，直接进入场景或动作。',
    detect: patternDetector(/(值得注意的是|不得不说|毋庸置疑|毫无疑问|总而言之|总的来说|综上所述|由此可见|不难发现|众所周知|需要指出的是)/),
  },
  {
    id: 'zh-not-x-but-y',
    label: '“不是 X 而是 Y”对仗',
    severity: 'high',
    advice: '直接写出结论，不要用否定加转折的对仗。',
    detect: patternDetector(/(不是|并非|不只是|不仅仅是)[^。！？\n]{0,60}(而是|更是)/),
  },
  {
    id: 'zh-arguing-nobody',
    label: '反驳没人提出的观点',
    severity: 'high',
    advice: '删掉假想的质疑，保留真正的陈述。',
    detect: patternDetector(/(我不是说|这并不是说|别误会|你可能会想|有人可能会说|或许有人会问|有人会问)/),
  },
  {
    id: 'zh-inflated-significance',
    label: '空泛的意义拔高',
    severity: 'high',
    advice: '保留事实，删掉“象征着/见证了/意味深长”这类拔高。',
    detect: patternDetector(/(仿佛|似乎|像是)(在)?(诉说|等待|宣告|见证|提醒|低语|守望)|(彰显|诠释|见证|赋予)[^。！？\n]{0,20}(意义|力量|价值|新的)|(意味深长|耐人寻味|令人深思|令人回味|令人陶醉)/),
  },
  {
    id: 'zh-vague-source',
    label: '模糊的信息来源',
    severity: 'high',
    advice: '点名具体的人或资料，或者删掉这句话。',
    detect: patternDetector(/(专家(认为|表示|指出)|研究表明|数据显示|有分析(认为|指出)|业内人士(表示|认为)|据了解)/),
  },
  {
    id: 'zh-generic-positive-ending',
    label: '空泛的正能量收尾',
    severity: 'high',
    advice: '停在最后一个具体事实上，不要发祝福。',
    detect: patternDetector(/(未来(充满|可期)|前途(无量|一片光明)|让我们一起期待|相信在不久的将来|一切都会好起来)/),
  },
  {
    id: 'zh-cliche-closer',
    label: '套路化结尾金句',
    severity: 'high',
    advice: '删掉金句，停在具体的动作或事实上。',
    detect: patternDetector(/(而)?这一切[，,]?(才)?(刚刚开始|只是开始)|(故事|一切)[，,]?(才)?(刚刚开始|才刚刚开始)|未来的路还很长|前方还有很长的路要走|等待他(们)?的(是|将是)/),
  },
  {
    id: 'zh-eye-cliche',
    label: '眼神/嘴角套话',
    severity: 'high',
    advice: '用具体动作代替“眼中闪过一丝”“嘴角勾起一抹”。',
    detect: patternDetector(/(眼中|眼底|眼神|嘴角|眉宇)(闪过|掠过|划过|勾起|浮现|流露)(一丝|一抹|一缕|一抹弧度|几分)/),
  },
  {
    id: 'zh-air-cliche',
    label: '空气/时间静止套话',
    severity: 'high',
    advice: '写在场的人具体做了什么，不要写空气或时间。',
    detect: patternDetector(/(空气|气氛)(仿佛|似乎|好像)?(凝固|安静下来|变得(凝重|沉重)|静止)|时间(仿佛|似乎)(在这一刻)?(静止|停滞)/),
  },
  {
    id: 'zh-abstract-words',
    label: '抽象大词',
    severity: 'medium',
    advice: '换成具体的物件、动作或对话。',
    detect: patternDetector(/(命运的齿轮|灵魂深处|心底深处|新的篇章|新的画卷|命运的(羁绊|安排)|宿命的(安排|召唤)|救赎|交织成|交织在一起|拉开(了)?序幕)/),
  },
  {
    id: 'zh-vague-emotion',
    label: '模糊的情绪概括',
    severity: 'medium',
    advice: '用身体反应或动作表现情绪，不要写“一种莫名的感觉”。',
    detect: patternDetector(/(一种|某种)(莫名|说不清|难以言喻|前所未有|复杂)的[^。！？\n]{0,12}(感觉|情绪|不安|悸动|冲动)/),
  },
  {
    id: 'zh-translationese',
    label: '翻译腔',
    severity: 'medium',
    advice: '改成中文的自然说法。',
    detect: patternDetector(/(在[^。！？\n]{0,20}的同时|对于[^。！？\n]{0,20}而言|关于[^。！？\n]{0,15}(方面|问题)|使得|被[^。！？\n]{0,12}所|进行(了)?(一次|一番)|作出(了)?[^。！？\n]{0,8}(决定|反应|回应))/),
  },
  {
    id: 'zh-sales-language',
    label: '宣传式措辞',
    severity: 'medium',
    advice: '直接说它是什么、发生了什么。',
    detect: phraseDetector(['令人叹为观止', '美轮美奂', '蔚为壮观', '心驰神往', '流连忘返', '举世闻名', '完美无瑕', '无与伦比']),
  },
  {
    id: 'zh-filler',
    label: '说明文填充词',
    severity: 'low',
    advice: '删掉连接词，直接写下一句。',
    detect: patternDetector(/(事实上|与此同时|换句话说|某种意义上|某种程度上|显而易见)/),
  },
  {
    id: 'zh-repeated-opening',
    label: '连续的相同句首',
    severity: 'low',
    advice: '换主语、合并句子，或改变句首。',
    detect: chineseRepeatedOpeningDetector,
  },
  {
    id: 'zh-dramatic-fragments',
    label: '连续短句排比',
    severity: 'low',
    advice: '把碎片合并成具体的动作或事实。',
    detect: chineseFragmentDetector,
  },
  {
    id: 'zh-bold-decoration',
    label: '装饰性加粗',
    severity: 'medium',
    advice: '删掉正文里的加粗。',
    detect: boldDetector,
  },
  {
    id: 'zh-emoji-decoration',
    label: 'emoji 装饰',
    severity: 'medium',
    advice: '删掉正文和标题里的 emoji。',
    detect: patternDetector(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u),
  },
  {
    id: 'zh-english-ellipsis',
    label: '英文省略号',
    severity: 'low',
    advice: '中文省略号用“……”。',
    detect: patternDetector(/\.{3,}/),
  },
  {
    id: 'zh-straight-quotes',
    label: '直引号',
    severity: 'low',
    advice: '中文对话用“”。',
    detect: patternDetector(/"|(?<=[\u4e00-\u9fff])'|'(?=[\u4e00-\u9fff])/),
  },
]

export function rulesForText(text: string): HumanizerRule[] {
  return isChineseProse(text) ? CHINESE_HUMANIZER_RULES : HUMANIZER_RULES
}

export const HUMANIZER_RULES: HumanizerRule[] = [
  {
    id: 'chatbot-residue',
    label: 'Chatbot residue',
    severity: 'high',
    advice: 'Remove the wrapper and keep the content.',
    detect: patternDetector(/\b(i hope this helps|great question|you'?re absolutely right|that'?s an excellent point|of course!|certainly!|would you like me to|want me to|let me know|here'?s an? (overview|summary|breakdown))\b/i),
  },
  {
    id: 'knowledge-disclaimer',
    label: 'Knowledge-limit disclaimer or guess',
    severity: 'high',
    advice: 'State what the source shows, or cut the sentence. Never present a guess as fact.',
    detect: patternDetector(/\b(as of my last|up to my last training|based on available information|not publicly available|while (specific )?details are (limited|scarce)|it is believed that|likely (grew up|studied|began))\b/i),
  },
  {
    id: 'staged-runup',
    label: 'Staged run-up or announced next point',
    severity: 'high',
    advice: 'Remove the run-up and state the point.',
    detect: patternDetector(/(^|\n)\s*(honestly\?|look,|here'?s the thing|the thing is|let'?s (dive in|explore|break this down)|here'?s what you need to know|without further ado|now let'?s look at|quick note|heads up)|\b(at its core|the real question is|in reality,|what really matters is|fundamentally,)\b/i),
  },
  {
    id: 'not-x-but-y',
    label: 'Not X but Y framing',
    severity: 'high',
    advice: 'State the claim directly.',
    detect: patternDetector(/\b(it'?s|it is|this is|that'?s|that is)\s+not\s+(just|only|merely)\b[^.!?\n]{0,90}\b(it'?s|it is|but)\b|\bnot only\b[^.!?\n]{0,90}\bbut also\b/i),
  },
  {
    id: 'arguing-nobody',
    label: 'Arguing with no one or rejecting a fake alternative',
    severity: 'high',
    advice: 'Remove the unraised objection or fake option; keep any real claim.',
    detect: patternDetector(/\b(i'?m not (saying|arguing|trying to)|this isn'?t (mainly|really|about)|don'?t get me wrong|to be clear,|a tempting (approach|option) would be|you might think|some might say|some would suggest)\b/i),
  },
  {
    id: 'inflated-significance',
    label: 'Inflated significance or legacy',
    severity: 'high',
    advice: 'Keep the fact and drop the significance claim.',
    detect: patternDetector(/\b(stands? as|serves? as (a |an )?(testament|reminder|symbol)|marks? (a )?(pivotal|key|turning)|marking (a )?(pivotal|key|turning)|underscores? (the )?(importance|significance)|reflects? broader|indelible mark|evolving landscape|setting the stage for|deeply rooted)\b/i),
  },
  {
    id: 'shallow-ing',
    label: 'Shallow -ing rider',
    severity: 'high',
    advice: 'Keep only what the source supports; state the effect directly.',
    detect: patternDetector(/,\s*(highlighting|underscoring|emphasizing|ensuring|reflecting|symbolizing|contributing to|cultivating|fostering|encompassing|showcasing)\b/i),
  },
  {
    id: 'sales-language',
    label: 'Sales language',
    severity: 'high',
    advice: 'State what the thing is.',
    detect: phraseDetector([
      'nestled', 'breathtaking', 'stunning', 'renowned', 'must-visit', 'in the heart of',
      'boasts', 'groundbreaking', 'unparalleled', 'world-class', 'vibrant',
    ]),
  },
  {
    id: 'vague-source',
    label: 'Vague source or borrowed authority',
    severity: 'high',
    advice: 'Name a real source and what it said, or remove the claim.',
    detect: patternDetector(/\b(experts (believe|argue|say)|observers have|some critics (argue|say)|industry reports|studies (show|suggest)|sources say|cited in)\b/i),
  },
  {
    id: 'generic-positive-ending',
    label: 'Generic positive ending',
    severity: 'high',
    advice: 'End on the last concrete fact instead of a send-off.',
    detect: patternDetector(/\b(the future looks bright|exciting times (lie ahead|await)|continues? to thrive|major step in the right direction|journey toward excellence)\b/i),
  },
  {
    id: 'ai-words',
    label: 'Overused AI vocabulary',
    severity: 'medium',
    advice: 'Replace with plain words the character would use.',
    detect: aiWordDetector,
  },
  {
    id: 'avoid-is-are',
    label: 'Avoiding is, are, or has',
    severity: 'medium',
    advice: 'Use is, are, or has.',
    detect: patternDetector(/\b(serves as|stands as|represents a|boasts|features)\b/i),
  },
  {
    id: 'dash-overuse',
    label: 'Dash used as a connector',
    severity: 'medium',
    advice: 'Use a period, comma, colon, or parentheses. Keep dashes only if the voice sample uses them.',
    detect: dashDetector,
  },
  {
    id: 'bold-decoration',
    label: 'Decorative bold',
    severity: 'medium',
    advice: 'Remove bold used for decoration.',
    detect: boldDetector,
  },
  {
    id: 'emoji-decoration',
    label: 'Emoji decoration',
    severity: 'medium',
    advice: 'Remove emojis from prose and headings.',
    detect: patternDetector(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u),
  },
  {
    id: 'stacked-qualifiers',
    label: 'Stacked qualifiers',
    severity: 'medium',
    advice: 'Keep only qualifiers the meaning needs.',
    detect: patternDetector(/\b(could potentially|might possibly|possibly be argued|might arguably|in some cases it may)\b/i),
  },
  {
    id: 'formulaic-saying',
    label: 'Formulaic saying',
    severity: 'medium',
    advice: 'Replace the saying with the specific claim.',
    detect: patternDetector(/\b(is the language of|is the currency of|becomes a trap|is not a (tool|feature) but a|the architecture of|the anatomy of)\b/i),
  },
  {
    id: 'filler',
    label: 'Filler phrase',
    severity: 'low',
    advice: 'Cut the filler.',
    detect: patternDetector(/\b(in order to|due to the fact that|at this point in time|in the event that|has the ability to|it is important to note that)\b/i),
  },
  {
    id: 'title-case-heading',
    label: 'Title-case heading',
    severity: 'low',
    advice: 'Use sentence case.',
    detect: patternDetector(/^#{1,6}\s+([A-Z][a-z]+\s+){2,}[A-Z][a-z]+/m),
  },
  {
    id: 'curly-quotes',
    label: 'Curly quotation marks',
    severity: 'low',
    advice: 'Use straight quotes.',
    detect: patternDetector(/[“”]/),
  },
  {
    id: 'hyphen-after-copula',
    label: 'Hyphenated pair after the noun',
    severity: 'low',
    advice: 'Drop the hyphen after the noun.',
    detect: patternDetector(/\b(is|are|was|were)\s+\w+-(quality|driven|known|facing|term|time|party|functional|focused)\b/i),
  },
  {
    id: 'repeated-opening',
    label: 'Repeated sentence openings',
    severity: 'low',
    advice: 'Merge the sentences or change the subject.',
    detect: repeatedOpeningDetector,
  },
  {
    id: 'dramatic-fragments',
    label: 'Row of dramatic fragments',
    severity: 'low',
    advice: 'Merge the fragments into a specific claim.',
    detect: fragmentDetector,
  },
]
