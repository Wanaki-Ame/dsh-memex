import { defineTool } from '@deepseek-ai/dsh-tools'

function outputSchema(properties) {
  const props = {}
  for (const [name, spec] of Object.entries(properties)) {
    props[name] = typeof spec === 'string' ? { type: spec, required: true } : { ...spec, required: true }
  }
  return { type: 'object', additionalProperties: false, properties: props }
}

export function createTools(kernel, store, config) {
  const status = defineTool({
    name: 'memex_status',
    description: '查看 Memex 存储模式、用户画像/L1 预算、记录数量和最近审计。',
    parameters: {},
    output: {
      schema: outputSchema({
        ok: 'boolean', storageMode: 'string', dataDir: 'string',
        profileChars: 'integer', profileMax: 'integer',
        l1Chars: 'integer', l1Max: 'integer', l1Lines: 'integer', l1Version: 'integer', l1Truncated: 'boolean',
        l1Count: 'integer', l2Count: 'integer', l3Count: 'integer',
        workingSessions: 'integer', auditEntries: 'integer',
      }),
      render: (_args, value) => [{
        type: 'text',
        text: [
          `Memex 状态（${value.storageMode}）`,
          `用户画像：${value.profileChars}/${value.profileMax} 字符`,
          `L1：${value.l1Chars}/${value.l1Max} 字符，${value.l1Lines} 行，v${value.l1Version}${value.l1Truncated ? '（已截断）' : ''}`,
          `记录：L1=${value.l1Count}，L2=${value.l2Count}，L3=${value.l3Count}`,
          `工作会话：${value.workingSessions}；审计：${value.auditEntries}`,
          `数据目录：${value.dataDir}`,
        ].join('\n'),
      }],
    },
    isConcurrencySafe: () => true,
    execute: async () => {
      const s = kernel.status()
      return {
        ok: true,
        storageMode: s.storageMode,
        dataDir: s.dataDir,
        profileChars: s.profile.chars,
        profileMax: s.profile.maxChars,
        l1Chars: s.l1.chars,
        l1Max: s.l1.maxChars,
        l1Lines: s.l1.lines,
        l1Version: s.l1.version,
        l1Truncated: s.l1.truncated,
        l1Count: s.counts.L1,
        l2Count: s.counts.L2,
        l3Count: s.counts.L3,
        workingSessions: s.workingSessions,
        auditEntries: s.auditEntries,
      }
    },
  })

  const index = defineTool({
    name: 'memex_index',
    description: '返回当前 Memex L1 索引或 L2 目录（有界）。默认 L1；layer="L2" 返回 L2 标题/触发词/id 目录，不含正文（详情用 memex_read）；空目录会明确显示 0 条。',
    parameters: {
      layer: { type: 'string', enum: ['L1', 'L2'], description: 'L1（默认）：L1 索引；L2：L2 目录（标题/触发词/摘要线索，不含正文）。' },
      max_chars: { type: 'integer', description: '可选最大字符数；L1 受 l1MaxChars 限制，L2 受 l2CatalogMaxChars（最多 2 倍）限制。' },
    },
    output: {
      schema: outputSchema({
        ok: 'boolean', layer: 'string', index: 'string', catalog: 'array',
        total: 'integer', shown: 'integer', truncated: 'boolean', version: 'integer',
      }),
      render: (_args, value) => [{ type: 'text', text: value.index }],
    },
    isConcurrencySafe: () => true,
    execute: async args => kernel.index(args),
  })

  const read = defineTool({
    name: 'memex_read',
    description: '按 id 读取一条 Memex 记录。长文档可用 offset/limit 分段读取；输出有界。',
    parameters: {
      id: { type: 'string', required: true, description: '记忆记录 id。' },
      offset: { type: 'integer', description: '字符偏移，默认 0。' },
      limit: { type: 'integer', description: '最多返回的字符数，受 maxReadChars 限制。' },
    },
    output: {
      schema: outputSchema({
        ok: 'boolean', id: 'string', layer: 'string', kind: 'string', title: 'string', content: 'string',
        totalChars: 'integer', offset: 'integer', truncated: 'boolean', version: 'integer', scope: 'string', checksum: 'string',
        source: 'string', sourceLabel: 'string', evidenceStatus: 'string', evidence: 'array',
        triggers: 'array', tags: 'array', createdAt: 'integer', updatedAt: 'integer',
        editedBy: 'string', status: 'string',
        provenance: { type: 'object', additionalProperties: true },
      }),
      render: (_args, value) => [{
        type: 'text',
        text: `# ${value.title}（${value.id}）\n层级=${value.layer} 类型=${value.kind} 范围=${value.scope} v${value.version} 字符=${value.totalChars}${value.truncated ? '（已截断）' : ''}`
          + `\n来源=${value.sourceLabel} 证据=${value.evidenceStatus}(${value.evidence?.length ?? 0}) 创建=${value.createdAt} 更新=${value.updatedAt}${value.editedBy ? ` 编辑=${value.editedBy}` : ''}`
          + (value.evidence?.length ? `\n证据：\n${value.evidence.map((item, index) => `  [${index + 1}] sess=${item.sessionId || '-'} t${item.turn}/s${item.step}${item.quote ? ` quote=${item.quote}` : ''}`).join('\n')}` : '')
          + `\n\n${value.content}`,
      }],
    },
    isConcurrencySafe: () => true,
    execute: async args => kernel.read(args),
  })

  const search = defineTool({
    name: 'memex_search',
    description: '按关键词检索 Memex 记录（标题/正文/标签/触发词）。返回有界匹配；这是词法检索，不是语义检索。',
    parameters: {
      query: { type: 'string', required: true, description: '要检索的关键词或短语。' },
      layer: { type: 'string', enum: ['L1', 'L2', 'L3', 'project'], description: '可选层级过滤。' },
      kind: { type: 'string', enum: ['rule', 'index', 'fact', 'doc', 'sop', 'tool_ref', 'project'], description: '可选类型过滤。' },
      scope: { type: 'string', description: '可选范围过滤。' },
      limit: { type: 'integer', description: '最多返回条数，受 searchMaxResults 限制。' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false, properties: {
          ok: { type: 'boolean', required: true },
          results: {
            type: 'array', required: true, items: {
              type: 'object', additionalProperties: false, properties: {
                id: { type: 'string', required: true }, layer: { type: 'string', required: true },
                kind: { type: 'string', required: true }, title: { type: 'string', required: true },
                scope: { type: 'string', required: true }, score: { type: 'integer', required: true },
                snippet: { type: 'string', required: true },
                matched: { type: 'array', items: { type: 'string' }, required: true },
                fields: { type: 'object', additionalProperties: true, required: true },
                byField: { type: 'object', additionalProperties: true, required: true },
                source: { type: 'string', required: true },
                sourceLabel: { type: 'string', required: true },
                evidenceStatus: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.results.length === 0
          ? '无匹配结果。'
          : value.results.map(r => {
            const why = [
              r.matched?.length ? `命中词=${r.matched.join(',')}` : '',
              r.fields && Object.values(r.fields).some(Boolean) ? `字段=${JSON.stringify(r.fields)}` : '',
            ].filter(Boolean).join(' ')
            return `${r.id} [${r.layer}/${r.kind}] 分数=${r.score} 来源=${r.sourceLabel ?? r.source ?? 'user'}${why ? ` ${why}` : ''}\n${r.snippet}`
          }).join('\n\n'),
      }],
    },
    isConcurrencySafe: () => true,
    execute: async args => kernel.search(args),
  })

  const patch = defineTool({
    name: 'memex_patch',
    description: '创建或更新一条 Memex 记录。L1 只允许规则/索引，并有 +20/5000 字符守卫。L2/L3/project 写入需要 evidence；source 固定为 distill。用户身份/偏好请使用 memex_profile。',
    parameters: {
      layer: { type: 'string', required: true, enum: ['L1', 'L2', 'L3', 'project'], description: '记忆层级。' },
      kind: { type: 'string', required: true, enum: ['rule', 'index', 'fact', 'doc', 'sop', 'tool_ref', 'project'], description: '记录类型，必须与层级匹配。' },
      id: { type: 'string', description: '要更新的现有记录 id；省略则新建。' },
      title: { type: 'string', description: '简短标题；默认取正文。' },
      content: { type: 'string', description: '新建或替换/缩短时的完整正文。' },
      old_text: { type: 'string', description: '增量修改时要替换的精确原文。' },
      new_text: { type: 'string', description: '与 old_text 配对的替换文本。' },
      reason: { type: 'string', required: true, description: '为什么这条记忆未来会有用。' },
      source: { type: 'string', enum: ['distill'], description: '来源固定 distill；user/import 仅由面板或导入内部使用。' },
      evidence: {
        type: 'array', description: '提纯记忆的证据：session/turn/step/eventIndex/toolCallId/quote/quoteHash。', items: {
          type: 'object', additionalProperties: false, properties: {
            sessionId: { type: 'string' }, turn: { type: 'integer' }, step: { type: 'integer' },
            eventIndex: { type: 'integer' }, toolCallId: { type: 'string' },
            quote: { type: 'string' }, quoteHash: { type: 'string' },
          },
        },
      },
      tags: { type: 'array', items: { type: 'string' }, description: '可选标签。' },
      triggers: { type: 'array', items: { type: 'string' }, description: 'L1 的可选触发词。' },
      scope: { type: 'string', description: 'global 或 project:<id>。' },
      expectedVersion: { type: 'integer', description: '乐观并发检查。' },
      sensitivity: { type: 'string', enum: ['normal', 'private'], description: 'private 记录不会被注入。' },
      dry_run: { type: 'boolean', description: '只校验并报告，不写入。' },
    },
    output: {
      schema: outputSchema({ ok: 'boolean', dryRun: 'boolean', id: 'string', version: 'integer', chars: 'integer' }),
      render: (_args, value) => [{
        type: 'text',
        text: `${value.dryRun ? '将修改' : '已修改'} ${value.id}@${value.version}（${value.chars} 字符）。`,
      }],
    },
    isConcurrencySafe: () => false,
    execute: async (args, exec) => kernel.patch(args, exec),
  })

  const working = defineTool({
    name: 'memex_working',
    description: '读取或更新当前会话的短期工作记忆（key_info/summary）。这不是长期记忆。',
    parameters: {
      action: { type: 'string', required: true, enum: ['get', 'set'], description: 'get 或 set。' },
      key_info: { type: 'string', description: '当前会话需要记住的任务约束/进度。' },
      summary: { type: 'string', description: '最近一轮的简短摘要。' },
    },
    output: {
      schema: outputSchema({ ok: 'boolean', keyInfo: 'string', summary: 'string', dirty: 'boolean' }),
      render: (_args, value) => [{
        type: 'text',
        text: `key_info：\n${value.keyInfo || '（空）'}\nsummary：\n${value.summary || '（空）'}\ndirty=${value.dirty}`,
      }],
    },
    isConcurrencySafe: () => false,
    execute: async (args, exec) => kernel.working(args, exec),
  })

  const profile = defineTool({
    name: 'memex_profile',
    description: '读取或更新用户画像（身份/偏好）。画像变更只允许用户请求；host 模式由宿主 tools/pre-execute 审批（宿主禁用审批时会 fail-closed），arg 模式需 approved=true。保持简短。',
    parameters: {
      action: { type: 'string', required: true, enum: ['get', 'append', 'replace'], description: 'get、append 或 replace。' },
        content: { type: 'string', description: 'append/replace 时写入的画像文本。' },
        reason: { type: 'string', description: '为什么修改画像。' },
        approved: { type: 'boolean', description: '配置要求时，画像变更的显式批准标记。' },
        expectedVersion: { type: 'integer', description: '可选乐观版本检查；与当前 profile 版本不一致时拒绝。' },
    },
    output: {
      schema: outputSchema({ ok: 'boolean', content: 'string', chars: 'integer', version: 'integer' }),
      render: (_args, value) => [{
        type: 'text',
        text: `用户画像 v${value.version}（${value.chars} 字符）：\n${value.content || '（空）'}`,
      }],
    },
    isConcurrencySafe: () => false,
    execute: async (args, exec) => kernel.profile(args, exec),
  })

  const distill = defineTool({
    name: 'memex_distill',
    description: '从当前会话中、位于工具证据之后的 assistant 结论里提取可复用候选。只读：候选不会写入；请审阅后用 memex_patch 或 memex_commit 提交。它查找显式标记：规则/决定/事实/注意/SOP/步骤/结论（也支持英文 Rule/Decision/Fact/Note/SOP/Conclusion）。',
    parameters: {
      max_candidates: { type: 'integer', description: '最大候选数，1-12，默认 8。' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false, properties: {
          ok: { type: 'boolean', required: true },
          notes: { type: 'string', required: true },
          candidates: {
            type: 'array', required: true, items: {
              type: 'object', additionalProperties: false, properties: {
                layer: { type: 'string', required: true }, kind: { type: 'string', required: true },
                title: { type: 'string', required: true }, content: { type: 'string', required: true },
                triggers: { type: 'array', items: { type: 'string' }, required: true },
                reason: { type: 'string', required: true }, trigger: { type: 'string', required: true },
                future_use: { type: 'string', required: true }, confidence: { type: 'number', required: true },
                evidence: {
                  type: 'array', required: true, items: {
                    type: 'object', additionalProperties: false, properties: {
                      sessionId: { type: 'string', required: true }, turn: { type: 'integer', required: true },
                      step: { type: 'integer', required: true }, eventIndex: { type: 'integer', required: true },
                      toolCallId: { type: 'string', required: true },
                      quote: { type: 'string', required: true },
                      quoteHash: { type: 'string', required: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.candidates.length === 0
          ? value.notes
          : value.candidates.map((c, i) => `${i + 1}. [${c.layer}/${c.kind}] ${c.title}\n${c.content}\n触发词建议=${(c.triggers ?? []).join(', ') || '（无）'}\n置信度=${c.confidence}`).join('\n\n')
            + `\n\n${value.notes}\n\n可直接作为 memex_commit 的 candidates（已含 evidence）：\n\`\`\`json\n${JSON.stringify({ candidates: value.candidates }, null, 2)}\n\`\`\``,
      }],
    },
    isConcurrencySafe: () => true,
    execute: async (args, exec) => kernel.distill(args, exec),
  })

  const commit = defineTool({
    name: 'memex_commit',
    description: '批量应用 memex_distill 候选。每个候选都经过与 memex_patch 相同的 L1/证据/密钥守卫；逐项报告部分失败。',
    parameters: {
      candidates: {
        type: 'array', required: true, description: '来自 memex_distill 的候选。', items: {
          type: 'object', additionalProperties: false, properties: {
            layer: { type: 'string', required: true, enum: ['L1', 'L2', 'L3', 'project'] },
            kind: { type: 'string', required: true },
            title: { type: 'string' }, content: { type: 'string', required: true },
            triggers: { type: 'array', items: { type: 'string' } },
            tags: { type: 'array', items: { type: 'string' } },
            reason: { type: 'string', required: true }, trigger: { type: 'string' },
            future_use: { type: 'string' }, confidence: { type: 'number' },
            evidence: {
              type: 'array', items: {
                type: 'object', additionalProperties: false, properties: {
                  sessionId: { type: 'string' }, turn: { type: 'integer' }, step: { type: 'integer' },
                  eventIndex: { type: 'integer' }, toolCallId: { type: 'string' },
                  quote: { type: 'string' }, quoteHash: { type: 'string' },
                },
              },
            },
            scope: { type: 'string' }, expectedVersion: { type: 'integer' },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false, properties: {
          ok: { type: 'boolean', required: true },
          results: {
            type: 'array', required: true, items: {
              type: 'object', additionalProperties: false, properties: {
                ok: { type: 'boolean', required: true }, index: { type: 'integer', required: true },
                id: { type: 'string', required: true }, version: { type: 'integer', required: true },
                error: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.results.map(r => r.ok ? `[${r.index}] 已写入 ${r.id}@${r.version}` : `[${r.index}] 失败：${r.error}`).join('\n'),
      }],
    },
    isConcurrencySafe: () => false,
    execute: async (args, exec) => kernel.commit(args, exec),
  })

  const project = defineTool({
    name: 'memex_project',
    description: '读取、设置或清除当前 workspace 的项目记忆。使用 DSH 工作目录；不会创建 junction，也不会改变工作目录。',
    parameters: {
      action: { type: 'string', required: true, enum: ['get', 'set', 'clear'], description: 'get、set 或 clear。' },
      path: { type: 'string', description: '可选 workspace 路径；默认使用会话工作目录。' },
      content: { type: 'string', description: 'set 时的项目记忆内容。' },
      expectedVersion: { type: 'integer', description: '可选乐观版本检查；set/clear 时与当前项目记忆版本不一致则拒绝。' },
    },
    output: {
      schema: outputSchema({
        ok: 'boolean', projectId: 'string', workspacePath: 'string', memoryId: 'string', chars: 'integer', content: 'string', version: 'integer',
      }),
      render: (_args, value) => [{
        type: 'text',
        text: `项目=${value.projectId} workspace=${value.workspacePath} 记忆=${value.memoryId || '（无）'} 字符=${value.chars}\n${value.content}`,
      }],
    },
    isConcurrencySafe: () => false,
    execute: async (args, exec) => kernel.project(args, exec),
  })

  const cleanup = defineTool({
    name: 'memex_cleanup',
    description: '查找清理候选：重复记录、过期 L2/L3 记录、已不在 DSH 注册的工具引用。不会自动删除。',
    parameters: {
      stale_days: { type: 'integer', description: '过期候选的天数阈值；默认使用配置的 staleDays。' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false, properties: {
          ok: { type: 'boolean', required: true },
          candidates: {
            type: 'array', required: true, items: {
              type: 'object', additionalProperties: false, properties: {
                reason: { type: 'string', required: true }, ids: { type: 'array', required: true, items: { type: 'string' } },
                detail: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: value.candidates.length === 0
          ? '没有清理候选。'
          : value.candidates.map(c => `${c.reason}：${c.ids.join(', ')} — ${c.detail}`).join('\n'),
      }],
    },
    isConcurrencySafe: () => true,
    execute: async (args, exec) => kernel.cleanup(args, exec),
  })

  const metrics = defineTool({
    name: 'memex_metrics',
    description: '查看 Memex 使用计数：读取、检索、写入、画像、提纯、提交、导入、清理、自动召回和 Dreaming。',
    parameters: {},
    output: {
      schema: outputSchema({
        ok: 'boolean', patches: 'integer', profiles: 'integer', reads: 'integer', searches: 'integer',
        distills: 'integer', commits: 'integer', imports: 'integer', cleanups: 'integer', recalls: 'integer',
        dreams: 'integer', dreamOps: 'integer',
      }),
      render: (_args, value) => [{
        type: 'text',
        text: `写入=${value.patches} 画像=${value.profiles} 读取=${value.reads} 检索=${value.searches} 提纯=${value.distills} 提交=${value.commits} 导入=${value.imports} 清理=${value.cleanups} 自动召回=${value.recalls} 整理=${value.dreams} 整理操作=${value.dreamOps}`,
      }],
    },
    isConcurrencySafe: () => true,
    execute: async () => {
      const m = kernel.metrics().metrics
      return {
        ok: true,
        patches: Number(m.patches) || 0,
        profiles: Number(m.profiles) || 0,
        reads: Number(m.reads) || 0,
        searches: Number(m.searches) || 0,
        distills: Number(m.distills) || 0,
        commits: Number(m.commits) || 0,
        imports: Number(m.imports) || 0,
        cleanups: Number(m.cleanups) || 0,
        recalls: Number(m.recalls) || 0,
        dreams: Number(m.dreams) || 0,
        dreamOps: Number(m.dreamOps) || 0,
      }
    },
  })

  const dream = defineTool({
    name: 'memex_dream',
    description: '本地整理 global L2：合并完全重复项、为无 triggers 的记录补高区分度触发词，并给出过期/冲突/近重复/提升建议。不删除记录、不改正文、不调用模型；默认只预览（dry_run=true）。',
    parameters: {
      dry_run: { type: 'boolean', description: '是否只预览；默认 true。设为 false 才应用 safe 操作。' },
      max_ops: { type: 'integer', description: '可选单次最多应用操作数，受 dreamingMaxOps 限制。' },
    },
    output: {
      schema: outputSchema({
        ok: 'boolean', disabled: 'boolean', dryRun: 'boolean', runId: 'string', trigger: 'string', mode: 'string',
        planned: 'array', applied: 'array', suggestions: 'array', skipped: 'array', summary: 'string',
      }),
      render: (_args, value) => [{
        type: 'text',
        text: `Dreaming（${value.trigger}/${value.mode}${value.dryRun ? '，试运行' : ''}）：${value.summary}`
          + (value.applied?.length ? `\n已应用：${value.applied.map(item => `${item.op}${item.id ? ` ${item.id}` : ''}`).join('；')}` : '')
          + (value.planned?.length ? `\n计划：${value.planned.map(item => `${item.op}${item.id ? ` ${item.id}` : ''}`).join('；')}` : '')
          + (value.suggestions?.length ? `\n建议：${value.suggestions.slice(0, 8).map(item => `${item.op} ${(item.ids ?? [item.id]).join(',')}`).join('；')}` : '')
          + (value.skipped?.length ? `\n跳过：${value.skipped.map(item => `${item.op} ${item.id}:${item.reason}`).join('；')}` : ''),
      }],
    },
    isConcurrencySafe: () => false,
    execute: async (args, exec) => kernel.dream(args, exec),
  })

  const importGa = defineTool({
    name: 'memex_import',
    description: '预览或导入目录中的 GA 记忆文件（global_mem_insight.txt、global_mem.txt、*_sop.md）。默认 dry-run；不导入 .py 工具或密钥。',
    parameters: {
      path: { type: 'string', required: true, description: '包含 GA 记忆文件的目录。' },
      dry_run: { type: 'boolean', description: '仅预览，默认 true；设为 false 才写入候选。' },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false, properties: {
          ok: { type: 'boolean', required: true },
          dryRun: { type: 'boolean', required: true },
          candidates: {
            type: 'array', required: true, items: {
              type: 'object', additionalProperties: false, properties: {
                layer: { type: 'string', required: true }, kind: { type: 'string', required: true },
                title: { type: 'string', required: true }, chars: { type: 'integer', required: true },
                sourceFile: { type: 'string', required: true },
              },
            },
          },
          conflicts: { type: 'array', required: true, items: { type: 'string' } },
          secrets: { type: 'array', required: true, items: { type: 'string' } },
          truncated: { type: 'boolean', required: true },
          results: {
            type: 'array', required: true, items: {
              type: 'object', additionalProperties: false, properties: {
                ok: { type: 'boolean', required: true }, index: { type: 'integer', required: true },
                id: { type: 'string', required: true }, version: { type: 'integer', required: true },
                error: { type: 'string', required: true },
              },
            },
          },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `${value.dryRun ? '导入预览' : '导入结果'}：${value.candidates.length} 个候选，跳过 ${value.secrets.length} 个密钥，冲突/重复 ${value.conflicts.length} 条，写入 ${value.results.length} 条${value.truncated ? '（候选超过 200 条，已截断）' : ''}。`
          + (value.results.length ? `\n${value.results.map(r => r.ok ? `成功 ${r.id}@${r.version}` : `失败[${r.index}]：${r.error}`).join('\n')}` : ''),
      }],
    },
    isConcurrencySafe: () => false,
    execute: async (args, exec) => kernel.importGa(args, exec),
  })

  const exportStore = defineTool({
    name: 'memex_export',
    description: '把当前 Memex 记录和用户画像导出为 JSON 文件。默认写到数据目录的 exports 子目录，文件名带时间戳。',
    parameters: {
      path: { type: 'string', description: '可选输出路径；默认 <dataDir>/exports/memex-export-<timestamp>.json。' },
      allow_external: { type: 'boolean', description: '是否允许导出到 dataDir/exports 之外；默认 false。' },
    },
    output: {
      schema: outputSchema({ ok: 'boolean', path: 'string', records: 'integer', profile: 'integer' }),
      render: (_args, value) => [{
        type: 'text',
        text: `已导出 ${value.records} 条记录和 ${value.profile} 字符用户画像到 ${value.path}`,
      }],
    },
    isConcurrencySafe: () => true,
    execute: async (args, exec) => kernel.exportStore(args, exec),
  })

  return [status, index, read, search, patch, working, profile, distill, commit, project, cleanup, metrics, dream, importGa, exportStore]
}
