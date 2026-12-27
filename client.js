window.__ModuleLoader__.load({
  id: 'dsh-memex',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const API = '/memex/api'

    let panelOpen = false
    const listeners = new Set()

    function setPanelOpen(next) {
      panelOpen = next
      for (const listener of listeners) listener()
    }

    function usePanelOpen() {
      const [open, setOpen] = React.useState(panelOpen)
      React.useEffect(() => {
        const listener = () => setOpen(panelOpen)
        listeners.add(listener)
        return () => listeners.delete(listener)
      }, [])
      return open
    }

    async function request(path, method = 'GET', body) {
      const init = {
        method,
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      }
      if (body !== undefined) {
        init.headers['content-type'] = 'application/json'
        init.body = JSON.stringify(body)
      }
      const response = await fetch(API + path, init)
      let payload
      try {
        payload = await response.json()
      } catch {
        throw new Error(`请求失败（HTTP ${response.status}）`)
      }
      if (!response.ok || payload?.ok === false) {
        throw new Error(payload?.error?.message || `请求失败（HTTP ${response.status}）`)
      }
      return payload
    }

    const CSS = `
.memex-header-button{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 9px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.memex-header-button:hover,.memex-header-button[aria-pressed="true"]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2)}
.memex-header-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.memex-backdrop{position:fixed;inset:0;z-index:10000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.45)}
.memex-modal{display:flex;flex-direction:column;width:min(940px,100%);max-height:min(86vh,900px);overflow:hidden;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-shadow:0 24px 80px rgba(0,0,0,.4)}
.memex-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:16px 20px 12px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.memex-head h2{margin:0;font-size:16px;line-height:24px;font-weight:600}
.memex-sub{margin:3px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.memex-actions{display:flex;align-items:center;gap:6px;flex:none}
.memex-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.memex-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.memex-btn:disabled{opacity:.5;cursor:default}
.memex-btn-primary{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary);color:#fff}
.memex-btn-primary:hover:not(:disabled){background:var(--dsw-alias-brand-primary);opacity:.9}
.memex-btn-danger{color:var(--dsw-alias-state-error-primary)}
.memex-btn-danger:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.memex-btn-icon{width:28px;padding:0;border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary);font-size:18px;line-height:1}
.memex-tabs{display:flex;gap:18px;padding:0 20px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.memex-tab{height:36px;padding:0 2px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;cursor:pointer}
.memex-tab[aria-selected="true"]{border-bottom-color:var(--dsw-alias-label-primary);color:var(--dsw-alias-label-primary)}
.memex-body{flex:1;min-height:0;overflow:auto;padding:16px 20px 20px}
.memex-stack{display:flex;flex-direction:column;gap:14px}
.memex-card{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);padding:12px}
.memex-card h3{margin:0 0 8px;font-size:13px;font-weight:600}
.memex-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px}
.memex-card-head h3{margin:0}
.memex-muted{color:var(--dsw-alias-label-secondary);font-size:12px}
.memex-field{display:flex;flex-direction:column;gap:4px;margin-bottom:10px}
.memex-field label{color:var(--dsw-alias-label-secondary);font-size:12px}
.memex-input,.memex-select,.memex-textarea{box-sizing:border-box;width:100%;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;padding:6px 8px;outline:none}
.memex-input:focus,.memex-select:focus,.memex-textarea:focus{border-color:var(--dsw-alias-brand-primary)}
.memex-textarea{resize:vertical;min-height:70px}
.memex-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.memex-check{display:flex;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary);cursor:pointer}
.memex-check input{accent-color:var(--dsw-alias-brand-primary)}
.memex-project-row{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;padding:10px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
.memex-project-row:last-child{border-bottom:0}
.memex-project-row .memex-field{flex:1 1 110px;margin-bottom:0}
.memex-project-row .memex-project-path{flex:2 1 220px}
.memex-project-row .memex-btn{align-self:flex-end}
.memex-record{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);padding:10px 12px}
.memex-record-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.memex-record-head strong{font-size:13px;overflow-wrap:anywhere}
.memex-record-id{color:var(--dsw-alias-label-secondary);font-size:11px;overflow-wrap:anywhere}
.memex-spacer{flex:1}
.memex-badge{display:inline-flex;align-items:center;height:20px;padding:0 6px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;color:var(--dsw-alias-label-secondary);font-size:11px;line-height:18px;white-space:nowrap}
.memex-content{margin:8px 0 0;padding:8px;border-radius:6px;background:var(--dsw-alias-bg-layer-1);font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto}
.memex-meta{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:6px;color:var(--dsw-alias-label-secondary);font-size:11px}
.memex-empty{padding:24px 12px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:13px;border:1px dashed var(--dsw-alias-border-l2);border-radius:8px}
.memex-notice{padding:8px 10px;border-radius:6px;font-size:12px;line-height:18px;overflow-wrap:anywhere}
.memex-notice-ok{border:1px solid var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.memex-notice-error{border:1px solid var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.memex-pre{margin:0;padding:10px;border-radius:6px;background:var(--dsw-alias-bg-layer-1);font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
.memex-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px}
.memex-stat{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);padding:10px}
.memex-stat strong{display:block;font-size:15px;line-height:22px}
.memex-stat span{color:var(--dsw-alias-label-secondary);font-size:11px}
.memex-kv-list{display:flex;flex-direction:column;gap:6px}
.memex-kv{display:grid;grid-template-columns:96px minmax(0,1fr);gap:8px;font-size:12px;line-height:18px}
.memex-kv-label{color:var(--dsw-alias-label-secondary)}
.memex-kv-value{min-width:0;overflow-wrap:anywhere}
.memex-code{font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}
.memex-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(96px,1fr));gap:8px}
.memex-metric{display:flex;flex-direction:column;gap:1px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-base)}
.memex-metric strong{font-size:14px;line-height:20px}
.memex-metric span{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.memex-sessions{display:flex;flex-direction:column;gap:8px}
.memex-session{border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-base);padding:10px}
.memex-session-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-bottom:6px}
.memex-session-id{font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.memex-session-body{display:flex;flex-direction:column;gap:6px}
.memex-text{font-size:12px;line-height:18px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:140px;overflow:auto;padding:6px 8px;border-radius:5px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}
.memex-md{font-size:12px;line-height:1.65;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;padding:8px 10px;border-radius:6px;background:var(--dsw-alias-bg-layer-1)}
.memex-md-collapsed{position:relative;max-height:240px;overflow:hidden}
.memex-md-collapsed:after{content:"";position:absolute;left:0;right:0;bottom:0;height:42px;background:linear-gradient(transparent,var(--dsw-alias-bg-layer-1));pointer-events:none}
.memex-md p{margin:0 0 8px}
.memex-md p:last-child{margin-bottom:0}
.memex-md h1,.memex-md h2,.memex-md h3,.memex-md h4,.memex-md h5,.memex-md h6{margin:10px 0 6px;font-weight:600;line-height:1.4}
.memex-md h1{font-size:15px}
.memex-md h2{font-size:14px}
.memex-md h3{font-size:13px}
.memex-md h4,.memex-md h5,.memex-md h6{font-size:12px}
.memex-md ul,.memex-md ol{margin:0 0 8px;padding-left:20px}
.memex-md li{margin:2px 0}
.memex-md code{font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--dsw-alias-bg-layer-2);padding:1px 4px;border-radius:4px}
.memex-md pre{margin:0 0 8px;padding:8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);overflow:auto}
.memex-md pre code{background:transparent;padding:0}
.memex-md blockquote{margin:0 0 8px;padding-left:10px;border-left:3px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
.memex-md a{color:var(--dsw-alias-brand-primary);text-decoration:underline}
.memex-md hr{border:0;border-top:1px solid var(--dsw-alias-border-l2);margin:10px 0}
.memex-audit-list{display:flex;flex-direction:column}
.memex-audit-item{padding:8px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}
.memex-audit-item:last-child{border-bottom:0}
.memex-audit-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px}
.memex-audit-head strong{font-size:12px;overflow-wrap:anywhere}
.memex-audit-meta{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;margin-top:3px;overflow-wrap:anywhere}
.memex-badge-warn{border-color:var(--dsw-alias-state-warn-primary);color:var(--dsw-alias-state-warn-primary)}
@media (max-width:640px){.memex-backdrop{padding:10px}.memex-modal{max-height:92vh}.memex-head{padding:12px 14px}.memex-tabs{padding:0 14px}.memex-body{padding:12px 14px}.memex-head h2{font-size:15px}}
`

    function StyleTag() {
      return h('style', null, CSS)
    }

    function Icon() {
      return h('svg', { width: 15, height: 15, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('ellipse', { cx: 12, cy: 5, rx: 8, ry: 3 }),
        h('path', { d: 'M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5' }),
        h('path', { d: 'M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6' }),
      )
    }

    function HeaderButton() {
      const open = usePanelOpen()
      return h(React.Fragment, null,
        h(StyleTag),
        h('button', {
          type: 'button',
          className: 'memex-header-button',
          title: 'Memex 记忆',
          'aria-label': '打开 Memex 记忆',
          'aria-pressed': open,
          onClick: () => setPanelOpen(!panelOpen),
        }, h(Icon), h('span', null, '记忆')),
      )
    }

    function Field(props) {
      return h('div', { className: 'memex-field' },
        h('label', null, props.label),
        props.children,
      )
    }

    function formatTimeValue(value) {
      const raw = Number(value)
      if (!Number.isFinite(raw) || raw <= 0) return value ? String(value) : ''
      return new Date(raw).toLocaleString('zh-CN', { hour12: false })
    }

    function RecordEditor({ editing, onChange, onSave, onCancel, saving, error }) {
      const isNew = editing.isNew
      const update = patch => onChange({ ...editing, ...patch })
      const layerKinds = {
        L1: ['rule', 'index'],
        L2: ['fact', 'doc'],
        L3: ['sop', 'tool_ref'],
        project: ['project'],
      }
      const kinds = layerKinds[editing.layer] ?? []
      const layerOptions = isNew ? ['L1', 'L2', 'L3'] : [editing.layer]
      return h('div', { className: 'memex-card' },
        h('div', { className: 'memex-card-head' },
          h('h3', null, isNew ? '新增记忆' : '编辑记忆'),
          h('span', { className: 'memex-muted' }, editing.id || ''),
        ),
        error ? h('div', { className: 'memex-notice memex-notice-error' }, error) : null,
        !isNew && editing.provenance ? h('div', { className: 'memex-muted', style: { marginBottom: 8 } },
          `来源：${editing.provenance.sourceLabel ?? editing.source ?? '用户/面板'} · 证据 ${editing.provenance.evidenceCount ?? 0}`,
        ) : null,
        h('div', { className: 'memex-row' },
          h(Field, { label: '层级' },
            h('select', {
              className: 'memex-select',
              value: editing.layer,
              disabled: !isNew,
              onChange: event => {
                const layer = event.target.value
                const nextKinds = layerKinds[layer] ?? []
                update({ layer, kind: nextKinds.includes(editing.kind) ? editing.kind : (nextKinds[0] ?? editing.kind) })
              },
            }, layerOptions.map(layer => h('option', { key: layer, value: layer }, layer))),
            ),
          h(Field, { label: '类型' },
            h('select', { className: 'memex-select', value: editing.kind, disabled: !isNew, onChange: event => update({ kind: event.target.value }) },
              kinds.map(kind => h('option', { key: kind, value: kind }, kind)),
            ),
          ),
        ),
        h(Field, { label: '标题' },
          h('input', { className: 'memex-input', value: editing.title ?? '', onChange: event => update({ title: event.target.value }), placeholder: '可选，默认取正文' }),
        ),
        h(Field, { label: '内容' },
          h('textarea', { className: 'memex-textarea', value: editing.content ?? '', onChange: event => update({ content: event.target.value }), rows: 6, placeholder: '要保存的记忆内容' }),
        ),
        h('div', { className: 'memex-row' },
          h('button', { type: 'button', className: 'memex-btn memex-btn-primary', disabled: saving, onClick: onSave }, saving ? '保存中…' : '保存'),
          h('button', { type: 'button', className: 'memex-btn', disabled: saving, onClick: onCancel }, '取消'),
        ),
      )
    }

    function safeHref(url) {
      const value = String(url ?? '').trim()
      if (/^https?:\/\//i.test(value) || /^mailto:/i.test(value)) return value
      return null
    }

    function inlineMarkdown(text, prefix = '') {
      const source = String(text ?? '')
      const nodes = []
      let buffer = ''
      let index = 0
      let key = 0
      const flush = () => {
        if (buffer) {
          nodes.push(buffer)
          buffer = ''
        }
      }
      while (index < source.length) {
        const rest = source.slice(index)
        let match
        if ((match = /^`([^`]+)`/.exec(rest))) {
          flush()
          nodes.push(h('code', { key: `${prefix}c${key++}` }, match[1]))
          index += match[0].length
          continue
        }
        if ((match = /^\*\*([\s\S]+?)\*\*/.exec(rest))) {
          flush()
          nodes.push(h('strong', { key: `${prefix}b${key++}` }, inlineMarkdown(match[1], `${prefix}b${key}-`)))
          index += match[0].length
          continue
        }
        if ((match = /^~~([\s\S]+?)~~/.exec(rest))) {
          flush()
          nodes.push(h('del', { key: `${prefix}d${key++}` }, inlineMarkdown(match[1], `${prefix}d${key}-`)))
          index += match[0].length
          continue
        }
        if ((match = /^\*([^*\n]+)\*/.exec(rest))) {
          flush()
          nodes.push(h('em', { key: `${prefix}i${key++}` }, inlineMarkdown(match[1], `${prefix}i${key}-`)))
          index += match[0].length
          continue
        }
        if ((match = /^\[([^\]]+)\]\(([^)]+)\)/.exec(rest))) {
          flush()
          const href = safeHref(match[2])
          nodes.push(href
            ? h('a', { key: `${prefix}a${key++}`, href, target: '_blank', rel: 'noreferrer noopener' }, inlineMarkdown(match[1], `${prefix}a${key}-`))
            : h('span', { key: `${prefix}a${key++}` }, match[0]))
          index += match[0].length
          continue
        }
        if (source[index] === '\n') {
          flush()
          nodes.push(h('br', { key: `${prefix}br${key++}` }))
          index++
          continue
        }
        buffer += source[index++]
      }
      flush()
      return nodes
    }

    function markdownBlocks(text) {
      const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
      const blocks = []
      let index = 0
      let key = 0
      const push = node => blocks.push(node)
      while (index < lines.length) {
        const line = lines[index]
        if (line.trim() === '') {
          index++
          continue
        }
        const fence = /^```[^\s]*\s*$/.exec(line)
        if (fence) {
          index++
          const code = []
          while (index < lines.length && !/^```\s*$/.test(lines[index])) code.push(lines[index++])
          if (index < lines.length) index++
          push(h('pre', { key: `pre${key++}` }, h('code', null, code.join('\n'))))
          continue
        }
        const heading = /^(#{1,6})\s+(.*)$/.exec(line)
        if (heading) {
          const level = Math.min(6, heading[1].length)
          push(h(`h${level}`, { key: `h${key++}` }, inlineMarkdown(heading[2], `h${key}-`)))
          index++
          continue
        }
        if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
          push(h('hr', { key: `hr${key++}` }))
          index++
          continue
        }
        if (/^\s*[-*+]\s+/.test(line)) {
          const items = []
          while (index < lines.length && /^\s*[-*+]\s+/.test(lines[index])) {
            items.push(lines[index].replace(/^\s*[-*+]\s+/, ''))
            index++
          }
          push(h('ul', { key: `ul${key++}` }, items.map((item, itemIndex) => h('li', { key: itemIndex }, inlineMarkdown(item, `li${key}-${itemIndex}-`)))))
          continue
        }
        if (/^\s*\d+[.)]\s+/.test(line)) {
          const items = []
          while (index < lines.length && /^\s*\d+[.)]\s+/.test(lines[index])) {
            items.push(lines[index].replace(/^\s*\d+[.)]\s+/, ''))
            index++
          }
          push(h('ol', { key: `ol${key++}` }, items.map((item, itemIndex) => h('li', { key: itemIndex }, inlineMarkdown(item, `oli${key}-${itemIndex}-`)))))
          continue
        }
        if (/^\s*>\s?/.test(line)) {
          const quote = []
          while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
            quote.push(lines[index].replace(/^\s*>\s?/, ''))
            index++
          }
          push(h('blockquote', { key: `bq${key++}` }, inlineMarkdown(quote.join('\n'), `bq${key}-`)))
          continue
        }
        const paragraph = []
        while (
          index < lines.length
          && lines[index].trim() !== ''
          && !/^```/.test(lines[index])
          && !/^#{1,6}\s+/.test(lines[index])
          && !/^\s*[-*+]\s+/.test(lines[index])
          && !/^\s*\d+[.)]\s+/.test(lines[index])
          && !/^\s*>\s?/.test(lines[index])
        ) {
          paragraph.push(lines[index])
          index++
        }
        push(h('p', { key: `p${key++}` }, inlineMarkdown(paragraph.join('\n'), `p${key}-`)))
      }
      return blocks
    }

    function Markdown({ text, collapsed = false }) {
      return h('div', { className: `memex-md${collapsed ? ' memex-md-collapsed' : ''}` }, markdownBlocks(text))
    }

    function SummaryBlock({ text }) {
      const [expanded, setExpanded] = React.useState(false)
      const raw = String(text ?? '')
      const long = raw.length > 400 || raw.split('\n').length > 10
      return h('div', null,
        h(Markdown, { text: raw, collapsed: long && !expanded }),
        long
          ? h('div', { className: 'memex-row', style: { marginTop: 6 } },
              h('button', {
                type: 'button',
                className: 'memex-btn',
                'aria-expanded': expanded,
                onClick: () => setExpanded(!expanded),
              }, expanded ? '收起' : '展开全部'),
            )
          : null,
      )
    }

    function KeyValue({ label, children }) {
      return h('div', { className: 'memex-kv' },
        h('span', { className: 'memex-kv-label' }, label),
        h('span', { className: 'memex-kv-value' }, children),
      )
    }

    function StatusPanel({ data }) {
      const status = data.status ?? {}
      const counts = status.counts ?? {}
      const metrics = data.metrics ?? {}
      const formatTime = value => {
        const raw = Number(value)
        if (!Number.isFinite(raw) || raw <= 0) return value ? String(value) : ''
        return new Date(raw).toLocaleString('zh-CN', { hour12: false })
      }
      const allWorking = data.working ?? []
      const working = allWorking
        .filter(session => session.keyInfo || session.summary || session.dirty || session.reminder?.pendingTurnEnd)
        .sort((a, b) => Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0))
      const workingTotal = data.workingTotal ?? allWorking.length
      const projects = data.projects ?? []
      const audit = data.audit ?? []
      const metricItems = [
        ['写入', metrics.patches],
        ['画像', metrics.profiles],
        ['读取', metrics.reads],
        ['检索', metrics.searches],
        ['提纯', metrics.distills],
        ['提交', metrics.commits],
        ['导入', metrics.imports],
        ['清理', metrics.cleanups],
      ]

      return h('div', { className: 'memex-stack' },
        h('div', { className: 'memex-stats' },
          h('div', { className: 'memex-stat' }, h('strong', null, counts.L1 ?? 0), h('span', null, 'L1 规则')),
          h('div', { className: 'memex-stat' }, h('strong', null, counts.L2 ?? 0), h('span', null, 'L2 事实')),
          h('div', { className: 'memex-stat' }, h('strong', null, counts.L3 ?? 0), h('span', null, 'L3 技能/工具')),
          h('div', { className: 'memex-stat' }, h('strong', null, counts.project ?? 0), h('span', null, '项目记忆')),
          h('div', { className: 'memex-stat' }, h('strong', null, status.profile?.chars ?? 0), h('span', null, '用户画像字符')),
          h('div', { className: 'memex-stat' }, h('strong', null, status.l1?.chars ?? 0), h('span', null, 'L1 索引字符')),
          h('div', { className: 'memex-stat' }, h('strong', null, status.workingSessions ?? 0), h('span', null, '工作会话')),
          h('div', { className: 'memex-stat' }, h('strong', null, status.auditEntries ?? 0), h('span', null, '审计记录')),
        ),
        h('div', { className: 'memex-card' },
          h('div', { className: 'memex-card-head' }, h('h3', null, '存储与预算')),
          h('div', { className: 'memex-kv-list' },
            h(KeyValue, { label: '存储模式' }, status.storageMode ?? '-'),
            h(KeyValue, { label: '数据目录' }, h('code', { className: 'memex-code' }, status.dataDir ?? '-')),
            h(KeyValue, { label: '用户画像' }, `${status.profile?.chars ?? 0} / ${status.profile?.maxChars ?? 0} 字符 · v${status.profile?.version ?? 0}`),
            h(KeyValue, { label: 'L1 索引' }, `${status.l1?.chars ?? 0} / ${status.l1?.maxChars ?? 0} 字符 · ${status.l1?.lines ?? 0} 行 · v${status.l1?.version ?? 0}${status.l1?.truncated ? ' · 已截断' : ''}`),
            h(KeyValue, { label: 'L1 说明' }, '索引字符包含固定标题与工具提示；规则数为 0 时也可能有基础字符。'),
            h(KeyValue, { label: '工作会话' }, `${status.workingSessions ?? 0} 个`),
            h(KeyValue, { label: '审计记录' }, `${status.auditEntries ?? 0} 条`),
          ),
        ),
        h('div', { className: 'memex-card' },
          h('div', { className: 'memex-card-head' }, h('h3', null, '使用计数')),
          h('div', { className: 'memex-metrics' },
            metricItems.map(([label, value]) => h('div', { className: 'memex-metric', key: label },
              h('strong', null, value ?? 0),
              h('span', null, label),
            )),
          ),
        ),
        h('div', { className: 'memex-card' },
          h('div', { className: 'memex-card-head' }, h('h3', null, `工作记忆（${working.length}/${workingTotal}）`)),
          working.length === 0
            ? h('div', { className: 'memex-empty' }, '暂无工作记忆。')
            : h('div', { className: 'memex-sessions' }, working.map(session => h('div', { className: 'memex-session', key: session.sessionId },
              h('div', { className: 'memex-session-head' },
                h('code', { className: 'memex-session-id', title: session.sessionId }, session.sessionId),
                session.dirty
                  ? h('span', { className: 'memex-badge memex-badge-warn' }, '未提纯')
                  : h('span', { className: 'memex-badge' }, '干净'),
                h('span', { className: 'memex-muted' }, formatTime(session.updatedAt)),
              ),
              h('div', { className: 'memex-session-body' },
                session.keyInfo
                  ? h('div', null, h('div', { className: 'memex-kv-label' }, 'key_info'), h('div', { className: 'memex-text' }, session.keyInfo))
                  : null,
                session.summary
                  ? h('div', null, h('div', { className: 'memex-kv-label' }, 'summary'), h(SummaryBlock, { text: session.summary }))
                  : null,
                !session.keyInfo && !session.summary ? h('div', { className: 'memex-muted' }, '（空）') : null,
              ),
            ))),
        ),
        h('div', { className: 'memex-card' },
          h('div', { className: 'memex-card-head' }, h('h3', null, `项目记忆（${projects.length}）`)),
          projects.length === 0
            ? h('div', { className: 'memex-empty' }, '暂无项目记忆。')
            : h('div', { className: 'memex-sessions' }, projects.map(project => h('div', { className: 'memex-session', key: project.projectId },
              h('div', { className: 'memex-session-head' },
                h('code', { className: 'memex-session-id' }, project.projectId),
                h('span', { className: 'memex-muted' }, project.memoryId ?? ''),
              ),
              h('div', { className: 'memex-text' }, project.workspacePath ?? ''),
            ))),
        ),
        h('div', { className: 'memex-card' },
          h('div', { className: 'memex-card-head' }, h('h3', null, `最近审计（${audit.length}）`)),
          audit.length === 0
            ? h('div', { className: 'memex-empty' }, '暂无审计记录。')
            : h('div', { className: 'memex-audit-list' }, audit.map((entry, index) => h('div', { className: 'memex-audit-item', key: `${entry.ts ?? ''}-${index}` },
              h('div', { className: 'memex-audit-head' },
                h('span', { className: 'memex-badge' }, entry.action ?? 'event'),
                entry.id ? h('strong', null, entry.id) : null,
                entry.layer ? h('span', { className: 'memex-muted' }, entry.layer) : null,
                h('span', { className: 'memex-spacer' }),
                h('span', { className: 'memex-muted' }, formatTime(entry.ts)),
              ),
              entry.reason ? h('div', { className: 'memex-audit-meta' }, entry.reason) : null,
            ))),
        ),
      )
    }

    function ReminderPanel({ data, draft, onChange, onSave, onReset, saving }) {
      const settings = draft ?? data?.reminder?.settings ?? {}
      const projects = Array.isArray(settings.projects) ? settings.projects : []
      const update = (key, value) => onChange({ ...settings, [key]: value })
      const perTurnOptions = [[1, '1 次'], [2, '2 次'], [3, '3 次'], [5, '5 次'], [0, '不限']]
      const updateProject = (index, patch) => {
        const next = projects.map((project, projectIndex) => (
          projectIndex === index ? { ...project, ...patch } : project
        ))
        onChange({ ...settings, projects: next })
      }
      const addProject = () => {
        onChange({
          ...settings,
          projects: [...projects, { workspacePath: '', enabled: true, onTurnEnd: true }],
        })
      }
      const removeProject = index => {
        onChange({ ...settings, projects: projects.filter((_, projectIndex) => projectIndex !== index) })
      }
      const boolValue = value => (value === undefined ? '' : String(value))
      const setBool = (index, key, value) => updateProject(index, { [key]: value === '' ? undefined : value === 'true' })
      const setNumber = (index, key, value) => updateProject(index, { [key]: value === '' ? undefined : Number(value) })

      return h('div', { className: 'memex-stack' },
        h('div', { className: 'memex-card' },
          h('div', { className: 'memex-card-head' },
            h('h3', null, '记忆整理提醒'),
            h('span', { className: 'memex-muted' }, data?.reminder?.source === 'store' ? '面板设置' : '插件配置默认值'),
          ),
          h('p', { className: 'memex-muted', style: { marginTop: 0 } }, '提醒只提示模型执行 memex_distill + memex_commit，不会自动写入记忆，也不会额外调用模型。'),
          h('div', { className: 'memex-row', style: { marginBottom: 10 } },
            h('label', { className: 'memex-check' },
              h('input', { type: 'checkbox', checked: settings.enabled !== false, onChange: event => update('enabled', event.target.checked) }),
              '启用提醒',
            ),
            h('label', { className: 'memex-check' },
              h('input', { type: 'checkbox', checked: settings.onTurnEnd !== false, onChange: event => update('onTurnEnd', event.target.checked) }),
              '任务完成时提醒',
            ),
          ),
          h('div', { className: 'memex-row', style: { marginBottom: 10 } },
            h('div', { className: 'memex-field', style: { flex: '0 1 220px' } },
              h('label', null, '每次用户提问最多提醒次数（更换问题后重新计数）'),
              h('select', { className: 'memex-select', value: String(settings.remindersPerTurn ?? 1), onChange: event => update('remindersPerTurn', Number(event.target.value)) },
                perTurnOptions.map(([value, label]) => h('option', { key: value, value: String(value) }, label)),
              ),
            ),
          ),
          h('div', { className: 'memex-row' },
            h('div', { className: 'memex-field', style: { flex: '1 1 160px' } },
              h('label', null, '每 N 个 step 提醒'),
              h('input', { className: 'memex-input', type: 'number', min: 0, max: 1000, value: settings.everySteps ?? '', onChange: event => update('everySteps', event.target.value === '' ? 0 : Number(event.target.value)) }),
            ),
            h('div', { className: 'memex-field', style: { flex: '1 1 160px' } },
              h('label', null, '少于 N 步不提醒'),
              h('input', { className: 'memex-input', type: 'number', min: 0, max: 1000, value: settings.minSteps ?? '', onChange: event => update('minSteps', event.target.value === '' ? 0 : Number(event.target.value)) }),
            ),
          ),
          h('p', { className: 'memex-muted', style: { margin: '0 0 8px' } }, '按 step 计数；每次用户发送新问题后 step 计数与提醒次数重置。everySteps 设为 0 可关闭按步数提醒。'),
        ),
        h('div', { className: 'memex-card' },
          h('div', { className: 'memex-card-head' },
            h('h3', null, `项目覆盖（${projects.length}）`),
            h('button', { type: 'button', className: 'memex-btn', onClick: addProject }, '添加项目覆盖'),
          ),
          h('p', { className: 'memex-muted', style: { marginTop: 0 } }, '按 workspace 路径匹配；留空字段继承全局设置。'),
          projects.length === 0
            ? h('div', { className: 'memex-empty' }, '暂无项目覆盖，所有项目使用全局设置。')
            : projects.map((project, index) => h('div', { className: 'memex-project-row', key: index },
                h('div', { className: 'memex-field memex-project-path' },
                  h('label', null, 'Workspace 路径'),
                  h('input', { className: 'memex-input', value: project.workspacePath ?? '', placeholder: 'D:\\Workspace\\example-project', onChange: event => updateProject(index, { workspacePath: event.target.value }) }),
                ),
                h('div', { className: 'memex-field' },
                  h('label', null, '启用'),
                  h('select', { className: 'memex-select', value: boolValue(project.enabled), onChange: event => setBool(index, 'enabled', event.target.value) },
                    h('option', { value: '' }, '继承'),
                    h('option', { value: 'true' }, '开启'),
                    h('option', { value: 'false' }, '关闭'),
                  ),
                ),
                h('div', { className: 'memex-field' },
                  h('label', null, '完成时提醒'),
                  h('select', { className: 'memex-select', value: boolValue(project.onTurnEnd), onChange: event => setBool(index, 'onTurnEnd', event.target.value) },
                    h('option', { value: '' }, '继承'),
                    h('option', { value: 'true' }, '开启'),
                    h('option', { value: 'false' }, '关闭'),
                  ),
                ),
                h('div', { className: 'memex-field' },
                  h('label', null, '每次提问最多提醒'),
                  h('select', { className: 'memex-select', value: project.remindersPerTurn === undefined ? '' : String(project.remindersPerTurn), onChange: event => setNumber(index, 'remindersPerTurn', event.target.value) },
                    h('option', { value: '' }, '继承'),
                    h('option', { value: '1' }, '1 次'),
                    h('option', { value: '2' }, '2 次'),
                    h('option', { value: '3' }, '3 次'),
                    h('option', { value: '5' }, '5 次'),
                    h('option', { value: '0' }, '不限'),
                  ),
                ),
                h('div', { className: 'memex-field' },
                  h('label', null, '每 N step'),
                  h('input', { className: 'memex-input', type: 'number', min: 0, max: 1000, value: project.everySteps ?? '', placeholder: '继承', onChange: event => setNumber(index, 'everySteps', event.target.value) }),
                ),
                h('div', { className: 'memex-field' },
                  h('label', null, '最少 step'),
                  h('input', { className: 'memex-input', type: 'number', min: 0, max: 1000, value: project.minSteps ?? '', placeholder: '继承', onChange: event => setNumber(index, 'minSteps', event.target.value) }),
                ),
                h('button', { type: 'button', className: 'memex-btn memex-btn-danger', onClick: () => removeProject(index) }, '移除'),
              )),
        ),
        h('div', { className: 'memex-row' },
          h('button', { type: 'button', className: 'memex-btn memex-btn-primary', disabled: saving, onClick: onSave }, saving ? '保存中…' : '保存提醒设置'),
          h('button', { type: 'button', className: 'memex-btn', disabled: saving, onClick: onReset }, '恢复插件默认'),
        ),
      )
    }

    function SourcePanel({ data, saving, onDream }) {
      const records = data?.records ?? []
      const byId = new Map(records.map(record => [record.id, record]))
      const recallLog = data?.recallLog ?? []
      const dream = data?.dream ?? {}
      const dreamLog = data?.dreamLog ?? []
      const fieldLabels = { triggers: '触发词', title: '标题', tags: '标签', content: '正文' }
      const recordLabel = id => {
        const record = byId.get(id)
        if (!record) return '（已删除/已归档）'
        return `${record.title || record.id}${record.status === 'archived' ? '（已归档）' : ''}`
      }
      const whyText = item => {
        const byField = item.byField ?? {}
        const parts = []
        for (const key of ['triggers', 'title', 'tags', 'content']) {
          const terms = (byField[key] ?? []).slice(0, 2)
          if (terms.length) parts.push(`${fieldLabels[key]}:${terms.join('+')}`)
        }
        if (!parts.length && (item.matched ?? []).length) parts.push(`命中:${item.matched.slice(0, 2).join('+')}`)
        return parts.join(' ')
      }
      const renderRun = (run, compact = false) => h('div', { key: run.id ?? `${run.ts}-${run.trigger}`, style: { marginBottom: compact ? 8 : 4 } },
        h('div', { className: 'memex-row' },
          h('strong', null, formatTimeValue(run.ts)),
          h('span', { className: 'memex-badge' }, run.trigger ?? 'manual'),
          h('span', { className: 'memex-muted' }, `${run.mode ?? 'safe'}${run.dryRun ? ' · dry-run' : ''}`),
          h('span', { className: 'memex-muted' }, run.summary ?? ''),
        ),
        (run.applied ?? []).length ? h('div', { className: 'memex-muted' }, `已应用：${run.applied.map(item => `${item.op}${item.id ? ` ${item.id}` : ''}`).join('；')}`) : null,
        (run.suggestions ?? []).length ? h('div', { className: 'memex-muted' }, `建议：${run.suggestions.length} 条`) : null,
      )
      return h('div', { className: 'memex-stack' },
        h('div', { className: 'memex-card' },
          h('div', { className: 'memex-card-head' },
            h('h3', null, `最近自动召回（${recallLog.length}）`),
            h('span', { className: 'memex-muted' }, '只记录相关词/分数线索，不存上下文原文'),
          ),
          recallLog.length === 0
            ? h('div', { className: 'memex-empty' }, '还没有自动召回记录。命中 L2 且满足阈值时才会注入并记录；低于阈值的候选会写入 recall-trace.jsonl 供调参。')
            : recallLog.map(entry => h('div', { key: entry.id, className: 'memex-record' },
              h('div', { className: 'memex-record-head' },
                h('strong', null, formatTimeValue(entry.ts)),
                h('span', { className: 'memex-muted' }, `session ${String(entry.sessionId ?? '').replace(/^session-/, '').slice(0, 8) || '-'} · turn ${entry.turn ?? 0}${entry.truncated ? ' · 已截断' : ''}`),
              ),
              (entry.priorityTerms ?? []).length ? h('div', { className: 'memex-muted' },
                `当前词：${entry.priorityTerms.slice(0, 8).join('+')}${entry.priorityTerms.length > 8 ? '…' : ''}${entry.minScore != null ? ` · 阈值=${entry.minScore}` : ''}`,
              ) : null,
              (entry.items ?? []).map(item => h('div', { key: item.id, className: 'memex-meta' },
                h('span', null, recordLabel(item.id)),
                h('span', null, `分=${item.score ?? 0}`),
                whyText(item) ? h('span', null, whyText(item)) : null,
                h('span', null, `来源：${byId.get(item.id)?.provenance?.sourceLabel ?? byId.get(item.id)?.source ?? '-'}`),
              )),
            )),
        ),
        h('div', { className: 'memex-card' },
          h('div', { className: 'memex-card-head' },
            h('h3', null, 'Dreaming 整理'),
            h('div', { className: 'memex-actions' },
              h('button', { type: 'button', className: 'memex-btn', disabled: saving || dream.enabled === false, onClick: () => onDream(true) }, '试运行整理'),
              h('button', { type: 'button', className: 'memex-btn memex-btn-primary', disabled: saving || dream.enabled === false, onClick: () => onDream(false) }, saving ? '整理中…' : '立即整理'),
            ),
          ),
          h('p', { className: 'memex-muted', style: { marginTop: 0 } }, '只整理 global L2：合并完全重复、为空 triggers 补高区分度词；不删除记录、不改正文、不调用模型。冲突/过期/提升只给建议。'),
          h('div', { className: 'memex-meta' },
            h('span', null, `状态：${dream.enabled === false ? '已关闭' : dream.autoRun === false ? '仅手动' : '自动 + 手动'}`),
            h('span', null, `模式：${dream.mode ?? 'safe'}`),
            h('span', null, `上次：${formatTimeValue(dream.lastDreamAt) || '从未'}`),
            h('span', null, `日志：${dream.logTotal ?? dreamLog.length}`),
          ),
          dream.lastRun ? renderRun(dream.lastRun) : h('div', { className: 'memex-empty' }, '还没有 Dreaming 运行记录。'),
          dreamLog.length > 0 ? h('details', { style: { marginTop: 8 } },
            h('summary', { className: 'memex-muted' }, `历史记录（${dreamLog.length}）`),
            dreamLog.map(run => renderRun(run, true)),
          ) : null,
        ),
      )
    }

    function Overlay() {
      const open = usePanelOpen()
      const [data, setData] = React.useState(null)
      const [loading, setLoading] = React.useState(false)
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const [tab, setTab] = React.useState('memories')
      const [profileDraft, setProfileDraft] = React.useState('')
      const [reminderDraft, setReminderDraft] = React.useState(null)
      const [editing, setEditing] = React.useState(null)
      const [editError, setEditError] = React.useState('')
      const [saving, setSaving] = React.useState(false)

      async function refresh() {
        setLoading(true)
        setError('')
        try {
          const next = await request('/state')
          setData(next)
          setProfileDraft(next.profile?.content ?? '')
          setReminderDraft(next.reminder?.settings ?? null)
        } catch (err) {
          setError(err?.message ?? String(err))
        } finally {
          setLoading(false)
        }
      }

      React.useEffect(() => {
        if (open) refresh()
      }, [open])

      React.useEffect(() => {
        if (!open) return undefined
        const onKeyDown = event => {
          if (event.key === 'Escape') {
            if (editing) setEditing(null)
            else setPanelOpen(false)
          }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [open, editing])

      if (!open) return null

      async function saveProfile() {
        setSaving(true)
        setError('')
        setNotice('')
        try {
          await request('/profile', 'POST', {
            content: profileDraft,
            reason: '用户在 Memex 面板手动编辑用户画像',
            ...(typeof data?.profile?.version === 'number' ? { expectedVersion: data.profile.version } : {}),
          })
          await refresh()
          setNotice('用户画像已保存')
        } catch (err) {
          setError(err?.message ?? String(err))
        } finally {
          setSaving(false)
        }
      }

      async function clearProfile() {
        if (!window.confirm('清空用户画像？')) return
        setSaving(true)
        setError('')
        setNotice('')
        try {
          await request('/profile', 'DELETE')
          await refresh()
          setNotice('用户画像已清空')
        } catch (err) {
          setError(err?.message ?? String(err))
        } finally {
          setSaving(false)
        }
      }

      async function saveRecord() {
        if (!editing) return
        setSaving(true)
        setEditError('')
        try {
          await request('/records', 'POST', {
            ...(editing.isNew ? {} : { id: editing.id }),
            layer: editing.layer,
            kind: editing.kind,
            title: editing.title,
            content: editing.content,
            reason: '用户在 Memex 面板手动编辑',
          })
          await refresh()
          setEditing(null)
          setNotice(editing.isNew ? '记忆已新增' : '记忆已保存')
        } catch (err) {
          setEditError(err?.message ?? String(err))
        } finally {
          setSaving(false)
        }
      }

      async function removeRecord(record) {
        if (!window.confirm(`删除记忆「${record.title || record.id}」？`)) return
        setSaving(true)
        setError('')
        setNotice('')
        try {
          await request(`/records/${encodeURIComponent(record.id)}`, 'DELETE')
          await refresh()
          if (editing?.id === record.id) setEditing(null)
          setNotice('记忆已删除')
        } catch (err) {
          setError(err?.message ?? String(err))
        } finally {
          setSaving(false)
        }
      }

      async function saveReminder() {
        if (!reminderDraft) return
        const invalid = (reminderDraft.projects ?? []).some(project => (
          !String(project.workspacePath ?? '').trim() && !String(project.projectId ?? '').trim()
        ))
        if (invalid) {
          setError('项目覆盖需要填写 workspace 路径')
          return
        }
        setSaving(true)
        setError('')
        setNotice('')
        try {
          await request('/reminder', 'POST', { settings: reminderDraft })
          await refresh()
          setNotice('提醒设置已保存')
        } catch (err) {
          setError(err?.message ?? String(err))
        } finally {
          setSaving(false)
        }
      }

      async function resetReminder() {
        if (!window.confirm('恢复插件默认提醒设置？')) return
        setSaving(true)
        setError('')
        setNotice('')
        try {
          await request('/reminder', 'DELETE')
          await refresh()
          setNotice('已恢复插件默认提醒设置')
        } catch (err) {
          setError(err?.message ?? String(err))
        } finally {
          setSaving(false)
        }
      }

      async function runDream(dryRun) {
        if (!dryRun && !window.confirm('立即整理 global L2？将合并完全重复项、为空 triggers 补词；不会删除记录或改正文。')) return
        setSaving(true)
        setError('')
        setNotice('')
        try {
          const result = await request('/dream', 'POST', { dryRun })
          await refresh()
          setNotice(`${dryRun ? '试运行完成' : '整理完成'}：${result.summary ?? ''}`)
        } catch (err) {
          setError(err?.message ?? String(err))
        } finally {
          setSaving(false)
        }
      }

      const records = data?.records ?? []
      const activeCount = records.filter(record => record.status !== 'archived').length
      const profileChars = profileDraft.length

      return h(React.Fragment, null,
        h(StyleTag),
        h('div', {
          className: 'memex-backdrop',
          onMouseDown: event => { if (event.target === event.currentTarget) setPanelOpen(false) },
        },
        h('div', {
          className: 'memex-modal',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'memex-modal-title',
        },
        h('div', { className: 'memex-head' },
          h('div', null,
            h('h2', { id: 'memex-modal-title' }, 'Memex 记忆'),
            h('p', { className: 'memex-sub' }, data?.config?.dataDir ? `本地存储 · ${data.config.dataDir}` : '本地存储'),
          ),
          h('div', { className: 'memex-actions' },
            h('button', { type: 'button', className: 'memex-btn', disabled: loading, onClick: refresh }, loading ? '刷新中…' : '刷新'),
            h('button', { type: 'button', className: 'memex-btn memex-btn-icon', 'aria-label': '关闭 Memex 记忆', title: '关闭', onClick: () => setPanelOpen(false) }, '×'),
          ),
        ),
        h('div', { className: 'memex-tabs', role: 'tablist' },
          h('button', { type: 'button', role: 'tab', className: 'memex-tab', 'aria-selected': tab === 'memories', onClick: () => setTab('memories') }, `记忆（${activeCount}）`),
          h('button', { type: 'button', role: 'tab', className: 'memex-tab', 'aria-selected': tab === 'status', onClick: () => setTab('status') }, '状态'),
          h('button', { type: 'button', role: 'tab', className: 'memex-tab', 'aria-selected': tab === 'reminder', onClick: () => setTab('reminder') }, '提醒'),
          h('button', { type: 'button', role: 'tab', className: 'memex-tab', 'aria-selected': tab === 'sources', onClick: () => setTab('sources') }, '来源'),
        ),
        h('div', { className: 'memex-body' },
          error ? h('div', { className: 'memex-notice memex-notice-error', role: 'alert' }, error) : null,
          notice ? h('div', { className: 'memex-notice memex-notice-ok', role: 'status' }, notice) : null,
          loading && !data ? h('div', { className: 'memex-empty' }, '加载中…') : null,
          data && tab === 'memories' ? h('div', { className: 'memex-stack' },
            h('div', { className: 'memex-card' },
              h('div', { className: 'memex-card-head' },
                h('h3', null, '用户画像'),
                h('span', { className: 'memex-muted' }, `${profileChars}/${data.config?.profileMaxChars ?? 1500} 字符`),
              ),
              h('textarea', { className: 'memex-textarea', value: profileDraft, onChange: event => setProfileDraft(event.target.value), rows: 4, placeholder: '用户身份、偏好、长期协作约定' }),
              h('div', { className: 'memex-row', style: { marginTop: 8 } },
                h('button', { type: 'button', className: 'memex-btn memex-btn-primary', disabled: saving || profileDraft === (data.profile?.content ?? ''), onClick: saveProfile }, saving ? '保存中…' : '保存画像'),
                h('button', { type: 'button', className: 'memex-btn memex-btn-danger', disabled: saving || profileDraft === '', onClick: clearProfile }, '清空画像'),
              ),
            ),
            h('div', { className: 'memex-card-head' },
              h('h3', null, '记忆记录'),
              h('div', { className: 'memex-actions' },
                h('button', { type: 'button', className: 'memex-btn', onClick: () => { setEditError(''); setEditing({ isNew: true, layer: 'L2', kind: 'fact', title: '', content: '' }) } }, '新增记忆'),
              ),
            ),
            editing ? h(RecordEditor, {
              editing,
              saving,
              error: editError,
              onChange: value => { setEditError(''); setEditing(value) },
              onSave: saveRecord,
              onCancel: () => { setEditError(''); setEditing(null) },
            }) : null,
            records.length === 0 && !editing
              ? h('div', { className: 'memex-empty' }, '还没有记忆。点击“新增记忆”，或让 Agent 使用 memex_patch 写入。')
              : records.map(record => h('div', { className: 'memex-record', key: record.id },
                h('div', { className: 'memex-record-head' },
                  h('span', { className: 'memex-badge' }, `${record.layer}/${record.kind}`),
                  h('span', { className: 'memex-badge' }, record.provenance?.sourceLabel ?? record.sourceLabel ?? '用户/面板'),
                  h('strong', null, record.title || record.id),
                  h('span', { className: 'memex-record-id' }, record.id),
                  h('span', { className: 'memex-spacer' }),
                  h('button', { type: 'button', className: 'memex-btn', onClick: () => { setEditError(''); setEditing({ ...record, isNew: false }) } }, '编辑'),
                  h('button', { type: 'button', className: 'memex-btn memex-btn-danger', disabled: saving, onClick: () => removeRecord(record) }, '删除'),
                ),
                h('pre', { className: 'memex-content' }, record.content ?? ''),
                h('div', { className: 'memex-meta' },
                  h('span', null, `scope: ${record.scope ?? 'global'}`),
                  h('span', null, `v${record.version ?? 0}`),
                  h('span', null, `证据: ${record.provenance?.evidenceCount ?? 0}`),
                  record.recallCount ? h('span', null, `召回: ${record.recallCount} 次`) : null,
                  h('span', null, formatTimeValue(record.updatedAt ?? record.createdAt)),
                  record.status === 'archived' ? h('span', null, '已归档') : null,
                ),
                (record.provenance?.evidenceRefs?.length ?? 0) > 0 ? h('details', { style: { marginTop: 6 } },
                  h('summary', { className: 'memex-muted' }, `证据引用（${record.provenance.evidenceRefs.length}）`),
                  record.provenance.evidenceRefs.map((ref, index) => h('div', { key: `${record.id}-evidence-${index}`, className: 'memex-meta' },
                    h('span', null, `${ref.sessionId || '-'} t${ref.turn ?? 0}/s${ref.step ?? 0}${ref.quote ? `：${ref.quote}` : ''}`),
                  )),
                ) : null,
              )),
          ) : null,
          data && tab === 'status' ? h(StatusPanel, { data }) : null,
          data && tab === 'reminder' ? h(ReminderPanel, {
            data,
            draft: reminderDraft,
            onChange: value => { setError(''); setNotice(''); setReminderDraft(value) },
            onSave: saveReminder,
            onReset: resetReminder,
            saving,
          }) : null,
          data && tab === 'sources' ? h(SourcePanel, { data, saving, onDream: runDream }) : null,
        ),
      ),
      ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'memex-memory',
          order: 5,
        }, HeaderButton))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'memex-memory-panel',
          order: 100,
        }, Overlay))
      },
    }
  },
})
