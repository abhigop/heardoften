// Local, deterministic classification and retrieval. No network calls or model keys.
// Classification alone must never group feedback. Topics use independent evidence.
const list = (words) => words.split(/\s+/).filter(Boolean)
const set = (words) => new Set(list(words))
const any = (terms, options) => {
  for (const term of options) if (terms.has(term)) return true
  return false
}

function scrub(value) {
  return String(value ?? '')
    .slice(0, 16000)
    .normalize('NFKC')
    .replace(/(?:https?:\/\/|www\.)\S+|[^\s@]{1,128}@[^\s@]{1,128}/gi, ' ')
    .replace(/(?:\+?\d[\s().-]?){8,}|#\d+\b/g, ' ')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalize(value) {
  return scrub(value)
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\b(?:can't|cant|cannot)\b/g, 'can not')
    .replace(/\b(?:won't|wont)\b/g, 'will not')
    .replace(/\b(does|is|was|are|were|did|do|has|have|could|should|would)n'?t\b/g, '$1 not')
    .replace(/\b(\w+)'s\b/g, '$1')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// Collapse phrases before removing common words, e.g. "single sign-on".
const phrases = [
  [/\b(?:single sign ?on|saml(?: 2 0)?|sso|identity provider)\b/g, 'sso'],
  [
    /\b(?:(?:two|2|multi) (?:factor|step) (?:authentication|verification|login)|mfa|2fa|otp|verification code)\b/g,
    'mfa',
  ],
  [/\b(?:sign ?in|log ?in|logging in|signing in|logged in)\b/g, 'login'],
  [/\b(?:sign ?up|getting started|first time setup|on boarding)\b/g, 'onboarding'],
  [/\b(?:set ?up|setting up|get started)\b/g, 'setup'],
  [/\b(?:sign ?out|log ?out|logging out|logged out)\b/g, 'logout'],
  [
    /\b(?:(?:dark|darker|black|night|low light) (?:mode|theme|ui|view|interface|option|background|palette|skin|version)|darkmode)\b/g,
    'darkmode',
  ],
  [
    /\b(?:off ?line|(?:without|no|poor|bad|unreliable) (?:an? )?(?:internet|wi ?fi|network|connection|signal|connectivity)|airplane mode)\b/g,
    'offline',
  ],
  [
    /\b(?:force clos(?:es?|ing|ed)|clos(?:es?|ed) (?:itself|unexpectedly|on its own)|quits? (?:itself|unexpectedly)|shuts? (?:down|itself)|kicks? me out)\b/g,
    'crash',
  ],
  [/\b(?:time(?:s|d)?|timing) out\b/g, 'slow'],
  [/\b(?:for ages|takes? (?:so |too |much )?long(?:er)?|a long time|slow down)\b/g, 'slow'],
  [/\b(?:home|landing|overview|summary) (?:screen|page|view)\b/g, 'dashboard'],
  [/\b(?:data|file) types?\b/g, 'format'],
  [/\b(?:spread ?sheets?|excel workbooks?|google sheets|xlsx?)\b/g, 'excel'],
  [/\b(?:pptx?|power ?point|(?:google )?slides?)\b/g, 'pptx'],
  [/\b(?:save|saving) (?:as|to)\b/g, 'export'],
  [/\b(?:comma separated(?: values)?|c s v)\b/g, 'csv'],
  [/\b(?:time tracking|track(?:ing)? (?:my |our )?(?:time|hours)|time sheets?)\b/g, 'timetracking'],
  [/\b(?:drag (?:and )?drop|dragging and dropping)\b/g, 'dragdrop'],
  [/\b(?:screen ?readers?|voiceover|talkback)\b/g, 'screenreader accessibility'],
  [/\b(?:keyboard navigation|keyboard only|tab order)\b/g, 'keyboard accessibility'],
  [
    /\b(?:role based access(?: control)?|rbac|access (?:rights|controls?)|who can (?:see|view|edit|change|access)|(?:view|read|comment) only)\b/g,
    'permission',
  ],
  [/\b(?:fine grained|granular|user defined|tailor(?:ed)?)\b/g, 'custom'],
  [
    /\b(?:in bulk|in batches|at (?:once|a time|the same time)|in one go|all together|multi select|(?:all|every) selected)\b/g,
    'bulk',
  ],
  [/\b(?:more than one|several|multiple) (?:assignees?|owners?)\b/g, 'multiassign'],
  [/\bassign(?:ing)? (?:more than one|several|multiple) (?:people|users)\b/g, 'multiassign'],
  [
    /\b(?:every|each|once (?:a|per)) (?:\w+ )?(?:day|week|month|year|mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|weekends?)\b/g,
    'recurring',
  ],
  [/\b(?:to dos?|todos?|action items?|work items?)\b/g, 'task'],
  [
    /\b(?:in (?:every|all)|across (?:all|multiple|different|my)|cross project|workspace wide|through all)\b/g,
    'global',
  ],
  [/\b(?:look(?:ing)? up|full text search)\b/g, 'search'],
  [/\b(?:auto save|save automatically)\b/g, 'autosave'],
  [/\b(?:back ?ups?)\b/g, 'backup'],
  [/\b(?:nightly|every night)\b/g, 'nightly'],
  [/\b(?:turn|switch) (?:off|on)\b/g, 'control'],
  [
    /\b(?:too many|fewer|noisy|noise|spam|flood(?:ed)?|quiet hours|opt (?:out|in)|stop sending)\b/g,
    'control',
  ],
  [/\b(?:microsoft|ms) teams\b/g, 'msteams'],
  [/\b(?:google calendar|gcal)\b/g, 'gcal calendar'],
  [/\b(?:google drive|gdrive)\b/g, 'gdrive'],
  [/\b(?:e mail|emails?)\b/g, 'email'],
  [/\b(?:double (?:charged|charge)|charged (?:me )?twice|two charges)\b/g, 'duplicate charge'],
  [/\b(?:per user|per member|per person|licen[cs]es?)\b/g, 'seat'],
  [/\b(?:credit|debit) cards?\b/g, 'payment'],
  [/\b(?:out of sync|not syncing|does not sync)\b/g, 'broken sync'],
  [/\b(?:(?:does |did |has |is |will |are |can )?not work(?:ing)?|stopped working)\b/g, 'broken'],
  [/\b(?:on launch|opening|opened|starts? up|start up)\b/g, 'load'],
]

// Unlisted words are retained, so new subjects can match without a taxonomy change.
const forms = {
  crash: 'crashes crashed crashing quits',
  freeze: 'freezes freezing froze frozen hangs hanging stuck unresponsive',
  slow: 'slowly slower slowness sluggish lag laggy lags lagging latency delay delayed delays speed performance faster timeout timeouts crawls',
  load: 'loads loading loaded render rendering open opens startup refresh reload',
  mobile: 'mobiles phone phones smartphone smartphones handset tablet',
  ios: 'iphone iphones ipad ipados',
  android: 'droid pixel',
  dashboard: 'dashboards overview',
  export: 'exports exporting exported download downloads downloaded downloading',
  import: 'imports importing imported upload uploads uploaded uploading',
  format: 'formats',
  notification: 'notifications notify notified notifying alerts alert pings ping reminders reminder mentions',
  control:
    'configure configuring settings preference preferences controls disable disabled disabling silence mute muted muting customize customising manage unsubscribe filter filtering choose limit reduce',
  permission: 'permissions privilege privileges rights roles role authorization',
  custom: 'customized customisable customizable flexible flexibility granular',
  guest: 'guests contractor contractors clients client external outsiders visitors',
  invite: 'invited invites inviting invitation invitations',
  recurring: 'recur recurs recurrence repeat repeating repeated repeats repetitive periodic regularly',
  task: 'tasks tickets subtasks',
  edit: 'edits edited editing editor update updates updating change changes changing modify modifying modifications',
  bulk: 'batch mass multiple multiselect',
  sync: 'syncs synced syncing synchronise synchronising synchronization synchronisation synchronize synchronizing synchronised synchronized',
  calendar: 'calendars',
  project: 'projects',
  search: 'searches searching lookup locate locating find finding',
  global: 'across everywhere universal',
  seat: 'seats',
  billing: 'bill bills billed',
  charge: 'charged charges charging',
  invoice: 'invoicing invoices receipts receipt',
  payment: 'payments checkout',
  pricing:
    'prices price cost costs expensive pricey affordable overpriced cheaper discount discounts pay paying paid',
  digest: 'digests summary summaries roundup recap roundups',
  duplicate: 'duplicated duplicates duplicating twice double',
  broken:
    'fail fails failed failing failure error errors bug bugs buggy wrong incorrect unavailable disappeared disappears lost',
  connect:
    'connected connecting connection integrate integrates integrated integrating integration integrations connector connectors',
  setup: 'install installation configuration',
  authentication: 'authenticate auth',
  report: 'reports reporting analytics',
  comment: 'comments commenting replies reply',
  attachment: 'attachments attached attach',
  assign: 'assigning assigned assignees assignee reassigned reassign reassignment',
  reorder: 'rearrange rearrangement rearranging reordered reordering',
  sort: 'sorting sorted',
  print: 'printed printing printer',
  remove: 'removing remove removed delete deleting deletion deleted',
  create: 'adding creating created',
  automate: 'schedule scheduled scheduling automatic automated automatically automation',
  msteams: 'msteams',
  scan: 'scanning scanned scans scanner',
}
const aliases = new Map(
  Object.entries(forms).flatMap(([term, variants]) => list(variants).map((w) => [w, term])),
)
const ignore = set(
  'a an the about above after again against all already also always am and another any are as at away be because been before being below both but by ' +
    'can could did do does doing done down during each either else enough even ever every everything few first for from further get gets getting go goes got had has have having he her here hers herself him himself his ' +
    'how i if in into is it its itself just ll let like m may me might mine more most much must my myself need needs needed new no nor not now of off often on once one only or other our ours ourselves out over own per ' +
    'please really same see she should so some something still such t than that their them themselves then there these they thing things this those through to too under until up us use used using ve very want wants wanted was way we were what when where which while who why will wish with within without would yet you your yours yourself ' +
    'able ability add added adding allow allows allowing available bring currently dear enable feel feels feature fix give great guys hello help hey hi hope hopefully improve improved improvement include including introduce issue issues keep keeps know love make makes making many nice option options possible problem problems provide request say since someone sometimes start support team thank thanks time times try trying working works work useful',
)
const formats = set('csv pdf excel json xml docx png pptx tsv markdown')
const uniqueTerms = set(
  'darkmode offline timetracking dragdrop sso mfa scim passkey globalsearch bulkedit multiassign',
)
const billingTerms = set('billing seat invoice charge payment pricing subscription refund renewal')

function stem(word) {
  if (aliases.has(word)) return aliases.get(word)
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y'
  if (word.length > 4 && /(?:ches|xes|sses|shes)$/.test(word)) return word.slice(0, -2)
  if (word.length > 3 && /[^sui]s$/.test(word)) return word.slice(0, -1)
  return word
}

function concepts(text) {
  let s = text
  for (const [re, replacement] of phrases) s = s.replace(re, replacement)
  const terms = new Set()
  for (const word of s.split(' ')) {
    if (word.length < 2 || word.length > 55 || ignore.has(word) || /^\d+$/.test(word)) continue
    terms.add(stem(word))
    if (terms.size >= 160) break
  }
  if (any(terms, ['ios', 'android'])) terms.add('mobile')
  // Derive context from co-occurrence, never from a particular theme ID or title.
  if (
    /\b(?:takes?|taking|took|wait(?:ed|ing)?(?: for)?) (?:\w+ ){0,3}(?:ages|forever|too long|a while|seconds?|secs?|minutes?|mins?)\b/.test(
      text,
    )
  )
    terms.add('slow')
  if (terms.has('slow') && any(terms, ['report', 'chart', 'dashboard'])) terms.add('load')
  if (terms.has('dashboard') && any(terms, ['spinner', 'freeze', 'wait', 'waiting', 'waited', 'reload']))
    terms.add('load')
  if (terms.has('payment') && /\badd\b/.test(s)) terms.add('create')
  if (terms.has('outlook') && any(terms, ['sync', 'event', 'deadline'])) terms.add('calendar')
  if (terms.has('calendar') && any(terms, ['gcal', 'outlook', 'event', 'connect', 'duplicate', 'stale']))
    terms.add('sync')
  if (any(terms, formats)) {
    terms.add('format')
    if (
      !terms.has('import') &&
      any(terms, ['report', 'chart', 'dashboard', 'print', 'save', 'table', 'send'])
    )
      terms.add('export')
  }
  if (terms.has('slack') && any(terms, ['channel', 'message', 'mention', 'bot', 'control', 'thread']))
    terms.add('notification')
  if (terms.has('email') && any(terms, ['daily', 'weekly', 'roundup'])) terms.add('digest')
  if (terms.has('digest') && any(terms, ['daily', 'weekly', 'morning', 'monthly'])) terms.add('email')
  if (
    terms.has('seat') &&
    any(terms, [
      'pricing',
      'charge',
      'subscription',
      'invoice',
      'adjust',
      'seasonal',
      'prorate',
      'prepaid',
      'plan',
      'commitment',
    ])
  )
    terms.add('billing')
  if (
    terms.has('seat') &&
    any(terms, ['adjust', 'transfer', 'prorate', 'seasonal', 'temporary', 'monthly', 'edit'])
  )
    terms.add('custom')
  if (terms.has('project') && any(terms, ['template', 'create', 'starter'])) terms.add('setup')
  if (terms.has('project') && terms.has('setup') && /\bfaster\b/.test(s)) terms.delete('slow')
  if (terms.has('access') && any(terms, ['custom', 'restrict', 'grant', 'deny', 'admin']))
    terms.add('permission')
  if (
    terms.has('permission') &&
    (any(terms, [
      'control',
      'restrict',
      'create',
      'define',
      'edit',
      'specific',
      'access',
      'builder',
      'override',
    ]) ||
      /\b(?:allow|per|let|can not|narrower|scope|grant|expire|without)\b/.test(s))
  )
    terms.add('custom')
  if (terms.has('task') && /\b(?:future instances|next occurrence|daily|weekly|monthly|yearly)\b/.test(s))
    terms.add('recurring')
  if (terms.has('search') && terms.has('global')) terms.add('globalsearch')
  if (
    terms.has('bulk') &&
    any(terms, ['edit', 'assign']) &&
    !terms.has('notification') &&
    !/\b(?:an?|status|task) update\b/.test(s)
  )
    terms.add('bulkedit')
  if (
    terms.has('guest') &&
    any(terms, ['share', 'collaborate', 'join', 'invite', 'access', 'link', 'welcome'])
  )
    terms.add('access')
  if (terms.has('app') && !terms.has('desktop') && any(terms, ['camera', 'photo', 'selfie']))
    terms.add('mobile')
  if (terms.has('app') && /\b(?:closes|shuts|quits|restarted|restarts)\b/.test(s)) terms.add('crash')
  return terms
}

const areaTerms = Object.entries({
  Mobile: 'mobile ios android offline',
  Security:
    'password login logout mfa sso scim authentication permission encryption security breach privacy audit passkey',
  Notifications: 'notification digest unsubscribe mention push',
  Billing: [...billingTerms].join(' '),
  Integrations:
    'connect github jira gdrive gcal outlook slack msteams calendar sync api webhook zapier salesforce hubspot',
  Onboarding: 'onboarding tutorial setup invite welcome walkthrough tour template',
  Reporting: 'dashboard report chart metric export format visualization graph insight',
  Workspace:
    'task project workspace board comment guest search recurring kanban file attachment edit view custom darkmode folder',
}).map(([area, words]) => [area, list(words)])

function productArea(terms) {
  let best = 'Other',
    score = 0
  for (const [area, indicators] of areaTerms) {
    let points = 0
    for (const term of indicators) if (terms.has(term)) points++
    if (area === 'Mobile' && terms.has('mobile') && any(terms, ['freeze', 'crash'])) points += 2
    if (area === 'Workspace' && terms.has('darkmode')) points += 2
    if (area === 'Security' && any(terms, ['mfa', 'sso', 'permission', 'scim'])) points += 2
    if (
      area === 'Onboarding' &&
      ((any(terms, ['setup', 'invite']) && terms.has('project')) ||
        (terms.has('guest') && terms.has('access')))
    )
      points += 2
    if (area === 'Notifications' && any(terms, ['notification', 'digest'])) points += 1
    if (area === 'Billing' && any(terms, billingTerms)) points++
    if (points > score) {
      best = area
      score = points
    }
  }
  return best
}

// Look at the immediate scope of an opinion, including common negated forms.
const negation =
  /\b(?:not|never|no|hardly|without)(?: (?:really|even|any|very|too|so|that|longer|more|as|all|at|a|an|the|particularly|quite|much|remotely|exactly|always)){0,3} $/
function cues(text, pattern) {
  const found = { direct: false, inverted: false }
  for (const match of text.matchAll(pattern)) {
    const left = text.slice(Math.max(0, match.index - 50), match.index)
    if (negation.test(left)) found.inverted = true
    else found.direct = true
    if (found.direct && found.inverted) break
  }
  return found
}

function classify(s, questionMark, terms) {
  // Hypotheticals are requests, even when they contain a positive word.
  const opinion = s.replace(
    /\b(?:(?:would|d|will) (?:really )?(?:love|like)|(?:would|could|will|d) be (?:so |really )?(?:great|good|nice|amazing|awesome|helpful|useful|better)|love to see)\b/g,
    '',
  )
  const good = cues(
    opinion,
    /\b(?:love|loving|loved|like the|amazing|excellent|fantastic|awesome|perfect(?:ly)?|helpful|delighted|happy|easy|easier|simple|intuitive|great|good|smooth(?:ly)?|seamless(?:ly)?|useful|brilliant|reliable|impressed|works well|saves? (?:us |me )?(?:so much )?(?:time|hours)|much faster|improved|thank you|thanks for|appreciate|glad|lifesaver|beautifully)\b/g,
  )
  const bad = cues(
    opinion,
    /\b(?:hate|hated|awful|bad|terrible|poor|unhappy|unreliable|horrible|disappoint(?:ed|ing)|annoy(?:ed|ing)|frustrat(?:ed|ing|ion)|pain(?:ful)?|nightmare|useless|unusable|ridiculous|absurd|waste|annoyance|problems?|unacceptable|noisy|noise|spam\w*|overwhelmed|too many|too much|(?:too|so|very) high|expensive|overpriced|pricey|overcharg\w*|lost|block(?:ed|ing)|impossible|unfortunately)\b/g,
  )
  const benefit = cues(
    opinion,
    /\b(?:saved (?:us|me|our|a)|has saved|helped (?:me|us|our)|can now|now (?:we|i) can|nice to|so nice|nice touch|so much (?:better|clearer)|much (?:better|clearer|simpler)|very handy|wonderful\w*|finally (?:able|got|have)|such a relief|big win|exactly (?:what|how)|straightforward|consisten\w* now|no issues)\b/g,
  )
  const failures = cues(
    s,
    /\b(?:crash(?:es|ing|ed)?|bug(?:gy|s)?|broken|broke|stop(?:ped|s) working|fail(?:s|ed|ing|ure)?|error(?:s)?|freez(?:e|es|ing)|froz(?:e|en)|force clos\w*|stuck|hangs?|unresponsive|incorrect|wrong|blank screen|outage|data (?:loss|leak|breach)|lost (?:all |my |our )?(?:access|data|changes|work)|double charged|charged (?:me )?twice|duplicated|duplicating|disappeared|out of sync|(?:app|keeps?) clos(?:ing|es)|unavailable|unexpectedly|locked out)\b/g,
  )
  const nonfunctional =
    /\b(?:unable to|no longer|never|not) (?:even |seem to |able to )?(?:work(?:ing|s)?|load\w*|sync\w*|open\w*|save\w*|send\w*|receiv\w*|show\w*|appear\w*|respond\w*|updat\w*|connect\w*|log ?in|sign ?in|sign ?up|access|start\w*|arriv\w*|export\w*|import\w*|upload\w*|download\w*|inviting|invite|edit|submit|checkout|pay|reset|print|get (?:in|past))\b/.test(
      s,
    )
  const wants =
    /\b(?:would (?:love|like|be|save|help|keep|fit|make|allow|solve|prefer)|d (?:love|like)|love to see|could (?:we|you)|can (?:we|you) (?:please )?(?:add|have|get|support|enable|allow|let|make|introduce|provide|include|bring)|wish|need(?:s)?|want|feature request|suggest\w*|allow (?:me|us|users)|ability to|option (?:for|to)|support for|missing|let (?:me|us|users)|be able to|should (?:be|allow|support|show|have|include|only|also|fall))\b/.test(
      s,
    ) ||
    /^(?:add|enable|include|support|bring|introduce|provide|implement|allow|let|schedule|assign|give us|please (?!help|advise|explain|tell|fix))\b/.test(
      s,
    )
  const question =
    questionMark ||
    /^(?:how|what|when|where|why|who|which|is there|can i|can we|does|do you|is it|could i|any way|is this)\b/.test(
      s,
    )
  const latency = cues(
    s,
    /\b(?:slow\w*|lag(?:s|ging|gy)?|sluggish|latency|tim(?:es?|ed|ing) out|timeouts?|delayed|long load\w*|high cpu|memory leak|battery drain\w*|(?:takes?|taking|took|waiting|waited) (?:\w+ ){0,3}(?:too long|so long|forever|ages|seconds?|secs?|minutes?|mins?))\b/g,
  )
  const delay =
    terms.has('load') &&
    /\b(?:waiting|waited|spinner|for ages|for (?:\w+ ){1,2}seconds|takes? (?:\w+ ){0,2}longer|a long time|long wait|crawls|keeps? loading)\b/.test(
      s,
    )
  const malfunction =
    /\b(?:never (?:changes?|refresh\w*|appears?|arrives?)|keeps? (?:losing|restarting|logging (?:me|us) out)|show\w* up twice|(?:it|app) (?:closes|quits|restarts)|can not get (?:in|past)|not (?:receiving|responding)|duplicat(?:e|ed) (?:charge|event|payment|entry)|no longer (?:saves?|receives?|sends?))\b/.test(
      s,
    )
  const ux =
    /\b(?:can not find|could not find|can not figure out|can not read|not accessible|low contrast|not intuitive|not easy|too many (?:clicks|steps|taps)|too (?:complex|small|complicated)|unintuitive|overwhelming|misleading|usability|unreadable)\b/.test(
      s,
    ) ||
    cues(
      s,
      /\b(?:confus\w*|unclear|difficult|hard to|complicated|tedious|clunky|cumbersome|buried|struggl\w*|simplify)\b/g,
    ).direct
  const pricing =
    /\b(?:pric(?:e|es|ing|ey)|expensive|overpriced|costs?|costly|cheaper|discounts?|afford\w*|overcharg\w*|refund\w*|subscription fee|charged|per seat|seat billing|paying for|bigger bill|paid seats?)\b/.test(
      s,
    ) ||
    (terms.has('seat') && terms.has('billing'))
  // Separate a customer saying they may leave from a neutral cancellation question.
  const churn =
    /\b(?:will not renew|not renewing|(?:i|we) (?:will|ll|might|may|plan to|have to|are about to|are going to) (?:churn|cancel|switch (?:providers|to)|leave (?:for|your))|(?:considering|thinking (?:of|about)) (?:cancell?ing|leaving|switching)|renewal (?:is )?at risk)\b/.test(
      s,
    )
  const outage = cues(
    s,
    /\b(?:production|platform|service|site|system) (?:is |went )?(?:completely )?down\b/g,
  ).direct
  const negative =
    churn ||
    outage ||
    good.inverted ||
    bad.direct ||
    failures.direct ||
    nonfunctional ||
    malfunction ||
    delay ||
    latency.direct ||
    ux
  const positive = good.direct || benefit.direct || bad.inverted || failures.inverted || latency.inverted
  const sentiment = positive ? (negative ? 'Mixed' : 'Positive') : negative ? 'Negative' : 'Neutral'
  let category = 'Other'
  if (failures.direct || nonfunctional || malfunction || outage) category = 'Bug'
  else if (latency.direct || delay) category = 'Performance'
  else if (ux) category = 'Usability'
  else if (pricing) category = 'Pricing'
  else if (wants || /\bplease$/.test(s)) category = 'Feature request'
  else if (question) category = 'Question'
  else if (positive && !negative) category = 'Praise'

  const critical = cues(
    s,
    /\b(?:critical|emergency|outage|sev ?[01]|p0|data (?:loss|leak|breach)|lost (?:all |my |our )?data|security (?:breach|vulnerability)|unauthori[sz]ed access|exposed (?:our |my )?data|(?:everyone|all users|whole team|entire team) (?:is |are )?(?:blocked|locked out|can not|unable)|production (?:is )?down)\b/g,
  ).direct
  const high =
    cues(
      s,
      /\b(?:urgent\w*|asap|immediately|p1|block(?:s|ed|ing|er)|unusable|locked out|double charged|charged (?:me )?twice|cancel(?:ling)? (?:my |our )?subscription|lost (?:my |our )?(?:changes|work)|crash(?:ing|es|ed)?)\b/g,
    ).direct || /\b(?:can not|unable to) (?:log ?in|sign ?in|sign ?up|access|work)\b/.test(s)
  const urgency =
    critical || outage
      ? 'Critical'
      : high || churn
        ? 'High'
        : negative || category === 'Feature request' || (pricing && !positive)
          ? 'Medium'
          : 'Low'
  return { category, sentiment, urgency, churn }
}

const labels = {
  sso: 'Single sign-on',
  mfa: 'MFA',
  scim: 'SCIM',
  permission: 'Permissions',
  login: 'Sign-in',
  darkmode: 'Dark mode',
  offline: 'Offline',
  dragdrop: 'Drag and drop',
  timetracking: 'Time tracking',
  bulkedit: 'Bulk editing',
  globalsearch: 'Global search',
  recurring: 'Recurring',
  guest: 'Guests',
  multiassign: 'Multiple assignees',
  ios: 'iOS',
  android: 'Android',
  mobile: 'Mobile',
  desktop: 'Desktop',
  crash: 'Crashes',
  freeze: 'Freezing',
  slack: 'Slack',
  msteams: 'Microsoft Teams',
  jira: 'Jira',
  github: 'GitHub',
  gcal: 'Google Calendar',
  outlook: 'Outlook',
  gdrive: 'Google Drive',
  webhook: 'Webhooks',
  api: 'API',
  sync: 'Sync',
  export: 'Exports',
  import: 'Imports',
  csv: 'CSV',
  pdf: 'PDF',
  excel: 'Excel',
  json: 'JSON',
  pptx: 'PowerPoint',
  format: 'File formats',
  dashboard: 'Dashboards',
  report: 'Reports',
  chart: 'Charts',
  slow: 'Performance',
  notification: 'Notifications',
  digest: 'Digests',
  email: 'Email',
  push: 'Push',
  sms: 'SMS',
  control: 'Preferences',
  seat: 'Seats',
  invoice: 'Invoices',
  payment: 'Payments',
  refund: 'Refunds',
  pricing: 'Pricing',
  billing: 'Billing',
  charge: 'Charges',
  subscription: 'Subscriptions',
  duplicate: 'Duplicates',
  onboarding: 'Onboarding',
  invite: 'Invitations',
  setup: 'Setup',
  template: 'Templates',
  calendar: 'Calendar',
  search: 'Search',
  task: 'Tasks',
  project: 'Projects',
  comment: 'Comments',
  board: 'Boards',
  attachment: 'Attachments',
  workspace: 'Workspace',
  password: 'Passwords',
  accessibility: 'Accessibility',
  security: 'Security',
  privacy: 'Privacy',
  automate: 'Automation',
}

function headline(title, text) {
  const subject = scrub(title).replace(/^(?:(?:re|fw|fwd)\s*:\s*)+/i, '')
  const raw =
    subject.length >= 4 &&
    !/^(?:issue|help|bug|feedback|question|request|feature request|urgent|support)$/i.test(subject)
      ? subject
      : scrub(text)
  const sentences = raw
    .split(/[.!?](?:\s+|$)/)
    .map((s) => s.trim())
    .filter(Boolean)
  const first =
    sentences.find((s) => !/^(?:hi|hello|hey|thanks?|thank you)(?: there| team| everyone)?$/i.test(s)) || raw
  const summary = first
    .slice(0, 400)
    .replace(/^(?:hi|hello|hey)(?: there| team| everyone)?[,!]\s*/i, '')
    .replace(
      /^(?:(?:i|we)(?:['’]d| would)? (?:really )?(?:need|want|like|wish for|love(?: to see| that)?)|our team needs|(?:can|could|would) (?:you|we|i))\s+/i,
      '',
    )
    .replace(
      /^(?:please )?(?:(?:add|enable|support|include|bring|provide|have|get|to see|to|let us|let me|allow us to|allow me to) )?/i,
      '',
    )
    .replace(/^(?:(?:an?|the) (?:way|option|ability) to|be able to)\s+/i, '')
    .replace(/(?:\s*,)?\s+(?:because|so (?:that )?(?:we|i) can)\s+.+$/i, '')
    .replace(/[,;:.?!]+$/g, '')
    .trim()
  const result = summary || first || 'New feedback'
  const clipped =
    result.length > 80 ? (result.slice(0, 77).replace(/\s+\S*$/, '') || result.slice(0, 77)) + '…' : result
  return clipped.charAt(0).toUpperCase() + clipped.slice(1)
}

function inspect(input) {
  const text = normalize(input?.text)
  const subject = normalize(input?.title)
  const s = subject && subject !== text ? subject + ' ' + text : text
  const terms = concepts(s)
  return { s, terms, area: productArea(terms) }
}

export function analyze(input = {}) {
  const { s, terms, area } = inspect(input)
  const { churn, ...classification } = classify(
    s,
    /\?/.test(input.text ?? '') || /\?/.test(input.title ?? ''),
    terms,
  )
  const tags = Object.keys(labels)
    .filter((t) => terms.has(t))
    .map((t) => labels[t])
  if (churn) tags.unshift('Churn risk')
  return { ...classification, area, tags: tags.slice(0, 6), title: headline(input.title, input.text) }
}

// Common product nouns carry little information. A shared verb like "edit"
// is useful with an object but should not connect unrelated products.
const broad = set(
  'app application platform product software tool system service site screen page account user people customer device button web today day week month year last current latest version recently update right best better good bad amazing easy easier hard reliable difficult urgent critical request',
)
const actions = set(
  'access control setup edit connect load create open data file save send share view format global',
)
const contextual = set('broken missing app mobile desktop integration notification settings')
const weight = (term) => (uniqueTerms.has(term) ? 1.8 : broad.has(term) ? 0.17 : actions.has(term) ? 0.55 : 1)
const conflicts = [
  'export import',
  'mobile desktop',
  'login logout',
  'sso mfa',
  'create remove',
  'post load',
  'slack msteams discord telegram github jira salesforce hubspot zapier intercom zendesk',
  'email push sms',
  'crash slow freeze duplicate',
  'gcal outlook',
  'csv pdf excel json xml docx png pptx tsv markdown',
].map(list)

function incompatible(a, b) {
  for (const group of conflicts) {
    if (any(a, group) && any(b, group) && !group.some((term) => a.has(term) && b.has(term))) return true
  }
  // "More export formats" and "My CSV export crashes" are different work.
  for (const [feature, error] of [
    [a, b],
    [b, a],
  ]) {
    if (
      any(error, ['broken', 'crash', 'slow', 'freeze']) &&
      !any(feature, ['broken', 'crash', 'slow', 'freeze']) &&
      any(feature, ['format', 'control', 'custom', 'bulk', 'bulkedit'])
    )
      return true
  }
  return false
}

function signature(input) {
  const info = inspect(input)
  info.total = 0
  for (const t of info.terms) info.total += weight(t)
  return info
}

function compare(a, b) {
  const common = []
  let overlap = 0,
    substantive = 0
  const [smaller, larger] = a.terms.size < b.terms.size ? [a.terms, b.terms] : [b.terms, a.terms]
  for (const term of smaller) {
    if (!larger.has(term)) continue
    overlap += weight(term)
    if (broad.has(term)) continue
    common.push(term)
    if (!actions.has(term)) substantive++
  }
  if (!substantive) return null
  const distinctive = common.some((t) => uniqueTerms.has(t))
  if (common.length < 2 && !distinctive) return null
  if (a.s === b.s) return { score: 1, common }
  if (incompatible(a.terms, b.terms)) return null
  if (common.every((t) => contextual.has(t) || actions.has(t))) return null
  // Containment + balanced overlap lets a terse theme title match a long report.
  // Repetition has no effect because each concept is counted only once.
  const shorter = overlap / Math.min(a.total, b.total)
  const longer = overlap / Math.max(a.total, b.total)
  let score =
    0.46 * shorter + 0.32 * longer + 0.03 * Math.min(3, common.length) + 0.05 * Math.min(2, substantive)
  if (distinctive) score = Math.max(score, 0.55 + 0.22 * shorter + 0.1 * longer)
  // If both reports add unrelated details, a shared platform and noun can be misleading.
  else if (common.length === 2 && shorter < 0.75 && common.some((t) => contextual.has(t))) score *= 0.75
  return { score, common }
}

const threshold = 0.61
function rank(input, themes, limit, compile) {
  const source = signature(input)
  if (!source.terms.size) return []
  const candidates = []
  for (const theme of themes) {
    if (!theme?.id) continue
    const title = compile(theme.title)
    if (incompatible(source.terms, title.terms)) continue
    let best,
      origin,
      support = 0
    const seen = new Set()
    function consider(target, kind, discount) {
      if (seen.has(target.s)) return
      seen.add(target.s)
      const hit = compare(source, target)
      if (!hit) return
      if (hit.score >= 0.55) support++
      hit.score *= discount
      if (!best || hit.score > best.score) {
        best = hit
        origin = kind
      }
    }
    consider(title, 'title', 1)
    if (theme.description) consider(compile(theme.description), 'description', 0.91)
    for (const example of theme.examples ?? []) {
      if (example) consider(compile(example), 'example', 0.96)
    }
    if (!best) continue
    const sameArea = source.area !== 'Other' && source.area === theme.area
    const score = Math.min(
      1,
      best.score + (sameArea ? 0.035 : 0) + Math.max(0, Math.min(support - 1, 2)) * 0.02,
    )
    const shared = best.common
      .sort((a, b) => weight(b) - weight(a))
      .slice(0, 4)
      .map((t) => (Object.hasOwn(labels, t) ? labels[t] : t))
    const reasons = ['The ' + origin + ' also mentions ' + shared.join(', ')]
    if (support > 1) reasons.push('Supported by ' + support + ' matching passages')
    if (sameArea) reasons.push('Both are in ' + source.area)
    candidates.push({ themeId: theme.id, score: Math.round(score * 1000) / 1000, reasons })
  }
  return candidates.sort((a, b) => b.score - a.score).slice(0, limit)
}

const compileOne = (text) => signature({ text })

/** Include weaker suggestions for a human reviewer. Never link from this list directly. */
export function rankThemes(input, themes = [], limit = 3) {
  return rank(input, themes, limit, compileOne)
}

function choose(input, themes, compile) {
  const [best, next] = rank(input, themes, 2, compile)
  if (!best) return { themeId: null, score: 0, reasons: ['No shared issue terms'] }
  if (best.score < threshold) return { ...best, themeId: null, reasons: ['Weak evidence', ...best.reasons] }
  if (next && best.score - next.score < 0.05) {
    return { ...best, themeId: null, reasons: ['Two themes are similarly close', ...best.reasons] }
  }
  return best
}

export function matchTheme(input, themes = []) {
  return choose(input, themes, compileOne)
}

/** Keep the cache scoped to a single ingestion batch, never shared across workspaces. */
export function createMatcher() {
  const cache = new Map()
  function compile(text) {
    if (!cache.has(text)) cache.set(text, compileOne(text))
    return cache.get(text)
  }
  return (input, themes = []) => choose(input, themes, compile)
}
