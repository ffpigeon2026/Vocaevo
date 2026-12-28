'use client';

import { useMemo, useState } from 'react';
import { CheckCircle2, MessageSquareText, Plus, Save, Sparkles, Trash2 } from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import { toast } from '@/components/toast';
import type { PromptKey } from '@/modules/prompts/defaults';
import type { PromptTemplateDto } from '@/modules/prompts/service';

function versionContent(
  prompt: PromptTemplateDto,
  versionId: string,
): { systemPrompt: string; userPrompt: string } {
  if (versionId === 'default') {
    return {
      systemPrompt: prompt.defaultSystemPrompt,
      userPrompt: prompt.defaultUserPrompt,
    };
  }
  const version = prompt.versions.find((item) => item.id === versionId);
  return {
    systemPrompt: version?.systemPrompt ?? prompt.defaultSystemPrompt,
    userPrompt: version?.userPrompt ?? prompt.defaultUserPrompt,
  };
}

function formatTestResult(data: unknown): string {
  if (typeof data === 'string') return data;
  try {
    return JSON.stringify(data, null, 2);
  } catch {
    return String(data);
  }
}

export function PromptsClient({ initialPrompts }: { initialPrompts: PromptTemplateDto[] }) {
  const initialPrompt = initialPrompts[0]!;
  const [prompts, setPrompts] = useState(initialPrompts);
  const [selectedKey, setSelectedKey] = useState<PromptKey>(initialPrompt.key);
  const [selectedVersionId, setSelectedVersionId] = useState<string>(
    initialPrompt.activeVersionId ?? 'default',
  );
  const [systemDraft, setSystemDraft] = useState(initialPrompt.effective.systemPrompt);
  const [userDraft, setUserDraft] = useState(initialPrompt.effective.userPrompt);
  const [testValues, setTestValues] = useState<Record<string, string>>({
    ...initialPrompt.sampleValues,
  });
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState('');
  const [testResult, setTestResult] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const selected = prompts.find((item) => item.key === selectedKey) ?? initialPrompt;
  const isNew = selectedVersionId === 'new';
  const selectedVersion = isNew
    ? null
    : selected.versions.find((version) => version.id === selectedVersionId) ?? null;
  const isDefault = selectedVersionId === 'default';
  const activeId = selected.activeVersionId ?? 'default';
  const dirty = isNew
    ? true
    : isDefault
      ? systemDraft !== selected.defaultSystemPrompt ||
        userDraft !== selected.defaultUserPrompt
      : systemDraft !== (selectedVersion?.systemPrompt ?? '') ||
        userDraft !== (selectedVersion?.userPrompt ?? '');
  const customActiveCount = prompts.filter((item) => item.activeVersionId).length;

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

  function applyVersion(prompt: PromptTemplateDto, versionId: string) {
    const content = versionContent(prompt, versionId);
    setSelectedVersionId(versionId);
    setSystemDraft(content.systemPrompt);
    setUserDraft(content.userPrompt);
    setError('');
  }

  function selectPrompt(item: PromptTemplateDto) {
    if (busy || item.key === selected.key) return;
    setSelectedKey(item.key);
    applyVersion(item, item.activeVersionId ?? 'default');
    setTestValues({ ...item.sampleValues });
    setTestError('');
    setTestResult(null);
  }

  function selectVersion(prompt: PromptTemplateDto, versionId: string) {
    if (busy) return;
    applyVersion(prompt, versionId);
    setTestError('');
    setTestResult(null);
  }

  function startNewVersion() {
    if (busy) return;
    const source = selectedVersionId === 'default' ? null : selectedVersion;
    setSelectedVersionId('new');
    setSystemDraft(source?.systemPrompt ?? selected.defaultSystemPrompt);
    setUserDraft(source?.userPrompt ?? selected.defaultUserPrompt);
    setError('');
    setTestError('');
    setTestResult(null);
  }

  async function savePrompt() {
    if (busy) return;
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
    setBusy(true);
    setError('');
    try {
      if (isNew || isDefault) {
        const updated = await clientFetch<PromptTemplateDto>(`/api/prompts/${selected.key}`, {
          method: 'POST',
          body: JSON.stringify({ systemPrompt, userPrompt }),
        });
        replacePrompt(updated);
        const newest = [...updated.versions].sort((a, b) => b.version - a.version)[0] ?? null;
        if (newest) {
          setSelectedVersionId(newest.id);
          setSystemDraft(newest.systemPrompt);
          setUserDraft(newest.userPrompt);
          toast(`已保存「${updated.name}」v${newest.version}（未启用）`);
        }
      } else if (selectedVersionId) {
        const updated = await clientFetch<PromptTemplateDto>(
          `/api/prompts/${selected.key}/versions/${selectedVersionId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ systemPrompt, userPrompt }),
          },
        );
        replacePrompt(updated);
        const saved = updated.versions.find((version) => version.id === selectedVersionId);
        if (saved) {
          setSystemDraft(saved.systemPrompt);
          setUserDraft(saved.userPrompt);
          toast(`已保存「${updated.name}」v${saved.version}`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存提示词失败');
    } finally {
      setBusy(false);
    }
  }

  async function activateVersion() {
    if (busy || isNew) return;
    setBusy(true);
    setError('');
    try {
      if (isDefault) {
        const updated = await clientFetch<PromptTemplateDto>(`/api/prompts/${selected.key}`, {
          method: 'DELETE',
        });
        replacePrompt(updated);
        applyVersion(updated, 'default');
        toast(`「${updated.name}」已切换为系统默认提示词`);
      } else if (selectedVersionId) {
        const updated = await clientFetch<PromptTemplateDto>(
          `/api/prompts/${selected.key}/versions/${selectedVersionId}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ enabled: true }),
          },
        );
        replacePrompt(updated);
        const enabled = updated.versions.find((version) => version.id === selectedVersionId);
        if (enabled) {
          setSystemDraft(enabled.systemPrompt);
          setUserDraft(enabled.userPrompt);
          toast(`已启用「${updated.name}」v${enabled.version}`);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '启用提示词版本失败');
    } finally {
      setBusy(false);
    }
  }

  async function deleteVersion() {
    if (busy || isNew || isDefault || !selectedVersionId) return;
    const version = selectedVersion;
    if (!version) return;
    if (!window.confirm(`确定删除 v${version.version} 吗？`)) return;
    setBusy(true);
    setError('');
    try {
      const updated = await clientFetch<PromptTemplateDto>(
        `/api/prompts/${selected.key}/versions/${selectedVersionId}`,
        { method: 'DELETE' },
      );
      replacePrompt(updated);
      applyVersion(updated, updated.activeVersionId ?? 'default');
      toast(`已删除 v${version.version}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除提示词版本失败');
    } finally {
      setBusy(false);
    }
  }

  function cancelNewVersion() {
    if (busy) return;
    applyVersion(selected, selected.activeVersionId ?? 'default');
    setTestError('');
    setTestResult(null);
  }

  async function runTest() {
    if (testing) return;
    const systemPrompt = systemDraft.trim();
    const userPrompt = userDraft.trim();
    if (!systemPrompt || !userPrompt) {
      setTestError('请先填写系统提示词和用户提示词');
      return;
    }
    setTesting(true);
    setTestError('');
    setTestResult(null);
    try {
      const variables = Object.fromEntries(
        selected.variables.map((variable) => [
          variable.name,
          testValues[variable.name] ?? '',
        ]),
      );
      const result = await clientFetch<{ data: unknown }>('/api/prompts/test', {
        method: 'POST',
        body: JSON.stringify({
          key: selected.key,
          systemPrompt,
          userPrompt,
          variables,
        }),
      });
      setTestResult(result.data);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : '测试提示词失败');
    } finally {
      setTesting(false);
    }
  }

  const canSave = !busy && (isNew || dirty);
  const isActiveSelected =
    (isDefault && activeId === 'default') || (!isDefault && !isNew && selectedVersion?.enabled);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">提示词管理 · Prompts</div>
          <h1>把每个 AI 功能的提示词集中管理。</h1>
          <p className="lede">
            每个任务的提示词可以保存多个版本，同时只有一个启用的版本；其它版本可以保留、比较和随时切换启用。
          </p>
        </div>
        <div className="row wrap gap-8">
          <span className="badge badge-outline">共 {prompts.length} 个任务</span>
          <span className="badge badge-amber">已启用自定义版本 {customActiveCount} 个</span>
        </div>
      </div>

      <div className="lib-layout prompt-layout">
        <aside className="card lib-side" aria-label="提示词任务列表">
          {groups.map(([group, items]) => (
            <div className="prompt-group" key={group}>
              <div className="prompt-group-title">{group}</div>
              {items.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`prompt-item${item.key === selected.key ? ' active' : ''}`}
                  disabled={busy}
                  onClick={() => selectPrompt(item)}
                >
                  <span>{item.name}</span>
                  {item.activeVersionId ? (
                    <span className="badge badge-amber">v{item.activeVersion}</span>
                  ) : null}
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
              <span className={`badge ${activeId === 'default' ? 'badge-outline' : 'badge-green'}`}>
                当前启用：
                {activeId === 'default' ? '系统默认' : `v${selected.activeVersion}`}
              </span>
            </div>

            <div className="prompt-key-line">
              <span className="prompt-key">{selected.key}</span>
            </div>

            <div className="mt-16">
              <div className="field-label">版本</div>
              <div className="prompt-version-list">
                <button
                  type="button"
                  className={`prompt-version-btn${selectedVersionId === 'default' ? ' active' : ''}`}
                  disabled={busy}
                  onClick={() => selectVersion(selected, 'default')}
                >
                  系统默认
                  {activeId === 'default' ? <span className="badge badge-green">启用中</span> : null}
                </button>
                {selected.versions.map((version) => (
                  <button
                    key={version.id}
                    type="button"
                    className={`prompt-version-btn${selectedVersionId === version.id ? ' active' : ''}`}
                    disabled={busy}
                    onClick={() => selectVersion(selected, version.id)}
                  >
                    v{version.version}
                    {version.enabled ? <span className="badge badge-green">启用中</span> : null}
                  </button>
                ))}
                {isNew ? (
                  <span className="prompt-version-btn active prompt-version-new">
                    新版本（未保存）
                  </span>
                ) : null}
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  disabled={busy}
                  onClick={startNewVersion}
                >
                  <Plus size={13} /> 新增版本
                </button>
              </div>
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
              <label htmlFor="prompt-system">
                系统提示词（System Prompt）
                {isDefault ? ' · 系统默认版本' : isNew ? ' · 新版本' : ''}
              </label>
              <textarea
                id="prompt-system"
                className="textarea prompt-textarea"
                rows={8}
                value={systemDraft}
                onChange={(event) => setSystemDraft(event.target.value)}
                placeholder="设定模型角色、任务目标与输出要求…"
                spellCheck={false}
              />
            </div>

            <div className="field mt-12">
              <label htmlFor="prompt-user">用户提示词模板（User Prompt）</label>
              <textarea
                id="prompt-user"
                className="textarea prompt-textarea"
                rows={7}
                value={userDraft}
                onChange={(event) => setUserDraft(event.target.value)}
                placeholder="使用 {{变量名}} 插入当前任务的实际内容…"
                spellCheck={false}
              />
              <div className="hint">
                每次调用前会把 {'{{变量名}}'} 替换为实际文本；未识别的占位符会原样保留。
              </div>
            </div>

            {error ? <div className="field-error mt-12" role="alert">{error}</div> : null}

            <div className="prompt-editor-foot">
              <div className="small muted">
                {isNew
                  ? '新版本尚未保存'
                  : isDefault
                    ? activeId === 'default'
                      ? '系统默认当前启用'
                      : '系统默认未启用'
                    : selectedVersion
                      ? `v${selectedVersion.version} · ${selectedVersion.enabled ? '当前启用' : '未启用'}`
                      : ''}
                {dirty && !isNew ? ' · 有未保存修改' : ''}
              </div>
              <div className="row wrap gap-8">
                {!isNew && !isDefault ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ color: 'var(--red)' }}
                    disabled={busy || isActiveSelected}
                    onClick={() => void deleteVersion()}
                  >
                    <Trash2 size={14} /> 删除版本
                  </button>
                ) : null}
                {isNew ? (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy}
                    onClick={cancelNewVersion}
                  >
                    取消
                  </button>
                ) : null}
                {!isNew && !isActiveSelected ? (
                  <button
                    type="button"
                    className="btn btn-soft"
                    disabled={busy}
                    onClick={() => void activateVersion()}
                  >
                    <CheckCircle2 size={14} />{' '}
                    {isDefault ? '启用系统默认' : '启用此版本'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!canSave}
                  onClick={() => void savePrompt()}
                >
                  {isNew || isDefault ? <Plus size={14} /> : <Save size={14} />}{' '}
                  {busy
                    ? '保存中…'
                    : isNew || isDefault
                      ? '另存为新版本'
                      : '保存修改'}
                </button>
              </div>
            </div>
          </section>

          <section className="card card-pad mt-16" aria-label="提示词测试">
            <div className="section-head">
              <h2 style={{ fontSize: 16 }}>测试提示词效果</h2>
              <span className="small muted">使用编辑器当前内容测试，无需先保存</span>
            </div>
            <div className="prompt-test-grid">
              {selected.variables.map((variable) => (
                <div className="field" key={variable.name}>
                  <label htmlFor={`prompt-test-var-${variable.name}`}>
                    {`{{${variable.name}}}`} · {variable.description}
                  </label>
                  <textarea
                    id={`prompt-test-var-${variable.name}`}
                    className="textarea"
                    rows={variable.name === 'paragraphs' || variable.name === 'context' ? 3 : 2}
                    value={testValues[variable.name] ?? ''}
                    onChange={(event) =>
                      setTestValues((current) => ({
                        ...current,
                        [variable.name]: event.target.value,
                      }))
                    }
                    spellCheck={false}
                  />
                </div>
              ))}
            </div>
            <div className="row wrap gap-8 mt-12" style={{ alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={testing || !systemDraft.trim() || !userDraft.trim()}
                onClick={() => void runTest()}
              >
                <Sparkles size={14} /> {testing ? '测试中…' : '测试当前提示词'}
              </button>
              <span className="small muted" style={{ lineHeight: 1.6 }}>
                将使用当前编辑器中的内容
                {isNew ? '（新版本尚未保存）' : dirty ? '（有未保存修改）' : ''}
                调用 AI 进行测试，不会自动保存或启用。
              </span>
            </div>
            {testError ? (
              <div className="field-error mt-10" role="alert">
                {testError}
              </div>
            ) : null}
            {testResult !== null ? (
              <div className="prompt-test-result mt-12">
                <div className="field-label">测试结果</div>
                <pre>{formatTestResult(testResult)}</pre>
              </div>
            ) : null}
          </section>

          <section className="card card-pad mt-16">
            <div className="row gap-8" style={{ alignItems: 'flex-start' }}>
              <MessageSquareText size={16} />
              <div>
                <div style={{ fontSize: 13, fontWeight: 650 }}>版本与启用规则</div>
                <div className="small muted mt-6" style={{ lineHeight: 1.7 }}>
                  提示词按当前用户独立保存。每个任务可以有多个版本，但同一时间只有一个启用版本；
                  系统默认版本在没有任何自定义版本启用时生效。未启用的版本仍可保留，并在句子/断句等 AI 弹窗右侧用于测试效果。
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
