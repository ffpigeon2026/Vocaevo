'use client';

import { useMemo, useState } from 'react';
import { MessageSquareText, RotateCcw, Save } from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import { toast } from '@/components/toast';
import type { PromptKey } from '@/modules/prompts/defaults';
import type { PromptTemplateDto } from '@/modules/prompts/service';

export function PromptsClient({ initialPrompts }: { initialPrompts: PromptTemplateDto[] }) {
  const [prompts, setPrompts] = useState(initialPrompts);
  const [selectedKey, setSelectedKey] = useState<PromptKey>(
    initialPrompts[0]?.key ?? 'word_lookup',
  );
  const [systemDraft, setSystemDraft] = useState(initialPrompts[0]?.systemPrompt ?? '');
  const [userDraft, setUserDraft] = useState(initialPrompts[0]?.userPrompt ?? '');
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState('');

  const selected = prompts.find((item) => item.key === selectedKey) ?? prompts[0]!;
  const dirty =
    systemDraft !== selected.systemPrompt || userDraft !== selected.userPrompt;
  const customCount = prompts.filter((item) => item.isCustom).length;

  const groups = useMemo(() => {
    const map = new Map<string, PromptTemplateDto[]>();
    for (const item of prompts) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, [prompts]);

  function replacePrompt(updated: PromptTemplateDto) {
    setPrompts((current) => current.map((item) => (item.key === updated.key ? updated : item)));
  }

  function selectPrompt(item: PromptTemplateDto) {
    if (saving || resetting || item.key === selected.key) return;
    setSelectedKey(item.key);
    setSystemDraft(item.systemPrompt);
    setUserDraft(item.userPrompt);
    setError('');
  }

  async function savePrompt() {
    if (saving || resetting) return;
    const systemPrompt = systemDraft.trim();
    const userPrompt = userDraft.trim();
    if (!systemPrompt) {
      setError('系统提示词不能为空');
      return;
    }
    if (!userPrompt) {
      setError('用户提示词不能为空');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const updated = await clientFetch<PromptTemplateDto>(`/api/prompts/${selected.key}`, {
        method: 'PATCH',
        body: JSON.stringify({ systemPrompt, userPrompt }),
      });
      replacePrompt(updated);
      setSystemDraft(updated.systemPrompt);
      setUserDraft(updated.userPrompt);
      toast(`已保存「${updated.name}」提示词`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存提示词失败');
    } finally {
      setSaving(false);
    }
  }

  async function resetPrompt() {
    if (saving || resetting) return;
    setResetting(true);
    setError('');
    try {
      const updated = await clientFetch<PromptTemplateDto>(`/api/prompts/${selected.key}`, {
        method: 'DELETE',
      });
      replacePrompt(updated);
      setSystemDraft(updated.systemPrompt);
      setUserDraft(updated.userPrompt);
      toast(`已恢复「${updated.name}」默认提示词`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '恢复默认提示词失败');
    } finally {
      setResetting(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">提示词管理 · Prompts</div>
          <h1>把每个 AI 功能的提示词集中管理。</h1>
          <p className="lede">
            系统内置提示词统一放在这里维护：修改后按当前用户保存，下一次调用对应 AI 功能立即生效，其余用户不受影响。
          </p>
        </div>
        <div className="row wrap gap-8">
          <span className="badge badge-outline">共 {prompts.length} 个功能</span>
          <span className="badge badge-amber">已自定义 {customCount} 个</span>
        </div>
      </div>

      <div className="lib-layout prompt-layout">
        <aside className="card lib-side" aria-label="提示词功能列表">
          {groups.map(([group, items]) => (
            <div className="prompt-group" key={group}>
              <div className="prompt-group-title">{group}</div>
              {items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`prompt-item${item.key === selected.key ? ' active' : ''}`}
                  disabled={saving || resetting}
                  onClick={() => selectPrompt(item)}
                >
                  <span>{item.name}</span>
                  {item.isCustom ? <span className="badge badge-amber">自定义</span> : null}
                </button>
              ))}
            </div>
          ))}
        </aside>

        <div className="lib-main">
          <section className="card card-pad">
            <div className="section-head prompt-editor-head">
              <div>
                <h2 style={{ fontSize: 18 }}>{selected.name}</h2>
                <div className="small muted mt-6" style={{ lineHeight: 1.65 }}>
                  {selected.description}
                </div>
              </div>
              <span className={`badge ${selected.isCustom ? 'badge-amber' : 'badge-outline'}`}>
                {selected.isCustom ? `自定义 · v${selected.version}` : '系统默认'}
              </span>
            </div>

            <div className="prompt-key-line">
              <span className="prompt-key">{selected.key}</span>
            </div>

            <div className="mt-16">
              <div className="field-label">可用变量（在模板中以 {'{{变量名}}'} 形式使用）</div>
              <div className="prompt-vars">
                {selected.variables.map((variable) => (
                  <span className="prompt-var" key={variable.name} title={variable.description}>
                    <code>{`{{${variable.name}}}`}</code>
                    <span>{variable.description}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="field mt-16">
              <label htmlFor="prompt-system">系统提示词（System Prompt）</label>
              <textarea
                id="prompt-system"
                className="textarea prompt-textarea"
                rows={8}
                value={systemDraft}
                onChange={(event) => setSystemDraft(event.target.value)}
                placeholder="设定模型角色、任务目标与输出要求…"
                spellCheck={false}
              />
              <div className="hint">
                决定模型的身份、任务目标和输出格式。默认已包含严格的 JSON 返回约束，修改时建议保留。
              </div>
            </div>

            <div className="field mt-12">
              <label htmlFor="prompt-user">用户提示词模板（User Prompt）</label>
              <textarea
                id="prompt-user"
                className="textarea prompt-textarea"
                rows={7}
                value={userDraft}
                onChange={(event) => setUserDraft(event.target.value)}
                placeholder="使用 {{变量名}} 插入当前功能的实际内容…"
                spellCheck={false}
              />
              <div className="hint">
                每次调用前会把 {'{{变量名}}'} 替换为实际文本；未识别的占位符会原样保留，便于发现拼写错误。
              </div>
            </div>

            {error ? <div className="field-error mt-12" role="alert">{error}</div> : null}

            <div className="prompt-editor-foot">
              <div className="small muted">
                {selected.isCustom
                  ? `当前自定义版本 v${selected.version}`
                  : '当前使用系统默认提示词'}
                {dirty ? ' · 有未保存修改' : ''}
              </div>
              <div className="row gap-8">
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={saving || resetting || (!selected.isCustom && !dirty)}
                  onClick={resetPrompt}
                >
                  <RotateCcw size={14} /> {resetting ? '恢复中…' : '恢复默认'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving || resetting || !dirty}
                  onClick={savePrompt}
                >
                  <Save size={14} /> {saving ? '保存中…' : '保存提示词'}
                </button>
              </div>
            </div>
          </section>

          <section className="card card-pad mt-16">
            <div className="row gap-8" style={{ alignItems: 'flex-start' }}>
              <MessageSquareText size={16} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 650 }}>提示词修改说明</div>
                <div className="small muted mt-6" style={{ lineHeight: 1.7 }}>
                  提示词按当前用户独立保存，不会影响其他用户。保存后会生成新的版本号，
                  下一次对应 AI 调用立即使用新模板；恢复默认会删除自定义版本并回到系统内置模板。
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
