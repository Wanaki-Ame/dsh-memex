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

    function RecordEditor({ editing, onChange, onSave, onCancel, saving, error }) {
      const isNew = editing.isNew
      const update = patch => onChange({ ...editing, ...patch })
      return h('div', { className: 'memex-card' },
        h('div', { className: 'memex-card-head' },
          h('h3', null, isNew ? '新增记忆' : '编辑记忆'),
          h('span', { className: 'memex-muted' }, editing.id || ''),
        ),
        error ? h('div', { className: 'memex-notice memex-notice-error' }, error) : null,
        h('div', { className: 'memex-row' },
          h(Field, { label: '层级' },
            h('select', { className: 'memex-select', value: editing.layer, disabled: !isNew, onChange: event => update({ layer: event.target.value }) },
              ['L1', 'L2', 'L3', 'project'].map(layer => h('option', { key: layer, value: layer }, layer)),
            ),
          ),
          h(Field, { label: '类型' },
            h('select', { className: 'memex-select', value: editing.kind, disabled: !isNew, onChange: event => update({ kind: event.target.value }) },
              ['rule', 'index', 'fact', 'doc', 'sop', 'tool_ref', 'project'].map(kind => h('option', { key: kind, value: kind }, kind)),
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

    function Overlay() {
      const open = usePanelOpen()
      const [data, setData] = React.useState(null)
      const [loading, setLoading] = React.useState(false)
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const [tab, setTab] = React.useState('memories')
      const [profileDraft, setProfileDraft] = React.useState('')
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
          await request('/profile', 'POST', { content: profileDraft, reason: '用户在 Memex 面板手动编辑用户画像' })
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
                  h('span', null, record.updatedAt ?? record.createdAt ?? ''),
                  record.status === 'archived' ? h('span', null, '已归档') : null,
                ),
              )),
          ) : null,
          data && tab === 'status' ? h('div', { className: 'memex-stack' },
            h('div', { className: 'memex-stats' },
              h('div', { className: 'memex-stat' }, h('strong', null, data.status?.counts?.L1 ?? 0), h('span', null, 'L1 规则')),
              h('div', { className: 'memex-stat' }, h('strong', null, data.status?.counts?.L2 ?? 0), h('span', null, 'L2 事实')),
              h('div', { className: 'memex-stat' }, h('strong', null, data.status?.counts?.L3 ?? 0), h('span', null, 'L3 技能/工具')),
              h('div', { className: 'memex-stat' }, h('strong', null, data.status?.counts?.project ?? 0), h('span', null, '项目记忆')),
              h('div', { className: 'memex-stat' }, h('strong', null, `${data.status?.profile?.chars ?? 0}`), h('span', null, '用户画像字符')),
              h('div', { className: 'memex-stat' }, h('strong', null, `${data.status?.l1?.chars ?? 0}`), h('span', null, 'L1 字符')),
            ),
            h('div', { className: 'memex-card' },
              h('div', { className: 'memex-card-head' }, h('h3', null, '状态与工作记忆')),
              h('pre', { className: 'memex-pre' }, JSON.stringify({
                status: data.status,
                working: data.working,
                projects: data.projects,
                metrics: data.metrics,
              }, null, 2)),
            ),
            h('div', { className: 'memex-card' },
              h('div', { className: 'memex-card-head' }, h('h3', null, '最近审计')),
              h('pre', { className: 'memex-pre' }, JSON.stringify(data.audit, null, 2)),
            ),
          ) : null,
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
