// relay with the agy backend (Google Antigravity CLI), contract 0001,
// Nachtrag 3 (section 16): runs against the fake agy in fakes.ts.
import { describe, expect, test } from 'claude-code/testing'
import { protocolPrompt } from '../hooks/protocol.ts'
import { fakeWorld } from './fakes.ts'

const AGY = { defaultBackend: 'agy', workerEffort: 'default' }
const input = (raw: string | undefined) => JSON.parse(String(raw)) as { event: string; message: { role: string; content: string } }

describe('agy backend', () => {
  test('starts with the task on stdin, reports tokens, resumes the conversation', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    const r = await w.send($, { role: 'scout', task: 'Look around', model: 'gemini-4-neon-high', owns: ['notes/'] })
    expect(String(r.result)).toContain('scout run 1 started on agy')
    await w.until(() => w.submitted.length === 1)
    const a = w.spawns[0]!
    expect(a.argv).toEqual([
      'agy', '--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands',
      '--mode', 'accept-edits', '--sandbox', '--model', 'gemini-4-neon-high', '-p', '',
    ])
    expect(input(a.input)).toEqual({ event: 'user', message: { role: 'user', content: `${protocolPrompt('scout', '', ['notes/'])}\n\n---\n\nLook around` } })
    expect(a.env).toMatchObject({ RELAY_WORKER: '1', RELAY_CWD: '/w' })
    expect(w.submitted[0]).toContain('[relay] scout · run 1 finished (agy · gemini-4-neon-high · 29.7k in (13.0k cached) / 2.0k out tokens)')
    expect(w.submitted[0]).toContain('Status: done')
    const packet = JSON.parse(w.files.get('.relay/runs/scout/001.packet.json')!)
    expect(packet.backend).toBe('agy')
    expect(packet.usage).toMatchObject({ inputTokens: 29735, cachedInputTokens: 12988, outputTokens: 1964, reasoningTokens: 1648, turns: 1 })

    await w.send($, { role: 'scout', task: 'And now?' })
    await w.until(() => w.submitted.length === 2)
    const b = w.spawns[1]!.argv
    expect(b.slice(-4)).toEqual(['--conversation', '00000001-c625-445b-8cfe-f4af83bec784', '-p', ''])
    // the protocol goes along on every run (N234)
    expect(input(w.spawns[1]!.input).message.content).toContain('```relay')
    expect(input(w.spawns[1]!.input).message.content.endsWith('And now?')).toBe(true)
    // a resumed run counts its own steps, not agy's sum over the conversation (N239)
    expect(w.submitted[1]).toContain('(agy · gemini-4-neon-high · 29.7k in (13.0k cached) / 2.0k out tokens)')
    const second = JSON.parse(w.files.get('.relay/runs/scout/002.packet.json')!)
    expect(second.usage).toMatchObject({ inputTokens: 29735, outputTokens: 1964, turns: 1 })
    expect(await w.status($)).toContain('59.5k in')
    const log = w.files.get('.relay/runs/scout/live.log')!
    expect(log).toContain('→ run_command: npm test')
    expect(log).toContain('step done: 15.8k in / 158 out')
    expect(log).toContain('result: SUCCESS')
  })

  test('a lost conversation is forgotten and the next task starts fresh (N230)', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 'one' })
    await w.until(() => w.submitted.length === 1)
    w.play('session-not-found')
    await w.send($, { role: 'scout', task: 'two' })
    await w.until(() => w.submitted.length === 2)
    expect(w.spawns[1]!.argv).toContain('--conversation')
    expect(w.submitted[1]).toContain('session is gone')
    await w.send($, { role: 'scout', task: 'three' })
    await w.until(() => w.submitted.length === 3)
    expect(w.spawns[2]!.argv).not.toContain('--conversation')
  })

  test('an unknown model and a missing sign-in fail with their kind (N232)', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('model', 'auth')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 'one', model: 'gemini-9' })
    await w.until(() => w.submitted.length === 1)
    expect(w.submitted[0]).toContain('error (model)')
    expect(w.submitted[0]).toContain('Status: failed')
    await w.send($, { role: 'scout', task: 'two' })
    await w.until(() => w.submitted.length === 2)
    expect(w.submitted[1]).toContain('error (auth)')
  })

  test('refused actions are named in the risks; the status stays (N233)', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('denied')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 'Run the tests' })
    await w.until(() => w.submitted.length === 1)
    expect(w.submitted[0]).toContain('agy denied 1 action(s) it could not ask for: command; allow commands with allowedTools Bash(<command>)')
    expect(w.submitted[0]).toContain('Status: done')
    expect(w.files.get('.relay/runs/scout/live.log')).toContain('✗ run_command: permission check failed')
  })

  test('an error after the packet makes it partial (N26)', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('done-then-error')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't' })
    await w.until(() => w.submitted.length === 1)
    expect(w.submitted[0]).toContain('Status: partial')
  })

  test('Bash rules go along as allow rules; permissionMode plan becomes --mode plan (N229)', { options: { ...AGY, permissionMode: 'plan' } }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't', allowedTools: ['Bash(npm test)', 'Read'] })
    await w.until(() => w.submitted.length === 1)
    const argv = w.spawns[0]!.argv
    expect(argv[argv.indexOf('--mode') + 1]).toBe('plan')
    expect(JSON.parse(argv[argv.indexOf('--settings') + 1]!)).toEqual({ permissions: { allow: ['command(npm test)'] } })
    const status = await w.status($)
    expect(status).toContain('allowedTools except Bash(...)')
    expect(status).toContain('disallowedTools')
  })

  test('agySandbox off leaves --sandbox out (N227)', { options: { ...AGY, agySandbox: false } }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't' })
    await w.until(() => w.submitted.length === 1)
    expect(w.spawns[0]!.argv).not.toContain('--sandbox')
  })

  test('agyBin takes a full path (N237)', { options: { ...AGY, agyBin: 'C:/Users/x/AppData/Local/agy/bin/agy.exe' } }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't' })
    await w.until(() => w.submitted.length === 1)
    expect(w.spawns[0]!.argv[0]).toBe('C:/Users/x/AppData/Local/agy/bin/agy.exe')
    expect(w.submitted[0]).toContain('Status: done')
  })

  test('a write outside owns is reported by the write check', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('write-outside')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't', owns: ['notes/'] })
    await w.until(() => w.submitted.length === 1)
    expect(w.submitted[0]).toContain('wrote outside owns: other/x.md (created)')
    expect(w.submitted[0]).toContain('Status: partial')
  })

  test('the token limit stops a run (N235)', { options: { ...AGY, maxTokensPerRun: 25000 } }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('slow-tokens')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't' })
    for (let i = 0; i < 5 && !w.submitted.length; i++) await w.clock.advance(1000)
    await w.until(() => w.submitted.length === 1)
    expect(w.submitted[0]).toContain('stopped at 30.0k tokens')
  })

  test('a timeout stops the run', { options: { ...AGY, runTimeoutMin: 1 } }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('hang')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 'slow' })
    await w.clock.advance(61_000)
    await w.until(() => w.submitted.length === 1)
    expect(w.submitted[0]).toContain('stopped after 1 min')
  })

  test('credentials in the run never reach the log or the packet', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('leak')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't' })
    await w.until(() => w.submitted.length === 1)
    // full.md holds the worker's answer too (N250 c)
    for (const text of [w.submitted[0]!, w.files.get('.relay/runs/scout/live.log')!, w.files.get('.relay/runs/scout/001.packet.json')!, w.files.get('.relay/runs/scout/001.full.md')!]) {
      expect(text).not.toContain('example-bearer-value-0001')
      expect(text).not.toContain('example-token-value-0002')
      expect(text).not.toContain('example-password-0003')
    }
  })

  test('worker_status shows the agy version and the ignored effort (N228, N238)', { options: { defaultBackend: 'agy', workerEffort: 'high' } }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't' })
    await w.until(() => w.submitted.length === 1)
    expect(w.spawns[0]!.argv).not.toContain('--effort')
    const status = await w.status($)
    expect(status).toContain('agy')
    expect(status).toContain('effort')
    expect(w.runs.some(r => r.argv.join(' ') === 'agy --version')).toBe(true)
    expect(status).toContain('agy 0.0.0 differs from the checked version 1.5.20')
  })
})

// contract 0001, Nachtrag 3b (N240, N243, N248)
describe('agy backend, Nachtrag 3b', () => {
  const BODY = 'MIIEexampleNotARealKeyBody0001'
  const SECRET_VALUES = ['example-bearer-value-0001', 'example-token-value-0002', 'example-password-0003']

  test('N240: a key in a denied action reaches neither the report nor the files', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('denied-key')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't' })
    await w.until(() => w.submitted.length === 1)
    // every entry is hidden, not only the key part (N240 b, N250 c)
    expect(w.submitted[0]).toContain('agy denied 2 action(s) it could not ask for: (hidden), (hidden);')
    for (const [name, text] of [['report', w.submitted[0]!], ...[...w.files].filter(([p]) => p.startsWith('.relay/runs/'))]) {
      expect(`${name}: ${text}`).not.toContain(BODY)
    }
  })

  test('N243: a model that reads as an option is refused before the start', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't', model: '--dangerously-skip-permissions' })
    await w.until(() => w.submitted.length === 1)
    expect(w.spawns).toHaveLength(0)
    expect(w.submitted[0]).toContain('Worker was not started')
    expect(w.submitted[0]).toContain('Status: failed')
  })

  test('N250 a: a refused model keeps the session; a credential model name is in no report', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 'one', model: 'gemini-4-neon-high' })
    await w.until(() => w.submitted.length === 1)
    await w.send($, { role: 'scout', task: 'two', model: 'token=example-token-value-0002' })
    await w.until(() => w.submitted.length === 2)
    expect(w.spawns).toHaveLength(1)
    expect(w.submitted[1]).toContain('Worker was not started')
    for (const text of [w.submitted[1]!, w.files.get('.relay/runs/scout/002.packet.json') ?? '', await w.status($)]) {
      expect(text).not.toContain('example-token-value-0002')
    }
    await w.send($, { role: 'scout', task: 'three', model: 'gemini-4-neon-high' })
    await w.until(() => w.submitted.length === 3)
    const argv = w.spawns[1]!.argv
    expect(argv[argv.indexOf('--conversation') + 1]).toBe('00000001-c625-445b-8cfe-f4af83bec784')
  })

  test('N248: without a packet the fallback compressor builds one', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('no-packet')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't' })
    await w.until(() => w.submitted.length === 1)
    expect(w.submitted[0]).toContain('Built by haiku.')
  })

  test('N248: an error result, a crash and an answer with exit 1', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('error', 'crash', 'answer-exit1')
    if (!(await w.start($))) return
    for (const task of ['one', 'two', 'three']) {
      await w.send($, { role: `r-${task}`, task })
      await w.until(() => w.submitted.some(s => s.includes(`r-${task} · run 1`)))
    }
    const of = (role: string) => w.submitted.find(s => s.includes(`${role} · run 1`))!
    expect(of('r-one')).toContain('error (unknown)')
    expect(of('r-one')).toContain('Status: failed')
    expect(of('r-two')).toContain('error (cli)')
    expect(of('r-two')).toContain('Status: failed')
    expect(of('r-three')).toContain('error (cli)')
    expect(of('r-three')).toContain('Status: partial')
  })

  test('N248: credentials in an error stay out of the report, full.md and live.log', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    w.play('leak-error')
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 't' })
    await w.until(() => w.submitted.length === 1)
    const full = w.files.get('.relay/runs/scout/001.full.md')
    expect(full).toBeDefined()
    for (const text of [w.submitted[0]!, full!, w.files.get('.relay/runs/scout/live.log') ?? '']) {
      for (const s of SECRET_VALUES) expect(text).not.toContain(s)
    }
  })

  test('N248: a worktree role runs agy in its worktree', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    await w.send($, { role: 'coder', task: 't', isolation: 'worktree', owns: ['src/'] })
    await w.until(() => w.submitted.length === 1)
    expect(w.spawns[0]!.cwd).toBe('/w/.relay/worktrees/coder')
    expect(w.spawns[0]!.argv[0]).toBe('agy')
  })

  test('N248: a brief with credentials is never in argv, in full in the task on stdin', { options: AGY }, async ($: any, on: any) => {
    const w = fakeWorld(on)
    if (!(await w.start($))) return
    await w.send($, { role: 'scout', task: 'Do it', brief: 'Deploys with token=example-token-value-0002 to staging.' })
    await w.until(() => w.submitted.length === 1)
    const call = w.spawns[0]!
    expect(call.argv.join(' ')).not.toContain('example-token-value-0002')
    const content = input(call.input).message.content
    expect(content).toContain('(the full brief comes with the task)')
    expect(content).toContain('Your role brief, in full (kept off the command line):\nDeploys with token=example-token-value-0002 to staging.')
    expect(content.endsWith('Do it')).toBe(true)
  })
})
