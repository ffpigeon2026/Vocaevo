'use client';

import { useEffect, useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { clientFetch } from '@/components/client-fetch';
import { toast } from '@/components/toast';
import type { PromptKey } from '@/modules/prompts/defaults';
import type { PromptTemplateDto } from '@/modules/prompts/service';

type PromptTestPanelProps = {
  promptKey: PromptKey;
  /** null means "use the currently enabled version". */
  selectedVersionId: string | null;
  onSelectVersion: (versionId: string) => void;
  onTest: (promptVersionId: string) => Promise<void>;
  testLabel?: string;
  disabled?: boolean;
};

export function PromptTestPanel({
  promptKey,
  selectedVersionId,
  onSelectVersion,
  onTest,
  testLabel = '用此版本试运行',
  disabled = false,
}: PromptTestPanelProps) {
  const [prompt, setPrompt] = useState<PromptTemplateDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [newSystem, setNewSystem] = useState('');
  const [newUser, setNewUser] = useState('');
  const [newSaving, setNewSaving] = useState(false);
  const [newError, setNewError] = useState('');

  useEffect(() => {
    let cancelled = false;
    clientFetch<PromptTemplateDto>(`/api/prompts/${promptKey}`)
      .then((data) => {
        if (cancelled) return;
        setPrompt(data);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : '加载提示词版本失败');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [promptKey]);

  const activeId = prompt ? (prompt.activeVersionId ?? 'default') : 'default';
  const selected =
    prompt &&
    selectedVersionId &&
    (selectedVersionId === 'default' ||
      prompt.versions.some((version) => version.id === selectedVersionId))
      ? selectedVersionId
      : activeId;
  const selectedVersion =
    selected === 'default'
      ? null
      : (prompt?.versions.find((version) => version.id === selected) ?? null);
  const selectedSystem =
    selected === 'default'
      ? (prompt?.defaultSystemPrompt ?? '')
      : (selectedVersion?.systemPrompt ?? '');
  const selectedUser =
    selected === 'default'
      ? (prompt?.defaultUserPrompt ?? '')
      : (selectedVersion?.userPrompt ?? '');

  async function runTest() {
    if (testing || disabled || !prompt) return;
    setTesting(true);
    setTestError('');
    try {
      await onTest(selected);
    } catch (err) {
      setTestError(err instanceof Error ? err.message : '试运行失败');
    } finally {
      setTesting(false);
    }
  }

  function toggleNew() {
    if (testing || newSaving || disabled) return;
    const next = !showNew;
    setShowNew(next);
    setNewError('');
    if (next) {
      setNewSystem(selectedSystem);
      setNewUser(selectedUser);
    }
  }

  async function createVersion() {
    if (newSaving) return;
    const systemPrompt = newSystem.trim();
    const userPrompt = newUser.trim();
    if (!systemPrompt) {
      setNewError('系统提示词不能为空');
      return;
    }
    if (!userPrompt) {
      setNewError('用户提示词不能为空');
      return;
    }
    setNewSaving(true);
    setNewError('');
    try {
      const updated = await clientFetch<PromptTemplateDto>(`/api/prompts/${promptKey}`, {
        method: 'POST',
        body: JSON.stringify({ systemPrompt, userPrompt }),
      });
      setPrompt(updated);
      const newest = [...updated.versions].sort((a, b) => b.version - a.version)[0] ?? null;
      if (newest) {
        onSelectVersion(newest.id);
        setShowNew(false);
        toast(`已新增「${updated.name}」提示词版本 v${newest.version}（未启用，可直接测试）`);
      }
    } catch (err) {
      setNewError(err instanceof Error ? err.message : '新增提示词版本失败');
    } finally {
      setNewSaving(false);
    }
  }

  return (
    <aside className="prompt-test-panel" aria-label="提示词测试">
      <div className="prompt-test-head">
        <div>
          <div className="prompt-test-title">提示词测试</div>
          <div className="xsmall muted">{prompt?.name ?? promptKey}</div>
        </div>
        {prompt ? (
          <span className={`badge ${prompt.activeVersionId ? 'badge-green' : 'badge-outline'}`}>
            {prompt.activeVersionId ? `启用 v${prompt.activeVersion}` : '系统默认启用'}
          </span>
        ) : null}
      </div>

      {loading ? <div className="small muted mt-10">正在加载提示词版本…</div> : null}
      {error ? (
        <div className="field-error mt-10" role="alert">
          {error}
        </div>
      ) : null}

      {prompt ? (
        <>
          <div className="field mt-10">
            <label htmlFor={`prompt-test-version-${promptKey}`}>测试使用的版本</label>
            <select
              id={`prompt-test-version-${promptKey}`}
              className="select input-sm"
              value={selected}
              disabled={testing || newSaving || disabled}
              onChange={(event) => onSelectVersion(event.target.value)}
            >
              <option value="default">
                系统默认（内置）{activeId === 'default' ? ' · 当前启用' : ''}
              </option>
              {prompt.versions.map((version) => (
                <option key={version.id} value={version.id}>
                  v{version.version}
                  {version.enabled ? ' · 当前启用' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="prompt-test-hint">
            {selected !== activeId
              ? '正在测试未启用版本，不会改变当前启用的版本。'
              : '当前使用已启用版本进行测试。'}
          </div>

          <details className="prompt-test-preview">
            <summary>查看所选版本提示词</summary>
            <div className="xsmall muted mt-6">系统提示词</div>
            <pre>{selectedSystem}</pre>
            <div className="xsmall muted mt-6">用户提示词</div>
            <pre>{selectedUser}</pre>
          </details>

          <div className="row wrap gap-6 mt-10">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={testing || newSaving || disabled}
              onClick={() => void runTest()}
            >
              <Sparkles size={13} /> {testing ? '测试中…' : testLabel}
            </button>
            <button
              type="button"
              className="btn btn-soft btn-sm"
              disabled={testing || newSaving || disabled}
              onClick={toggleNew}
            >
              <Plus size={13} /> 新增版本
            </button>
          </div>

          {testError ? (
            <div className="field-error mt-10" role="alert">
              {testError}
            </div>
          ) : null}

          {showNew ? (
            <div className="prompt-test-editor">
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="field-label">新增版本（保存后默认不启用）</div>
                <button
                  type="button"
                  className="icon-btn"
                  disabled={newSaving}
                  onClick={() => setShowNew(false)}
                  aria-label="关闭新增版本"
                >
                  ×
                </button>
              </div>
              <div className="field mt-8">
                <label htmlFor={`prompt-test-new-system-${promptKey}`}>系统提示词</label>
                <textarea
                  id={`prompt-test-new-system-${promptKey}`}
                  className="textarea prompt-textarea"
                  rows={5}
                  value={newSystem}
                  onChange={(event) => setNewSystem(event.target.value)}
                  spellCheck={false}
                />
              </div>
              <div className="field mt-8">
                <label htmlFor={`prompt-test-new-user-${promptKey}`}>用户提示词</label>
                <textarea
                  id={`prompt-test-new-user-${promptKey}`}
                  className="textarea prompt-textarea"
                  rows={5}
                  value={newUser}
                  onChange={(event) => setNewUser(event.target.value)}
                  spellCheck={false}
                />
              </div>
              {newError ? (
                <div className="field-error mt-8" role="alert">
                  {newError}
                </div>
              ) : null}
              <div className="row gap-6 mt-8">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={newSaving}
                  onClick={() => setShowNew(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={newSaving || !newSystem.trim() || !newUser.trim()}
                  onClick={() => void createVersion()}
                >
                  {newSaving ? '保存中…' : '保存为新版本'}
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </aside>
  );
}
