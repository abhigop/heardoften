import { useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  MessageSquarePlus,
  CircleHelp,
  FlaskConical,
  WandSparkles,
} from 'lucide-react'
import { useApp, Modal, Btn } from '../../src/ui.jsx'
import { api } from './runtime.js'
import './demo.css'

const sample = {
  text: 'Please add Excel and PDF export formats for dashboards. Our finance team spends every Friday rebuilding charts by hand.',
  person: 'Nina Brooks',
  company: 'Aster Labs',
  source: 'Email',
}

function Sample() {
  return (
    <div className="demo-sample">
      <span>Use fictional details. Nothing entered here is sent to us.</span>
      <Btn
        kind="small"
        icon={WandSparkles}
        onClick={(event) => {
          const fields = event.currentTarget.form.elements
          for (const [name, value] of Object.entries(sample)) fields.namedItem(name).value = value
          fields.namedItem('text').focus()
        }}
      >
        Fill example
      </Btn>
    </div>
  )
}

function NextStep() {
  const { feedback, byId, go, show, openTheme } = useApp()
  const report = feedback.find((row) => row.text === sample.text && row.person === sample.person)
  const theme = byId[report?.themeId]
  if (!theme)
    return (
      <div className="demo-start">
        <div>
          <strong>Follow a customer request</strong>
          <span>See how a request for Excel exports fits with other reports.</span>
        </div>
        <button onClick={() => show('add', { sample })}>
          Try an example <ArrowRight />
        </button>
      </div>
    )
  if (theme.status === 'Exploring')
    return (
      <div className="demo-start">
        <div>
          <strong>Review the matching theme</strong>
          <span>
            Nina’s request is in “{theme.title}”. Read the evidence, then change the status to Planned.
          </span>
        </div>
        <button onClick={() => openTheme(theme.id)}>
          View evidence <ArrowRight />
        </button>
      </div>
    )
  return (
    <div className="demo-start">
      <div>
        <strong>Compare priorities</strong>
        <span>See how “{theme.title}” ranks alongside other work in the quarterly plan.</span>
      </div>
      <button onClick={() => go('themes', { layout: 'plan', plan: theme.id })}>
        Plan the release <ArrowRight />
      </button>
    </div>
  )
}

function Bar() {
  const { show, page } = useApp()
  const [resetting, setResetting] = useState(false)
  return (
    <>
      <div className="demo-bar">
        <a className="demo-back" href="/" aria-label="Back to website" title="Back to website">
          <ArrowLeft />
          <span>Website</span>
        </a>
        <button className="demo-about" onClick={() => show('help')} title="About this demo">
          <FlaskConical />
          <strong>Demo</strong>
          <CircleHelp className="demo-mobile" />
        </button>
        <span className="demo-note">Fictional data. Reload to clear your edits.</span>
        <span className="demo-spacer" />
        <button
          className="demo-reset"
          aria-label="Reset demo"
          title="Reset demo"
          onClick={() => setResetting(true)}
        >
          <RotateCcw />
          <span>Reset</span>
        </button>
        <a className="demo-send" href="/feedback/?source=demo" target="_blank" rel="noopener noreferrer">
          <MessageSquarePlus />
          Give feedback
        </a>
      </div>
      {page === 'overview' && <NextStep />}
      {resetting && (
        <Modal title="Reset this demo?" onClose={() => setResetting(false)}>
          <div className="formbody">
            <p>This restores the original sample workspace and clears every change in this tab.</p>
          </div>
          <footer className="foot">
            <Btn onClick={() => setResetting(false)}>Keep exploring</Btn>
            <Btn
              kind="primary"
              onClick={() => {
                history.replaceState(null, '', '/demo/')
                location.reload()
              }}
            >
              Reset demo
            </Btn>
          </footer>
        </Modal>
      )}
    </>
  )
}

export function Help({ feature, onClose }) {
  const { go, show } = useApp()
  const tryStep = (action) => {
    onClose()
    action()
  }
  return (
    <Modal title={feature ? 'Team server required' : 'Explore the demo'} onClose={onClose}>
      <div className="formbody demo-guide">
        {feature && (
          <p>
            The public demo can’t connect accounts, invite people, publish content or send messages.{' '}
            <a href="/" target="_blank" rel="noopener noreferrer">
              Set up your own workspace
            </a>{' '}
            to use <b>{feature}</b>.
          </p>
        )}
        <p>
          You’re Ava, a product manager at a fictional company. Changes stay in this tab until you reload.
          Please use sample data only.
        </p>
        <button onClick={() => tryStep(() => show('add', { sample }))}>
          <b>Add a report</b>Try a request for Excel exports and check the suggested theme.
        </button>
        <button onClick={() => tryStep(() => go('feedback', { q: 'export' }))}>
          <b>Review the evidence</b>Find customers who requested a new export format.
        </button>
        <button onClick={() => tryStep(() => go('themes', { layout: 'plan' }))}>
          <b>Plan the next release</b>Compare how many people each theme affects with the effort it takes.
        </button>
        <button onClick={() => tryStep(() => go('ask', { q: 'What are customers saying about exports?' }))}>
          <b>Ask Heard Often</b>Explore customer quotes with local search. No AI provider is connected.
        </button>
        <p>
          Use <kbd>Ctrl K</kbd> or <kbd>⌘ K</kbd> to search, and <kbd>N</kbd> to add feedback.
        </p>
      </div>
      <footer className="foot">
        <Btn onClick={onClose}>Close</Btn>
      </footer>
    </Modal>
  )
}

// Only opaque page keys go into browser history. Queries, selections and
// report IDs stay in this page's memory and cannot leak into shared URLs.
const pages = new Map()
const route = () => pages.get(history.state?.demoPage) || '#/overview'
function navigate(hash, replace) {
  if (hash === route()) return
  const demoPage = (replace && history.state?.demoPage) || crypto.randomUUID()
  pages.set(demoPage, hash)
  history[replace ? 'replaceState' : 'pushState']({ demoPage }, '', '/demo/')
}
function localCopy(text) {
  return text.replace(/https?:\/\/\S+\/#\/\S+/g, '').trim()
}
export const webDemo = {
  api,
  Bar,
  Sample,
  preferences: new Map(),
  navigate,
  route,
  localCopy,
  blocked: new Set(['invite', 'team', 'collect', 'surveys', 'integrations', 'automation', 'ai-review']),
}

// The website build omits every public submission, team and connector page.
export {
  Help as Login,
  Help as Account,
  Help as Team,
  Help as Integrations,
  Help as ResetPassword,
  Help as PortalAdmin,
  Help as CustomerPortal,
  Help as Surveys,
  Help as SurveyForm,
  Help as AiPolicy,
  Help as AiReview,
}
export function Delivery() {
  return null
}
